-- Join requests: a student asks to join a running booking that still has free seats.
-- The booker decides when booking whether others may ask ("open_to_join", default: only us).
-- The request shows up on the room screen (app/room-screen.html) with Accept / Decline.
-- Free seats = rooms.capacity - people now (room_state, sent by the person-count board via ingest_board).
-- A request nobody answers expires after settings.join_request_expire_min (15) or when the booking ends.
-- Expiry is computed in the views, so no background job is needed.
-- Safe to run twice (if not exists / or replace), e.g. pasted in the SQL editor first and pushed with the CLI later.

insert into settings (key, value, note) values
  ('join_request_expire_min', 15, 'A join request nobody answered expires after this many minutes')
  on conflict (key) do nothing;

-- chosen on the booking form: false = "Only us", true = "Others can ask to join"
alter table bookings add column if not exists open_to_join boolean not null default false;

create table if not exists join_requests (
  id          bigint generated always as identity primary key,
  booking_id  bigint not null references bookings(id),
  room_id     text not null references rooms(id),
  user_id     bigint not null references users(id),
  message     text not null check (char_length(message) between 1 and 200),
  status      text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'expired', 'cancelled')),
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  answered_at timestamptz
);
create index if not exists ix_join_requests_room on join_requests(room_id, status);
create index if not exists ix_join_requests_user on join_requests(user_id, created_at desc);

-- Marks stored requests as expired (time is up, or the booking is no longer running). Called by the functions below.
create or replace function expire_join_requests() returns void
language sql security definer set search_path = public as $$
  update join_requests j set status = 'expired'
  where j.status = 'pending'
    and (j.expires_at <= now()
         or not exists (select 1 from bookings b where b.id = j.booking_id and b.status = 'active' and b.end_at > now()));
$$;

-- Requests with their current status (expired even if nobody called a function yet) and the requester's name.
-- Room screen: ?room_id=eq.Z.3.03&status=eq.pending. Requester: ?user_id=eq.<id>&order=id.desc&limit=1.
create or replace view v_join_requests with (security_invoker = true) as
select j.id, j.booking_id, j.room_id, j.user_id, u.display_name as user_name, j.message,
       case when j.status = 'pending'
             and (j.expires_at <= now() or b.status <> 'active' or b.end_at <= now()) then 'expired'
            else j.status end as status,
       j.created_at, j.expires_at, j.answered_at,
       greatest(extract(epoch from j.expires_at - now())::integer, 0) as expires_in_sec
from join_requests j
join users u on u.id = j.user_id
join bookings b on b.id = j.booking_id;

-- Students accepted for a booking in the last join_request_expire_min minutes: on their way, the board does not count them yet.
create or replace function join_on_way(booking_id bigint) returns integer
language sql stable as $$
  select count(*)::integer from join_requests j
  where j.booking_id = join_on_way.booking_id and j.status = 'accepted'
    and j.answered_at > now() - make_interval(mins => setting('join_request_expire_min'));
$$;

-- One row per room: the running booking, whether it is open to join, and the free seats.
-- free_seats = capacity - people now - accepted on their way; null when the board is offline (seats unknown).
create or replace view v_join_rooms with (security_invoker = true) as
select s.room_id, s.capacity, s.people_count, s.status,
       s.status = 'offline' as seats_unknown,
       case when s.status = 'offline' then null
            else greatest(s.capacity - s.people_count - coalesce(join_on_way(b.id), 0), 0) end as free_seats,
       b.id as booking_id, b.title as booking_title, b.user_id as booking_user_id, b.end_at as booking_end,
       coalesce(b.open_to_join, false) as open_to_join,
       (select count(*) from v_join_requests j where j.room_id = s.room_id and j.status = 'pending')::integer as pending_count
from v_room_status s
left join bookings b on b.id = s.current_booking_id;

-- Booker: open or close an own active booking for join requests (booking form, right after create_booking).
create or replace function set_booking_open(booking_id bigint, user_id bigint, open boolean)
returns bookings
language plpgsql security definer set search_path = public as $$
declare
  b bookings;
begin
  update bookings set open_to_join = coalesce(set_booking_open.open, false)
  where id = set_booking_open.booking_id and bookings.user_id = set_booking_open.user_id and status = 'active'
  returning * into b;
  if not found then
    raise exception 'Booking not found';
  end if;
  return b;
end $$;

