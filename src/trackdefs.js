// The 16 circuits and 4 point-to-point stages.
//
// Every layout is a polygon with rounded corners: [x, z, cornerRadius] in metres, x to the right and
// z down when you look at the map. The first point is the start line. Layouts are scaled to `len`.
import { fbm, noise2, rng } from './util.js';
import { Path } from './path.js';

const hill = (list) => (x, z) => {
  let h = 0;
  for (const [cx, cz, a, s] of list) h += a * Math.exp(-((x - cx) ** 2 + (z - cz) ** 2) / (2 * s * s));
  return h;
};
const roll = (amp, scale, seed) => (x, z) => amp * fbm(x / scale + seed * 7.7, z / scale - seed * 3.1, 2);
const add = (...f) => (x, z) => f.reduce((s, g) => s + g(x, z), 0);

export const TRACKS = [
  // ---- original circuits ----
  { id: 'harbour', name: 'Harbour Loop', region: 'city', sky: 'day', len: 2300, width: 14, laps: 3, seed: 1, wall: 'city',
    pts: [[0, 0], [400, 0, 55], [400, 190, 45], [230, 230, 60], [230, 380, 45], [-60, 380, 60], [-130, 260, 50], [-330, 260, 60], [-330, 0, 70]], elev: roll(1, 300, 1) },
  { id: 'meadow', name: 'Meadow Park', region: 'meadow', sky: 'day', len: 2900, width: 14, laps: 2, seed: 2,
    pts: [[0, 0], [520, 0, 110], [640, 260, 120], [400, 380, 90], [470, 600, 100], [150, 700, 130], [-60, 480, 80], [-260, 560, 90], [-470, 330, 120], [-380, 0, 110]], elev: roll(9, 420, 2) },
  { id: 'pinewood', name: 'Pinewood Ring', region: 'forest', sky: 'overcast', len: 3500, width: 13, laps: 2, seed: 3,
    pts: [[0, 0], [430, -20, 80], [560, -220, 90], [820, -180, 90], [840, 120, 70], [620, 200, 60], [700, 420, 80], [380, 520, 100], [240, 300, 60], [20, 380, 80], [-160, 620, 90], [-420, 480, 100], [-330, 180, 90], [-430, 0, 80]], elev: roll(20, 480, 3) },
  { id: 'redmesa', name: 'Red Mesa Speedway', region: 'desert', sky: 'day', len: 4100, width: 16, laps: 2, seed: 4,
    pts: [[0, 0], [800, 0, 200], [900, 420, 180], [560, 560, 140], [330, 440, 120], [60, 600, 150], [-420, 640, 200], [-640, 300, 180], [-480, 0, 180]], elev: roll(7, 500, 4) },
  { id: 'glacier', name: 'Glacier Pass', region: 'alpine', sky: 'day', len: 3900, width: 13, laps: 2, seed: 5,
    pts: [[0, 0], [420, 0, 70], [480, -260, 60], [260, -330, 35], [300, -520, 45], [640, -560, 60], [760, -200, 90], [700, 140, 80], [420, 260, 50], [100, 200, 60], [-150, 330, 60], [-420, 250, 70], [-380, 0, 80]], elev: add(hill([[430, -560, 46, 300]]), roll(8, 400, 5)) },
  { id: 'palmbay', name: 'Palm Bay', region: 'coast', sky: 'sunset', len: 3200, width: 14, laps: 2, seed: 6,
    pts: [[0, 0], [500, 0, 90], [600, -160, 70], [780, -120, 60], [800, 160, 90], [560, 260, 45], [600, 420, 45], [300, 480, 110], [60, 300, 80], [-200, 420, 90], [-460, 260, 110], [-400, 0, 90]], elev: roll(5, 400, 6) },
  { id: 'neon', name: 'Neon District', region: 'city', sky: 'night', len: 2900, width: 14, laps: 3, seed: 7, wall: 'city',
    pts: [[0, 0], [360, 0, 22], [360, -180, 22], [540, -180, 22], [540, 180, 22], [360, 180, 22], [360, 330, 24], [60, 330, 20], [60, 200, 20], [-160, 200, 22], [-160, 330, 22], [-380, 330, 26], [-380, 0, 24]], elev: roll(0.8, 300, 7) },
  { id: 'canyon', name: 'Canyon Twist', region: 'desert', sky: 'sunset', len: 3700, width: 13, laps: 2, seed: 8, surface: 'dirt',
    pts: [[0, 0], [260, 0, 40], [330, -180, 45], [520, -200, 40], [570, -20, 40], [430, 90, 34], [520, 230, 45], [760, 180, 60], [860, 380, 60], [620, 480, 60], [380, 380, 40], [300, 540, 50], [60, 560, 45], [20, 330, 38], [-150, 240, 40], [-260, 420, 50], [-460, 360, 60], [-450, 60, 60], [-250, 0, 60]], elev: roll(18, 380, 8) },
  // ---- inspired by real circuits ----
  { id: 'monza', name: 'Royal Park', like: 'Monza', region: 'meadow', sky: 'day', len: 4800, width: 14, laps: 2, seed: 9,
    pts: [[0, 0], [0, -560, 16], [36, -585, 16], [50, -900, 230], [380, -960, 250], [520, -920, 18], [560, -950, 18], [800, -900, 60], [870, -740, 55], [620, -380, 200], [480, -180, 45], [520, -90, 45], [460, 10, 60], [470, 720, 170], [0, 720, 230]], elev: roll(3, 600, 9) },
  { id: 'ardennes', name: 'Ardennes', like: 'Spa-Francorchamps', region: 'forest', sky: 'overcast', len: 5600, width: 14, laps: 2, seed: 10,
    pts: [[0, 0], [-170, 0, 22], [-185, -62, 24], [260, -150, 60], [330, -245, 60], [440, -275, 90], [1150, -440, 38], [1175, -350, 32], [1260, -320, 40], [1290, -130, 30], [1070, -120, 42], [1010, 170, 130], [1190, 300, 85], [1190, 430, 50], [1270, 500, 50], [1270, 670, 60], [1120, 750, 80], [600, 560, 260], [330, 200, 200], [212, 76, 15], [168, 38, 15]],
    elev: add(hill([[1100, -420, 52, 520], [150, -180, -16, 160], [900, 650, -20, 350]]), roll(6, 500, 10)) },
  { id: 'airfield', name: 'Old Airfield', like: 'Silverstone', region: 'meadow', sky: 'overcast', len: 5000, width: 15, laps: 2, seed: 11,
    pts: [[0, 0], [330, 0, 90], [470, 170, 90], [620, 180, 36], [640, 270, 27], [735, 262, 27], [740, 60, 60], [560, -420, 50], [420, -430, 42], [405, -545, 45], [570, -585, 55], [900, -560, 100], [1010, -330, 60], [1110, -300, 50], [1135, -180, 50], [1240, -120, 60], [1270, 480, 90], [1020, 520, 60], [960, 640, 50], [300, 610, 160], [-240, 430, 110], [-260, 0, 90]], elev: roll(2.5, 700, 11) },
  { id: 'monte', name: 'Monte Riviera', like: 'Monaco', region: 'coast', sky: 'day', len: 3000, width: 12, laps: 2, seed: 12, wall: 'city',
    pts: [[0, 0], [190, 0, 20], [250, 70, 60], [520, 20, 45], [640, -30, 50], [720, 30, 25], [690, 120, 18], [625, 135, 13], [640, 190, 14], [760, 190, 17], [755, 270, 20], [540, 310, 150], [330, 230, 18], [300, 265, 18], [130, 250, 32], [90, 210, 16], [40, 220, 16], [-60, 170, 25], [-200, 175, 14], [-232, 90, 14], [-180, 0, 25]],
    elev: add(hill([[520, 0, 26, 190]]), roll(1, 300, 12)) },
  { id: 'saopaulo', name: 'Lagos Bowl', like: 'Interlagos', region: 'meadow', sky: 'sunset', len: 3900, width: 14, laps: 2, seed: 13,
    pts: [[0, 0], [0, -330, 36], [-80, -368, 38], [-140, -520, 90], [-420, -560, 300], [-800, -400, 55], [-740, -210, 55], [-430, -270, 50], [-320, -140, 45], [-500, -75, 27], [-505, 20, 27], [-290, 25, 24], [-300, 120, 24], [-430, 160, 34], [-390, 320, 50], [-190, 420, 60], [0, 380, 90]], elev: add(hill([[-250, 250, -24, 260]]), roll(6, 500, 13)) },
  { id: 'laguna', name: 'Corkscrew Valley', like: 'Laguna Seca', region: 'desert', sky: 'day', len: 3500, width: 14, laps: 2, seed: 14,
    pts: [[0, 0], [330, -20, 200], [480, -40, 38], [470, -135, 38], [300, -150, 50], [285, -300, 60], [560, -350, 55], [595, -560, 50], [200, -680, 260], [70, -665, 18], [48, -575, 18], [-110, -530, 70], [-160, -280, 60], [-390, -210, 50], [-390, 0, 28]],
    elev: add(hill([[130, -700, 44, 190]]), roll(5, 400, 14)) },
  { id: 'styria', name: 'Styria Ring', like: 'Red Bull Ring', region: 'alpine', sky: 'day', len: 3300, width: 14, laps: 2, seed: 15,
    pts: [[0, 0], [0, -330, 42], [420, -480, 260], [800, -650, 28], [640, -330, 45], [380, -260, 60], [330, -50, 62], [480, 40, 52], [500, 200, 55], [200, 260, 200], [0, 250, 45]], elev: add(hill([[780, -640, 44, 330]]), roll(3, 400, 15)) },
  { id: 'sakhir', name: 'Sakhir Sands', like: 'Bahrain', region: 'desert', sky: 'night', len: 4600, width: 15, laps: 2, seed: 16,
    pts: [[0, 0], [0, -560, 24], [75, -540, 34], [150, -585, 60], [640, -600, 34], [560, -420, 60], [600, -330, 60], [585, -210, 20], [330, -330, 24], [280, 170, 70], [540, 170, 110], [600, 430, 50], [0, 470, 38]], elev: roll(4, 500, 16) },
  // ---- stages ----
  { id: 'st-coast', name: 'Coastline Dash', stage: true, region: 'coast', sky: 'sunset', len: 6200, width: 11, seed: 21, surface: 'asphalt',
    gen: { n: 24, amp: 210, wave: 0.9, jitter: 70, r: [70, 170] }, elev: roll(12, 600, 21) },
  { id: 'st-timber', name: 'Timber Trail', stage: true, region: 'forest', sky: 'overcast', len: 7000, width: 10, seed: 22, surface: 'dirt',
    gen: { n: 32, amp: 240, wave: 1.1, jitter: 80, r: [45, 120] }, elev: roll(30, 620, 22) },
  { id: 'st-summit', name: 'Summit Climb', stage: true, region: 'alpine', sky: 'day', len: 8000, width: 11, seed: 23, surface: 'packed',
    pts: [[0, 0], [260, -60, 90], [430, -240, 80], [700, -250, 90], [880, -420, 80], [760, -640, 70], [300, -700, 26], [320, -790, 26], [820, -830, 26], [840, -925, 26], [280, -960, 26], [290, -1060, 26], [900, -1100, 90], [1080, -1330, 80], [900, -1520, 70], [380, -1500, 27], [390, -1610, 27], [940, -1680, 27], [930, -1780, 27], [420, -1800, 60], [280, -2050, 90], [520, -2260, 90], [860, -2200, 80], [1100, -2400, 90], [1010, -2680, 100], [1150, -2900]],
    elev: (x, z) => -z * 0.075 + 7 * noise2(x / 400 + 4, z / 400) },
  { id: 'st-desert', name: 'Mesa Crossing', stage: true, region: 'desert', sky: 'sunset', len: 10000, width: 13, seed: 24, surface: 'asphalt',
    gen: { n: 32, amp: 330, wave: 0.72, jitter: 90, r: [110, 260] }, elev: roll(20, 800, 24) },
];

