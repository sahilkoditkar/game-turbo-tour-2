// The island: regions, roads and everything you can drive up to. No rendering here.
//
// x grows to the east, z to the south. The island is about 6 km across, centred on (0, 0).
import { Path } from './path.js';
import { EVENTS, CHAMPS, TRAP_TARGETS, ZONE_TARGETS, DRIFT_TARGETS, REGIONS } from './data.js';
import { TRACK } from './trackdefs.js';
import { streets, cityDist, BOX } from './citydef.js';
import { noise2, fbm, smoothstep, clamp, lerp, rng } from './util.js';

export const HALF = 3264; // half the size of the square map
export const CELL = 12;

// The coastline: [bearing in degrees, distance from the centre]. Bays bite in where no road needs the
// land; headlands reach out where one does.
const COAST = [
  [0, 3040], [11, 2960], [22, 2800], [34, 2830], [46, 3050], [55, 3000], [66, 2790], [76, 2830], [85, 2920], [92, 2610], [101, 2120], [109, 2330], [118, 2760], [127, 2700],
  [138, 2120], [147, 2200], [157, 2780], [167, 3080], [178, 2960], [188, 2700], [197, 2590], [206, 2860], [214, 2960], [224, 2790], [234, 2620], [245, 2700], [257, 2980], [267, 2900],
  [275, 2380], [282, 2140], [291, 2500], [300, 2960], [312, 3080], [324, 2900], [336, 2720], [347, 2790],
];
const N_SHORE = 1440, smoothShore = new Float64Array(N_SHORE + 1), rough = new Float64Array(N_SHORE + 1), slant = new Float64Array(N_SHORE + 1);
{
  const n = COAST.length, at = (k) => COAST[((k % n) + n) % n], deg = (k) => at(k)[0] + 360 * Math.floor(k / n);
  for (let i = 0, k = 0; i <= N_SHORE; i++) {
    const a = (i / N_SHORE) * 360;
    while (deg(k + 1) <= a) k++;
    // Cubic through the points, with slopes that suit their uneven spacing.
    const h = deg(k + 1) - deg(k), t = (a - deg(k)) / h, p0 = at(k)[1], p1 = at(k + 1)[1];
    const m0 = ((p1 - at(k - 1)[1]) / (deg(k + 1) - deg(k - 1))) * h, m1 = ((at(k + 2)[1] - p0) / (deg(k + 2) - deg(k))) * h, t2 = t * t, t3 = t2 * t;
    smoothShore[i] = (2 * t3 - 3 * t2 + 1) * p0 + (t3 - 2 * t2 + t) * m0 + (3 * t2 - 2 * t3) * p1 + (t3 - t2) * m1;
    const x = Math.cos((a * Math.PI) / 180) * 2700, z = Math.sin((a * Math.PI) / 180) * 2700;
    rough[i] = smoothShore[i] + 62 * noise2(x / 330 + 11, z / 330 + 3) + 26 * noise2(x / 120, z / 120 + 40) + 10 * noise2(x / 46 + 9, z / 46);
  }
  // Where the coast runs at a slant to the bearing, the shore is nearer than the bearing suggests.
  for (let i = 0; i <= N_SHORE; i++) {
    const w = 12, A = (i - w + N_SHORE) % N_SHORE, B = (i + w) % N_SHORE, d = (smoothShore[B] - smoothShore[A]) / ((2 * w * Math.PI * 2) / N_SHORE);
    slant[i] = 1 / Math.hypot(1, d / smoothShore[i]);
  }
}
const polar = (tab, a) => { const f = (((a / (Math.PI * 2)) % 1) + 1) % 1 * N_SHORE, i = Math.floor(f); return tab[i] + (tab[i + 1] - tab[i]) * (f - i); };

/** Distance from the centre to the shore in a given direction. */
export const shore = (a) => polar(rough, a);
/** Small islands off the coast: [x, z, radius]. */
export const ISLETS = [[-560, 2620, 150], [-330, 2790, 80], [-2060, 1960, 190], [-2250, 1740, 85], [520, -2560, 130], [720, -2790, 70], [2830, 1370, 110], [2560, -1510, 120], [-2830, -640, 95]];
/** Metres inland from the shore (negative at sea). */
export function inland(x, z) {
  const r = Math.hypot(x, z);
  const a = Math.atan2(z, x);
  let e = (shore(a) - r) * polar(slant, a);
  if (e < 0) for (const [ix, iz, ir] of ISLETS) { const d = Math.hypot(x - ix, z - iz); if (d < ir + 200) e = Math.max(e, ir - d + 0.22 * ir * noise2(x / 60, z / 60 + ix)); }
  return e;
}

