// Pace - a rehearsal coach for talks, demos and interviews.
// Runs SmartSpectra locally, streams two live signals to the page, keeps nothing.

import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

const here = fileURLToPath(new URL('.', import.meta.url));
const publicDir = join(here, 'public');
const PORT = Number(process.env.PORT || 8787);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

// ---------- SDK session -----------------------------------------------------
// Loaded lazily so the page still runs (in demo mode) on a machine where the
// native SDK cannot load.
let sdkModule = null;
let loadError = null;
async function loadSdk() {
  if (sdkModule || loadError) return sdkModule;
  try {
    sdkModule = await import('@smartspectra/node-sdk');
    const { SmartSpectraSDK, breathingMetrics } = sdkModule;
    if (!SmartSpectraSDK || !breathingMetrics) throw new Error('unexpected SDK shape');
  } catch (err) {
    loadError = err;
    sdkModule = null;
  }
  return sdkModule;
}

class Session {
  constructor() {
    this.sdk = null;
    this.listeners = new Set();
    this.startedAt = 0;
    this.samples = 0;
  }

  on(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(event) {
    for (const fn of this.listeners) {
      try { fn(event); } catch { /* a dead listener must not kill the session */ }
    }
  }

  async start(metrics) {
    const mod = await loadSdk();
    if (!mod) throw new Error(loadError?.message || 'SmartSpectra SDK is not available on this machine');

    const { SmartSpectraSDK, PixelFormat, decodeMetrics, breathingMetrics, cardioMetrics, faceMetrics } = mod;
    const requested = [];
    if (metrics.breathing) requested.push(...breathingMetrics);
    if (metrics.cardio) requested.push(...cardioMetrics);
    if (metrics.face) requested.push(...faceMetrics);

    this.sdk = new SmartSpectraSDK({
      apiKey: process.env.SMARTSPECTRA_API_KEY,
      requestedMetrics: requested,
      enableTelemetry: process.env.SMARTSPECTRA_TELEMETRY === 'true',
    });

    this.sdk.on('metrics', (buf) => {
      let m;
      try { m = decodeMetrics(buf); } catch { return; }
      if (!m || Buffer.isBuffer(m)) return;
      this.samples += 1;

      const br = m.breathing?.rate?.at(-1);
      const pulse = m.cardio?.pulseRate?.at(-1);
      const talk = m.face?.talking?.at(-1);
      const chest = m.breathing?.upperTrace?.at(-1);

      this.emit({
        type: 'sample',
        t: Date.now() - this.startedAt,
        br: br?.value ?? null,
        brStable: br?.stable ?? false,
        brConf: br?.confidence ?? null,
        pulse: pulse?.value ?? null,
        pulseStable: pulse?.stable ?? false,
        talking: talk?.detected ?? null,
        chest: chest?.value ?? null,
      });
    });

    this.sdk.on('validationStatus', (status) => {
      this.emit({ type: 'validation', code: status?.code ?? status, message: status?.message ?? '' });
    });

    this.sdk.on('error', (err) => {
      this.emit({ type: 'error', message: err?.message || String(err), retryable: err?.retryable ?? false });
    });

    this.sdk.useCustomInput();
    this.startedAt = Date.now();
    this.sdk.start();
  }

  frame(buf, width, height) {
    if (!this.sdk || !sdkModule) return;
    try {
      this.sdk.sendFrame(buf, width, height, width * 3, sdkModule.PixelFormat.kRGB, Date.now() * 1000);
    } catch (err) {
      this.emit({ type: 'error', message: err.message, retryable: true });
    }
  }

  async stop() {
    const sdk = this.sdk;
    this.sdk = null;
    if (!sdk) return;
    try { sdk.stop(); } catch { /* already down */ }
    try { await sdk.destroy(); } catch { /* already down */ }
  }
}

const session = new Session();

// ---------- HTTP ------------------------------------------------------------
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);

  if (url.pathname === '/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.write('retry: 2000\n\n');
    const off = session.on((event) => res.write(`data: ${JSON.stringify(event)}\n\n`));
    const beat = setInterval(() => res.write(': keep-alive\n\n'), 15000);
    req.on('close', () => { clearInterval(beat); off(); });
    return;
  }

  if (url.pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, sdk: Boolean(sdkModule), sdkError: loadError ? loadError.message : null }));
    return;
  }

  const rel = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, '');
  const path = normalize(join(publicDir, rel));
  if (!path.startsWith(publicDir)) {
    res.writeHead(403).end('no');
    return;
  }
  try {
    const body = await readFile(path);
    res.writeHead(200, { 'Content-Type': MIME[extname(path)] || 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('not found');
  }
});

// ---------- Frames ----------------------------------------------------------
const wss = new WebSocketServer({ server, path: '/frames' });

wss.on('connection', (ws) => {
  const off = session.on((event) => {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(event));
  });

  ws.on('message', async (data, isBinary) => {
    if (isBinary) {
      session.frame(data, 320, 240);
      return;
    }
    let msg;
    try { msg = JSON.parse(data.toString()); } catch { return; }
    if (msg.type === 'start') {
      try {
        await session.start({ breathing: true, cardio: true, face: true });
        ws.send(JSON.stringify({ type: 'started' }));
      } catch (err) {
        ws.send(JSON.stringify({ type: 'error', message: err.message, fatal: true }));
      }
    }
    if (msg.type === 'stop') {
      await session.stop();
      ws.send(JSON.stringify({ type: 'stopped' }));
    }
  });

  ws.on('close', off);
});

server.listen(PORT, () => {
  console.log(`Pace running on http://localhost:${PORT}`);
  console.log(process.env.SMARTSPECTRA_API_KEY ? 'API key: present' : 'API key: MISSING (set SMARTSPECTRA_API_KEY)');
});
