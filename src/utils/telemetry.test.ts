import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDashboardSummary,
  evaluateEyeSafety,
  formatRelativeTime,
  isDeviceOnline,
  resolveDisplayStatus,
  validateSensorPayload,
  type DeviceRecord,
} from './telemetry';

test('evaluateEyeSafety classifies distance and lux thresholds accurately', () => {
  assert.equal(evaluateEyeSafety(65, 420), 'Aman');
  assert.equal(evaluateEyeSafety(45, 350), 'Peringatan');
  assert.equal(evaluateEyeSafety(60, 200), 'Peringatan');
  assert.equal(evaluateEyeSafety(32, 400), 'Bahaya');
  assert.equal(evaluateEyeSafety(60, 95), 'Bahaya');
});

test('isDeviceOnline enforces 15-second heartbeat threshold', () => {
  const now = 1_700_000_030_000;
  assert.equal(isDeviceOnline(now - 5_000, now), true);
  assert.equal(isDeviceOnline(now - 15_000, now), true);
  assert.equal(isDeviceOnline(now - 15_001, now), false);
  assert.equal(resolveDisplayStatus('Aman', now - 20_000, now), 'Offline');
  assert.equal(resolveDisplayStatus('Bahaya', now - 3_000, now), 'Bahaya');
});

test('validateSensorPayload accepts valid JSON payload and rejects malformed ones', () => {
  const valid = validateSensorPayload({
    pc_id: 'LAB-01',
    distance_cm: 58.4,
    lux: 340,
    status: 'Aman',
    violation_seconds: 0,
    timestamp: '2026-12-13T10:00:00Z',
  });
  assert.equal(valid.valid, true);
  if (valid.valid) {
    assert.equal(valid.data.pc_id, 'LAB-01');
    assert.equal(valid.data.distance_cm, 58.4);
  }

  const badPc = validateSensorPayload({
    pc_id: 'LAB 01; DROP TABLE',
    distance_cm: 50,
    lux: 300,
    status: 'Aman',
    violation_seconds: 0,
    timestamp: '2026-12-13T10:00:00Z',
  });
  assert.equal(badPc.valid, false);

  const badStatus = validateSensorPayload({
    pc_id: 'PC-01',
    distance_cm: 50,
    lux: 300,
    status: 'Unknown',
    violation_seconds: 0,
    timestamp: '2026-12-13T10:00:00Z',
  });
  assert.equal(badStatus.valid, false);
});

test('computeDashboardSummary aggregates online statuses and offline devices', () => {
  const devices: DeviceRecord[] = [
    {
      pc_id: 'PC-01',
      distance_cm: 62,
      lux: 410,
      status: 'Aman',
      display_status: 'Aman',
      violation_seconds: 0,
      last_timestamp: '2026-12-13T10:00:00.000Z',
      last_seen_ms: 1000,
      is_online: true,
      total_violations: 0,
    },
    {
      pc_id: 'PC-02',
      distance_cm: 44,
      lux: 290,
      status: 'Peringatan',
      display_status: 'Peringatan',
      violation_seconds: 2,
      last_timestamp: '2026-12-13T10:00:00.000Z',
      last_seen_ms: 1000,
      is_online: true,
      total_violations: 1,
    },
    {
      pc_id: 'PC-03',
      distance_cm: 30,
      lux: 110,
      status: 'Bahaya',
      display_status: 'Offline',
      violation_seconds: 7,
      last_timestamp: '2026-12-13T09:50:00.000Z',
      last_seen_ms: 1000,
      is_online: false,
      total_violations: 4,
    },
  ];
  const summary = computeDashboardSummary(devices);
  assert.deepEqual(summary, {
    totalDevices: 3,
    onlineCount: 2,
    offlineCount: 1,
    safeCount: 1,
    warningCount: 1,
    dangerCount: 0,
  });
});

test('formatRelativeTime renders clean Indonesian relative durations', () => {
  const now = 100_000;
  assert.equal(formatRelativeTime(now - 1_000, now), 'Baru saja');
  assert.equal(formatRelativeTime(now - 12_000, now), '12 dtk lalu');
  assert.equal(formatRelativeTime(now - 180_000, now), '3 mnt lalu');
});
