// Car bodies built in code. Each body is a dense loft with real wheel openings; lamps, grilles,
// shut lines and stripes are projected onto that surface so they follow its curves.
import * as THREE from 'three';
import { Builder, rgb } from './geo.js';
import { blobShadow } from './textures.js';
import { clamp, lerp, smoothstep } from './util.js';

/*
 * st    stations from tail to nose: [z (-.5...5 of length), half width factor, sill y, deck y]
 * fen   [front fender rise, rear fender rise]   how far the wings stand above the deck
 * flare [front, rear] extra width over the wheels, waist: how far the doors are pulled in
 * bow   [nose, tail] how far the corners are swept back
 * cab   [z tail base, z roof rear, z roof front, z screen base, roof y, half width at belt, at roof]
 * head/tail/grille  quads seen from the front or rear: [x0,y0, x1,y1, x2,y2, x3,y3], mirrored left/right
 */
const SHAPES = {
  roadster: {
    st: [[-0.5, 0.5, 0.4, 0.56], [-0.485, 0.7, 0.32, 0.65], [-0.44, 0.84, 0.26, 0.73], [-0.3, 0.95, 0.2, 0.8], [-0.12, 0.93, 0.18, 0.79], [0.08, 0.92, 0.18, 0.79], [0.26, 0.95, 0.19, 0.78], [0.4, 0.9, 0.22, 0.72], [0.47, 0.76, 0.27, 0.63], [0.5, 0.54, 0.34, 0.52]],
    fen: [0.085, 0.08], flare: [0.02, 0.03], waist: 0.035, bow: [0.2, 0.18], crown: 0.05, crease: 0.35,
    grille: [[0, 0.36, 0.3, 0.36, 0.26, 0.5, 0, 0.51]], chrome: true, round: true, open: true, wheel: 'wire', vents: true,
  },
  hatch: {
    st: [[-0.5, 0.82, 0.36, 0.8], [-0.488, 0.9, 0.25, 0.94], [-0.42, 0.95, 0.19, 0.97], [-0.2, 0.97, 0.165, 0.95], [0.08, 0.97, 0.165, 0.93], [0.26, 0.97, 0.165, 0.88], [0.4, 0.94, 0.17, 0.8], [0.475, 0.87, 0.19, 0.68], [0.5, 0.76, 0.25, 0.54]],
    fen: [0.03, 0.02], flare: [0.035, 0.045], waist: 0.02, bow: [0.22, 0.1], crown: 0.035, crease: 0.9,
    cab: [-0.485, -0.42, 0.02, 0.27, 1.43, 0.86, 0.66], spoiler: 'roof', wheel: 'twin5', sideGlass: [-0.44, 0.2],
    head: [[0.42, 0.62, 0.8, 0.66, 0.8, 0.79, 0.46, 0.7]], drl: [[0.44, 0.605, 0.8, 0.645, 0.8, 0.66, 0.44, 0.62]],
    grille: [[0, 0.57, 0.38, 0.6, 0.4, 0.69, 0, 0.67], [0, 0.25, 0.55, 0.25, 0.6, 0.42, 0, 0.44]], tail: [[0.54, 0.76, 0.84, 0.74, 0.84, 0.95, 0.6, 0.93]], exhaust: 'pair',
  },
  rally: {
    st: [[-0.5, 0.82, 0.42, 0.86], [-0.488, 0.9, 0.32, 1.0], [-0.4, 0.96, 0.27, 1.03], [-0.2, 0.96, 0.25, 1.0], [0.08, 0.96, 0.25, 0.98], [0.26, 0.97, 0.25, 0.93], [0.4, 0.94, 0.26, 0.85], [0.475, 0.88, 0.27, 0.75], [0.5, 0.78, 0.33, 0.62]],
    fen: [0.05, 0.04], flare: [0.075, 0.085], waist: 0.03, bow: [0.2, 0.09], crown: 0.035, crease: 1.1,
    cab: [-0.48, -0.41, 0.02, 0.25, 1.47, 0.83, 0.64], sideGlass: [-0.43, 0.18], wing: [1.5, 0.84, 0.3, 'roof'], lamps: true, flaps: true, hoodScoop: true, roofScoop: true, wheel: 'rally', splitter: true, livery: true,
    head: [[0.42, 0.7, 0.8, 0.73, 0.8, 0.85, 0.46, 0.79]], grille: [[0, 0.64, 0.38, 0.66, 0.4, 0.76, 0, 0.75], [0, 0.32, 0.62, 0.32, 0.66, 0.54, 0, 0.56]],
    tail: [[0.58, 0.84, 0.84, 0.82, 0.84, 1.0, 0.62, 0.99]], exhaust: 'one',
  },
  muscle: {
    st: [[-0.5, 0.82, 0.44, 0.82], [-0.49, 0.9, 0.31, 0.93], [-0.4, 0.95, 0.24, 0.97], [-0.22, 0.97, 0.2, 0.96], [0, 0.94, 0.19, 0.92], [0.24, 0.96, 0.2, 0.93], [0.42, 0.95, 0.22, 0.9], [0.485, 0.92, 0.27, 0.83], [0.5, 0.86, 0.34, 0.7]],
    fen: [0.025, 0.05], flare: [0.025, 0.05], waist: 0.045, bow: [0.1, 0.08], crown: 0.03, crease: 1.4,
    cab: [-0.4, -0.2, -0.04, 0.09, 1.32, 0.8, 0.62], sideGlass: [-0.26, 0.045], spoiler: 'duck', hoodScoop: true, stripes: 'twin', wheel: 'muscle', chrome: true,
    grille: [[0, 0.52, 0.84, 0.52, 0.84, 0.76, 0, 0.76], [0, 0.32, 0.7, 0.32, 0.72, 0.42, 0, 0.42]], lampsInGrille: [0.46, 0.68], tail: [[0.14, 0.66, 0.4, 0.66, 0.4, 0.84, 0.14, 0.84], [0.46, 0.66, 0.74, 0.66, 0.74, 0.84, 0.46, 0.84]], exhaust: 'pair',
  },
  coupe: {
    st: [[-0.5, 0.74, 0.4, 0.78], [-0.485, 0.86, 0.27, 0.9], [-0.4, 0.93, 0.2, 0.95], [-0.25, 0.96, 0.165, 0.94], [-0.02, 0.93, 0.155, 0.88], [0.22, 0.95, 0.155, 0.83], [0.39, 0.92, 0.165, 0.75], [0.47, 0.82, 0.19, 0.64], [0.5, 0.66, 0.26, 0.5]],
    fen: [0.06, 0.065], flare: [0.035, 0.06], waist: 0.045, bow: [0.3, 0.16], crown: 0.035, crease: 1.0,
    cab: [-0.44, -0.17, -0.02, 0.21, 1.27, 0.76, 0.56], sideGlass: [-0.3, 0.15], spoiler: 'duck', wheel: 'twin5', splitter: true,
    head: [[0.42, 0.55, 0.74, 0.62, 0.74, 0.74, 0.46, 0.64]], drl: [[0.42, 0.535, 0.74, 0.605, 0.74, 0.62, 0.42, 0.55]],
    grille: [[0, 0.27, 0.36, 0.27, 0.42, 0.42, 0, 0.42], [0.5, 0.28, 0.72, 0.32, 0.72, 0.45, 0.52, 0.42]], tail: [[0.4, 0.74, 0.8, 0.76, 0.8, 0.85, 0.42, 0.82]], exhaust: 'pair', diffuser: true,
  },
  tuner: {
    st: [[-0.5, 0.82, 0.38, 0.82], [-0.488, 0.9, 0.24, 0.96], [-0.4, 0.95, 0.17, 1.0], [-0.25, 0.97, 0.145, 0.98], [0, 0.94, 0.135, 0.92], [0.24, 0.96, 0.135, 0.89], [0.4, 0.94, 0.14, 0.82], [0.48, 0.88, 0.15, 0.7], [0.5, 0.8, 0.2, 0.55]],
    fen: [0.045, 0.035], flare: [0.055, 0.07], waist: 0.03, bow: [0.2, 0.1], crown: 0.035, crease: 1.5,
    cab: [-0.42, -0.19, -0.02, 0.18, 1.35, 0.79, 0.61], sideGlass: [-0.32, 0.13], wing: [1.3, 0.92, 0.32], hoodVents: true, splitter: true, diffuser: true, wheel: 'twin7',
    head: [[0.46, 0.62, 0.8, 0.66, 0.8, 0.77, 0.5, 0.73]], drl: [[0.44, 0.605, 0.8, 0.645, 0.8, 0.66, 0.44, 0.62]],
    grille: [[0, 0.24, 0.42, 0.24, 0.5, 0.5, 0, 0.5], [0, 0.56, 0.4, 0.57, 0.42, 0.66, 0, 0.66], [0.58, 0.25, 0.8, 0.3, 0.8, 0.5, 0.6, 0.46]], roundTail: [[0.42, 0.075], [0.68, 0.085]], exhaust: 'quad',
  },
  gt: {
    st: [[-0.5, 0.72, 0.4, 0.76], [-0.485, 0.86, 0.26, 0.9], [-0.4, 0.94, 0.17, 0.95], [-0.25, 0.97, 0.14, 0.94], [-0.04, 0.92, 0.13, 0.87], [0.2, 0.95, 0.13, 0.84], [0.38, 0.93, 0.14, 0.77], [0.47, 0.82, 0.16, 0.64], [0.5, 0.64, 0.22, 0.48]],
    fen: [0.075, 0.075], flare: [0.04, 0.075], waist: 0.06, bow: [0.34, 0.2], crown: 0.04, crease: 1.1,
    cab: [-0.46, -0.21, -0.09, 0.1, 1.26, 0.74, 0.53], sideGlass: [-0.33, 0.045], spoiler: 'duck', splitter: true, diffuser: true, hoodVents: true, wheel: 'twin5', vents: true, sill: 'dark',
    head: [[0.4, 0.55, 0.7, 0.66, 0.74, 0.8, 0.52, 0.68]], drl: [[0.4, 0.535, 0.7, 0.64, 0.7, 0.66, 0.4, 0.555]],
    grille: [[0, 0.24, 0.5, 0.26, 0.6, 0.46, 0, 0.52]], bars: true, tail: [[0.38, 0.77, 0.78, 0.74, 0.8, 0.81, 0.4, 0.82]], exhaust: 'quad',
  },
  super: {
    st: [[-0.5, 0.82, 0.44, 0.86], [-0.485, 0.9, 0.28, 0.96], [-0.36, 0.96, 0.15, 0.98], [-0.2, 0.95, 0.12, 0.93], [0.02, 0.9, 0.115, 0.8], [0.22, 0.94, 0.115, 0.73], [0.38, 0.92, 0.12, 0.62], [0.47, 0.84, 0.13, 0.48], [0.5, 0.7, 0.17, 0.35]],
    fen: [0.095, 0.03], flare: [0.05, 0.075], waist: 0.075, bow: [0.38, 0.12], crown: 0.02, crease: 2.2,
    cab: [-0.42, -0.1, 0.02, 0.29, 1.14, 0.72, 0.47], sideGlass: [-0.17, 0.22], wing: [1.16, 0.88, 0.28], splitter: true, diffuser: true, intakes: true, louvres: true, wheel: 'blade', sill: 'dark',
    head: [[0.44, 0.44, 0.78, 0.6, 0.8, 0.68, 0.5, 0.53]], drl: [[0.42, 0.425, 0.78, 0.585, 0.78, 0.605, 0.42, 0.445]],
    grille: [[0.3, 0.19, 0.76, 0.22, 0.8, 0.42, 0.36, 0.36], [0, 0.17, 0.24, 0.17, 0.27, 0.26, 0, 0.27]], tail: [[0.3, 0.79, 0.84, 0.81, 0.84, 0.86, 0.34, 0.83]], rearMesh: true, exhaust: 'centre',
  },
  proto: {
    st: [[-0.5, 0.92, 0.36, 0.64], [-0.475, 0.96, 0.18, 0.76], [-0.32, 0.97, 0.1, 0.78], [-0.12, 0.94, 0.08, 0.68], [0.06, 0.93, 0.08, 0.62], [0.26, 0.96, 0.08, 0.62], [0.4, 0.95, 0.08, 0.54], [0.475, 0.92, 0.09, 0.4], [0.5, 0.84, 0.12, 0.27]],
    fen: [0.19, 0.12], flare: [0.02, 0.02], waist: 0.09, bow: [0.3, 0.06], crown: 0.05, crease: 1.4,
    cab: [-0.44, -0.1, 0.02, 0.2, 1.08, 0.46, 0.34], sideGlass: [-0.12, 0.16], wing: [1.14, 0.96, 0.36], fin: true, splitter: true, diffuser: true, stripes: 'twin', wheel: 'blade', darkCab: true, sill: 'dark', number: '7',
    head: [[0.52, 0.4, 0.86, 0.46, 0.86, 0.66, 0.6, 0.6]], drl: [[0.5, 0.38, 0.86, 0.44, 0.86, 0.46, 0.5, 0.4]],
    grille: [[0, 0.14, 0.42, 0.15, 0.38, 0.28, 0, 0.3]], tail: [[0.5, 0.6, 0.9, 0.62, 0.9, 0.67, 0.52, 0.65]], rearMesh: true, exhaust: 'none',
  },
  hyper: {
    st: [[-0.5, 0.82, 0.46, 0.84], [-0.483, 0.91, 0.28, 0.93], [-0.35, 0.96, 0.14, 0.95], [-0.18, 0.93, 0.11, 0.9], [0.02, 0.88, 0.105, 0.79], [0.22, 0.93, 0.105, 0.74], [0.38, 0.92, 0.11, 0.62], [0.475, 0.82, 0.12, 0.46], [0.5, 0.62, 0.17, 0.33]],
    fen: [0.11, 0.055], flare: [0.05, 0.085], waist: 0.095, bow: [0.42, 0.16], crown: 0.03, crease: 1.7,
    cab: [-0.46, -0.1, 0.03, 0.27, 1.13, 0.66, 0.43], sideGlass: [-0.15, 0.2], fin: true, splitter: true, diffuser: true, intakes: true, sill: 'accent', wheel: 'blade', spoiler: 'active', darkCab: true,
    head: [[0.46, 0.46, 0.76, 0.59, 0.78, 0.64, 0.48, 0.51]], drl: [[0.4, 0.34, 0.46, 0.34, 0.5, 0.5, 0.45, 0.5]],
    grille: [[0.26, 0.18, 0.74, 0.21, 0.76, 0.36, 0.34, 0.32], [0, 0.2, 0.17, 0.2, 0.13, 0.42, 0, 0.45]], tail: [[0, 0.8, 0.82, 0.77, 0.82, 0.805, 0, 0.83]], rearMesh: true, exhaust: 'centre',
  },
};

