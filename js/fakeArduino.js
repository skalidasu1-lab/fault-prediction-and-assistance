class FakeArduino {
  constructor(onLine, faults) {
    this.onLine = onLine;
    this.faults = faults;
    this.t = 0;
    this.timer = null;
    // Gradual faults: seconds the fault has been active (counts back down when switched off)
    this.heatSec = 0;
    this.drainSec = 0;
    this.rate = { temp: 0.5, batt: 0.025 };  // drift per second while the fault is active
    this.cap = { temp: 50, batt: 2.5 };      // maximum drift
  }
  driftTemp() { return Math.min(this.heatSec * this.rate.temp, this.cap.temp); }
  driftBatt() { return Math.min(this.drainSec * this.rate.batt, this.cap.batt); }
    temp() { return 80 + 1.5 * Math.sin(this.t / 20) + (this.faults.hot ? 30 : 0) + this.driftTemp() + (Math.random() - 0.5) * 0.6; }
  batt() { return 12.6 + 0.08 * Math.sin(this.t / 15) - (this.faults.low ? 1.5 : 0) - this.driftBatt() + (Math.random() - 0.5) * 0.04; }
  tick() {
    this.t++;
    this.heatSec = this.faults.heating ? this.heatSec + 1 : Math.max(0, this.heatSec - 2);
    this.drainSec = this.faults.draining ? this.drainSec + 1 : Math.max(0, this.drainSec - 2);
    this.onLine(this.faults.unplugged ? 'ERR,TEMP' : `DATA,${this.temp().toFixed(1)},${this.batt().toFixed(2)}`);
  }
  async start() {
    if (this.timer) clearInterval(this.timer);
    this.tick();                                        // first reading immediately
    this.timer = setInterval(() => this.tick(), 1000);  // then once per second
  }
  async stop() { clearInterval(this.timer); this.timer = null; }
  async send(c) {
    setTimeout(() => {
      if (c === 'T') this.onLine(this.faults.unplugged ? 'ERR,TEMP' : `TEMP,${this.temp().toFixed(1)}`);
      if (c === 'B') this.onLine(`BATT,${this.batt().toFixed(2)}`);
    }, 100);
  }
}