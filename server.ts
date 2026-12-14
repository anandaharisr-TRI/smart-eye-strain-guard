import 'dotenv/config';
import express, {type Request, type Response, type NextFunction} from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {
  claimApiKey,
  getApiKeyStatus,
  listAllDevices,
  listRecentLogs,
  recordSensorTelemetry,
  verifySensorApiKey,
} from './src/server/db';
import {
  computeDashboardSummary,
  evaluateEyeSafety,
  validateSensorPayload,
} from './src/utils/telemetry';

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.set('trust proxy', 1);
app.use(express.json({limit: '64kb'}));

// Explicit allowlist CORS only when ALLOWED_ORIGINS is configured; never wildcard on authenticated routes
const allowedOrigins = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((item) => item.trim())
  .filter(Boolean);

app.use((req: Request, res: Response, next: NextFunction) => {
  const origin = req.headers.origin;
  if (origin && allowedOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-API-Key');
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    service: 'smart-eye-strain-guard',
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/auth/key-status', (_req: Request, res: Response) => {
  res.json(getApiKeyStatus());
});

app.post('/api/auth/claim-key', (req: Request, res: Response) => {
  const apiKey = typeof req.body?.api_key === 'string' ? req.body.api_key : '';
  const result = claimApiKey(apiKey);
  if (!result.ok) {
    res.status(400).json({error: result.error || 'Gagal menyimpan API key.'});
    return;
  }
  res.status(201).json({ok: true, ...getApiKeyStatus()});
});

app.post('/api/sensor-data', (req: Request, res: Response) => {
  const keyStatus = getApiKeyStatus();
  if (!keyStatus.configured) {
    res.status(503).json({
      error:
        'API Key server belum dikonfigurasi. Atur SENSOR_API_KEY atau klaim kunci melalui dashboard.',
    });
    return;
  }

  const providedKey = req.header('X-API-Key');
  if (!verifySensorApiKey(providedKey)) {
    res.status(401).json({error: 'Unauthorized: X-API-Key tidak valid.'});
    return;
  }

  const validation = validateSensorPayload(req.body);
  if (!validation.valid) {
    res.status(400).json({error: validation.error});
    return;
  }

  const savedDevice = recordSensorTelemetry(validation.data);
  res.status(200).json({
    ok: true,
    device: savedDevice,
  });
});

app.post('/api/simulate-telemetry', (req: Request, res: Response) => {
  const pcId = typeof req.body?.pc_id === 'string' ? req.body.pc_id.trim() : '';
  const distanceCm = Number(req.body?.distance_cm);
  const lux = Number(req.body?.lux);
  const violationSeconds = Number(req.body?.violation_seconds ?? 0);

  const computedStatus =
    typeof req.body?.status === 'string'
      ? req.body.status
      : evaluateEyeSafety(distanceCm, lux);

  const validation = validateSensorPayload({
    pc_id: pcId,
    distance_cm: distanceCm,
    lux: lux,
    status: computedStatus,
    violation_seconds: violationSeconds,
    timestamp: new Date().toISOString(),
  });

  if (!validation.valid) {
    res.status(400).json({error: validation.error});
    return;
  }

  const savedDevice = recordSensorTelemetry(validation.data);
  res.status(200).json({
    ok: true,
    device: savedDevice,
  });
});

app.get('/api/devices', (_req: Request, res: Response) => {
  const nowMs = Date.now();
  const devices = listAllDevices(nowMs);
  const summary = computeDashboardSummary(devices);
  const recentViolations = listRecentLogs(undefined, 30, true);
  res.json({
    server_time: new Date(nowMs).toISOString(),
    summary,
    devices,
    recent_violations: recentViolations,
  });
});

app.get('/api/logs', (req: Request, res: Response) => {
  const limit = Number(req.query.limit) || 50;
  const violationsOnly = req.query.violations_only === 'true';
  const logs = listRecentLogs(undefined, limit, violationsOnly);
  res.json({logs});
});

app.get('/api/logs/:pc_id', (req: Request, res: Response) => {
  const pcId = String(req.params.pc_id || '').trim();
  if (!pcId || !/^[A-Za-z0-9_-]+$/.test(pcId)) {
    res.status(400).json({error: 'Format pc_id tidak valid.'});
    return;
  }
  const limit = Number(req.query.limit) || 50;
  const logs = listRecentLogs(pcId, limit, false);
  res.json({pc_id: pcId, logs});
});

const ALLOWLISTED_SOURCE_FILES: ReadonlyArray<{
  id: string;
  label: string;
  path: string;
  filename: string;
  category: 'desktop' | 'backend' | 'esp32';
}> = [
  {
    id: 'client_app',
    label: 'Klien Desktop Windows (GUI + System Tray)',
    path: 'desktop-client/client_app.py',
    filename: 'client_app.py',
    category: 'desktop',
  },
  {
    id: 'desktop_req',
    label: 'Dependensi Python Desktop',
    path: 'desktop-client/requirements.txt',
    filename: 'requirements.txt',
    category: 'desktop',
  },
  {
    id: 'inno_setup',
    label: 'Skrip Installer Windows Start Menu (Inno Setup)',
    path: 'desktop-client/build_installer.iss',
    filename: 'build_installer.iss',
    category: 'desktop',
  },
  {
    id: 'flask_app',
    label: 'Backend API Python Flask (app.py)',
    path: 'backend-flask/app.py',
    filename: 'app.py',
    category: 'backend',
  },
  {
    id: 'flask_req',
    label: 'Dependensi Python Flask',
    path: 'backend-flask/requirements.txt',
    filename: 'requirements.txt',
    category: 'backend',
  },
  {
    id: 'esp32_ino',
    label: 'Firmware ESP32 (VL53L0X + LDR + LED + Buzzer)',
    path: 'esp32/smart_eye_strain_guard.ino',
    filename: 'smart_eye_strain_guard.ino',
    category: 'esp32',
  },
];

app.get('/api/source-files', (_req: Request, res: Response) => {
  const rootDir = process.cwd();
  const files = ALLOWLISTED_SOURCE_FILES.map((item) => {
    const resolved = path.resolve(rootDir, item.path);
    const content = resolved.startsWith(rootDir + path.sep) && fs.existsSync(resolved)
      ? fs.readFileSync(resolved, 'utf8')
      : '';
    return {
      id: item.id,
      label: item.label,
      path: item.path,
      filename: item.filename,
      category: item.category,
      content,
    };
  });
  res.json({files});
});

async function startServer(): Promise<void> {
  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: {
          server: httpServer,
        },
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req: Request, res: Response) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Smart Eye-Strain Guard server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
