-- Smart Campus Room Assistant: database (PostgreSQL / Supabase).
-- Runs the same on Supabase cloud, `supabase start` locally, and PGlite in the tests.
-- Times are timestamptz (stored UTC); the UI shows Europe/Vienna.
-- Booking rules are enforced here (trigger + exclusion constraint), so no client can break them.
-- Rule numbers live in `settings`; change them there. See docs/database.md.

create extension if not exists btree_gist;

-- settings
create table settings (
  key   text primary key,
  value integer not null,
  note  text not null
);

insert into settings (key, value, note) values
  ('release_after_min',     45, 'Booked room empty this long -> booking released. Test/demo: 1'),
  ('warn_before_min',       10, 'Warn the booker this many minutes before the release'),
  ('min_booking_min',       45, 'Shortest booking'),
  ('grid_min',              15, 'Bookings start and end on this grid'),
  ('min_gap_min',           30, 'Gap between two bookings of a room must be 0 or at least this'),
  ('edit_lock_min',         60, 'Edit/cancel only if the booking starts at least this much later'),
  ('reserved_lead_min',     30, 'A room shows "reserved" this long before the next booking starts'),
  ('empty_debounce_sec',    60, 'people_count must stay 0 this long before the room counts as empty'),
  ('device_offline_sec',   120, 'No message from the board this long -> offline, bookings are NOT released'),
  ('heartbeat_sec',         30, 'Board sends people_count at least this often (and on every change)'),
  ('events_retention_days',  7, 'Raw occupancy events older than this are deleted'),
  ('max_active_bookings',    1, 'Active bookings one user may hold at a time');

create function setting(k text) returns integer
language sql stable as $$ select value from settings where key = k $$;

-- places
create table buildings (
  id   text primary key,
  name text not null
);

create table floors (
  id          text primary key,
  building_id text not null references buildings(id),
  number      integer not null,         -- 0 = ground floor, -1 = basement
  name        text not null,
  sort_order  integer not null default 0,
  plan_ref    text,                     -- which floor plan the frontend draws, e.g. 'library-z3'
  is_default  boolean not null default false,
  unique (building_id, number)
);
create unique index ux_floors_one_default on floors(building_id) where is_default;

create table rooms (
  id         text primary key check (id <> ''),  -- 'Z.3.03'; boards send rooms.board_key 'Z-3-03' (board_format migration)
  floor_id   text not null references floors(id),
  name       text,
  type       text not null,
  capacity   integer not null check (capacity > 0),
  bookable   boolean not null default true,
  created_at timestamptz not null default now()
);
create index ix_rooms_floor on rooms(floor_id);

-- boards and their data
create table devices (
  id           text primary key,
  room_id      text not null references rooms(id),
  kind         text not null check (kind in ('camera', 'ble', 'motion')),
  token_hash   text,                             -- hex sha256 of the board token; NULL = no token required yet
  firmware     text,
  last_seen_at timestamptz,
  created_at   timestamptz not null default now()
);
create index ix_devices_room on devices(room_id);

-- Raw board messages, append-only. Written by ingest_event and ingest_board.
create table occupancy_events (
  id           bigint generated always as identity primary key,
  room_id      text not null references rooms(id),
  device_id    text references devices(id),
  people_count integer not null check (people_count >= 0),
  source       text not null check (source in ('camera', 'ble', 'motion')),
  ts           timestamptz,                      -- board clock (may drift, may be missing); not used for logic
  received_at  timestamptz not null default now()-- server time; all logic uses this
);
create index ix_events_room_time on occupancy_events(room_id, received_at);

create table room_state (
  room_id        text primary key references rooms(id),
  people_count   integer not null default 0,
  last_event_at  timestamptz,   -- last message from a board in the room
  last_people_at timestamptz,   -- last message with people_count > 0
  zero_since     timestamptz    -- start of the current run of 0s (NULL while people are present)
);

