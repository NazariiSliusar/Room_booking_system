// Availability alerts (migrations/20261128001000_availability_alerts.sql) on PGlite: a real PostgreSQL in Node, no Docker.
// Run: cd backend && npm install @electric-sql/pglite && node --test tests/availability_alerts.test.mjs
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

// times tomorrow on the 15-min grid: T(120) = tomorrow's base + 120 min
const T = min => `(date_bin('15 minutes', now(), 'epoch') + interval '1 day' + interval '${min} min')`;
const ts = async min => (await q(`select ${T(min)} as t`))[0].t;
const watch = async (user, room, a, b) => (await anon('select * from watch_slot($1, $2, $3, $4)', [room, user, await ts(a), await ts(b)]))[0];
const book = async (user, room, a, b) => (await anon('select * from create_booking($1, $2, $3, $4)', [room, user, await ts(a), await ts(b)]))[0];
const cancel = (bookingId, user) => anon('select * from cancel_booking($1, $2)', [bookingId, user]);
const notes = async user => anon('select * from notifications where user_id = $1 order by id', [user]);

before(async () => {
  db = new PGlite({ extensions: { btree_gist } });
  await db.exec('create role anon; create role authenticated; create role service_role;');   // Supabase roles
  for (const f of readdirSync(dir).filter(f => f.endsWith('.sql') && !f.includes('cron')).sort()) {
    await db.exec(readFileSync(dir + f, 'utf8'));
  }
  await db.exec(`
    insert into buildings values ('T', 'Test');
    insert into floors (id, building_id, number, name, is_default) values ('T.1', 'T', 1, 'Floor 1', true);
    insert into rooms (id, floor_id, name, type, capacity) values ('R1', 'T.1', 'Room 1', 'Group room', 6), ('R2', 'T.1', 'Room 2', 'Group room', 4);
    insert into rooms (id, floor_id, name, type, capacity, bookable) values ('QUIET', 'T.1', 'Quiet', 'Reading room', 20, false);
    insert into users (id, display_name) values (1, 'Booker'), (2, 'Watcher'), (3, 'Second watcher'), (4, 'Fourth'), (5, 'Fifth');
  `);
});

let b1;

test('only a taken time can be watched', async () => {
  b1 = await book(1, 'R1', 120, 180);                                       // R1 tomorrow +2h..+3h
  await rejects(`select watch_slot('R1', 2, ${T(300)}, ${T(360)})`, [], /free now/);
  await rejects(`select watch_slot('QUIET', 2, ${T(300)}, ${T(360)})`, [], /cannot be booked/);
  await rejects(`select watch_slot('R1', 2, now() - interval '1 hour', now() + interval '1 hour')`, [], /already started|can no longer be booked/);
  await rejects(`select watch_slot('R1', 2, ${T(180)}, ${T(120)})`, [], /End must be after start/);
});

test('watching a taken time; watching it again gives the same watch', async () => {
  await rejects(`select watch_slot('R2', 2, ${T(0)}, ${T(45)})`, [], /free now/);
  const w = await watch(2, 'R1', 120, 180);
  assert.equal(w.status, 'active');
  const again = await watch(2, 'R1', 120, 180);
  assert.equal(again.id, w.id);
  const partly = await watch(3, 'R1', 150, 210);                            // overlaps the booking partly
  assert.equal(partly.status, 'active');
  assert.equal((await q(`select count(*)::int as n from availability_watches where user_id = 2 and status = 'active'`))[0].n, 1);
  assert.equal((await notes(2)).length, 0);
});

test('cancelling the booking creates exactly one notification per watch', async () => {
  await cancel(b1.id, 1);
  const [n2] = await notes(2), [n3] = await notes(3);
  assert.equal((await notes(2)).length, 1);
  assert.equal((await notes(3)).length, 1);
  assert.equal(n2.room_id, 'R1');
  assert.equal(n3.room_id, 'R1');
  const [w] = await anon(`select * from v_watches where user_id = 2`);
  assert.equal(w.status, 'notified');
  assert.equal(w.notification_id, n2.id);

  // booked and freed again: the watch already fired, no second notification
  const again = await book(1, 'R1', 120, 180);
  await cancel(again.id, 1);
  assert.equal((await notes(2)).length, 1);
  assert.equal((await notes(3)).length, 1);
});

test('the notification does not book anything; the room can be taken by someone else meanwhile', async () => {
  assert.equal((await q(`select count(*)::int as n from bookings where room_id = 'R1' and status = 'active'`))[0].n, 0);
  const other = await book(4, 'R1', 120, 180);                              // someone else is faster
  await rejects(`select create_booking('R1', 2, ${T(120)}, ${T(180)})`, [], /already booked/);
  await cancel(other.id, 4);
});

