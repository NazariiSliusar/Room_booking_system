create sequence if not exists guest_seq start 101;

create or replace function claim_guest() returns bigint
language plpgsql security definer set search_path = public as $$
declare
  n bigint := nextval('guest_seq');
begin
  if n > 1100 then
    raise exception 'No more guest places';   -- at most 1000 guests, so a reload loop cannot flood the table
  end if;
  insert into users (id, display_name, role) values (n, 'Guest ' || (n - 100), 'student');
  return n;
end $$;

revoke execute on function claim_guest() from public;
grant execute on function claim_guest() to anon, authenticated;