// --- helpers -----------------------------------------------------------------------------------

/** Smooth curve through [z, v...] rows; returns column c at z. */
function track(st, c) {
  return (z) => {
    let i = 0;
    while (i < st.length - 2 && z > st[i + 1][0]) i++;
    const a = st[Math.max(0, i - 1)], b = st[i], d = st[i + 1], e = st[Math.min(st.length - 1, i + 2)];
    const h = d[0] - b[0], t = clamp((z - b[0]) / h, 0, 1);
    const m0 = ((d[c] - a[c]) / (d[0] - a[0])) * h, m1 = ((e[c] - b[c]) / (e[0] - b[0])) * h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * b[c] + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * d[c] + (t3 - t2) * m1;
  };
}

/** Un-indexed triangles with normals smoothed only across edges flatter than `deg`. */
function creased(tris, deg = 32) {
  const n = tris.length / 9, fn = new Float32Array(n * 3), map = new Map(), lim = Math.cos((deg * Math.PI) / 180);
  const key = (i) => `${Math.round(tris[i] * 2000)},${Math.round(tris[i + 1] * 2000)},${Math.round(tris[i + 2] * 2000)}`;
  const keep = [];
  for (let t = 0; t < n; t++) {
    const o = t * 9;
    const ux = tris[o + 3] - tris[o], uy = tris[o + 4] - tris[o + 1], uz = tris[o + 5] - tris[o + 2];
    const vx = tris[o + 6] - tris[o], vy = tris[o + 7] - tris[o + 1], vz = tris[o + 8] - tris[o + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.hypot(x, y, z);
    if (l < 1e-9) continue;
    keep.push(t);
    fn[t * 3] = x / l; fn[t * 3 + 1] = y / l; fn[t * 3 + 2] = z / l;
    for (let k = 0; k < 3; k++) { const q = key(o + k * 3); if (!map.has(q)) map.set(q, []); map.get(q).push([t, l]); }
  }
  const pos = new Float32Array(keep.length * 9), nor = new Float32Array(keep.length * 9);
  keep.forEach((t, j) => {
    for (let k = 0; k < 3; k++) {
      const o = t * 9 + k * 3;
      let x = 0, y = 0, z = 0;
      for (const [f, a] of map.get(key(o))) {
        const d = fn[f * 3] * fn[t * 3] + fn[f * 3 + 1] * fn[t * 3 + 1] + fn[f * 3 + 2] * fn[t * 3 + 2];
        if (d >= lim) { x += fn[f * 3] * a; y += fn[f * 3 + 1] * a; z += fn[f * 3 + 2] * a; }
      }
      const l = Math.hypot(x, y, z) || 1, p = j * 9 + k * 3;
      pos[p] = tris[o]; pos[p + 1] = tris[o + 1]; pos[p + 2] = tris[o + 2];
      nor[p] = x / l; nor[p + 1] = y / l; nor[p + 2] = z / l;
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return g;
}

// 0 = full detail, 1 = light version for rivals, traffic and phones.
let LO = 0;

const quadTo = (out, a, b, c, d) => { out.push(...a, ...b, ...c, ...a, ...c, ...d); };

/** Closed rings joined into a skin, with flat ends. Rings run clockwise seen from the nose. */
function skin(rings, out = []) {
  const M = rings[0].length;
  for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < M; k++) {
    const j = (k + 1) % M;
    quadTo(out, rings[i][k], rings[i][j], rings[i + 1][j], rings[i + 1][k]);
  }
  for (const [r, flip] of [[rings[0], 0], [rings[rings.length - 1], 1]]) {
    const m = r.reduce((s, p) => [s[0] + p[0] / M, s[1] + p[1] / M, s[2] + p[2] / M], [0, 0, 0]);
    for (let k = 0; k < M; k++) { const j = (k + 1) % M; if (flip) out.push(...m, ...r[k], ...r[j]); else out.push(...m, ...r[j], ...r[k]); }
  }
  return out;
}

function tube(b, p, q, r, seg, color, inner = '#0b0c0d') {
  if (LO) seg = 7;
  const f = new THREE.Vector3(q[0] - p[0], q[1] - p[1], q[2] - p[2]).normalize();
  const u = new THREE.Vector3(0, 1, 0), s = new THREE.Vector3().crossVectors(f, u).normalize(), t = new THREE.Vector3().crossVectors(s, f);
  const P = (o, a, k) => [o[0] + (s.x * Math.cos(a) + t.x * Math.sin(a)) * k, o[1] + (s.y * Math.cos(a) + t.y * Math.sin(a)) * k, o[2] + (s.z * Math.cos(a) + t.z * Math.sin(a)) * k];
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * 6.28319, c = ((i + 1) / seg) * 6.28319;
    b.quad(P(p, a, r), P(q, a, r), P(q, c, r), P(p, c, r), color);
    b.quad(P(p, c, r), P(q, c, r), P(q, a, r), P(p, a, r), color);
    b.tri(P(q, a, r * 0.8), P(q, c, r * 0.8), q, inner); b.tri(P(q, c, r * 0.8), P(q, a, r * 0.8), q, inner);
    b.quad(P(q, a, r), P(q, c, r), P(q, c, r * 0.8), P(q, a, r * 0.8), color); b.quad(P(q, c, r), P(q, a, r), P(q, a, r * 0.8), P(q, c, r * 0.8), color);
  }
}

// --- wheels ------------------------------------------------------------------------------------

function wheelGeometry(r, w, style) {
  const b = new Builder(), seg = LO ? 14 : 30, tyre = '#1b1c1f', wall = '#232428';
  const metal = { wire: '#d5dadd', muscle: '#c4cacd', rally: '#f3f1ea', twin5: '#aab1b7', twin7: '#8f8468', blade: '#4a5057', f1: '#2b2e33' }[style] || '#aab1b7';
  const R = r * (style === 'wire' ? 0.66 : style === 'f1' ? 0.66 : style === 'rally' || style === 'muscle' ? 0.68 : 0.76), h = w / 2;
  // Tyre profile from inner bead over the tread to the outer bead: [offset across, radius].
  const prof = [[-h * 0.82, R], [-h * 0.98, R + (r - R) * 0.45], [-h * 0.92, r * 0.975], [-h * 0.72, r], [h * 0.72, r], [h * 0.92, r * 0.975], [h * 0.98, R + (r - R) * 0.45], [h * 0.82, R]];
  const P = (q, a) => [Math.sin(a) * q[1], q[0], Math.cos(a) * q[1]];
  const ring = (p, q, col) => { for (let i = 0; i < seg; i++) { const a = (i / seg) * 6.28319, c = ((i + 1) / seg) * 6.28319; b.quad(P(p, a), P(p, c), P(q, c), P(q, a), col); } };
  for (let i = 0; i < prof.length - 1; i++) ring(prof[i], prof[i + 1], i === 3 ? tyre : wall);
  for (const s of [1, -1]) {
    const face = h * 0.82;
    const rr = (p, q, col) => (s > 0 ? ring(p, q, col) : ring(q, p, col));
    rr([s * face, R], [s * (face + 0.006), R * 0.985], metal); // rim edge
    rr([s * (face + 0.006), R * 0.985], [s * (face - 0.012), R * 0.92], metal);
    rr([s * (face - 0.012), R * 0.92], [s * (face - w * 0.34), R * 0.86], style === 'blade' ? '#33373c' : '#70777d'); // barrel
    rr([s * (face - w * 0.34), R * 0.86], [s * (face - w * 0.34), 0.0001], '#101113');
    rr([s * (face - w * 0.3), R * 0.7], [s * (face - w * 0.3), R * 0.3], '#8a8f94'); // brake disc
    const spoke = (a, r0, r1, w0, w1, y0, y1, th = 0.03) => {
      const c = Math.cos(a), sn = Math.sin(a), pt = (rad, off, y) => [sn * rad + c * off, s * y, c * rad - sn * off];
      const A = pt(r0, -w0, y0), B = pt(r0, w0, y0), C = pt(r1, w1, y1), D = pt(r1, -w1, y1);
      const A2 = pt(r0, -w0 * 1.15, y0 - th), B2 = pt(r0, w0 * 1.15, y0 - th), C2 = pt(r1, w1 * 1.15, y1 - th), D2 = pt(r1, -w1 * 1.15, y1 - th);
      const q = (x, y, z, k) => (s > 0 ? b.quad(x, y, z, k, metal) : b.quad(k, z, y, x, metal));
      q(D, C, B, A); q(A2, D2, D, A); q(B, C, C2, B2);
    };
    const y0 = face - w * 0.1, y1 = face - 0.012, rim = R * 0.93;
    if (style === 'wire') for (let i = 0, n = LO ? 10 : 22; i < n; i++) spoke((i / n) * 6.28319 + (i % 2 ? 0.1 : -0.1), R * 0.2, rim, 0.005, 0.005, face - w * (i % 2 ? 0.02 : 0.2), y1, 0.008);
    else if (style === 'rally') { for (let i = 0; i < 8; i++) spoke((i / 8) * 6.28319, R * 0.15, rim, R * 0.075, R * 0.11, y0, y1); } else if (style === 'muscle') { for (let i = 0; i < 5; i++) spoke((i / 5) * 6.28319, R * 0.12, rim, R * 0.15, R * 0.2, y0 - 0.02, y1); } else if (style === 'twin5') { for (let i = 0; i < 5; i++) for (const o of [-0.15, 0.15]) spoke((i / 5) * 6.28319 + o, R * 0.16, rim, R * 0.05, R * 0.055, y0, y1); } else if (style === 'twin7') { for (let i = 0; i < 7; i++) for (const o of [-0.1, 0.1]) spoke((i / 7) * 6.28319 + o, R * 0.16, rim, R * 0.035, R * 0.05, y0, y1); } else for (let i = 0; i < 9; i++) spoke((i / 9) * 6.28319, R * 0.14, rim, R * 0.045, R * 0.1, y0 - 0.01, y1, 0.045);
    const hub = R * (style === 'wire' ? 0.2 : 0.19), hy = y0 + 0.012;
    rr([s * hy, hub * 0.7], [s * hy, 0.0001], style === 'blade' || style === 'f1' ? '#d8372a' : '#d9dde0');
    rr([s * (hy - 0.025), hub], [s * hy, hub * 0.7], metal);
  }
  const g = b.geometry();
  g.rotateZ(-Math.PI / 2);
  return g;
}

// --- bodies ------------------------------------------------------------------------------------

function buildBody(c) {
  const S = SHAPES[c.body], L = c.len, W = c.wid / 2, r = c.wheel, R = r * 1.13;
  const wz = [c.wb / 2, -c.wb / 2].map((z) => z + 0.015 * L);
  const fw = track(S.st, 1), fb = track(S.st, 2), ft = track(S.st, 3);
  // Wings always clear the tyres, even where the bonnet is lower than the wheel.
  const fen = wz.map((z, i) => Math.max(S.fen[i], r + R + 0.035 - ft(z / L)));
  const near = (z, w, s) => Math.exp(-(((z - w) / s) ** 2));
  const paint = [], roof = [], glass = [], trim = new Builder(), accent = new Builder(), lights = new Builder(), tails = new Builder();
  const DARK = '#0c0d0f', CARBON = '#1a1c1f', CHROME = '#dfe4e7';

  /** Half cross-section at z (metres), bottom centre to top centre. */
  const cacheS = new Map();
  const section = (z, arch = true) => {
    const k = z.toFixed(4) + arch;
    if (cacheS.has(k)) return cacheS.get(k);
    const n = z / L, front = near(z, wz[0], r * 1.7), rear = near(z, wz[1], r * 1.8), mid = smoothstep(0.75, 0, Math.abs(z - (wz[0] + wz[1]) / 2) / (c.wb / 2));
    const w = fw(n) * W + front * S.flare[0] + rear * S.flare[1], yb = fb(n), yt = ft(n), H = yt - yb;
    const taper = smoothstep(0.5, 0.34, Math.abs(n)), rise = (front * fen[0] + rear * fen[1]) * taper, pull = mid * S.waist;
    const cr = 0.007 * S.crease;
    const p = [
      [0, yb], [0.8 * w - pull * 0.5, yb], [0.93 * w - pull * 0.6, yb + 0.03], [0.965 * w - pull, yb + H * 0.16], [0.955 * w - pull * 1.15, yb + H * 0.36],
      [0.975 * w - pull * 0.8, yb + H * 0.54], [0.995 * w - pull * 0.15 + cr, yb + H * 0.665], [0.99 * w - pull * 0.1 - cr, yb + H * 0.7],
      [0.965 * w, yb + H * 0.83 + rise * 0.62], [0.91 * w, yb + H * 0.94 + rise * 0.95], [0.82 * w, yt - 0.005 + rise], [0.7 * w, yt + rise * 0.74 + S.crown * 0.1],
      [0.55 * w, yt + rise * 0.24 + S.crown * 0.35], [0.3 * w, yt + S.crown * 0.78], [0, yt + S.crown],
    ];
    if (arch) for (const a of wz) {
      const d = Math.abs(z - a);
      if (d >= R) continue;
      const ya = r + Math.sqrt(R * R - d * d);
      p.forEach((q, i) => {
        if (!i) q[1] = Math.max(q[1], Math.min(ya, yt - 0.06));
        else if (i < 12 && q[1] < ya + i * 0.004) q[1] = ya + i * 0.004;
      });
    }
    cacheS.set(k, p);
    return p;
  };
  const bow = (z, fx) => {
    const n = z / L;
    return -S.bow[0] * fx * fx * smoothstep(0.2, 0.5, n) + S.bow[1] * fx * fx * smoothstep(-0.24, -0.5, n);
  };

  // Rows, packed closer round the wheel openings and at both ends.
  const zs = new Set();
  const nz = LO ? 16 : 44, na = LO ? 7 : 16;
  for (let i = 0; i <= nz; i++) zs.add(lerp(-0.5, 0.5, i / nz) * L);
  for (const n of LO ? [-0.488, 0.488] : [-0.496, -0.492, -0.486, -0.478, 0.478, 0.486, 0.492, 0.496]) zs.add(n * L);
  for (const a of wz) {
    for (let i = 0; i <= na; i++) zs.add(a - Math.cos((i / na) * Math.PI) * R * 0.9999);
    zs.add(a - R - 0.001); zs.add(a + R + 0.001);
  }
  const rows = [...zs].sort((a, b) => a - b).filter((z, i, l) => !i || z - l[i - 1] > 0.0008);
  const ringAt = (z) => {
    const p = section(z), w = Math.max(...p.map((q) => q[0])) || 1;
    const pt = (q, s) => [s * q[0], q[1], z + bow(z, q[0] / w)];
    const out = p.map((q) => pt(q, 1));
    for (let i = p.length - 2; i > 0; i--) out.push(pt(p[i], -1));
    return out;
  };
  skin(rows.map(ringAt), paint);

  // --- projections onto the skin ---
  const topY = (x, z) => {
    const p = section(z, false), a = Math.abs(x);
    for (let i = p.length - 1; i > 6; i--) if (a <= p[i - 1][0]) { const t = (a - p[i][0]) / Math.max(1e-6, p[i - 1][0] - p[i][0]); return lerp(p[i][1], p[i - 1][1], t); }
    return p[8][1];
  };
  const sideX = (y, z) => {
    const p = section(z, false);
    let best = -1;
    for (let i = 1; i < p.length - 1; i++) {
      const [x0, y0] = p[i], [x1, y1] = p[i + 1];
      if ((y - y0) * (y - y1) <= 0 && Math.abs(y1 - y0) > 1e-6) best = Math.max(best, lerp(x0, x1, (y - y0) / (y1 - y0)));
    }
    return best;
  };
  const endZ = (x, y, dir) => {
    // Walk in from the end until the section contains (x, y), then refine.
    const has = (z) => { const h = sideX(y, z); return h >= Math.abs(x) && y <= topY(x, z) + 0.002; };
    let out = dir * L * 0.4999, z = out;
    for (let i = 0; i < 60 && !has(z); i++) { out = z; z -= dir * L * 0.006; }
    let inn = z;
    for (let i = 0; i < 12; i++) { const m = (out + inn) / 2; if (has(m)) inn = m; else out = m; }
    const w = Math.max(...section(inn, false).map((q) => q[0]));
    return inn + bow(inn, Math.abs(x) / w);
  };
  const endPt = (x, y, dir, o) => {
    for (let i = 0; i < 24; i++) {
      const z = endZ(x, y, dir);
      if (L / 2 - Math.abs(z) < 0.36 || x < 0.1) return [x, y, z + dir * o];
      x *= 0.975; y *= 0.997;
    }
    return [x, y, endZ(x, y, dir) + dir * o];
  };
  const mir = (p, s) => { p[0] *= s; return p; };
  /** Lays a quad given in projection coordinates onto the body. fn maps (u, v) to a 3D point. */
  const lay = (dst, q, fn, color, nu = 8, nv = 4, want = null) => {
    if (LO) { nu = Math.ceil(nu / 3); nv = Math.ceil(nv / 4); }
    const P = (s, t) => { const u = lerp(lerp(q[0], q[2], s), lerp(q[6], q[4], s), t), v = lerp(lerp(q[1], q[3], s), lerp(q[7], q[5], s), t); return fn(u, v); };
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const a = P(i / nu, j / nv), b = P((i + 1) / nu, j / nv), d = P((i + 1) / nu, (j + 1) / nv), e = P(i / nu, (j + 1) / nv);
      const n = [(b[1] - a[1]) * (e[2] - a[2]) - (b[2] - a[2]) * (e[1] - a[1]), (b[2] - a[2]) * (e[0] - a[0]) - (b[0] - a[0]) * (e[2] - a[2]), (b[0] - a[0]) * (e[1] - a[1]) - (b[1] - a[1]) * (e[0] - a[0])];
      if (n[0] * want[0] + n[1] * want[1] + n[2] * want[2] >= 0) dst.quad(a, b, d, e, color); else dst.quad(e, d, b, a, color);
    }
  };
  const onFront = (dst, q, col, o = 0.008, nu, nv) => { for (const s of [1, -1]) lay(dst, q, (x, y) => mir(endPt(x, y, 1, o), s), col, nu, nv, [0, 0, 1]); };
  const onRear = (dst, q, col, o = 0.008, nu, nv) => { for (const s of [1, -1]) lay(dst, q, (x, y) => mir(endPt(x, y, -1, o), s), col, nu, nv, [0, 0, -1]); };
  const onTop = (dst, q, col, o = 0.006, nu = 3, nv = 10, both = true) => { for (const s of both ? [1, -1] : [1]) lay(dst, q, (x, z) => [s * x, topY(x, z) + o, z + bow(z, x / (fw(z / L) * W))], col, nu, nv, [0, 1, 0]); };
  const onSide = (dst, q, col, o = 0.006, nu = 10, nv = 3) => { for (const s of [1, -1]) lay(dst, q, (z, y) => [s * (sideX(y, z) + o), y, z + bow(z, 1)], col, nu, nv, [s, 0, 0]); };

  // Floor and wheel wells, so nothing shows through the openings.
  const inner = Math.min(...wz.map((z) => Math.max(...section(z, false).map((q) => q[0])))) - (S.tw || 0.26) - 0.05;
  trim.box(0, 0.16, 0, inner * 2, 0.2, wz[0] - wz[1], DARK, { bottom: true });
  for (const z of wz) trim.box(0, 0.16, z, inner * 2, Math.min(0.62, ft((z + R) / L) - 0.1, ft((z - R) / L) - 0.1) - 0.16, R * 2, DARK, { bottom: true });

  const outer = Math.max(...section(wz[0], false).map((q) => q[0])), outerR = Math.max(...section(wz[1], false).map((q) => q[0]));

  // --- cabin ---
  let roofY = null;
  const belt = (z) => topY(Math.min(S.cab ? S.cab[5] * W : 0.5, fw(z / L) * W * 0.9), z) - 0.02;
  if (S.cab) {
    const [z0, z1, z2, z3, yR, wB, wT] = S.cab, yb0 = topY(0, z0 * L) - 0.03, yb3 = topY(0, z3 * L) - 0.03;
    // Centre line from the foot of the rear window over the roof to the foot of the windscreen.
    const pts = [[z0 * L, yb0], [lerp(z0, z1, 0.55) * L, lerp(yb0, yR, 0.68)], [z1 * L, yR - 0.012], [lerp(z1, z2, 0.5) * L, yR + 0.012], [z2 * L, yR - 0.008], [lerp(z2, z3, 0.5) * L, lerp(yR, yb3, 0.42)], [z3 * L, yb3]];
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const curve = pts.map((p, i) => [cum[i], p[0], p[1]]), cz = track(curve, 1), cy = track(curve, 2), T = cum[cum.length - 1];
    const half = (y, z) => lerp(wB, wT, smoothstep(0, 1, clamp((y - lerp(yb0, yb3, 0.5)) / (yR - lerp(yb0, yb3, 0.5)), 0, 1)) * 0.75 + clamp((y - lerp(yb0, yb3, 0.5)) / (yR - lerp(yb0, yb3, 0.5)), 0, 1) * 0.25) * W * (z < z0 * L + 0.3 ? 0.97 : 1);
    roofY = (x, z) => {
      let a = cum[1], b = cum[5];
      for (let i = 0; i < 18; i++) { const m = (a + b) / 2; if (cz(m) < z) a = m; else b = m; }
      const y = cy(a), u = x / half(y, z);
      return y - 0.05 * u * u;
    };
    const N = LO ? 16 : 44, M = LO ? 6 : 14, tz1 = cum[2], tz2 = cum[4];
    const P = (i, j) => {
      const t = (i / N) * T, y = cy(t), z = cz(t), w = half(y, z), u = (j / M) * 2 - 1, f = t < tz1 ? 1 - t / tz1 : t > tz2 ? (t - tz2) / (T - tz2) : 0;
      const sweep = (t < tz1 ? 0.16 : -0.2) * f * u * u;
      return [u * w, y - 0.05 * u * u * (1 - f) - 0.035 * Math.abs(u) ** 6, z + sweep];
    };
    const e0 = S.darkCab ? 0.0 : 1;
    for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) {
      const t = ((i + 0.5) / N) * T, u = Math.abs(((j + 0.5) / M) * 2 - 1);
      const isRoof = t > tz1 - 0.02 && t < tz2 + 0.02, pillar = u > 0.86;
      const dst = isRoof || pillar ? (S.darkCab && !isRoof ? null : e0 || isRoof ? roof : null) : glass;
      const a = P(i, j), b = P(i, j + 1), d = P(i + 1, j + 1), e = P(i + 1, j);
      if (dst) quadTo(dst, a, e, d, b); else trim.quad(a, e, d, b, CARBON);
    }
    // Side windows between the roof edge and the belt line.
    const [g0, g1] = (S.sideGlass || [z1, z2]).map((z) => z * L);
    for (const s of [0, 1]) for (let i = 0; i < N; i++) {
      const K = LO ? 4 : 8, E = [P(i, s ? M : 0), P(i + 1, s ? M : 0)], F = E.map((e) => { const z = e[2], b = Math.min(belt(z), e[1]); return [(s ? 1 : -1) * wB * W, b, z]; });
      for (let k = 0; k < K; k++) {
        const at = (n, v) => { const e = E[n], f = F[n], q = v * v * 0.35 + v * 0.65; return [lerp(e[0], f[0], q), lerp(e[1], f[1], v), lerp(e[2], f[2], v)]; };
        const a = at(0, k / K), b = at(1, k / K), d = at(1, (k + 1) / K), e = at(0, (k + 1) / K), zc = (a[2] + d[2]) / 2, tall = E[0][1] - F[0][1];
        const bp = Math.abs(zc - lerp(g0, g1, 0.36)) < 0.045;
        const isGlass = k > 0 && zc > g0 && zc < g1 && tall > 0.09 && !bp;
        const q = s ? [a, b, d, e] : [a, e, d, b];
        if (isGlass) quadTo(glass, ...q); else if (S.darkCab || (bp && k > 0) || (zc > g0 && zc < g1 && k > 0)) trim.quad(...q, CARBON); else quadTo(roof, ...q);
      }
    }
    // Mirrors.
    const mz = (z3 - 0.055) * L, mx = Math.max(wB * W, 0.9 * fw(mz / L) * W), my = topY(mx * 0.95, mz) + 0.07;
    for (const s of [-1, 1]) {
      trim.beam([s * (mx - 0.12), my - 0.05, mz], [s * (mx + 0.06), my + 0.02, mz - 0.01], 0.035, CARBON);
      accent.blob(s * (mx + 0.1), my + 0.05, mz, 0.1, 0.06, 0.065, c.color, { jag: 0, detail: 2, shade: 0 });
      trim.box(s * (mx + 0.1), my + 0.005, mz - 0.062, 0.15, 0.085, 0.012, '#5c6a72');
    }
  }

  // --- faces ---
  for (const q of S.grille || []) onFront(trim, q, DARK, 0.007, 10, 4);
  if (S.bars) for (let i = 0; i < 3; i++) onFront(trim, [0, 0.31 + i * 0.055, 0.5, 0.325 + i * 0.05, 0.5, 0.337 + i * 0.05, 0, 0.322 + i * 0.055], '#6d757b', 0.014, 10, 1);
  for (const q of S.head || []) { onFront(trim, q, '#1d2226', 0.008, 8, 4); const m = [0, 2, 4, 6].reduce((s, i) => [s[0] + q[i] / 4, s[1] + q[i + 1] / 4], [0, 0]); for (const k of [-0.24, 0.24]) { const x = m[0] + k * (q[2] - q[0]), y = m[1] + k * (q[3] - q[1]); onFront(lights, [x - 0.05, y - 0.034, x + 0.05, y - 0.02, x + 0.05, y + 0.036, x - 0.05, y + 0.022], '#ffffff', 0.016, 3, 2); } }
  for (const q of S.drl || []) onFront(lights, q, '#ffffff', 0.014, 10, 1);
  for (const q of S.tail || []) {
    onRear(trim, q.map((v, i) => v + (i % 2 ? (i > 3 ? 0.014 : -0.014) : 0)), DARK, 0.006, 10, 3);
    onRear(tails, q, '#ffffff', 0.014, 10, 3);
  }
  const roundLamp = (dst, x, y, rad, dir, col, bezel) => {
    const z = endZ(x, y, dir);
    for (const s of [-1, 1]) {
      const p = [s * x, y, z - dir * 0.05], q = [s * x, y, z + dir * 0.03];
      tube(trim, p, q, rad, 18, bezel, DARK);
      dst.blob(s * x, y, z + dir * 0.015, rad * 0.8, rad * 0.8, 0.035, col, { jag: 0, detail: 2, shade: 0 });
    }
  };
  for (const [x, rad] of S.roundTail || []) roundLamp(tails, x, 0.79, rad, -1, '#ffffff', CARBON);
  if (S.lampsInGrille) for (const x of S.lampsInGrille) roundLamp(lights, x, 0.64, 0.085, 1, '#ffffff', CHROME);
  if (S.round) {
    // Pontoon headlamps faired into the wings.
    for (const s of [-1, 1]) {
      const x = 0.66 * W, z = 0.43 * L, y = 0.68;
      accent.blob(s * x, y, z - 0.07, 0.125, 0.125, 0.22, c.color, { jag: 0, detail: 3, shade: 0 });
      tube(trim, [s * x, y, z + 0.04], [s * x, y, z + 0.125], 0.112, 20, CHROME, '#f5f3ea');
      lights.blob(s * x, y, z + 0.115, 0.094, 0.094, 0.045, '#ffffff', { jag: 0, detail: 2, shade: 0 });
      lights.blob(s * 0.42, 0.42, endZ(0.42, 0.42, 1), 0.04, 0.04, 0.03, '#ffffff', { jag: 0, detail: 1, shade: 0 });
      roundLamp(tails, 0.46, 0.55, 0.055, -1, '#ffffff', CHROME);
    }
    for (let i = -5; i <= 5; i++) { const x = i * 0.05; trim.beam([x, 0.37, endZ(x, 0.37, 1) + 0.015], [x, 0.5, endZ(x, 0.5, 1) + 0.015], 0.011, CHROME); }
    onFront(trim, [0, 0.505, 0.29, 0.495, 0.29, 0.515, 0, 0.525], CHROME, 0.02, 8, 1);
  }
  const bumper = (dir, y, xm, col, h = 0.07) => {
    let prev = null;
    for (let i = -10; i <= 10; i++) {
      const x = (i / 10) * xm, p = [x, y, endZ(x, y, dir) + dir * 0.05];
      if (prev) trim.beam(prev, p, h, col);
      prev = p;
    }
  };
  if (S.chrome) { bumper(1, c.body === 'roadster' ? 0.37 : 0.46, fw(0.48) * W * 0.97, CHROME); bumper(-1, c.body === 'roadster' ? 0.42 : 0.52, fw(-0.48) * W * 0.97, CHROME); }
  onRear(trim, [0, 0.5, 0.23, 0.5, 0.23, 0.61, 0, 0.61], '#f1efe6', 0.012, 2, 1);
  if (S.rearMesh) onRear(trim, [0, 0.52, 0.8, 0.54, 0.78, 0.76, 0, 0.78], '#141518', 0.004, 12, 4);

  // --- shut lines, handles, sills ---
  const line = (q, dst = trim) => LO || onSide(dst, q, '#0e0f11', 0.003, 1, 8);
  const lineH = (z0, z1, y0, y1) => LO || onSide(trim, [z0, y0, z1, y0, z1, y1, z0, y1], '#0e0f11', 0.003, 14, 1);
  const sill = (z) => section(z, false)[0][1], dz0 = wz[1] + R * (S.open ? 1.35 : 1.12), dz1 = wz[0] - R * (S.intakes || S.open ? 1.3 : 1.18);
  const doorTop = (z) => section(z, false)[9][1] - 0.01;
  for (const z of [dz0, dz1]) { const a = sill(z) + 0.1, b = doorTop(z); line([z - 0.005, a, z + 0.005, a, z + 0.005, b, z - 0.005, b]); }
  { const y = sill((dz0 + dz1) / 2) + 0.1; lineH(dz0, dz1, y - 0.004, y + 0.004); }
  { const z = dz0 + 0.2, y = section(z, false)[7][1] + 0.03; onSide(trim, [z - 0.08, y - 0.013, z + 0.08, y - 0.013, z + 0.08, y + 0.013, z - 0.08, y + 0.013], S.chrome ? CHROME : CARBON, 0.018, 3, 1); }
  const sc = S.sill === 'accent' ? c.accent : CARBON, sb = S.sill === 'accent' ? accent : trim;
  for (const s of [-1, 1]) {
    let prev = null;
    for (let i = 0; i <= 8; i++) { const z = lerp(wz[1] + R * 1.04, wz[0] - R * 1.04, i / 8), p = section(z, false), q = [s * (p[2][0] + (S.sill ? 0.035 : 0.004)), p[2][1] - 0.01, z]; if (prev) sb.beam(prev, q, S.sill ? 0.07 : 0.05, sc); prev = q; }
  }
  // Bonnet and boot.
  const hoodZ0 = S.cab ? (S.cab[3] + 0.012) * L : 0.09 * L, hoodZ1 = 0.435 * L, hx = fw(0.3) * W * 0.66;
  if (!LO) for (const x of [hx]) onTop(trim, [x - 0.004, hoodZ0, x + 0.004, hoodZ0, x * 0.86 + 0.004, hoodZ1, x * 0.86 - 0.004, hoodZ1], '#0e0f11', 0.003, 1, 16);
  if (!LO) onTop(trim, [0, hoodZ1 - 0.005, hx * 0.86, hoodZ1 - 0.005, hx * 0.86, hoodZ1 + 0.005, 0, hoodZ1 + 0.005], '#0e0f11', 0.003, 10, 1);
  if (S.hoodVents) for (const k of [0, 1, 2]) onTop(trim, [0.2, (0.2 + k * 0.022) * L, 0.42, (0.19 + k * 0.022) * L, 0.42, (0.2 + k * 0.022) * L, 0.2, (0.21 + k * 0.022) * L], DARK, 0.006, 4, 1);
  if (S.vents) for (const k of [0, 1, 2]) { const z = wz[0] - R * 1.22 - k * 0.055, y = 0.5; onSide(trim, [z - 0.015, y, z + 0.015, y, z + 0.03, y + 0.17, z, y + 0.17], S.chrome ? '#9aa1a6' : DARK, 0.006, 1, 4); }
  if (S.intakes) onSide(trim, [dz0 - 0.24, 0.36, dz0 + 0.1, 0.42, dz0 - 0.02, 0.72, dz0 - 0.24, 0.7], DARK, 0.008, 6, 5);
  if (S.louvres) for (let k = 0; k < 6; k++) { const z = (S.cab[0] + 0.02 + k * 0.028) * L, w = 0.42; trim.box(0, topY(0, z) + 0.015 + k * 0.028, z, w * 2 * (1 - k * 0.03), 0.02, 0.1, CARBON); }

  // --- stripes and race dress ---
  const onRoof = (q) => { for (const s of [1, -1]) lay(accent, q, (x, z) => [s * x, roofY(x, z) + 0.007, z], c.accent, 4, 14, [0, 1, 0]); };
  if (S.stripes === 'twin') {
    const cz0 = S.cab ? S.cab[0] * L : 0, cz1 = S.cab ? S.cab[3] * L : 0;
    for (const [a, b] of [[-0.47 * L, cz0 - 0.02], [cz1 + 0.03, 0.47 * L]]) if (b - a > 0.15) onTop(accent, [0.07, a, 0.27, a, 0.27, b, 0.07, b], c.accent, 0.008, 3, 18);
    if (S.cab && !S.darkCab) onRoof([0.07, S.cab[1] * L, 0.27, S.cab[1] * L, 0.27, S.cab[2] * L, 0.07, S.cab[2] * L]);
  }
  if (S.livery) {
    onSide(accent, [wz[1] + R * 1.2, 0.42, wz[0] - R * 1.35, 0.42, wz[0] - R * 1.1, 0.66, wz[1] + R * 1.7, 0.66], c.accent, 0.005, 16, 5);
    onTop(accent, [0, hoodZ0 + 0.05, 0.3, hoodZ0 + 0.05, 0.2, hoodZ1, 0, hoodZ1], c.accent, 0.006, 4, 14);
    onRoof([0, S.cab[1] * L, 0.28, S.cab[1] * L, 0.28, S.cab[2] * L, 0, S.cab[2] * L]);
    for (const s of [-1, 1]) { const z = 0, x = sideX(0.62, z); for (const [dx] of [[0]]) trim.quad(...(s > 0 ? [[x + 0.012, 0.4, z + 0.24 + dx], [x + 0.012, 0.4, z - 0.24], [sideX(0.8, z) + 0.012, 0.8, z - 0.24], [sideX(0.8, z) + 0.012, 0.8, z + 0.24]] : [[-x - 0.012, 0.4, z - 0.24], [-x - 0.012, 0.4, z + 0.24], [-sideX(0.8, z) - 0.012, 0.8, z + 0.24], [-sideX(0.8, z) - 0.012, 0.8, z - 0.24]]), '#f7f5ee'); }
  }

  // --- aero and hardware ---
  if (S.splitter) {
    let prev = null;
    const y = section(0.47 * L, false)[0][1] - 0.03;
    for (let i = -12; i <= 12; i++) {
      const x = (i / 12) * fw(0.46) * W * 0.95, z = endPt(Math.min(Math.abs(x), fw(0.495) * W * 0.94), y + 0.09, 1, 0.05)[2], zi = z - 0.45;
      if (prev) { trim.quad([prev[0], y + 0.02, prev[1]], [x, y + 0.02, z], [x, y + 0.02, zi], [prev[0], y + 0.02, prev[1] - 0.45], CARBON); trim.quad([prev[0], y - 0.012, prev[1]], [x, y - 0.012, z], [x, y + 0.02, z], [prev[0], y + 0.02, prev[1]], S.sill === 'accent' ? c.accent : CARBON); }
      prev = [x, z];
    }
  }
  const yRear = fb(-0.485), tw = fw(-0.48) * W;
  if (S.diffuser) {
    trim.box(0, yRear - 0.1, -L / 2 + 0.2, tw * 1.55, 0.13, 0.34, DARK);
    for (let i = -3; i <= 3; i++) trim.box(i * tw * 0.22, yRear - 0.14, -L / 2 + 0.17, 0.018, 0.2, 0.36, CARBON);
  } else if (!S.chrome) onRear(trim, [0, yRear + 0.02, tw * 0.8, yRear + 0.02, tw * 0.8, yRear + 0.13, 0, yRear + 0.13], CARBON, 0.01, 10, 2);
  const ex = { pair: [[0.5, 0.045]], quad: [[0.46, 0.045], [0.58, 0.045]], one: [[0.42, 0.055]], centre: [[0.07, 0.055]] }[S.exhaust] || (S.open ? [[0.42, 0.03]] : []);
  const exY = S.exhaust === 'centre' ? yRear + 0.12 : yRear - 0.015;
  for (const [x, rad] of ex) for (const s of S.exhaust === 'one' ? [1] : [-1, 1]) { const z = endZ(x, Math.max(exY, yRear + 0.04), -1); tube(trim, [s * x, exY, z + 0.2], [s * x, exY, z - 0.05], rad, 14, '#c2c8cc'); }
  if (S.hoodScoop) {
    const z = 0.25 * L, y = topY(0, z), hw = 0.24;
    skin([[z - 0.34, 0.012, 0.86], [z - 0.12, 0.05, 1], [z + 0.1, 0.075, 1], [z + 0.17, 0.07, 0.96]].map(([zz, h, k]) => { const yy = topY(0, zz) - 0.03; return [[0, yy, zz], [hw * k, yy, zz], [hw * k, yy + h * 0.6, zz], [hw * k * 0.86, yy + 0.03 + h, zz], [0, yy + 0.03 + h, zz], [-hw * k * 0.86, yy + 0.03 + h, zz], [-hw * k, yy + h * 0.6, zz], [-hw * k, yy, zz]]; }), paint);
    trim.box(0, y - 0.01, z + 0.168, hw * 1.6, 0.066, 0.02, DARK);
  }
  if (S.roofScoop) { const z = (S.cab[2] - 0.05) * L; accent.box(0, S.cab[4] - 0.01, z - 0.12, 0.34, 0.1, 0.34, c.color); trim.box(0, S.cab[4] + 0.005, z + 0.052, 0.28, 0.07, 0.012, DARK); }
  if (S.spoiler === 'duck') { let prev = null; for (let i = -12; i <= 12; i++) { const x = (i / 12) * tw * 0.98, z = endZ(Math.abs(x) * 0.96, 0.8, -1) + 0.06, y = topY(x, -0.47 * L); const cur = [[x, y - 0.02, z + 0.2], [x, y + 0.055, z - 0.03], [x, y - 0.03, z - 0.01]]; if (prev) { accent.quad(prev[0], cur[0], cur[1], prev[1], c.color); accent.quad(cur[0], prev[0], prev[1], cur[1], c.color); accent.quad(prev[1], cur[1], cur[2], prev[2], c.color); accent.quad(cur[1], prev[1], prev[2], cur[2], c.color); } prev = cur; } }
  if (S.spoiler === 'roof') accent.box(0, S.cab[4] - 0.045, S.cab[1] * L - 0.17, S.cab[6] * W * 1.92, 0.035, 0.32, c.color, { bottom: true });
  if (S.spoiler === 'active') { accent.box(0, 1.02, -L / 2 + 0.24, tw * 1.75, 0.03, 0.26, c.color, { bottom: true }); for (const s of [-1, 1]) trim.box(s * tw * 0.5, 0.86, -L / 2 + 0.28, 0.04, 0.17, 0.12, CARBON); }
  if (S.wing) {
    const [y, wf, d, where] = S.wing, z = where === 'roof' ? S.cab[1] * L - 0.24 : -L / 2 + 0.16, half = c.wid * wf * 0.5, col = c.accent || c.color;
    // A cambered blade.
    const foil = [[0.5, 0], [0.3, 0.028], [0, 0.04], [-0.3, 0.05], [-0.5, 0.075], [-0.48, 0.06], [-0.1, 0.012], [0.3, 0]];
    const t = [];
    skin([-1, -0.5, 0, 0.5, 1].map((k) => foil.map(([a, b]) => [k * half, y + b, z + a * d]).reverse()), t);
    for (let i = 0; i < t.length; i += 9) { const q = t.slice(i, i + 9); accent.tri(q.slice(0, 3), q.slice(3, 6), q.slice(6, 9), col); accent.tri(q.slice(6, 9), q.slice(3, 6), q.slice(0, 3), col); }
    for (const s of [-1, 1]) {
      trim.box(s * half, y - 0.1, z - 0.02, 0.018, 0.22, d + 0.08, CARBON);
      const x = s * half * 0.56, foot = where === 'roof' ? [x, S.cab[4] - 0.06, z + 0.34] : [x, topY(x, z + 0.2) - 0.03, z + 0.2];
      trim.beam(foot, [x, y + 0.02, z + 0.02], 0.045, CARBON);
      if (where !== 'roof') trim.beam([x, foot[1], z + 0.06], [x, y + 0.02, z - 0.03], 0.03, CARBON);
    }
  }
  if (S.fin) {
    const za = -L / 2 + 0.2, zb = S.cab[1] * L + 0.05, col = c.accent || c.color, n = 8;
    for (let i = 0; i < n; i++) {
      const f = (k) => { const z = lerp(za, zb, k / n); return [z, topY(0, z) - 0.03, lerp(S.cab[4] * (c.body === 'proto' ? 1.0 : 0.9), S.cab[4] + 0.02, k / n)]; }, a = f(i), b = f(i + 1);
      for (const s of [-1, 1]) { const q = [[s * 0.012, a[1], a[0]], [s * 0.012, b[1], b[0]], [s * 0.012, b[2], b[0]], [s * 0.012, a[2], a[0]]]; if (s > 0) q.reverse(); accent.quad(...q, col); }
    }
  }
  if (S.lamps) {
    trim.beam([-0.56, 0.86, 0.47 * L], [0.56, 0.86, 0.47 * L], 0.035, CARBON);
    for (const x of [-0.45, -0.15, 0.15, 0.45]) { tube(trim, [x, 0.95, 0.455 * L], [x, 0.95, 0.455 * L + 0.09], 0.105, 18, CARBON); lights.blob(x, 0.95, 0.455 * L + 0.08, 0.088, 0.088, 0.03, '#ffffff', { jag: 0, detail: 2, shade: 0 }); }
  }
  if (S.flaps) for (const z of wz) for (const s of [-1, 1]) trim.box(s * (outer - 0.14), 0.1, z - R * 1.1, 0.27, 0.36, 0.02, '#d8372a');

  if (S.open) openCockpit({ c, L, W, topY, trim, accent, glass, CHROME });
  return { S, paint, roof, glass, trim, accent, lights, tails, wz, r, outer: [outer, outerR] };
}

