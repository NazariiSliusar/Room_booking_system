-- Booking rules changed (2026-11-28):
--   * a booking must be made at least settings.min_lead_min (30) minutes before it starts
--     (before: it could start in the current 15-minute slot);
--   * cancelling is allowed at any time (before: only 60+ min before start).
-- Changing the time of a booking (Edit) keeps the 60-minute lock (settings.edit_lock_min),
-- and a changed start time must also be at least min_lead_min ahead.
-- Same function signatures as before, so the existing grants stay.

insert into settings (key, value, note) values
  ('min_lead_min', 30, 'A booking must be made at least this many minutes before it starts')
on conflict (key) do nothing;

create or replace function create_booking(room_id text, user_id bigint, start_at timestamptz, end_at timestamptz, title text default '')
returns bookings
language plpgsql security definer set search_path = public as $$
declare
  b bookings;
begin
  if create_booking.start_at < now() + make_interval(mins => setting('min_lead_min')) then
    raise exception 'Book at least % minutes before the start', setting('min_lead_min');
  end if;
  insert into bookings (room_id, user_id, title, start_at, end_at)
  values (create_booking.room_id, create_booking.user_id, coalesce(create_booking.title, ''), create_booking.start_at, create_booking.end_at)
  returning * into b;
  return b;
end $$;

create or replace function update_booking(booking_id bigint, user_id bigint, start_at timestamptz, end_at timestamptz)
returns bookings
language plpgsql security definer set search_path = public as $$
declare
  b bookings;
begin
  if update_booking.start_at < now() + make_interval(mins => setting('min_lead_min')) then
    raise exception 'The new start must be at least % minutes from now', setting('min_lead_min');
  end if;
  update bookings set start_at = update_booking.start_at, end_at = update_booking.end_at
  where id = update_booking.booking_id and bookings.user_id = update_booking.user_id and status = 'active'
  returning * into b;
  if not found then
    raise exception 'Booking not found';
  end if;
  return b;
end $$;

create or replace function check_booking() returns trigger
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
    -- cancelling is allowed at any time (rule changed 2026-11-28); only time changes keep the edit lock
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
