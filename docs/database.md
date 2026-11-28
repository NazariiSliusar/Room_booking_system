# Database

PostgreSQL on **Supabase**. The same files run in three places:

| Where | What for | How |
|---|---|---|
| Supabase cloud | shared team database, ESP32 / board over the internet | push the migrations to the project |
| Your PC (`supabase start`) | local testing, demo fallback without internet | Docker Desktop + Supabase CLI |
| PGlite (in Node) | automated tests | `cd backend && npm install && npm test` |

Files:
- `backend/supabase/migrations/20261128000000_init.sql` — tables, rules, status view, API functions, access rules
- `backend/supabase/migrations/20261128000100_cron.sql` — background jobs (pg_cron)
- `backend/supabase/migrations/20261128000200_board_format.sql` — the hardware team's message format (`ingest_board`)
- `backend/supabase/migrations/20261128000400_nfc_attendance.sql` — NFC card mappings and attendance events
- `backend/supabase/seed.sql` — demo data (rooms from the design, boards, demo users, bookings around "now")
- `backend/tests/db.test.mjs` — tests

```
board / simulator ──HTTPS POST /rest/v1/rpc/ingest_board──▶ Supabase ◀── web app (REST: views + rpc)
```

The board and the simulator call the same function with the same JSON, so the database cannot tell them apart.

## Board message (hardware team format) — use this one

Every ~5 s and immediately on changes:

```
POST https://rymdfyoyeizpxgaxywjl.supabase.co/rest/v1/rpc/ingest_board
apikey: <anon public key>
Content-Type: application/json

{"room":"Z-3-03","people_count":2,"occupied":true,"empty_for_s":0,"sensor":"ok","noise_db":41,"voice":true,"uptime_s":120}
```

| Field | Use |
|---|---|
| `room` | `rooms.board_key`: the site id with `-` instead of `.` (`Z.3.03` → `Z-3-03`), because the board allows only `A-Z a-z 0-9 - _` (≤ 23). The site id itself is accepted too. |
| `occupied` | Decides occupied / empty (camera + microphone). If missing: `people_count > 0`. |
| `people_count` | Shown in the UI, used for "full" (`people_count >= capacity`). |
| `empty_for_s` | Seconds empty in a row, counted by the board → "last people seen" = now − `empty_for_s`. The release still counts from the later of that and the booking start; release at 45 min (`settings.release_after_min`). |
| `sensor` | `ok` / `starting` / `stale`. Anything but `ok` → status `offline` ("sensor unavailable"), the room is never treated as empty. |
| `noise_db`, `voice` | Stored and shown (may be null: no microphone). No audio, only level and yes/no. |
| `uptime_s` | Stored (shows reboots). |

- No message for 15 s (`settings.device_offline_sec`) → `offline` as well.
- History (`occupancy_events`) keeps every change plus one message per 30 s (`settings.event_store_sec`), so 5-second
  heartbeats do not fill the free plan; `room_state` is updated on every message.
- Answer: `{"ok": true, "room_id": "Z.3.03", "received_at": "..."}`; errors are HTTP 400 with a message
  (`Unknown room A-101`, `sensor must be ok, starting or stale`, ...).
- Optional `device_token` works like below once a token is set for a board of that room.

## Board message (original contract format)

```
POST https://<project>.supabase.co/rest/v1/rpc/ingest_event
apikey: <anon key>
Content-Type: application/json

{ "room_id": "Z.3.03", "people_count": 0, "source": "camera", "ts": "2026-11-28T12:00:00Z",
  "device_id": "cam-Z.3.03", "device_token": "..." }
```

- Same fields as `docs/api-contract.md`, plus `device_id` and `device_token` (needed only when the board has a token).
- `ts` is optional; the database uses its own receive time for all logic (the ESP32 clock is not trusted).
- Send on every change of `people_count` and at least every 30 s.
- HTTPS is required. For a quick test `setInsecure()` works; for the demo embed the Supabase root certificate.
- Board token: store `encode(sha256('<token>'), 'hex')` in `devices.token_hash`; from then on that board must send `device_token`.
- Errors come back as HTTP 400 with a message: unknown room, negative count, unknown device, wrong token.

## Decisions

