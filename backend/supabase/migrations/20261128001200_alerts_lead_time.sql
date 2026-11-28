-- Availability alerts follow the 30-minute lead rule (20261128000900_booking_lead_and_cancel.sql):
-- a booking must start at least settings.min_lead_min minutes from now, so an alert must not fire,
-- and a watch must not be created, for a time that starts sooner than that. Such watches show as "expired".
-- Same function signatures and view columns as before, so the existing grants stay.

create or replace function alert_earliest_start() returns timestamptz
language sql stable security definer set search_path = public as $$
  select now() + make_interval(mins => coalesce(setting('min_lead_min'), 0));
$$;
revoke execute on function alert_earliest_start() from public;
grant execute on function alert_earliest_start() to anon, authenticated;   -- used by v_watches

create or replace function slot_bookable(p_room text, p_start timestamptz, p_end timestamptz) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select bookable from rooms where id = p_room), false)
     and p_start >= alert_earliest_start()
     and not exists (
       select 1 from bookings b
       where b.room_id = p_room and b.status = 'active'
         and (   (b.start_at < p_end and b.end_at > p_start)
              or (p_start - b.end_at > interval '0' and p_start - b.end_at < make_interval(mins => setting('min_gap_min')))
              or (b.start_at - p_end > interval '0' and b.start_at - p_end < make_interval(mins => setting('min_gap_min')))));
$$;

create or replace function notify_free_watches(p_room text) returns integer
language plpgsql security definer set search_path = public as $$
declare
  w availability_watches;
  n integer := 0;
begin
  perform 1 from rooms where id = p_room for update;
  for w in
    select * from availability_watches
    where room_id = p_room and status = 'active' and start_at >= alert_earliest_start()
    order by created_at
  loop
    if slot_bookable(w.room_id, w.start_at, w.end_at) then
      update availability_watches set status = 'notified', notified_at = now() where id = w.id and status = 'active';
      if found then
        insert into notifications (user_id, watch_id, room_id, start_at, end_at)
        values (w.user_id, w.id, w.room_id, w.start_at, w.end_at)
        on conflict (watch_id) do nothing;
        n := n + 1;
      end if;
    end if;
  end loop;
  return n;
end $$;

create or replace view v_watches with (security_invoker = true) as
select w.id, w.room_id, w.user_id, w.start_at, w.end_at,
       case when w.status = 'active' and w.start_at < alert_earliest_start() then 'expired' else w.status end as status,
       w.created_at, w.notified_at, w.cancelled_at,
       n.id as notification_id, n.read_at,
       w.email
from availability_watches w
left join notifications n on n.watch_id = w.id;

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
