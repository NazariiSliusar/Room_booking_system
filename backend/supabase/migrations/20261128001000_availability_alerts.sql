-- Availability alerts: "Notify me when this time is free".
-- A student watches a booked room + time. When that time can be booked again (a booking was cancelled, released,
-- ended early, completed or moved), the database creates ONE notification for the student.
-- The notification never books anything: it links to the booking form, which checks again.
-- Number 001000: 000700 is used twice (join_requests, noise_scale) and main has 000800_camera_state.

insert into settings (key, value, note) values
  ('max_active_watches', 5, 'Availability alerts one user may have waiting at a time')
on conflict (key) do nothing;

-- status: active -> notified (fired once) / cancelled (by the student). "expired" is computed in v_watches.
create table availability_watches (
  id           bigint generated always as identity primary key,
  room_id      text not null references rooms(id),
  user_id      bigint not null references users(id),
  start_at     timestamptz not null,
  end_at       timestamptz not null,
  status       text not null default 'active' check (status in ('active', 'notified', 'cancelled')),
  created_at   timestamptz not null default now(),
  notified_at  timestamptz,
  cancelled_at timestamptz,
  check (end_at > start_at)
);
-- the same student cannot watch the same room + time twice at once
create unique index ux_watches_one_active on availability_watches(user_id, room_id, start_at, end_at) where status = 'active';
create index ix_watches_room_active on availability_watches(room_id) where status = 'active';

-- watch_id is UNIQUE: one watch can never produce a second notification, even under concurrent writes
create table notifications (
  id         bigint generated always as identity primary key,
  user_id    bigint not null references users(id),
  watch_id   bigint not null unique references availability_watches(id),
  room_id    text not null references rooms(id),
  start_at   timestamptz not null,
  end_at     timestamptz not null,
  created_at timestamptz not null default now(),
  read_at    timestamptz
);
create index ix_notifications_user on notifications(user_id, read_at);

-- Can room + time be booked right now? Same rules as check_booking / create_booking:
-- bookable room, not in the past, no overlap, no gap shorter than min_gap_min next to another booking.
create function slot_bookable(p_room text, p_start timestamptz, p_end timestamptz) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select bookable from rooms where id = p_room), false)
     and p_start >= date_bin('15 minutes', now(), 'epoch')
     and not exists (
       select 1 from bookings b
       where b.room_id = p_room and b.status = 'active'
         and (   (b.start_at < p_end and b.end_at > p_start)
              or (p_start - b.end_at > interval '0' and p_start - b.end_at < make_interval(mins => setting('min_gap_min')))
              or (b.start_at - p_end > interval '0' and b.start_at - p_end < make_interval(mins => setting('min_gap_min')))));
$$;

-- Fires every waiting watch of a room whose time is bookable now. Each watch fires at most once:
-- status goes active -> notified in the same statement, and notifications.watch_id is unique.
create function notify_free_watches(p_room text) returns integer
language plpgsql security definer set search_path = public as $$
declare
  w availability_watches;
  n integer := 0;
begin
  perform 1 from rooms where id = p_room for update;   -- same lock as booking changes and watch_slot: no lost alerts
  for w in
    select * from availability_watches
    where room_id = p_room and status = 'active' and start_at >= date_bin('15 minutes', now(), 'epoch')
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

-- A booking stopped being active (cancelled / released / completed / ended early) or moved: check the watches
-- of its old room. Covers cancel_booking, end_booking, update_booking and run_booking_jobs.
create function on_booking_freed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform notify_free_watches(old.room_id);
  return null;
end $$;

create trigger trg_bookings_notify_watches after update on bookings
for each row
when (old.status = 'active' and (new.status <> 'active'
      or (new.room_id, new.start_at, new.end_at) is distinct from (old.room_id, old.start_at, old.end_at)))
execute function on_booking_freed();

-- Watches with their current status: an active watch whose start has passed is "expired" (no cron needed).
create view v_watches with (security_invoker = true) as
select w.id, w.room_id, w.user_id, w.start_at, w.end_at,
       case when w.status = 'active' and w.start_at < date_bin('15 minutes', now(), 'epoch') then 'expired' else w.status end as status,
       w.created_at, w.notified_at, w.cancelled_at,
       n.id as notification_id, n.read_at
