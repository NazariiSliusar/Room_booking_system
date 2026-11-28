# ESP32 NodeMCU NFC Attendance Bridge

The NodeMCU ESP32 does not read NFC itself. The Pixel 8 reads the card and posts
only its UID to the ESP32's local `/scan` endpoint. The ESP32 validates a local
shared key, then forwards the scan to Supabase over HTTPS with certificate
validation.

## Requirements

- ESP32 NodeMCU Development Board
- Arduino IDE with Espressif ESP32 board support
- ArduinoJson 6.x library
- Pixel 8 hotspot with internet access
- NFC reader migration applied to the Supabase database
- A registered reader and card in Supabase

## Configure and flash

1. Open `esp32-nodemcu.ino` in Arduino IDE.
2. Install **ArduinoJson 6.x** through Library Manager.
3. Select **ESP32 Dev Module** (or the matching NodeMCU-32S profile).
   Classic NodeMCU ESP32 needs the Pixel hotspot's 2.4 GHz compatibility mode.
4. Edit the Wi-Fi, Supabase anon key, reader ID, reader token, and local reader
   key constants near the top of the sketch. Use a random local reader key of at
   least 24 characters. Never put the Supabase `service_role` key in firmware.
5. Set the same reader ID/token when registering the reader with Supabase.
   Enter the same local reader key in the Pixel app.
6. Flash the ESP32, open Serial Monitor at **115200 baud**, and copy its printed
   local IP address.
7. Enter `http://<ESP32-IP>` in the Pixel app and tap **Save configuration**.

The ESP32 joins the Pixel hotspot as a Wi-Fi client. It runs a local HTTP server
on port 80 for the Pixel app and makes outbound HTTPS requests to Supabase.
`GET http://<ESP32-IP>/health` reports whether Wi-Fi is connected.

## Supabase setup

Register the reader and assign card UIDs using a trusted admin environment and
the Supabase `service_role` key, never from the Android app or ESP32:

```http
POST /rest/v1/rpc/register_nfc_reader
apikey: <service_role key>
Authorization: Bearer <service_role key>
Content-Type: application/json

{"reader_id":"esp32-nodemcu-01","room_id":"Z.3.03","reader_token":"<random-reader-token>"}
```

After the Pixel displays an unknown card's UID, assign it to an existing user:

```http
POST /rest/v1/rpc/assign_nfc_card
apikey: <service_role key>
Authorization: Bearer <service_role key>
Content-Type: application/json

{"card_uid":"04A1B2C3","user_id":1,"active":true,"label":"Student card"}
```

The ESP32 uses only the public anon key plus its per-reader token for scans.
Unknown or inactive cards are rejected. The root CA in the sketch is Google's
GTS Root R4, used to validate the Supabase HTTPS certificate.

## Test flow

1. Start the Pixel hotspot and verify the ESP32 prints a local IP.
2. Check `http://<ESP32-IP>/health` from a device on that hotspot.
3. Configure the Android app with that IP and the local reader key.
4. Scan a card. Its UID appears in the app. If unregistered, assign it to a
   user with the admin RPC above, then scan it again.
5. A successful response displays the user's name; the event is written to
   `nfc_attendance` with the server timestamp.

This is a demo setup. The local HTTP endpoint is protected by the shared reader
key and should only be used on a private, password-protected hotspot.
