-- Fix: assign_nfc_card failed with 42702 "column reference card_uid is ambiguous".
-- Its parameter is called card_uid, like the column, so "on conflict (card_uid)" could
-- mean either. Naming the primary key constraint removes the ambiguity. Same behaviour otherwise.

create or replace function assign_nfc_card(card_uid text, user_id bigint, active boolean default true, label text default null)
returns nfc_cards
language plpgsql security definer set search_path = public as $$
declare
  uid text := normalize_card_uid(assign_nfc_card.card_uid);
  card nfc_cards;
begin
  if uid = '' then
    raise exception 'card_uid is required';
  end if;
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'Only a trusted service role can assign NFC cards';
  end if;
  if not exists (select 1 from users u where u.id = assign_nfc_card.user_id) then
    raise exception 'Unknown user_id %', assign_nfc_card.user_id;
  end if;

  insert into nfc_cards as c (card_uid, user_id, active, label)
  values (uid, assign_nfc_card.user_id, assign_nfc_card.active, assign_nfc_card.label)
  on conflict on constraint nfc_cards_pkey do update set
    user_id = excluded.user_id,
    active  = excluded.active,
    label   = excluded.label
  returning c.* into card;
  return card;
end $$;

-- create or replace keeps the grants, but restate them so this file is self-contained
revoke execute on function assign_nfc_card(text, bigint, boolean, text) from public, anon, authenticated;
grant execute on function assign_nfc_card(text, bigint, boolean, text) to service_role;
