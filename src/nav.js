// Road graph: junctions, routes and turn instructions.
import { wrapAngle, lerp, clamp } from './util.js';

export class RoadGraph {
  constructor(roads) {
    this.roads = roads;
    this.nodes = [];
    this.cuts = roads.map(() => []); // per road: [{s, node}]
    this._junctions();
    this._edges();
  }

  _node(x, z) {
    for (const n of this.nodes) if (Math.hypot(n.x - x, n.z - z) < 16) return n;
    const n = { id: this.nodes.length, x, z, edges: [] };
    this.nodes.push(n);
    return n;
  }

  _junctions() {
    const size = 60, grid = new Map(), key = (a, b) => a * 5000 + b;
    this.roads.forEach((r, k) => {
      const p = r.path;
      for (let i = 0; i < (p.closed ? p.n : p.n - 1); i++) {
        const q = key(Math.floor(p.X[i] / size) + 500, Math.floor(p.Z[i] / size) + 500);
        if (!grid.has(q)) grid.set(q, []);
        grid.get(q).push([k, i]);
      }
    });
    const add = (k, s, node) => { if (!this.cuts[k].some((c) => c.node === node)) this.cuts[k].push({ s, node }); };
    const around = (x, z) => {
      const out = [], a = Math.floor(x / size) + 500, b = Math.floor(z / size) + 500;
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) out.push(...(grid.get(key(a + i, b + j)) || []));
      return out;
    };
    this.roads.forEach((r, k) => {
      const p = r.path;
      // Ends that touch another road.
      if (!p.closed) for (const i of [0, p.n - 1]) {
        const x = p.X[i], z = p.Z[i], node = this._node(x, z);
        add(k, i * p.ds, node);
        for (const [k2, j] of around(x, z)) {
          if (k2 === k) continue;
          const q = this.roads[k2].path;
          if (Math.hypot(q.X[j] - x, q.Z[j] - z) < q.ds * 1.2 && !this.cuts[k2].some((c) => c.node === node)) add(k2, j * q.ds, node);
        }
      }
      // Proper crossings.
      for (let i = 0; i < (p.closed ? p.n : p.n - 1); i++) {
        const i2 = p.wrapI(i + 1), ax = p.X[i], az = p.Z[i], bx = p.X[i2] - ax, bz = p.Z[i2] - az;
        for (const [k2, j] of around(ax, az)) {
          if (k2 <= k) continue;
          const q = this.roads[k2].path, j2 = q.wrapI(j + 1), cx = q.X[j], cz = q.Z[j], dx = q.X[j2] - cx, dz = q.Z[j2] - cz;
          const den = bx * dz - bz * dx;
          if (Math.abs(den) < 1e-9) continue;
          const t = ((cx - ax) * dz - (cz - az) * dx) / den, u = ((cx - ax) * bz - (cz - az) * bx) / den;
          if (t < 0 || t > 1 || u < 0 || u > 1) continue;
          const node = this._node(ax + bx * t, az + bz * t);
          add(k, (i + t) * p.ds, node);
          add(k2, (j + u) * q.ds, node);
        }
      }
    });
  }

  _edges() {
    this.edges = [];
    this.roads.forEach((r, k) => {
      const c = this.cuts[k].sort((a, b) => a.s - b.s), L = r.path.length;
      const add = (a, b, s0, s1) => {
        if (s1 - s0 < 1) return;
        const e = { id: this.edges.length, road: r, a: a.node, b: b.node, s0, s1, len: s1 - s0 };
        this.edges.push(e);
        a.node.edges.push(e);
        if (b.node !== a.node) b.node.edges.push(e);
      };
      for (let i = 0; i + 1 < c.length; i++) add(c[i], c[i + 1], c[i].s, c[i + 1].s);
      if (r.path.closed && c.length) add(c[c.length - 1], c[0], c[c.length - 1].s, c[0].s + L);
    });
    this.byRoad = new Map();
    for (const e of this.edges) { if (!this.byRoad.has(e.road)) this.byRoad.set(e.road, []); this.byRoad.get(e.road).push(e); }
  }

  /** The edge under a spot on a road, with s expressed inside [s0, s1]. */
  locate(road, s) {
    for (const e of this.byRoad.get(road) || []) {
      for (const t of [s, s + road.path.length]) if (t >= e.s0 - 0.5 && t <= e.s1 + 0.5) return { edge: e, s: clamp(t, e.s0, e.s1) };
    }
    return null;
  }

  /**
   * Quickest route between two spots on the network.
   * @param from {edge, s}, to {edge, s}
   * @returns {{pts:number[][], cum:number[], length:number, turns:{at:number, text:string, dir:number}[]}|null}
   */
  route(from, to, heading = null) {
    const speed = { highway: 1.5, coast: 1.25, lane: 1, street: 0.95, dirt: 0.62 };
    const cost = new Map(), prev = new Map(), open = [];
    const push = (n, c, p) => { if (c < (cost.get(n) ?? Infinity)) { cost.set(n, c); prev.set(n, p); open.push([c, n]); } };
    const f = speed[from.edge.road.kind], tf = speed[to.edge.road.kind];
    let penA = 0, penB = 0;
    if (heading != null) {
      // Prefer carrying on over an immediate U-turn.
      const h = from.edge.road.path.at(from.s, {}).h, along = Math.cos(wrapAngle(heading - h));
      if (along < -0.3) penB = 90; else if (along > 0.3) penA = 90;
    }
    let direct = Infinity;
    if (from.edge === to.edge) direct = Math.abs(to.s - from.s) / f + (to.s > from.s ? penB : penA);
    push(from.edge.a, (from.s - from.edge.s0) / f + penA, { edge: from.edge, start: true });
    push(from.edge.b, (from.edge.s1 - from.s) / f + penB, { edge: from.edge, start: true });
    const done = new Set();
    while (open.length) {
      let bi = 0;
      for (let i = 1; i < open.length; i++) if (open[i][0] < open[bi][0]) bi = i;
      const [c, n] = open.splice(bi, 1)[0];
      if (done.has(n)) continue;
      done.add(n);
      for (const e of n.edges) push(e.a === n ? e.b : e.a, c + e.len / speed[e.road.kind] + 4, { edge: e, node: n });
    }
    const viaA = (cost.get(to.edge.a) ?? Infinity) + (to.s - to.edge.s0) / tf, viaB = (cost.get(to.edge.b) ?? Infinity) + (to.edge.s1 - to.s) / tf;
    if (Math.min(viaA, viaB, direct) === Infinity) return null;
    const legs = []; // {edge, from s, to s}
    if (direct <= viaA && direct <= viaB) legs.push({ road: from.edge.road, a: from.s, b: to.s });
    else {
      let n = viaA <= viaB ? to.edge.a : to.edge.b;
      legs.push({ road: to.edge.road, a: viaA <= viaB ? to.edge.s0 : to.edge.s1, b: to.s });
      for (let guard = 0; guard < 500; guard++) {
        const p = prev.get(n);
        if (p.start) { legs.unshift({ road: p.edge.road, a: from.s, b: p.edge.a === n && !(p.edge.b === n && from.s > (p.edge.s0 + p.edge.s1) / 2) ? p.edge.s0 : p.edge.s1 }); break; }
        const fwd = p.edge.b === n;
        legs.unshift({ road: p.edge.road, a: fwd ? p.edge.s0 : p.edge.s1, b: fwd ? p.edge.s1 : p.edge.s0 });
        n = p.node;
      }
    }
    return this._line(legs);
  }

  _line(legs) {
    const pts = [], turns = [], cum = [];
    let len = 0, lastH = null, lastRoad = null;
    const put = (x, y, z) => {
      if (pts.length) { const q = pts[pts.length - 1], d = Math.hypot(x - q[0], z - q[2]); if (d < 0.5) return; len += d; }
      pts.push([x, y, z]);
      cum.push(len);
    };
    for (const g of legs) {
      const dir = Math.sign(g.b - g.a) || 1, L = Math.abs(g.b - g.a);
      if (L < 0.5) continue;
      const p0 = g.road.path.at(g.a + dir * Math.min(14, L * 0.5), {});
      const h0 = Math.atan2(p0.tx * dir, p0.tz * dir);
      if (lastH != null) {
        const d = wrapAngle(h0 - lastH);
        if (Math.abs(d) > 0.5) turns.push({ at: len, dir: Math.sign(d), sharp: Math.abs(d), road: g.road.name });
        else if (g.road !== lastRoad) turns.push({ at: len, dir: 0, sharp: 0, road: g.road.name });
      }
      const n = Math.max(1, Math.ceil(L / 8)), o = {};
      for (let i = 0; i <= n; i++) { g.road.path.at(lerp(g.a, g.b, i / n), o); put(o.x, o.y, o.z); }
      const p1 = g.road.path.at(g.b - dir * Math.min(14, L * 0.5), {});
      lastH = Math.atan2(p1.tx * dir, p1.tz * dir);
      lastRoad = g.road;
    }
    return { pts, cum, length: len, turns };
  }
}

/** Follows a route: where you are on it, what comes next, and whether you have left it. */
export class RouteGuide {
  constructor(route) { this.route = route; this.i = 0; this.at = 0; this.off = 0; }

  update(x, z) {
    const { pts, cum } = this.route;
    let best = Infinity, bi = this.i;
    for (let i = Math.max(0, this.i - 8); i < Math.min(pts.length, this.i + 40); i++) {
      const d = Math.hypot(pts[i][0] - x, pts[i][2] - z);
      if (d < best) { best = d; bi = i; }
    }
    this.i = bi;
    this.at = cum[bi];
    this.off = best;
    this.left = this.route.length - this.at;
    this.next = this.route.turns.find((t) => t.at > this.at + 4) || null;
    return this;
  }
}
