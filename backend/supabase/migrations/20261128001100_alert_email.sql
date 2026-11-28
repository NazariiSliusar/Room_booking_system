-- Availability alerts: the student gives an email address for the alert ("Where should we send the email?").
-- Stored with the watch and shown in My bookings. Emails are NOT sent yet: the alert still shows on the site.
-- A mail sender (e.g. a Supabase Edge Function) can later read notifications joined with availability_watches.email.

alter table availability_watches add column email text
  check (email is null or (length(email) <= 254 and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'));

-- v_watches gets the email (new column at the end, so "create or replace" keeps the old ones)
create or replace view v_watches with (security_invoker = true) as
select w.id, w.room_id, w.user_id, w.start_at, w.end_at,
       case when w.status = 'active' and w.start_at < date_bin('15 minutes', now(), 'epoch') then 'expired' else w.status end as status,
       w.created_at, w.notified_at, w.cancelled_at,
       n.id as notification_id, n.read_at,
       w.email
from availability_watches w
left join notifications n on n.watch_id = w.id;

-- watch_slot with the email. The old 4-argument version is replaced (one function, so REST calls stay unambiguous).
drop function watch_slot(text, bigint, timestamptz, timestamptz);

create function watch_slot(room_id text, user_id bigint, start_at timestamptz, end_at timestamptz, email text default null)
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
  if watch_slot.start_at < date_bin('15 minutes', now(), 'epoch') then
    raise exception 'This time has already started';
  end if;
  perform 1 from rooms r where r.id = watch_slot.room_id for update;   -- see notify_free_watches
  select * into w from availability_watches x
  where x.user_id = watch_slot.user_id and x.room_id = watch_slot.room_id
    and x.start_at = watch_slot.start_at and x.end_at = watch_slot.end_at and x.status = 'active';
  if found then                                                  -- already watching: no second alert, keep the newest address
    if mail is not null then
      update availability_watches set email = mail where id = w.id returning * into w;
    end if;
    return w;
  end if;
  if slot_bookable(watch_slot.room_id, watch_slot.start_at, watch_slot.end_at) then
    raise exception 'This time is free now. Book it instead';
  end if;
  if (select count(*) from availability_watches x where x.user_id = watch_slot.user_id and x.status = 'active'
        and x.start_at >= date_bin('15 minutes', now(), 'epoch')) >= setting('max_active_watches') then
    raise exception 'You already have % alerts waiting. Cancel one first', setting('max_active_watches');
  end if;
  insert into availability_watches (room_id, user_id, start_at, end_at, email)
  values (watch_slot.room_id, watch_slot.user_id, watch_slot.start_at, watch_slot.end_at, mail)
  returning * into w;
  return w;
end $$;

revoke execute on function watch_slot(text, bigint, timestamptz, timestamptz, text) from public;
grant execute on function watch_slot(text, bigint, timestamptz, timestamptz, text) to anon, authenticated;
grant select on v_watches to anon, authenticated;
