// The open world: drive the island, find things, take on challenges, start events.
import * as THREE from 'three';
import { World, MARK } from './world.js';
import * as W from './worlddef.js';
import { RoadGraph, RouteGuide } from './nav.js';
import { Traffic } from './traffic.js';
import { PlayerView } from './player.js';
import { Particles, Skids, Debris } from './fx.js';
import { Hud, showKmh, starRow } from './hud.js';
import { Challenges, driftRate, starsFor } from './challenges.js';
import { Car } from './car.js';
import { carSpec, REGIONS, EVENT, CHAMPS, STAR_CREDITS, XP } from './data.js';
import { TRACK } from './trackdefs.js';
import { STEP } from './racesim.js';
import { audio } from './audio.js';
import { save } from './save.js';
import { fmtInt, clamp, wrapAngle } from './util.js';

const TYPE_NAME = { race: 'Race', stage: 'Stage', champ: 'Championship', garage: 'Garage', trap: 'Speed trap', drift: 'Drift zone', avg: 'Average speed' };
export const typeName = (p) => (p.kind === 'dealer' ? 'Dealership' : p.kind === 'tuning' ? 'Tuning shop' : TYPE_NAME[p.type]);

/** Arrows painted along the GPS route ahead of the car. */
class RouteLine {
  constructor(scene, max = 46) {
    this.max = max;
    const g = (this.g = new THREE.BufferGeometry());
    this.pos = new THREE.BufferAttribute(new Float32Array(max * 18), 3).setUsage(THREE.DynamicDrawUsage);
    this.col = new THREE.BufferAttribute(new Float32Array(max * 24), 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.pos); g.setAttribute('color', this.col);
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -10, polygonOffsetUnits: -30 }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.visible = false;
    scene.add(this.mesh);
    this.c = new THREE.Color('#ff4b2b');
  }
  update(guide) {
    this.mesh.visible = !!guide && save.settings.routeLine;
    if (!this.mesh.visible) return;
    const { pts, cum, length } = guide.route, P = this.pos.array, C = this.col.array, gap = 6, w = 1.25;
    // Arrows sit at fixed distances along the route, so they do not swim as you drive.
    let n = 0, i = guide.i;
    for (let s = Math.ceil((guide.at + 7) / gap) * gap; n < this.max && s < length - 1; s += gap) {
      while (i < cum.length - 2 && cum[i + 1] < s) i++;
      const t = clamp((s - cum[i]) / Math.max(0.01, cum[i + 1] - cum[i]), 0, 1), a = pts[i], b = pts[i + 1] || a;
      const x = a[0] + (b[0] - a[0]) * t, z = a[2] + (b[2] - a[2]) * t;
      let fx = b[0] - a[0], fz = b[2] - a[2];
      const L = Math.hypot(fx, fz) || 1; fx /= L; fz /= L;
      const y = (q, r) => W.base(q, r) + 0.12, v = (f, l) => { const X = x + fx * f + fz * l, Z = z + fz * f - fx * l; return [X, y(X, Z), Z]; };
      const tip = v(1.5, 0), notch = v(0.35, 0), l0 = v(-0.4, w), l1 = v(-1.55, w), r0 = v(-0.4, -w), r1 = v(-1.55, -w);
      P.set([...tip, ...l0, ...l1, ...tip, ...l1, ...notch], n * 18);
      const al = 0.85 * clamp((s - guide.at - 5) / 12, 0, 1) * clamp((this.max - n) / 14, 0, 1);
      for (let k = 0; k < 6; k++) C.set([this.c.r, this.c.g, this.c.b, al], n * 24 + k * 4);
      n++;
      if (n >= this.max) break;
      P.set([...tip, ...r1, ...r0, ...tip, ...notch, ...r1], n * 18);
      for (let k = 0; k < 6; k++) C.set([this.c.r, this.c.g, this.c.b, al], n * 24 + k * 4);
      n++;
    }
    this.g.setDrawRange(0, n * 6);
    this.pos.needsUpdate = this.col.needsUpdate = true;
  }
}

export class WorldMode {
  constructor(app) {
    this.app = app; this.kind = 'world';
    // With automatic acceleration, a touch on the controls sets off again after stopping in a ring.
    document.addEventListener('pointerdown', (e) => { if (!e.target.closest?.('button')) this.parked = false; });
  }