function openCockpit({ c, L, W, topY, trim, accent, glass, CHROME }) {
  const zc = -0.1 * L, y = topY(0, zc) - 0.03, leather = '#8a5230', w = W * 0.7;
  trim.box(0, y - 0.02, zc, w * 2, 0.07, 0.98, '#19110d');
  // Padded cockpit rim.
  const rim = [[-w, zc + 0.5], [-w, zc - 0.42], [-w * 0.8, zc - 0.52], [w * 0.8, zc - 0.52], [w, zc - 0.42], [w, zc + 0.5]];
  for (let i = 0; i < rim.length - 1; i++) trim.beam([rim[i][0], y + 0.05, rim[i][1]], [rim[i + 1][0], y + 0.05, rim[i + 1][1]], 0.055, leather);
  for (const s of [-1, 1]) {
    const x = s * 0.3;
    trim.blob(x, y + 0.1, zc - 0.32, 0.21, 0.24, 0.08, leather, { jag: 0, detail: 2 });
    trim.box(x, y - 0.02, zc - 0.12, 0.4, 0.08, 0.36, leather);
    let p = null;
    for (let i = 0; i <= 10; i++) { const a = (i / 10) * Math.PI, q = [x + Math.cos(a) * 0.19, y + 0.04 + Math.sin(a) * 0.36, zc - 0.5]; if (p) trim.beam(p, q, 0.034, CHROME); p = q; }
  }
  // Driver: open-face helmet and goggles.
  trim.blob(0.3, y + 0.16, zc - 0.17, 0.2, 0.18, 0.14, '#33507a', { jag: 0, detail: 2 });
  trim.blob(0.3, y + 0.43, zc - 0.14, 0.13, 0.145, 0.145, '#f4f1e8', { jag: 0, detail: 3, shade: 0.15 });
  trim.blob(0.3, y + 0.39, zc - 0.07, 0.095, 0.09, 0.09, '#e0ab85', { jag: 0, detail: 2, shade: 0.15 });
  trim.box(0.3, y + 0.4, zc + 0.0, 0.18, 0.055, 0.03, '#17191f');
  trim.box(0.3, y + 0.485, zc - 0.13, 0.05, 0.1, 0.26, '#d8372a');
  let p = null;
  for (let i = 0; i <= 14; i++) { const a = (i / 14) * 6.2832, q = [0.3 + Math.cos(a) * 0.17, y + 0.15 + Math.sin(a) * 0.155, zc + 0.27 - Math.sin(a) * 0.07]; if (p) trim.beam(p, q, 0.024, '#6b4326'); p = q; }
  trim.beam([0.13, y + 0.15, zc + 0.27], [0.47, y + 0.15, zc + 0.27], 0.018, CHROME);
  trim.beam([0.14, y + 0.12, zc - 0.05], [0.18, y + 0.17, zc + 0.24], 0.07, '#33507a'); trim.beam([0.46, y + 0.12, zc - 0.05], [0.42, y + 0.17, zc + 0.24], 0.07, '#33507a');
  // Wrapped windscreen.
  const zs = 0.055 * L, n = 14;
  let a = null;
  for (let i = -n; i <= n; i++) {
    const t = i / n, x = t * W * 0.76, z = zs - 0.24 * t * t, y0 = topY(x, z) - 0.01, q = [[x, y0, z], [x * 0.93, y0 + 0.29 - 0.05 * t * t, z - 0.17]];
    if (a) { quadTo(glass, a[0], q[0], q[1], a[1]); quadTo(glass, q[0], a[0], a[1], q[1]); trim.beam(a[1], q[1], 0.022, CHROME); trim.beam(a[0], q[0], 0.022, CHROME); }
    if (Math.abs(i) === n) trim.beam(q[0], q[1], 0.026, CHROME);
    a = q;
  }
  accent.box(0, y + 0.02, zc - 0.545, w * 1.7, 0.05, 0.08, c.color);
}

