# ESP32 people count - design (approach A: Wi-Fi HTTP push)

```
laptop webcam --(sender/send_frames.py, POST /frame, image/jpeg)--> ESP32
ESP32 --(POST /count, image/jpeg)--> detector/server.py (laptop) --> {"people_count": N}
ESP32 --(HTTPS POST /rest/v1/rpc/ingest_board)--> Supabase
ESP32 --(reply {"people_count": N})--> sender
```

- Detector: `count_people(jpeg: bytes) -> int` in `detector/counter.py`, an adapter over the colleague's code.
- Database: Supabase `ingest_board`, format in `../docs/database.md`:
  `{"room","people_count","occupied","empty_for_s","sensor":"ok","uptime_s"}`.
- Firmware is an Arduino IDE sketch: `firmware/esp32_people_count/`, board "DOIT ESP32 DEVKIT V1" (esp32 core by Espressif).
- Secrets (Wi-Fi, key, URLs) live only in `firmware/esp32_people_count/config.h` (git-ignored).
- Microphone INMP441 on I2S (SCK 33, WS 25, SD 32, L/R to GND). Each message carries `noise_db`
  (0.5 s window, approx dB SPL) and `voice` (louder than `VOICE_DB` for 2 windows in a row, held 5 s).
  `occupied` = people seen or voice. `noise_db` temporarily carries the noise level 1-5, not dB
  (60-95 dB, 7 dB steps: <67 = 1, 67-74 = 2, 74-81 = 3, 81-88 = 4, 88+ = 5) until a `noise_level` column exists.
- Frames are 320x240 JPEG to fit ESP32 RAM (limit 60 KB).
