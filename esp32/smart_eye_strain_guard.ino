/*
 * Smart Eye-Strain Guard - ESP32 Firmware (VL53L0X + LDR + 3 LED + Buzzer)
 * Mengirimkan data JSON setiap 500 ms via Serial USB (115200 baud) ke client_app.py.
 */

#include <Wire.h>
#include <Adafruit_VL53L0X.h>

Adafruit_VL53L0X lox = Adafruit_VL53L0X();

// Pin Definisi
const int PIN_LDR       = 34; // ADC1 Input LDR (pembagi tegangan)
const int PIN_LED_GREEN = 25; // Aman
const int PIN_LED_YELLOW= 26; // Peringatan
const int PIN_LED_RED   = 27; // Bahaya
const int PIN_BUZZER    = 14; // Buzzer aktif/pasif

unsigned long lastSendMs = 0;
const unsigned long SEND_INTERVAL_MS = 500;

float estimateLuxFromAdc(int adcValue) {
  // Konversi perkiraan ADC 12-bit (0-4095) ke Lux (sesuaikan kalibrasi resistor LDR Anda)
  float ratio = (float)adcValue / 4095.0f;
  return ratio * 600.0f;
}

String evaluateStatus(float distanceCm, float lux) {
  if (distanceCm < 40.0f || lux < 150.0f) {
    return "Bahaya";
  }
  if (distanceCm < 50.0f || lux < 250.0f) {
    return "Peringatan";
  }
  return "Aman";
}

void updateLocalOutputs(const String& status) {
  digitalWrite(PIN_LED_GREEN, status == "Aman" ? HIGH : LOW);
  digitalWrite(PIN_LED_YELLOW, status == "Peringatan" ? HIGH : LOW);
  digitalWrite(PIN_LED_RED, status == "Bahaya" ? HIGH : LOW);

  if (status == "Bahaya") {
    digitalWrite(PIN_BUZZER, HIGH);
  } else {
    digitalWrite(PIN_BUZZER, LOW);
  }
}

void setup() {
  Serial.begin(115200);
  Wire.begin();

  pinMode(PIN_LED_GREEN, OUTPUT);
  pinMode(PIN_LED_YELLOW, OUTPUT);
  pinMode(PIN_LED_RED, OUTPUT);
  pinMode(PIN_BUZZER, OUTPUT);

  if (!lox.begin()) {
    Serial.println("{\"error\":\"VL53L0X_INIT_FAILED\"}");
  }
}

void loop() {
  unsigned long now = millis();
  if (now - lastSendMs < SEND_INTERVAL_MS) {
    return;
  }
  lastSendMs = now;

  VL53L0X_RangingMeasurementData_t measure;
  lox.rangingTest(&measure, false);

  float distanceCm = 60.0f;
  if (measure.RangeStatus != 4) {
    distanceCm = measure.RangeMilliMeter / 10.0f;
  }

  int ldrAdc = analogRead(PIN_LDR);
  float lux = estimateLuxFromAdc(ldrAdc);
  String status = evaluateStatus(distanceCm, lux);

  updateLocalOutputs(status);

  // Kirim JSON bersih 1 baris untuk dibaca client_app.py
  Serial.print("{\"distance_cm\":");
  Serial.print(distanceCm, 1);
  Serial.print(",\"lux\":");
  Serial.print(lux, 1);
  Serial.print(",\"status\":\"");
  Serial.print(status);
  Serial.println("\"}");
}