test('a time blocked only by the gap rule fires when it is really bookable', async () => {
  const a = await book(4, 'R2', 600, 660);                                  // 10:00-11:00
  const b = await book(5, 'R2', 690, 750);                                  // 11:30-12:30
  await watch(2, 'R2', 675, 735);                                           // 11:15-12:15: overlaps b, 15 min after a
  await cancel(b.id, 5);                                                    // still only 15 min after booking a
  assert.equal((await notes(2)).filter(n => n.room_id === 'R2').length, 0);
  await cancel(a.id, 4);                                                    // now bookable
  assert.equal((await notes(2)).filter(n => n.room_id === 'R2').length, 1);
});

test('moving a booking (update_booking) frees its old time', async () => {
  const b = await book(4, 'R2', 900, 960);
  await watch(3, 'R2', 900, 960);
  await anon('select update_booking($1, 4, $2, $3)', [b.id, await ts(1200), await ts(1260)]);
  assert.equal((await notes(3)).filter(n => n.room_id === 'R2').length, 1);
  await cancel(b.id, 4);
});

test('releasing / completing a booking (system jobs) also notifies', async () => {
  const b = await book(5, 'R1', 1320, 1380);
  await watch(2, 'R1', 1320, 1380);
  await q(`update bookings set status = 'released', ended_at = now() where id = $1`, [b.id]);   // as run_booking_jobs does
  assert.equal((await notes(2)).filter(n => n.room_id === 'R1').length, 2);                   // the first R1 one + this
});

test('the student cancels own waiting watch; a cancelled watch never fires', async () => {
  const b = await book(4, 'R1', 480, 540);
  const w = await watch(2, 'R1', 480, 540);
  await rejects('select cancel_watch($1, 3)', [w.id], /not found/);         // not someone else's
  const c = (await anon('select * from cancel_watch($1, 2)', [w.id]))[0];
  assert.equal(c.status, 'cancelled');
  await rejects('select cancel_watch($1, 2)', [w.id], /already closed/);
  const before = (await notes(2)).length;
  await cancel(b.id, 4);
  assert.equal((await notes(2)).length, before);
});

test('reading a notification; only own ones', async () => {
  const [n] = await notes(2);
  await rejects('select read_notification($1, 3)', [n.id], /not found/);
  const r = (await anon('select * from read_notification($1, 2)', [n.id]))[0];
  assert.ok(r.read_at);
});

test('the browser cannot write the tables directly', async () => {
  await rejects(`insert into notifications (user_id, watch_id, room_id, start_at, end_at) values (2, 1, 'R1', now(), now() + interval '1 hour')`, [], /permission denied/);
  await rejects(`update availability_watches set status = 'active'`, [], /permission denied/);
});

test('at most max_active_watches waiting alerts per user', async () => {
  const blockers = [];
  for (const [u, room, a, b] of [[1, 'R1', 1500, 1560], [3, 'R2', 1500, 1560]]) blockers.push(await book(u, room, a, b));
  await q(`update settings set value = 2 where key = 'max_active_watches'`);
  await watch(5, 'R1', 1500, 1560);
  await watch(5, 'R2', 1500, 1560);
  await rejects(`select watch_slot('R1', 5, ${T(1500)}, ${T(1545)})`, [], /alerts waiting/);
  await q(`update settings set value = 5 where key = 'max_active_watches'`);
  for (const b of blockers) await cancel(b.id, b.user_id);
});

test('the alert keeps the email address the student gave (migration 001100)', async () => {
  const b = await book(4, 'R2', 1620, 1680);
  await rejects(`select watch_slot('R2', 3, ${T(1620)}, ${T(1680)}, 'not-an-email')`, [], /valid email/);
  const w = (await anon(`select * from watch_slot('R2', 3, ${T(1620)}, ${T(1680)}, '  Anna.K@Edu.AAU.at ')`))[0];
  assert.equal(w.email, 'anna.k@edu.aau.at');
  const again = (await anon(`select * from watch_slot('R2', 3, ${T(1620)}, ${T(1680)}, 'new@edu.aau.at')`))[0];
  assert.equal(again.id, w.id);                                             // same watch, newest address
  assert.equal((await anon('select email from v_watches where id = $1', [w.id]))[0].email, 'new@edu.aau.at');
  await cancel(b.id, 4);
  assert.equal((await notes(3)).filter(n => n.watch_id === w.id).length, 1);
});

test('alerts follow the 30-minute lead rule (migration 001200)', async () => {
  const lead = (await q(`select value from settings where key = 'min_lead_min'`))[0]?.value;
  if (!lead) return;                                                        // lead rule not in this database
  const soon = `date_bin('15 minutes', now(), 'epoch') + interval '15 min'`;   // starts in under 30 min
  await rejects(`select watch_slot('R1', 2, ${soon}, ${soon} + interval '1 hour')`, [], /can no longer be booked/);
  const ok = (await q(`select slot_bookable('R1', ${soon}, ${soon} + interval '1 hour') as ok`))[0].ok;
  assert.equal(ok, false);                                                  // never notify for such a time
});