create function on_occupancy_event() returns trigger
language plpgsql as $$
begin
  insert into room_state as st (room_id, people_count, last_event_at, last_people_at, zero_since)
  values (new.room_id, new.people_count, new.received_at,
          case when new.people_count > 0 then new.received_at end,
          case when new.people_count = 0 then new.received_at end)
  on conflict (room_id) do update set
    people_count   = excluded.people_count,
    last_event_at  = excluded.last_event_at,
    last_people_at = case when excluded.people_count > 0 then excluded.last_event_at else st.last_people_at end,
    zero_since     = case when excluded.people_count > 0 then null else coalesce(st.zero_since, excluded.last_event_at) end;
  update devices set last_seen_at = new.received_at where id = new.device_id;
  return null;
end $$;

create trigger trg_events_update_state after insert on occupancy_events
for each row execute function on_occupancy_event();

-- people and bookings
-- No login for now: demo users; the UI picks one.
create table users (
  id           bigint generated by default as identity primary key,
  display_name text not null,
  role         text not null default 'student' check (role in ('student', 'admin')),
  created_at   timestamptz not null default now()
);

create table bookings (
  id         bigint generated always as identity primary key,
  room_id    text not null references rooms(id),
  user_id    bigint not null references users(id),
  title      text not null default '',
  start_at   timestamptz not null,
  end_at     timestamptz not null,
  status     text not null default 'active' check (status in ('active', 'cancelled', 'released', 'completed')),
  warned_at  timestamptz,      -- "will be released in 10 min" sent (once)
  ended_at   timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_at > start_at),
  -- last line of defence against double booking, even under concurrent writes
  constraint no_overlap exclude using gist (room_id with =, tstzrange(start_at, end_at) with &&) where (status = 'active')
);
create index ix_bookings_user on bookings(user_id, status);

create table booking_log (
  id         bigint generated always as identity primary key,
  booking_id bigint not null references bookings(id),
  at         timestamptz not null default now(),
  action     text not null check (action in ('created', 'changed', 'cancelled', 'warned', 'released', 'completed')),
  detail     text
);
create index ix_booking_log_booking on booking_log(booking_id);

-- booking rules
-- Error messages are short and can be shown to the user as they are.
create function check_booking() returns trigger
language plpgsql as $$
declare
  grid int := setting('grid_min') * 60;
  gap  interval := make_interval(mins => setting('min_gap_min'));
  lock_window interval := make_interval(mins => setting('edit_lock_min'));
begin
  if tg_op = 'UPDATE' then
    if old.status <> 'active' then
      raise exception 'This booking is already closed';
    end if;
    new.updated_at := now();
    -- cancelling by the user is a change: only 60+ min before start (system release/complete is always allowed)
    if new.status = 'cancelled' and old.start_at - now() < lock_window then
      raise exception 'Changes are locked less than 60 minutes before start';
    end if;
    if (new.room_id, new.start_at, new.end_at) is not distinct from (old.room_id, old.start_at, old.end_at) then
      return new;                       -- status / warned_at only
    end if;
    if old.start_at - now() < lock_window then
      raise exception 'Changes are locked less than 60 minutes before start';
    end if;
  end if;

  if new.status <> 'active' then
    return new;
  end if;

  -- one booking change per room at a time, so the gap check below cannot race
  perform 1 from rooms where id = new.room_id for update;

  if not coalesce((select bookable from rooms where id = new.room_id), false) then
    raise exception 'This room cannot be booked';
  end if;
  if extract(epoch from new.start_at)::bigint % grid <> 0 or extract(epoch from new.end_at)::bigint % grid <> 0 then
    raise exception 'Start and end must be on the 15-minute grid';
  end if;
  if new.end_at - new.start_at < make_interval(mins => setting('min_booking_min')) then
    raise exception 'Booking is shorter than the minimum length';
  end if;
  if exists (select 1 from bookings b where b.room_id = new.room_id and b.status = 'active' and b.id is distinct from new.id
             and b.start_at < new.end_at and b.end_at > new.start_at) then
    raise exception 'Room is already booked at this time';
  end if;
  if exists (select 1 from bookings b where b.room_id = new.room_id and b.status = 'active' and b.id is distinct from new.id
             and ((new.start_at - b.end_at > interval '0' and new.start_at - b.end_at < gap)
               or (b.start_at - new.end_at > interval '0' and b.start_at - new.end_at < gap))) then
    raise exception 'Would leave a gap shorter than the minimum next to another booking';
  end if;
  if tg_op = 'INSERT' then
    perform 1 from users where id = new.user_id for update;
    if (select count(*) from bookings b where b.user_id = new.user_id and b.status = 'active') >= setting('max_active_bookings') then
      raise exception 'You already have an active booking';
    end if;
  end if;
  return new;
