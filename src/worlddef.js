// The island: regions, rivers, roads and everything you can drive up to. No rendering here.
//
// Its coast is the outline of Pune district at 1:32, its rivers are the district's rivers, and the city
// fills the outline of the real one (see pune.js). x grows to the east, z to the south.
import { Path } from './path.js';
import { EVENTS, CHAMPS, TRAP_TARGETS, ZONE_TARGETS, DRIFT_TARGETS, REGIONS } from './data.js';
import { TRACK } from './trackdefs.js';
import * as PUNE from './pune.js';
import { noise2, fbm, smoothstep, clamp, lerp, rng } from './util.js';

export const HALF = 3264; // half the size of the square map
export const CELL = 12;

// --- shapes --------------------------------------------------------------------------------------

const GN = 273, GC = (HALF * 2) / (GN - 1); // 24 m grid
const pairs = (a) => Array.from({ length: a.length / 2 }, (_, i) => [a[i * 2], a[i * 2 + 1]]);

/** Signed distance to a closed outline on the grid, positive inside. */
function outlineGrid(outlines, reach = Infinity) {
  const D = new Float32Array(GN * GN).fill(reach === Infinity ? 1e9 : reach * reach), inside = new Uint8Array(GN * GN);
  for (const a of outlines) for (let i = 0; i < a.length; i += 2) {
    const n = (i + 2) % a.length, ax = a[i], az = a[i + 1], ex = a[n] - ax, ez = a[n + 1] - az, l2 = ex * ex + ez * ez || 1;
    const lim = (v) => clamp(Math.round((v + HALF) / GC), 0, GN - 1), R = reach === Infinity ? 1300 : reach;
    const i0 = lim(Math.min(ax, a[n]) - R), i1 = lim(Math.max(ax, a[n]) + R), j0 = lim(Math.min(az, a[n + 1]) - R), j1 = lim(Math.max(az, a[n + 1]) + R);
    for (let q = j0; q <= j1; q++) {
      const z = q * GC - HALF, k = q * GN;
      for (let p = i0; p <= i1; p++) {
        const x = p * GC - HALF, t = clamp(((x - ax) * ex + (z - az) * ez) / l2, 0, 1), dx = x - ax - ex * t, dz = z - az - ez * t, d = dx * dx + dz * dz;
        if (d < D[k + p]) D[k + p] = d;
      }
    }
    // Even-odd fill: flip everything to the right of this edge.
    const lo = Math.min(az, a[n + 1]), hi = Math.max(az, a[n + 1]);
    for (let q = Math.ceil((lo + HALF) / GC); q * GC - HALF < hi && q < GN; q++) {
      const z = q * GC - HALF, x = ax + (ex * (z - az)) / ez;
      for (let p = Math.max(0, Math.ceil((x + HALF) / GC)); p < GN; p++) inside[q * GN + p] ^= 1;
    }
  }
  for (let k = 0; k < D.length; k++) D[k] = Math.sqrt(Math.min(D[k], 1.7e6)) * (inside[k] ? 1 : -1);
  return D;
}
function blur(a, times) {
  for (let it = 0; it < times; it++) {
    const b = new Float32Array(a.length);
    for (let j = 0; j < GN; j++) for (let i = 0; i < GN; i++) {
      const l = i ? i - 1 : 0, r = i < GN - 1 ? i + 1 : i, u = j ? j - 1 : 0, d = j < GN - 1 ? j + 1 : j;
      b[j * GN + i] = (a[j * GN + i] * 4 + (a[j * GN + l] + a[j * GN + r] + a[u * GN + i] + a[d * GN + i]) * 2 + a[u * GN + l] + a[u * GN + r] + a[d * GN + l] + a[d * GN + r]) / 16;
    }
    a = b;
  }
  return a;
}
const bilinear = (g, x, z) => {
  const u = clamp((x + HALF) / GC, 0, GN - 1.001), v = clamp((z + HALF) / GC, 0, GN - 1.001), i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, k = j * GN + i;
  return (g[k] * (1 - a) + g[k + 1] * a) * (1 - b) + (g[k + GN] * (1 - a) + g[k + GN + 1] * a) * b;
};

const coastGrid = outlineGrid([PUNE.COAST]), coastSoft = blur(coastGrid, 5), cityGrid = outlineGrid([PUNE.CITY]);

/** Metres inland from the shore (negative at sea). */
export function inland(x, z) {
  let e = bilinear(coastGrid, x, z) + 5 * noise2(x / 31, z / 31 + 7);
  if (e < -60) for (const [ix, iz, r] of ISLETS) {
    const d = Math.hypot(x - ix, z - iz);
    if (d < r + 200) e = Math.max(e, r - d + 0.3 * r * noise2(x / 60, z / 60 + ix));
  }
  return e;
}
/** Small islands off the shore: x, z and radius. */
export const ISLETS = [[-2700, -2150, 120], [-2920, -1960, 70], [-300, -2850, 130], [640, -1720, 95], [1500, -700, 150], [1720, -520, 75], [2250, 300, 110], [300, 2650, 135], [-250, 2500, 70], [-2700, 1950, 140], [-2480, 2180, 75]];
/** Metres to the edge of the city: negative inside, positive outside. */
export const cityDist = (x, z) => -bilinear(cityGrid, x, z);

const SEEDS = [
  ['alpine', -1350, -2050, 1.0], ['alpine', -1950, -1500, 0.95], ['alpine', -700, -1750, 0.75], ['forest', -2450, -500, 1.0], ['forest', -2400, 500, 1.0], ['forest', -1900, 1350, 0.85],
  ['meadow', -300, 250, 1.0], ['meadow', -250, -900, 0.95], ['meadow', -500, 1300, 0.8], ['meadow', -1300, -500, 0.7], ['meadow', 100, -1700, 0.8],
  ['desert', 1300, 1250, 1.0], ['desert', 2300, 1900, 1.0], ['desert', 800, 750, 0.62],
];

/** The region at a spot. Borders wander so they do not look drawn with a ruler. */
export function regionAt(x, z) {
  const wx = x + 170 * noise2(x / 420 + 3, z / 420), wz = z + 170 * noise2(x / 420, z / 420 + 8);
  if (cityDist(x, z) < 45) return 'city';
  let best = Infinity, r = 'meadow';
  for (const [name, sx, sz, k] of SEEDS) {
    const d = Math.hypot(wx - sx, wz - sz) / k;
    if (d < best) { best = d; r = name; }
  }
  const edge = inland(x, z) + 60 * noise2(x / 260, z / 260);
  if (edge < (r === 'alpine' ? 70 : r === 'forest' ? 130 : r === 'desert' ? 150 : 260)) return 'coast';
  return r;
}

