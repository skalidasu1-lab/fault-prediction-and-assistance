(function () {
  'use strict';

  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------- Fatal error reporting (works even if #appError is missing) ---------- */
  function showFatal(msg) {
    let b = $('appError');
    if (!b) {
      b = document.createElement('div');
      b.id = 'appError';
      b.setAttribute('role', 'alert');
      b.style.cssText = 'padding:10px 16px;font:13px sans-serif;background:#FDECEA;border-bottom:1px solid #F3B7B1;color:#B42318';
      document.body.insertBefore(b, document.body.firstChild);
    }
    b.textContent = msg;
    b.classList.remove('hidden');
  }
  window.addEventListener('error', e => {
    if (!e || !e.message || /ResizeObserver/i.test(e.message)) return;
    showFatal('Script error: ' + e.message + (e.filename ? ' (' + e.filename.split('/').pop() + ':' + e.lineno + ')' : ''));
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
    'js/serialArduino.js (SerialArduino)': typeof SerialArduino,
    'js/predictor.js (Predictor)': typeof Predictor,
    'js/assistant.js (Assistant)': typeof Assistant
  };
  const missingScripts = Object.keys(deps).filter(k => deps[k] === 'undefined');
  if (missingScripts.length) {
    showFatal('Missing or broken script(s): ' + missingScripts.join(', ') + '. Check file names and <script src> paths in index.html.');
    return;
  }

  /* ---------- DOM check (no null references) ---------- */
  const REQUIRED_IDS = [
    'sidebar', 'sidebarToggle', 'sidebarNav', 'navAlertBadge', 'mobileNavBtn', 'scrim',
    'cfgTempMax', 'cfgBattWin', 'cfgBaud', 'pageTitle', 'pageSub',
    'status', 'statusText', 'mode', 'connectBtn', 'banner', 'bannerText', 'toast',
    'tempCard', 'battCard', 'temp', 'batt', 'tempState', 'battState',
    'tempBar', 'battBar', 'tempZone', 'battBand', 'tempMaxLabel', 'battMinLabel', 'battMaxLabel',
    'tempStats', 'battStats', 'scanT', 'scanB', 'scanStatus',
    'tempForecast', 'battForecast',
    'trendChart', 'tempAxis', 'battAxis', 'tempGrid', 'battGrid', 'tempLimitLine', 'tempPath', 'battPath',
    'battChartBand', 'tempHead', 'battHead', 'tempChartNote', 'battChartNote', 'chartEmpty', 'chartMeta',
    'sim-section', 'simState', 'simControls', 'presetBar', 'mockPanel', 'simNote',
    'predictionBody', 'assistantBody', 'copyReportBtn', 'alertLog', 'alertCount',
    'askPanel', 'askChips', 'askLog', 'askData',
    'rows', 'rowCount', 'log', 'exportBtn', 'clearBtn'
  ];
  const missingIds = REQUIRED_IDS.filter(id => !$(id));
  if (missingIds.length) {
    showFatal('index.html is missing required element(s): #' + missingIds.join(', #') + '. Replace index.html with the latest version.');
    return;
  }

  /* ---------- Constants & content ---------- */
  const HINT_ON = 'Scan requests an immediate reading from the device.';
  const HINT_OFF = 'Connect to a device to enable scans.';
  const PRESETS = {
    normal: { hot: false, low: false, unplugged: false, heating: false, draining: false },
    overheat: { hot: true, low: false, unplugged: false, heating: false, draining: false },
    lowbatt: { hot: false, low: true, unplugged: false, heating: false, draining: false },
    unplugged: { hot: false, low: false, unplugged: true, heating: false, draining: false },
    heating: { hot: false, low: false, unplugged: false, heating: true, draining: false },
    draining: { hot: false, low: false, unplugged: false, heating: false, draining: true }
  };
  const SCAN = { TEMP: { btn: 'scanT', label: 'Scan T' }, BATT: { btn: 'scanB', label: 'Scan B' } };
  const ALERT_TITLES = {
    sensor: 'Temperature sensor not detected',
    hot: 'Engine overheating',
    low: 'Low battery voltage',
    over: 'Battery overvoltage'
  };
  const GUIDES = {
    sensor: {
      cause: 'Probe disconnected, damaged wiring, or a failed temperature probe.',
      impact: 'Engine temperature cannot be monitored, so overheating would go undetected.',
      steps: ['Check the probe connector and harness for damage or looseness.', 'Confirm the probe wiring matches the device sketch.', 'Press Scan T to request a fresh temperature reading.']
    },
    hot: {
      cause: 'Low coolant, restricted airflow, a failing cooling fan, or a sticking thermostat.',
      impact: 'Sustained overheating can warp components and cause serious engine damage.',
      steps: ['Reduce engine load and allow the engine to cool down.', 'Check the coolant level and look for leaks once the engine is cool.', 'Confirm the radiator is clear and the cooling fan is running.', 'Test thermostat operation, then press Scan T to confirm the temperature is falling.']
    },
    low: {
      cause: 'Weak battery, loose or corroded terminals, or an under-performing alternator.',
      impact: 'Risk of hard starts, electronics resetting, and a vehicle that will not start.',
      steps: ['Inspect the terminals and ground strap for tightness and corrosion.', 'Measure resting battery voltage with the engine off.', 'Test alternator charging output with the engine running.', 'Press Scan B to confirm the new reading.']
    },
    over: {
      cause: 'Faulty voltage regulator or alternator output, or a poor sense connection.',
      impact: 'Overcharging can damage the battery and electronic modules.',
      steps: ['Inspect the voltage regulator and alternator output.', 'Check for high-resistance connections in the charging circuit.', 'Press Scan B to confirm the reading after repair.']
    }
  };
  const ICON_CHECK = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  const ICON_INFO = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>';

  /* ---------- State ---------- */
  const state = { temp: null, batt: null, sensorError: false };
  const faults = { hot: false, low: false, unplugged: false, heating: false, draining: false };
  let source = null, busy = false, pending = null, activeAlerts = new Map();
  let logLines = [], toastTimer = null, diagSig = '';
  let fc = null;
  let sessionStartMs = 0; // forecasts ignore readings stored before the last Connect // latest forecasts: { temp: item, batt: item }, set by computeForecasts()

  const fmt = (v, d) => v === null ? '--' : v.toFixed(d);
  const cls = (alerts, target) => { const a = alerts.find(x => x.target === target); return a ? ' ' + a.level : ''; };
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };
  const hasData = () => state.temp !== null || state.batt !== null || state.sensorError;
  const setState = (el, pair) => { el.className = 'state state-' + pair[1]; setText(el, pair[0]); };

  function showToast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }

  function log(dir, text) {
    logLines.unshift({ t: new Date().toLocaleTimeString(), dir, text });
    if (logLines.length > 60) logLines.length = 60;
    $('log').innerHTML = logLines.map(l =>
      `<div class="ln ${l.dir === 'RX' ? 'rx' : 'tx'}"><span class="ts">${esc(l.t)}</span><span class="dir">${l.dir}</span><span class="msg">${esc(l.text)}</span></div>`
    ).join('');
  }

  /* Null-safe status pill */
  function setStatus(text, tone) {
    const wrap = $('status'), txt = $('statusText');
    if (txt) txt.textContent = text; else wrap.textContent = text;
    wrap.className = 'status-tag' + (tone ? ' ' + tone : '');
  }

  function setScanStatus(msg, tone) {
    const el = $('scanStatus');
    el.textContent = msg;
    el.className = 'hint' + (tone ? ' ' + tone : '');
  }
  function setScanBusy(type, on) {
    const b = $(SCAN[type].btn);
    b.textContent = on ? 'Scanning\u2026' : SCAN[type].label;
    b.classList.toggle('is-busy', on);
  }
  function finishScan(msg, tone) {
    if (pending) { clearTimeout(pending.timer); setScanBusy(pending.type, false); pending = null; }
    setScanStatus(msg, tone);
  }

  function setConnected(on) {
    const btn = $('connectBtn');
    btn.textContent = on ? 'Disconnect' : 'Connect';
    btn.classList.toggle('btn-primary', !on);
    $('scanT').disabled = !on;
    $('scanB').disabled = !on;
    $('scanT').title = $('scanB').title = on ? '' : 'Connect to a device to scan';
    $('mode').disabled = on;
    setStatus(on ? 'Connected \u00B7 ' + ($('mode').value === 'mock' ? 'Simulator' : 'USB device') : 'Disconnected', on ? 'online' : '');
    setScanStatus(on ? HINT_ON : HINT_OFF, '');
    updateSim();
    renderBanner(evaluate(state));
  }

  function save(m) {
    Store.add({ t: new Date().toISOString(), src: m.type, temp: m.temp ?? '', batt: m.batt ?? '' });
  }

  /* ---------- Tabs (hash-synced) ---------- */
  const TABS = ['telemetry', 'simulator', 'diagnostics', 'history'];
  const TAB_META = {
    telemetry: { label: 'Telemetry', sub: 'Live engine temperature and battery bus readings' },
    simulator: { label: 'Simulator', sub: 'Inject faults and scenarios into the virtual device' },
    diagnostics: { label: 'Diagnostics', sub: 'Predictions, fault guidance and alert history' },
    history: { label: 'History & Serial', sub: 'Stored readings and raw device traffic' }
  };
  const TAB_ALIASES = {
    'telemetry-overview': 'telemetry', 'sim-section': 'simulator',
    'ai-assistance': 'diagnostics', 'history-section': 'history', 'serial': 'history'
  };
  let currentTab = null;

  function tabFromHash() {
    let h = (location.hash || '').replace(/^#/, '');
    try { h = decodeURIComponent(h); } catch (e) { /* keep raw */ }
    h = h.toLowerCase();
    if (TABS.indexOf(h) !== -1) return h;
    return TAB_ALIASES[h] || 'telemetry';
  }

  function showTab(name) {
    if (TABS.indexOf(name) === -1) name = 'telemetry';
    document.querySelectorAll('[data-tab-panel]').forEach(p => {
      const on = p.getAttribute('data-tab-panel') === name;
      p.classList.toggle('hidden', !on);
      p.setAttribute('aria-hidden', on ? 'false' : 'true');
    });
    document.querySelectorAll('[data-tab-link]').forEach(a => {
      const on = a.getAttribute('data-tab-link') === name;
      a.classList.toggle('active', on);
      a.setAttribute('aria-selected', on ? 'true' : 'false');
      a.tabIndex = on ? 0 : -1;
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    setText($('pageTitle'), TAB_META[name].label);
    setText($('pageSub'), TAB_META[name].sub);
    document.title = TAB_META[name].label + ' \u2013 Vehicle Health Monitor';
    if (currentTab !== null && currentTab !== name) window.scrollTo(0, 0);
    currentTab = name;
  }

  function goTab(name) {
    showTab(name);
    const target = '#' + name;
    if (location.hash !== target) {
      try { history.pushState(null, '', target); } catch (e) { location.hash = target; }
    }
  }

  function setDrawer(open) {
    $('sidebar').classList.toggle('open', open);
    $('scrim').classList.toggle('hidden', !open);
  }

  /* ---------- Incoming data ---------- */
  function handleLine(line) {
    try {
      log('RX', line);
      const m = parseLine(line);
      if (!m) return;
      if (m.type === 'DATA') { state.temp = m.temp; state.batt = m.batt; state.sensorError = false; save(m); }
      else if (m.type === 'TEMP') { state.temp = m.temp; state.sensorError = false; save(m); }
      else if (m.type === 'BATT') { state.batt = m.batt; save(m); }
      else if (m.type === 'ERR') { state.sensorError = true; }
      if (pending && (m.type === pending.type || (m.type === 'ERR' && pending.type === 'TEMP'))) {
        const time = new Date().toLocaleTimeString();
        if (m.type === 'ERR') finishScan('Scan failed: temperature sensor not detected.', 'warn');
        else finishScan((m.type === 'TEMP' ? 'Temperature' : 'Battery') + ' scan complete at ' + time + '.', 'ok');
      }
      render(); // always runs, whichever tab is visible
    } catch (e) {
      console.error('handleLine failed', e);
      showFatal('Failed to process reading: ' + e.message);
    }
  }

  /* ---------- Scales (shared by gauges and charts) ---------- */
  const CH = { w: 640, h: 110, padX: 6, padY: 10 };
  const tempTop = () => Math.ceil(CONFIG.TEMP_MAX * 1.2 / 30 - 1e-9) * 30;
  const battLo = () => Math.floor(CONFIG.BATT_MIN - 1);
  const battHi = () => Math.max(battLo() + 1, Math.ceil(CONFIG.BATT_MAX + 1));
  const yFor = norm => CH.h - CH.padY - norm * (CH.h - CH.padY * 2);
  const fmtTick = v => (Math.abs(v - Math.round(v)) < 0.005 ? String(Math.round(v)) : v.toFixed(1));

  function initScales() {
    const tt = tempTop(), lo = battLo(), hi = battHi();
    const steps = [0, 1 / 3, 2 / 3, 1];

    $('tempAxis').innerHTML = steps.map(f => `<span style="top:${(yFor(f) - 7).toFixed(1)}px">${fmtTick(tt * f)}</span>`).join('');
    $('battAxis').innerHTML = steps.map(f => `<span style="top:${(yFor(f) - 7).toFixed(1)}px">${fmtTick(lo + (hi - lo) * f)}</span>`).join('');
    const gridLines = () => steps.map(f => `<line class="grid" x1="0" x2="${CH.w}" y1="${yFor(f).toFixed(1)}" y2="${yFor(f).toFixed(1)}"></line>`).join('');
    $('tempGrid').innerHTML = gridLines();
    $('battGrid').innerHTML = gridLines();

    const ly = yFor(CONFIG.TEMP_MAX / tt).toFixed(1);
    $('tempLimitLine').setAttribute('y1', ly);
    $('tempLimitLine').setAttribute('y2', ly);

    const bandTop = yFor((CONFIG.BATT_MAX - lo) / (hi - lo));
    const bandBot = yFor((CONFIG.BATT_MIN - lo) / (hi - lo));
    const band = $('battChartBand');
    band.setAttribute('y', bandTop.toFixed(1));
    band.setAttribute('height', Math.max(0, bandBot - bandTop).toFixed(1));

    $('tempChartNote').textContent = 'Dashed line marks the ' + CONFIG.TEMP_MAX + ' \u00B0C limit';
    $('battChartNote').textContent = 'Shaded band is the ' + CONFIG.BATT_MIN + '\u2013' + CONFIG.BATT_MAX + ' V safe range';

    // Range tracks on the reading cards
    const limitPct = clamp(CONFIG.TEMP_MAX / tt * 100, 0, 100);
    $('tempZone').style.left = limitPct + '%';
    $('tempZone').style.width = (100 - limitPct) + '%';
    $('tempMaxLabel').style.left = limitPct + '%';
    const minPct = clamp((CONFIG.BATT_MIN - lo) / (hi - lo) * 100, 0, 100);
    const maxPct = clamp((CONFIG.BATT_MAX - lo) / (hi - lo) * 100, 0, 100);
    $('battBand').style.left = minPct + '%';
    $('battBand').style.width = Math.max(0, maxPct - minPct) + '%';
    $('battMinLabel').style.left = minPct + '%';
    $('battMaxLabel').style.left = maxPct + '%';
  }

  /* ---------- Gauges ---------- */
  function setMarker(el, pct, level, show) {
    el.style.left = pct + '%';
    el.className = 'range-marker' + (level ? ' ' + level : '') + (show ? '' : ' is-hidden');
  }

  function updateGauges(alerts) {
    const tt = tempTop(), lo = battLo(), hi = battHi();
    const tAlert = alerts.find(a => a.target === 'temp');
    const bAlert = alerts.find(a => a.target === 'batt');

    if (state.sensorError) {
      setMarker($('tempBar'), 0, '', false);
      setState($('tempState'), ['Sensor not detected', 'warn']);
    } else if (state.temp === null) {
      setMarker($('tempBar'), 0, '', false);
      setState($('tempState'), [source ? 'Waiting for data' : 'No data', 'idle']);
    } else {
      const level = tAlert ? tAlert.level : (state.temp >= CONFIG.TEMP_MAX * 0.9 ? 'warn' : 'ok');
      setMarker($('tempBar'), clamp(state.temp / tt * 100, 0, 100), level, true);
      setState($('tempState'), level === 'danger' ? ['Over limit', 'danger'] : level === 'warn' ? ['Approaching limit', 'warn'] : ['Normal', 'ok']);
    }

    if (state.batt === null) {
      setMarker($('battBar'), 0, '', false);
      setState($('battState'), [source ? 'Waiting for data' : 'No data', 'idle']);
    } else {
      let level = 'ok';
      if (bAlert) level = bAlert.level;
      else if (state.batt - CONFIG.BATT_MIN < 0.3 || CONFIG.BATT_MAX - state.batt < 0.3) level = 'warn';
      setMarker($('battBar'), clamp((state.batt - lo) / (hi - lo) * 100, 0, 100), level, true);
      const text = bAlert ? (bAlert.key === 'over' ? 'Overvoltage' : 'Low voltage') : (level === 'warn' ? 'Near limit' : 'Normal');
      setState($('battState'), [text, level === 'ok' ? 'ok' : level]);
    }
  }

  /* ---------- Forecasts (Predictor = linear regression, Assistant = if-then rules) ---------- */
  // All stored numbers for one field ('temp' or 'batt'), oldest first.
  const seriesOf = field => Store.rows
  .filter(r => r[field] !== '' && isFinite(Number(r[field])) && Date.parse(r.t) >= sessionStartMs)
  .map(r => Number(r[field]));

  // Seconds as "26 s" below 90 s, otherwise "3 min".
  const fmtEta = s => (s < 90 ? Math.max(1, Math.round(s)) + ' s' : Math.round(s / 60) + ' min');

  function computeForecasts() {
    const tv = seriesOf('temp'), bv = seriesOf('batt');
    const tf = Predictor.forecast(tv, CONFIG.TEMP_MAX, 'up');
    const bf = Predictor.forecastRange(bv, CONFIG.BATT_MIN, CONFIG.BATT_MAX);
    const bKey = bf.dir === 'up' ? 'over' : 'low'; // which battery fault the trend points toward
    fc = {
      temp: { kind: 'temp', sensor: state.sensorError, f: tf, a: Assistant.analyze('hot', tv, tf) },
      batt: { kind: 'batt', sensor: false, f: bf, a: Assistant.analyze(bKey, bv, bf) }
    };
  }

  function limitLabel(item) {
    if (item.kind === 'temp') return CONFIG.TEMP_MAX + ' \u00B0C';
    return (item.f.limit !== null && item.f.limit !== undefined) ? item.f.limit + ' V' : 'limit';
  }

  // card: short text for the reading card. eta: text for the Prediction panel. tone: pill colour.
  function forecastView(item) {
    if (!source) return { card: 'Connect a device to see a forecast.', eta: 'Not live', tone: 'idle' };
    if (item.sensor) return { card: 'No forecast: sensor not detected.', eta: 'No forecast', tone: 'warn' };
    switch (item.f.status) {
      case 'collecting': return { card: 'Collecting data for a forecast\u2026', eta: 'Collecting data\u2026', tone: 'idle' };
      case 'over': return { card: 'Over the limit', eta: 'Over the limit', tone: 'danger' };
      case 'stable': return { card: 'Stable. No limit within 10 minutes.', eta: 'No limit within 10 minutes', tone: 'ok' };
      default: return {
        card: 'About ' + fmtEta(item.f.seconds) + ' to limit',
        eta: 'About ' + fmtEta(item.f.seconds) + ' to the ' + limitLabel(item) + ' limit',
        tone: item.a.urgency.tone
      };
    }
  }

  function renderForecastLines() {
    [['tempForecast', fc.temp], ['battForecast', fc.batt]].forEach(pair => {
      const el = $(pair[0]), v = forecastView(pair[1]);
      setText(el, v.card);
      const c = 'forecast forecast-' + v.tone;
      if (el.className !== c) el.className = c;
    });
  }

  // Text for the pre-alert banner, or null. Only while connected and only for Act now / Act soon.
  function preAlert() {
    if (!source || !fc) return null;
    let best = null;
    [fc.temp, fc.batt].forEach(item => {
      if (item.sensor || item.f.status !== 'approaching') return;
      const lvl = item.a.urgency.level;
      if (lvl !== 'Act now' && lvl !== 'Act soon') return;
      if (!best || item.f.seconds < best.f.seconds) best = item;
    });
    if (!best) return null;
    const eta = fmtEta(best.f.seconds);
    if (best.kind === 'temp') return 'engine temperature may reach its limit in about ' + eta + '.';
    return best.f.dir === 'up'
      ? 'battery voltage may rise above its limit in about ' + eta + '.'
      : 'battery voltage may fall below its limit in about ' + eta + '.';
  }

  // The forecast item that belongs to an alert key (or null for 'sensor')
  function itemForAlert(key) {
    if (!fc) return null;
    if (key === 'hot') return fc.temp;
    if ((key === 'low' || key === 'over') && fc.batt.a.key === key) return fc.batt;
    return null;
  }

  // Everything the Diagnostics tab shows that comes from forecasts, as one string.
  // buildDiagnostics compares this to the last one so it only rebuilds when something changed.
  function forecastSig() {
    if (!fc) return 'nofc';
    return [fc.temp, fc.batt].map(i =>
      [i.sensor, i.a.key, i.a.urgency.level, i.a.text, forecastView(i).eta, i.a.causes.join('~')].join('|')
    ).join('##');
  }

  /* ---------- Trend chart & stats ---------- */
  const getPoints = () => Store.rows.filter(r => r.temp !== '' || r.batt !== '').slice(-30);

  function placeHead(el, p) {
    if (!p) { el.classList.add('hidden'); return; }
    el.classList.remove('hidden');
    el.style.left = (p.x / CH.w * 100).toFixed(2) + '%';
    el.style.top = p.y.toFixed(1) + 'px';
  }

  function renderTrend() {
    const pts = getPoints();

    // Min/max stats on the reading cards
    const tv = pts.filter(r => r.temp !== '' && isFinite(Number(r.temp))).map(r => Number(r.temp));
    const bv = pts.filter(r => r.batt !== '' && isFinite(Number(r.batt))).map(r => Number(r.batt));
    setText($('tempStats'), tv.length ? Math.min.apply(null, tv).toFixed(1) + ' \u2013 ' + Math.max.apply(null, tv).toFixed(1) + ' \u00B0C' : '--');
    setText($('battStats'), bv.length ? Math.min.apply(null, bv).toFixed(2) + ' \u2013 ' + Math.max.apply(null, bv).toFixed(2) + ' V' : '--');

    setText($('chartMeta'), pts.length + ' sample' + (pts.length === 1 ? '' : 's'));
    const empty = $('chartEmpty');
    if (!pts.length) {
      empty.classList.remove('hidden');
      $('tempPath').setAttribute('d', '');
      $('battPath').setAttribute('d', '');
      placeHead($('tempHead'), null);
      placeHead($('battHead'), null);
      return;
    }
    empty.classList.add('hidden');

    const tt = tempTop(), lo = battLo(), hi = battHi();
    const stepX = pts.length > 1 ? (CH.w - CH.padX * 2) / (pts.length - 1) : 0;
    const tCmds = [], bCmds = [];
    let lastT = null, lastB = null;
    pts.forEach((r, idx) => {
      const x = pts.length > 1 ? CH.padX + idx * stepX : CH.w / 2;
      if (r.temp !== '' && isFinite(Number(r.temp))) {
        const y = yFor(clamp(Number(r.temp) / tt, 0, 1));
        tCmds.push((tCmds.length ? 'L' : 'M') + x.toFixed(1) + ',' + y.toFixed(1));
        lastT = { x, y };
      }
      if (r.batt !== '' && isFinite(Number(r.batt))) {
        const y = yFor(clamp((Number(r.batt) - lo) / (hi - lo), 0, 1));
        bCmds.push((bCmds.length ? 'L' : 'M') + x.toFixed(1) + ',' + y.toFixed(1));
        lastB = { x, y };
      }
    });
    $('tempPath').setAttribute('d', tCmds.join(' '));
    $('battPath').setAttribute('d', bCmds.join(' '));
    placeHead($('tempHead'), lastT);
    placeHead($('battHead'), lastB);
  }

  /* ---------- Diagnostics ---------- */
  function renderPrediction() {
    const el = $('predictionBody');
    if (!fc) {
      el.innerHTML = `<div class="empty idle"><span class="empty-ico">${ICON_INFO}</span><strong>Waiting for data</strong><p>Connect a device or start the simulator. A forecast appears after about 10 readings.</p></div>`;
      return;
    }
    const row = (title, item) => {
      const v = forecastView(item), a = item.a;
      const tone = item.sensor ? 'warn' : a.urgency.tone;
      const level = item.sensor ? 'Sensor not detected' : a.urgency.level;
      const pattern = item.sensor ? 'No new temperature readings' : a.text;
      const showCauses = !item.sensor && item.f.status !== 'collecting' && item.f.status !== 'stable' && a.causes.length > 0;
      const causes = showCauses
        ? `<h4>Likely causes</h4><ul class="steps">${a.causes.slice(0, 2).map(c => `<li>${esc(c)}</li>`).join('')}</ul>`
        : '';
      return `<section class="diag diag-${tone}">
        <div class="diag-head"><h3>${esc(title)}</h3><span class="state state-${tone}">${esc(level)}</span></div>
        <dl class="diag-facts">
          <div><dt>Pattern</dt><dd>${esc(pattern)}</dd></div>
          <div><dt>Time to limit</dt><dd>${esc(v.eta)}</dd></div>
        </dl>
        ${causes}
      </section>`;
    };
    el.innerHTML = row('Engine temperature', fc.temp) + row('Battery voltage', fc.batt);
  }

  function buildDiagnostics(alerts) {
    const sig = alerts.map(a => a.key + a.msg).join('|') + '#' + hasData() + '#' + !!source + '#' + forecastSig();
    if (sig === diagSig) return;
    diagSig = sig;
    renderPrediction();
    const el = $('assistantBody');
    if (!alerts.length) {
      el.innerHTML = hasData()
        ? `<div class="empty"><span class="empty-ico">${ICON_CHECK}</span><strong>No active faults</strong><p>Engine temperature and battery voltage are within their limits${source ? '.' : ' (last reading; device disconnected).'}</p></div>`
        : `<div class="empty idle"><span class="empty-ico">${ICON_INFO}</span><strong>Waiting for data</strong><p>Connect a device or start the simulator. Guidance appears here as soon as a reading goes out of range.</p></div>`;
      return;
    }
    el.innerHTML = alerts.map(a => {
      const g = GUIDES[a.key] || { cause: 'Not determined.', impact: 'Not determined.', steps: ['Inspect the connected sensor and verify wiring.'] };
      const tone = a.level === 'danger' ? 'danger' : 'warn';
      const item = itemForAlert(a.key);
      const urgency = item && !item.sensor ? item.a.urgency : null;
      const pill = urgency ? `<span class="state state-${urgency.tone}">${esc(urgency.level)}</span>` : '';
      const observed = item && !item.sensor && item.a.pattern !== 'unknown'
        ? `<p class="diag-measure">Observed: ${esc(item.a.text)}</p>` : '';
      const causeHtml = item && item.a.causes.length
        ? `<ul class="steps">${item.a.causes.map(c => `<li>${esc(c)}</li>`).join('')}</ul>`
        : esc(g.cause);
      return `<section class="diag diag-${tone}">
        <div class="diag-head"><span class="state state-${tone}">${tone === 'danger' ? 'Critical' : 'Warning'}</span>${pill}<h3>${esc(ALERT_TITLES[a.key] || a.msg)}</h3></div>
        <p class="diag-measure">${esc(a.msg)}</p>
        ${observed}
        <dl class="diag-facts">
          <div><dt>Likely cause</dt><dd>${causeHtml}</dd></div>
          <div><dt>Impact</dt><dd>${esc(g.impact)}</dd></div>
        </dl>
        <h4>Recommended checks</h4>
        <ol class="steps">${g.steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol>
      </section>`;
    }).join('');
  }

  function addAlertRow(kind, a, time) {
    const li = document.createElement('li');
    const cleared = kind === 'cleared';
    li.className = 'alert-row ' + (cleared ? 'is-cleared' : 'is-' + a.level);
    const tag = cleared ? 'Resolved' : (a.level === 'danger' ? 'Critical' : 'Warning');
    const msg = cleared ? (ALERT_TITLES[a.key] || 'Alert') + ' cleared' : a.msg;
    li.innerHTML = `<time>${esc(time)}</time><span class="alert-tag">${tag}</span><span class="alert-msg">${esc(msg)}</span>`;
    const list = $('alertLog');
    list.prepend(li);
    while (list.children.length > 100) list.removeChild(list.lastChild);
  }

  function trackAlerts(alerts) {
    const time = new Date().toLocaleTimeString();
    const next = new Map(alerts.map(a => [a.key, a]));
    alerts.forEach(a => { if (!activeAlerts.has(a.key)) addAlertRow('raised', a, time); });
    activeAlerts.forEach((a, key) => { if (!next.has(key)) addAlertRow('cleared', a, time); });
    activeAlerts = next;
  }

  /* ---------- Banner & badge (always visible) ---------- */
  function renderBanner(alerts) {
    const connected = !!source;
    const pre = alerts.length ? null : preAlert();
    let tone, text;
    if (alerts.length) {
      const danger = alerts.some(a => a.level === 'danger');
      tone = danger ? 'danger' : 'warn';
      text = (danger ? 'Critical: ' : 'Warning: ') + alerts.map(a => a.msg).join('  \u00B7  ') + (connected ? '' : '  (device disconnected, last reading shown)');
    } else if (pre) {
      tone = 'warn';
      text = 'Predicted: ' + pre;
    } else if (!hasData()) {
      tone = 'idle';
      text = connected ? 'Connected. Waiting for the first reading\u2026' : 'Not connected. Choose a source and press Connect to begin monitoring.';
    } else if (connected) {
      tone = 'ok';
      text = 'All systems normal. Readings are within limits.';
    } else {
      tone = 'idle';
      text = 'Disconnected. Showing the last readings, which were within limits.';
    }
    $('banner').className = 'banner ' + tone;
    setText($('bannerText'), text);

    setText($('alertCount'), alerts.length + ' active');
    const badge = $('navAlertBadge');
    if (alerts.length) {
      setText(badge, String(alerts.length));
      badge.className = 'nav-badge' + (alerts.some(a => a.level === 'danger') ? ' danger' : '');
      badge.title = alerts.length + ' active alert' + (alerts.length === 1 ? '' : 's');
    } else {
      badge.className = 'nav-badge hidden';
    }
  }

  /* ---------- Main render (updates every view, visible or not) ---------- */
  function render() {
    const alerts = evaluate(state);
    setText($('temp'), state.sensorError ? 'ERR' : fmt(state.temp, 1));
    setText($('batt'), fmt(state.batt, 2));
    $('tempCard').className = 'panel reading-card' + cls(alerts, 'temp');
    $('battCard').className = 'panel reading-card' + cls(alerts, 'batt');
    updateGauges(alerts);
    computeForecasts();
    renderForecastLines();
    renderBanner(alerts);
    buildDiagnostics(alerts);
    trackAlerts(alerts);
    renderTable();
    renderTrend();
  }

  function renderTable() {
    const all = Store.rows, show = all.slice(-50).reverse();
    $('rows').innerHTML = show.length
      ? show.map(r => {
          const t = r.temp !== '' && isFinite(Number(r.temp)) ? Number(r.temp).toFixed(1) : '\u2013';
          const b = r.batt !== '' && isFinite(Number(r.batt)) ? Number(r.batt).toFixed(2) : '\u2013';
          return `<tr><td>${esc(new Date(r.t).toLocaleTimeString())}</td><td><span class="src-chip">${esc(r.src)}</span></td><td class="col-num">${t}</td><td class="col-num">${b}</td></tr>`;
        }).join('')
      : '<tr class="empty-row"><td colspan="4">No readings yet. Connect a device or start the simulator.</td></tr>';
    setText($('rowCount'), all.length ? 'Showing the latest ' + show.length + ' of ' + all.length + ' stored readings' : '');
  }

  /* ---------- Simulator panel ---------- */
  function updateSim() {
    const isMock = $('mode').value === 'mock';
    const running = !!source && source instanceof FakeArduino;
    const active = [];
    if (faults.hot) active.push('Overheat');
    if (faults.low) active.push('Low battery');
    if (faults.unplugged) active.push('Sensor unplugged');
    if (faults.heating) active.push('Gradual overheat');
    if (faults.draining) active.push('Battery sag');
    let pair;
    if (!isMock) pair = ['Simulator off (USB mode)', 'idle'];
    else if (!running) pair = [active.length ? 'Stopped \u00B7 ' + active.join(' + ') + ' armed' : 'Stopped', 'idle'];
    else pair = [active.length ? 'Running \u00B7 ' + active.join(' + ') : 'Running \u00B7 normal operation', active.length ? 'warn' : 'ok'];
    setState($('simState'), pair);
    document.querySelectorAll('[data-preset]').forEach(btn => {
      const m = PRESETS[btn.dataset.preset];
      const same = !!m && Object.keys(m).every(k => m[k] === faults[k]);
      btn.setAttribute('aria-pressed', same ? 'true' : 'false');
    });
  }

  function applyPreset(name) {
    const next = PRESETS[name];
    if (!next) return;
    Object.assign(faults, next);
    document.querySelectorAll('[data-fault]').forEach(cb => { cb.checked = !!faults[cb.dataset.fault]; });
    updateSim();
    showToast('Applied scenario: ' + name);
  }

  /* ---------- Scan ---------- */
  function scan(cmd, type) {
    if (!source) return;
    if (pending) { clearTimeout(pending.timer); setScanBusy(pending.type, false); }
    setScanBusy(type, true);
    setScanStatus('Scanning\u2026 waiting for a ' + type + ' reply.', '');
    pending = {
      type,
      timer: setTimeout(() => { setScanBusy(type, false); pending = null; setScanStatus('No reply from the device (timed out).', 'warn'); }, CONFIG.SCAN_TIMEOUT_MS)
    };
    log('TX', cmd);
    Promise.resolve()
      .then(() => source.send(cmd))
      .catch(e => { finishScan('Send failed: ' + e.message, 'warn'); showToast('Send failed: ' + e.message); });
  }

  /* ---------- Connect / disconnect ---------- */
  async function connect() {
    if (busy) return;
    busy = true;
    const isMock = $('mode').value === 'mock';
    $('connectBtn').disabled = true;
    setStatus('Connecting\u2026', 'warn');
    let src = null;
    try {
      const onError = e => {
        source = null;
        setConnected(false);
        setStatus('Connection lost: ' + (e && e.message ? e.message : 'unknown error'), 'danger');
        sessionStartMs = Date.now();
      };
      src = isMock ? new FakeArduino(handleLine, faults) : new SerialArduino(handleLine, onError);
      await src.start();
      source = src;
      setConnected(true);
      showToast('Connected to ' + (isMock ? 'Simulator' : 'USB device'));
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
    if (pending) { clearTimeout(pending.timer); setScanBusy(pending.type, false); pending = null; }
    setConnected(false);
    render();
    showToast('Disconnected');
    busy = false;
    $('connectBtn').disabled = false;
  }
  /* ---------- Ask the assistant (Step 4: rule-based, works offline) ---------- */
  const askHistory = [];

  // Everything the assistant is allowed to use, gathered into one object
  function buildContext() {
    const view = item => (item ? {
      key: item.a.key,
      status: item.f.status,
      seconds: (typeof item.f.seconds === 'number' && isFinite(item.f.seconds)) ? Math.round(item.f.seconds) : null,
      slope: Number((item.f.slope || 0).toFixed(3)),
      limit: item.f.limit === undefined ? null : item.f.limit,
      dir: item.f.dir === undefined ? null : item.f.dir,
      pattern: item.a.pattern,
      patternText: item.a.text,
      urgency: item.a.urgency.level,
      causes: item.a.causes.slice(0, 3)
    } : null);
    return {
      time: new Date().toLocaleTimeString(),
      connected: !!source,
      temp: state.sensorError ? null : state.temp,
      batt: state.batt,
      sensorError: state.sensorError,
      limits: { tempMax: CONFIG.TEMP_MAX, battMin: CONFIG.BATT_MIN, battMax: CONFIG.BATT_MAX },
      alerts: evaluate(state).map(a => ({ key: a.key, level: a.level, msg: a.msg })),
      forecast: (source && fc) ? { temp: view(fc.temp), batt: view(fc.batt) } : { temp: null, batt: null }
    };
  }

  function renderAsk() {
    $('askLog').innerHTML = askHistory.map(h => {
      const a = h.ans;
      const safety = a.safety.length
        ? `<div class="ask-safety" role="alert"><strong>Safety first</strong>${a.safety.map(s => `<p>${esc(s)}</p>`).join('')}</div>` : '';
      const lines = a.lines.map(l => `<p>${esc(l)}</p>`).join('');
      const lists = a.lists.map(l => {
        const tag = l.ordered ? 'ol' : 'ul';
        return `<h4>${esc(l.title)}</h4><${tag} class="steps">${l.items.map(i => `<li>${esc(i)}</li>`).join('')}</${tag}>`;
      }).join('');
      const note = a.note ? `<p class="ask-note">${esc(a.note)}</p>` : '';
      const foot = a.footer ? `<p class="ask-foot">${esc(a.footer)}</p>` : '';
      return `<div class="ask-item"><div class="ask-q"><span>${esc(h.q)}</span><span class="ask-time">${esc(h.t)}</span></div><div class="ask-a">${safety}${lines}${lists}${note}${foot}</div></div>`;
    }).join('');
  }

  function askQuestion(qid) {
    const q = Assistant.QUESTIONS.find(x => x.id === qid);
    if (!q) return;
    computeForecasts();                       // make sure the forecast is fresh
    const ctx = buildContext();
    const ans = Assistant.answer(qid, ctx);
    askHistory.unshift({ q: q.label, t: ctx.time, ans: ans });
    if (askHistory.length > 8) askHistory.length = 8;
    renderAsk();
    $('askData').textContent = JSON.stringify(ctx, null, 2);
  }

  function initAsk() {
    $('askChips').innerHTML = Assistant.QUESTIONS.map(q => `<button type="button" class="chip" data-q="${q.id}">${esc(q.label)}</button>`).join('');
    $('askChips').addEventListener('click', e => {
      const b = e.target.closest('[data-q]');
      if (b) askQuestion(b.getAttribute('data-q'));
    });
    $('askData').textContent = 'Ask a question to see the exact data used for the answer.';
  }
  /* ---------- Report ---------- */
  async function copyDiagnosticReport() {
    const alerts = evaluate(state);
    const report = [
      'Vehicle Fault Diagnostic Report',
      'Timestamp: ' + new Date().toISOString(),
      'Connection: ' + (source ? 'Connected' : 'Disconnected'),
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
  $('clearBtn').onclick = () => {
    if (Store.rows.length && !window.confirm('Clear all stored readings? This cannot be undone.')) return;
    Store.clear(); render(); showToast('History cleared');
  };
  $('mode').onchange = () => {
    const isMock = $('mode').value === 'mock';
    $('simControls').classList.toggle('hidden', !isMock);
    $('simNote').classList.toggle('hidden', isMock);
    updateSim();
  };
  document.querySelectorAll('[data-fault]').forEach(cb => { cb.onchange = () => { faults[cb.dataset.fault] = cb.checked; updateSim(); }; });
  document.querySelectorAll('[data-preset]').forEach(btn => { btn.onclick = () => applyPreset(btn.dataset.preset); });
  $('copyReportBtn').onclick = copyDiagnosticReport;
  $('sidebarToggle').onclick = () => $('sidebar').classList.toggle('collapsed');
  $('mobileNavBtn').onclick = e => { e.stopPropagation(); setDrawer(!$('sidebar').classList.contains('open')); };
  $('scrim').onclick = () => setDrawer(false);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') setDrawer(false); });

  const navLinks = Array.prototype.slice.call(document.querySelectorAll('[data-tab-link]'));
  navLinks.forEach(a => {
    a.addEventListener('click', e => {
      e.preventDefault();
      goTab(a.getAttribute('data-tab-link'));
      setDrawer(false);
    });
  });
  $('sidebarNav').addEventListener('keydown', e => {
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].indexOf(e.key) === -1) return;
    e.preventDefault();
    const i = Math.max(0, TABS.indexOf(currentTab));
    let n = i;
    if (e.key === 'ArrowDown') n = (i + 1) % TABS.length;
    else if (e.key === 'ArrowUp') n = (i - 1 + TABS.length) % TABS.length;
    else if (e.key === 'Home') n = 0;
    else n = TABS.length - 1;
    goTab(TABS[n]);
    navLinks[n].focus();
  });
  window.addEventListener('hashchange', () => showTab(tabFromHash()));

  /* ---------- Init ---------- */
  $('cfgTempMax').textContent = CONFIG.TEMP_MAX + ' \u00B0C';
  $('cfgBattWin').textContent = CONFIG.BATT_MIN + '\u2013' + CONFIG.BATT_MAX + ' V';
  $('cfgBaud').textContent = CONFIG.BAUD;
  $('tempMaxLabel').textContent = 'Limit ' + CONFIG.TEMP_MAX + ' \u00B0C';
  $('battMinLabel').textContent = CONFIG.BATT_MIN + ' V';
  $('battMaxLabel').textContent = CONFIG.BATT_MAX + ' V';

  const serialOK = 'serial' in navigator;
  if (!serialOK) {
    const opt = $('mode').querySelector('option[value="serial"]');
    if (opt) { opt.disabled = true; opt.textContent += ' \u2014 unsupported in this browser (use Chrome or Edge)'; }
  }
  $('mode').value = (CONFIG.MODE === 'serial' && !serialOK) ? 'mock' : CONFIG.MODE;
  $('mode').onchange();

  initScales();
  initAsk();
  setConnected(false);
  buildDiagnostics([]);
  renderTable();
  renderTrend();

  const initialTab = tabFromHash();
  if (location.hash && location.hash !== '#' + initialTab) {
    try { history.replaceState(null, '', '#' + initialTab); } catch (e) { /* ignore */ }
    requestAnimationFrame(() => window.scrollTo(0, 0));
  }
  showTab(initialTab);

  window.__appBooted = true;
})();