export type EyeSafetyStatus = 'Aman' | 'Peringatan' | 'Bahaya';
export type DisplayStatus = EyeSafetyStatus | 'Offline';

export interface SensorPayload {
  pc_id: string;
  distance_cm: number;
  lux: number;
  status: EyeSafetyStatus;
  violation_seconds: number;
  timestamp: string;
}

export interface DeviceRecord {
  pc_id: string;
  distance_cm: number;
  lux: number;
  status: EyeSafetyStatus;
  display_status: DisplayStatus;
  violation_seconds: number;
  last_timestamp: string;
  last_seen_ms: number;
  is_online: boolean;
  total_violations: number;
}

export interface TelemetryLogRecord {
  id: number;
  pc_id: string;
  distance_cm: number;
  lux: number;
  status: EyeSafetyStatus;
  violation_seconds: number;
  timestamp: string;
  created_at_ms: number;
}

export interface DashboardSummary {
  totalDevices: number;
  onlineCount: number;
  offlineCount: number;
  safeCount: number;
  warningCount: number;
  dangerCount: number;
}

export const OFFLINE_TIMEOUT_MS = 15_000;
export const ALLOWED_STATUSES: ReadonlySet<EyeSafetyStatus> = new Set([
  'Aman',
  'Peringatan',
  'Bahaya',
]);

export function evaluateEyeSafety(distanceCm: number, lux: number): EyeSafetyStatus {
  if (distanceCm < 40 || lux < 150) {
    return 'Bahaya';
  }
  if (distanceCm < 50 || lux < 250) {
    return 'Peringatan';
  }
  return 'Aman';
}

export function isDeviceOnline(
  lastSeenMs: number,
  nowMs: number = Date.now(),
  timeoutMs: number = OFFLINE_TIMEOUT_MS
): boolean {
  if (!Number.isFinite(lastSeenMs)) return false;
  return nowMs - lastSeenMs <= timeoutMs;
}

export function resolveDisplayStatus(
  status: EyeSafetyStatus,
  lastSeenMs: number,
  nowMs: number = Date.now()
): DisplayStatus {
  return isDeviceOnline(lastSeenMs, nowMs) ? status : 'Offline';
}

export function computeDashboardSummary(devices: DeviceRecord[]): DashboardSummary {
  let onlineCount = 0;
  let offlineCount = 0;
  let safeCount = 0;
  let warningCount = 0;
  let dangerCount = 0;

  for (const device of devices) {
    if (device.is_online) {
      onlineCount += 1;
      if (device.status === 'Aman') safeCount += 1;
      else if (device.status === 'Peringatan') warningCount += 1;
      else if (device.status === 'Bahaya') dangerCount += 1;
    } else {
      offlineCount += 1;
    }
  }

  return {
    totalDevices: devices.length,
    onlineCount,
    offlineCount,
    safeCount,
    warningCount,
    dangerCount,
  };
}

export type ValidationResult =
  | {valid: true; data: SensorPayload}
  | {valid: false; error: string};

export function validateSensorPayload(body: unknown): ValidationResult {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return {valid: false, error: 'Payload harus berupa objek JSON yang valid.'};
  }

  const raw = body as Record<string, unknown>;
  const pcId = typeof raw.pc_id === 'string' ? raw.pc_id.trim() : '';
  if (!pcId || pcId.length > 48 || !/^[A-Za-z0-9_-]+$/.test(pcId)) {
    return {
      valid: false,
      error: 'Field pc_id wajib diisi (1-48 karakter alfanumerik, "-" atau "_").',
    };
  }

  const distanceCm = Number(raw.distance_cm);
  if (!Number.isFinite(distanceCm) || distanceCm < 0 || distanceCm > 500) {
    return {
      valid: false,
      error: 'Field distance_cm harus berupa angka antara 0 hingga 500 cm.',
    };
  }

  const lux = Number(raw.lux);
  if (!Number.isFinite(lux) || lux < 0 || lux > 100000) {
    return {
      valid: false,
      error: 'Field lux harus berupa angka antara 0 hingga 100000 lux.',
    };
  }

  const status = raw.status;
  if (typeof status !== 'string' || !ALLOWED_STATUSES.has(status as EyeSafetyStatus)) {
    return {
      valid: false,
      error: 'Field status harus bernilai "Aman", "Peringatan", atau "Bahaya".',
    };
  }

  const violationSeconds = Number(raw.violation_seconds);
  if (
    !Number.isFinite(violationSeconds) ||
    violationSeconds < 0 ||
    violationSeconds > 86400
  ) {
    return {
      valid: false,
      error: 'Field violation_seconds harus berupa angka non-negatif (0-86400).',
    };
  }

  const timestamp =
    typeof raw.timestamp === 'string' ? raw.timestamp.trim() : '';
  const parsedTime = Date.parse(timestamp);
  if (!timestamp || Number.isNaN(parsedTime)) {
    return {
      valid: false,
      error: 'Field timestamp wajib diisi dalam format ISO-8601 yang valid.',
    };
  }

  return {
    valid: true,
    data: {
      pc_id: pcId,
      distance_cm: Math.round(distanceCm * 10) / 10,
      lux: Math.round(lux * 10) / 10,
      status: status as EyeSafetyStatus,
      violation_seconds: Math.round(violationSeconds),
      timestamp: new Date(parsedTime).toISOString(),
    },
  };
}

export function formatRelativeTime(
  lastSeenMs: number,
  nowMs: number = Date.now()
): string {
  const diffSec = Math.max(0, Math.floor((nowMs - lastSeenMs) / 1000));
  if (diffSec < 3) return 'Baru saja';
  if (diffSec < 60) return `${diffSec} dtk lalu`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} mnt lalu`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} jam lalu`;
  const diffDay = Math.floor(diffHour / 24);
  return `${diffDay} hari lalu`;
}
