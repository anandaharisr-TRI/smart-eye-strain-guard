import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  MonitorOff,
  ShieldAlert,
} from 'lucide-react';
import {
  formatRelativeTime,
  type DeviceRecord,
  type DisplayStatus,
} from '../utils/telemetry';

interface DeviceCardProps {
  device: DeviceRecord;
  nowMs: number;
  onSelect: (pcId: string) => void;
}

const STATUS_STYLE: Record<
  DisplayStatus,
  {
    textClass: string;
    bgClass: string;
    Icon: typeof CheckCircle2;
  }
> = {
  Aman: {
    textClass: 'text-emerald-700 dark:text-emerald-400',
    bgClass: 'bg-emerald-50 dark:bg-emerald-950/50',
    Icon: CheckCircle2,
  },
  Peringatan: {
    textClass: 'text-amber-700 dark:text-amber-400',
    bgClass: 'bg-amber-50 dark:bg-amber-950/50',
    Icon: AlertTriangle,
  },
  Bahaya: {
    textClass: 'text-rose-700 dark:text-rose-400',
    bgClass: 'bg-rose-50 dark:bg-rose-950/50',
    Icon: ShieldAlert,
  },
  Offline: {
    textClass: 'text-slate-600 dark:text-slate-400',
    bgClass: 'bg-slate-100 dark:bg-slate-800',
    Icon: MonitorOff,
  },
};

export function DeviceCard({device, nowMs, onSelect}: DeviceCardProps) {
  const style = STATUS_STYLE[device.display_status];
  const StatusIcon = style.Icon;
  const relativeUpdate = formatRelativeTime(device.last_seen_ms, nowMs);

  return (
    <button
      type="button"
      onClick={() => onSelect(device.pc_id)}
      aria-label={`Lihat riwayat perangkat ${device.pc_id}, status ${device.display_status}`}
      className="group w-full text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 hover:border-sky-500/70 dark:hover:border-sky-400/70 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 cursor-pointer"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
            {device.pc_id}
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {device.is_online ? 'Aktif' : 'Terputus'} · {relativeUpdate}
          </p>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold shrink-0 whitespace-nowrap ${style.bgClass} ${style.textClass}`}
        >
          <StatusIcon className="h-3.5 w-3.5" aria-hidden="true" />
          {device.display_status}
        </span>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 p-3">
        <div>
          <span className="block text-xs text-slate-500 dark:text-slate-400">
            Jarak Mata
          </span>
          <span className="mt-0.5 block font-mono-tabular text-xl font-bold text-slate-900 dark:text-slate-100">
            {device.distance_cm.toFixed(1)}{' '}
            <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
              cm
            </span>
          </span>
        </div>

        <div>
          <span className="block text-xs text-slate-500 dark:text-slate-400">
            Pencahayaan
          </span>
          <span className="mt-0.5 block font-mono-tabular text-xl font-bold text-slate-900 dark:text-slate-100">
            {Math.round(device.lux)}{' '}
            <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
              lux
            </span>
          </span>
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 border-t border-slate-100 dark:border-slate-800/80 pt-3">
        <span className="font-mono-tabular">
          Pelanggaran: {device.violation_seconds} dtk · Total: {device.total_violations}
        </span>
        <span className="inline-flex items-center gap-0.5 font-medium text-sky-600 dark:text-sky-400 group-hover:translate-x-0.5 transition-transform">
          Riwayat
          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
      </div>
    </button>
  );
}
