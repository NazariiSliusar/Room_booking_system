-- My bookings actions: change the time of an own booking, and release an own running booking early.
-- Rules (grid, length, overlap, gap, 60-min lock) are still checked by the bookings trigger.

-- Change start/end of own booking ("Edit"). Allowed only 60+ min before the old start (trigger).
create function update_booking(booking_id bigint, user_id bigint, start_at timestamptz, end_at timestamptz)
returns bookings
language plpgsql security definer set search_path = public as $$
declare
  b bookings;
begin
  if update_booking.start_at < date_bin('15 minutes', now(), 'epoch') then
    raise exception 'Booking cannot start in the past';
  end if;
  update bookings set start_at = update_booking.start_at, end_at = update_booking.end_at
  where id = update_booking.booking_id and bookings.user_id = update_booking.user_id and status = 'active'
  returning * into b;
  if not found then
    raise exception 'Booking not found';
  end if;
  return b;
end $$;

-- Leave early ("Release room now"): ends own booking that has started, so the room is free for others right away.
create function end_booking(booking_id bigint, user_id bigint)
returns bookings
language plpgsql security definer set search_path = public as $$
declare
  b bookings;
begin
  update bookings set status = 'completed', ended_at = now()
  where id = end_booking.booking_id and bookings.user_id = end_booking.user_id
    and status = 'active' and bookings.start_at <= now()
  returning * into b;
  if not found then
    if exists (select 1 from bookings x where x.id = end_booking.booking_id and x.user_id = end_booking.user_id
               and x.status = 'active' and x.start_at > now()) then
      raise exception 'This booking has not started yet. Cancel it instead';
    end if;
    raise exception 'Booking not found';
  end if;
  return b;
end $$;

revoke execute on function update_booking(bigint, bigint, timestamptz, timestamptz) from public;
revoke execute on function end_booking(bigint, bigint) from public;
grant execute on function update_booking(bigint, bigint, timestamptz, timestamptz) to anon, authenticated;
grant execute on function end_booking(bigint, bigint) to anon, authenticated;