| Topic | Decision |
|---|---|
| Engine | PostgreSQL (Supabase). Rules are enforced in the database (trigger + exclusion constraint). |
| Time | `timestamptz` (UTC). Shown in Europe/Vienna. |
| Test / demo mode | `update settings set value = 1 where key = 'release_after_min'` → empty bookings released after 1 min. |
| Room id | `Z.3.03` format everywhere: database, board message, UI. |
| Gap between bookings | 0 or at least `min_gap_min` = 30 (may change: edit `settings`). |
| "Empty for 45 min" | Counted from the later of: booking start, last time people were seen. |
| Warning | Once at `release_after_min - warn_before_min` (35 min); `bookings.warned_at`. |
| People, no booking | Status `occupied`, but the room can still be booked. |
| Sensor noise | Empty only after `people_count = 0` for `empty_debounce_sec` = 60 s. |
| Board offline | No message for `device_offline_sec` = 120 s → `offline`; bookings are never released without fresh data. |
| Board messages | On every change and at least every 30 s (heartbeat). Raw events kept 7 days. |
| More people than seats | Stored as is; `is_full` in the status view → "Book this room" blocked. |
| Login | None for now; demo users, the UI passes `user_id`. |
| Bookings per user | At most 1 active (`max_active_bookings`). |
| Privacy | Only head counts. No images, nothing about who is in a room. Users: display name and role. |
| Double booking | Impossible: trigger check under a row lock, plus the `no_overlap` exclusion constraint as a last line of defence. |
| Floor plan | Drawing stays in the frontend; `floors.plan_ref` says which plan. |

## Tables

| Table | Holds |
|---|---|
| `settings` | Rule numbers (release time, gap, min length, grid, lock, debounce, offline timeout, retention, per-user limit). |
| `buildings` | `Z`, `B3`. |
| `floors` | Floors per building: number (0 = ground floor), display name, `is_default` (one per building), `plan_ref`. |
| `rooms` | `Z.3.03`, floor, type, capacity, `bookable` (quiet reading room: false). |
| `devices` | Boards: id, room, kind, `token_hash`, `last_seen_at`. |
| `occupancy_events` | Every board message, append-only: room, count, source, board time `ts`, server time `received_at`. |
| `room_state` | One row per room, updated by a trigger on each message: people now, last message, last people seen, zero since. |
| `users` | Demo users: display name, role. |
| `bookings` | Room, user, title, start/end, status `active` → `cancelled` / `released` / `completed`, `warned_at`, `ended_at`. |
| `booking_log` | Filled by a trigger: created, changed, cancelled, warned, released, completed. Feeds "History". |

## Status (computed, never stored)

View `v_room_status`, one row per room, in this order:

1. `offline` — no board message for 120 s (or never).
2. `occupied` — people in the room (with or without a booking).
3. `ghost` — a booking is running and the room is empty; `releases_in_sec` = seconds left.
4. `reserved` — next booking starts within 30 min.
5. `free`.

Also: `is_full`, `empty_for_sec`, `releases_in_sec`, and `should_warn` / `should_release` (only true with an online board and a stable 0).

## API (Supabase REST, anon key)

| Call | Who | Does |
|---|---|---|
| `POST /rest/v1/rpc/ingest_event` | board, simulator | stores a board message, reacts immediately (release / warn) |
| `POST /rest/v1/rpc/create_booking` `{room_id, user_id, start_at, end_at, title}` | UI | books a room; rule violations return the message below |
| `POST /rest/v1/rpc/cancel_booking` `{booking_id, user_id}` | UI ("Cancel", "Undo") | cancels own booking, at any time |
| `GET /rest/v1/v_room_status?floor_id=eq.Z.3` | UI | live status per room |
| `GET /rest/v1/rooms`, `floors`, `buildings`, `bookings`, `booking_log`, `room_state`, `users`, `settings` | UI | read only |

Access (RLS): with the anon key you can read the tables above and call the three functions. You cannot write tables
directly, and `devices` (tokens) and `occupancy_events` (raw data) are not readable at all.

## Rules enforced by the database

| Rule | Message |
|---|---|
| room must be bookable | `This room cannot be booked` |
| start/end on the 15-min grid | `Start and end must be on the 15-minute grid` |
| at least 45 min | `Booking is shorter than the minimum length` |
| no overlap | `Room is already booked at this time` |
| gap to neighbours 0 or ≥ 30 min | `Would leave a gap shorter than the minimum next to another booking` |
| one active booking per user | `You already have an active booking` |
| change the time only 60+ min before start (cancel: any time) | `Changes are locked less than 60 minutes before start` |
| closed bookings stay closed | `This booking is already closed` |
| (create_booking / update_booking) start at least 30 min from now (`min_lead_min`) | `Book at least 30 minutes before the start` |

## Background jobs

`run_booking_jobs()` warns, releases empty bookings and completes finished ones. It runs:
- every 15 s via pg_cron (`20261128000100_cron.sql`; on the cloud project enable pg_cron under Database → Extensions if needed),
- after every board message (inside `ingest_event`).

`purge_old_events()` deletes raw messages older than 7 days, nightly.

## Running

Tests (no Docker, no internet):
```
cd backend
npm install
npm test
```

