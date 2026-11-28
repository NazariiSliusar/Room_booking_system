// Join requests (migrations/20261128000700_join_requests.sql) on PGlite: a real PostgreSQL in Node, no Docker.
// Run: cd backend && npm install @electric-sql/pglite && node --test tests/join_requests.test.mjs
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';

const dir = fileURLToPath(new URL('../supabase/migrations/', import.meta.url));
let db;

const q = async (sql, params) => (await db.query(sql, params)).rows;
// the browser uses the public anon key: run as that role
const anon = async (sql, params) => { await db.exec('set role anon'); try { return await q(sql, params); } finally { await db.exec('reset role'); } };
const rejects = (sql, params, msg) => assert.rejects(anon(sql, params), e => { assert.match(e.message, msg); return true; });

before(async () => {
  db = new PGlite({ extensions: { btree_gist } });
  await db.exec('create role anon; create role authenticated; create role service_role;');   // Supabase roles
  for (const f of readdirSync(dir).filter(f => f.endsWith('.sql') && !f.includes('cron')).sort()) {
    await db.exec(readFileSync(dir + f, 'utf8'));
  }
  // R1: capacity 6, 5 people, open booking of user 1. R2: private booking of user 3.
  await db.exec(`
    insert into buildings values ('T', 'Test');
    insert into floors (id, building_id, number, name, is_default) values ('T.1', 'T', 1, 'Floor 1', true);
    insert into rooms (id, floor_id, name, type, capacity) values ('R1', 'T.1', 'Room 1', 'Group room', 6), ('R2', 'T.1', 'Room 2', 'Group room', 4);
    insert into users (id, display_name) values (1, 'Booker'), (2, 'Asker'), (3, 'Other'), (4, 'Fourth');
    insert into bookings (room_id, user_id, title, start_at, end_at)
      select r, u, 'Study', date_bin('15 minutes', now(), 'epoch') - interval '15 min', date_bin('15 minutes', now(), 'epoch') + interval '60 min'
      from (values ('R1', 1), ('R2', 3)) v(r, u);
    select ingest_event('R1', 5, 'camera'); select ingest_event('R2', 1, 'camera');
  `);
});

const booking = async room => (await q(`select id, open_to_join from bookings where room_id = $1`, [room]))[0];

test('bookings are private by default, only the booker opens them', async () => {
  const b = await booking('R1');
  assert.equal(b.open_to_join, false);
  await rejects(`select * from request_join('R1', 2, 'hi')`, [], /private/);
  await rejects(`select * from set_booking_open($1, 2, true)`, [b.id], /Booking not found/);
  await anon(`select * from set_booking_open($1, 1, true)`, [b.id]);
  assert.equal((await booking('R1')).open_to_join, true);
});

test('request rules: message, own booking, unbooked room, one pending per user, 15 min expiry', async () => {
  await rejects(`select * from request_join('R1', 2, '   ')`, [], /short message/);
  await rejects(`select * from request_join('R1', 2, $1)`, ['x'.repeat(201)], /short message/);
  await rejects(`select * from request_join('R1', 1, 'hi')`, [], /own booking/);
  await rejects(`select * from request_join('NOPE', 2, 'hi')`, [], /Nobody has booked/);
  const [r] = await anon(`select * from request_join('R1', 2, '  Need a seat  ')`);
  assert.equal(r.status, 'pending');
  assert.equal(r.message, 'Need a seat');
  assert.ok(Math.abs((new Date(r.expires_at) - new Date(r.created_at)) / 60000 - 15) < 0.1);
  await rejects(`select * from request_join('R1', 2, 'again')`, [], /already have a request/);
  const [seen] = await anon(`select * from v_join_requests where room_id = 'R1' and status = 'pending'`);
  assert.equal(seen.user_name, 'Asker');
  await anon(`select * from cancel_join_request($1, 2)`, [r.id]);
});

test('accept and decline; an answered request cannot be answered again', async () => {
  const [a] = await anon(`select * from request_join('R1', 2, 'first')`);
  await anon(`select * from answer_join_request($1, false)`, [a.id]);
  assert.equal((await anon(`select status from v_join_requests where id = $1`, [a.id]))[0].status, 'declined');
  await rejects(`select * from answer_join_request($1, true)`, [a.id], /no longer waiting/);
});

test('cannot accept more people than seats (capacity 6, 5 inside)', async () => {
  const reqs = [];
  for (const u of [2, 3, 4]) reqs.push((await anon(`select * from request_join('R1', $1, 'let me in')`, [u]))[0]);
  await anon(`select * from answer_join_request($1, true)`, [reqs[0].id]);           // the last free seat
  assert.equal((await anon(`select free_seats from v_join_rooms where room_id = 'R1'`))[0].free_seats, 0);
  await rejects(`select * from answer_join_request($1, true)`, [reqs[1].id], /full/);
  await rejects(`select * from answer_join_request($1, true)`, [reqs[2].id], /full/);
  await anon(`select * from answer_join_request($1, false)`, [reqs[1].id]);          // decline still works
  await anon(`select * from cancel_join_request($1, 4)`, [reqs[2].id]);
  await rejects(`select * from request_join('R1', 3, 'again')`, [], /full/);         // new requests see the room as full too
});

test('requests expire after 15 min and when the booking ends', async () => {
  await q(`update join_requests set answered_at = now() - interval '20 min' where status = 'accepted'`);  // arrived long ago
  const [r] = await anon(`select * from request_join('R1', 3, 'late')`);
  await q(`update join_requests set expires_at = now() - interval '1 min' where id = $1`, [r.id]);
  assert.equal((await anon(`select status from v_join_requests where id = $1`, [r.id]))[0].status, 'expired');
  await rejects(`select * from answer_join_request($1, true)`, [r.id], /no longer waiting/);
  const [r2] = await anon(`select * from request_join('R1', 3, 'again')`);
  await q(`update bookings set status = 'completed', ended_at = now() where room_id = 'R1'`);
  assert.equal((await anon(`select status from v_join_requests where id = $1`, [r2.id]))[0].status, 'expired');
});

test('no direct writes with the anon key', async () => {
  await rejects(`insert into join_requests (booking_id, room_id, user_id, message, expires_at) values (1, 'R1', 2, 'x', now())`, [], /permission denied/);
});
