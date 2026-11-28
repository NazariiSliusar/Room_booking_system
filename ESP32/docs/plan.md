# ESP32 people count - plan

1. `detector/server.py`: HTTP POST /count, JPEG in, `{"people_count": N}` out. Test: `detector/test_server.py` with a fake counter.
2. `detector/counter.py`: JPEG -> YOLOv8n-seg person masks (eroded, merged) -> colleague's `cp_count_people` (`detector/vendor/`, unchanged) -> int.
   Setup: `py -m pip install ultralytics`, then in `detector/vendor`:
   `gcc -O2 -shared -static -DCP_MAX_LABELS=8192 -o person_counter.dll person_counter.c` (gcc from CLion's `bin/mingw/bin`).
   8192 labels: the default 256 is sized for the PSOC board's small masks and overflows on YOLO's 640x480 masks.
   Weights `yolov8n-seg.pt` download on first run. Checked: ultralytics `bus.jpg` -> 4 people.
3. `sender/send_frames.py`: webcam -> 320x240 JPEG -> POST to ESP32 every second.
4. `firmware/esp32_people_count/`: Arduino IDE sketch, receives /frame, forwards to detector, sends count to Supabase.
5. End-to-end: sender -> ESP32 -> detector -> Supabase, check `room_state` for the room.

6. NFC on our board: `nfc/esp32_nfc_proxy.py <ESP32 IP>` on the laptop, `adb reverse tcp:8090 tcp:8090`,
   in the NFC app Supabase URL = `http://127.0.0.1:8090`. Check: scan with a person on camera -> confirmed,
   scan with nobody for 10 s -> rejected.

Tests: `py -m unittest discover -s detector` and `py -m unittest discover -s nfc`
