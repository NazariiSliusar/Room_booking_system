#include <Arduino.h>
#include <HTTPClient.h>
#include <WebServer.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>

#include "config.h"

static const size_t MAX_FRAME = 60 * 1024;
static uint8_t frame[MAX_FRAME];
static size_t frameLen = 0;
static bool frameTooBig = false;
static unsigned long lastPeopleMs = 0;

WebServer server(80);

static int askDetector() {
  HTTPClient http;
  http.begin(DETECTOR_URL);
  http.setTimeout(8000);
  http.addHeader("Content-Type", "image/jpeg");
  int code = http.POST(frame, frameLen);
  String body = code == 200 ? http.getString() : "";
  http.end();
  int colon = body.indexOf(':');
  if (code != 200 || colon < 0) {
    Serial.printf("detector failed: %d\n", code);
    return -1;
  }
  return body.substring(colon + 1).toInt();
}

static void sendToDb(int count) {
  unsigned long now = millis();
  if (count > 0) lastPeopleMs = now;
  char json[200];
  snprintf(json, sizeof(json),
           "{\"room\":\"%s\",\"people_count\":%d,\"occupied\":%s,\"empty_for_s\":%lu,\"sensor\":\"%s\",\"uptime_s\":%lu}",
           ROOM_KEY, count < 0 ? 0 : count, count > 0 ? "true" : "false",
           count > 0 ? 0UL : (now - lastPeopleMs) / 1000, count < 0 ? "stale" : "ok", now / 1000);

  WiFiClientSecure tls;
  tls.setInsecure();  // shortcut: no certificate check, pin the Supabase CA if this leaves the hackathon
  HTTPClient http;
  http.begin(tls, SUPABASE_URL);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("apikey", SUPABASE_KEY);
  int code = http.POST(json);
  Serial.printf("db %d: %s -> %s\n", code, json, http.getString().c_str());
  http.end();
}

static void onFrameChunk() {
  HTTPRaw& raw = server.raw();
  if (raw.status == RAW_START) {
    frameLen = 0;
    frameTooBig = false;
  } else if (raw.status == RAW_WRITE) {
    if (frameLen + raw.currentSize > MAX_FRAME) {
      frameTooBig = true;
    } else {
      memcpy(frame + frameLen, raw.buf, raw.currentSize);
      frameLen += raw.currentSize;
    }
  }
}

static void onFrameDone() {
  if (frameTooBig || frameLen < 2 || frame[0] != 0xFF || frame[1] != 0xD8) {
    server.send(400, "text/plain", "need a JPEG up to 60 KB");
    return;
  }
  int count = askDetector();
  sendToDb(count);
  if (count < 0) {
    server.send(502, "text/plain", "detector failed");
  } else {
    server.send(200, "application/json", "{\"people_count\":" + String(count) + "}");
  }
}

void setup() {
  Serial.begin(115200);
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print('.');
  }
  Serial.printf("\nESP32 at http://%s/frame\n", WiFi.localIP().toString().c_str());
  server.on("/frame", HTTP_POST, onFrameDone, onFrameChunk);
  server.begin();
}

void loop() {
  server.handleClient();
}