const REGION_IDS = Object.keys(REGIONS);
const WCELL = 48, WN = Math.ceil((HALF * 2) / WCELL) + 1;
let weights = null;
/** Soft region weights on a coarse grid, so ground height and colour blend across borders. */
function regionGrid() {
  const hard = new Uint8Array(WN * WN);
  for (let j = 0; j < WN; j++) for (let i = 0; i < WN; i++) hard[j * WN + i] = REGION_IDS.indexOf(regionAt(-HALF + i * WCELL, -HALF + j * WCELL));
  weights = REGION_IDS.map((_, r) => {
    let a = Float32Array.from(hard, (v) => (v === r ? 1 : 0));
    for (let it = 0; it < 2; it++) {
      const b = new Float32Array(a.length);
      for (let j = 0; j < WN; j++) for (let i = 0; i < WN; i++) {
        let s = 0, n = 0;
        for (let y = Math.max(0, j - 1); y <= Math.min(WN - 1, j + 1); y++) for (let x = Math.max(0, i - 1); x <= Math.min(WN - 1, i + 1); x++) { s += a[y * WN + x]; n++; }
        b[j * WN + i] = s / n;
      }
      a = b;
    }
    return a;
  });
}
/** Calls fn(region, weight) for each region that matters at a spot. */
export function blendRegions(x, z, fn) {
  if (!weights) regionGrid();
  const u = clamp((x + HALF) / WCELL, 0, WN - 1.001), v = clamp((z + HALF) / WCELL, 0, WN - 1.001), i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, k = j * WN + i;
  for (let r = 0; r < REGION_IDS.length; r++) {
    const w = weights[r], q = (w[k] * (1 - a) + w[k + 1] * a) * (1 - b) + (w[k + WN] * (1 - a) + w[k + WN + 1] * a) * b;
    if (q > 0.004) fn(REGION_IDS[r], q);
  }
}

const bump = (x, z, cx, cz, sx, sz) => Math.exp(-((x - cx) ** 2) / (2 * sx * sx) - (z - cz) ** 2 / (2 * sz * sz));

// --- rivers and lakes ------------------------------------------------------------------------------
//
// A river has a water level that only ever falls on its way down. The ground is drawn to that level on
// both sides, so rivers sit in shallow valleys and roads cross them on bridges a few metres up.

const hills = (x, z) => {
  let h = 17 + 10 * fbm(x / 900 + 1.7, z / 900 + 4.2, 2);
  h += 92 * bump(x, z, -1450, -1950, 430, 330) + 60 * bump(x, z, -2050, -1250, 300, 380) + 46 * bump(x, z, -2350, 150, 330, 900) + 38 * bump(x, z, -1900, 1500, 420, 330) + 22 * bump(x, z, 1500, 1300, 620, 330) + 20 * bump(x, z, -150, 1050, 420, 260);
  const c = cityDist(x, z);
  if (c < 460) h = lerp(13, h, smoothstep(30, 440, c));
  const e = bilinear(coastSoft, x, z);
  return lerp(3.6, h, smoothstep(20, 520, e) * 0.55 + smoothstep(60, 330, e) * 0.45);
};

const BANK = 3.4; // how far the ground beside the water stands above it
export const lakes = PUNE.LAKES.map((a) => ({ pts: pairs(a), level: 0 }));
const lakeGrids = lakes.map((l) => {
  // Each lake keeps its own small distance grid.
  const xs = l.pts.map((p) => p[0]), zs = l.pts.map((p) => p[1]), c = 8, x0 = Math.min(...xs) - 64, z0 = Math.min(...zs) - 64;
  const w = Math.ceil((Math.max(...xs) + 64 - x0) / c) + 1, h = Math.ceil((Math.max(...zs) + 64 - z0) / c) + 1, D = new Float32Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = x0 + i * c, z = z0 + j * c;
    let d = 1e9, odd = false;
    l.pts.forEach(([ax, az], k) => {
      const [bx, bz] = l.pts[(k + 1) % l.pts.length], ex = bx - ax, ez = bz - az, t = clamp(((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1), 0, 1);
      d = Math.min(d, (x - ax - ex * t) ** 2 + (z - az - ez * t) ** 2);
      if (az > z !== bz > z && x < (ex * (z - az)) / ez + ax) odd = !odd;
    });
    D[j * w + i] = Math.sqrt(d) * (odd ? -1 : 1);
  }
  return { x0, z0, x1: x0 + (w - 1) * c, z1: z0 + (h - 1) * c, w, c, D };
});
/** Distance to the shore of a lake: negative on the water. */
function lakeDist(k, x, z) {
  const g = lakeGrids[k];
  if (x <= g.x0 || z <= g.z0 || x >= g.x1 || z >= g.z1) return 64;
  const u = (x - g.x0) / g.c, v = (z - g.z0) / g.c, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, q = j * g.w + i, D = g.D;
  return (D[q] * (1 - a) + D[q + 1] * a) * (1 - b) + (D[q + g.w] * (1 - a) + D[q + g.w + 1] * a) * b;
}

export const rivers = PUNE.RIVERS.map((r, idx) => ({ id: r.name, name: r.name, into: r.into, idx, rank: 0, path: new Path(pairs(r.pts).map((p) => [...p, 0]), { width: r.hw * 2, step: 8, smooth: 3 }) }));
for (const r of rivers) {
  const p = r.path, n = p.n, L = (r.L = new Float64Array(n)), main = rivers.find((q) => q.name === r.into);
  let end = 0.08; // just clear of the sea
  if (main) { let bd = 1e9; for (let i = 0; i < main.path.n; i++) { const d = Math.hypot(main.path.X[i] - p.X[n - 1], main.path.Z[i] - p.Z[n - 1]); if (d < bd) { bd = d; end = main.L[i]; } } }
  for (let i = 0; i < n; i++) L[i] = Math.max(end, Math.min(i ? L[i - 1] : 1e9, hills(p.X[i], p.Z[i]) - BANK - 0.6));
  // A lake on the river is flat from end to end.
  lakes.forEach((l, k) => {
    let a = -1, b = -1;
    for (let i = 0; i < n; i++) if (lakeDist(k, p.X[i], p.Z[i]) < 4) { if (a < 0) a = i; b = i; }
    if (a >= 0 && !l.river) { l.river = r; l.level = L[b]; for (let i = a; i <= b; i++) L[i] = L[b]; }
  });
  for (let i = 1; i < n; i++) L[i] = Math.min(L[i], L[i - 1]);
  for (let i = 0; i < n; i++) L[i] = lerp(L[i], end, smoothstep(n - 14, n - 1, i));
}
for (const l of lakes) if (!l.river) l.level = Math.min(...l.pts.map((p) => hills(p[0], p[1]))) - BANK;

