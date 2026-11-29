# Smart Campus Room Assistant

Booking for shared campus study rooms, built for the Infineon **PSOC™ Edge E84** hackathon challenge
(University of Klagenfurt). An occupancy sensor releases **ghost bookings**: a booked room that stays empty for
45 minutes becomes free again. Static website (HTML + JS, no build step) on a Supabase (PostgreSQL) database.

**Live site:** https://room-booking-system.nazrii-sliusar.workers.dev/ (try [list](https://room-booking-system.nazrii-sliusar.workers.dev/list), [map](https://room-booking-system.nazrii-sliusar.workers.dev/map), [room screen](https://room-booking-system.nazrii-sliusar.workers.dev/room-screen))

**Presentation:** https://room-booking-system.nazrii-sliusar.workers.dev/presentation/ (click, space or → for the next step, F for full screen; source in [`app/presentation/`](app/presentation))

**Contents:** [Features](#key-features) · [How it works](#how-it-works) · [Structure](#project-structure) ·
[Getting started](#getting-started) · [Testing](#testing) · [Booking rules](#booking-rules) ·
[Hardware](#hardware-and-data-flow) · [Privacy](#security-and-privacy) · [Status](#limitations--project-status) ·
[Troubleshooting](#troubleshooting) · [Docs](#documentation-and-contribution)

## Project overview

The website reads and writes the Supabase project in `app/js/config.js` (`useStubs: false`). All booking rules
are enforced in the database. Sensors (a simulator, an ESP32 demo, the PSOC board) send only numbers.
There is no login: demo users only.

## Key features

- **Live status** on timeline (`index.html`), map and list: `free`, `reserved`, `occupied`, `ghost`, `offline`,
  people count, noise level 1–5, camera active/asleep. Refresh every 5 s.
- **Booking** with title and "Only us" / "Others can ask to join"; **My bookings** with Edit, Cancel, "Release room now".
- **Automatic release** of no-show bookings (see [Booking rules](#booking-rules)).
- **Join requests:** a student asks to join an open booking; the room screen `room-screen.html?room=<id>`
  (small display at the door, not in the main menu) shows **Accept / Decline**. Requests expire after 15 min.
- **Availability alerts** (`app/js/alerts.js`): "Notify me when this time is free" → one in-app notification.
  Email addresses are stored, but emails are **not sent** yet.
- **Lost & found** per room (`app/js/lost-items.js`): short description, "Returned".
- **"Questions? / Contact us"** card in the sidebar (`app/js/contacts.js`).
- **Demo users:** add `?user=2` to a page address to act as demo user 2 in that tab.

## How it works

Sensor → `rpc/ingest_board` (every ~5 s) → database updates the room state and runs `run_booking_jobs()`
(also every 15 s via pg_cron) → website reads views and changes data only through RPC functions.

```mermaid
flowchart LR
  SIM["Simulator<br/>cp_sim + bridge"] -->|ingest_board| DB
  ESP["ESP32 + laptop detector"] -->|ingest_board| DB
  PHONE["Android NFC app"] -->|card UID| GW["NFC gateway<br/>(laptop)"]
  GW -->|NFC uid| BOARD["Board<br/>(camera confirms a person)"]
  BOARD -->|entry confirmed| GW
  GW -->|record_nfc_scan| DB
  DB[("Supabase")] <-->|REST| WEB["Website + room screen"]
```

## Project structure

| Path | What |
|---|---|
| [`app/`](app) | Website; settings in `app/js/config.js` |
| [`backend/supabase/migrations/`](backend/supabase/migrations) | Schema, rules, RPC functions (apply in order); demo data in `seed.sql` |
| [`backend/tests/`](backend/tests) | Database tests (Node + PGlite) |
| [`firmware/person-count/`](firmware/person-count) | Sensor code in C, simulator, Python bridges, PSOC port template |
| [`ESP32/`](ESP32) | ESP32 sketch, people detector, webcam sender, NFC proxy |
| [`android-nfc-reader/`](android-nfc-reader) | Android app that reads a student card UID |
| [`docs/`](docs) | Database, booking rules, API contract |

Stack: HTML, vanilla JS, Tailwind CDN · Supabase (PostgreSQL, PostgREST, pg_cron) · C11 · Python 3 ·
Arduino (ESP32) · Kotlin (Android).

## Getting started

**Website** (from the repository root), then open http://127.0.0.1:8000/index.html:

```bash
python -m http.server 8000 --bind 127.0.0.1 --directory app
```

Set `useStubs: true` in `app/js/config.js` to see design stubs without the database.

**Database:** apply new files from `backend/supabase/migrations/` in order (Supabase SQL Editor, or the command
below), then `seed.sql` for demo data. Local setup: [docs/database.md](docs/database.md).

```bash
supabase db push --workdir backend
```

**Sensors without hardware:** see [simulator/README.md](simulator/README.md). Use the publishable key in
`app/js/config.js` as `SUPABASE_KEY`.

## Testing

```bash
cd backend && npm install && npm test
```

Database rules on PGlite, no Docker needed. Other tests: `make test` in `firmware/person-count` (needs `make` and
a compiler with sanitizers), `python -m unittest discover -s nfc` and `python -m unittest discover -s detector`
in `ESP32`. CI is a placeholder.

## Booking rules

Enforced by the database (`check_booking` trigger and RPC functions); numbers live in the `settings` table.

- 15-min grid, at least 45 min, no overlap, gap 0 or ≥ 30 min, one active booking per user.
- Book at least 30 min ahead; change the time only ≥ 60 min before start; cancel any time.
- No-show release: room online and empty (0 people for 60 s) → warning at 35 min → released at 45 min.
  An offline room (no message for 15 s) is never released.

## Hardware and data flow

- Sensors send only numbers: people count, empty time, noise, voice yes/no, camera state. No images or audio.
- PSOC Edge E84: AI runs on the board, frames stay there. The port is not yet built against the SDK.
- People detection uses a small segmentation model, because the board has little memory for a bigger one. On a
  single frame it can be wrong, so the board checks the room every 5 seconds and the room status is decided only
  after about a minute of collected data.
- ESP32 demo: webcam frames go over the local network to a detector on the laptop; only the count reaches Supabase.
- NFC: phone → gateway → board → gateway → database. The phone sends the card UID to the gateway
  (`firmware/person-count/bridge/board_gateway.py`), the gateway passes it to the board, the board confirms a person
  on camera within 10 s, and only then the gateway calls `record_nfc_scan` to store the visit.
- Without hardware: website, rules and sensors (simulator) all work; NFC needs an Android phone.

## Security and privacy

- No login: anyone with the publishable key can act as any demo user. Demo only.
- Tables are read-only for the publishable key (RLS); never commit the `service_role` key.
- Readable with that key: names, bookings, join messages, lost items, alert emails.
- The camera sleeps when nothing happens and wakes on sound, an NFC scan or a person; the website shows its state.
- Rooms with a camera need a sign at the door (GDPR / Austrian DSG).

## Limitations / project status

- No authentication; alert emails not sent; PSOC port unfinished; no UI for NFC attendance.
- Times are correct only in a browser set to Austrian time.

## Troubleshooting

- Stub values on the page: check `useStubs` and the key in `app/js/config.js`, and the browser console.
- Join card or alerts missing: a migration is not applied to the database.
- All rooms `offline`: no sensor is sending; start the simulator, or for a demo use the hidden switch on the site:
  triple-click the sidebar title or press Ctrl/Cmd+Shift+S (or open a page with `?sim=on`). That browser tab then plays
  the boards of all rooms until switched off (`app/js/demo-sim.js`); it is simulated data, not real sensors.

## Documentation and contribution

[Database](docs/database.md) · [Booking rules](docs/booking-rules.md) · [Firmware](firmware/person-count/README.md) ·
[ESP32](ESP32/docs/spec.md) · [Android NFC](android-nfc-reader/README.md)

Work on a branch and open a pull request. Database changes go into a new migration file; run `npm test` in
`backend` first.
