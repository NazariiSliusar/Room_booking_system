-- Hardware team's board message format (POST /rest/v1/rpc/ingest_board); adds only what init.sql lacks.
-- Fields and rules: docs/database.md, "Board message (hardware team format)".

-- room key the boards use
alter table rooms add column board_key text generated always as (replace(id, '.', '-')) stored;
alter table rooms add constraint rooms_board_key_format check (board_key ~ '^[A-Za-z0-9_-]{1,23}$');
create unique index ux_rooms_board_key on rooms(board_key);

-- extra fields from the boards
alter table occupancy_events
  add column occupied    boolean,
  add column empty_for_s integer check (empty_for_s >= 0),
  add column sensor      text check (sensor in ('ok', 'starting', 'stale')),
  add column noise_db    smallint check (noise_db between 0 and 120),
  add column voice       boolean,
  add column uptime_s    integer check (uptime_s >= 0);

alter table room_state
  add column occupied       boolean,      -- board's own decision (camera + microphone); null = use people_count > 0
  add column sensor         text,         -- 'ok' | 'starting' | 'stale'; null = old message format (treated as ok)
  add column noise_db       smallint,
  add column voice          boolean,
  add column uptime_s       integer,
  add column last_stored_at timestamptz;  -- last time a message was written to occupancy_events

-- The event trigger now also copies the board fields (null for the old ingest_event format, which means "use people_count").
create or replace function on_occupancy_event() returns trigger
language plpgsql as $$
begin
  insert into room_state as st (room_id, people_count, last_event_at, last_people_at, zero_since,
                                occupied, sensor, noise_db, voice, uptime_s, last_stored_at)
  values (new.room_id, new.people_count, new.received_at,
          case when new.people_count > 0 then new.received_at end,
          case when new.people_count = 0 then new.received_at end,
          new.occupied, new.sensor, new.noise_db, new.voice, new.uptime_s, new.received_at)
  on conflict (room_id) do update set
    people_count   = excluded.people_count,
    last_event_at  = excluded.last_event_at,
    last_people_at = case when excluded.people_count > 0 then excluded.last_event_at else st.last_people_at end,
    zero_since     = case when excluded.people_count > 0 then null else coalesce(st.zero_since, excluded.last_event_at) end,
    occupied       = excluded.occupied,
    sensor         = excluded.sensor,
    noise_db       = excluded.noise_db,
    voice          = excluded.voice,
    uptime_s       = excluded.uptime_s,
    last_stored_at = excluded.last_stored_at;
  update devices set last_seen_at = new.received_at where id = new.device_id;
  return null;
end $$;

-- settings for this board
update settings set value = 15, note = 'No message from the board this long -> sensor unavailable (board sends every ~5 s)'
where key = 'device_offline_sec';
update settings set value = 5, note = 'Board sends a message at least this often (and on every change)'
where key = 'heartbeat_sec';
insert into settings (key, value, note) values
  ('event_store_sec', 30, 'Board messages go to the history on every change and at least this often; room_state is updated on every message');

-- status: sensor state and the board's "occupied"
create or replace view v_room_status with (security_invoker = true) as
with s as (
  select
    make_interval(mins => setting('release_after_min')) as release_after,
    make_interval(mins => setting('warn_before_min'))   as warn_before,
    make_interval(mins => setting('reserved_lead_min')) as reserved_lead,
    make_interval(secs => setting('empty_debounce_sec')) as debounce,
    make_interval(secs => setting('device_offline_sec')) as offline_after,
    now() as now
),
base as (
  select r.id as room_id, r.floor_id, r.capacity, r.bookable,
         st.people_count, st.last_event_at, st.last_people_at, st.zero_since,
         st.occupied as board_occupied, st.sensor, st.noise_db, st.voice,
         cur.id as current_booking_id, cur.start_at as current_start,
         (select min(b.start_at) from bookings b where b.room_id = r.id and b.status = 'active' and b.start_at > s.now) as next_booking_start,
         s.*
  from rooms r
  cross join s
  left join room_state st on st.room_id = r.id
  left join lateral (
    select b.id, b.start_at from bookings b
    where b.room_id = r.id and b.status = 'active' and b.start_at <= s.now and b.end_at > s.now
    limit 1
  ) cur on true
),
calc as (
  select base.*,
         (base.last_event_at is null or base.now - base.last_event_at > base.offline_after
            or coalesce(base.sensor, 'ok') <> 'ok') as is_offline,
         coalesce(base.board_occupied, coalesce(base.people_count, 0) > 0) as is_occupied
  from base
),
calc2 as (
  select calc.*,
         case when calc.current_booking_id is not null and not calc.is_occupied
              then calc.now - greatest(calc.current_start, coalesce(calc.last_people_at, '-infinity'::timestamptz))
         end as empty_for
  from calc
)
select
  room_id, floor_id, capacity, bookable,
  coalesce(people_count, 0) as people_count,
  last_event_at, current_booking_id, next_booking_start,
  case
    when is_offline then 'offline'
    when is_occupied then 'occupied'
    when current_booking_id is not null then 'ghost'
    when next_booking_start is not null and next_booking_start - now <= reserved_lead then 'reserved'
    else 'free'
  end as status,
  coalesce(people_count, 0) >= capacity as is_full,
  extract(epoch from empty_for)::integer as empty_for_sec,
  case when empty_for is not null then greatest(extract(epoch from release_after - empty_for)::integer, 0) end as releases_in_sec,
  (not is_offline and empty_for is not null and empty_for >= release_after
     and zero_since is not null and now - zero_since >= debounce) as should_release,
  (not is_offline and empty_for is not null and empty_for >= release_after - warn_before
     and zero_since is not null and now - zero_since >= debounce) as should_warn,
  -- new columns (appended)
  is_occupied as occupied,
  coalesce(sensor, 'ok') as sensor,
  noise_db,
  voice