function buildF1(c) {
  const L = c.len, W = c.wid / 2, r = c.wheel, wz = [c.wb / 2 + 0.05, -c.wb / 2 + 0.05], paint = [], trim = new Builder(), accent = new Builder(), lights = new Builder(), tails = new Builder(), CARBON = '#17191c';
  const ringOf = (z, w, yb, yt, x0 = 0, sq = 0.6) => {
    const n = LO ? 12 : 20, out = [];
    for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + (i / n) * Math.PI * 2, cs = Math.cos(a), sn = Math.sin(a); out.push([x0 + Math.sign(cs) * Math.abs(cs) ** sq * w, (yb + yt) / 2 + (Math.sign(sn) * Math.abs(sn) ** sq * (yt - yb)) / 2, z]); }
    return out;
  };
  const loft = (st, x0 = 0, sq = 0.6) => { const f = [1, 2, 3].map((k) => track(st, k)), rows = []; for (let i = 0; i <= (LO ? 14 : 40); i++) { const z = lerp(st[0][0], st[st.length - 1][0], i / (LO ? 14 : 40)); rows.push(ringOf(z * L, f[0](z), f[1](z), f[2](z), x0 * (typeof x0 === 'number' ? 1 : 1), sq)); } skin(rows, paint); };
  loft([[-0.45, 0.06, 0.28, 0.44], [-0.34, 0.12, 0.14, 0.62], [-0.2, 0.2, 0.09, 0.86], [-0.1, 0.27, 0.08, 0.92], [-0.055, 0.29, 0.08, 0.8], [-0.03, 0.3, 0.08, 0.63], [0.1, 0.27, 0.09, 0.62], [0.2, 0.21, 0.13, 0.57], [0.36, 0.13, 0.17, 0.42], [0.47, 0.085, 0.19, 0.31], [0.5, 0.05, 0.21, 0.27]]);
  for (const s of [-1, 1]) loft([[-0.34, 0.05, 0.12, 0.26], [-0.24, 0.16, 0.1, 0.4], [-0.1, 0.27, 0.1, 0.52], [0.0, 0.31, 0.12, 0.58], [0.055, 0.29, 0.2, 0.585], [0.06, 0.26, 0.24, 0.56]], s * 0.47, 0.5);
  for (const s of [-1, 1]) {
    trim.box(s * 0.47, 0.27, 0.061 * L, 0.44, 0.26, 0.02, '#08090a');
    trim.box(s * 0.62, 0.06, 0.13 * L, 0.02, 0.36, 0.5, CARBON);
    trim.box(s * 0.36, 0.06, 0.16 * L, 0.02, 0.26, 0.34, CARBON);
    accent.beam([s * 0.3, 0.6, 0.08 * L], [s * 0.6, 0.72, 0.075 * L], 0.03, c.color); trim.box(s * 0.62, 0.66, 0.075 * L, 0.17, 0.09, 0.05, CARBON);
  }
  trim.box(0, 0.05, -0.03 * L, 1.42, 0.03, 0.6 * L, CARBON, { bottom: true });
  // Airbox, engine cover fin.
  trim.box(0, 0.84, -0.058 * L, 0.2, 0.12, 0.05, '#08090a');
  accent.box(0, 0.8, -0.24 * L, 0.014, 0.16, 0.24 * L, c.accent);
  const foil = (y, z, half, d, rise, col, dst, droop = 0) => {
    const f = [[0.5, 0], [0.25, 0.012], [0, 0.02], [-0.3, 0.03 + rise * 0.6], [-0.5, 0.03 + rise], [-0.5, 0.015 + rise], [0, 0], [0.4, -0.008]], t = [], ks = [-1, -0.6, -0.25, 0, 0.25, 0.6, 1];
    skin(ks.map((k) => f.map(([a, b]) => [k * half, y + b - droop * (1 - Math.abs(k)) * 0, z + a * d - 0.1 * Math.abs(k) * (droop ? 1 : 0)]).reverse()), t);
    for (let i = 0; i < t.length; i += 9) { const q = [t.slice(i, i + 3), t.slice(i + 3, i + 6), t.slice(i + 6, i + 9)]; dst.tri(q[0], q[1], q[2], col); dst.tri(q[2], q[1], q[0], col); }
  };
  foil(0.1, 0.49 * L, 0.95, 0.24, 0.0, c.accent, accent, 1); foil(0.14, 0.455 * L, 0.94, 0.16, 0.05, c.color, accent, 1); foil(0.2, 0.43 * L, 0.92, 0.13, 0.07, c.accent, accent, 1);
  foil(0.84, -0.465 * L, 0.52, 0.34, 0.04, c.accent, accent); foil(0.94, -0.495 * L, 0.52, 0.2, 0.09, c.color, accent); foil(0.42, -0.475 * L, 0.46, 0.2, 0.04, CARBON, trim);
  for (const s of [-1, 1]) {
    trim.box(s * 0.95, 0.07, 0.455 * L, 0.018, 0.24, 0.52, c.color);
    trim.box(s * 0.53, 0.4, -0.475 * L, 0.018, 0.68, 0.46, c.color);
    trim.beam([s * 0.09, 0.22, 0.47 * L], [s * 0.12, 0.12, 0.48 * L], 0.03, CARBON);
    trim.beam([s * 0.05, 0.4, -0.44 * L], [s * 0.05, 0.86, -0.47 * L], 0.035, CARBON);
    for (const [z, x0] of [[wz[0], 0.14], [wz[1], 0.1]]) for (const [dz, y0, y1] of [[-0.26, 0.42, 0.44], [0.24, 0.42, 0.44], [-0.24, 0.2, 0.24], [0.22, 0.2, 0.24]]) trim.beam([s * x0, y0, z + dz], [s * (W - 0.34), y1, z + dz * 0.15], 0.026, CARBON);
  }
  // Driver and halo.
  const hz = -0.005 * L;
  trim.box(0, 0.58, 0.02 * L, 0.42, 0.05, 0.62, '#0b0c0d');
  trim.blob(0, 0.75, hz, 0.135, 0.145, 0.155, '#ffc83d', { jag: 0, detail: 3, shade: 0.12 });
  trim.blob(0, 0.76, hz + 0.05, 0.12, 0.05, 0.12, '#101418', { jag: 0, detail: 2, shade: 0 });
  let a = null;
  for (let i = 0; i <= 16; i++) { const t = -1 + i / 8, q = [t * 0.27, 0.9 - 0.05 * t ** 4, 0.095 * L - 0.62 * Math.abs(t) ** 2.6]; if (a) trim.beam(a, q, 0.05, CARBON); a = q; }
  trim.beam([0, 0.9, 0.095 * L], [0, 0.6, 0.12 * L], 0.035, CARBON);
  tails.box(0, 0.3, -0.485 * L, 0.12, 0.13, 0.03, '#ffffff');
  onNumber(accent, L);
  return { S: { wheel: 'f1' }, paint, roof: [], glass: [], trim, accent, lights, tails, wz, r, outer: [W, W] };
}
function onNumber(accent, L) { accent.box(0, 0.425, 0.36 * L, 0.16, 0.012, 0.16, '#f7f5ee'); }