function stagePoints({ n, amp, wave, jitter, r }, seed) {
  const R = rng(seed * 991), pts = [];
  for (let i = 0; i < n; i++) {
    const env = Math.min(1, i / 3);
    pts.push([i * 260, env * (amp * Math.sin(i * wave) + amp * 0.6 * Math.sin(i * wave * 0.37 + seed) + R.range(-jitter, jitter)), R.range(r[0], r[1])]);
  }
  return pts;
}

/** What to call the loose surfaces. */
export const SURFACE_NAME = { dirt: 'Dirt', packed: 'Packed snow' };

for (const t of TRACKS) {
  t.surface ||= 'asphalt';
  t.stage = !!t.stage;
  t.wall ||= t.region === 'city' ? 'city' : t.region === 'alpine' ? 'rail' : t.region === 'forest' && t.stage ? 'wood' : 'rail';
  t.laps ||= 1;
}
export const TRACK = Object.fromEntries(TRACKS.map((t) => [t.id, t]));

const cache = new Map();
/** Centre line for a track, scaled to its target length. */
export function trackPath(def) {
  if (cache.has(def.id)) return cache.get(def.id);
  const raw = def.pts || stagePoints(def.gen, def.seed);
  const opts = { closed: !def.stage, step: 5, width: def.width };
  let k = 1, p = null;
  // Rounding the corners shortens the lap, so home in on the length.
  for (let i = 0; i < 4; i++) {
    p = new Path(raw.map(([a, b, c]) => [a * k, b * k, (c ?? 60) * k]), opts);
    k *= def.len / p.length;
  }
  const elev = def.elev, kk = k;
  p.base = (x, z) => 20 + elev(x / kk, z / kk);
  p.setElevation(p.base);
  cache.set(def.id, p);
  return p;
}

/** SVG path data for a track, fitted in a w x h box. Used by menus. */
export function trackSVG(def, w = 200, h = 130, pad = 12) {
  const p = trackPath(def);
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (let i = 0; i < p.n; i++) {
    x0 = Math.min(x0, p.X[i]); x1 = Math.max(x1, p.X[i]);
    z0 = Math.min(z0, p.Z[i]); z1 = Math.max(z1, p.Z[i]);
  }
  const s = Math.min((w - pad * 2) / (x1 - x0), (h - pad * 2) / (z1 - z0));
  const ox = (w - (x1 - x0) * s) / 2, oz = (h - (z1 - z0) * s) / 2;
  const P = (i) => `${(ox + (p.X[i] - x0) * s).toFixed(1)} ${(oz + (p.Z[i] - z0) * s).toFixed(1)}`;
  let d = 'M' + P(0);
  const st = Math.max(1, Math.round(p.n / 220));
  for (let i = st; i < p.n; i += st) d += 'L' + P(i);
  d += p.closed ? 'Z' : 'L' + P(p.n - 1);
  const [sx, sz] = P(0).split(' ');
  return { d, sx, sz, w, h };
}
