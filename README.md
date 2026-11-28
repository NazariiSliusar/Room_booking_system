# Smart Campus Room Assistant

Hackathon project on Infineon PSOC Edge E84.
Room booking with automatic release of empty rooms.
Camera frames never leave the board, only the people count is sent.

## Components
- firmware/person-count/ - board code: camera people counting, noise, NFC
- ESP32/ - ESP32 test board and PC detector
- android-nfc-reader/ - Android app that reads student cards
- backend/supabase/ - database: booking rules, device API, tests in backend/tests/
- app/ - web client and room screen
- simulator/ - how to run the simulated board (code is in firmware/person-count)
- docs/ - rules and API contract