/** Rivers start as streams. */
const flow = (p, s) => p.hw * clamp(0.45 + s / 420, 0, 1);
export const riverWidth = (r, i) => flow(r.path, i * r.path.ds);

// The smooth surface every road lies on: hills, drawn down to the water. Kept on a grid and read back
// through a cubic spline, which is quick and has no creases.
const baseGrid = new Float32Array(GN * GN);
{
  const near = new Float32Array(GN * GN).fill(1e9), sum = new Float32Array(GN * GN), wt = new Float32Array(GN * GN), R = 300;
  const splat = (x, z, hw, level, weight) => {
    const i0 = Math.max(0, Math.ceil((x - R + HALF) / GC)), i1 = Math.min(GN - 1, Math.floor((x + R + HALF) / GC)), j0 = Math.max(0, Math.ceil((z - R + HALF) / GC)), j1 = Math.min(GN - 1, Math.floor((z + R + HALF) / GC));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const d = Math.max(0, Math.hypot(i * GC - HALF - x, j * GC - HALF - z) - hw), k = j * GN + i, w = weight / (d + 10) ** 4;
      if (d < near[k]) near[k] = d;
      sum[k] += w * level; wt[k] += w;
    }
  };
  for (const r of rivers) for (let i = 0; i < r.path.n; i += 2) splat(r.path.X[i], r.path.Z[i], r.path.hw, r.L[i], 1);
  for (const l of lakes) for (let i = 0; i < l.pts.length; i++) {
    const a = l.pts[i], b = l.pts[(i + 1) % l.pts.length], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 16);
    for (let k = 0; k < n; k++) splat(a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n, 0, l.level, 1);
  }
  for (let j = 0; j < GN; j++) for (let i = 0; i < GN; i++) {
    const k = j * GN + i, h = hills(i * GC - HALF, j * GC - HALF);
    baseGrid[k] = near[k] < R ? lerp(sum[k] / wt[k] + BANK, h, smoothstep(14, R - 20, near[k])) : h;
  }
  // No road may climb more than about 1 in 9: lower whatever stands too steeply over its neighbours.
  const a = GC * 0.105, b = a * Math.SQRT2, low = (k, q, c) => { if (baseGrid[q] + c < baseGrid[k]) baseGrid[k] = baseGrid[q] + c; };
  for (let it = 0; it < 2; it++) {
    for (let j = 1; j < GN; j++) for (let i = 1; i < GN - 1; i++) { const k = j * GN + i; low(k, k - 1, a); low(k, k - GN, a); low(k, k - GN - 1, b); low(k, k - GN + 1, b); }
    for (let j = GN - 2; j >= 0; j--) for (let i = GN - 2; i > 0; i--) { const k = j * GN + i; low(k, k + 1, a); low(k, k + GN, a); low(k, k + GN + 1, b); low(k, k + GN - 1, b); }
  }
}
/** Height of the surface every road lies on. */
export function base(x, z) {
  const u = clamp((x + HALF) / GC, 1, GN - 3), v = clamp((z + HALF) / GC, 1, GN - 3), i = Math.floor(u), j = Math.floor(v), t = u - i, s = v - j;
  const a = 1 - t, b = 1 - s, w0 = (a * a * a) / 6, w1 = (3 * t * t * t - 6 * t * t + 4) / 6, w3 = (t * t * t) / 6, w2 = 1 - w0 - w1 - w3;
  let k = (j - 1) * GN + i, h = 0;
  for (let q = 0; q < 4; q++, k += GN) {
    const m = q === 0 ? (b * b * b) / 6 : q === 1 ? (3 * s * s * s - 6 * s * s + 4) / 6 : q === 2 ? (3 * b * b * b - 6 * b * b + 4) / 6 : (s * s * s) / 6;
    h += m * (baseGrid[k - 1] * w0 + baseGrid[k] * w1 + baseGrid[k + 1] * w2 + baseGrid[k + 2] * w3);
  }
  return h;
}

// Capping the slopes can lower the ground beside a river, so let the water settle to it.
const settle = (level, x, z) => Math.max(0.08, Math.min(level, base(x, z) - 3.1));
for (const l of lakes) l.level = l.pts.reduce((v, p) => settle(v, p[0], p[1]), l.level);
for (const r of rivers) {
  const p = r.path, n = p.n, L = r.L, main = rivers.find((q) => q.name === r.into);
  for (let i = 0; i < n; i++) L[i] = Math.min(settle(L[i], p.X[i], p.Z[i]), i ? L[i - 1] : 1e9);
  lakes.forEach((l, k) => {
    if (l.river !== r) return;
    let a = -1, b = -1;
    for (let i = 0; i < n; i++) if (lakeDist(k, p.X[i], p.Z[i]) < 4) { if (a < 0) a = i; b = i; }
    l.level = Math.min(l.level, L[b]);
    for (let i = a; i <= b; i++) L[i] = l.level;
    for (let i = b + 1; i < n; i++) L[i] = Math.min(L[i], L[i - 1]);
  });
  if (!main) continue;
  let bd = 1e9, end = 0;
  for (let i = 0; i < main.path.n; i++) { const d = Math.hypot(main.path.X[i] - p.X[n - 1], main.path.Z[i] - p.Z[n - 1]); if (d < bd) { bd = d; end = main.L[i]; } }
  for (let i = 0; i < n; i++) L[i] = lerp(Math.max(L[i], end), end, smoothstep(n - 14, n - 1, i));
}

