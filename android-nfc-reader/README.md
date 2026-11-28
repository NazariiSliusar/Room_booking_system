# Android NFC Attendance Reader

The Pixel 8 reads the university card UID and sends it to the ESP32 on the
phone's Wi-Fi hotspot. The ESP32 forwards the scan to Supabase over validated
HTTPS. The Android app does not contain Supabase credentials.

## Requirements

- Android Studio with Android SDK 35
- Pixel 8 with NFC enabled
- ESP32 NodeMCU firmware from `firmware/nfc-attendance/esp32-nodemcu`

## Configure

1. Start the Pixel 8 hotspot and connect the ESP32 to it.
2. Flash the ESP32 sketch and open Serial Monitor at 115200 baud.
3. Copy the `ESP32 IP` printed in Serial Monitor.
4. Open this Android project in Android Studio and run it on the Pixel 8.
5. In the app, enter `http://<ESP32-IP>` and the same local reader key configured
   in the ESP32 sketch, then tap **Save configuration**.
6. Hold a registered card against the back of the Pixel 8.

The Android app only permits HTTP requests to private/local network addresses.
The local reader key is stored using AndroidX encrypted shared preferences.

See the ESP32 sketch README for Supabase setup, card registration, and testing.
