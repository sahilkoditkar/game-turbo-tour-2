// The street plan of Port Solano. It starts as a grid and is then tilted, bent, stretched and broken up:
// blocks of different sizes, corners missing, and some streets that never got built.
import { rng } from './util.js';

const CX = 1215, CZ = -80, TILT = -0.2, HW = 6.5;
const U = [0, 104, 236, 330, 470, 578, 716, 812, 930], V = [0, 126, 226, 366, 462, 606, 716];
const NX = U.length - 1, NZ = V.length - 1;
// Which blocks exist. The ragged edge is the point.
const PLAN = [
  '..xxx...',
  '.xxxxxx.',
  'xxxxxxxx',
  'xxxxxxxx',
  '.xxxxxx.',
  '...xxx..',
];
// Streets left out, which joins two blocks into one: v = the avenue on the left of (i, j), h = the street above it.
const GAPS = new Set(['v3,1', 'v6,2', 'h2,3', 'v2,4', 'h5,4', 'v5,0', 'h6,2', 'v4,3']);
const PARKS = new Set(['2,2', '2,3', '6,3', '4,5']);

const R = rng(77);
/** Corners of the blocks, [column][row] = [x, z]. */
export const nodes = U.map((u, i) => V.map((v, j) => {
  let a = u - U[NX] / 2, b = v - V[NZ] / 2;
  const a0 = a, b0 = b;
  // Avenues bow around the centre, streets sag towards the south-east.
  a += 46 * Math.sin(b0 / 250 + 0.5) + (a0 * b0) / 5200;
  b += 52 * Math.sin(a0 / 290 - 0.6) - (a0 * a0) / 5600;
  if (i % NX && j % NZ) { a += R.range(-9, 9); b += R.range(-9, 9); }
  const c = Math.cos(TILT), s = Math.sin(TILT);
  return [CX + a * c - b * s, CZ + a * s + b * c];
}));

const cell = (i, j) => i >= 0 && j >= 0 && i < NX && j < NZ && PLAN[j][i] === 'x';
const vert = (i, j) => (cell(i - 1, j) || cell(i, j)) && !(GAPS.has(`v${i},${j}`) && cell(i - 1, j) && cell(i, j)); // node (i,j) to (i,j+1)
const horz = (i, j) => (cell(i, j - 1) || cell(i, j)) && !(GAPS.has(`h${i},${j}`) && cell(i, j - 1) && cell(i, j)); // node (i,j) to (i+1,j)

/** Every block: its four corners, and the ground left once the streets around it are taken away. */
export const blocks = [];
for (let i = 0; i < NX; i++) for (let j = 0; j < NZ; j++) {
  if (!cell(i, j)) continue;
  const q = [nodes[i][j], nodes[i + 1][j], nodes[i + 1][j + 1], nodes[i][j + 1]];
  const open = [horz(i, j), vert(i + 1, j), horz(i, j + 1), vert(i, j)];
  const x = q.reduce((a, p) => a + p[0], 0) / 4, z = q.reduce((a, p) => a + p[1], 0) / 4;
  blocks.push({ i, j, x, z, corners: q, open, lot: inset(q, open.map((o) => (o ? HW : 0))), park: PARKS.has(`${i},${j}`), edge: !(cell(i - 1, j) && cell(i + 1, j) && cell(i, j - 1) && cell(i, j + 1)) });
}

/** Moves each side of a convex quad inwards by its own distance. */
export function inset(q, d) {
  let area = 0;
  for (let k = 0; k < 4; k++) { const a = q[k], b = q[(k + 1) % 4]; area += a[0] * b[1] - b[0] * a[1]; }
  const sg = Math.sign(area), L = q.map((a, k) => {
    const b = q[(k + 1) % 4], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz), nx = (-dz / l) * sg, nz = (dx / l) * sg;
    return [a[0] + nx * d[k], a[1] + nz * d[k], dx, dz];
  });
  return q.map((_, k) => {
    const [px, pz, ax, az] = L[(k + 3) % 4], [qx, qz, bx, bz] = L[k], t = ((qx - px) * bz - (qz - pz) * bx) / (ax * bz - az * bx);
    return [px + ax * t, pz + az * t];
  });
}
/** A spot inside a quad, u and v from 0 to 1. */
export const inQuad = (q, u, v) => [0, 1].map((c) => (q[0][c] * (1 - u) + q[1][c] * u) * (1 - v) + (q[3][c] * (1 - u) + q[2][c] * u) * v);

/** Streets as runs of nodes. A run stops where a piece was left out. */
export const streets = [];
const NAMES = ['Harbour', 'Market', 'Station', 'Garden', 'Mill', 'Castle', 'Bridge'];
const run = (id, name, count, has, node) => {
  let a = -1, k = 0;
  for (let n = 0; n <= count; n++) {
    const on = n < count && has(n);
    if (on && a < 0) a = n;
    if (!on && a >= 0) { streets.push({ id: id + (k ? 'abc'[k - 1] : ''), name, pts: Array.from({ length: n - a + 1 }, (_, m) => [...node(a + m), m === 0 || m === n - a ? 0 : 150]) }); a = -1; k++; }
  }
};
for (let i = 0; i <= NX; i++) run(`av${i}`, `${i + 1}${['st', 'nd', 'rd'][i] || 'th'} Avenue`, NZ, (j) => vert(i, j), (j) => nodes[i][j]);
for (let j = 0; j <= NZ; j++) run(`st${j}`, `${NAMES[j]} Street`, NX, (i) => horz(i, j), (i) => nodes[i][j]);

// Outer edge of the city: sides with a block on one side only.
const rim = [];
for (const b of blocks) {
  const c = b.corners;
  if (!cell(b.i, b.j - 1)) rim.push([c[0], c[1]]);
  if (!cell(b.i + 1, b.j)) rim.push([c[1], c[2]]);
  if (!cell(b.i, b.j + 1)) rim.push([c[2], c[3]]);
  if (!cell(b.i - 1, b.j)) rim.push([c[3], c[0]]);
}
const xs = rim.map((e) => e[0][0]), zs = rim.map((e) => e[0][1]);
export const BOX = { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };

const inside = (x, z) => {
  // Even-odd test against the rim.
  let odd = false;
  for (const [a, b] of rim) if (a[1] > z !== b[1] > z && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) odd = !odd;
  return odd;
};
/** Metres to the edge of the city: negative inside, positive outside. Exact near the city, a lower bound far away. */
export function cityDist(x, z) {
  const far = Math.hypot(Math.max(BOX.x0 - x, x - BOX.x1, 0), Math.max(BOX.z0 - z, z - BOX.z1, 0));
  if (far > 460) return far;
  let d = Infinity;
  for (const [a, b] of rim) {
    const ex = b[0] - a[0], ez = b[1] - a[1], px = x - a[0], pz = z - a[1], t = Math.max(0, Math.min(1, (px * ex + pz * ez) / (ex * ex + ez * ez)));
    d = Math.min(d, (px - ex * t) ** 2 + (pz - ez * t) ** 2);
  }
  d = Math.sqrt(d);
  return inside(x, z) ? -d : d;
}
export const downtown = [CX + 40, CZ - 10];