  *load() {
    const { app } = this;
    this.world = new World(app.engine);
    for (const s of this.world.build()) yield s;
    this.scene = this.world.scene;
    const q = app.engine.q;
    this.fx = { particles: new Particles(this.scene, q.particles), skids: new Skids(this.scene, app.touchy ? 700 : 1400) };
    this.debris = new Debris(this.scene);
    this.graph = new RoadGraph(W.roads);
    this.world._junctions(this.graph);
    this.traffic = new Traffic(this.scene, this.graph, app.engine.level === 'low' ? 10 : app.engine.level === 'medium' ? 14 : 20);
    this.line = new RouteLine(this.scene);
    this.car = new Car(carSpec(save.d.current, save.car.upg));
    for (const i of save.d.boards) if (this.world.boards[i]) this.world.boards[i].gone = true;
    this.view = new PlayerView(app, this.scene, this.car, { color: save.car.color });
    this.ch = new Challenges();
    this.acc = 0; this.t = 0; this.saveT = 0;
    this.combo = 0; this.comboT = 0;
    this.region = '';
    const p = save.d.pos;
    // Only resume on a road or a forecourt: the map may have changed since the game was saved.
    if (p && isFinite(p.x) && (W.index.near(p.x, p.z).edge < 1 || W.padAt(p.x, p.z))) this._place(p.x, p.z, p.h);
    else this.placeAt(W.HQ, -95);
    this.traffic.update(0, this.car, true);
  }

  // --- moving the car ----------------------------------------------------------------------------
  _place(x, z, h, v = 0) {
    const near = W.index.near(x, z), y = this.world.height(x, z, near);
    this.car.place(x, y, z, h, v);
    this.car.road = {};
    if (near.road && near.edge < 0) this.safe = { road: near.road, s: near.s, h };
    this.view?.rig.snap();
    this.ch.prev = null;
  }
  /** Puts the car in the right-hand lane beside a place, `ds` metres along its road. */
  placeAt(place, ds = -18) {
    const path = W.ROAD[place.road].path;
    // Right-hand lane, driving towards the place.
    const p = path.point(place.s + ds, -path.hw * 0.42, {});
    this._place(p.x, p.z, p.h);
  }
  reset() {
    const s = this.safe;
    if (!s) return this.placeAt(W.HQ);
    const path = s.road.path, p0 = path.at(s.s, {}), fwd = Math.cos(wrapAngle(s.h - p0.h)) >= 0;
    const p = path.point(s.s, (fwd ? -1 : 1) * path.hw * 0.42, {});
    this._place(p.x, p.z, fwd ? p.h : wrapAngle(p.h + Math.PI));
    return undefined;
  }
  fastTravel(place) {
    this.traffic.hide();
    this.placeAt(place);
    this.setRoute(null);
    this.traffic.update(0, this.car, true);
    this.app.fade();
  }

  refreshCar() {
    this.car.setSpec(carSpec(save.d.current, save.car.upg));
    this.view.sound(false);
    this.view.dress(save.car.color);
    if (!this.asleep) this.view.sound(true);
  }

  // --- lifecycle ---------------------------------------------------------------------------------
  start() {
    this.asleep = false;
    this.world.sky.apply();
    this.scene.visible = true;
    this.hud = new Hud(this.app.hudRoot, { mode: 'world' });
    this.view.sound(true);
    audio.music('world');
    this.app.showControls(true, { world: true });
    this.view.rig.snap();
    this.ch.prev = null;
    this.promptId = null;
    this.parked = true;
    this.off = save.on((e) => this._progress(e));
    this._guide();
  }
  /** Off screen while a race runs. */
  sleep() {
    this.asleep = true;
    this.savePos();
    this.off?.(); this.off = null;
    this.hud?.remove(); this.hud = null;
    this.view.sound(false);
  }
  savePos() { const c = this.car; save.d.pos = { x: Math.round(c.x * 10) / 10, z: Math.round(c.z * 10) / 10, h: Math.round(c.h * 100) / 100 }; save.commit(); }
  resize() { this.hud?.resize(); }
  paused(on) { if (on) { audio.quiet(); this.savePos(); } }
  dispose() { this.sleep(); }

  _progress(e) {
    if (e.type === 'level') { this.hud.banner(`Level ${e.level}`, `+${fmtInt(e.credits)} credits`, 2600, 'good'); audio.chime(true); }
  }

