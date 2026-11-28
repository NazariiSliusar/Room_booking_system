-- Availability alerts, two fixes found in testing:
--   * an alert cannot be set on a time the same user has booked (it would fire when they cancel their own booking);
--   * an alert that already fired ("Free now") can be removed from the list (cancel_watch also closes 'notified').

create or replace function watch_slot(room_id text, user_id bigint, start_at timestamptz, end_at timestamptz, email text default null)
returns availability_watches
language plpgsql security definer set search_path = public as $$
declare
  w availability_watches;
  mail text := nullif(lower(trim(watch_slot.email)), '');
begin
  if mail is not null and (length(mail) > 254 or mail !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$') then
    raise exception 'Enter a valid email address';
  end if;
  if not exists (select 1 from rooms r where r.id = watch_slot.room_id and r.bookable) then
    raise exception 'This room cannot be booked';
  end if;
  if watch_slot.end_at <= watch_slot.start_at then
    raise exception 'End must be after start';
  end if;
  if watch_slot.start_at < alert_earliest_start() then
    raise exception 'This time starts in less than % minutes and can no longer be booked', coalesce(setting('min_lead_min'), 0);
  end if;
  perform 1 from rooms r where r.id = watch_slot.room_id for update;
  if exists (select 1 from bookings b
             where b.room_id = watch_slot.room_id and b.user_id = watch_slot.user_id and b.status = 'active'
               and b.start_at < watch_slot.end_at and b.end_at > watch_slot.start_at) then
    raise exception 'This time is already your booking';
  end if;
  select * into w from availability_watches x
  where x.user_id = watch_slot.user_id and x.room_id = watch_slot.room_id
    and x.start_at = watch_slot.start_at and x.end_at = watch_slot.end_at and x.status = 'active';
  if found then
    if mail is not null then
      update availability_watches set email = mail where id = w.id returning * into w;
    end if;
    return w;
  end if;
  if slot_bookable(watch_slot.room_id, watch_slot.start_at, watch_slot.end_at) then
    raise exception 'This time is free now. Book it instead';
  end if;
  if (select count(*) from availability_watches x where x.user_id = watch_slot.user_id and x.status = 'active'
        and x.start_at >= alert_earliest_start()) >= setting('max_active_watches') then
    raise exception 'You already have % alerts waiting. Cancel one first', setting('max_active_watches');
  end if;
  insert into availability_watches (room_id, user_id, start_at, end_at, email)
  values (watch_slot.room_id, watch_slot.user_id, watch_slot.start_at, watch_slot.end_at, mail)
  returning * into w;
  return w;
end $$;

create or replace function cancel_watch(watch_id bigint, user_id bigint)
returns availability_watches
language plpgsql security definer set search_path = public as $$
declare
  w availability_watches;
begin
  update availability_watches set status = 'cancelled', cancelled_at = now()
  where id = cancel_watch.watch_id and availability_watches.user_id = cancel_watch.user_id and status in ('active', 'notified')
  returning * into w;
  if not found then
    raise exception 'Alert not found or already closed';
  end if;
  return w;
end $$;
