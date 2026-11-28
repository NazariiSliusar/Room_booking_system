# Device -> backend
{ "room_id": "B3-F2-101", "people_count": 0, "ts": "ISO-8601", "source": "camera|ble|motion" }

# Room status
free | reserved | occupied | ghost

# NFC attendance via Pixel 8 + ESP32
The Pixel reads the UID and posts `{"card_uid":"04A1B2C3"}` to the ESP32's local
`POST /scan` endpoint. The ESP32 joins the phone hotspot and forwards the UID
to Supabase with its configured reader ID and token. It sends no card data
directly from the Android app to Supabase.

The ESP32 calls:

`POST /rest/v1/rpc/register_nfc_reader` (trusted admin only)

```json
{"reader_id":"esp32-nodemcu-01","room_id":"Z.3.03","reader_token":"reader-secret"}
```

`POST /rest/v1/rpc/assign_nfc_card`

```json
{"card_uid":"04A1B2C3","user_id":1,"active":true,"label":"Student card"}
```

Normalizes the UID and maps it to an existing user. The UID may contain colons or
spaces; they are removed and letters are converted to uppercase. This endpoint is
restricted to the Supabase `service_role`.

`POST /rest/v1/rpc/record_nfc_scan`

```json
{"card_uid":"04:A1:B2:C3","reader_id":"nfc-Z.3.03","reader_token":"reader-secret"}
```

Unknown or inactive cards are rejected. Every accepted scan stores the user,
reader, room (if the reader is linked to one), and the Supabase server time.
Both `reader_id` and a matching configured reader token are required.

Register the reader once with the `service_role` key in a trusted admin
environment (never in Android or ESP32 firmware):

```http
POST /rest/v1/rpc/register_nfc_reader
apikey: <service_role key>
Authorization: Bearer <service_role key>
Content-Type: application/json

{"reader_id":"esp32-nodemcu-01","room_id":"Z.3.03","reader_token":"reader-secret"}
```