// --- materials ---------------------------------------------------------------------------------

const wheelMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.45, envMapIntensity: 1.2 });
const trimMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.3 });
const glassMat = new THREE.MeshStandardMaterial({ color: '#0b1115', roughness: 0.03, metalness: 0.55, envMapIntensity: 2.1, side: THREE.FrontSide });
const headMat = new THREE.MeshStandardMaterial({ color: '#fdfbf0', emissive: '#fff4d6', emissiveIntensity: 1.5, roughness: 0.15 });
const shadowMat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
for (const m of [wheelMat, trimMat, glassMat, headMat, shadowMat]) m.userData.shared = true;
let clearcoat = true;
/** Clear-coat paint looks best but costs more; low quality turns it off. */
export const setClearcoat = (on) => { clearcoat = on; };

const geoCache = new Map();
function carGeometry(car, lo) {
  const key = car.id + (lo ? '-lo' : '');
  if (geoCache.has(key)) return geoCache.get(key);
  LO = lo ? 1 : 0;
  Builder.maxBlob = lo ? 1 : 9;
  const p = car.body === 'f1' ? buildF1(car) : buildBody(car);
  const tw = car.body === 'f1' ? [0.34, 0.4] : car.body === 'roadster' ? [0.185, 0.185] : car.price > 25000 ? [0.27, 0.32] : car.body === 'muscle' ? [0.24, 0.29] : [0.235, 0.245];
  const g = {
    wz: p.wz, r: p.r, tw: tw[1],
    track: [p.outer[0] - tw[0] / 2 + 0.004, p.outer[1] - tw[1] / 2 + 0.004],
    paintG: creased(p.paint.concat(p.roof), 30),
    accentG: p.accent.empty ? null : p.accent.geometry(),
    lightG: p.lights.empty ? null : p.lights.geometry(),
    tailG: p.tails.empty ? null : p.tails.geometry(),
    glassG: p.glass.length ? creased(p.glass, 50) : null,
    wheelG: tw.map((w) => wheelGeometry(p.r, w, p.S.wheel)),
    shadowG: new THREE.PlaneGeometry(car.wid * 1.45, car.len * 1.22).rotateX(-Math.PI / 2),
  };
  // Brake calipers sit still while the wheels turn.
  p.wz.forEach((z, i) => { for (const s of [-1, 1]) p.trim.box(s * (g.track[i] + tw[i] * 0.12), p.r - 0.02, z + (i ? 1 : -1) * p.r * 0.46, 0.07, p.r * 0.5, p.r * 0.2, car.price > 14000 ? '#e23a26' : '#7f868b'); });
  g.trimG = p.trim.geometry();
  for (const v of Object.values(g)) for (const x of Array.isArray(v) ? v : [v]) if (x?.isBufferGeometry) x.userData.shared = true;
  LO = 0;
  Builder.maxBlob = 9;
  geoCache.set(key, g);
  return g;
}

