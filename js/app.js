(function () {
  'use strict';

  const $ = id => document.getElementById(id);

  /* ---------- Fatal error reporting ---------- */
  function showFatal(msg) {
    const b = $('appError');
    if (!b) return;
    b.textContent = msg;
    b.classList.remove('hidden');
  }
  window.addEventListener('error', e => {
    if (e && e.message) showFatal('Script error: ' + e.message + (e.filename ? ' (' + e.filename.split('/').pop() + ':' + e.lineno + ')' : ''));
  });
  window.addEventListener('unhandledrejection', e => {
    const r = e && e.reason;
    showFatal('Unhandled error: ' + (r && r.message ? r.message : String(r)));
  });

  /* ---------- Dependency check (script paths / file names) ---------- */
  const deps = {
    'js/config.js (CONFIG)': typeof CONFIG,
    'js/parser.js (parseLine)': typeof parseLine,
    'js/alerts.js (evaluate)': typeof evaluate,
    'js/storage.js (Store)': typeof Store,
    'js/fakeArduino.js (FakeArduino)': typeof FakeArduino,
    'js/serialArduino.js (SerialArduino)': typeof SerialArduino
  };
  const missing = Object.keys(deps).filter(k => deps[k] === 'undefined');
  if (missing.length) {
    showFatal('Missing or broken script(s): ' + missing.join(', ') + '. Check file names and <script src> paths in index.html.');
    return;
  }

  /* ---------- State ---------- */
  const state = { temp: null, batt: null, sensorError: false };
  const faults = { hot: false, low: false, unplugged: false };
  let source = null, busy = false, pending = null, activeKeys = new Set(), logLines = [], toastTimer = null;

  const fmt = (v, d) => v === null ? '--' : v.toFixed(d);
  const cls = (alerts, target) => { const a = alerts.find(x => x.target === target); return a ? ' ' + a.level : ''; };

  function showToast(msg) {
    const el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }

  function log(text) {
    logLines.unshift(text);
    logLines.length = Math.min(logLines.length, 40);
    const el = $('log');
    if (el) el.textContent = logLines.join('\n');
  }

  /* Null-safe: never throws even if markup is missing */
  function setStatus(text, tone) {
    const wrap = $('status'), txt = $('statusText');
    if (txt) txt.textContent = text; else if (wrap) wrap.textContent = text;
    if (wrap) wrap.className = 'status-tag mono' + (tone ? ' ' + tone : '');
  }

  function setConnected(on) {
    $('connectBtn').textContent = on ? 'Disconnect' : 'Connect';
    $('scanT').disabled = !on;
    $('scanB').disabled = !on;
    $('mode').disabled = on;
    setStatus(on ? 'Connected' : 'Disconnected', on ? 'online' : '');
  }

  function save(m) {
    Store.add({ t: new Date().toISOString(), src: m.type, temp: m.temp ?? '', batt: m.batt ?? '' });
  }

  /* ---------- Incoming data ---------- */
  function handleLine(line) {
    try {
      log('<- ' + line);
      const m = parseLine(line);
      if (!m) return;
      if (m.type === 'DATA') { state.temp = m.temp; state.batt = m.batt; state.sensorError = false; save(m); }
      else if (m.type === 'TEMP') { state.temp = m.temp; state.sensorError = false; save(m); }
      else if (m.type === 'BATT') { state.batt = m.batt; save(m); }
      else if (m.type === 'ERR') { state.sensorError = true; }
      if (pending && (m.type === pending.type || (m.type === 'ERR' && pending.type === 'TEMP'))) {
        clearTimeout(pending.timer);
        pending = null;
        $('scanStatus').textContent = m.type === 'ERR'
          ? 'Scan failed: temperature sensor not detected'
          : 'Scan complete at ' + new Date().toLocaleTimeString();
      }
      render();
    } catch (e) {
      console.error('handleLine failed', e);
      showFatal('Failed to process reading: ' + e.message);
    }
  }

  /* ---------- Gauges ---------- */
  function updateGauges(alerts) {
    const tempAlert = alerts.find(a => a.target === 'temp');
    const battAlert = alerts.find(a => a.target === 'batt');
    const tempBar = $('tempBar');
    if (state.sensorError || state.temp === null) {
      tempBar.style.width = '0%';
      tempBar.className = 'meter-fill' + (state.sensorError ? ' warn' : '');
    } else {
      const pct = Math.max(0, Math.min(100, (state.temp / CONFIG.TEMP_MAX) * 100));
      tempBar.style.width = pct + '%';
      tempBar.className = 'meter-fill ' + (tempAlert ? tempAlert.level : (pct >= 85 ? 'warn' : 'ok'));
    }
    const battBar = $('battBar');
    if (state.batt === null) {
      battBar.style.width = '0%';
      battBar.className = 'meter-fill';
    } else {
      const span = Math.max(0.1, CONFIG.BATT_MAX - CONFIG.BATT_MIN);
      const pct = Math.max(0, Math.min(100, ((state.batt - CONFIG.BATT_MIN) / span) * 100));
      battBar.style.width = pct + '%';
      battBar.className = 'meter-fill ' + (battAlert ? battAlert.level : 'ok');
    }
  }

  /* ---------- Trend chart ---------- */
  const CH = { w: 640, h: 150, padX: 8, padY: 12 };
  const tempTop = () => CONFIG.TEMP_MAX * 1.2;
  const battLo = () => CONFIG.BATT_MIN - 1;
  const battHi = () => CONFIG.BATT_MAX;
  const yFor = norm => CH.h - CH.padY - norm * (CH.h - CH.padY * 2);

  function initChartAxes() {
    const steps = [1, 2 / 3, 1 / 3, 0];
    $('tempAxis').innerHTML = steps.map(f => `<span>${Math.round(tempTop() * f)}&deg;C</span>`).join('');
    $('battAxis').innerHTML = steps.map(f => `<span>${(battLo() + (battHi() - battLo()) * f).toFixed(1)} V</span>`).join('');
    const ly = yFor(CONFIG.TEMP_MAX / tempTop()).toFixed(1);
    const line = $('tempLimitLine');
    line.setAttribute('y1', ly);
    line.setAttribute('y2', ly);
  }

  function renderChart() {
    const pts = Store.rows.filter(r => r.temp !== '' || r.batt !== '').slice(-30);
    const empty = $('chartEmpty');
    $('chartMeta').textContent = pts.length + ' sample' + (pts.length === 1 ? '' : 's') + ' \u2022 1 sample / s';
    if (!pts.length) {
      empty.classList.remove('hidden');
      $('tempPath').setAttribute('d', '');
      $('battPath').setAttribute('d', '');
      return;
    }
    empty.classList.add('hidden');
    const stepX = pts.length > 1 ? (CH.w - CH.padX * 2) / (pts.length - 1) : 0;
    const tempCmds = [], battCmds = [];
    pts.forEach((r, idx) => {
      const x = pts.length > 1 ? CH.padX + idx * stepX : CH.w / 2;
      if (r.temp !== '' && isFinite(Number(r.temp))) {
        const tNorm = Math.max(0, Math.min(1, Number(r.temp) / tempTop()));
        tempCmds.push(`${tempCmds.length ? 'L' : 'M'}${x.toFixed(1)},${yFor(tNorm).toFixed(1)}`);
      }
      if (r.batt !== '' && isFinite(Number(r.batt))) {
        const bNorm = Math.max(0, Math.min(1, (Number(r.batt) - battLo()) / (battHi() - battLo())));
        battCmds.push(`${battCmds.length ? 'L' : 'M'}${x.toFixed(1)},${yFor(bNorm).toFixed(1)}`);
      }
    });
    $('tempPath').setAttribute('d', tempCmds.join(' '));
    $('battPath').setAttribute('d', battCmds.join(' '));
  }

  /* ---------- Diagnostics ---------- */
  function buildDiagnostics(alerts) {
    const guides = {
      sensor: { title: 'Thermal Sensor Signal Missing (ERR,TEMP)', steps: ['Inspect temperature probe connector and harness.', 'Check wiring against sketch and press Scan T.'] },
      hot: { title: 'Engine Overheating Detected', steps: ['Verify coolant level, radiator airflow, and cooling fan.', 'Reduce load and confirm thermostat operation.'] },
      low: { title: 'Low 12V Bus / Battery Voltage', steps: ['Check terminal tightness, ground strap, and resting voltage.', 'Test alternator output and press Scan B.'] },
      over: { title: 'Battery Overvoltage Condition', steps: ['Inspect voltage regulator / alternator output.', 'Check for high-resistance connections.'] }
    };
    if (!alerts.length) {
      $('assistantBody').innerHTML = `<div class="diag-item"><div class="diag-head">All Telemetry Channels Within Thresholds</div><ul><li>No active fault codes or out-of-range readings detected.</li><li>Use Scan T / Scan B or Simulator fault toggles to test alerts.</li></ul></div>`;
      return;
    }
    $('assistantBody').innerHTML = alerts.map(a => {
      const g = guides[a.key] || { title: a.msg, steps: ['Inspect connected sensor and verify wiring.'] };
      return `<div class="diag-item"><div class="diag-head">${g.title} &mdash; <span class="mono">${a.msg}</span></div><ul>${g.steps.map(s => `<li>${s}</li>`).join('')}</ul></div>`;
    }).join('');
  }

  /* ---------- Main render ---------- */
  function render() {
    $('temp').textContent = state.sensorError ? 'ERR' : fmt(state.temp, 1);
    $('batt').textContent = fmt(state.batt, 2);
    const alerts = evaluate(state);
    $('tempCard').className = 'panel metric' + cls(alerts, 'temp');
    $('battCard').className = 'panel metric' + cls(alerts, 'batt');
    updateGauges(alerts);
    buildDiagnostics(alerts);
    const b = $('banner');
    if (alerts.length) {
      const isDanger = alerts.some(a => a.level === 'danger');
      b.className = 'banner ' + (isDanger ? 'danger' : 'warn');
      b.textContent = (isDanger ? 'CRITICAL: ' : 'WARNING: ') + alerts.map(a => a.msg).join('  \u2022  ');
    } else {
      b.className = 'banner ok';
      b.textContent = 'All systems normal';
    }
    $('alertCount').textContent = `${alerts.length} ACTIVE`;
    alerts.forEach(a => {
      if (!activeKeys.has(a.key)) {
        const li = document.createElement('li');
        li.textContent = new Date().toLocaleTimeString() + ' - ' + a.msg;
        $('alertLog').prepend(li);
      }
    });
    activeKeys = new Set(alerts.map(a => a.key));
    renderTable();
    renderChart();
  }

  function renderTable() {
    $('rows').innerHTML = Store.rows.slice(-8).reverse().map(r =>
      `<tr><td class="mono">${new Date(r.t).toLocaleTimeString()}</td><td class="mono">${r.src}</td><td class="mono">${r.temp === '' ? '-' : r.temp}</td><td class="mono">${r.batt === '' ? '-' : r.batt}</td></tr>`).join('');
  }

  /* ---------- Scan ---------- */
  function scan(cmd, type) {
    if (!source) return;
    if (pending) clearTimeout(pending.timer);
    $('scanStatus').textContent = 'Scanning... waiting for ' + type + ' reply';
    pending = {
      type,
      timer: setTimeout(() => { pending = null; $('scanStatus').textContent = 'No reply from Arduino (timeout)'; }, CONFIG.SCAN_TIMEOUT_MS)
    };
    log('-> ' + cmd);
    Promise.resolve()
      .then(() => source.send(cmd))
      .catch(e => { setStatus('Send failed: ' + e.message, 'danger'); showToast('Send failed: ' + e.message); });
  }

  /* ---------- Connect / disconnect ---------- */
  async function connect() {
    if (busy) return;
    busy = true;
    const isMock = $('mode').value === 'mock';
    $('connectBtn').disabled = true;
    setStatus('Connecting...', 'warn');
    let src = null;
    try {
      const onError = e => {
        source = null;
        setConnected(false);
        setStatus('Connection lost: ' + (e && e.message ? e.message : 'unknown error'), 'danger');
      };
      src = isMock ? new FakeArduino(handleLine, faults) : new SerialArduino(handleLine, onError);
      await src.start();
      source = src;
      setConnected(true);
      showToast('Connected to ' + (isMock ? 'Simulator' : 'USB Serial'));
    } catch (e) {
      try { if (src) await src.stop(); } catch (_) { /* ignore cleanup errors */ }
      source = null;
      setConnected(false);
      const msg = (e && e.name === 'NotFoundError') ? 'No serial port selected' : (e && e.message ? e.message : 'Unknown error');
      setStatus('Error: ' + msg, 'danger');
      showToast(msg);
    } finally {
      busy = false;
      $('connectBtn').disabled = false;
    }
  }

  async function disconnect() {
    if (busy || !source) return;
    busy = true;
    $('connectBtn').disabled = true;
    try { await source.stop(); } catch (e) { console.warn(e); }
    source = null;
    if (pending) { clearTimeout(pending.timer); pending = null; }
    $('scanStatus').textContent = '';
    setConnected(false);
    showToast('Disconnected');
    busy = false;
    $('connectBtn').disabled = false;
  }

  /* ---------- Presets & report ---------- */
  function applyPreset(name) {
    const map = {
      normal: { hot: false, low: false, unplugged: false },
      overheat: { hot: true, low: false, unplugged: false },
      lowbatt: { hot: false, low: true, unplugged: false },
      unplugged: { hot: false, low: false, unplugged: true }
    };
    const next = map[name];
    if (!next) return;
    Object.assign(faults, next);
    document.querySelectorAll('[data-fault]').forEach(cb => { cb.checked = !!faults[cb.dataset.fault]; });
    showToast('Applied preset: ' + name);
  }

  async function copyDiagnosticReport() {
    const alerts = evaluate(state);
    const report = [
      'Vehicle Fault Diagnostic Report',
      'Timestamp: ' + new Date().toISOString(),
      'Engine Temp: ' + (state.sensorError ? 'ERR' : fmt(state.temp, 1) + ' \u00B0C'),
      'Battery Voltage: ' + fmt(state.batt, 2) + ' V',
      'Active Alerts: ' + (alerts.length ? alerts.map(a => a.msg).join('; ') : 'None')
    ].join('\n');
    try { await navigator.clipboard.writeText(report); showToast('Diagnostic report copied'); }
    catch (e) { showToast('Clipboard unavailable'); }
  }

  /* ---------- Wiring ---------- */
  $('connectBtn').onclick = () => (source ? disconnect() : connect());
  $('scanT').onclick = () => scan('T', 'TEMP');
  $('scanB').onclick = () => scan('B', 'BATT');
  $('exportBtn').onclick = () => { Store.exportCSV(); showToast('Exported readings.csv'); };
  $('clearBtn').onclick = () => { Store.clear(); renderTable(); renderChart(); showToast('History cleared'); };
  $('mode').onchange = () => {
    const isMock = $('mode').value === 'mock';
    $('mockPanel').classList.toggle('hidden', !isMock);
    $('sim-section').classList.toggle('hidden', !isMock);
  };
  document.querySelectorAll('[data-fault]').forEach(cb => { cb.onchange = () => { faults[cb.dataset.fault] = cb.checked; }; });
  document.querySelectorAll('[data-preset]').forEach(btn => { btn.onclick = () => applyPreset(btn.dataset.preset); });
  $('copyReportBtn').onclick = copyDiagnosticReport;
  $('sidebarToggle').onclick = () => $('sidebar').classList.toggle('collapsed');
  $('mobileNavBtn').onclick = () => $('sidebar').classList.toggle('open');

  // Sidebar nav: highlight active link, close drawer on mobile
  document.querySelectorAll('.nav a').forEach(a => {
    a.addEventListener('click', () => {
      document.querySelectorAll('.nav a').forEach(x => x.classList.remove('active'));
      a.classList.add('active');
      $('sidebar').classList.remove('open');
    });
  });
  document.addEventListener('click', e => {
    const sb = $('sidebar');
    if (sb.classList.contains('open') && !sb.contains(e.target) && !e.target.closest('#mobileNavBtn')) sb.classList.remove('open');
  });

  /* ---------- Init ---------- */
  $('cfgTempMax').textContent = CONFIG.TEMP_MAX + ' \u00B0C';
  $('cfgBattWin').textContent = CONFIG.BATT_MIN + '\u2013' + CONFIG.BATT_MAX + ' V';
  $('cfgBaud').textContent = CONFIG.BAUD;
  $('tempMaxLabel').textContent = 'LIMIT ' + CONFIG.TEMP_MAX + ' \u00B0C';
  $('battMinLabel').textContent = CONFIG.BATT_MIN + ' V';
  $('battMaxLabel').textContent = CONFIG.BATT_MAX + ' V';

  const serialOK = 'serial' in navigator;
  if (!serialOK) {
    const opt = $('mode').querySelector('option[value="serial"]');
    if (opt) { opt.disabled = true; opt.textContent += ' \u2014 not supported in this browser (use Chrome/Edge)'; }
  }
  $('mode').value = (CONFIG.MODE === 'serial' && !serialOK) ? 'mock' : CONFIG.MODE;
  $('mode').onchange();

  initChartAxes();
  setConnected(false);
  buildDiagnostics([]);
  renderTable();
  renderChart();

  window.__appBooted = true;
})();