/** The same without the ragged edge, for road heights. */
const inlandSmooth = (x, z) => { const a = Math.atan2(z, x); return (polar(smoothShore, a) - Math.hypot(x, z)) * polar(slant, a); };

export { cityDist };

const SEEDS = [
  ['alpine', -150, -1950, 1.0], ['alpine', 700, -1800, 0.9], ['forest', -1850, -350, 1.0], ['forest', -1500, -1050, 0.85],
  ['meadow', -250, 150, 1.0], ['meadow', 350, -650, 0.8], ['meadow', -900, 900, 0.8], ['city', 1210, -70, 1.1],
  ['desert', 900, 1700, 1.0], ['desert', 1700, 1350, 0.95], ['desert', 100, 1900, 0.8], ['meadow', 1500, -1200, 0.75],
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
  if (r === 'city') r = 'meadow';
  const edge = inland(x, z) + 60 * noise2(x / 260, z / 260);
  if (edge < (r === 'alpine' ? 120 : r === 'desert' || r === 'forest' ? 300 : 560)) return 'coast';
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

/** The smooth surface every road lies on. */
export function base(x, z) {
  let h = 15 + 9 * fbm(x / 900 + 1.7, z / 900 + 4.2, 2);
  h += 98 * bump(x, z, -100, -1790, 900, 390) + 34 * bump(x, z, -1750, -500, 520, 700) + 26 * bump(x, z, 900, 1750, 800, 420);
  // The city stands on level ground.
  if (x > BOX.x0 - 440 && x < BOX.x1 + 440 && z > BOX.z0 - 440 && z < BOX.z1 + 440) h = lerp(14, h, smoothstep(40, 420, cityDist(x, z)));
  const e = inlandSmooth(x, z);
  return lerp(3.2, h, smoothstep(40, 640, e) * 0.55 + smoothstep(100, 420, e) * 0.45);
}

/*
 * kind     highway | coast | lane | street | dirt
 * snap     join the ends to the nearest point of another road
 */
const ROADS = [
  { id: 'ring', name: 'Ring Highway', kind: 'highway', closed: true, pts: [[-190, -1230, 260], [360, -1370, 300], [860, -1080, 260], [1430, -1210, 260], [1900, -830, 280], [1830, -330, 260], [2110, 90, 260], [1890, 540, 260], [1840, 1010, 260], [1330, 1150, 240], [900, 1420, 260], [370, 1280, 280], [-40, 1520, 260], [-560, 1230, 260], [-930, 1010, 240], [-1400, 880, 240], [-1230, 370, 280], [-1500, -80, 280], [-1290, -520, 260], [-1260, -930, 220], [-790, -1160, 280]] },
  { id: 'coast', name: 'Coast Highway', kind: 'coast', closed: true, coast: true },
  // Links between the two loops.
  { id: 'horn', name: 'White Horn Pass', kind: 'lane', snap: true, pts: [[-250, -1330, 0], [-310, -1500, 60], [-560, -1560, 45], [-590, -1680, 40], [-230, -1720, 38], [-190, -1830, 38], [-520, -1880, 40], [-540, -2010, 45], [-250, -2090, 70], [-180, -2320, 70], [-120, -2520, 0]] },
  { id: 'glacier', name: 'Glacier Road', kind: 'lane', snap: true, pts: [[900, -1170, 0], [960, -1400, 90], [700, -1600, 80], [760, -1830, 80], [1060, -1980, 90], [1180, -2300, 0]] },
  { id: 'eastgate', name: 'East Gate', kind: 'highway', snap: true, pts: [[2010, -100, 0], [2300, -60, 200], [2640, -160, 0]] },
  { id: 'mesa', name: 'Mesa Road', kind: 'lane', snap: true, pts: [[1500, 1180, 0], [1640, 1400, 120], [1560, 1600, 90], [1660, 1790, 0]] },
  { id: 'canyon', name: 'Canyon Road', kind: 'lane', snap: true, pts: [[300, 1430, 0], [330, 1660, 80], [120, 1790, 70], [180, 1990, 80], [420, 2090, 80], [380, 2500, 0]] },
  { id: 'dune', name: 'Dune Road', kind: 'lane', snap: true, pts: [[-760, 1290, 0], [-1000, 1560, 160], [-980, 1840, 120], [-1240, 2120, 0]] },
  { id: 'timber', name: 'Timber Road', kind: 'lane', snap: true, pts: [[-1390, 260, 0], [-1620, 330, 110], [-1810, 160, 90], [-2030, 250, 100], [-2260, 60, 90], [-2560, 120, 0]] },
  { id: 'foxhollow', name: 'Fox Hollow', kind: 'lane', snap: true, pts: [[-1180, -830, 0], [-1450, -900, 100], [-1600, -760, 80], [-1850, -860, 90], [-2040, -1090, 100], [-2220, -1330, 0]] },
  { id: 'link', name: 'City Link', kind: 'highway', snap: true, pts: [[1700, -120, 0], [1830, -60, 130], [2090, -20, 0]] },
  // Country lanes inside the ring.
  { id: 'vale', name: 'Vale Lane', kind: 'lane', snap: true, pts: [[770, -70, 0], [560, -60, 120], [330, 60, 140], [60, 40, 120], [-180, 180, 120], [-480, 120, 130], [-760, 260, 120], [-1020, 120, 120], [-1420, 60, 0]] },
  { id: 'mill', name: 'Mill Lane', kind: 'lane', snap: true, pts: [[-60, -1330, 0], [-20, -1080, 120], [-240, -860, 110], [-160, -600, 110], [-330, -380, 100], [-210, -120, 110], [-260, 170, 0]] },
  { id: 'orchard', name: 'Orchard Lane', kind: 'lane', snap: true, pts: [[-60, 110, 0], [40, 360, 110], [-120, 600, 110], [80, 820, 120], [20, 1080, 120], [120, 1420, 0]] },
  { id: 'brook', name: 'Brook Lane', kind: 'lane', snap: true, pts: [[-620, 200, 0], [-660, 480, 110], [-460, 700, 110], [-620, 960, 120], [-540, 1340, 0]] },
  { id: 'ridgeway', name: 'Ridgeway', kind: 'lane', snap: true, pts: [[-1140, -740, 0], [-860, -640, 120], [-640, -760, 110], [-200, -740, 0]] },
  { id: 'farm', name: 'Farm Road', kind: 'lane', snap: true, pts: [[-190, -480, 0], [140, -420, 120], [360, -620, 110], [620, -520, 110], [780, -470, 0]] },
  { id: 'southgate', name: 'South Gate', kind: 'highway', snap: true, pts: [[1144, 320, 0], [1144, 620, 200], [1040, 900, 220], [1080, 1350, 0]] },
  { id: 'northgate', name: 'North Gate', kind: 'highway', snap: true, pts: [[1144, -460, 0], [1150, -700, 220], [1260, -1110, 0]] },
  { id: 'hill', name: 'Hill Lane', kind: 'lane', snap: true, pts: [[20, 700, 0], [300, 640, 110], [500, 780, 110], [760, 700, 110], [1120, 760, 0]] },
  // Dirt.
  { id: 'logging', name: 'Logging Trail', kind: 'dirt', snap: true, pts: [[-1700, 260, 0], [-1760, 520, 70], [-1980, 600, 70], [-2140, 480, 60], [-2330, 620, 70], [-2280, 900, 0]] },
  { id: 'bear', name: 'Bear Trail', kind: 'dirt', snap: true, pts: [[-1760, -810, 0], [-1700, -560, 60], [-1920, -420, 60], [-1800, -210, 60], [-2020, -60, 60], [-1980, 200, 0]] },
  { id: 'dust', name: 'Dust Trail', kind: 'dirt', snap: true, pts: [[180, 1960, 0], [520, 1830, 80], [760, 1960, 80], [900, 1720, 70], [1180, 1800, 80], [1300, 1600, 70], [1570, 1610, 0]] },
  { id: 'salt', name: 'Salt Flat Trail', kind: 'dirt', snap: true, pts: [[840, 1860, 0], [900, 2010, 70], [1040, 2180, 0]] },
  { id: 'marmot', name: 'Marmot Trail', kind: 'dirt', snap: true, pts: [[-540, -1960, 0], [-820, -1960, 70], [-960, -1760, 60], [-1220, -1800, 70], [-1420, -1640, 60], [-1600, -1900, 0]] },
  { id: 'hedge', name: 'Hedge Trail', kind: 'dirt', snap: true, pts: [[-560, 590, 0], [-840, 640, 70], [-960, 460, 60], [-900, 220, 0]] },
  { id: 'heath', name: 'Heath Trail', kind: 'dirt', snap: true, pts: [[420, -580, 0], [520, -840, 80], [340, -1000, 80], [440, -1260, 0]] },
];

export const WIDTH = { highway: 16, coast: 11, lane: 8.5, street: 13, dirt: 7.5 };
export const LIMIT = { highway: 28, coast: 23, lane: 17, street: 13, dirt: 11 }; // traffic speed, m/s
const RANK = { highway: 4, coast: 3, street: 2, lane: 1, dirt: 0 };

/** The coast highway keeps a few hundred metres inside the shoreline and follows it round every bay. */
function coastPoints() {
  const pts = [], n = 46, P = (a) => { const r = polar(smoothShore, a); return [Math.cos(a) * r, Math.sin(a) * r]; };
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, p = P(a), u = P(a - 0.09), v = P(a + 0.09), tx = v[0] - u[0], tz = v[1] - u[1], l = Math.hypot(tx, tz);
    const off = 285 + 45 * Math.sin(i * 2.1) + 30 * Math.sin(i * 0.9 + 1);
    pts.push([p[0] - (tz / l) * off, p[1] + (tx / l) * off, 170]);
  }
  // Ease the tight spots so it stays a fast road.
  for (let it = 0; it < 3; it++) {
    const c = pts.map((p) => p.slice());
    for (let i = 0; i < n; i++) for (const k of [0, 1]) pts[i][k] = c[i][k] * 0.5 + (c[(i + 1) % n][k] + c[(i + n - 1) % n][k]) * 0.25;
  }
  return pts;
}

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
    const path = new Path(pts, { closed: !!def.closed, width: WIDTH[def.kind], step: 6, smooth: def.kind === 'street' ? 0 : 6 });
    path.base = base;
    path.setElevation(base);
    roads.push({ id: def.id, name: def.name, kind: def.kind, path, rank: RANK[def.kind], idx: roads.length });
  };
  for (const def of ROADS) if (!def.snap) add(def, def.coast ? coastPoints() : def.pts);
  for (const c of streets) add({ ...c, kind: 'street' }, c.pts);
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