/** Joins geometries into one vertex-coloured mesh. Entries: [geometry, colour or null, offset]. */
function bake(list) {
  let n = 0;
  for (const [g] of list) n += g.index ? g.index.count : g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
  let o = 0;
  for (const [g, color, off = [0, 0, 0]] of list) {
    const p = g.attributes.position, q = g.attributes.normal, c = g.attributes.color, m = g.index ? g.index.count : p.count, k = color && rgb(color);
    for (let i = 0; i < m; i++, o++) {
      const v = g.index ? g.index.getX(i) : i;
      pos[o * 3] = p.getX(v) + off[0]; pos[o * 3 + 1] = p.getY(v) + off[1]; pos[o * 3 + 2] = p.getZ(v) + off[2];
      nor[o * 3] = q.getX(v); nor[o * 3 + 1] = q.getY(v); nor[o * 3 + 2] = q.getZ(v);
      if (k) { col[o * 3] = k[0]; col[o * 3 + 1] = k[1]; col[o * 3 + 2] = k[2]; } else { col[o * 3] = c.getX(v); col[o * 3 + 1] = c.getY(v); col[o * 3 + 2] = c.getZ(v); }
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.computeBoundingSphere();
  out.userData.shared = true;
  return out;
}

const bakedMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.27, metalness: 0.22, envMapIntensity: 1.3 });
bakedMat.userData.shared = true;
export const bakedMaterial = () => bakedMat;
const baked = new Map();
/** The whole car in one draw call, used for rivals on phones and for traffic. */
export function bakedCar(car, color, { wheels = false, tails = false } = {}) {
  const key = `${car.id}|${color}|${wheels}`;
  if (baked.has(key)) return baked.get(key);
  const g = carGeometry(car, true), from = rgb(car.color), list = [[g.paintG, color], [g.trimG, null]];
  if (g.accentG) {
    const a = g.accentG.clone(), c = a.attributes.color, to = rgb(color);
    for (let i = 0; i < c.count; i++) if (Math.abs(c.getX(i) - from[0]) + Math.abs(c.getY(i) - from[1]) + Math.abs(c.getZ(i) - from[2]) < 0.01) c.setXYZ(i, ...to);
    list.push([a, null]);
  }
  if (g.lightG) list.push([g.lightG, '#ffffff']);
  if (g.glassG) list.push([g.glassG, '#0d1418']);
  if (tails && g.tailG) list.push([g.tailG, '#c3190f']);
  if (wheels) g.wz.forEach((z, i) => { for (const s of [1, -1]) list.push([g.wheelG[i], null, [s * g.track[i], g.r, z]]); });
  const out = bake(list);
  baked.set(key, out);
  return out;
}

