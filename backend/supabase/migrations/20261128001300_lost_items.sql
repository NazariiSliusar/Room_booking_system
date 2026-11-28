-- Lost & found per room (the third problem in the Infineon brief: "lost items").
-- Anyone can report something they found in a room or lost there; the room shows it on the
-- map (red ring) and in the room panel; the owner / staff marks it "returned".
-- Only a short description is stored (no photos, no names): the UI asks not to enter
-- personal data. Writes go through the two functions below; the anon key can only read.

create table if not exists lost_items (
  id           bigint generated always as identity primary key,
  room_id      text not null references rooms(id),
  kind         text not null check (kind in ('found', 'lost')),
  description  text not null check (char_length(description) between 2 and 120),
  status       text not null default 'open' check (status in ('open', 'returned')),
  reported_by  bigint references users(id),
  created_at   timestamptz not null default now(),
  resolved_at  timestamptz
);
create index if not exists ix_lost_items_open on lost_items(room_id) where status = 'open';

-- Report an item. kind: 'found' (I found something here) or 'lost' (I lost something here).
create or replace function report_lost_item(room_id text, kind text, description text, user_id bigint default null)
returns lost_items
language plpgsql security definer set search_path = public as $$
declare
  d   text := btrim(regexp_replace(coalesce(report_lost_item.description, ''), '\s+', ' ', 'g'));
  row lost_items;
begin
  if not exists (select 1 from rooms r where r.id = report_lost_item.room_id) then
    raise exception 'Unknown room %', report_lost_item.room_id;
  end if;
  if report_lost_item.kind not in ('found', 'lost') then
    raise exception 'kind must be found or lost';
  end if;
  if char_length(d) < 2 or char_length(d) > 120 then
    raise exception 'Describe the item in 2 to 120 characters';
  end if;
  -- keep the list readable and stop accidental floods
  if (select count(*) from lost_items li where li.room_id = report_lost_item.room_id and li.status = 'open') >= 20 then
    raise exception 'Too many open items in this room; mark some as returned first';
  end if;
  insert into lost_items (room_id, kind, description, reported_by)
  values (report_lost_item.room_id, report_lost_item.kind, d, report_lost_item.user_id)
  returning * into row;
  return row;
end $$;

-- Mark an item as returned (picked up / found again).
create or replace function resolve_lost_item(item_id bigint)
returns lost_items
language plpgsql security definer set search_path = public as $$
declare
  row lost_items;
begin
  update lost_items set status = 'returned', resolved_at = now()
  where id = resolve_lost_item.item_id and status = 'open'
  returning * into row;
  if not found then
    raise exception 'Item not found or already returned';
  end if;
  return row;
end $$;

alter table lost_items enable row level security;
drop policy if exists read_all on lost_items;
create policy read_all on lost_items for select to anon, authenticated using (true);
grant select on lost_items to anon, authenticated;

revoke execute on function report_lost_item(text, text, text, bigint) from public;
revoke execute on function resolve_lost_item(bigint) from public;
grant execute on function report_lost_item(text, text, text, bigint) to anon, authenticated;
grant execute on function resolve_lost_item(bigint) to anon, authenticated;
