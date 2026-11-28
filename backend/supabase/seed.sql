-- Demo data: rooms from the design (library floor Z.3, building B3 floor 2), one camera board per room, demo users,
-- and bookings placed relative to the moment the seed runs, so the statuses match the design right away:
--   Z.3.03 ghost, Z.3.04b / Z.3.01a occupied, Z.3.04d / Z.3.01b reserved, Z.3.02b offline (board silent).
-- Boards go "offline" 15 s after seeding unless the simulator (or a real board) keeps sending data.
-- `supabase db reset` runs the migrations and then this file.

insert into buildings (id, name) values
  ('Z',  'Library (Z)'),
  ('B3', 'Building B3');

insert into floors (id, building_id, number, name, sort_order, plan_ref, is_default) values
  ('Z.1',  'Z',  1, 'Library, floor 1', 1, null,         false),
  ('Z.2',  'Z',  2, 'Library, floor 2', 2, null,         false),
  ('Z.3',  'Z',  3, 'Library, floor 3', 3, 'library-z3', true),
  ('B3.1', 'B3', 1, 'Floor 1',          1, null,         false),
  ('B3.2', 'B3', 2, 'Floor 2',          2, null,         true),
  ('B3.3', 'B3', 3, 'Floor 3',          3, null,         false);

insert into rooms (id, floor_id, name, type, capacity, bookable) values
  ('Z.3.04c',  'Z.3',  null,               'Group room',         6,  true),
  ('Z.3.04b',  'Z.3',  null,               'Group room',         6,  true),
  ('Z.3.04d',  'Z.3',  null,               'Group room',         6,  true),
  ('Z.3.04a',  'Z.3',  null,               'Group room',         6,  true),
  ('Z.3.02b',  'Z.3',  null,               'Study room',         4,  true),
  ('Z.3.03',   'Z.3',  null,               'Group room',         8,  true),
  ('Z.3.01c',  'Z.3',  null,               'Project area',       12, true),
  ('Z.3.01a',  'Z.3',  null,               'Study room',         4,  true),
  ('Z.3.01b',  'Z.3',  null,               'Study room',         4,  true),
  ('Z.3.LS',   'Z.3',  'Stiller Lesesaal', 'Quiet reading room', 40, false),
  ('B3.2.101', 'B3.2', null,               'Study room',         4,  true),
  ('B3.2.102', 'B3.2', null,               'Group room',         12, true),
  ('B3.2.104', 'B3.2', null,               'Seminar room',       8,  true),
  ('B3.2.110', 'B3.2', 'Lecture Hall',     'Lecture hall',       60, true);

-- one camera board per room (no token yet: set token_hash to require one)
insert into devices (id, room_id, kind)
select 'cam-' || id, id, 'camera' from rooms;

insert into users (id, display_name, role) values
  (1, 'Demo student 1', 'student'),
  (2, 'Demo student 2', 'student'),
  (3, 'Demo student 3', 'student'),
  (4, 'Demo student 4', 'student'),
  (5, 'Demo student 5', 'student'),
  (6, 'Demo student 6', 'student'),
  (7, 'Demo student 7', 'student'),
  (8, 'Demo admin',     'admin');
select setval(pg_get_serial_sequence('users', 'id'), 8);

-- Bookings relative to the current 15-minute slot g. One active booking per user (max_active_bookings = 1).
insert into bookings (room_id, user_id, title, start_at, end_at)
select room_id, user_id, title, g + make_interval(mins => s), g + make_interval(mins => e)
from (select date_bin('15 minutes', now(), 'epoch') as g) t,
     (values
       ('Z.3.03',   1, 'Workshop',       -30, 60),   -- started 30 min ago, nobody came -> ghost
       ('Z.3.04b',  2, 'Software Eng.',  -15, 60),   -- people inside -> occupied
       ('Z.3.01a',  3, 'Tutorial',       -60, 30),
       ('Z.3.04d',  4, 'Study group',     30, 120),  -- starts within 30 min -> reserved
       ('Z.3.01b',  5, 'Thesis meeting',  15, 105),
       ('B3.2.102', 6, 'Software Arch',  -15, 75),
       ('B3.2.104', 7, 'Workshop',       -30, 60)    -- ghost in B3 too
     ) as v(room_id, user_id, title, s, e);

-- What the boards reported: older messages for the "empty since" history, then a fresh heartbeat (1 s ago; rooms go offline 15 s after seeding without a board or the simulator).
insert into occupancy_events (room_id, device_id, people_count, source, ts, received_at)
select room_id, 'cam-' || room_id, people, 'camera', now() - make_interval(secs => ago), now() - make_interval(secs => ago)
from (values
  ('Z.3.03',   2,  3600),   -- the previous group left an hour ago
  ('Z.3.03',   0,  2400),
  ('Z.3.03',   0,  1),
  ('Z.3.04b',  5,  1),
  ('Z.3.01a',  3,  1),
  ('Z.3.04d',  0,  1),
  ('Z.3.01b',  0,  1),
  ('Z.3.04c',  0,  1),
  ('Z.3.04a',  0,  1),
  ('Z.3.01c',  0,  1),
  ('Z.3.LS',   23, 1),
  -- Z.3.02b: no messages -> offline
  ('B3.2.101', 0,  1),
  ('B3.2.102', 8,  1),
  ('B3.2.104', 0,  2400),
  ('B3.2.104', 0,  1),
  ('B3.2.110', 42, 1)      -- people but no booking -> occupied, still bookable
) as v(room_id, people, ago)
order by ago desc;