/** A drawable car. `set(car, pose)` copies pose, steering and wheel spin from the physics. */
export class CarModel {
  constructor(car, color = car.color, { ghost = false, lights = false, lo = false } = {}) {
    this.car = car;
    const g = (this.parts = carGeometry(car, lo || ghost));
    this.root = new THREE.Group();
    this.tilt = new THREE.Group();
    this.body = new THREE.Group();
    this.root.add(this.tilt);
    this.tilt.add(this.body);
    this.paint = clearcoat && !lo
      ? new THREE.MeshPhysicalMaterial({ roughness: 0.42, metalness: 0.42, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.35 })
      : new THREE.MeshStandardMaterial({ roughness: 0.22, metalness: 0.3, envMapIntensity: 1.5 });
    this.accentMat = new THREE.MeshStandardMaterial({ roughness: 0.24, metalness: 0.25, vertexColors: true, envMapIntensity: 1.4 });
    this.tail = new THREE.MeshStandardMaterial({ color: '#8a1410', emissive: '#ff2510', emissiveIntensity: 0.55, roughness: 0.2 });
    this.lo = lo && !ghost;
    const add = (geo, mat, cast = false) => {
      if (!geo) return null;
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = cast;
      this.body.add(m);
      return m;
    };
    if (this.lo) {
      this.shell = add(bakedCar(car, color), bakedMat, true);
      add(g.tailG, this.tail);
    } else {
      add(g.paintG, this.paint, true);
      this.accentMesh = add(g.accentG, this.accentMat, true);
      add(g.trimG, trimMat, true);
      add(g.lightG, headMat);
      add(g.tailG, this.tail);
      add(g.glassG, glassMat, true);
    }
    this.wheels = [];
    g.wz.forEach((z, i) => {
      for (const s of [1, -1]) {
        const w = new THREE.Mesh(g.wheelG[i], wheelMat);
        w.position.set(s * g.track[i], g.r, z);
        w.rotation.order = 'YXZ';
        w.castShadow = !this.lo;
        this.tilt.add(w);
        this.wheels.push(w);
      }
    });
    shadowMat.map ||= blobShadow();
    this.shadow = new THREE.Mesh(g.shadowG, shadowMat);
    this.shadow.position.y = 0.05;
    this.shadow.renderOrder = 2;
    this.tilt.add(this.shadow);
    this.setColor(color);
    if (ghost) this._ghost();
    if (lights) {
      this.spot = new THREE.SpotLight('#fff0cf', 260, 110, 0.5, 0.6, 1.5);
      this.spot.position.set(0, 0.9, car.len * 0.4);
      this.spot.target.position.set(0, -0.6, car.len * 0.5 + 14);
      this.tilt.add(this.spot, this.spot.target);
    }
    this._up = new THREE.Vector3(); this._q = new THREE.Quaternion(); this._h = new THREE.Quaternion(); this._y = new THREE.Vector3(0, 1, 0);
  }

