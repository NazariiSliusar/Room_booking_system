#include <ESP_I2S.h>

static const int PIN_SCK = 33;
static const int PIN_WS = 25;
static const int PIN_SD = 32;
static const int RATE = 16000;
static const float DBFS_TO_SPL = 120.0f;  // INMP441: -26 dBFS at 94 dB SPL

I2SClass i2s;
static int32_t buf[256];
static double sum = 0, sumSq = 0;
static size_t count = 0;

void setup() {
  Serial.begin(115200);
  i2s.setPins(PIN_SCK, PIN_WS, -1, PIN_SD);
  if (!i2s.begin(I2S_MODE_STD, RATE, I2S_DATA_BIT_WIDTH_32BIT, I2S_SLOT_MODE_MONO, I2S_STD_SLOT_LEFT)) {
    Serial.println("I2S init failed");
    while (true) delay(1000);
  }
  Serial.println("mic ready");
}

void loop() {
  size_t n = i2s.readBytes((char*)buf, sizeof(buf)) / sizeof(int32_t);
  for (size_t i = 0; i < n; i++) {
    double s = buf[i] >> 8;  // 24-bit sample in a 32-bit slot
    sum += s;
    sumSq += s * s;
  }
  count += n;
  if (count < RATE / 2) return;

  double mean = sum / count;
  double rms = sqrt(sumSq / count - mean * mean);  // DC offset removed
  float dbfs = rms > 0 ? 20 * log10(rms / 8388608.0) : -120;
  Serial.printf("rms %.0f  %.1f dBFS  ~%.1f dB SPL\n", rms, dbfs, dbfs + DBFS_TO_SPL);
  sum = sumSq = 0;
  count = 0;
}
