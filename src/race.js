// Race mode: circuits, stages, split screen and time trial.
import { RaceSim } from './racesim.js';
import { TrackScene } from './trackscene.js';
import { CarModel } from './carmodel.js';
import { Particles, Skids, carEffects } from './fx.js';
import { PlayerView } from './player.js';
import { Hud } from './hud.js';
import { GhostRecorder, GhostLap } from './ghost.js';
import { audio } from './audio.js';
import { save } from './save.js';
import { disposeScene } from './engine.js';
import { fmtTime, ordinal } from './util.js';

export class RaceMode {
  /**
   * @param {object} o {track, laps, entries, kind:'race'|'split'|'trial', title, onDone(results), onQuit()}
   */
  constructor(app, o) {
    this.app = app;
    this.o = o;
    this.kind = o.kind;
    this.trial = o.kind === 'trial';
    this.split = o.kind === 'split';
  }

  *load() {
    yield ['Drawing the track', 0.1];
    const { app, o } = this;
    this.sim = new RaceSim({ track: o.track, laps: this.trial && !o.track.stage ? Infinity : o.laps, entries: o.entries, countdown: this.trial ? 3.2 : 4.4 });
    yield ['Building the scenery', 0.35];
    this.ts = new TrackScene(this.sim.env, app.engine);
    this.scene = this.ts.scene;
    yield ['Rolling out the cars', 0.8];
    const q = app.engine.q;
    this.fx = { particles: new Particles(this.scene, q.particles), skids: new Skids(this.scene, app.touchy ? 700 : 1400) };
    this.views_ = this.sim.humans.map((c) => {
      const v = new PlayerView(app, this.scene, c.car, { color: c.color, player: c.human, night: this.ts.night });
      v.c = c;
      v.hud = new Hud(app.hudRoot, { mode: this.trial ? 'trial' : 'race', player: c.human, split: this.split });
      return v;
    });
    const lo = app.engine.level !== 'high' || this.split || this.sim.cars.length > 9;
    this.rivals = this.sim.cars.filter((c) => c.human == null).map((c) => {
      const model = new CarModel(c.spec.car, c.color, { lo });
      this.scene.add(model.root);
      return { c, model, pose: {} };
    });
    if (this.trial) {
      this.rec = new GhostRecorder();
      this.carId = o.entries[0].spec.id;
      this._loadGhost();
    }
    this.t = 0;
    this.endT = 0;
    yield ['Ready', 1];
  }

  _loadGhost() {
    const g = GhostLap.load(save.ghost(this.o.track.id, this.carId));
    this.ghost = g;
    if (g && !this.ghostModel) {
      this.ghostModel = new CarModel(this.o.entries[0].spec.car, '#ffffff', { ghost: true });
      this.scene.add(this.ghostModel.root);
      this.ghostPose = {};
      this.ghostCar = { nx: 0, nz: 0, pitch: 0, rollB: 0, steer: 0, vf: 0, slide: 0, slip: 0, gap: 0, wheelSpin: 0, input: {}, maxSteer: () => 0.3 };
    }
  }

  start() {
    this.ts.sky.apply();
    for (const v of this.views_) v.sound(true);
    this.pack = this.rivals.slice(0, this.app.touchy ? 2 : 4).map(() => audio.engine(0.95 + Math.random() * 0.3, false));
    audio.music('race');
    this.app.showControls(!this.split, { world: false });
    this.resize();
    for (const v of this.views_) v.hud.banner(this.o.track.name, this.o.title || '', 1700, 'title');
  }

  resize() { for (const v of this.views_) { v.hud.resize(); v.hud.tm = null; } }

  action(name, player) {
    const v = this.views_.find((x) => x.player === player) || this.views_[0];
    if (name === 'camera') v.nextCamera(v.hud);
    else if (name === 'reset' && this.sim.state === 'run' && !v.c.finished) { this.sim.reset(v.c); v.rig.snap(); } else if (name === 'horn') audio.horn();
    else if (name === 'pause') this.app.pause();
    else return false;
    return true;
  }