/** The nearest fresh water: `edge` metres from the bank (negative on the water) and its `level`. */
export function waterAt(x, z, out = {}) {
  out.edge = 1e3; out.level = 0; out.lake = false;
  const n = riverIndex.near(x, z, _rn);
  if (n.road) {
    const r = n.road, k = n.i;
    out.edge = n.dist - flow(r.path, n.s); out.level = r.L[k] + (r.L[Math.min(r.path.n - 1, k + 1)] - r.L[k]) * (n.s / r.path.ds - k);
  }
  for (let k = 0; k < lakes.length; k++) {
    const d = lakeDist(k, x, z);
    if (d < 40 && d < out.edge) { out.edge = d; out.level = lakes[k].level; out.lake = true; }
  }
  return out;
}
const _rn = {}, _w = {};

/*
 * kind     highway | coast | lane | street | dirt: how wide it is, and how it is used
 * top      snow | sand | cobble: what it is made of, where that is not the usual thing for its kind
 * snap     join the ends to the nearest point of another road
 */
const ROADS = [
  { id: 'ring', name: 'Ring Highway', kind: 'highway', closed: true, pts: [[-1240, -330, 260], [-880, -430, 240], [-560, -330, 220], [-330, -40, 240], [40, 90, 240], [330, 330, 240], [270, 690, 240], [-20, 930, 240], [-330, 940, 220], [-640, 1180, 240], [-1010, 1130, 220], [-1370, 1230, 230], [-1760, 1130, 230], [-1960, 820, 220], [-1880, 520, 200], [-2060, 230, 220], [-1960, -120, 220], [-1620, -210, 220]] },
  { id: 'coast', name: 'Coast Highway', kind: 'coast', closed: true, coast: true },
  // Highways out of the city, along the real ones.
  { id: 'nagar', name: 'Nagar Highway', kind: 'highway', snap: true, pts: [[-745, 150, 0], [-560, 20, 200], [-300, -90, 200], [20, -270, 220], [230, -500, 200], [500, -590, 0]] },
  { id: 'solapur', name: 'Solapur Highway', kind: 'highway', snap: true, pts: [[-775, 520, 0], [-540, 560, 220], [-180, 540, 260], [290, 610, 240], [640, 800, 240], [1000, 900, 220], [1330, 1130, 200], [1640, 1230, 180], [1760, 1480, 180], [2120, 1560, 200], [2420, 1800, 200], [2520, 2050, 0]] },
  { id: 'satara', name: 'Satara Highway', kind: 'highway', snap: true, pts: [[-1290, 850, 0], [-1270, 1080, 180], [-1150, 1330, 200], [-1000, 1600, 0]] },
  { id: 'nashik', name: 'Nashik Highway', kind: 'highway', snap: true, pts: [[-1090, 110, 0], [-1170, -120, 160], [-1210, -330, 200], [-1190, -640, 200], [-1030, -930, 200], [-1000, -1290, 220], [-860, -1600, 200], [-540, -1800, 180], [-360, -2010, 0]] },
  { id: 'mumbai', name: 'Mumbai Expressway', kind: 'highway', snap: true, pts: [[-1660, 270, 0], [-1800, 60, 160], [-1930, -190, 180], [-2230, -330, 180], [-2540, -290, 180], [-2800, -330, 0]] },
  // Country lanes.
  { id: 'horn', name: 'Horn Pass', kind: 'lane', top: 'snow', snap: true, pts: [[-990, -1420, 0], [-1170, -1510, 60], [-1190, -1640, 40], [-1420, -1620, 38], [-1450, -1720, 36], [-1220, -1780, 38], [-1240, -1890, 40], [-1500, -1870, 45], [-1580, -2000, 60], [-1440, -2110, 60], [-1500, -2300, 0]] },
  { id: 'bhima', name: 'Bhimashankar Road', kind: 'lane', snap: true, pts: [[-1190, -650, 0], [-1340, -800, 90], [-1430, -1010, 90], [-1640, -1090, 80], [-1730, -1330, 80], [-1960, -1380, 80], [-2060, -1250, 70], [-2220, -1310, 0]] },
  { id: 'junnar', name: 'Junnar Road', kind: 'lane', top: 'snow', snap: true, pts: [[-760, -1690, 0], [-890, -1880, 100], [-840, -2070, 90], [-1060, -2190, 90], [-1140, -2360, 0]] },
  { id: 'lonavala', name: 'Lonavala Road', kind: 'lane', snap: true, pts: [[-2060, -260, 0], [-2060, -470, 90], [-1890, -640, 90], [-2010, -840, 90], [-2220, -830, 80], [-2290, -1020, 80], [-2470, -960, 0]] },
  { id: 'mulshi', name: 'Mulshi Road', kind: 'lane', snap: true, pts: [[-1880, 480, 0], [-2080, 510, 90], [-2200, 400, 90], [-2330, 590, 90], [-2500, 720, 80], [-2690, 640, 0]] },
  { id: 'panshet', name: 'Panshet Road', kind: 'lane', snap: true, pts: [[-1960, 790, 0], [-2060, 1000, 100], [-2240, 1020, 90], [-2330, 1150, 80], [-2560, 1090, 0]] },
  { id: 'velhe', name: 'Velhe Road', kind: 'lane', snap: true, pts: [[-1640, 1160, 0], [-1690, 1390, 100], [-1920, 1330, 90], [-1990, 1480, 80], [-2200, 1420, 0]] },
  { id: 'bhor', name: 'Bhor Road', kind: 'lane', snap: true, pts: [[-1200, 1240, 0], [-1330, 1440, 110], [-1310, 1700, 100], [-1500, 1760, 90], [-1590, 1900, 90], [-1500, 2020, 0]] },
  { id: 'saswad', name: 'Saswad Road', kind: 'lane', snap: true, pts: [[-870, 740, 0], [-800, 910, 110], [-590, 960, 110], [-440, 1240, 110], [-150, 1180, 120], [90, 1360, 120], [350, 1250, 120], [560, 1380, 120], [830, 1330, 110], [1010, 1500, 110], [1350, 1390, 110], [1700, 1350, 0]] },
  { id: 'jejuri', name: 'Jejuri Road', kind: 'lane', snap: true, pts: [[-190, 1190, 0], [-260, 1400, 110], [-150, 1560, 110], [-200, 1760, 0]] },
  { id: 'baramati', name: 'Baramati Road', kind: 'lane', snap: true, pts: [[680, 820, 0], [760, 1050, 110], [650, 1210, 110], [720, 1530, 120], [600, 1750, 110], [680, 1950, 0]] },
  { id: 'indapur', name: 'Indapur Road', kind: 'lane', snap: true, pts: [[1090, 940, 0], [1190, 820, 100], [1410, 850, 100], [1560, 1010, 0]] },
  { id: 'dune', name: 'Dune Road', kind: 'lane', top: 'sand', snap: true, pts: [[1760, 1480, 0], [1610, 1640, 110], [1700, 1830, 100], [1560, 2050, 0]] },
  { id: 'shirur', name: 'Shirur Road', kind: 'lane', snap: true, pts: [[190, -450, 0], [130, -650, 110], [-90, -760, 110], [-60, -980, 100], [-300, -1100, 110], [-270, -1330, 100], [-500, -1450, 100], [-560, -1780, 0]] },
  { id: 'vel', name: 'Vel Valley Lane', kind: 'lane', snap: true, pts: [[-1180, -520, 0], [-960, -660, 120], [-700, -620, 120], [-560, -800, 110], [-280, -640, 120], [120, -660, 0]] },
  { id: 'chakan', name: 'Chakan Road', kind: 'lane', snap: true, pts: [[-1010, -1100, 0], [-800, -1010, 120], [-560, -1100, 110], [-290, -1130, 0]] },
  { id: 'vale', name: 'Vale Lane', kind: 'lane', snap: true, pts: [[-560, 550, 0], [-490, 380, 110], [-250, 290, 120], [-60, 300, 110], [20, 90, 0]] },
  { id: 'daund', name: 'Daund Road', kind: 'lane', snap: true, pts: [[320, 380, 0], [520, 330, 110], [680, 470, 110], [850, 440, 100], [980, 640, 100], [960, 890, 0]] },
  { id: 'mill', name: 'Mill Lane', kind: 'lane', snap: true, pts: [[230, -480, 0], [330, -290, 110], [240, -110, 110], [420, 60, 110], [360, 330, 0]] },
  // Dirt.
  { id: 'logging', name: 'Logging Trail', kind: 'dirt', snap: true, pts: [[-2000, 380, 0], [-2160, 250, 70], [-2330, 330, 70], [-2420, 160, 60], [-2300, 20, 60], [-2390, -130, 60], [-2330, -320, 0]] },
  { id: 'bear', name: 'Bear Trail', kind: 'dirt', snap: true, pts: [[-1900, -640, 0], [-1700, -720, 60], [-1610, -560, 60], [-1440, -640, 60], [-1390, -470, 60], [-1220, -480, 0]] },
  { id: 'marmot', name: 'Marmot Trail', kind: 'dirt', top: 'snow', snap: true, pts: [[-1740, -1350, 0], [-1630, -1480, 60], [-1780, -1620, 60], [-1700, -1790, 60], [-1880, -1880, 60], [-1840, -2060, 0]] },
  { id: 'dust', name: 'Dust Trail', kind: 'dirt', snap: true, pts: [[720, 1500, 0], [900, 1660, 80], [1100, 1610, 80], [1260, 1770, 80], [1450, 1690, 70], [1680, 1750, 0]] },
  { id: 'salt', name: 'Salt Flat Trail', kind: 'dirt', top: 'sand', snap: true, pts: [[2130, 1560, 0], [2060, 1760, 70], [2180, 1900, 70], [2090, 2150, 0]] },
  { id: 'hedge', name: 'Hedge Trail', kind: 'dirt', snap: true, pts: [[-790, -640, 0], [-820, -820, 70], [-700, -900, 60], [-680, -1060, 0]] },
  { id: 'heath', name: 'Heath Trail', kind: 'dirt', snap: true, pts: [[-150, 940, 0], [-60, 1080, 80], [130, 1080, 70], [220, 1300, 0]] },
  { id: 'tamhini', name: 'Tamhini Trail', kind: 'dirt', snap: true, pts: [[-2280, -1010, 0], [-2200, -1110, 60], [-2090, -1050, 60], [-1990, -1160, 60], [-2030, -1290, 0]] },
  { id: 'sahyadri', name: 'Western Ghat Trail', kind: 'dirt', snap: true, pts: [[-2480, 720, 0], [-2430, 850, 60], [-2530, 950, 60], [-2390, 1040, 60], [-2360, 1140, 0]] },
  { id: 'rajgad', name: 'Rajgad Trail', kind: 'dirt', snap: true, pts: [[-1830, 1680, 0], [-1740, 1620, 60], [-1650, 1730, 60], [-1560, 1630, 60], [-1460, 1720, 60], [-1400, 1640, 50], [-1320, 1660, 0]] },
  { id: 'purandar', name: 'Purandar Trail', kind: 'dirt', snap: true, pts: [[-1090, 1440, 0], [-930, 1370, 70], [-800, 1490, 70], [-640, 1400, 70], [-500, 1530, 70], [-340, 1450, 70], [-220, 1490, 0]] },
  { id: 'mesa', name: 'Mesa Trail', kind: 'dirt', top: 'sand', snap: true, pts: [[1000, 910, 0], [930, 1050, 60], [1070, 1170, 60], [980, 1320, 60], [1010, 1490, 0]] },
];

