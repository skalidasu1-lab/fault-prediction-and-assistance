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
    'js/serialArduino.js (SerialArduino)': typeof SerialArduino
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
    'trendChart', 'tempAxis', 'battAxis', 'tempGrid', 'battGrid', 'tempLimitLine', 'tempPath', 'battPath',
    'battChartBand', 'tempHead', 'battHead', 'tempChartNote', 'battChartNote', 'chartEmpty', 'chartMeta',
    'sim-section', 'simState', 'simControls', 'presetBar', 'mockPanel', 'simNote',
    'assistantBody', 'copyReportBtn', 'alertLog', 'alertCount',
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
    diagnostics: { label: 'Diagnostics', sub: 'Fault guidance and alert history' },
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
  function buildDiagnostics(alerts) {
    const sig = alerts.map(a => a.key + a.msg).join('|') + '#' + hasData() + '#' + !!source;
    if (sig === diagSig) return;
    diagSig = sig;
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
      return `<section class="diag diag-${tone}">
        <div class="diag-head"><span class="state state-${tone}">${tone === 'danger' ? 'Critical' : 'Warning'}</span><h3>${esc(ALERT_TITLES[a.key] || a.msg)}</h3></div>
        <p class="diag-measure">${esc(a.msg)}</p>
        <dl class="diag-facts">
          <div><dt>Likely cause</dt><dd>${esc(g.cause)}</dd></div>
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
    let tone, text;
    if (alerts.length) {
      const danger = alerts.some(a => a.level === 'danger');
      tone = danger ? 'danger' : 'warn';
      text = (danger ? 'Critical: ' : 'Warning: ') + alerts.map(a => a.msg).join('  \u00B7  ') + (connected ? '' : '  (device disconnected, last reading shown)');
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
    Store.clear(); renderTable(); renderTrend(); showToast('History cleared');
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