export const roads = buildRoads();
export const ROAD = Object.fromEntries(roads.map((r) => [r.id, r]));
export const index = new RoadIndex(roads);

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
export const HQ = garage('hq', 'Festival HQ', 'hq', 250, 40);
export const DEALER = garage('dealer', 'Solano Motors', 'dealer', 1180, -720, { kinds: ['highway'] });
garage('tune1', 'Piston Broke Tuning', 'tuning', 1900, 620, { kinds: ['highway'] });
garage('tune2', 'Pinewood Performance', 'tuning', -1330, -420, { kinds: ['highway'] });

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
const TRAP_NAMES = ['Long Mile', 'Harbour Blast', 'Needle Eye', 'Sprinter', 'Red Line', 'Sea Breeze', 'Low Pass', 'Flat Out', 'Arrow', 'Last Gasp'];
const regionName = (x, z) => REGIONS[regionAt(x, z)].name;
[['highway', 4, 1500], ['coast', 3, 2000], ['lane', 2, 1500], ['street', 1, 100]].flatMap(([k, n, apart]) => choose(windows([k], 260, (p, i, m) => -turn(p, i, m) + 0.0001 * ((i * 37) % 11)), n, apart, k === 'lane' ? 1 : 99))
  .forEach((w, i) => {
    const p = w.road.path, j = p.wrapI(w.i + (w.n >> 1));
    place({ id: 'trap' + i, name: TRAP_NAMES[i], type: 'trap', x: p.X[j], z: p.Z[j], h: Math.atan2(p.TX[j], p.TZ[j]), road: w.road.id, s: j * p.ds, targets: TRAP_TARGETS[w.road.kind], unit: 'speed', area: regionName(w.x, w.z) });
  });