/** What the wheels feel on each kind of road top; anything else is asphalt. */
const TOP_SURFACE = { dirt: 'dirt', snow: 'packed', sand: 'hardsand', cobble: 'cobble' };

export const WIDTH = { highway: 16, coast: 11, lane: 8.5, street: 13, dirt: 7.5 };
export const LIMIT = { highway: 28, coast: 23, lane: 17, street: 13, dirt: 11 }; // traffic speed, m/s
const RANK = { highway: 4, coast: 3, street: 2, lane: 1, dirt: 0 };

function nearestOn(roads, x, z, skip) {
  let best = null, bd = Infinity;
  for (const r of roads) {
    if (r === skip) continue;
    const p = r.path;
    for (let i = 0; i < p.n; i++) {
      const d = (p.X[i] - x) ** 2 + (p.Z[i] - z) ** 2;
      if (d < bd) { bd = d; best = [p.X[i], p.Z[i]]; }
    }
  }
  return best;
}

function buildRoads() {
  const roads = [];
  const add = (def, pts) => {
    const path = new Path(pts, { closed: !!def.closed, width: WIDTH[def.kind], step: 6, smooth: def.kind === 'street' ? 1 : 6 });
    path.base = base;
    path.setElevation(base);
    const top = def.top || def.kind, lift = 0.02 + RANK[def.kind] * 0.012; // better roads are drawn over lesser ones
    roads.push({ id: def.id, name: def.name, kind: def.kind, top, surface: TOP_SURFACE[top] || 'asphalt', path, rank: RANK[def.kind], lift, idx: roads.length });
  };
  for (const def of ROADS) if (!def.snap) add(def, def.coast ? pairs(PUNE.COAST_ROAD).map((p) => [...p, 170]) : def.pts);
  PUNE.STREETS.forEach(([name, closed, pts], i) => add({ id: 'st' + i, name, kind: 'street', closed, top: name.endsWith(' Lane') ? 'cobble' : undefined }, pairs(pts).map((p) => [...p, 0])));
  for (const def of ROADS) {
    if (!def.snap) continue;
    const pts = def.pts.map((p) => p.slice());
    for (const e of [0, pts.length - 1]) { const q = nearestOn(roads, pts[e][0], pts[e][1]); pts[e] = [q[0], q[1], 0]; }
    add(def, pts);
  }
  return roads;
}

