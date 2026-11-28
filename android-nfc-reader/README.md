# Android NFC Attendance Reader

Native Android app for reading NFC card UID values on Pixel 8 and recording
attendance through the Supabase `record_nfc_scan` endpoint.

## Requirements

- Android Studio with Android SDK 35
- Pixel 8 with NFC enabled
- Supabase project URL and public anon key
- A registered `nfc_readers` row and matching reader secret

## Open in Android Studio

1. Open `android-nfc-reader/` as a project.
2. Let Gradle download dependencies.
3. Connect a Pixel 8 by USB and enable Developer Options/USB debugging.
4. Run the `app` configuration.

The app is configured for HTTPS only.

## Register the Pixel 8 reader

Run this in the Supabase SQL editor using the `service_role` connection:

```sql
select * from register_nfc_reader(
  'pixel8-nazar',
  'Z.3.03',
  'replace-with-a-long-random-secret'
);
```

Use the same reader ID and secret in the app. The migration stores only the
SHA-256 hash of the reader secret; the app stores configuration in
AndroidX encrypted shared preferences.

## Link student cards

Assign each card UID to an existing Supabase user with the `service_role`:

```sql
select * from assign_nfc_card('04A1B2C3', 1, true, 'Student card');
```

UIDs may contain colons or spaces. The app sends uppercase hexadecimal UID
without separators, and the database normalizes the value consistently.

## Test

1. Confirm NFC is enabled on the Pixel.
2. Enter the Supabase URL, anon key, reader ID and reader secret.
3. Tap "Save configuration".
4. Hold a registered university card against the back of the phone.
5. A successful scan shows the student's display name.
6. Unknown and inactive cards are rejected.

The app does not send card images or additional contactless data. It only
reads the card UID and sends it with the registered reader credentials.
