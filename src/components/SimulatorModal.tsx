import {useState, type FormEvent} from 'react';
import {Send, X} from 'lucide-react';
import {evaluateEyeSafety} from '../utils/telemetry';

interface SimulatorModalProps {
  open: boolean;
  onClose: () => void;
  onSubmitted: () => void;
}

export function SimulatorModal({
  open,
  onClose,
  onSubmitted,
}: SimulatorModalProps) {
  const [pcId, setPcId] = useState('LAB-01');
  const [distanceCm, setDistanceCm] = useState('34');
  const [lux, setLux] = useState('120');
  const [violationSeconds, setViolationSeconds] = useState('6');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  if (!open) return null;

  const parsedDist = Number(distanceCm);
  const parsedLux = Number(lux);
  const previewStatus =
    Number.isFinite(parsedDist) && Number.isFinite(parsedLux)
      ? evaluateEyeSafety(parsedDist, parsedLux)
      : 'Aman';

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      const res = await fetch('/api/simulate-telemetry', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          pc_id: pcId.trim(),
          distance_cm: Number(distanceCm),
          lux: Number(lux),
          violation_seconds: Number(violationSeconds),
          status: previewStatus,
        }),
      });
      const body = await res.json();
      if (!res.ok) {
        setError(body.error || 'Gagal mengirim simulasi.');
        return;
      }
      onSubmitted();
      onClose();
    } catch {
      setError('Gagal terhubung ke server.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-sm sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sim-modal-title"
    >
      <div className="w-full max-w-md rounded-t-2xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-2xl">
        <div className="flex items-center justify-between">
          <h2
            id="sim-modal-title"
            className="text-lg font-semibold text-slate-900 dark:text-slate-100"
          >
            Kirim Simulasi Sensor ESP32
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog simulasi sensor"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Uji pembaruan real-time dashboard dan pencatatan log pelanggaran tanpa perangkat keras fisik.
        </p>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div>
            <label
              htmlFor="sim-pc-id"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              PC ID
            </label>
            <input
              id="sim-pc-id"
              type="text"
              required
              value={pcId}
              onChange={(e) => setPcId(e.target.value)}
              placeholder="Contoh: LAB-01 atau PC-99"
              className="mt-1 w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100 focus:border-sky-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="sim-distance"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Jarak Mata (cm)
              </label>
              <input
                id="sim-distance"
                type="number"
                step="0.1"
                min="0"
                max="500"
                required
                value={distanceCm}
                onChange={(e) => setDistanceCm(e.target.value)}
                className="mt-1 w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 font-mono-tabular text-sm text-slate-900 dark:text-slate-100 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="sim-lux"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Cahaya (lux)
              </label>
              <input
                id="sim-lux"
                type="number"
                step="1"
                min="0"
                max="100000"
                required
                value={lux}
                onChange={(e) => setLux(e.target.value)}
                className="mt-1 w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 font-mono-tabular text-sm text-slate-900 dark:text-slate-100 focus:border-sky-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 items-end">
            <div>
              <label
                htmlFor="sim-violation"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Durasi Pelanggaran (dtk)
              </label>
              <input
                id="sim-violation"
                type="number"
                min="0"
                max="3600"
                required
                value={violationSeconds}
                onChange={(e) => setViolationSeconds(e.target.value)}
                className="mt-1 w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 font-mono-tabular text-sm text-slate-900 dark:text-slate-100 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div className="rounded-lg bg-slate-50 dark:bg-slate-950 px-3 py-2.5 border border-slate-200 dark:border-slate-800">
              <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                Status Terhitung
              </span>
              <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {previewStatus}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setDistanceCm('64');
                setLux('420');
                setViolationSeconds('0');
              }}
              className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              Preset Aman
            </button>
            <button
              type="button"
              onClick={() => {
                setDistanceCm('45');
                setLux('230');
                setViolationSeconds('3');
              }}
              className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              Preset Peringatan
            </button>
            <button
              type="button"
              onClick={() => {
                setDistanceCm('28');
                setLux('95');
                setViolationSeconds('6');
              }}
              className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              Preset Bahaya
            </button>
          </div>

          {error && (
            <p className="text-xs font-medium text-rose-600 dark:text-rose-400">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-60 transition-colors cursor-pointer"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
              {submitting ? 'Mengirim...' : 'Kirim Data Sensor'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
