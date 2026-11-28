-- NFC card attendance: maps physical cards to users and stores every successful scan.

create table nfc_readers (
  id          text primary key,
  room_id     text references rooms(id),
  name        text,
  token_hash  text,
  last_seen_at timestamptz,
  created_at  timestamptz not null default now()
);

create table nfc_cards (
  card_uid  text primary key check (card_uid <> ''),
  user_id   bigint not null references users(id),
  active    boolean not null default true,
  label     text,
  created_at timestamptz not null default now()
);
create index ix_nfc_cards_user on nfc_cards(user_id);

create table nfc_attendance (
  id                 bigint generated always as identity primary key,
  card_uid           text not null references nfc_cards(card_uid),
  user_id            bigint not null references users(id),
  user_display_name  text not null,
  reader_id          text references nfc_readers(id),
  room_id            text references rooms(id),
  scanned_at         timestamptz not null default now(),
  received_at        timestamptz not null default now()
);
create index ix_nfc_attendance_time on nfc_attendance(scanned_at desc);
create index ix_nfc_attendance_user on nfc_attendance(user_id, scanned_at desc);

create function normalize_card_uid(card_uid text)
returns text
language sql immutable strict as $$
  select upper(regexp_replace(card_uid, '[^A-Za-z0-9]', '', 'g'))
$$;

create function assign_nfc_card(card_uid text, user_id bigint, active boolean default true, label text default null)
returns nfc_cards
language plpgsql security definer set search_path = public as $$
declare
  uid text := normalize_card_uid(assign_nfc_card.card_uid);
  card nfc_cards;
begin
  if uid = '' then
    raise exception 'card_uid is required';
  end if;
  if session_user not in ('postgres', 'service_role') then
    raise exception 'Only a trusted service role can assign NFC cards';
  end if;
  if not exists (select 1 from users u where u.id = assign_nfc_card.user_id) then
    raise exception 'Unknown user_id %', assign_nfc_card.user_id;
  end if;

  insert into nfc_cards(card_uid, user_id, active, label)
  values (uid, assign_nfc_card.user_id, assign_nfc_card.active, assign_nfc_card.label)
  on conflict (card_uid) do update set
    user_id = excluded.user_id,
    active = excluded.active,
    label = excluded.label
  returning * into card;
  return card;
end $$;

create function record_nfc_scan(card_uid text, reader_id text default null, reader_token text default null)
returns json
language plpgsql security definer set search_path = public as $$
declare
  uid text := normalize_card_uid(record_nfc_scan.card_uid);
  card nfc_cards;
  reader nfc_readers;
  name text;
  now_ timestamptz := now();
  event_id bigint;
begin
  if uid = '' then
    raise exception 'card_uid is required';
  end if;

  select c.* into card
  from nfc_cards c
  where c.card_uid = uid;

  if not found or not card.active then
    raise exception 'Unknown or inactive NFC card';
  end if;

  if record_nfc_scan.reader_id is null then
    raise exception 'reader_id is required';
  end if;

  select r.* into reader
  from nfc_readers r
  where r.id = record_nfc_scan.reader_id;
  if not found then
    raise exception 'Unknown NFC reader';
  end if;
  if reader.token_hash is null
     or record_nfc_scan.reader_token is null
     or reader.token_hash <> encode(sha256(convert_to(record_nfc_scan.reader_token, 'UTF8')), 'hex') then
    raise exception 'Wrong or missing reader token';
  end if;

  select u.display_name into name
  from users u
  where u.id = card.user_id;

  insert into nfc_attendance(card_uid, user_id, user_display_name, reader_id, room_id, scanned_at, received_at)
  values (uid, card.user_id, name,
          reader.id, reader.room_id, now_, now_)
  returning id into event_id;

  if reader.id is not null then
    update nfc_readers
    set last_seen_at = now_
    where id = reader.id;
  end if;

  return json_build_object(
    'ok', true,
    'attendance_id', event_id,
    'card_uid', uid,
    'user_id', card.user_id,
    'display_name', name,
    'reader_id', reader.id,
    'scanned_at', now_
  );
end $$;

create function register_nfc_reader(reader_id text, room_id text default null, reader_token text)
returns nfc_readers
language plpgsql security definer set search_path = public as $$
declare
  registered nfc_readers;
begin
  if session_user not in ('postgres', 'service_role') then
    raise exception 'Only a trusted service role can register NFC readers';
  end if;
  if coalesce(trim(register_nfc_reader.reader_id), '') = '' then
    raise exception 'reader_id is required';
  end if;
  if coalesce(register_nfc_reader.reader_token, '') = '' then
    raise exception 'reader_token is required';
  end if;
  if register_nfc_reader.room_id is not null
     and not exists (select 1 from rooms r where r.id = register_nfc_reader.room_id) then
    raise exception 'Unknown room_id %', register_nfc_reader.room_id;
  end if;

  insert into nfc_readers(id, room_id, name, token_hash)
  values (
    register_nfc_reader.reader_id,
    register_nfc_reader.room_id,
    register_nfc_reader.reader_id,
    encode(sha256(convert_to(register_nfc_reader.reader_token, 'UTF8')), 'hex')
  )
  on conflict (id) do update set
    room_id = excluded.room_id,
    name = excluded.name,
    token_hash = excluded.token_hash
  returning * into registered;

  return registered;
end $$;

create view v_nfc_attendance with (security_invoker = true) as
select id, card_uid, user_id, user_display_name, reader_id, room_id, scanned_at, received_at
from nfc_attendance;

alter table nfc_readers enable row level security;
alter table nfc_cards enable row level security;
alter table nfc_attendance enable row level security;

revoke all on nfc_readers, nfc_cards, nfc_attendance from anon, authenticated;
revoke all on v_nfc_attendance from anon, authenticated;

revoke execute on function normalize_card_uid(text) from public, anon, authenticated;
revoke execute on function assign_nfc_card(text, bigint, boolean, text) from public, anon, authenticated;
revoke execute on function record_nfc_scan(text, text, text) from public, anon, authenticated;
revoke execute on function register_nfc_reader(text, text, text) from public, anon, authenticated;
grant execute on function assign_nfc_card(text, bigint, boolean, text) to service_role;
grant execute on function record_nfc_scan(text, text, text) to anon, authenticated;
grant execute on function register_nfc_reader(text, text, text) to service_role;

