import {useCallback, useEffect, useMemo, useState} from 'react';
import {
  Activity,
  Code2,
  History,
  Monitor,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Sun,
  WifiOff,
} from 'lucide-react';
import {DeviceCard} from './components/DeviceCard';
import {DeviceDetailModal} from './components/DeviceDetailModal';
import {PWAInstallBanner} from './components/PWAInstallBanner';
import {SetupCodeView} from './components/SetupCodeView';
import {SimulatorModal} from './components/SimulatorModal';
import {ViolationTable} from './components/ViolationTable';
import {useOnlineStatus} from './hooks/useOnlineStatus';
import type {
  DashboardSummary,
  DeviceRecord,
  DisplayStatus,
  TelemetryLogRecord,
} from './utils/telemetry';

type ActiveTab = 'monitoring' | 'history' | 'setup';
type StatusFilter = 'Semua' | DisplayStatus;

export default function App() {
  const isBrowserOnline = useOnlineStatus();
  const [activeTab, setActiveTab] = useState<ActiveTab>('monitoring');
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem('eyeguard_theme');
      if (saved === 'dark' || saved === 'light') return saved;
      return window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light';
    }
    return 'light';
  });

  const [devices, setDevices] = useState<DeviceRecord[]>([]);
  const [summary, setSummary] = useState<DashboardSummary>({
    totalDevices: 0,
    onlineCount: 0,
    offlineCount: 0,
    safeCount: 0,
    warningCount: 0,
    dangerCount: 0,
  });
  const [recentViolations, setRecentViolations] = useState<TelemetryLogRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [serverConnected, setServerConnected] = useState(true);
  const [nowMs, setNowMs] = useState<number>(Date.now());

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('Semua');
  const [selectedPcId, setSelectedPcId] = useState<string | null>(null);
  const [simOpen, setSimOpen] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    window.localStorage.setItem('eyeguard_theme', theme);
  }, [theme]);

  const fetchDevices = useCallback(async () => {
    try {
      const res = await fetch('/api/devices');
      if (!res.ok) throw new Error('Server error');
      const data = await res.json();
      setDevices(Array.isArray(data.devices) ? data.devices : []);
      if (data.summary) setSummary(data.summary);
      setRecentViolations(
        Array.isArray(data.recent_violations) ? data.recent_violations : []
      );
      setServerConnected(true);
      setNowMs(Date.now());
    } catch {
      setServerConnected(false);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchDevices();
    const interval = window.setInterval(() => {
      void fetchDevices();
    }, 2000);
    return () => window.clearInterval(interval);
  }, [fetchDevices]);

  const filteredDevices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return devices.filter((device) => {
      const matchesQuery = !q || device.pc_id.toLowerCase().includes(q);
      const matchesStatus =
        statusFilter === 'Semua' || device.display_status === statusFilter;
      return matchesQuery && matchesStatus;
    });
  }, [devices, searchQuery, statusFilter]);

  const selectedDevice = useMemo(
    () => devices.find((d) => d.pc_id === selectedPcId) || null,
    [devices, selectedPcId]
  );

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 pb-20 md:pb-8">
      {/* Top Bar: 3-Zone Contract */}
      <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 h-14 md:h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('monitoring');
            }}
            className="text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
          >
            Smart Eye-Strain Guard
          </a>

          <nav
            aria-label="Navigasi utama"
            className="hidden md:flex items-center gap-6 text-sm font-medium"
          >
            <button
              type="button"
              onClick={() => setActiveTab('monitoring')}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'monitoring'
                  ? 'text-sky-600 dark:text-sky-400 underline underline-offset-8 decoration-2'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Monitoring
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('history')}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'history'
                  ? 'text-sky-600 dark:text-sky-400 underline underline-offset-8 decoration-2'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Riwayat Pelanggaran
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('setup')}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'setup'
                  ? 'text-sky-600 dark:text-sky-400 underline underline-offset-8 decoration-2'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Klien & Panduan
            </button>
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => setSimOpen(true)}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-sky-600 px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-sky-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Simulasi Sensor
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 sm:px-6 pt-6">
        <PWAInstallBanner />

        {/* Sub-header Workspace Toolbar */}
        <div className="mb-6 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              {activeTab === 'monitoring' && 'Pemantauan Ergonomi Layar Real-Time'}
              {activeTab === 'history' && 'Riwayat Pelanggaran Jarak & Cahaya'}
              {activeTab === 'setup' && 'Klien Desktop Windows, Backend & PWA'}
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              {serverConnected
                ? 'Server terhubung · Pembaruan otomatis setiap 2 detik · Batas offline 15 detik'
                : 'Koneksi ke server dashboard terputus · Mencoba menyambung kembali'}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void fetchDevices()}
              aria-label="Segarkan data perangkat"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Segarkan
            </button>
            <button
              type="button"
              onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
              aria-label={theme === 'dark' ? 'Ganti ke tema terang' : 'Ganti ke tema gelap'}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="h-4 w-4" aria-hidden="true" />
                  Terang
                </>
              ) : (
                <>
                  <Moon className="h-4 w-4" aria-hidden="true" />
                  Gelap
                </>
              )}
            </button>
          </div>
        </div>

        {activeTab === 'monitoring' && (
          <div className="space-y-8">
            {/* Ringkasan KPI */}
            <section
              aria-label="Ringkasan status perangkat"
              className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4"
            >
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Total PC Terdaftar
                </span>
                <p
                  data-testid="summary-total"
                  className="mt-1 font-mono-tabular text-2xl font-bold text-slate-900 dark:text-slate-100"
                >
                  {summary.totalDevices}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  PC Aktif (Online)
                </span>
                <p
                  data-testid="summary-online"
                  className="mt-1 font-mono-tabular text-2xl font-bold text-sky-600 dark:text-sky-400"
                >
                  {summary.onlineCount}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Status Aman
                </span>
                <p className="mt-1 font-mono-tabular text-2xl font-bold text-emerald-600 dark:text-emerald-400">
                  {summary.safeCount}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Peringatan
                </span>
                <p className="mt-1 font-mono-tabular text-2xl font-bold text-amber-600 dark:text-amber-400">
                  {summary.warningCount}
                </p>
              </div>
              <div className="col-span-2 sm:col-span-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Bahaya / Offline
                </span>
                <p className="mt-1 font-mono-tabular text-2xl font-bold text-rose-600 dark:text-rose-400">
                  {summary.dangerCount}{' '}
                  <span className="text-sm font-medium text-slate-500 dark:text-slate-400">
                    / {summary.offlineCount} off
                  </span>
                </p>
              </div>
            </section>

            {/* Pencarian & Filter */}
            <section className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-sm">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari PC ID (misal: LAB-01)..."
                  aria-label="Cari PC ID"
                  className="w-full min-h-[44px] rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pl-9 pr-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none"
                />
              </div>

              <div
                role="group"
                aria-label="Filter status perangkat"
                className="flex items-center gap-1 overflow-x-auto flex-nowrap rounded-lg bg-slate-200/70 dark:bg-slate-900 p-1 border border-slate-200 dark:border-slate-800"
              >
                {(
                  ['Semua', 'Aman', 'Peringatan', 'Bahaya', 'Offline'] as StatusFilter[]
                ).map((status) => (
                  <button
                    key={status}
                    type="button"
                    onClick={() => setStatusFilter(status)}
                    className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      statusFilter === status
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    {status}
                  </button>
                ))}
              </div>
            </section>

            {/* Grid Kartu Perangkat */}
            <section aria-label="Daftar perangkat PC">
              {loading ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {[1, 2, 3].map((i) => (
                    <div
                      key={i}
                      className="h-48 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse"
                    />
                  ))}
                </div>
              ) : filteredDevices.length === 0 ? (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center">
                  <Monitor
                    className="mx-auto h-8 w-8 text-slate-400"
                    aria-hidden="true"
                  />
                  <h2 className="mt-3 text-base font-semibold text-slate-900 dark:text-slate-100">
                    Tidak ada perangkat yang cocok
                  </h2>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Ubah filter pencarian atau kirim simulasi data sensor untuk menguji dashboard.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setStatusFilter('Semua');
                    }}
                    className="mt-4 min-h-[44px] rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Reset Filter
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {filteredDevices.map((device) => (
                    <DeviceCard
                      key={device.pc_id}
                      device={device}
                      nowMs={nowMs}
                      onSelect={(id) => setSelectedPcId(id)}
                    />
                  ))}
                </div>
              )}
            </section>

            {/* Cuplikan Riwayat Pelanggaran */}
            <section aria-label="Riwayat pelanggaran terbaru" className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                  Riwayat Pelanggaran Terbaru
                </h2>
                <button
                  type="button"
                  onClick={() => setActiveTab('history')}
                  className="text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
                >
                  Lihat Semua
                </button>
              </div>
              <ViolationTable
                logs={recentViolations.slice(0, 8)}
                isLoading={loading}
                onSelectDevice={(id) => setSelectedPcId(id)}
              />
            </section>
          </div>
        )}

        {activeTab === 'history' && (
          <section className="space-y-4">
            <ViolationTable
              logs={recentViolations}
              isLoading={loading}
              onSelectDevice={(id) => setSelectedPcId(id)}
            />
          </section>
        )}

        {activeTab === 'setup' && <SetupCodeView />}
      </main>

      {/* Bottom Tab Bar (Mobile Thumb Navigation, <= 15% viewport height) */}
      <nav
        aria-label="Navigasi seluler"
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 h-14 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md grid grid-cols-3"
      >
        <button
          type="button"
          onClick={() => setActiveTab('monitoring')}
          className={`flex flex-col items-center justify-center text-[11px] font-medium cursor-pointer ${
            activeTab === 'monitoring'
              ? 'text-sky-600 dark:text-sky-400'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <Activity className="h-5 w-5" aria-hidden="true" />
          <span className="mt-0.5">Monitoring</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('history')}
          className={`flex flex-col items-center justify-center text-[11px] font-medium cursor-pointer ${
            activeTab === 'history'
              ? 'text-sky-600 dark:text-sky-400'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <History className="h-5 w-5" aria-hidden="true" />
          <span className="mt-0.5">Riwayat</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('setup')}
          className={`flex flex-col items-center justify-center text-[11px] font-medium cursor-pointer ${
            activeTab === 'setup'
              ? 'text-sky-600 dark:text-sky-400'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <Code2 className="h-5 w-5" aria-hidden="true" />
          <span className="mt-0.5">Panduan</span>
        </button>
      </nav>

      {!isBrowserOnline && (
        <div
          role="status"
          className="fixed bottom-16 md:bottom-4 left-4 z-40 inline-flex items-center gap-2 rounded-lg bg-amber-600 px-3 py-2 text-xs font-semibold text-white shadow-lg"
        >
          <WifiOff className="h-4 w-4" aria-hidden="true" />
          Mode Offline — Menampilkan data cache terakhir
        </div>
      )}

      <DeviceDetailModal
        device={selectedDevice}
        onClose={() => setSelectedPcId(null)}
      />

      <SimulatorModal
        open={simOpen}
        onClose={() => setSimOpen(false)}
        onSubmitted={() => void fetchDevices()}
      />
    </div>
  );
}
