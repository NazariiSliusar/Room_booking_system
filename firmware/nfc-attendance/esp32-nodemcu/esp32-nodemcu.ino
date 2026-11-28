#include <Arduino.h>
#include <ArduinoJson.h>
#include <HTTPClient.h>
#include <WebServer.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>

// Configure these values before flashing. Never put the Supabase service_role key here.
const char *WIFI_SSID = "YOUR_PIXEL_HOTSPOT_NAME";
const char *WIFI_PASSWORD = "YOUR_PIXEL_HOTSPOT_PASSWORD";
const char *SUPABASE_URL = "https://rymdfyoyeizpxgaxywjl.supabase.co";
const char *SUPABASE_ANON_KEY = "YOUR_SUPABASE_ANON_KEY";
const char *READER_ID = "esp32-nodemcu-01";
const char *READER_TOKEN = "YOUR_REGISTERED_READER_TOKEN";
const char *LOCAL_READER_KEY = "REPLACE_WITH_A_RANDOM_SECRET_AT_LEAST_24_CHARS";

const char *SUPABASE_ROOT_CA = R"PEM(-----BEGIN CERTIFICATE-----
MIICCTCCAY6gAwIBAgINAgPlwGjvYxqccpBQUjAKBggqhkjOPQQDAzBHMQswCQYD
VQQGEwJVUzEiMCAGA1UEChMZR29vZ2xlIFRydXN0IFNlcnZpY2VzIExMQzEUMBIG
A1UEAxMLR1RTIFJvb3QgUjQwHhcNMTYwNjIyMDAwMDAwWhcNMzYwNjIyMDAwMDAw
WjBHMQswCQYDVQQGEwJVUzEiMCAGA1UEChMZR29vZ2xlIFRydXN0IFNlcnZpY2Vz
IExMQzEUMBIGA1UEAxMLR1RTIFJvb3QgUjQwdjAQBgcqhkjOPQIBBgUrgQQAIgNi
AATzdHOnaItgrkO4NcWBMHtLSZ37wWHO5t5GvWvVYRg1rkDdc/eJkTBa6zzuhXyi
QHY7qca4R9gq55KRanPpsXI5nymfopjTX15YhmUPoYRlBtHci8nHc8iMai/lxKvR
HYqjQjBAMA4GA1UdDwEB/wQEAwIBhjAPBgNVHRMBAf8EBTADAQH/MB0GA1UdDgQW
BBSATNbrdP9JNqPV2Py1PsVq8JQdjDAKBggqhkjOPQQDAwNpADBmAjEA6ED/g94D
9J+uHXqnLrmvT/aDHQ4thQEd0dlq7A/Cr8deVl5c1RxYIigL9zC2L7F8AjEA8GE8
p/SgguMh1YQdc4acLa/KNJvxn7kjNuK8YAOdgLOaVsjh4rsUecrNIdSUtUlD
-----END CERTIFICATE-----
)PEM";

WebServer server(80);
unsigned long lastReconnectAttempt = 0;

bool validUid(const String &uid) {
  if (uid.length() < 8 || uid.length() > 20 || uid.length() % 2 != 0) {
    return false;
  }
  for (size_t i = 0; i < uid.length(); ++i) {
    const char c = uid[i];
    if (!isxdigit(static_cast<unsigned char>(c))) {
      return false;
    }
  }
  return true;
}

void sendError(int status, const char *message) {
  StaticJsonDocument<160> response;
  response["error"] = message;
  String body;
  serializeJson(response, body);
  server.send(status, "application/json", body);
}

void handleHealth() {
  StaticJsonDocument<128> response;
  response["ok"] = true;
  response["wifi_connected"] = WiFi.status() == WL_CONNECTED;
  response["ip"] = WiFi.localIP().toString();
  String body;
  serializeJson(response, body);
  server.send(200, "application/json", body);
}

void handleScan() {
  if (server.header("X-Reader-Key") != LOCAL_READER_KEY) {
    sendError(401, "Invalid local reader key");
    return;
  }

  StaticJsonDocument<192> scan;
  const DeserializationError parseError = deserializeJson(scan, server.arg("plain"));
  if (parseError) {
    sendError(400, "Invalid JSON body");
    return;
  }

  String uid = scan["card_uid"] | "";
  uid.toUpperCase();
  if (!validUid(uid)) {
    sendError(400, "card_uid must be 4, 7 or 10 bytes of hexadecimal");
    return;
  }
  if (WiFi.status() != WL_CONNECTED) {
    sendError(503, "ESP32 is not connected to the phone hotspot");
    return;
  }

  StaticJsonDocument<256> payload;
  payload["card_uid"] = uid;
  payload["reader_id"] = READER_ID;
  payload["reader_token"] = READER_TOKEN;
  String requestBody;
  serializeJson(payload, requestBody);

  WiFiClientSecure tls;
  tls.setCACert(SUPABASE_ROOT_CA);
  HTTPClient http;
  http.setConnectTimeout(10000);
  http.setTimeout(10000);

  const String endpoint = String(SUPABASE_URL) + "/rest/v1/rpc/record_nfc_scan";
  if (!http.begin(tls, endpoint)) {
    sendError(502, "Could not initialize Supabase HTTPS request");
    return;
  }

  http.addHeader("apikey", SUPABASE_ANON_KEY);
  http.addHeader("Authorization", String("Bearer ") + SUPABASE_ANON_KEY);
  http.addHeader("Content-Type", "application/json");

  const int status = http.POST(requestBody);
  const String responseBody = status > 0 ? http.getString() : "";
  http.end();

  if (status <= 0) {
    sendError(502, "Supabase request failed");
    return;
  }
  server.send(status, "application/json", responseBody);
}

void connectToHotspot() {
  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  Serial.print("Connecting to phone hotspot");
  const unsigned long startedAt = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - startedAt < 30000) {
    delay(500);
    Serial.print(".");
  }
  Serial.println();

  if (WiFi.status() == WL_CONNECTED) {
    Serial.print("ESP32 IP: ");
    Serial.println(WiFi.localIP());
    Serial.println("Set the Android app address to http://<ESP32-IP>");
  } else {
    Serial.println("Hotspot connection failed; check SSID and password.");
  }
}

void setup() {
  Serial.begin(115200);
  connectToHotspot();

  const char *headerKeys[] = {"X-Reader-Key"};
  server.collectHeaders(headerKeys, 1);
  server.on("/health", HTTP_GET, handleHealth);
  server.on("/scan", HTTP_POST, handleScan);
  server.onNotFound([]() { sendError(404, "Unknown ESP32 endpoint"); });
  server.begin();

  Serial.println("ESP32 attendance bridge ready on port 80.");
}

void loop() {
  server.handleClient();

  if (WiFi.status() != WL_CONNECTED && millis() - lastReconnectAttempt >= 5000) {
    lastReconnectAttempt = millis();
    Serial.println("Wi-Fi disconnected; reconnecting to hotspot...");
    WiFi.reconnect();
  }
}