end $$;

create trigger trg_bookings_rules before insert or update on bookings
for each row execute function check_booking();

create function log_booking() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    insert into booking_log (booking_id, action) values (new.id, 'created');
    return null;
  end if;
  if (new.room_id, new.start_at, new.end_at) is distinct from (old.room_id, old.start_at, old.end_at) then
    insert into booking_log (booking_id, action, detail)
    values (new.id, 'changed', format('%s %s-%s -> %s %s-%s', old.room_id, old.start_at, old.end_at, new.room_id, new.start_at, new.end_at));
  end if;
  if new.status <> old.status then
    insert into booking_log (booking_id, action) values (new.id, new.status);
  end if;
  if old.warned_at is null and new.warned_at is not null then
    insert into booking_log (booking_id, action) values (new.id, 'warned');
  end if;
  return null;
end $$;

create trigger trg_bookings_log after insert or update on bookings
for each row execute function log_booking();

-- computed status (never stored)
-- free | reserved | occupied | ghost | offline. empty_for counts from the later of: booking start, last time people were seen.
create view v_room_status with (security_invoker = true) as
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
         (base.last_event_at is null or base.now - base.last_event_at > base.offline_after) as is_offline,
         case when base.current_booking_id is not null and coalesce(base.people_count, 0) = 0
              then base.now - greatest(base.current_start, coalesce(base.last_people_at, '-infinity'::timestamptz))
         end as empty_for
  from base
)
select
  room_id, floor_id, capacity, bookable,
  coalesce(people_count, 0) as people_count,
  last_event_at, current_booking_id, next_booking_start,
  case
    when is_offline then 'offline'
    when coalesce(people_count, 0) > 0 then 'occupied'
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
     and zero_since is not null and now - zero_since >= debounce) as should_warn
from calc;

-- jobs (pg_cron calls this every 15 s, see the cron migration)
create function run_booking_jobs() returns void
language plpgsql security definer set search_path = public as $$
begin
  update bookings set warned_at = now()
  where warned_at is null and status = 'active'
    and id in (select current_booking_id from v_room_status where status = 'ghost' and should_warn);

  update bookings set status = 'released', ended_at = now()
  where status = 'active'
    and id in (select current_booking_id from v_room_status where status = 'ghost' and should_release);

  update bookings set status = 'completed', ended_at = now()
  where status = 'active' and end_at <= now();
end $$;

create function purge_old_events() returns void
language sql security definer set search_path = public as $$
  delete from occupancy_events
  where received_at < now() - make_interval(days => setting('events_retention_days'));
$$;

-- API (called through Supabase REST: POST /rest/v1/rpc/<name>)
-- Original contract format (docs/api-contract.md). The boards use ingest_board (board_format migration).
create function ingest_event(
  room_id text, people_count integer, source text default 'camera', ts timestamptz default null,
  device_id text default null, device_token text default null
) returns json
language plpgsql security definer set search_path = public as $$
declare
  d devices;
