import {useEffect, useState, type FormEvent} from 'react';
import {Check, Copy, Download, KeyRound} from 'lucide-react';

interface SourceFileEntry {
  id: string;
  label: string;
  path: string;
  filename: string;
  category: 'desktop' | 'backend' | 'esp32';
  content: string;
}

export function SetupCodeView() {
  const [files, setFiles] = useState<SourceFileEntry[]>([]);
  const [selectedId, setSelectedId] = useState<string>('client_app');
  const [copiedId, setCopiedId] = useState<string>('');
  const [keyStatus, setKeyStatus] = useState<{
    configured: boolean;
    source: 'env' | 'claimed' | 'unclaimed';
  } | null>(null);
  const [newApiKey, setNewApiKey] = useState('');
  const [keyMessage, setKeyMessage] = useState('');
  const [keyError, setKeyError] = useState('');

  useEffect(() => {
    fetch('/api/source-files')
      .then((res) => res.json())
      .then((data) => {
        if (Array.isArray(data.files)) {
          setFiles(data.files);
        }
      })
      .catch(() => {});

    fetch('/api/auth/key-status')
      .then((res) => res.json())
      .then((data) => setKeyStatus(data))
      .catch(() => {});
  }, []);

  const activeFile = files.find((f) => f.id === selectedId) || files[0];

  async function handleCopy(entry: SourceFileEntry) {
    try {
      await navigator.clipboard.writeText(entry.content);
      setCopiedId(entry.id);
      setTimeout(() => setCopiedId(''), 2000);
    } catch {
      // Clipboard fallback ignored if denied
    }
  }

  function handleDownload(entry: SourceFileEntry) {
    const blob = new Blob([entry.content], {type: 'text/plain;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = entry.filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleClaimKey(e: FormEvent) {
    e.preventDefault();
    setKeyError('');
    setKeyMessage('');
    try {
      const res = await fetch('/api/auth/claim-key', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({api_key: newApiKey}),
      });
      const data = await res.json();
      if (!res.ok) {
        setKeyError(data.error || 'Gagal menyimpan API Key.');
        return;
      }
      setKeyStatus({configured: true, source: data.source});
      setKeyMessage('API Key perangkat berhasil disimpan di server. Gunakan kunci yang sama pada client_app.py.');
      setNewApiKey('');
    } catch {
      setKeyError('Tidak dapat terhubung ke server.');
    }
  }

  return (
    <div className="space-y-8">
      {/* Konfigurasi API Key Perangkat */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
              <KeyRound className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Keamanan Endpoint Perangkat (X-API-Key)
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {keyStatus?.configured
                  ? `API Key aktif (${keyStatus.source === 'env' ? 'dari environment SENSOR_API_KEY' : 'tersimpan terenkripsi di database server'}).`
                  : 'Belum ada API Key perangkat yang aktif. Tetapkan minimal 12 karakter untuk mengautentikasi client_app.py.'}
              </p>
            </div>
          </div>
        </div>

        {keyStatus && !keyStatus.configured && (
          <form onSubmit={handleClaimKey} className="mt-4 flex flex-col sm:flex-row gap-3">
            <input
              type="password"
              required
              minLength={12}
              value={newApiKey}
              onChange={(e) => setNewApiKey(e.target.value)}
              placeholder="Masukkan API Key baru (minimal 12 karakter)"
              aria-label="API Key perangkat baru"
              className="flex-1 min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100 focus:border-sky-500 focus:outline-none"
            />
            <button
              type="submit"
              className="min-h-[44px] rounded-lg bg-sky-600 px-5 py-2 text-sm font-semibold text-white hover:bg-sky-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Simpan API Key Server
            </button>
          </form>
        )}

        {keyMessage && (
          <p className="mt-3 text-xs font-medium text-emerald-600 dark:text-emerald-400">
            {keyMessage}
          </p>
        )}
        {keyError && (
          <p className="mt-3 text-xs font-medium text-rose-600 dark:text-rose-400">
            {keyError}
          </p>
        )}
      </section>

      {/* Ringkasan Panduan Build & Instalasi */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            01. Build Aplikasi Desktop Windows (.exe)
          </h3>
          <ol className="mt-3 space-y-2 text-xs text-slate-600 dark:text-slate-400 list-decimal list-inside leading-relaxed">
            <li>Masuk ke folder <code className="font-mono-tabular">desktop-client/</code> lalu jalankan <code className="font-mono-tabular">pip install -r requirements.txt</code>.</li>
            <li>Kemas menjadi executable tanpa jendela CMD: <code className="font-mono-tabular block mt-1 p-2 rounded bg-slate-100 dark:bg-slate-950 text-slate-800 dark:text-slate-200 overflow-x-auto">pyinstaller --noconsole --onefile --name "SmartEyeStrainGuard" --hidden-import="pystray._win32" client_app.py</code></li>
            <li>Buka <code className="font-mono-tabular">build_installer.iss</code> menggunakan Inno Setup Compiler lalu klik Build untuk menghasilkan installer Start Menu resmi.</li>
          </ol>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            02. Deploy Backend Online (Flask / Node)
          </h3>
          <ol className="mt-3 space-y-2 text-xs text-slate-600 dark:text-slate-400 list-decimal list-inside leading-relaxed">
            <li>Gunakan folder <code className="font-mono-tabular">backend-flask/</code> untuk hosting di Render, Railway, atau VPS Ubuntu.</li>
            <li>Set environment variable <code className="font-mono-tabular">SENSOR_API_KEY</code> dengan token acak yang kuat.</li>
            <li>Jalankan dengan Gunicorn: <code className="font-mono-tabular block mt-1 p-2 rounded bg-slate-100 dark:bg-slate-950 text-slate-800 dark:text-slate-200 overflow-x-auto">gunicorn -w 2 -b 0.0.0.0:5000 app:app</code></li>
          </ol>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            03. Instalasi PWA di HP Android
          </h3>
          <ol className="mt-3 space-y-2 text-xs text-slate-600 dark:text-slate-400 list-decimal list-inside leading-relaxed">
            <li>Buka URL HTTPS dashboard ini melalui Google Chrome di HP Android.</li>
            <li>Ketuk tombol <strong>Install Sekarang</strong> pada banner di atas, atau buka menu titik tiga Chrome lalu pilih <strong>Tambahkan ke layar utama / Install app</strong>.</li>
            <li>Ikon Smart Eye-Strain Guard akan muncul di menu aplikasi Android dan berjalan layar penuh tanpa bilah URL.</li>
          </ol>
        </div>
      </section>

      {/* Penampil & Pengunduh Source Code */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="border-b border-slate-200 dark:border-slate-800 px-5 py-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Berkas Source Code Klien Desktop, Backend & ESP32
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Pilih berkas di bawah untuk menyalin atau mengunduh kode lengkap.
            </p>
          </div>
          {activeFile && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopy(activeFile)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                {copiedId === activeFile.id ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                    Tersalin
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    Salin Kode
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => handleDownload(activeFile)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 px-3 py-1.5 text-xs font-semibold text-white dark:text-slate-900 hover:opacity-90 transition-opacity cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Unduh {activeFile.filename}
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto flex-nowrap border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 px-4 py-2.5">
          {files.map((file) => (
            <button
              key={file.id}
              type="button"
              onClick={() => setSelectedId(file.id)}
              className={`min-h-[38px] rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeFile?.id === file.id
                  ? 'bg-white dark:bg-slate-800 text-sky-600 dark:text-sky-400 shadow-sm border border-slate-200 dark:border-slate-700'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {file.category === 'backend' ? `flask/${file.filename}` : file.filename}
            </button>
          ))}
        </div>

        {activeFile && (
          <div className="p-4 bg-slate-950 text-slate-100 overflow-x-auto max-h-[460px] overflow-y-auto">
            <pre className="font-mono-tabular text-xs leading-relaxed">
              <code>{activeFile.content}</code>
            </pre>
          </div>
        )}
      </section>
    </div>
  );
}
