// js/predictor.js
// Estimates how many seconds until a reading reaches a limit,
// by fitting a straight line (least-squares linear regression) through recent readings.
// Assumes one reading per second. Values passed in must be numbers, oldest first.
const Predictor = {
  WINDOW: 20,        // use the last 20 readings
  MIN_SAMPLES: 10,   // need at least 10 before giving a forecast
  MAX_HORIZON: 600,  // forecasts further away than 10 minutes count as "stable"

  clean(values) {
    return values.filter(x => typeof x === 'number' && isFinite(x)).slice(-this.WINDOW);
  },

  // Slope of the best-fit line = change per reading
  fit(values) {
    const n = values.length;
    const xm = (n - 1) / 2;
    const ym = values.reduce((a, b) => a + b, 0) / n;
    let num = 0, den = 0;
    for (let x = 0; x < n; x++) {
      num += (x - xm) * (values[x] - ym);
      den += (x - xm) * (x - xm);
    }
    return den === 0 ? 0 : num / den;
  },

  // dir 'up': the limit is above the reading (overheat, overvoltage)
  // dir 'down': the limit is below the reading (low battery)
  // status: 'collecting' | 'over' | 'stable' | 'approaching'
  forecast(values, limit, dir) {
    const v = this.clean(values);
    const n = v.length;
    const base = { n, limit, dir };
    if (n < this.MIN_SAMPLES) return Object.assign(base, { status: 'collecting', slope: 0, seconds: null });

    const latest = v[n - 1];
    const slope = this.fit(v);
    const over = dir === 'up' ? latest > limit : latest < limit;
    if (over) return Object.assign(base, { status: 'over', slope, seconds: 0 });

    const toward = dir === 'up' ? slope > 0 : slope < 0;
    if (!toward) return Object.assign(base, { status: 'stable', slope, seconds: Infinity });

    const seconds = Math.abs(limit - latest) / Math.abs(slope);
    if (seconds > this.MAX_HORIZON) return Object.assign(base, { status: 'stable', slope, seconds: Infinity });
    return Object.assign(base, { status: 'approaching', slope, seconds });
  },

  // For a signal with two limits (battery): pick the limit the trend is heading toward
  forecastRange(values, lo, hi) {
    const v = this.clean(values);
    if (v.length < this.MIN_SAMPLES) return { status: 'collecting', slope: 0, seconds: null, n: v.length, limit: null, dir: null };
    const slope = this.fit(v);
    const latest = v[v.length - 1];
    const dir = latest > hi ? 'up' : latest < lo ? 'down' : (slope < 0 ? 'down' : 'up');
    return this.forecast(v, dir === 'down' ? lo : hi, dir);
  }
};