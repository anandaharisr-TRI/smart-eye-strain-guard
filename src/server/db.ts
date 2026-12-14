import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {
  isDeviceOnline,
  resolveDisplayStatus,
  type DeviceRecord,
  type EyeSafetyStatus,
  type SensorPayload,
  type TelemetryLogRecord,
} from '../utils/telemetry';

const DATA_DIR = path.resolve(process.cwd(), 'data');
fs.mkdirSync(DATA_DIR, {recursive: true});
const DB_PATH = path.join(DATA_DIR, 'eye_guard.db');

const db = new DatabaseSync(DB_PATH);
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS devices (
    pc_id TEXT PRIMARY KEY,
    distance_cm REAL NOT NULL,
    lux REAL NOT NULL,
    status TEXT NOT NULL,
    violation_seconds INTEGER NOT NULL DEFAULT 0,
    last_timestamp TEXT NOT NULL,
    last_seen_ms INTEGER NOT NULL,
    total_violations INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS telemetry_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    pc_id TEXT NOT NULL,
    distance_cm REAL NOT NULL,
    lux REAL NOT NULL,
    status TEXT NOT NULL,
    violation_seconds INTEGER NOT NULL DEFAULT 0,
    timestamp TEXT NOT NULL,
    created_at_ms INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_logs_pc_created
    ON telemetry_logs(pc_id, created_at_ms DESC);

  CREATE TABLE IF NOT EXISTS server_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

function seedInitialDemoDevices(): void {
  const countRow = db
    .prepare('SELECT COUNT(*) as total FROM devices')
    .get() as {total: number};
  if (countRow.total > 0) return;

  const now = Date.now();
  const initialDevices: Array<{
    pc_id: string;
    distance_cm: number;
    lux: number;
    status: EyeSafetyStatus;
    violation_seconds: number;
    offset_ms: number;
    total_violations: number;
  }> = [
    {
      pc_id: 'LAB-01',
      distance_cm: 62.5,
      lux: 410,
      status: 'Aman',
      violation_seconds: 0,
      offset_ms: 2_000,
      total_violations: 1,
    },
    {
      pc_id: 'LAB-02',
      distance_cm: 44.0,
      lux: 295,
      status: 'Peringatan',
      violation_seconds: 3,
      offset_ms: 4_000,
      total_violations: 4,
    },
    {
      pc_id: 'PC-DESAIN-01',
      distance_cm: 31.2,
      lux: 118,
      status: 'Bahaya',
      violation_seconds: 7,
      offset_ms: 3_000,
      total_violations: 9,
    },
    {
      pc_id: 'PC-ADMIN-02',
      distance_cm: 58.0,
      lux: 365,
      status: 'Aman',
      violation_seconds: 0,
      offset_ms: 42_000,
      total_violations: 2,
    },
  ];

  const insertDevice = db.prepare(`
    INSERT INTO devices (
      pc_id, distance_cm, lux, status, violation_seconds, last_timestamp, last_seen_ms, total_violations
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertLog = db.prepare(`
    INSERT INTO telemetry_logs (
      pc_id, distance_cm, lux, status, violation_seconds, timestamp, created_at_ms
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  for (const item of initialDevices) {
    const seenMs = now - item.offset_ms;
    const iso = new Date(seenMs).toISOString();
    insertDevice.run(
      item.pc_id,
      item.distance_cm,
      item.lux,
      item.status,
      item.violation_seconds,
      iso,
      seenMs,
      item.total_violations
    );
    insertLog.run(
      item.pc_id,
      item.distance_cm,
      item.lux,
      item.status,
      item.violation_seconds,
      iso,
      seenMs
    );
  }

  insertLog.run(
    'LAB-02',
    41.5,
    240,
    'Peringatan',
    4,
    new Date(now - 90_000).toISOString(),
    now - 90_000
  );
  insertLog.run(
    'PC-DESAIN-01',
    29.8,
    105,
    'Bahaya',
    6,
    new Date(now - 140_000).toISOString(),
    now - 140_000
  );
}

seedInitialDemoDevices();

export function recordSensorTelemetry(payload: SensorPayload): DeviceRecord {
  const nowMs = Date.now();
  const isViolation = payload.status !== 'Aman' || payload.violation_seconds >= 5;

  const existing = db
    .prepare('SELECT total_violations FROM devices WHERE pc_id = ?')
    .get(payload.pc_id) as {total_violations: number} | undefined;

  const nextViolations = (existing?.total_violations ?? 0) + (isViolation ? 1 : 0);

  db.prepare(`
    INSERT INTO devices (
      pc_id, distance_cm, lux, status, violation_seconds, last_timestamp, last_seen_ms, total_violations
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(pc_id) DO UPDATE SET
      distance_cm = excluded.distance_cm,
      lux = excluded.lux,
      status = excluded.status,
      violation_seconds = excluded.violation_seconds,
      last_timestamp = excluded.last_timestamp,
      last_seen_ms = excluded.last_seen_ms,
      total_violations = excluded.total_violations
  `).run(
    payload.pc_id,
    payload.distance_cm,
    payload.lux,
    payload.status,
    payload.violation_seconds,
    payload.timestamp,
    nowMs,
    nextViolations
  );

  db.prepare(`
    INSERT INTO telemetry_logs (
      pc_id, distance_cm, lux, status, violation_seconds, timestamp, created_at_ms
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    payload.pc_id,
    payload.distance_cm,
    payload.lux,
    payload.status,
    payload.violation_seconds,
    payload.timestamp,
    nowMs
  );

  return {
    pc_id: payload.pc_id,
    distance_cm: payload.distance_cm,
    lux: payload.lux,
    status: payload.status,
    display_status: payload.status,
    violation_seconds: payload.violation_seconds,
    last_timestamp: payload.timestamp,
    last_seen_ms: nowMs,
    is_online: true,
    total_violations: nextViolations,
  };
}

export function listAllDevices(nowMs: number = Date.now()): DeviceRecord[] {
  const rows = db
    .prepare(
      `SELECT pc_id, distance_cm, lux, status, violation_seconds, last_timestamp, last_seen_ms, total_violations
       FROM devices
       ORDER BY last_seen_ms DESC, pc_id ASC`
    )
    .all() as Array<{
    pc_id: string;
    distance_cm: number;
    lux: number;
    status: EyeSafetyStatus;
    violation_seconds: number;
    last_timestamp: string;
    last_seen_ms: number;
    total_violations: number;
  }>;

  return rows.map((row) => {
    const online = isDeviceOnline(row.last_seen_ms, nowMs);
    return {
      ...row,
      is_online: online,
      display_status: resolveDisplayStatus(row.status, row.last_seen_ms, nowMs),
    };
  });
}

export function listRecentLogs(
  pcId?: string,
  limit: number = 50,
  violationsOnly: boolean = false
): TelemetryLogRecord[] {
  const safeLimit = Math.min(200, Math.max(1, limit));

  if (pcId) {
    if (violationsOnly) {
      return db
        .prepare(
          `SELECT id, pc_id, distance_cm, lux, status, violation_seconds, timestamp, created_at_ms
           FROM telemetry_logs
           WHERE pc_id = ? AND (status != 'Aman' OR violation_seconds > 0)
           ORDER BY created_at_ms DESC, id DESC
           LIMIT ?`
        )
        .all(pcId, safeLimit) as unknown as TelemetryLogRecord[];
    }
    return db
      .prepare(
        `SELECT id, pc_id, distance_cm, lux, status, violation_seconds, timestamp, created_at_ms
         FROM telemetry_logs
         WHERE pc_id = ?
         ORDER BY created_at_ms DESC, id DESC
         LIMIT ?`
      )
      .all(pcId, safeLimit) as unknown as TelemetryLogRecord[];
  }

  if (violationsOnly) {
    return db
      .prepare(
        `SELECT id, pc_id, distance_cm, lux, status, violation_seconds, timestamp, created_at_ms
         FROM telemetry_logs
         WHERE status != 'Aman' OR violation_seconds > 0
         ORDER BY created_at_ms DESC, id DESC
         LIMIT ?`
      )
      .all(safeLimit) as unknown as TelemetryLogRecord[];
  }

  return db
    .prepare(
      `SELECT id, pc_id, distance_cm, lux, status, violation_seconds, timestamp, created_at_ms
       FROM telemetry_logs
       ORDER BY created_at_ms DESC, id DESC
       LIMIT ?`
    )
    .all(safeLimit) as unknown as TelemetryLogRecord[];
}

export function getApiKeyStatus(): {
  configured: boolean;
  source: 'env' | 'claimed' | 'unclaimed';
} {
  const envKey = process.env.SENSOR_API_KEY?.trim();
  if (envKey) {
    return {configured: true, source: 'env'};
  }
  const claimed = db
    .prepare("SELECT value FROM server_settings WHERE key = 'sensor_api_key_hash'")
    .get() as {value: string} | undefined;
  if (claimed?.value) {
    return {configured: true, source: 'claimed'};
  }
  return {configured: false, source: 'unclaimed'};
}

function hashSecret(rawKey: string, saltHex: string): Buffer {
  return crypto.scryptSync(rawKey, saltHex, 32);
}

export function claimApiKey(rawKey: string): {ok: boolean; error?: string} {
  const envKey = process.env.SENSOR_API_KEY?.trim();
  if (envKey) {
    return {
      ok: false,
      error: 'API Key sudah dikonfigurasi melalui environment variable server.',
    };
  }
  const existing = db
    .prepare("SELECT value FROM server_settings WHERE key = 'sensor_api_key_hash'")
    .get() as {value: string} | undefined;
  if (existing?.value) {
    return {
      ok: false,
      error: 'API Key perangkat sudah diklaim sebelumnya.',
    };
  }
  const trimmed = rawKey.trim();
  if (trimmed.length < 12 || trimmed.length > 128) {
    return {
      ok: false,
      error: 'API Key minimal 12 karakter dan maksimal 128 karakter.',
    };
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const digest = hashSecret(trimmed, salt).toString('hex');
  db.prepare(
    "INSERT INTO server_settings (key, value) VALUES ('sensor_api_key_hash', ?)"
  ).run(`${salt}:${digest}`);
  return {ok: true};
}

export function verifySensorApiKey(providedKey: string | undefined): boolean {
  if (!providedKey) return false;
  const candidate = providedKey.trim();
  if (!candidate) return false;

  const envKey = process.env.SENSOR_API_KEY?.trim();
  if (envKey) {
    const a = Buffer.from(candidate);
    const b = Buffer.from(envKey);
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  const stored = db
    .prepare("SELECT value FROM server_settings WHERE key = 'sensor_api_key_hash'")
    .get() as {value: string} | undefined;
  if (!stored?.value) {
    return false;
  }

  const [saltHex, digestHex] = stored.value.split(':');
  if (!saltHex || !digestHex) return false;
  const expected = Buffer.from(digestHex, 'hex');
  const actual = hashSecret(candidate, saltHex);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}