const zone = (type, id, name, w, targets, unit) => {
  const p = w.road.path, e = p.wrapI(w.i + w.n);
  place({ id, name, type, x: p.X[p.wrapI(w.i)], z: p.Z[p.wrapI(w.i)], x2: p.X[e], z2: p.Z[e], h: Math.atan2(p.TX[w.i], p.TZ[w.i]), road: w.road.id, s: w.i * p.ds, len: w.n * p.ds, targets, unit, area: regionName(w.x, w.z) });
};
const DRIFT_NAMES = ['Horn Hairpins', 'Snake Bend', 'Glacier Slide', 'Canyon Twist', 'Timber Sweep', 'Hollow Curl', 'Dune Drift'];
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
    if (inland(x, z) < 90 || places.some((q) => Math.hypot(q.x - x, q.z - z) < 45)) continue;
    if (out.some((b) => Math.hypot(b.x - x, b.z - z) < (inCity ? 180 : 420))) continue;
    out.push({ x, z, h });
  }
  return out;
})();

/** Lay-bys kept clear of trees and buildings. */
export const clearings = [
  ...places.filter((p) => p.type === 'garage').map((p) => ({ x: p.x, z: p.z, r: p.kind === 'hq' ? 75 : 34 })),
  ...places.filter((p) => ['race', 'stage', 'champ'].includes(p.type)).map((p) => ({ x: p.x, z: p.z, r: 14 })),
  ...boards.map((b) => ({ x: b.x, z: b.z, r: 7 })),
];