  // --- guide for new players -----------------------------------------------------------------------
  _guide() {
    const g = save.d.guide, touch = this.app.touchy;
    if (g === 0) {
      this.setRoute(W.HQ);
      this.hud.banner('Welcome to Pune', 'Follow the arrows to Festival HQ', 4200, 'title');
      this.tip = touch ? (save.settings.autoGas ? 'Touch the screen to go. Steer on the left, brake and drift on the right.' : 'Steer on the left. Gas, brake and drift are on the right.') : 'Drive with WASD or the arrow keys. Space is the handbrake.';
    } else if (g === 1) {
      this.setRoute(W.placeById['ev-meadow']);
      this.tip = 'Your first race is at Meadow Park. Follow the arrows and drive into the ring.';
    } else if (g === 2) {
      save.d.guide = 3; save.commit();
      this.setRoute(W.placeById['ch-rookie']);
      this.tip = `The Rookie Cup is open. ${touch ? 'Tap the map button' : 'Press M'} to pick anywhere else to go.`;
    } else this.tip = null;
    this.tipT = g === 0 ? 15.5 : 11; // seconds; the first tip waits for the welcome banner to go
  }

  // --- GPS -----------------------------------------------------------------------------------------
  /** target: a place, or {x, z, name} for a pin dropped on the map. */
  setRoute(target) {
    this.guide = null; this.goal = target;
    if (target) this.lastGoal = target;
    if (!target) return false;
    return this._route();
  }
  _route() {
    const { car, goal } = this, a = W.index.near(car.x, car.z), here = a.road ? a : this._nearestRoad(car.x, car.z);
    let to;
    if (goal.road) to = this.graph.locate(W.ROAD[goal.road], goal.s);
    else { const b = this._nearestRoad(goal.x, goal.z); to = b && this.graph.locate(b.road, b.s); }
    const from = here && this.graph.locate(here.road, here.s);
    const r = from && to && this.graph.route(from, to, car.h);
    if (!r || !r.pts.length) { this.goal = null; return false; }
    this.guide = new RouteGuide(r);
    this.guide.name = goal.name; this.guide.place = goal;
    this.guide.update(car.x, car.z);
    this.offT = 0;
    return true;
  }
  _nearestRoad(x, z) {
    let b = null, bd = Infinity;
    for (const road of W.roads) for (let i = 0; i < road.path.n; i += 2) { const d = (road.path.X[i] - x) ** 2 + (road.path.Z[i] - z) ** 2; if (d < bd) { bd = d; b = { road, s: i * road.path.ds }; } }
    return b;
  }

  // --- input ---------------------------------------------------------------------------------------
  action(name) {
    if (name === 'camera') this.view.nextCamera(this.hud);
    else if (name === 'reset') { this.reset(); this.hud.toast('Back on the road'); } else if (name === 'horn') audio.horn();
    else if (name === 'map') this.app.openMap();
    else if (name === 'pause') this.app.pause();
    else if (name === 'enter') { if (!this.here) return false; this.enter(this.here); } else return false;
    return true;
  }
  enter(p) {
    audio.ui('ok');
    if (p === this.goal) this.setRoute(null);
    if (p.type === 'garage') {
      if (p.kind === 'hq' && save.d.guide === 0) { save.d.guide = 1; save.commit(); }
      this.app.openGarage(p);
    } else if (p.type === 'champ') this.app.openChamp(p.champ);
    else this.app.openEvent(p.event);
  }
  /** Called when a menu over the world closes. */
  resume() {
    this.world.sky.apply();
    this.view.sound(true);
    if (save.d.guide === 1 && this.goal?.id !== 'ev-meadow' && !this.guide) this._guide();
  }