  /** Recolours the paint. Painted trim pieces that share the factory colour follow it. */
  setColor(color) {
    if (this.lo) { this.shell.geometry = bakedCar(this.car, color); return; }
    this.paint.color.set(color);
    const g = this.parts.accentG;
    if (!g || !this.accentMesh) return;
    this._own?.dispose();
    const own = (this._own = g.clone());
    own.userData = {};
    const from = rgb(this.car.color), to = new THREE.Color(color), c = own.attributes.color;
    for (let i = 0; i < c.count; i++) {
      if (Math.abs(c.getX(i) - from[0]) + Math.abs(c.getY(i) - from[1]) + Math.abs(c.getZ(i) - from[2]) < 0.01) c.setXYZ(i, to.r, to.g, to.b);
    }
    this.accentMesh.geometry = own;
  }

  _ghost() {
    const m = new THREE.MeshBasicMaterial({ color: '#9fe8ff', transparent: true, opacity: 0.26, depthWrite: false });
    this.root.traverse((o) => { if (o.isMesh) { o.material = m; o.castShadow = false; } });
    this.shadow.visible = false;
    this.ghostMat = m;
  }

  set(car, pose) {
    this.root.position.set(pose.x, pose.y, pose.z);
    this._up.set(-car.nx, 1, -car.nz).normalize();
    this._q.setFromUnitVectors(this._y, this._up);
    this.tilt.quaternion.copy(this._q).multiply(this._h.setFromAxisAngle(this._y, pose.h));
    this.body.rotation.set(car.pitch, 0, car.rollB);
    const st = -car.steer * Math.min(0.5, car.maxSteer(Math.abs(car.vf)) + 0.12) - (car.slide > 0.3 ? car.slip * 0.6 * car.slide : 0);
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      if (i < 2 || !car.input.handbrake) w.rotation.x = car.wheelSpin;
      if (i < 2) w.rotation.y = clamp(st, -0.55, 0.55);
    }
    this.tail.emissiveIntensity = car.input.brake > 0.1 || car.input.handbrake ? 3 : 0.55;
    this.shadow.visible = car.gap < 1.5 && !this.ghostMat;
  }

  dispose() {
    this._own?.dispose();
    this.paint.dispose(); this.accentMat.dispose(); this.tail.dispose(); this.ghostMat?.dispose();
    this.root.removeFromParent();
  }
}
