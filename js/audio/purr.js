// Sleeping Cat. Original sound design inspired by the two time scales in
// Blyuss & Kyrychko, Phys. Rev. E 114, 064407 (2026), doi:10.1103/37y1-ms8v
// (CC BY 4.0). A pulse model for audio, not a numerical solution of their ODEs.
// Values shared with Swift and Kotlin: pulses/s, seconds/breath, throat Hz, air.
export const cats = [
  { name: 'Ember', rate: 25.45, breath: 3.25, throat: 155, air: 0.18 },
  { name: 'Miso', rate: 27.45, breath: 2.38, throat: 270, air: 0.31 },
  { name: 'Willow', rate: 26.1, breath: 3.65, throat: 202, air: 0.42 },
  { name: 'Pip', rate: 26.95, breath: 2.78, throat: 235, air: 0.23 }
];

export class Purr {
  constructor (sampleRate, cat = 0) {
    this.dt = 1 / sampleRate;
    this.cat = cat;
    this.seed = 713;
    this.phase = 1;
    this.lung = 0.09;
    this.drive = this.after = this.level = this.target = 0;
    this.body = this.tip = this.dc = this.air = this.hiss = 0;
    this.x = this.y = this.flutter = 0;
    this.breathStep = this.pulseStep = 0;
    this.release = Math.exp(-this.dt / 0.32);
    this.linger = Math.exp(-this.dt / 7.5);
    this.fast = Math.exp(-this.dt / 0.00068);
    this.slow = Math.exp(-this.dt / 0.0052);
    this.damping = Math.exp(-this.dt / 0.004);
    this.low = 1 - Math.exp(-this.dt * 174);
    this.airBand = 1 - Math.exp(-this.dt * 6800);
    this.hissBand = 1 - Math.exp(-this.dt * 1150);
  }

  stroke () { this.drive = 1; }

  random () {
    this.seed = (Math.imul(1664525, this.seed) + 1013904223) >>> 0;
    return this.seed / 2147483648 - 1;
  }

  pulse () {
    const cat = cats[this.cat];
    // Inward and outward flow have different durations, timbre and strength.
    const inhale = this.lung < 0.43;
    const part = inhale ? this.lung / 0.43 : (this.lung - 0.43) / 0.57;
    const flow = Math.sin(Math.PI * part);
    this.breathStep = this.dt * (1 + 0.06 * this.random()) / cat.breath;
    this.pulseStep = this.dt * (cat.rate + (inhale ? 0.29 : -0.24) * flow +
      0.16 * this.drive + 0.64 * this.random() + 0.48 * this.flutter);
    this.flutter = this.flutter * 0.8 + 0.2 * this.random();
    this.target = (0.18 + (inhale ? 0.58 : 0.82) * flow) * (1 + 0.28 * this.random() + 0.32 * this.flutter);
    const omega = 2 * Math.PI * cat.throat * (1 + (inhale ? 0.14 : -0.09) * flow + 0.09 * this.random()) * this.dt;
    this.s = Math.sin(omega);
    this.c = Math.cos(omega);
    this.rough = cat.air * (inhale ? 1.25 : 0.86);
    // A single closure excites both the low body and the upper resonance.
    this.tip += 1;
    this.body += 1;
    this.x += 0.5 + 0.24 * this.random();
  }

  next () {
    if (this.phase >= 1) {
      this.phase -= 1;
      this.pulse();
    }
    this.phase += this.pulseStep;
    this.lung += this.breathStep;
    if (this.lung >= 1) this.lung -= 1;
    this.drive *= this.release;
    this.after += (this.drive > this.after ? this.dt * 14 : 1 - this.linger) * (this.drive - this.after);
    this.level += (this.target * (0.62 + 0.36 * this.after + 0.2 * this.drive) - this.level) * this.dt * 85;

    this.tip *= this.fast;
    this.body *= this.slow;
    const closure = this.body - this.tip;
    this.dc += this.low * (closure - this.dc);
    const x = this.x;
    this.x = this.damping * (x * this.c - this.y * this.s);
    this.y = this.damping * (x * this.s + this.y * this.c);
    this.air += this.airBand * (this.random() - this.air);
    this.hiss += this.hissBand * (this.air - this.hiss);
    const breath = this.rough * (this.air - this.hiss) * (0.46 + 4.6 * closure);
    const signal = this.level * (closure - this.dc + this.y + breath);
    return signal / (1 + 0.56 * Math.abs(signal));
  }
}