  // --- frame ---------------------------------------------------------------------------------------
  update(dt) {
    const { car, world, hud, view, fx } = this;
    this.t += dt;
    const nr = car.road, along = nr?.road ? (Math.cos(wrapAngle(car.h - nr.road.path.at(nr.s, (this.o ||= {})).h)) >= 0 ? 1 : -1) : 1;
    view.control(nr?.road && nr.edge < 3 ? nr.road.path : null, nr?.s, along);
    if (this.parked && this.app.touch.active && save.settings.autoGas && !this.app.input.keys.size) { car.input.throttle = 0; car.input.brake = car.vf > 0.6 ? 0.85 : 0; }
    this.acc += Math.min(dt, 0.1);
    while (this.acc >= STEP) {
      this.acc -= STEP;
      car.step(STEP, world);
    }
    if (nr?.road && nr.edge < -0.5 && car.speed > 3) this.safe = { road: nr.road, s: nr.s, h: car.h };
    if (world.drowned(car)) { audio.burst(0.6, 900, { vol: 0.5, to: 200 }); this.reset(); hud.toast('Pulled out of the water'); this.app.fade(); }

    for (const h of this.traffic.update(dt, car)) {
      const p = clamp(h.power, 0, 1);
      audio.crash(p); view.rig.kick(p); this.app.input.rumble(0, p, 160);
      fx.particles.sparks(h.x, car.y, h.z, Math.round(4 + p * 12), car.vx, car.vz);
      this.combo = 0;
    }
    this._nearMiss(dt);
    for (const s of world.smashed.splice(0)) { this.debris.burst(s.x, s.y, s.z, car.vx, car.vz, 9, s.colors, 0.45); audio.smash(); view.rig.kick(0.25); }
    this._boards();
    this._challenges(dt);
    view.events(fx);
    view.draw(this.acc / STEP, dt, fx, { heightAt: (x, z) => world.height(x, z) });
    this.debris.update(dt);
    fx.particles.update(dt, this.app.engine.h);

    if (this.guide) {
      this.guide.update(car.x, car.z);
      if (Math.hypot(this.goal.x - car.x, this.goal.z - car.z) < (this.goal.r ? this.goal.r + 1 : 22) || (!this.goal.r && this.guide.left < 26)) { hud.toast(`Arrived: <b>${this.goal.name}</b>`); this.setRoute(null); } else if (this.guide.off > 40) { this.offT += dt; if (this.offT > 1.2) this._route(); } else this.offT = 0;
    }
    hud.frame++;
    if (hud.frame % 6 === 0) { this.line.update(this.guide); hud.turn(this.guide); this._around(); }
    hud.gauge(car);
    if (hud.frame % 2 === 0) hud.worldMap(car, view.pose.h, this.guide, this.traffic.cars);
    save.d.stats.distance += car.speed * dt;
    if (car.speed > save.d.stats.topSpeed) save.d.stats.topSpeed = car.speed;
    if ((this.saveT += dt) > 6) { this.saveT = 0; this.savePos(); }
    if (this.tip && (this.tipT -= dt) < 0) this.tip = null;
  }

  _around() {
    const { car, hud } = this;
    let here = null, bd = Infinity;
    for (const p of W.places) {
      const dx = Math.abs(p.x - car.x), dz = Math.abs(p.z - car.z);
      if (dx > 130 || dz > 130) continue;
      const d = Math.hypot(dx, dz);
      if (d < 120 && !save.isDiscovered(p.id)) {
        save.discover(p.id);
        hud.toast(`<span class="dot" style="--c:${MARK[p.type]}"></span>Discovered <b>${p.name}</b><i>${typeName(p)}</i>`);
        audio.chime();
      }
      if (p.r && d < p.r + 3.5 && d < bd) { bd = d; here = p; }
    }
    if (here && here !== this.here && bd < here.r + 1 && (car.speed < 26 || here === this.lastGoal)) this.parked = true;
    this.here = here;
    hud.prompt(here ? this._promptHtml(here) : null, () => here && this.enter(here));
    const reg = W.regionAt(car.x, car.z);
    if (reg !== this.region) { this.region = reg; }
    hud.status(REGIONS[reg].name);
    if (!this.ch.active) hud.taskHtml(this.tip && this.tipT < 11 ? `<p>${this.tip}</p>` : null);
  }

  _promptHtml(p) {
    const key = this.app.input.lastDevice === 'gamepad' ? 'X' : this.app.touch.active ? 'Tap' : 'Enter';
    let sub = typeName(p);
    if (p.event) { const e = EVENT[p.event], t = TRACK[e.track]; sub = `${t.stage ? `${(t.len / 1000).toFixed(1)} km stage` : `${e.laps} laps`} · ${e.field} cars · ${fmtInt(e.purse)} cr`; }
    if (p.champ) { const c = CHAMPS.find((q) => q.id === p.champ), l = save.champLock(p.champ); sub = l ? `Locked · ${l[0]}` : `${c.races.length} races · ${fmtInt(c.bonus)} cr bonus`; }
    return `<kbd>${key}</kbd><span><b>${p.name}</b><i>${sub}</i></span>`;
  }

