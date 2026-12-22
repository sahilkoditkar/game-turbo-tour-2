// Ghost laps: ten positions a second, stored as centimetre steps in a short text string.
import { lerp, wrapAngle, clamp } from './util.js';

const RATE = 10;

export class GhostRecorder {
  constructor() { this.start(); }
  start() { this.s = []; this.next = 0; }
  /** t = seconds since the lap began */
  add(t, car) {
    while (t >= this.next && this.s.length < 6000 * 4) {
      this.s.push(car.x, car.y, car.z, car.h);
      this.next += 1 / RATE;
    }
  }
  encode() {
    const n = this.s.length / 4, a = new Int16Array(n * 4), o = this.s, head = [Math.round(o[0] * 100), Math.round(o[1] * 100), Math.round(o[2] * 100)];
    const p = head.slice();
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) { const d = clamp(Math.round(o[i * 4 + k] * 100) - p[k], -32767, 32767); a[i * 4 + k] = d; p[k] += d; }
      a[i * 4 + 3] = Math.round((wrapAngle(o[i * 4 + 3]) / Math.PI) * 32767);
    }
    const b = new Uint8Array(a.buffer);
    let s = '';
    for (let i = 0; i < b.length; i += 4096) s += String.fromCharCode(...b.subarray(i, i + 4096));
    return head.join(',') + ';' + btoa(s);
  }
}

export class GhostLap {
  constructor(text) {
    const [head, body] = text.split(';'), raw = atob(body), b = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) b[i] = raw.charCodeAt(i);
    const a = new Int16Array(b.buffer), p = head.split(',').map(Number);
    this.n = a.length / 4;
    this.d = new Float32Array(a.length);
    for (let i = 0; i < this.n; i++) {
      for (let k = 0; k < 3; k++) { p[k] += a[i * 4 + k]; this.d[i * 4 + k] = p[k] / 100; }
      this.d[i * 4 + 3] = (a[i * 4 + 3] / 32767) * Math.PI;
    }
  }
  static load(text) {
    if (!text) return null;
    try { const g = new GhostLap(text); return g.n > 5 ? g : null; } catch { return null; }
  }
  at(t, out) {
    const f = clamp(t * RATE, 0, this.n - 1), i = Math.min(this.n - 2, Math.floor(f)), k = f - i, d = this.d;
    const P = (j, c) => d[clamp(j, 0, this.n - 1) * 4 + c];
    const cr = (c) => { const a = P(i - 1, c), b = P(i, c), e = P(i + 1, c), g = P(i + 2, c); return b + 0.5 * k * (e - a + k * (2 * a - 5 * b + 4 * e - g + k * (3 * (b - e) + g - a))); };
    out.x = cr(0); out.y = lerp(P(i, 1), P(i + 1, 1), k); out.z = cr(2);
    out.h = P(i, 3) + wrapAngle(P(i + 1, 3) - P(i, 3)) * k;
    out.done = f >= this.n - 1;
    return out;
  }
}
