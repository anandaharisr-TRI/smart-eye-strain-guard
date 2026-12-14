import {AlertTriangle, CheckCircle2, ShieldAlert} from 'lucide-react';
import type {EyeSafetyStatus, TelemetryLogRecord} from '../utils/telemetry';

interface ViolationTableProps {
  logs: TelemetryLogRecord[];
  isLoading: boolean;
  onSelectDevice?: (pcId: string) => void;
}

const STATUS_BADGE: Record<
  EyeSafetyStatus,
  {cls: string; Icon: typeof CheckCircle2}
> = {
  Aman: {
    cls: 'text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50',
    Icon: CheckCircle2,
  },
  Peringatan: {
    cls: 'text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/50',
    Icon: AlertTriangle,
  },
  Bahaya: {
    cls: 'text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/50',
    Icon: ShieldAlert,
  },
};

export function ViolationTable({
  logs,
  isLoading,
  onSelectDevice,
}: ViolationTableProps) {
  if (isLoading) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
        <div className="space-y-3">
          {[1, 2, 3].map((row) => (
            <div
              key={row}
              className="h-10 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse"
            />
          ))}
        </div>
      </div>
    );
  }

  if (logs.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center">
        <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
          Belum ada catatan pelanggaran
        </p>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Semua PC yang terhubung saat ini berada pada jarak dan pencahayaan yang aman.
        </p>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-xs font-semibold text-slate-600 dark:text-slate-400">
              <th className="py-3 px-4">PC ID</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4 text-right">Jarak (cm)</th>
              <th className="py-3 px-4 text-right">Cahaya (lux)</th>
              <th className="py-3 px-4 text-right">Durasi</th>
              <th className="py-3 px-4 text-right">Waktu</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
            {logs.map((log) => {
              const badge = STATUS_BADGE[log.status];
              const StatusIcon = badge.Icon;
              const timeLabel = new Date(log.timestamp).toLocaleTimeString(
                'id-ID',
                {
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                }
              );

              return (
                <tr
                  key={log.id}
                  className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <td className="py-3 px-4 font-semibold text-slate-900 dark:text-slate-100">
                    {onSelectDevice ? (
                      <button
                        type="button"
                        onClick={() => onSelectDevice(log.pc_id)}
                        className="hover:text-sky-600 dark:hover:text-sky-400 hover:underline cursor-pointer"
                      >
                        {log.pc_id}
                      </button>
                    ) : (
                      log.pc_id
                    )}
                  </td>
                  <td className="py-3 px-4">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-semibold whitespace-nowrap ${badge.cls}`}
                    >
                      <StatusIcon className="h-3.5 w-3.5" aria-hidden="true" />
                      {log.status}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right font-mono-tabular text-slate-700 dark:text-slate-300">
                    {log.distance_cm.toFixed(1)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono-tabular text-slate-700 dark:text-slate-300">
                    {Math.round(log.lux)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono-tabular text-slate-700 dark:text-slate-300">
                    {log.violation_seconds} dtk
                  </td>
                  <td className="py-3 px-4 text-right font-mono-tabular text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    {timeLabel}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
