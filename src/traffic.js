// Ambient traffic: ordinary drivers who follow the road graph and get out of shape when you hit them.
import * as THREE from 'three';
import { roads, base, LIMIT } from './worlddef.js';
import { collideCars } from './crash.js';
import { bakedCar, bakedMaterial } from './carmodel.js';
import { Builder } from './geo.js';
import { CAR } from './data.js';
import { rng, wrapAngle, clamp, damp, lerp } from './util.js';

const COLORS = ['#c9ced1', '#f1efe8', '#3b4048', '#8c1c2b', '#2f5f8a', '#6d7f6a', '#b58a4a', '#1f2226'];

function boxVehicle(kind) {
  const b = new Builder(), dark = '#1b1e21', glass = '#141c22';
  const wheel = (x, z, r = 0.42) => { for (const s of [-1, 1]) { b.beam([s * (x - 0.26), r, z], [s * x, r, z], 0.01, dark); for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.2832, c = ((i + 1) / 12) * 6.2832, P = (t, q) => [s * q, r + Math.sin(t) * r, z + Math.cos(t) * r]; b.quad(P(a, x - 0.26), P(a, x), P(c, x), P(c, x - 0.26), dark); b.quad(P(c, x - 0.26), P(c, x), P(a, x), P(a, x - 0.26), dark); b.tri([s * x, r, z], P(a, x), P(c, x), '#6d747a'); b.tri([s * x, r, z], P(c, x), P(a, x), '#6d747a'); } } };
  if (kind === 'bus') {
    b.box(0, 0.4, 0, 2.5, 2.75, 10.4, '#e0a92e', { bottom: true, top: '#efe9da' }).box(0, 1.55, 0.1, 2.54, 1.0, 9.6, glass, { top: '#e0a92e' }).box(0, 1.3, 5.21, 2.2, 1.45, 0.04, glass).box(0, 1.6, -5.21, 2.0, 1.0, 0.04, glass);
    for (const s of [-1, 1]) { b.box(s * 0.95, 0.75, 5.22, 0.34, 0.2, 0.04, '#fffbe8'); b.box(s * 1.0, 0.8, -5.22, 0.26, 0.26, 0.04, '#c3190f'); }
    wheel(1.25, 3.2, 0.48); wheel(1.25, -3.1, 0.48);
  } else if (kind === 'truck') {
    b.box(0, 0.55, 2.7, 2.35, 2.25, 2.0, '#b4412f', { bottom: true }).box(0, 1.6, 3.72, 2.1, 0.95, 0.04, glass).box(0, 1.65, 2.95, 2.38, 0.8, 0.9, glass, { top: '#b4412f' }).box(0, 0.45, -0.8, 1.2, 0.35, 7.2, dark, { bottom: true });
    b.box(0, 0.95, -1.15, 2.45, 2.55, 5.6, '#eceae3', { bottom: true }).box(0, 1.7, -1.15, 2.48, 0.5, 5.4, '#2f7f86', { top: '#eceae3' });
    for (const s of [-1, 1]) { b.box(s * 0.85, 0.75, 3.72, 0.32, 0.2, 0.04, '#fffbe8'); b.box(s * 0.95, 0.65, -4.0, 0.3, 0.16, 0.06, '#c3190f'); }
    wheel(1.2, 2.7, 0.48); wheel(1.2, -2.6, 0.48);
  } else {
    b.box(0, 0.32, 0, 1.95, 0.95, 4.9, '#eef0ee', { bottom: true }).box(0, 1.27, -0.5, 1.85, 0.95, 3.8, '#eef0ee');
    b.quad([-0.92, 1.27, 1.95], [0.92, 1.27, 1.95], [0.85, 2.2, 1.35], [-0.85, 2.2, 1.35], glass).tri([0.925, 1.27, 1.95], [0.925, 1.27, 1.4], [0.925, 2.2, 1.38], glass).tri([-0.925, 1.27, 1.4], [-0.925, 1.27, 1.95], [-0.925, 2.2, 1.38], glass);
    b.box(0, 1.4, 0.75, 1.88, 0.62, 0.9, glass, { top: '#eef0ee' }).box(0, 1.4, -2.41, 1.5, 0.6, 0.04, glass);
    for (const s of [-1, 1]) { b.box(s * 0.72, 0.82, 2.46, 0.34, 0.2, 0.04, '#fffbe8'); b.box(s * 0.84, 0.9, -2.46, 0.18, 0.4, 0.04, '#c3190f'); }
    wheel(0.98, 1.55, 0.36); wheel(0.98, -1.5, 0.36);
  }
  const g = b.geometry();
  g.userData.shared = true;
  return g;
}

