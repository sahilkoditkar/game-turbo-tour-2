// All sound is synthesised with Web Audio: engines, tyres, wind, crashes, menu blips and music.
import { clamp, clamp01, lerp } from './util.js';
import { save } from './save.js';

class Audio {
  constructor() { this.ctx = null; this.engines = new Set(); }

  /** Browsers only allow sound after a tap or key press. */
  unlock() {
    if (!this.ctx) {
      const C = window.AudioContext || window.webkitAudioContext;
      if (!C) return;
      this.ctx = new C({ latencyHint: 'interactive' });
      const c = this.ctx;
      this.master = c.createGain();
      const comp = c.createDynamicsCompressor();
      comp.threshold.value = -14; comp.ratio.value = 5;
      this.master.connect(comp).connect(c.destination);
      this.sfx = c.createGain(); this.sfx.connect(this.master);
      this.musicBus = c.createGain(); this.musicBus.connect(this.master);
      const len = c.sampleRate * 2, b = (this.noise = c.createBuffer(1, len, c.sampleRate)), d = b.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      const curve = new Float32Array(257);
      for (let i = 0; i < 257; i++) { const x = i / 128 - 1; curve[i] = Math.tanh(x * 2.4); }
      this.curve = curve;
      this.volumes();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  volumes() {
    if (!this.ctx) return;
    const s = save.settings, t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.muted ? 0 : s.master, t, 0.05);
    this.sfx.gain.setTargetAtTime(s.sfx, t, 0.05);
    this.musicBus.gain.setTargetAtTime(s.music * 0.5, t, 0.1);
  }
  mute(on) { this.muted = on; this.volumes(); }

  _noise(loop = true) { const n = this.ctx.createBufferSource(); n.buffer = this.noise; n.loop = loop; return n; }

  tone(freq, dur, { type = 'square', vol = 0.2, to = null, at = 0, bus = this.sfx } = {}) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime + at, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(g).connect(bus);
    o.start(t); o.stop(t + dur + 0.03);
  }
  burst(dur, freq, { vol = 0.4, q = 0.8, type = 'lowpass', to = null, at = 0, bus = this.sfx } = {}) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime + at, n = this._noise(false), f = c.createBiquadFilter(), g = c.createGain();
    f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (to) f.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    n.connect(f).connect(g).connect(bus);
    n.start(t, Math.random()); n.stop(t + dur + 0.02);
  }

  ui(kind = 'move') {
    if (kind === 'move') this.tone(520, 0.05, { type: 'triangle', vol: 0.12 });
    else if (kind === 'ok') { this.tone(520, 0.07, { type: 'triangle', vol: 0.18 }); this.tone(780, 0.11, { type: 'triangle', vol: 0.18, at: 0.05 }); }
    else if (kind === 'back') this.tone(420, 0.1, { type: 'triangle', vol: 0.15, to: 280 });
    else if (kind === 'no') { this.tone(170, 0.12, { type: 'square', vol: 0.12 }); this.tone(140, 0.16, { type: 'square', vol: 0.12, at: 0.1 }); }
    else if (kind === 'buy') [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.16, { type: 'triangle', vol: 0.2, at: i * 0.06 }));
  }
  count(n) { this.tone(n > 0 ? 392 : 784, n > 0 ? 0.22 : 0.6, { type: 'square', vol: 0.16 }); this.tone(n > 0 ? 196 : 392, n > 0 ? 0.22 : 0.6, { type: 'triangle', vol: 0.25 }); }
  chime(big = false) { (big ? [523, 659, 784, 1046, 1318] : [784, 1046]).forEach((f, i) => { this.tone(f, big ? 0.4 : 0.22, { type: 'triangle', vol: 0.22, at: i * 0.08 }); }); }
  crash(p) { this.burst(0.18 + p * 0.35, 900 + p * 1800, { vol: 0.25 + p * 0.6, to: 120 }); this.tone(90, 0.2, { type: 'sine', vol: 0.4 * p, to: 40 }); if (p > 0.35) this.burst(0.3, 4200, { type: 'bandpass', q: 3, vol: 0.12 * p, at: 0.02 }); }
  smash() { this.burst(0.3, 2600, { vol: 0.5, to: 300 }); this.tone(260, 0.12, { type: 'square', vol: 0.12, to: 90 }); }
  shift(p) { this.burst(0.07, 1500, { type: 'bandpass', q: 1.5, vol: 0.1 + 0.1 * p, to: 500 }); this.tone(120, 0.08, { type: 'triangle', vol: 0.14 * p, to: 70 }); }
  land(p) { this.burst(0.2, 300, { vol: 0.5 * p, to: 80 }); }
  whoosh() { this.burst(0.35, 700, { type: 'bandpass', q: 1.2, vol: 0.3, to: 2400 }); }
  horn() { this.tone(392, 0.4, { type: 'sawtooth', vol: 0.1 }); this.tone(494, 0.4, { type: 'sawtooth', vol: 0.1 }); }

  /** A continuous engine with tyre and wind noise. Returns {update(car, dist, pan), stop()}. */
  engine(voice = 1, own = true) {
    if (!this.ctx) return null;
    const c = this.ctx, out = c.createGain(), pan = c.createStereoPanner ? c.createStereoPanner() : null, shape = c.createWaveShaper(), lp = c.createBiquadFilter();
    out.gain.value = 0; shape.curve = this.curve; lp.type = 'lowpass'; lp.Q.value = 1.2;
    const oscs = [['sawtooth', 1, 0.42], ['square', 0.5, 0.34], ...(own ? [['sawtooth', 1.502, 0.16], ['triangle', 2.01, 0.2]] : [])].map(([type, mul, vol]) => {
      const o = c.createOscillator(), g = c.createGain();
      o.type = type; g.gain.value = vol;
      o.connect(g).connect(shape); o.start();
      return { o, mul };
    });
    shape.connect(lp).connect(out);
    let skid, wind, air;
    const noises = [];
    if (own) {
      const mk = (type, f, q) => { const n = this._noise(), b = c.createBiquadFilter(), g = c.createGain(); b.type = type; b.frequency.value = f; b.Q.value = q; g.gain.value = 0; n.connect(b).connect(g).connect(this.sfx); n.start(); noises.push(n, g); return { b, g }; };
      skid = mk('bandpass', 1050, 5); wind = mk('lowpass', 500, 0.4); air = mk('bandpass', 260, 0.8);
    }
    (pan ? out.connect(pan) : out).connect(this.sfx);
    let load = 0;
    const e = {
      update: (car, dist = 0, side = 0) => {
        const t = c.currentTime, thr = car.input.throttle, f = (38 + car.rpm * 150) * voice;
        load = lerp(load, thr, 0.2);
        for (const { o, mul } of oscs) o.frequency.setTargetAtTime(f * mul, t, 0.025);
        lp.frequency.setTargetAtTime(280 + car.rpm * 1500 + load * 1900, t, 0.04);
        const fall = own ? 1 : clamp01(1 - dist / 90) ** 2;
        out.gain.setTargetAtTime((own ? 0.2 : 0.17) * (0.42 + load * 0.4 + car.rpm * 0.3) * fall, t, 0.05);
        pan?.pan.setTargetAtTime(clamp(side, -0.9, 0.9), t, 0.05);
        if (!own) return;
        const v = car.speed, ground = car.gap < 0.12, loose = car.surface !== 'asphalt' && car.surface !== 'kerb' && car.surface !== 'cobble';
        const slip = ground && !loose ? clamp01(Math.max((Math.abs(car.slip) - 0.1) * 3, car.under * 0.55, car.input.brake > 0.95 && v > 14 ? 0.25 : 0)) * clamp01(v / 9) : 0;
        skid.g.gain.setTargetAtTime(slip * 0.34, t, 0.05); skid.b.frequency.setTargetAtTime(880 + v * 7 + slip * 260, t, 0.05);
        wind.g.gain.setTargetAtTime(clamp01(v / 85) ** 2 * 0.3, t, 0.1); wind.b.frequency.setTargetAtTime(300 + v * 14, t, 0.1);
        const rumble = ground ? (loose ? clamp01(v / 28) * 0.5 : car.surface === 'kerb' ? 0.55 : car.surface === 'cobble' ? clamp01(v / 14) * 0.38 : clamp01(v / 70) * 0.1) : 0;
        air.g.gain.setTargetAtTime(rumble, t, 0.04); air.b.frequency.setTargetAtTime(car.surface === 'kerb' || car.surface === 'cobble' ? 90 + v * 1.6 : 200 + v * 5, t, 0.05);
      },
      quiet: () => { const t = c.currentTime; out.gain.setTargetAtTime(0, t, 0.05); for (const n of noises) if (n.gain) n.gain.setTargetAtTime(0, t, 0.05); },
      stop: () => { const t = c.currentTime + 0.15; e.quiet(); for (const { o } of oscs) o.stop(t); for (const n of noises) n.stop?.(t); this.engines.delete(e); setTimeout(() => { out.disconnect(); pan?.disconnect(); }, 400); },
    };
    this.engines.add(e);
    return e;
  }
  quiet() { for (const e of this.engines) e.quiet(); }

  // --- music: a small sequencer with three moods ---
  music(mood) {
    if (this.mood === mood) return;
    this.mood = mood;
    clearInterval(this.timer);
    if (!mood) return;
    const S = {
      menu: { bpm: 98, prog: [[0, 7, 10, 14], [-4, 3, 8, 12], [-2, 5, 10, 14], [-5, 2, 7, 10]], root: 57, drums: 0.5 },
      world: { bpm: 112, prog: [[0, 7, 12, 16], [-3, 4, 9, 12], [5, 9, 12, 17], [-5, 2, 7, 11]], root: 55, drums: 0.7 },
      race: { bpm: 138, prog: [[0, 7, 12, 15], [0, 7, 10, 15], [-4, 3, 8, 12], [-2, 5, 10, 14]], root: 52, drums: 1 },
    }[mood];
    let step = 0, next = 0;
    const hz = (n) => 440 * Math.pow(2, (n - 69) / 12), arp = [0, 2, 1, 3, 2, 1, 3, 2];
    this.timer = setInterval(() => {
      const c = this.ctx;
      if (!c || c.state !== 'running' || !save.settings.music || this.muted) { next = 0; return; }
      const d = 60 / S.bpm / 4;
      if (next < c.currentTime) next = c.currentTime + 0.05;
      while (next < c.currentTime + 0.25) {
        const at = next - c.currentTime, bar = Math.floor(step / 16), i = step % 16, ch = S.prog[bar % 4], sec = Math.floor(bar / 8) % 2, B = this.musicBus;
        if (i % 4 === 0 || (mood === 'race' && i % 2 === 0)) this.tone(hz(S.root + ch[0] - 12), d * 1.7, { type: 'sawtooth', vol: 0.16, at, bus: B });
        if (i % 2 === 0 || sec) this.tone(hz(S.root + ch[arp[i % 8]] + 12), d * 1.5, { type: 'triangle', vol: 0.12, at, bus: B });
        if (i === 0) for (const n of ch) this.tone(hz(S.root + n), d * 15, { type: 'triangle', vol: 0.05, at, bus: B });
        if (sec && [0, 3, 6, 10, 12].includes(i)) this.tone(hz(S.root + ch[(i + bar) % 4] + 24), d * 2.4, { type: 'square', vol: 0.035, at, bus: B });
        if (i % 8 === 0) this.tone(130, 0.16, { type: 'sine', vol: 0.5 * S.drums, to: 42, at, bus: B });
        if (i % 8 === 4) this.burst(0.13, 1900, { type: 'bandpass', q: 0.7, vol: 0.28 * S.drums, at, bus: B });
        if (i % 2 === 0) this.burst(0.03, 7500, { type: 'highpass', vol: 0.09 * S.drums, at, bus: B });
        step++;
        next += d;
      }
    }, 80);
  }
}
export const audio = new Audio();