from availability_watches w
left join notifications n on n.watch_id = w.id;

-- UI: "Notify me when this time is free". Only for a time that is taken now; returns the (new or existing) watch.
create function watch_slot(room_id text, user_id bigint, start_at timestamptz, end_at timestamptz)
returns availability_watches
language plpgsql security definer set search_path = public as $$
declare
  w availability_watches;
begin
  if not exists (select 1 from rooms r where r.id = watch_slot.room_id and r.bookable) then
    raise exception 'This room cannot be booked';
  end if;
  if watch_slot.end_at <= watch_slot.start_at then
    raise exception 'End must be after start';
  end if;
  if watch_slot.start_at < date_bin('15 minutes', now(), 'epoch') then
    raise exception 'This time has already started';
  end if;
  perform 1 from rooms r where r.id = watch_slot.room_id for update;   -- see notify_free_watches
  select * into w from availability_watches x
  where x.user_id = watch_slot.user_id and x.room_id = watch_slot.room_id
    and x.start_at = watch_slot.start_at and x.end_at = watch_slot.end_at and x.status = 'active';
  if found then
    return w;                                                     -- already watching: no second alert
  end if;
  if slot_bookable(watch_slot.room_id, watch_slot.start_at, watch_slot.end_at) then
    raise exception 'This time is free now. Book it instead';
  end if;
  if (select count(*) from availability_watches x where x.user_id = watch_slot.user_id and x.status = 'active'
        and x.start_at >= date_bin('15 minutes', now(), 'epoch')) >= setting('max_active_watches') then
    raise exception 'You already have % alerts waiting. Cancel one first', setting('max_active_watches');
  end if;
  insert into availability_watches (room_id, user_id, start_at, end_at)
  values (watch_slot.room_id, watch_slot.user_id, watch_slot.start_at, watch_slot.end_at)
  returning * into w;
  return w;
end $$;

-- UI: cancel own waiting watch ("My bookings" -> Availability alerts).
create function cancel_watch(watch_id bigint, user_id bigint)
returns availability_watches
language plpgsql security definer set search_path = public as $$
declare
  w availability_watches;
begin
  update availability_watches set status = 'cancelled', cancelled_at = now()
  where id = cancel_watch.watch_id and availability_watches.user_id = cancel_watch.user_id and status = 'active'
  returning * into w;
  if not found then
    raise exception 'Alert not found or already closed';
  end if;
  return w;
end $$;

-- UI: the student opened or dismissed a notification.
create function read_notification(notification_id bigint, user_id bigint)
returns notifications
language plpgsql security definer set search_path = public as $$
declare
  n notifications;
begin
  update notifications set read_at = coalesce(read_at, now())
  where id = read_notification.notification_id and notifications.user_id = read_notification.user_id
  returning * into n;
  if not found then
    raise exception 'Notification not found';
  end if;
  return n;
end $$;

-- access: read through the view / table, write only through the functions (like the rest of the app)
alter table availability_watches enable row level security;
alter table notifications        enable row level security;
create policy read_all on availability_watches for select to anon, authenticated using (true);
create policy read_all on notifications        for select to anon, authenticated using (true);
revoke all on availability_watches, notifications from anon, authenticated;
grant select on availability_watches, notifications, v_watches to anon, authenticated;

revoke execute on function slot_bookable(text, timestamptz, timestamptz) from public;
revoke execute on function notify_free_watches(text) from public;
revoke execute on function on_booking_freed() from public;
revoke execute on function watch_slot(text, bigint, timestamptz, timestamptz) from public;
revoke execute on function cancel_watch(bigint, bigint) from public;
revoke execute on function read_notification(bigint, bigint) from public;
grant execute on function watch_slot(text, bigint, timestamptz, timestamptz) to anon, authenticated;
grant execute on function cancel_watch(bigint, bigint) to anon, authenticated;
grant execute on function read_notification(bigint, bigint) to anon, authenticated;