const KINDS = [
  ...['pocket', 'vento', 'bruiser', 'fox', 'strada', 'kanji'].map((id) => ({ id, len: CAR[id].len, wid: CAR[id].wid, mass: CAR[id].mass, v: 1 })),
  { box: 'van', len: 4.9, wid: 1.95, mass: 1900, v: 0.92 }, { box: 'bus', len: 10.4, wid: 2.5, mass: 9000, v: 0.78 }, { box: 'truck', len: 7.8, wid: 2.45, mass: 6500, v: 0.82 },
];

export class Traffic {
  constructor(scene, graph, count) {
    this.graph = graph;
    this.R = rng((Date.now() & 0xffff) + 1);
    this.cars = [];
    this.scene = scene;
    this.boxes = {};
    this.p = {}; this.o = {};
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(new THREE.BufferGeometry(), bakedMaterial());
      mesh.castShadow = true;
      mesh.visible = false;
      mesh.rotation.order = 'YXZ';
      scene.add(mesh);
      this.cars.push({ mesh, on: false, h: 0, x: 0, z: 0, y: 0, vx: 0, vz: 0, r: 0, spin: 0, wait: i * 0.12 });
    }
  }

  _dress(c) {
    const R = this.R, k = R() < 0.74 ? KINDS[R.int(0, 5)] : KINDS[R.int(6, 8)];
    c.kind = k;
    c.halfL = k.len / 2; c.halfW = k.wid / 2; c.mass = k.mass;
    c.inertia = (k.mass * (k.len ** 2 + k.wid ** 2)) / 12;
    c.mesh.geometry = k.box ? (this.boxes[k.box] ||= boxVehicle(k.box)) : bakedCar(CAR[k.id], R.pick(COLORS), { wheels: true, tails: true });
  }

  _spawn(c, player, first) {
    const R = this.R, g = this.graph;
    for (let tries = 0; tries < 14; tries++) {
      const e = R.pick(g.edges);
      if (e.road.kind === 'dirt' || (e.road.kind === 'lane' && R() < 0.4)) continue;
      const s = R.range(e.s0, e.s1), p = e.road.path.at(s, this.p), d = Math.hypot(p.x - player.x, p.z - player.z);
      if (d > 620 || d < (first ? 70 : 260)) continue;
      const dir = R() < 0.5 ? 1 : -1;
      if (this.cars.some((o) => o.on && Math.hypot(o.x - p.x, o.z - p.z) < 28)) continue;
      this._dress(c);
      Object.assign(c, { on: true, edge: e, s, dir, spin: 0, r: 0, hurt: 0, near: false, pick: R.range(0.86, 1.08) });
      const q = this._lane(c, 0);
      c.x = q.x; c.z = q.z; c.h = q.h; c.y = base(c.x, c.z);
      c.v = this._limit(c) * 0.9;
      c.vx = Math.sin(c.h) * c.v; c.vz = Math.cos(c.h) * c.v;
      c.mesh.visible = true;
      return;
    }
  }

  _limit(c) { return LIMIT[c.edge.road.kind] * c.kind.v * c.pick; }

  /** Target point in the right-hand lane, `ahead` metres further on (looks past the junction). */
  _lane(c, ahead) {
    let e = c.edge, dir = c.dir, s = c.s + dir * ahead;
    if (ahead && (s > e.s1 || s < e.s0)) {
      const over = s > e.s1 ? s - e.s1 : e.s0 - s;
      if (!c.next) c.next = this._turn(c);
      e = c.next.edge; dir = c.next.dir;
      s = clamp(dir > 0 ? e.s0 + over : e.s1 - over, e.s0, e.s1);
    }
    const r = e.road, lane = r.kind === 'highway' ? (c.kind.v < 0.9 ? 5.7 : 5.4) : r.path.hw * 0.48, p = r.path.point(s, -dir * lane, this.o);
    return { x: p.x, z: p.z, h: dir > 0 ? p.h : wrapAngle(p.h + Math.PI) };
  }

  _turn(c) {
    const node = c.dir > 0 ? c.edge.b : c.edge.a, opts = [];
    for (const e of node.edges) {
      if (e === c.edge && node.edges.length > 1) continue;
      if (e.road.kind === 'dirt') continue;
      if (e.a === node) opts.push({ edge: e, dir: 1, w: e.road === c.edge.road ? 3 : 1 });
      if (e.b === node) opts.push({ edge: e, dir: -1, w: e.road === c.edge.road ? 3 : 1 });
    }
    if (!opts.length) return { edge: c.edge, dir: -c.dir };
    let r = this.R() * opts.reduce((a, o) => a + o.w, 0);
    for (const o of opts) { r -= o.w; if (r <= 0) return o; }
    return opts[0];
  }

  /** @returns contacts with the player: [{power, x, z}] */
  update(dt, player, first = false) {
    const hits = [];
    for (const c of this.cars) {
      if (!c.on) { c.wait -= dt; if (first || c.wait <= 0) { c.wait = 0.5; this._spawn(c, player, first); } continue; }
      const dp = Math.hypot(c.x - player.x, c.z - player.z);
      if (dp > 760 || (c.hurt > 6 && dp > 90)) { c.on = false; c.mesh.visible = false; continue; }

      if (c.hurt > 0 && (c.spin > 0.02 || c.hurt < 1.6)) {
        // Knocked loose: slides to rest under friction.
        c.hurt += dt;
        const v = Math.hypot(c.vx, c.vz), k = Math.max(0, 1 - (7 * dt) / Math.max(0.1, v));
        c.vx *= k; c.vz *= k; c.r *= Math.exp(-1.6 * dt);
        c.spin = Math.max(0, c.spin - dt * 0.7);
        c.x += c.vx * dt; c.z += c.vz * dt; c.h = wrapAngle(c.h + c.r * dt);
        c.v = 0;
      } else {
        if (c.hurt) c.hurt += dt;
        const pr = c.edge.road.path;
        // Speed: the limit, corners ahead, junctions, and whoever is in front.
        let want = this._limit(c);
        for (const a of [12, 28, 45]) { const k = Math.abs(pr.K[pr.wrapI(Math.round((c.s + c.dir * a) / pr.ds))] || 0); if (k > 0.002) want = Math.min(want, Math.sqrt(3.6 / k) + a * 0.12); }
        const left = c.dir > 0 ? c.edge.s1 - c.s : c.s - c.edge.s0;
        if (left < 45 && c.next && c.next.edge.road !== c.edge.road) want = Math.min(want, 6.5 + left * 0.3);
        const fx = Math.sin(c.h), fz = Math.cos(c.h);
        const block = (o, len, vf) => { const dx = o.x - c.x, dz = o.z - c.z, f = dx * fx + dz * fz, l = Math.abs(dx * fz - dz * fx); if (f > 0 && f < 34 && l < 1.9) want = Math.min(want, Math.max(0, vf + (f - len - c.halfL - 4) * 0.55)); };
        block(player, player.halfL, Math.max(0, player.vx * fx + player.vz * fz));
        for (const o of this.cars) if (o !== c && o.on && Math.abs(o.x - c.x) < 36 && Math.abs(o.z - c.z) < 36 && Math.cos(o.h - c.h) > 0) block(o, o.halfL, Math.max(0, o.vx * fx + o.vz * fz));
        c.v += clamp(want - c.v, -9 * dt, 3.2 * dt);
        c.s += c.dir * c.v * dt;
        if (c.s > c.edge.s1 || c.s < c.edge.s0) {
          const n = c.next || this._turn(c), over = c.s > c.edge.s1 ? c.s - c.edge.s1 : c.edge.s0 - c.s;
          c.edge = n.edge; c.dir = n.dir; c.next = null;
          c.s = n.dir > 0 ? n.edge.s0 + over : n.edge.s1 - over;
        }
        const q = this._lane(c, 7), want2 = Math.atan2(q.x - c.x, q.z - c.z), gap = Math.hypot(q.x - c.x, q.z - c.z);
        c.h = wrapAngle(c.h + clamp(wrapAngle(want2 - c.h), -1.8 * dt, 1.8 * dt) * (c.v > 0.3 ? 1 : 0));
        // Pull towards the lane point so nobody drifts off their line.
        const v = c.v * clamp(gap / 7, 0.4, 1.5);
        c.vx = Math.sin(c.h) * v; c.vz = Math.cos(c.h) * v;
        c.x += c.vx * dt; c.z += c.vz * dt;
        if (gap > 26) { c.x = lerp(c.x, q.x, dt * 1.5); c.z = lerp(c.z, q.z, dt * 1.5); }
      }
      if (dp < 14 && player.y - c.y < 1.6) {
        const vx = player.vx, vz = player.vz, hit = collideCars(player, c);
        if (hit) {
          c.r = clamp(c.r, -1.7, 1.7); player.r = clamp(player.r, -1.8, 1.8);
          c.hurt = 0.01; c.near = true;
          c.spin = Math.max(c.spin, 0.25);
          if (hit.power > 0.02) hits.push({ ...hit, dv: Math.hypot(player.vx - vx, player.vz - vz) });
        }
      }
      const y = base(c.x, c.z), e = 1.5, s = Math.sin(c.h), k = Math.cos(c.h);
      c.y = damp(c.y, y, 20, dt);
      const g = (base(c.x + s * e, c.z + k * e) - base(c.x - s * e, c.z - k * e)) / (2 * e);
      c.mesh.position.set(c.x, y + 0.02 + c.edge.road.lift, c.z);
      c.mesh.rotation.set(-Math.atan(g), c.h, 0);
    }
    return hits;
  }

  hide() { for (const c of this.cars) { c.on = false; c.mesh.visible = false; } }
}
void roads;
