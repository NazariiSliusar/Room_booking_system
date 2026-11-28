# Smart Campus Room Assistant

Hackathon project for the Infineon **PSOC™ Edge E84** challenge (University of Klagenfurt).
An interactive room assistant for shared campus rooms: find a free room, stop
**ghost bookings**, and keep track of **lost items**.

- **Ghost booking killer.** A booked room that stays empty for 45 minutes is released automatically.
- **Sensing on the board.** The camera counts people and the microphone measures noise and voice,
  all on the device. Only numbers leave the board, never images or audio. The camera sleeps when
  nothing happens.
- **NFC check-in.** A student card is scanned at the door, the board confirms with its camera
  that someone came in, and only then is the entry recorded.
- **Website.** Live map, list and timeline, booking with a session name, “only us” or “others can
  ask to join”, availability alerts, lost & found, and a room screen for the wall display.

```
 camera + mic ─► board (PSOC Edge E84 / ESP32) ─► Supabase (rules, history) ─► website / room screen
 student card ─► NFC reader (phone) ─► board confirms with camera ─┘
```

## Repository layout

| Folder | What it is |
|---|---|
| [`app/`](app) | Website (plain HTML + Tailwind CDN + vanilla JS), no build step |
| `app/*.html` | Pages: `index` (timeline), `map`, `list`, `booking`, `my-bookings`, `room-screen` |
| `app/css/` | Styles: `app.css` (shared), `booking.css`, `room-panel.css` (selection, noise, camera), `lost-items.css`, `room-screen.css` |
| `app/js/` | One file per feature: `live-data.js` (Supabase → page data), `bind.js` (fills `data-field`), `live-view.js` (status colours, timeline, noise/camera), `select.js`, `filters.js`, `booking.js`, `my-bookings.js`, `join.js`, `alerts.js`, `lost-items.js`, `room-screen.js`, `contacts.js` |
| `app/js/config.js` | Supabase URL + public key, demo user, which rooms fill which designed slots |
| `app/js/tailwind-config.js` | Design tokens (colours, fonts, spacing), shared by all pages |
| [`backend/supabase/migrations/`](backend/supabase/migrations) | Database: tables, booking rules (triggers), status view, API functions, access rules, in order |
| `backend/tests/` | Database tests (Node, PGlite) |
| [`firmware/person-count/`](firmware/person-count) | PSOC Edge E84 code in C: people count, noise level, NFC entry, camera duty cycle, plus the bridge, gateway and simulator ([docs](firmware/person-count/docs)) |
| [`ESP32/`](ESP32) | ESP32 board path: firmware, PC detector, frame sender, NFC proxy ([plan](ESP32/docs/plan.md)) |
| [`android-nfc-reader/`](android-nfc-reader) | Android app that reads student cards (NFC) |
| [`simulator/`](simulator) | How to run simulated sensors without hardware |
| [`docs/`](docs) | [Booking rules](docs/booking-rules.md), [database](docs/database.md), [API contract](docs/api-contract.md) |

## Run it

**Website.** It talks to the Supabase project in `app/js/config.js`.
```bash
cd app && python3 -m http.server 8765
```
Then open http://localhost:8765/map.html.

**Database changes.** Apply new files from `backend/supabase/migrations/` in order (Supabase SQL
Editor, or `supabase db push`). Every file has a unique, increasing version number.

**Sensors without hardware.** The same C code as the board, see [`simulator/`](simulator):
```bash
cd firmware/person-count && make
export SUPABASE_KEY='sb_publishable_…'      # the public key from app/js/config.js
python3 bridge/board_gateway.py --supabase https://<project>.supabase.co --room Z-3-03
```
Type `SIM 1`, `SIM 0` (people), `NOISE 65`, `VOICE 1` (sound). The website follows within seconds.

**Tests.**
```bash
cd firmware/person-count && make test
```
```bash
cd backend && npm install && npm test
```

## Privacy

Images and audio never leave the device. Only the head count, noise level, voice yes/no and
camera state are shared. The camera sleeps when nothing happens. Rooms with a sensor need a sign at
the door (GDPR / Austrian DSG). Lost & found stores a short item description only, no names.
