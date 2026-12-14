import {useEffect, useState} from 'react';
import {X} from 'lucide-react';
import type {DeviceRecord, TelemetryLogRecord} from '../utils/telemetry';
import {ViolationTable} from './ViolationTable';

interface DeviceDetailModalProps {
  device: DeviceRecord | null;
  onClose: () => void;
}

export function DeviceDetailModal({device, onClose}: DeviceDetailModalProps) {
  const [logs, setLogs] = useState<TelemetryLogRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!device) return;
    let cancelled = false;
    setLoading(true);
    setError('');

    fetch(`/api/logs/${encodeURIComponent(device.pc_id)}?limit=40`)
      .then(async (res) => {
        if (!res.ok) throw new Error('Gagal memuat riwayat perangkat.');
        return res.json();
      })
      .then((data) => {
        if (!cancelled) {
          setLogs(Array.isArray(data.logs) ? data.logs : []);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Terjadi kesalahan.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [device?.pc_id, device?.last_seen_ms]);

  if (!device) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-sm sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="device-detail-title"
    >
      <div className="w-full max-w-3xl max-h-[88vh] flex flex-col rounded-t-2xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 px-6 py-4">
          <div>
            <h2
              id="device-detail-title"
              className="text-lg font-semibold text-slate-900 dark:text-slate-100"
            >
              Detail Telemetri · {device.pc_id}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Status: {device.display_status} · Jarak terakhir:{' '}
              <span className="font-mono-tabular">{device.distance_cm.toFixed(1)} cm</span> ·
              Cahaya: <span className="font-mono-tabular">{Math.round(device.lux)} lux</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup detail perangkat"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-4">
          {error ? (
            <div className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 p-4 text-sm text-rose-700 dark:text-rose-300">
              {error}
            </div>
          ) : (
            <ViolationTable logs={logs} isLoading={loading} />
          )}
        </div>
      </div>
    </div>
  );
}