  _nearMiss(dt) {
    const { car } = this, s = Math.sin(car.h), c = Math.cos(car.h);
    if ((this.comboT -= dt) < 0) this.combo = 0;
    if (car.speed < 17) return;
    for (const o of this.traffic.cars) {
      if (!o.on || o.near) continue;
      const dx = o.x - car.x, dz = o.z - car.z;
      if (Math.abs(dx) > 14 || Math.abs(dz) > 14) { o.f = null; continue; }
      const f = dx * s + dz * c, l = Math.abs(dx * c - dz * s), was = o.f;
      o.f = f;
      if (was == null || was < 0 || f > 0) continue;
      const rel = Math.hypot(car.vx - o.vx, car.vz - o.vz), gap = l - car.halfW - o.halfW;
      if (gap > 1.5 || gap < -0.3 || rel < 9) continue;
      o.near = true;
      setTimeout(() => { o.near = false; }, 4000);
      this.combo = Math.min(5, this.combo + 1); this.comboT = 7;
      save.d.stats.nearMisses++;
      save.addXP(XP.nearMiss * this.combo, 'near miss');
      this.hud.toast(`Near miss${this.combo > 1 ? ` ×${this.combo}` : ''} <b>+${XP.nearMiss * this.combo} XP</b>`, 'small');
      audio.whoosh();
    }
  }

  _boards() {
    const { car, world } = this;
    for (const b of world.boards) {
      if (b.gone || Math.abs(b.x - car.x) > 5 || Math.abs(b.z - car.z) > 5) continue;
      if (Math.hypot(b.x - car.x, b.z - car.z) > 1.5 + car.halfL) continue;
      b.gone = true;
      b.g.visible = false;
      this.debris.burst(b.x, b.y + 0.4, b.z, car.vx, car.vz, 26, ['#ffc83d', '#ffc83d', '#17191f', '#7b5a3b'], 0.7);
      audio.smash(); this.view.rig.kick(0.35);
      save.smash(b.i);
      this.hud.banner('Bonus board', `${save.d.boards.length} of ${world.boards.length} · +${XP.board} XP`, 1900, 'good');
    }
  }

  _challenges(dt) {
    const { hud, car, ch } = this;
    const show = (p, v) => (p.unit === 'points' ? fmtInt(v) : showKmh(v));
    for (const e of ch.update(dt, car)) {
      const p = e.place;
      if (e.type === 'start') { audio.ui('ok'); this.tip = null; continue; }
      if (e.type === 'cancel') { hud.taskHtml(null); hud.toast(`${p.name} abandoned`); continue; }
      hud.taskHtml(null);
      const best = save.d.best[p.id] || 0, fresh = save.setStars(p.id, e.stars, e.value), next = p.targets[e.stars];
      const note = fresh ? `+${fmtInt(fresh * STAR_CREDITS)} cr` : e.value > best && best ? 'New best' : next ? `Next star at ${show(p, next)}` : 'All stars earned';
      hud.banner(show(p, e.value), `${starRow(e.stars)} ${p.name} · ${note}`, 2600, fresh ? 'good' : '');
      if (fresh) audio.chime(true); else audio.ui(e.stars ? 'ok' : 'back');
    }
    const a = ch.active;
    if (a && hud.frame % 4 === 0) {
      const p = a.place, st = starsFor(p.targets, a.value), rate = p.type === 'drift' ? driftRate(car) : 0;
      hud.taskHtml(`<div class="ch ${rate ? 'hot' : ''}"><span>${a.t < 2.5 ? (p.type === 'drift' ? 'Hold a slide to score' : 'Keep your average up') : p.name}</span><b>${show(p, a.value)}</b>${starRow(st)}<span class="bar"><i style="width:${Math.round((a.done || 0) * 100)}%"></i></span></div>`);
    }
  }

  views(t) {
    const cam = this.view.rig.cam;
    return [{ scene: this.scene, camera: cam, before: () => { this.world.update(this.app.frameDt, t, cam.position); this.world.sky.follow(this.view.p, this.view.f); } }];
  }
}