/** Quick lookup of the road under or near a point. */
class RoadIndex {
  constructor(roads) {
    this.roads = roads;
    this.size = 48;
    this.map = new Map();
    roads.forEach((r, k) => {
      const p = r.path;
      for (let i = 0; i < (p.closed ? p.n : p.n - 1); i++) {
        const key = this._key(Math.floor(p.X[i] / this.size), Math.floor(p.Z[i] / this.size));
        if (!this.map.has(key)) this.map.set(key, []);
        this.map.get(key).push(k * 65536 + i);
      }
    });
  }
  _key(a, b) { return (a + 2048) * 4096 + b + 2048; }

  /** Nearest road within about 45 m, preferring the one whose edge is closest. */
  near(x, z, out = {}) {
    const a = Math.floor(x / this.size), b = Math.floor(z / this.size);
    let best = Infinity;
    out.road = null;
    for (let i = a - 1; i <= a + 1; i++) for (let j = b - 1; j <= b + 1; j++) {
      const l = this.map.get(this._key(i, j));
      if (!l) continue;
      for (const v of l) {
        const r = this.roads[Math.floor(v / 65536)], k = v % 65536, p = r.path, n = p.wrapI(k + 1);
        const dx = p.X[n] - p.X[k], dz = p.Z[n] - p.Z[k], px = x - p.X[k], pz = z - p.Z[k];
        const t = clamp((px * dx + pz * dz) / (dx * dx + dz * dz || 1), 0, 1), ex = px - dx * t, ez = pz - dz * t;
        const d = Math.hypot(ex, ez), edge = d - p.hw - r.rank * 0.01;
        if (edge < best) {
          best = edge;
          out.road = r; out.i = k; out.s = (k + t) * p.ds; out.dist = d; out.edge = d - p.hw;
          out.lat = ex * p.TZ[k] - ez * p.TX[k];
        }
      }
    }
    return out;
  }
}

const riverIndex = new RoadIndex(rivers);

/** The city's blocks and where they are. */
export const lots = PUNE.LOTS.map(([green, a]) => ({ green: !!green, pts: pairs(a) }));
const lotMap = new Map();
for (const l of lots) {
  const xs = l.pts.map((p) => p[0]), zs = l.pts.map((p) => p[1]);
  l.x0 = Math.min(...xs); l.x1 = Math.max(...xs); l.z0 = Math.min(...zs); l.z1 = Math.max(...zs);
  l.x = (l.x0 + l.x1) / 2; l.z = (l.z0 + l.z1) / 2;
  for (let i = Math.floor(l.x0 / 64); i <= Math.floor(l.x1 / 64); i++) for (let j = Math.floor(l.z0 / 64); j <= Math.floor(l.z1 / 64); j++) { const k = i * 4096 + j; if (!lotMap.has(k)) lotMap.set(k, []); lotMap.get(k).push(l); }
}
/** The city block at a spot, if any. */
export function lotAt(x, z) {
  const list = lotMap.get(Math.floor(x / 64) * 4096 + Math.floor(z / 64));
  if (list) for (const l of list) {
    if (x < l.x0 || x > l.x1 || z < l.z0 || z > l.z1) continue;
    let odd = false;
    for (let i = 0, j = l.pts.length - 1; i < l.pts.length; j = i++) { const a = l.pts[i], b = l.pts[j]; if (a[1] > z !== b[1] > z && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) odd = !odd; }
    if (odd) return l;
  }
  return null;
}
export const buildings = PUNE.BUILDINGS;

export const roads = buildRoads();
export const ROAD = Object.fromEntries(roads.map((r) => [r.id, r]));
export const index = new RoadIndex(roads);

/** A fountain in the roomiest spot of each park, with paths out to the pavement. */
export const parks = lots.filter((l) => l.green).map((l) => {
  const side = (i) => [l.pts[i], l.pts[(i + 1) % l.pts.length]];
  const near = (x, z, i) => {
    const [a, b] = side(i), dx = b[0] - a[0], dz = b[1] - a[1], t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1), 0, 1);
    return [a[0] + dx * t, a[1] + dz * t];
  };
  const room = (x, z) => l.pts.reduce((m, _, i) => { const q = near(x, z, i); return Math.min(m, Math.hypot(q[0] - x, q[1] - z)); }, 1e9);
  let best = [l.x, l.z, 0];
  for (let x = l.x0; x < l.x1; x += 3) for (let z = l.z0; z < l.z1; z += 3) if (lotAt(x, z) === l) { const d = room(x, z); if (d > best[2]) best = [x, z, d]; }
  const [x, z, space] = best, r = Math.min(8, space * 0.4), paths = [];
  for (let k = 0; k < 5; k++) {
    // Walk outwards until either side of the path reaches the kerb.
    const a = 0.5 + k * 1.2566, c = Math.cos(a), s = Math.sin(a);
    let d = r;
    const inside = (d) => [-1.6, 1.6].every((w) => { const px = x + c * d - s * w, pz = z + s * d + c * w; return lotAt(px, pz) === l && index.near(px, pz).edge > 0.2; });
    while (d < 90 && inside(d)) d += 1;
    if (d > r + 5) paths.push([x + c * (r + 1), z + s * (r + 1), x + c * (d - 1.2), z + s * (d - 1.2)]);
  }
  return { x, z, r, paths };
});
/** Is there a fountain or a path here? */
export const parkPaved = (x, z, m = 0) => parks.some((p) => Math.hypot(x - p.x, z - p.z) < p.r + 3 + m || p.paths.some(([ax, az, bx, bz]) => {
  const dx = bx - ax, dz = bz - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
  return Math.hypot(ax + dx * t - x, az + dz * t - z) < 1.6 + m;
}));