from calc2;

-- endpoint for the board format
create function ingest_board(
  room text,
  people_count integer default null,
  occupied boolean default null,
  empty_for_s integer default null,
  sensor text default 'ok',
  noise_db integer default null,
  voice boolean default null,
  uptime_s integer default null,
  device_token text default null          -- not sent yet; checked when a device of the room has token_hash
) returns json
language plpgsql security definer set search_path = public as $$
declare
  rid      text;
  prev     room_state;
  is_occ   boolean;
  now_     timestamptz := now();
  changed  boolean;
begin
  -- validate
  select r.id into rid from rooms r where r.board_key = ingest_board.room or r.id = ingest_board.room;
  if rid is null then
    raise exception 'Unknown room %', ingest_board.room;
  end if;
  if ingest_board.people_count is not null and ingest_board.people_count < 0 then
    raise exception 'people_count must be 0 or more';
  end if;
  if coalesce(ingest_board.sensor, 'ok') not in ('ok', 'starting', 'stale') then
    raise exception 'sensor must be ok, starting or stale';
  end if;
  if ingest_board.empty_for_s is not null and ingest_board.empty_for_s < 0 then
    raise exception 'empty_for_s must be 0 or more';
  end if;
  if ingest_board.noise_db is not null and (ingest_board.noise_db < 0 or ingest_board.noise_db > 120) then
    raise exception 'noise_db must be between 0 and 120';
  end if;
  if exists (select 1 from devices d where d.room_id = rid and d.token_hash is not null)
     and not exists (select 1 from devices d where d.room_id = rid and d.token_hash is not null
                     and ingest_board.device_token is not null
                     and d.token_hash = encode(sha256(convert_to(ingest_board.device_token, 'UTF8')), 'hex')) then
    raise exception 'Wrong or missing device token';
  end if;

  is_occ := coalesce(ingest_board.occupied, coalesce(ingest_board.people_count, 0) > 0);
  select * into prev from room_state st where st.room_id = rid;

  -- history: on every change, otherwise at most every event_store_sec
  changed := prev.room_id is null
          or prev.last_stored_at is null
          or prev.people_count is distinct from coalesce(ingest_board.people_count, 0)
          or prev.occupied     is distinct from is_occ
          or prev.sensor       is distinct from coalesce(ingest_board.sensor, 'ok')
          or prev.voice        is distinct from ingest_board.voice
          or now_ - prev.last_stored_at >= make_interval(secs => setting('event_store_sec'));
  if changed then
    insert into occupancy_events (room_id, people_count, source, occupied, empty_for_s, sensor, noise_db, voice, uptime_s)
    values (rid, coalesce(ingest_board.people_count, 0), 'camera', is_occ, ingest_board.empty_for_s,
            coalesce(ingest_board.sensor, 'ok'), ingest_board.noise_db, ingest_board.voice, ingest_board.uptime_s);
    -- (the insert trigger updated room_state from people_count; the board's own values below take precedence)
  end if;

  -- current state from the board's point of view
  insert into room_state as st (room_id) values (rid) on conflict (room_id) do nothing;
  update room_state st set
    people_count   = coalesce(ingest_board.people_count, 0),
    occupied       = is_occ,
    sensor         = coalesce(ingest_board.sensor, 'ok'),
    noise_db       = ingest_board.noise_db,
    voice          = ingest_board.voice,
    uptime_s       = ingest_board.uptime_s,
    last_event_at  = now_,
    last_stored_at = case when changed then now_ else st.last_stored_at end,
    -- empty_for_s from the board: people were last seen empty_for_s ago
    last_people_at = case
                       when is_occ then now_
                       when ingest_board.empty_for_s is not null then now_ - make_interval(secs => ingest_board.empty_for_s)
                       else st.last_people_at
                     end,
    zero_since     = case
                       when is_occ then null
                       when ingest_board.empty_for_s is not null then now_ - make_interval(secs => ingest_board.empty_for_s)
                       else coalesce(st.zero_since, now_)
                     end
  where st.room_id = rid;

  update devices d set last_seen_at = now_ where d.room_id = rid;
  perform run_booking_jobs();
  return json_build_object('ok', true, 'room_id', rid, 'received_at', now_);
end $$;

revoke execute on function ingest_board(text, integer, boolean, integer, text, integer, boolean, integer, text) from public;
grant execute on function ingest_board(text, integer, boolean, integer, text, integer, boolean, integer, text) to anon, authenticated;