begin
  if not exists (select 1 from rooms r where r.id = ingest_event.room_id) then
    raise exception 'Unknown room_id %', ingest_event.room_id;
  end if;
  if ingest_event.people_count is null or ingest_event.people_count < 0 then
    raise exception 'people_count must be 0 or more';
  end if;
  if ingest_event.device_id is not null then
    select * into d from devices x where x.id = ingest_event.device_id;
    if not found or d.room_id <> ingest_event.room_id then
      raise exception 'Unknown device % for room %', ingest_event.device_id, ingest_event.room_id;
    end if;
    if d.token_hash is not null and (ingest_event.device_token is null
        or encode(sha256(convert_to(ingest_event.device_token, 'UTF8')), 'hex') <> d.token_hash) then
      raise exception 'Wrong device token';
    end if;
  elsif exists (select 1 from devices x where x.room_id = ingest_event.room_id and x.token_hash is not null) then
    raise exception 'device_id and device_token are required for this room';
  end if;

  insert into occupancy_events (room_id, device_id, people_count, source, ts)
  values (ingest_event.room_id, ingest_event.device_id, ingest_event.people_count, ingest_event.source, ingest_event.ts);
  perform run_booking_jobs();  -- react immediately (e.g. people arrived, or the empty time just ran out)
  return json_build_object('ok', true, 'received_at', now());
end $$;

-- UI: book a room. Rules are checked by the trigger; its message is returned as the error.
create function create_booking(room_id text, user_id bigint, start_at timestamptz, end_at timestamptz, title text default '')
returns bookings
language plpgsql security definer set search_path = public as $$
declare
  b bookings;
begin
  if create_booking.start_at < date_bin('15 minutes', now(), 'epoch') then
    raise exception 'Booking cannot start in the past';
  end if;
  insert into bookings (room_id, user_id, title, start_at, end_at)
  values (create_booking.room_id, create_booking.user_id, coalesce(create_booking.title, ''), create_booking.start_at, create_booking.end_at)
  returning * into b;
  return b;
end $$;

-- UI: cancel own booking (also used by "Undo").
create function cancel_booking(booking_id bigint, user_id bigint)
returns bookings
language plpgsql security definer set search_path = public as $$
declare
  b bookings;
begin
  update bookings set status = 'cancelled', ended_at = now()
  where id = cancel_booking.booking_id and bookings.user_id = cancel_booking.user_id
  returning * into b;
  if not found then
    raise exception 'Booking not found';
  end if;
  return b;
end $$;

-- access (Supabase roles anon / authenticated)
-- Browser and board use the public "anon" key: they may read what the UI shows and call the functions above.
-- Direct writes to tables, raw events and board tokens are not reachable with that key.
alter table settings         enable row level security;
alter table buildings        enable row level security;
alter table floors           enable row level security;
alter table rooms            enable row level security;
alter table devices          enable row level security;
alter table occupancy_events enable row level security;
alter table room_state       enable row level security;
alter table users            enable row level security;
alter table bookings         enable row level security;
alter table booking_log      enable row level security;

create policy read_all on settings    for select to anon, authenticated using (true);
create policy read_all on buildings   for select to anon, authenticated using (true);
create policy read_all on floors      for select to anon, authenticated using (true);
create policy read_all on rooms       for select to anon, authenticated using (true);
create policy read_all on room_state  for select to anon, authenticated using (true);
create policy read_all on users       for select to anon, authenticated using (true);
create policy read_all on bookings    for select to anon, authenticated using (true);
create policy read_all on booking_log for select to anon, authenticated using (true);
-- devices and occupancy_events: no policy -> not readable with the anon key

revoke all on all tables in schema public from anon, authenticated;
grant select on settings, buildings, floors, rooms, room_state, users, bookings, booking_log, v_room_status to anon, authenticated;

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function ingest_event(text, integer, text, timestamptz, text, text) to anon, authenticated;
grant execute on function create_booking(text, bigint, timestamptz, timestamptz, text) to anon, authenticated;
grant execute on function cancel_booking(bigint, bigint) to anon, authenticated;
grant execute on function setting(text) to anon, authenticated;  -- used by v_room_status
