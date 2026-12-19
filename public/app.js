// Pace - the page. Two live signals, one baseline, one map of where you rushed.

const el = (id) => document.getElementById(id);
const state = {
  mode: null,          // 'live' | 'sim'
  running: false,
  startedAt: 0,
  br: null,
  brStable: false,
  pulse: null,
  talking: null,
  baseline: null,
  brHistory: [],       // {t, br} for the baseline window
  cells: [],           // timeline: 'idle' | 'talk' | 'rush'
  rushRuns: [],        // [{start, end}]
  currentRush: null,
  talkMs: 0,
  rushMs: 0,
  lastTick: 0,
};

const TICK_MS = 500;          // one timeline cell
const BASELINE_WINDOW = 25000;
const RUSH_FACTOR = 1.15;

// ---------- rendering -------------------------------------------------------
function fmtClock(ms) {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function renderLive() {
  el('clock').textContent = fmtClock(Date.now() - state.startedAt);
  el('br').textContent = state.br == null ? '--' : Math.round(state.br);
  el('br-hint').textContent = state.brStable ? 'stable read' : 'building confidence';
  el('pulse').textContent = state.pulse == null ? '--' : Math.round(state.pulse);
  el('pulse-hint').textContent = state.pulse == null ? 'needs about 20 seconds' : 'reading';
  el('talking').textContent = state.talking == null ? '--' : (state.talking ? 'yes' : 'no');

  if (state.baseline && state.br) {
    const ratio = state.br / state.baseline;
    const pct = Math.max(0, Math.min(100, (ratio - 0.6) / 0.8 * 100));
    el('bar-fill').style.width = `${pct}%`;
    el('bar-fill').style.background = ratio >= RUSH_FACTOR
      ? 'linear-gradient(90deg,#fca5a5,#f87171)'
      : 'linear-gradient(90deg,#38bdf8,#6ee7b7)';
    el('baseline-hint').textContent = `baseline ${state.baseline.toFixed(1)} br/min`;
  }
}

function renderStrip() {
  const strip = el('strip');
  if (strip.childElementCount !== state.cells.length) {
    strip.innerHTML = '';
    for (let i = 0; i < state.cells.length; i++) strip.appendChild(document.createElement('i'));
  }
  state.cells.forEach((cell, i) => {
    strip.children[i].className = cell === 'idle' ? '' : cell;
  });
}

// ---------- session --------------------------------------------------------
function resetState() {
  Object.assign(state, {
    running: false, startedAt: 0, br: null, brStable: false, pulse: null, talking: null,
    baseline: null, brHistory: [], cells: [], rushRuns: [], currentRush: null,
    talkMs: 0, rushMs: 0, lastTick: 0,
  });
  el('strip').innerHTML = '';
  el('bar-fill').style.width = '0%';
}

function startUI(mode) {
  resetState();
  state.mode = mode;
  state.running = true;
  state.startedAt = Date.now();
  state.lastTick = state.startedAt;
  el('consent').hidden = true;
  el('summary').hidden = true;
  el('live').hidden = false;
  el('mode-tag').textContent = mode === 'sim' ? 'SIMULATED SIGNAL - not a measurement' : 'live camera';
  el('mode-tag').style.color = mode === 'sim' ? '#fca5a5' : '';
  el('baseline-hint').textContent = 'baseline builds over the first 25 seconds';
  renderLive();
}

function tick() {
  if (!state.running) return;
  const now = Date.now();
  const dt = now - state.lastTick;
  state.lastTick = now;

  const isRush = Boolean(
    state.baseline && state.br && state.talking &&
    state.br >= state.baseline * RUSH_FACTOR && state.brStable
  );
  if (state.talking) state.talkMs += dt;
  if (isRush) {
    state.rushMs += dt;
    if (!state.currentRush) state.currentRush = { start: now - state.startedAt };
  } else if (state.currentRush) {
    state.currentRush.end = now - state.startedAt;
    if (state.currentRush.end - state.currentRush.start >= 1500) state.rushRuns.push(state.currentRush);
    state.currentRush = null;
  }
  state.cells.push(isRush ? 'rush' : state.talking ? 'talk' : 'idle');
  renderLive();
  renderStrip();
}

function ingestSample(s) {
  if (!state.running) return;
  if (typeof s.br === 'number') {
    state.br = s.br;
    state.brStable = Boolean(s.brStable);
    if (state.brStable) state.brHistory.push({ t: s.t, br: s.br });
  }
  if (typeof s.pulse === 'number') state.pulse = s.pulse;
  if (typeof s.talking === 'boolean') state.talking = s.talking;

  if (!state.baseline && state.brHistory.length >= 8 && s.t >= BASELINE_WINDOW * 0.6) {
    const values = state.brHistory.map((x) => x.br).sort((a, b) => a - b);
    state.baseline = values[Math.floor(values.length / 2)];
    el('baseline-hint').textContent = `baseline ${state.baseline.toFixed(1)} br/min`;
  }
}

function finish() {
  if (!state.running) return;
  if (state.currentRush) {
    state.currentRush.end = Date.now() - state.startedAt;
    state.rushRuns.push(state.currentRush);
    state.currentRush = null;
  }
  state.running = false;
  const talkS = Math.round(state.talkMs / 1000);
  const rushS = Math.round(state.rushMs / 1000);
  el('s-talk').textContent = `${talkS}s`;
  el('s-rush').textContent = `${rushS}s`;
  el('s-base').textContent = state.baseline ? state.baseline.toFixed(1) : '--';
  el('summary-title').textContent = rushS === 0 ? 'You held your pace' : 'Here is where you rushed';
  el('summary-line').textContent = rushS === 0
    ? `You spoke for ${talkS} seconds and your breathing never ran more than 15% above your own baseline. That is the pace to take into the real thing.`
    : `You spoke for ${talkS} seconds and spent ${rushS} of them above your own baseline. The moments below are where a listener hears you speed up - usually the part you know least well.`;
  const list = el('rush-list');
  list.innerHTML = '';
  for (const run of state.rushRuns) {
    const li = document.createElement('li');
    li.textContent = `${fmtClock(run.start)} - ${fmtClock(run.end)}`;
    list.appendChild(li);
  }
  el('live').hidden = true;
  el('summary').hidden = false;
}

// ---------- live capture ---------------------------------------------------
async function startLive() {
  const err = el('consent-error');
  err.hidden = true;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: 320, height: 240, facingMode: 'user' }, audio: false,
    });
    const video = el('preview');
    video.srcObject = stream;
    await video.play();

    const canvas = document.createElement('canvas');
    canvas.width = 320; canvas.height = 240;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/frames`);
    ws.binaryType = 'arraybuffer';

    let pump = null;
    ws.onopen = () => {
      startUI('live');
      ws.send(JSON.stringify({ type: 'start' }));
      pump = setInterval(() => {
        if (!state.running) return;
        ctx.drawImage(video, 0, 0, 320, 240);
        const { data } = ctx.getImageData(0, 0, 320, 240);
        const rgb = new Uint8Array(320 * 240 * 3);
        for (let i = 0, j = 0; i < data.length; i += 4, j += 3) {
          rgb[j] = data[i]; rgb[j + 1] = data[i + 1]; rgb[j + 2] = data[i + 2];
        }
        if (ws.readyState === ws.open) ws.send(rgb);
      }, 80);
    };
    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.type === 'sample') ingestSample(msg);
      if (msg.type === 'error' && msg.fatal) {
        err.textContent = `The measurement could not start: ${msg.message}. Check SMARTSPECTRA_API_KEY and try again.`;
        err.hidden = false;
        el('live').hidden = true;
        el('consent').hidden = false;
        stopLive();
      }
    };
    ws.onerror = () => {
      err.textContent = 'Could not reach the local server. Is it still running?';
      err.hidden = false;
    };

    state.ws = ws;
    state.pump = pump;
    state.stream = stream;
  } catch (e) {
    err.textContent = e && e.name === 'NotAllowedError'
      ? 'Camera permission was refused. Pace cannot measure anything without the camera.'
      : `Camera could not start: ${e.message}`;
    err.hidden = false;
  }
}

function stopLive() {
  if (state.pump) clearInterval(state.pump);
  if (state.stream) state.stream.getTracks().forEach((t) => t.stop());
  if (state.ws && state.ws.readyState === state.ws.OPEN) state.ws.send(JSON.stringify({ type: 'stop' }));
  state.pump = state.stream = state.ws = null;
}

// ---------- simulated signal ----------------------------------------------
// For looking at the interface without a camera or an API key. It is labelled as
// simulated everywhere it appears and never claims to be a measurement.
function startSim() {
  startUI('sim');
  let t = 0;
  const script = [
    { until: 8000, br: 14, talk: false },
    { until: 26000, br: 14.4, talk: true },
    { until: 40000, br: 17.6, talk: true },
    { until: 52000, br: 14.1, talk: true },
    { until: 60000, br: 19.2, talk: true },
  ];
  state.simTimer = setInterval(() => {
    t += 500;
    const step = script.find((s) => t <= s.until) || script[script.length - 1];
    const jitter = (Math.random() - 0.5) * 0.7;
    ingestSample({ t, br: step.br + jitter, brStable: t > 6000, pulse: 78 + Math.sin(t / 4000) * 4, talking: step.talk });
    if (t >= 62000) stopSim();
  }, 500);
}

function stopSim() {
  if (state.simTimer) clearInterval(state.simTimer);
  state.simTimer = null;
  finish();
}

// ---------- wiring ---------------------------------------------------------
el('start').addEventListener('click', startLive);
el('demo').addEventListener('click', startSim);
el('stop').addEventListener('click', () => {
  if (state.mode === 'sim') stopSim();
  else { finish(); stopLive(); }
});
el('again').addEventListener('click', () => {
  el('summary').hidden = true;
  el('consent').hidden = false;
});

setInterval(() => { if (state.running) tick(); }, TICK_MS);

// A URL flag for screenshots and for judges who want to see the interface with no
// camera and no key. The page labels it as simulated wherever it shows.
if (new URLSearchParams(location.search).get('sim') === '1') startSim();