/** Stretches of road that cross water, as [first, last] sample. */
for (const r of roads) {
  const p = r.path, wet = Array.from({ length: p.n }, (_, i) => waterAt(p.X[i], p.Z[i], _w).edge < p.hw + 9);
  r.bridges = [];
  r.onBridge = new Uint8Array(p.n);
  for (let i = 0, a = -1; i <= p.n; i++) {
    if (i < p.n && wet[i]) { if (a < 0) a = i; } else if (a >= 0) { r.bridges.push([Math.max(0, a - 1), Math.min(p.n - 1, i)]); a = -1; }
  }
  for (const [a, b] of r.bridges) r.onBridge.fill(1, a, b + 1);
}

// --- places --------------------------------------------------------------------------------------

const used = [];
/** Finds a clear roadside spot near (x, z), away from junctions and other places. */
function roadside(x, z, { kinds = ['highway', 'coast', 'lane'], clear = 70, side = 1, out = 0, junction = 45, straight = 0.006 } = {}) {
  let best = null, score = Infinity;
  for (const r of roads) {
    if (!kinds.includes(r.kind)) continue;
    const p = r.path;
    for (let i = p.closed ? 0 : 10; i < (p.closed ? p.n : p.n - 10); i += 2) {
      const d = Math.hypot(p.X[i] - x, p.Z[i] - z);
      if (d > 700 || d >= score || Math.abs(p.K[i]) > straight) continue;
      if (used.some((u) => Math.hypot(u[0] - p.X[i], u[1] - p.Z[i]) < clear)) continue;
      if (nearJunction(r, i, junction)) continue;
      const lat = -side * (p.hw + out), px = p.X[i] + p.TZ[i] * lat, pz = p.Z[i] - p.TX[i] * lat;
      if (out && index.near(px, pz).edge < out - 2) continue;
      if (waterAt(p.X[i], p.Z[i], _w).edge < 34 + out || inland(px, pz) < 45) continue;
      score = d;
      best = { road: r, i, s: i * p.ds, x: px, z: pz, h: Math.atan2(p.TX[i], p.TZ[i]), rx: p.X[i], rz: p.Z[i] };
    }
  }
  if (!best) throw new Error(`No roadside spot near ${x}, ${z}`);
  used.push([best.rx, best.rz]);
  return best;
}
function nearJunction(road, i, dist) {
  const p = road.path;
  for (const r of roads) {
    if (r === road) continue;
    const q = r.path;
    for (let j = 0; j < q.n; j += 3) if (Math.abs(q.X[j] - p.X[i]) < dist && Math.abs(q.Z[j] - p.Z[i]) < dist) return true;
  }
  return false;
}

export const places = [];
const place = (o) => { places.push(o); return o; };

// Garages. `door` is where you stop the car.
const garage = (id, name, kind, x, z, opt = {}) => {
  const g = roadside(x, z, { out: 16, clear: 110, kinds: ['lane', 'highway'], ...opt });
  return place({ id, name, type: 'garage', kind, x: g.x, z: g.z, h: g.h, road: g.road.id, s: g.s, rx: g.rx, rz: g.rz, r: 9 });
};
export const HQ = garage('hq', 'Festival HQ', 'hq', -470, 500);
export const DEALER = garage('dealer', 'Peacock Motors', 'dealer', -1190, -250, { kinds: ['highway'] });
garage('tune1', 'Piston Broke Tuning', 'tuning', 40, 100, { kinds: ['highway'] });
garage('tune2', 'Pinewood Performance', 'tuning', -1960, 700, { kinds: ['highway'] });

for (const c of CHAMPS) {
  const g = roadside(c.near[0], c.near[1], { out: 7, clear: 110 });
  place({ id: 'ch-' + c.id, name: c.name, type: 'champ', champ: c.id, x: g.x, z: g.z, h: g.h, road: g.road.id, s: g.s, rx: g.rx, rz: g.rz, r: 8 });
}
for (const e of EVENTS) {
  const t = TRACK[e.track], g = roadside(e.near[0], e.near[1], { out: 6, clear: 110, kinds: e.id === 'neon' ? ['street'] : ['highway', 'coast', 'lane'], junction: e.id === 'neon' ? 30 : 45 });
  place({ id: 'ev-' + e.id, name: t.name, type: t.stage ? 'stage' : 'race', event: e.id, x: g.x, z: g.z, h: g.h, road: g.road.id, s: g.s, rx: g.rx, rz: g.rz, r: 7.5 });
}

