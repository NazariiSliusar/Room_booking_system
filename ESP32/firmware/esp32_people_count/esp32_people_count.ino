#include <Arduino.h>
#include <ESP_I2S.h>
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
static unsigned long lastFrameMs = 0;
static unsigned long lastPersonMs = 0;  // camera only, voice does not confirm an NFC entry
static const unsigned long NFC_CONFIRM_MS = 10000;

static const int MIC_SCK = 33;
static const int MIC_WS = 25;
static const int MIC_SD = 32;
static const int MIC_RATE = 16000;
static const float DBFS_TO_SPL = 120.0f;  // INMP441: -26 dBFS at 94 dB SPL
static const float VOICE_DB = 81.0f;      // calibrate on site: window louder than this counts as voice
static const int VOICE_WINDOWS = 2;       // loud 0.5 s windows in a row, so a single knock is ignored
static const unsigned long VOICE_HOLD_MS = 5000;
static const float NOISE_MIN_DB = 60.0f;  // level 1 below 67, then +1 every 7 dB, level 5 from 88
static const float NOISE_STEP_DB = 7.0f;

I2SClass i2s;
static int32_t micBuf[256];
static double micSum = 0, micSumSq = 0;
static size_t micCount = 0;
static float noiseDb = -1;
static int loudWindows = 0;
static unsigned long lastVoiceMs = 0;
static bool micOk = false;

WebServer server(80);

static void readMic() {
  if (!micOk) return;
  size_t n = i2s.readBytes((char*)micBuf, sizeof(micBuf)) / sizeof(int32_t);
  for (size_t i = 0; i < n; i++) {
    double s = micBuf[i] >> 8;  // 24-bit sample in a 32-bit slot
    micSum += s;
    micSumSq += s * s;
  }
  micCount += n;
  if (micCount < MIC_RATE / 2) return;

  double mean = micSum / micCount;
  double rms = sqrt(micSumSq / micCount - mean * mean);
  noiseDb = rms > 0 ? 20 * log10(rms / 8388608.0) + DBFS_TO_SPL : 0;
  loudWindows = noiseDb >= VOICE_DB ? loudWindows + 1 : 0;
  if (loudWindows >= VOICE_WINDOWS) lastVoiceMs = millis();
  micSum = micSumSq = 0;
  micCount = 0;
}

static bool voiceNow() {
  return micOk && lastVoiceMs > 0 && millis() - lastVoiceMs < VOICE_HOLD_MS;
}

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
  bool voice = voiceNow();
  bool occupied = count > 0 || voice;
  if (occupied) lastPeopleMs = now;

  char noise[8] = "null";
  char scale[8] = "null";
  char voiceJson[8] = "null";
  if (micOk && noiseDb >= 0) {
    int level = constrain((int)floorf((noiseDb - NOISE_MIN_DB) / NOISE_STEP_DB) + 1, 1, 5);
    snprintf(noise, sizeof(noise), "%d", (int)constrain(lroundf(noiseDb), 0L, 120L));
    snprintf(scale, sizeof(scale), "%d", level);
    Serial.printf("noise %.1f dB -> scale %d\n", noiseDb, level);
    strcpy(voiceJson, voice ? "true" : "false");
  }

  char json[256];
  snprintf(json, sizeof(json),
           "{\"room\":\"%s\",\"people_count\":%d,\"occupied\":%s,\"empty_for_s\":%lu,\"sensor\":\"%s\","
           "\"noise_db\":%s,\"noise_scale\":%s,\"voice\":%s,\"uptime_s\":%lu}",
           ROOM_KEY, count < 0 ? 0 : count, occupied ? "true" : "false",
           occupied ? 0UL : (now - lastPeopleMs) / 1000, count < 0 ? "stale" : "ok",
           noise, scale, voiceJson, now / 1000);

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
  if (count >= 0) lastFrameMs = millis();
  if (count > 0) lastPersonMs = millis();
  sendToDb(count);
  if (count < 0) {
    server.send(502, "text/plain", "detector failed");
  } else {
    server.send(200, "application/json", "{\"people_count\":" + String(count) + "}");
  }
}

static void nfcReject(int code, const char* why) {
  String msg = String("{\"message\":\"Entry not confirmed by the board (") + ROOM_KEY + "): " + why + "\"}";
  Serial.printf("nfc rejected: %s\n", why);
  server.send(code, "application/json", msg);
}

// Same path and JSON as Supabase, so the NFC app only needs the proxy URL (ESP32/nfc/esp32_nfc_proxy.py).
static void onNfcScan() {
  unsigned long now = millis();
  if (lastFrameMs == 0 || now - lastFrameMs > NFC_CONFIRM_MS) return nfcReject(503, "camera unavailable");
  if (lastPersonMs == 0 || now - lastPersonMs > NFC_CONFIRM_MS) return nfcReject(403, "nobody seen in 10 s");

  String url = SUPABASE_URL;
  url.replace("ingest_board", "record_nfc_scan");
  WiFiClientSecure tls;
  tls.setInsecure();  // shortcut: no certificate check, same as sendToDb
  HTTPClient http;
  http.begin(tls, url);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("apikey", SUPABASE_KEY);
  int code = http.POST(server.arg("plain"));
  String body = code > 0 ? http.getString() : "{\"message\":\"Supabase not reachable from the board\"}";
  http.end();
  if (code == 200 && body.startsWith("{")) body = String("{\"board_room\":\"") + ROOM_KEY + "\"," + body.substring(1);
  Serial.printf("nfc %d: %s\n", code, body.c_str());
  server.send(code > 0 ? code : 502, "application/json", body);
}

void setup() {
  Serial.begin(115200);
  i2s.setPins(MIC_SCK, MIC_WS, -1, MIC_SD);
  micOk = i2s.begin(I2S_MODE_STD, MIC_RATE, I2S_DATA_BIT_WIDTH_32BIT, I2S_SLOT_MODE_MONO, I2S_STD_SLOT_LEFT);
  Serial.println(micOk ? "mic ready" : "mic init failed, sending without noise");

  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print('.');
  }
  Serial.printf("\nESP32 at http://%s/frame\n", WiFi.localIP().toString().c_str());
  server.on("/frame", HTTP_POST, onFrameDone, onFrameChunk);
  server.on("/rest/v1/rpc/record_nfc_scan", HTTP_POST, onNfcScan);
  server.begin();
}

void loop() {
  server.handleClient();
  readMic();
}
