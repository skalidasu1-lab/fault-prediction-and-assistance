// js/assistant.js
// Rule-based assistant. It describes how a signal is behaving, ranks likely causes,
// sets an urgency level (Step 2) and answers questions from live data (Step 4).
// These are if-then rules we wrote ourselves. It is not an AI model.
const Assistant = {
  WINDOW: 20,
  MIN_SAMPLES: 10,

  // What counts as a "sudden" jump and as "drift" (per reading, one reading per second)
  THRESHOLDS: {
    temp: { step: 10, drift: 0.15 },   // degrees C
    batt: { step: 0.8, drift: 0.012 }  // volts
  },

  // Keys match the alert keys: hot = overheating, low = low battery, over = overvoltage
  // Causes are listed most likely first.
  CAUSES: {
    hot: {
      sudden: ['Sensor or wiring fault (the reading jumped abruptly)', 'Sudden coolant loss or a stuck thermostat'],
      rising: ['Cooling system degrading: low coolant, weak fan or blocked radiator', 'Sustained heavy load on the engine'],
      stuck: ['Frozen or failed temperature probe'],
      stable: ['Engine running consistently hot: check thermostat and coolant level']
    },
    low: {
      sudden: ['Loose or corroded battery terminal', 'Heavy load or a short on the supply line'],
      falling: ['Battery losing charge: weak battery or alternator not charging'],
      stuck: ['Frozen reading: check the voltage sensor wiring'],
      stable: ['Battery persistently low: aged battery or undercharging']
    },
    over: {
      rising: ['Voltage regulator or alternator output too high'],
      sudden: ['Faulty voltage regulator', 'Poor sense connection in the charging circuit'],
      stuck: ['Frozen reading: check the voltage sensor wiring'],
      stable: ['Faulty voltage regulator', 'Poor sense connection in the charging circuit']
    }
  },

  SENSOR_CAUSES: ['Probe disconnected or loose connector', 'Damaged wiring', 'Failed temperature probe'],

  // What to do when an alert is active
  STEPS: {
    sensor: ['Check the probe connector and harness for damage or looseness.', 'Confirm the probe wiring matches the device sketch.', 'Press Scan T to request a fresh temperature reading.'],
    hot: ['Reduce engine load and allow the engine to cool down.', 'Check the coolant level and look for leaks once the engine is cool.', 'Confirm the radiator is clear and the cooling fan is running.', 'Test thermostat operation, then press Scan T to confirm the temperature is falling.'],
    low: ['Inspect the terminals and ground strap for tightness and corrosion.', 'Measure resting battery voltage with the engine off.', 'Test alternator charging output with the engine running.', 'Press Scan B to confirm the new reading.'],
    over: ['Inspect the voltage regulator and alternator output.', 'Check for high-resistance connections in the charging circuit.', 'Press Scan B to confirm the reading after repair.']
  },

  // What to do when a limit is predicted but not yet crossed
  PRE_STEPS: {
    hot: ['Reduce engine load now.', 'When it is safe to stop, check the coolant level and that the cooling fan runs.'],
    low: ['Switch off non-essential electrical loads.', 'When you can stop, check the battery terminals and the charging system.'],
    over: ['Have the charging system (regulator and alternator) checked soon.']
  },

  // Fixed safety text. The answer code adds these automatically and cannot leave them out.
  SAFETY: {
    hot: 'Stop driving when it is safe to do so and switch the engine off. Do not open the radiator cap while the engine is hot.',
    low: 'Switch off non-essential electrical loads and avoid restarting the engine until the battery has been checked.',
    over: 'Switch off non-essential electrical loads and have the charging system checked before driving further.'
  },
  PRE_SAFETY: {
    hot: 'Engine temperature is heading for its limit. Reduce load now and be ready to stop safely and let the engine cool.',
    low: 'Battery voltage is heading for its low limit. Switch off non-essential electrical loads now.',
    over: 'Battery voltage is heading for its high limit. Have the charging system checked soon.'
  },
  MECHANIC: 'See a qualified mechanic if the problem continues.',

  QUESTIONS: [
    { id: 'now', label: 'What should I do right now?' },
    { id: 'eta', label: 'How long until the limit?' },
    { id: 'why', label: 'Why is this happening?' },
    { id: 'drive', label: 'Is it safe to keep driving?' },
    { id: 'status', label: 'Give me a summary' }
  ],

  /* ================= Step 2: pattern, urgency, causes ================= */

  clean(values) {
    return values.filter(x => typeof x === 'number' && isFinite(x)).slice(-this.WINDOW);
  },

  // Slope (change per reading), largest single-step jump, and spread of the readings
  stats(v) {
    const n = v.length;
    const xm = (n - 1) / 2;
    const ym = v.reduce((a, b) => a + b, 0) / n;
    let num = 0, den = 0, jump = 0, min = v[0], max = v[0];
    for (let x = 0; x < n; x++) {
      num += (x - xm) * (v[x] - ym);
      den += (x - xm) * (x - xm);
      if (x > 0) jump = Math.max(jump, Math.abs(v[x] - v[x - 1]));
      if (v[x] < min) min = v[x];
      if (v[x] > max) max = v[x];
    }
    return { slope: den === 0 ? 0 : num / den, jump, range: max - min };
  },

  // kind: 'temp' or 'batt'
  // Returns 'unknown' | 'stuck' | 'sudden' | 'rising' | 'falling' | 'stable'
  pattern(values, kind) {
    const v = this.clean(values);
    if (v.length < this.MIN_SAMPLES) return 'unknown';
    const s = this.stats(v);
    const t = this.THRESHOLDS[kind];
    if (s.range < 1e-6) return 'stuck';
    if (s.jump > t.step) return 'sudden';
    if (Math.abs(s.slope) > t.drift) return s.slope > 0 ? 'rising' : 'falling';
    return 'stable';
  },

  // A plain-words description of the pattern
  describe(pattern, slope, kind) {
    const unit = kind === 'temp' ? '\u00B0C' : 'V';
    const rate = Math.abs(slope || 0).toFixed(kind === 'temp' ? 2 : 3);
    switch (pattern) {
      case 'rising': return 'Rising about ' + rate + ' ' + unit + ' per second';
      case 'falling': return 'Falling about ' + rate + ' ' + unit + ' per second';
      case 'sudden': return 'Sudden jump in the last 20 seconds';
      case 'stuck': return 'Reading is stuck at one value';
      case 'stable': return 'Stable';
      default: return 'Not enough data yet';
    }
  },

  // forecast comes from Predictor.forecast / Predictor.forecastRange
  urgency(f) {
    if (!f || f.status === 'collecting') return { level: 'Collecting data', tone: 'idle' };
    if (f.status === 'over' || f.seconds < 60) return { level: 'Act now', tone: 'danger' };
    if (f.seconds < 300) return { level: 'Act soon', tone: 'warn' };
    return { level: 'Monitor', tone: 'ok' };
  },

  causes(key, pattern) {
    const table = this.CAUSES[key];
    if (!table || pattern === 'unknown') return [];
    return table[pattern] || table.stable || [];
  },

  // key: 'hot' | 'low' | 'over'
  analyze(key, values, forecast) {
    const kind = key === 'hot' ? 'temp' : 'batt';
    const pattern = this.pattern(values, kind);
    return {
      key,
      pattern,
      text: this.describe(pattern, forecast ? forecast.slope : 0, kind),
      causes: this.causes(key, pattern),
      urgency: this.urgency(forecast)
    };
  },

  /* ================= Step 4: answering questions from live data ================= */
  // ctx is the data object built by buildContext() in app.js.
  // These functions use ONLY what is in ctx, so every number in an answer can be traced.

  fmtEta(s) { return s < 90 ? Math.max(1, Math.round(s)) + ' s' : Math.round(s / 60) + ' min'; },
  cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); },
  hasData(ctx) { return ctx.temp !== null || ctx.batt !== null || ctx.sensorError; },
  signalName(k) { return k === 'temp' ? 'Engine temperature' : 'Battery voltage'; },

  readingsText(ctx) {
    const t = ctx.sensorError ? 'Engine temperature: sensor not detected'
      : ctx.temp !== null ? 'Engine temperature: ' + ctx.temp.toFixed(1) + ' \u00B0C (limit ' + ctx.limits.tempMax + ' \u00B0C)'
      : 'Engine temperature: no reading';
    const b = ctx.batt !== null ? 'Battery: ' + ctx.batt.toFixed(2) + ' V (safe range ' + ctx.limits.battMin + '\u2013' + ctx.limits.battMax + ' V)'
      : 'Battery: no reading';
    return t + '. ' + b + '.';
  },

  // One sentence about how far a signal is from its limit
  etaText(ctx, k) {
    const name = this.signalName(k);
    if (k === 'temp' && ctx.sensorError) return name + ': no forecast because the sensor is not detected.';
    if (!ctx.connected) return name + ': no live forecast because the device is disconnected.';
    const f = ctx.forecast[k];
    if (!f || f.status === 'collecting') return name + ': still collecting data for a forecast.';
    if (f.status === 'over') {
      return k === 'temp'
        ? name + ' is already past its limit (' + ctx.temp.toFixed(1) + ' \u00B0C against ' + ctx.limits.tempMax + ' \u00B0C).'
        : name + ' is already outside its safe range (' + ctx.batt.toFixed(2) + ' V, safe range ' + ctx.limits.battMin + '\u2013' + ctx.limits.battMax + ' V).';
    }
    if (f.status === 'stable') return name + ': no limit is predicted within 10 minutes (' + f.patternText.toLowerCase() + ').';
    const target = k === 'temp' ? 'the ' + ctx.limits.tempMax + ' \u00B0C limit'
      : (f.dir === 'down' ? 'the low limit of ' + ctx.limits.battMin + ' V' : 'the high limit of ' + ctx.limits.battMax + ' V');
    return name + ': about ' + this.fmtEta(f.seconds) + ' to ' + target + ' (' + f.patternText.toLowerCase() + ').';
  },

  riskText(ctx, r) {
    const eta = this.fmtEta(r.f.seconds);
    if (r.k === 'temp') return 'engine temperature may reach its ' + ctx.limits.tempMax + ' \u00B0C limit in about ' + eta + '.';
    return r.f.dir === 'down'
      ? 'battery voltage may fall below ' + ctx.limits.battMin + ' V in about ' + eta + '.'
      : 'battery voltage may rise above ' + ctx.limits.battMax + ' V in about ' + eta + '.';
  },

  // Signals heading for a limit soon (Act now or Act soon)
  risks(ctx) {
    if (!ctx.connected) return [];
    const out = [];
    ['temp', 'batt'].forEach(k => {
      if (k === 'temp' && ctx.sensorError) return;
      const f = ctx.forecast[k];
      if (f && f.status === 'approaching' && (f.urgency === 'Act now' || f.urgency === 'Act soon')) out.push({ k: k, f: f });
    });
    return out;
  },

  collecting(ctx) {
    const a = ctx.forecast.temp, b = ctx.forecast.batt;
    return (!a || a.status === 'collecting') && (!b || b.status === 'collecting');
  },

  // Fixed safety lines. Any critical alert, or a limit under 60 s away, always triggers them.
  safetyFor(ctx) {
    const out = [];
    const add = s => { if (s && out.indexOf(s) === -1) out.push(s); };
    ctx.alerts.filter(a => a.level === 'danger').forEach(a => add(this.SAFETY[a.key]));
    if (!out.length && ctx.connected) {
      ['temp', 'batt'].forEach(k => {
        const f = ctx.forecast[k];
        if (k === 'temp' && ctx.sensorError) return;
        if (f && f.status === 'approaching' && f.urgency === 'Act now') add(this.PRE_SAFETY[k === 'temp' ? 'hot' : f.key]);
      });
    }
    return out;
  },

  answerNow(ctx, res, alerts, risks) {
    if (alerts.length) {
      alerts.forEach(a => res.lines.push(a.msg));
      const seen = {}, items = [];
      alerts.forEach(a => (this.STEPS[a.key] || []).forEach(s => { if (!seen[s]) { seen[s] = true; items.push(s); } }));
      res.lists.push({ title: 'What to do', ordered: true, items: items });
    } else if (risks.length) {
      risks.forEach(r => res.lines.push('Readings are within limits now, but ' + this.riskText(ctx, r)));
      const seen = {}, items = [];
      risks.forEach(r => (this.PRE_STEPS[r.k === 'temp' ? 'hot' : r.f.key] || []).forEach(s => { if (!seen[s]) { seen[s] = true; items.push(s); } }));
      res.lists.push({ title: 'What to do now', ordered: true, items: items });
    } else {
      res.lines.push('Nothing needs action right now. ' + this.readingsText(ctx));
      res.lines.push(this.etaText(ctx, 'temp'));
      res.lines.push(this.etaText(ctx, 'batt'));
    }
  },

  answerEta(ctx, res) {
    res.lines.push(this.etaText(ctx, 'temp'));
    res.lines.push(this.etaText(ctx, 'batt'));
    res.note = 'These are estimates from a straight-line trend of the last 20 readings. Real faults can speed up or slow down.';
  },

  answerWhy(ctx, res, alerts) {
    const active = {};
    alerts.forEach(a => { active[a.key] = true; });
    let any = false;
    if (ctx.sensorError) {
      res.lists.push({ title: 'Temperature sensor not detected. Likely causes:', ordered: false, items: this.SENSOR_CAUSES });
      any = true;
    }
    ['temp', 'batt'].forEach(k => {
      if (k === 'temp' && ctx.sensorError) return;
      const f = ctx.forecast[k];
      if (!f || !f.causes.length) return;
      const key = k === 'temp' ? 'hot' : f.key;
      const worth = active[key] || f.status === 'approaching' || f.status === 'over' ||
        ['sudden', 'rising', 'falling', 'stuck'].indexOf(f.pattern) !== -1;
      if (!worth) return;
      res.lists.push({
        title: this.signalName(k) + ': ' + f.patternText.toLowerCase() + '. Likely causes, most likely first:',
        ordered: true,
        items: f.causes
      });
      any = true;
    });
    if (any) res.note = 'These causes come from rules based on how the readings are changing. They show what to check first. They are not a confirmed diagnosis.';
    else res.lines.push('Nothing unusual is happening. Both signals are within limits and stable, so there is no fault to explain.');
  },

  answerDrive(ctx, res, alerts, risks) {
    const critical = alerts.filter(a => a.level === 'danger');
    if (critical.length) {
      res.lines.push('No. A critical fault is active: ' + critical.map(a => a.msg).join('; ') + '.');
    } else if (ctx.sensorError) {
      res.lines.push('Not with confidence. The temperature sensor is not detected, so overheating would go unnoticed. Have it checked before driving.');
    } else if (risks.length) {
      res.lines.push('Not for long. ' + this.cap(this.riskText(ctx, risks[0])) + ' Be ready to stop and check.');
    } else if (!ctx.connected || this.collecting(ctx)) {
      res.lines.push('Readings are within limits so far, but there is no live forecast yet, so I cannot say how they will change.');
    } else {
      res.lines.push('Readings are within limits and no limit is predicted within 10 minutes.');
    }
    res.note = 'This prototype monitors only engine temperature and battery voltage. It is not a substitute for a mechanic\'s inspection.';
  },

  answerStatus(ctx, res, alerts) {
    res.lines.push('Device: ' + (ctx.connected ? 'connected.' : 'disconnected (last readings shown).'));
    res.lines.push(this.readingsText(ctx));
    res.lines.push(alerts.length ? 'Active alerts: ' + alerts.map(a => a.msg).join('; ') + '.' : 'Active alerts: none.');
    res.lines.push(this.etaText(ctx, 'temp'));
    res.lines.push(this.etaText(ctx, 'batt'));
  },

  // Returns { safety: [], lines: [], lists: [{title, ordered, items}], note, footer }
  answer(qid, ctx) {
    const res = { safety: [], lines: [], lists: [], note: null, footer: null };
    if (!this.hasData(ctx)) {
      res.lines.push('There are no readings yet, so I cannot say anything about the vehicle. Connect a device or start the simulator, then ask again.');
      return res;
    }
    const alerts = ctx.alerts;
    const risks = this.risks(ctx);
    if (!ctx.connected && qid !== 'status') res.lines.push('The device is disconnected, so this is based on the last readings received.');

    switch (qid) {
      case 'now': this.answerNow(ctx, res, alerts, risks); break;
      case 'eta': this.answerEta(ctx, res); break;
      case 'why': this.answerWhy(ctx, res, alerts); break;
      case 'drive': this.answerDrive(ctx, res, alerts, risks); break;
      case 'status': this.answerStatus(ctx, res, alerts); break;
      default: res.lines.push('I can answer: ' + this.QUESTIONS.map(q => q.label).join(' / '));
    }

    res.safety = this.safetyFor(ctx);                     // fixed text, always added when needed
    if (alerts.length || risks.length) res.footer = this.MECHANIC;
    return res;
  }
};