-- Student: ask to join the booking running in a room now.
create or replace function request_join(room_id text, user_id bigint, message text)
returns join_requests
language plpgsql security definer set search_path = public as $$
declare
  b bookings;
  st v_room_status;
  msg text := btrim(coalesce(request_join.message, ''));
  r join_requests;
begin
  perform expire_join_requests();
  if char_length(msg) < 1 or char_length(msg) > 200 then
    raise exception 'Write a short message (up to 200 characters)';
  end if;
  select * into b from bookings x
  where x.room_id = request_join.room_id and x.status = 'active' and x.start_at <= now() and x.end_at > now()
  limit 1;
  if not found then
    raise exception 'Nobody has booked this room right now';
  end if;
  if not b.open_to_join then
    raise exception 'This booking is private';
  end if;
  if b.user_id = request_join.user_id then
    raise exception 'This is your own booking';
  end if;
  select * into st from v_room_status s where s.room_id = request_join.room_id;
  if st.status <> 'offline' and st.people_count + join_on_way(b.id) >= st.capacity then
    raise exception 'The room is full';
  end if;
  perform 1 from users where id = request_join.user_id for update;   -- one pending request per user, no race
  if exists (select 1 from join_requests j where j.user_id = request_join.user_id and j.status = 'pending') then
    raise exception 'You already have a request waiting for an answer';
  end if;
  insert into join_requests (booking_id, room_id, user_id, message, expires_at)
  values (b.id, request_join.room_id, request_join.user_id, msg,
          least(now() + make_interval(mins => setting('join_request_expire_min')), b.end_at))
  returning * into r;
  return r;
end $$;

-- Room screen: Accept (true) or Decline (false). No login yet: whoever has the room screen open answers.
-- Accept checks the seats again: people the board counts now + students accepted in the last
-- join_request_expire_min minutes (on their way, not counted by the board yet) must stay below the capacity.
create or replace function answer_join_request(request_id bigint, accept boolean)
returns join_requests
language plpgsql security definer set search_path = public as $$
declare
  r join_requests;
  st v_room_status;
begin
  perform expire_join_requests();
  select * into r from join_requests where id = answer_join_request.request_id;
  if found and r.status = 'pending' and answer_join_request.accept then
    perform 1 from bookings where id = r.booking_id for update;   -- two screens accepting at once cannot both take the last seat
    select * into st from v_room_status s where s.room_id = r.room_id;
    if st.status <> 'offline' and st.people_count + join_on_way(r.booking_id) >= st.capacity then
      raise exception 'The room is full';
    end if;
  end if;
  update join_requests set status = case when answer_join_request.accept then 'accepted' else 'declined' end, answered_at = now()
  where id = answer_join_request.request_id and status = 'pending'
  returning * into r;
  if not found then
    raise exception 'This request is no longer waiting (expired or answered)';
  end if;
  return r;
end $$;

-- Student: withdraw an own pending request.
create or replace function cancel_join_request(request_id bigint, user_id bigint)
returns join_requests
language plpgsql security definer set search_path = public as $$
declare
  r join_requests;
begin
  perform expire_join_requests();
  update join_requests set status = 'cancelled', answered_at = now()
  where id = cancel_join_request.request_id and join_requests.user_id = cancel_join_request.user_id and status = 'pending'
  returning * into r;
  if not found then
    raise exception 'Request not found';
  end if;
  return r;
end $$;

-- access: read through the views, write only through the functions
alter table join_requests enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'join_requests' and policyname = 'read_all') then
    create policy read_all on join_requests for select to anon, authenticated using (true);
  end if;
end $$;
grant select on join_requests, v_join_requests, v_join_rooms to anon, authenticated;

revoke execute on function expire_join_requests() from public;
revoke execute on function join_on_way(bigint) from public;
grant execute on function join_on_way(bigint) to anon, authenticated;   -- used by v_join_rooms
revoke execute on function set_booking_open(bigint, bigint, boolean) from public;
revoke execute on function request_join(text, bigint, text) from public;
revoke execute on function answer_join_request(bigint, boolean) from public;
revoke execute on function cancel_join_request(bigint, bigint) from public;
grant execute on function set_booking_open(bigint, bigint, boolean) to anon, authenticated;
grant execute on function request_join(text, bigint, text) to anon, authenticated;
grant execute on function answer_join_request(bigint, boolean) to anon, authenticated;
grant execute on function cancel_join_request(bigint, bigint) to anon, authenticated;