  update(dt) {
    const { sim, fx } = this;
    this.t += dt;
    for (const v of this.views_) if (!v.c.finished) v.control(sim.path, v.car.proj.s, 1);
    if (sim.state === 'count') for (const v of this.views_) v.car.input.steer = 0;
    sim.update(dt);
    this._events();

    // The camera circles the grid, then drops in behind the car for the lights.
    for (const v of this.views_) {
      if (sim.state === 'count' && sim.count > 3.1) v.rig.orbit = { a: 2.5 + (4.4 - sim.count) * 0.55, r: 7.2, y: 1.7, fov: 46 };
      else if (v.c.finished) { v.fin = (v.fin || 0) + dt; v.rig.orbit = v.fin > 0.9 ? { a: 2.6 + v.fin * 0.28, r: 7.6, y: 2, fov: 46 } : null; } else if (v.rig.orbit) { v.rig.orbit = null; v.rig.snap(); }
      v.events(fx);
      v.draw(sim.alpha, dt, fx, { heightAt: (x, z) => this.ts.terrain.sample(x, z) });
      v.hud.frame++;
      v.hud.gauge(v.car);
      v.hud.race(sim, v.c, { trial: this.trial, best: this.trial ? save.bestTime(this.o.track.id, this.carId) : null });
      if (v.hud.frame % 2 === 0) v.hud.trackMap(sim.path, sim.cars, this.ghostModel?.root.visible ? this.ghostPose : null);
      const wrong = v.c.wrong > 1.2 && !v.c.finished;
      if (wrong !== !!v.wrong) { v.wrong = wrong; v.hud.taskHtml(wrong ? '<b class="warn">Wrong way</b>' : ''); }
    }
    const me = this.views_[0];
    for (const r of this.rivals) {
      r.c.car.pose(sim.alpha, r.pose);
      r.model.set(r.c.car, r.pose);
      r.c.car.hits = null;
      r.d = Math.hypot(r.pose.x - me.pose.x, r.pose.z - me.pose.z);
      if (r.d < 120) carEffects(r.c.car, r.model, r.pose, fx, 'r' + r.c.idx, dt);
      r.model.root.visible = this.split || r.d < 900;
    }
    if (this.pack?.length) {
      const near = this.rivals.slice().sort((a, b) => a.d - b.d);
      const rx = -Math.cos(me.pose.h), rz = Math.sin(me.pose.h);
      this.pack.forEach((e, i) => { const r = near[i]; if (e && r) e.update(r.c.car, r.d, ((r.pose.x - me.pose.x) * rx + (r.pose.z - me.pose.z) * rz) / 14); });
    }
    if (this.trial) this._trial(dt);
    fx.particles.update(dt, this.app.engine.h * (this.split ? 0.5 : 1));
    this._ending(dt);
  }

  _trial() {
    const { sim } = this, v = this.views_[0], c = v.c;
    if (sim.state !== 'count' && !c.finished) this.rec.add(sim.time - c.lapStart, c.car);
    if (!this.ghostModel) return;
    const on = this.ghost && sim.state !== 'count' && !c.finished;
    this.ghostModel.root.visible = !!on;
    if (!on) return;
    this.ghost.at(sim.time - c.lapStart, this.ghostPose);
    const gx = this.ghostPose, d = Math.hypot(gx.x - v.pose.x, gx.z - v.pose.z);
    const g = this.ghostCar, e = 1.5, b = sim.path.base;
    g.nx = (b(gx.x + e, gx.z) - b(gx.x - e, gx.z)) / (2 * e); g.nz = (b(gx.x, gx.z + e) - b(gx.x, gx.z - e)) / (2 * e);
    this.ghostModel.set(g, gx);
    this.ghostModel.shadow.visible = false;
    // Fade out when you sit right on top of it, so it never hides the road.
    this.ghostModel.ghostMat.opacity = d < 9 ? 0.05 + d * 0.022 : 0.26;
    this.ghostModel.root.visible = !gx.done;
    if (v.hud.frame % 12 === 0) {
      // Time gap: when was the ghost where we are now?
      const n = this.ghost.n, D = this.ghost.d;
      let bi = this.gi || 0, bd = Infinity;
      for (let i = Math.max(0, (this.gi || 0) - 15); i < Math.min(n, (this.gi || 0) + 60); i++) { const q = (D[i * 4] - v.pose.x) ** 2 + (D[i * 4 + 2] - v.pose.z) ** 2; if (q < bd) { bd = q; bi = i; } }
      this.gi = bi;
      const gap = sim.time - c.lapStart - bi / 10;
      v.hud.set('delta', `${gap > 0 ? '+' : '−'}${Math.abs(gap).toFixed(1)}`);
      v.hud.k.delta.className = `delta ${gap > 0 ? 'slow' : 'fast'}`;
    }
  }