Local Supabase (needs Docker Desktop and the Supabase CLI):
```
supabase init --workdir backend      # once, creates backend/supabase/config.toml
supabase start --workdir backend     # starts Postgres + REST API, prints the local URL and keys
supabase db reset --workdir backend  # applies the migrations and seed.sql
```

Cloud project:
```
supabase link --project-ref <ref> --workdir backend
supabase db push --workdir backend   # migrations only; run seed.sql in the SQL editor for demo data
```

## Join requests

Migration `20261128000700_join_requests.sql`. A student asks to join a running booking that has free seats;
the request shows up on the room screen (`app/room-screen.html?room=Z.3.03`) with Accept / Decline.

| Piece | What |
|---|---|
| `bookings.open_to_join` | Chosen on the booking form: `false` = "Only us" (default), `true` = "Others can ask to join". |
| `join_requests` | Room, booking, user, message (1–200 chars), status `pending` → `accepted` / `declined` / `expired` / `cancelled`. |
| `v_join_rooms` | Per room: running booking, `open_to_join`, `free_seats` = capacity − people now − students accepted in the last 15 min (on their way; null when the board is offline), `pending_count`. |
| `v_join_requests` | Requests with the requester's name; `pending` turns `expired` after `settings.join_request_expire_min` (15) or when the booking ends. |
| `POST /rest/v1/rpc/set_booking_open` `{booking_id, user_id, open}` | Booker opens/closes an own active booking. |
| `POST /rest/v1/rpc/request_join` `{room_id, user_id, message}` | One pending request per user; rejects private, own, full or unbooked rooms. |
| `POST /rest/v1/rpc/answer_join_request` `{request_id, accept}` | Room screen. Accept checks the seats again (`The room is full`). No login yet: whoever has the screen open answers. |
| `POST /rest/v1/rpc/cancel_join_request` `{request_id, user_id}` | Requester withdraws a pending request. |

Tests: `backend/tests/join_requests.test.mjs` (`npm install @electric-sql/pglite`, then `node --test tests/join_requests.test.mjs` in `backend`).

The room screen asks every 3 s; the requester's room panel every 5 s (`refreshMs`). Testing as another demo user:
add `?user=2` to a page address once; that browser tab then acts as user 2.

## Open points

- `docs/booking-rules.md` still says the minimum gap is 45 min; the database uses 30 (`settings.min_gap_min`).
- The web app (`app/js/api.js`) still reads stubs / `GET /ui/{page}`; it needs to be switched to these Supabase calls.

## Availability alerts

Migration `20261128001000_availability_alerts.sql`. When the chosen time is booked, the booking form offers
"Notify me when this time is free". The student gets **one** notification when that time can be booked again.
Nothing is booked automatically: the notification links to the booking form, which checks again.

| Piece | What |
|---|---|
| `availability_watches` | Room, user, start/end, status `active` → `notified` (fired once) / `cancelled`. One active watch per user + room + time (unique index). At most `settings.max_active_watches` (5) waiting per user. |
| `notifications` | One row per fired watch (`watch_id` is unique, so a watch can never notify twice), `read_at`. |
| `v_watches` | Watches with `expired` computed (start has passed) and their notification. |
| trigger `trg_bookings_notify_watches` | After a booking stops being active (cancelled / released / completed / ended early) or moves: fires the room's waiting watches whose time is bookable now (`slot_bookable`: same rules as a booking, incl. the gap rule). |
| `POST /rest/v1/rpc/watch_slot` `{room_id, user_id, start_at, end_at}` | Only for a taken time (`This time is free now. Book it instead`); a second call returns the same watch. |
| `POST /rest/v1/rpc/cancel_watch` `{watch_id, user_id}` | Student cancels a waiting watch (My bookings → Availability alerts). |
| `POST /rest/v1/rpc/read_notification` `{notification_id, user_id}` | Opened ("Book it") or dismissed. |

Email (migration `20261128001100_alert_email.sql`): "Notify me" first asks "Where should we send the email?". The address is stored in
`availability_watches.email` (`watch_slot(..., email)`, checked format) and shown in My bookings. Emails are not sent yet; a sender
(e.g. a Supabase Edge Function) can read `notifications` joined with `availability_watches.email` later.

Lead time (migration `20261128001200_alerts_lead_time.sql`): alerts follow `settings.min_lead_min` (30). No watch and no
notification for a time that starts sooner than that; such waiting watches show as `expired`.

UI: `app/js/alerts.js` (notification cards on every page, count on "My bookings", the alerts list), `app/js/booking.js` (taken-time check and the button).
Tests: `backend/tests/availability_alerts.test.mjs` (same way as the join request tests).