// Skill challenges are placed by measuring the roads: traps on the straightest pieces, drift zones on
// the twistiest, average-speed zones on long fast stretches.
function windows(kinds, len, score) {
  const out = [];
  for (const r of roads) {
    if (!kinds.includes(r.kind)) continue;
    const p = r.path, n = Math.round(len / p.ds);
    for (let i = p.closed ? 0 : 8; i < (p.closed ? p.n : p.n - n - 8); i += 6) out.push({ road: r, i, n, v: score(p, i, n) });
  }
  return out.sort((a, b) => b.v - a.v);
}
const midOf = (w) => { const p = w.road.path, m = p.wrapI(w.i + (w.n >> 1)); return [p.X[m], p.Z[m]]; };
const turn = (p, i, n) => { let s = 0; for (let k = 0; k < n; k++) s += Math.abs(p.K[p.wrapI(i + k)]) * p.ds; return s; };
function choose(list, count, apart, perRoad = 99) {
  const got = [], by = {};
  for (const w of list) {
    if (got.length === count) break;
    const [x, z] = midOf(w);
    if ((by[w.road.id] || 0) >= perRoad || got.some((g) => Math.hypot(g.x - x, g.z - z) < apart)) continue;
    by[w.road.id] = (by[w.road.id] || 0) + 1;
    got.push({ ...w, x, z });
  }
  return got;
}
const TRAP_NAMES = ['Long Mile', 'Ghat Blast', 'Needle Eye', 'Sprinter', 'Red Line', 'Sea Breeze', 'Low Pass', 'Flat Out', 'Arrow', 'Last Gasp'];
const regionName = (x, z) => REGIONS[regionAt(x, z)].name;
[['highway', 4, 1500], ['coast', 3, 2000], ['lane', 2, 1500], ['street', 1, 100]].flatMap(([k, n, apart]) => choose(windows([k], 260, (p, i, m) => -turn(p, i, m) + 0.0001 * ((i * 37) % 11)), n, apart, k === 'lane' ? 1 : 99))
  .forEach((w, i) => {
    const p = w.road.path, j = p.wrapI(w.i + (w.n >> 1));
    place({ id: 'trap' + i, name: TRAP_NAMES[i], type: 'trap', x: p.X[j], z: p.Z[j], h: Math.atan2(p.TX[j], p.TZ[j]), road: w.road.id, s: j * p.ds, targets: TRAP_TARGETS[w.road.kind].map((v) => (w.road.surface === 'asphalt' ? v : Math.round(v * 0.17) * 5)), unit: 'speed', area: regionName(w.x, w.z) });
  });
const zone = (type, id, name, w, targets, unit) => {
  const p = w.road.path, e = p.wrapI(w.i + w.n);
  place({ id, name, type, x: p.X[p.wrapI(w.i)], z: p.Z[p.wrapI(w.i)], x2: p.X[e], z2: p.Z[e], h: Math.atan2(p.TX[w.i], p.TZ[w.i]), road: w.road.id, s: w.i * p.ds, len: w.n * p.ds, targets, unit, area: regionName(w.x, w.z) });
};
const DRIFT_NAMES = ['Horn Hairpins', 'Snake Bend', 'Cobra Curl', 'Ghat Twist', 'Timber Sweep', 'Monsoon Slide', 'Dune Drift'];
choose(windows(['lane'], 330, turn), 7, 380, 2).forEach((w, i) => zone('drift', 'drift' + i, DRIFT_NAMES[i], w, DRIFT_TARGETS, 'points'));
const AVG_NAMES = ['Ring Run', 'Coast Run', 'Northern Run', 'Shoreline Run'];
[['highway', 2, 1600], ['coast', 2, 2200]].flatMap(([k, n, apart]) => choose(windows([k], 1150, (p, i, m) => -Math.abs(turn(p, i, m) - 0.6)), n, apart).map((w) => [k, w]))
  .forEach(([k, w], i) => zone('avg', 'avg' + i, AVG_NAMES[i], w, ZONE_TARGETS[k], 'speed'));

export const placeById = Object.fromEntries(places.map((p) => [p.id, p]));

/** 40 breakable boards, hidden a little way off the roads. */
export const boards = (() => {
  const R = rng(4242), out = [];
  const pool = roads.filter((r) => r.kind !== 'street');
  let guard = 0;
  while (out.length < 40 && guard++ < 20000) {
    const inCity = out.length >= 34;
    let x, z, h;
    if (inCity) {
      const r = R.pick(roads.filter((q) => q.kind === 'street' && q.path.n > 40)), p = r.path, i = R.int(12, p.n - 12);
      const lat = (R() < 0.5 ? 1 : -1) * (p.hw + 2.5);
      x = p.X[i] + p.TZ[i] * lat; z = p.Z[i] - p.TX[i] * lat; h = Math.atan2(p.TX[i], p.TZ[i]) + 0.4;
      if (index.near(x, z).edge < 2) continue;
    } else {
      const r = R.pick(pool), p = r.path, i = R.int(0, p.n - 1), lat = (R() < 0.5 ? 1 : -1) * (p.hw + R.range(9, 24));
      x = p.X[i] + p.TZ[i] * lat; z = p.Z[i] - p.TX[i] * lat; h = Math.atan2(p.TX[i], p.TZ[i]) + R.range(-0.5, 0.5);
      if (index.near(x, z).edge < 8) continue;
    }
    if (inland(x, z) < 60 || waterAt(x, z, _w).edge < 16 || places.some((q) => Math.hypot(q.x - x, q.z - z) < 45)) continue;
    if (out.some((b) => Math.hypot(b.x - x, b.z - z) < (inCity ? 180 : 420))) continue;
    out.push({ x, z, h });
  }
  return out;
})();

/** Paved ground beside the road: garage forecourts and lay-bys. `a` is the way it faces, `w` and `d` half its size. */
export const pads = places.filter((p) => p.r).map((p) => {
  if (p.type !== 'garage') return { x: p.x, z: p.z, a: p.h, w: 8.5, d: 10, garage: false };
  const a = Math.atan2(p.rx - p.x, p.rz - p.z);
  return { x: p.x - Math.sin(a) * 3, z: p.z - Math.cos(a) * 3, a, w: p.kind === 'hq' ? 23 : 15, d: 15, garage: true };
});
const padCorner = (p, u, v) => [p.x + Math.cos(p.a) * u + Math.sin(p.a) * v, p.z - Math.sin(p.a) * u + Math.cos(p.a) * v];
for (const p of pads) p.pts = [padCorner(p, -p.w, -p.d), padCorner(p, p.w, -p.d), padCorner(p, p.w, p.d), padCorner(p, -p.w, p.d)];
export function padAt(x, z, m = 0) {
  for (const p of pads) {
    const dx = x - p.x, dz = z - p.z;
    if (dx > 40 || dx < -40 || dz > 40 || dz < -40) continue;
    const c = Math.cos(p.a), s = Math.sin(p.a);
    if (Math.abs(dx * c - dz * s) < p.w + m && Math.abs(dx * s + dz * c) < p.d + m) return p;
  }
  return null;
}

/** Lay-bys kept clear of trees and buildings. */
export const clearings = [
  ...places.filter((p) => p.type === 'garage').map((p) => ({ x: p.x, z: p.z, r: p.kind === 'hq' ? 75 : 34 })),
  ...places.filter((p) => ['race', 'stage', 'champ'].includes(p.type)).map((p) => ({ x: p.x, z: p.z, r: 14 })),
  ...boards.map((b) => ({ x: b.x, z: b.z, r: 7 })),
];