  _events() {
    const { sim } = this, ev = sim.events.splice(0);
    for (const e of ev) {
      if (e.type === 'count') {
        if (e.n > 3) continue;
        audio.count(e.n);
        for (const v of this.views_) v.hud.banner(e.n ? String(e.n) : 'GO', '', e.n ? 850 : 900, e.n ? 'count' : 'count go');
      } else if (e.type === 'contact') {
        const v = this.views_.find((x) => x.c === e.a || x.c === e.b);
        if (v) { audio.crash(Math.min(1, e.power)); v.rig.kick(e.power * 0.8); this.app.input.rumble(v.player, e.power, 140); }
        if (e.power > 0.08) this.fx.particles.sparks(e.x, e.a.car.y, e.z, Math.round(3 + e.power * 14), e.a.car.vx, e.a.car.vz);
      } else {
        const v = this.views_.find((x) => x.c === e.c);
        if (!v) continue;
        if (e.type === 'reset') { v.rig.snap(); v.hud.toast('Back on the road'); }
        if (e.type === 'lap' && this.trial) this._trialLap(v, e);
        else if (e.type === 'lap' && !v.c.finished && e.lap < sim.laps) v.hud.banner(e.lap === sim.laps - 1 ? 'Final lap' : `Lap ${e.lap + 1}`, fmtTime(e.time) + (e.best && e.lap > 1 ? ' · your best' : ''), 1500);
        if (e.type === 'finish') this._finish(v, e);
      }
    }
  }

  _trialLap(v, e) {
    const id = this.o.track.id, old = save.bestTime(id, this.carId), enc = this.rec.encode();
    const better = save.setTime(id, this.carId, e.time, enc);
    this.newBest ||= better;
    this.rec.start();
    this.gi = 0;
    if (better) { audio.chime(true); this._loadGhost(); }
    v.hud.banner(fmtTime(e.time), better ? (old == null ? 'First time set. Now beat your ghost' : `New best by ${(old - e.time).toFixed(3)}`) : `${(e.time - old).toFixed(3)} off your best`, 2600, better ? 'good' : '');
  }

  _finish(v, e) {
    this.sim.autopilot(v.c);
    this.fx.particles.confetti(v.car.x, v.car.y + 1, v.car.z, this.app.touchy ? 50 : 90);
    if (!this.trial) { v.hud.banner(ordinal(e.pos), e.pos === 1 ? 'You win' : 'Finished', 0, e.pos === 1 ? 'fin win' : 'fin'); audio.chime(e.pos <= 3); }
    v.hud.el.classList.add('done');
  }

  _ending(dt) {
    if (this.over || this.sim.state !== 'done') return;
    this.endT += dt;
    if (this.endT < 3) return;
    this.over = true;
    for (const v of this.views_) v.hud.el.classList.add('gone');
    this.app.touch.hide();
    audio.quiet();
    this.o.onDone(this.sim.results(), this);
  }

  views(t) {
    const n = this.views_.length;
    return this.views_.map((v, i) => ({
      scene: this.scene, camera: v.rig.cam, x: 0, y: i / n, w: 1, h: 1 / n,
      before: () => { this.ts.update(t, v.rig.cam.position); this.ts.sky.follow(v.p, v.f); },
    }));
  }

  paused(on) { if (on) audio.quiet(); }

  dispose() {
    for (const v of this.views_ || []) { v.dispose(); v.hud.remove(); }
    for (const e of this.pack || []) e?.stop();
    for (const r of this.rivals || []) r.model.dispose();
    this.ghostModel?.dispose();
    if (this.scene) disposeScene(this.scene);
  }
}
