// Props that fill the island and the tracks: trees, rocks, houses, lamps and buildings.
import * as THREE from 'three';
import { Builder } from './geo.js';
import { facade, facadeGlow, FACADE_COUNT } from './textures.js';
import { rng } from './util.js';

const make = {
  pine: (b) => {
    b.cyl(0, 0, 0, 0.28, 0.18, 1.8, 5, '#5b4330', { cap: false });
    b.cyl(0, 1.3, 0, 2.1, 0.5, 3.0, 7, '#2f5f3a', { cap: false });
    b.cyl(0, 3.3, 0, 1.65, 0.35, 2.7, 7, '#38704a', { cap: false });
    b.cyl(0, 5.2, 0, 1.15, 0, 2.9, 7, '#447e50');
  },
  pineSnow: (b) => {
    b.cyl(0, 0, 0, 0.28, 0.18, 1.8, 5, '#54402f', { cap: false });
    b.cyl(0, 1.3, 0, 2.0, 0.5, 2.9, 7, '#3f6655', { cap: false });
    b.cyl(0, 3.2, 0, 1.6, 0.3, 2.7, 7, '#a9c2c4', { cap: false });
    b.cyl(0, 5.1, 0, 1.1, 0, 2.8, 7, '#eef4f6');
  },
  leafy: (b) => {
    b.cyl(0, 0, 0, 0.32, 0.2, 2.6, 6, '#6b4f36', { cap: false });
    b.beam([0, 2.0, 0], [1.2, 3.4, 0.5], 0.16, '#6b4f36'); b.beam([0, 2.2, 0], [-1.1, 3.5, -0.3], 0.14, '#6b4f36');
    b.blob(0, 4.3, 0, 1.75, 1.5, 1.7, '#6b9a3d', { seed: 1, jag: 0.16, shade: 0.45 });
    for (const [x, y, z, r, c, i] of [[1.5, 3.6, 0.7, 1.15, '#5d8a35', 2], [-1.45, 3.7, 0.5, 1.2, '#618f38', 3], [0.2, 3.5, -1.5, 1.2, '#588432', 4], [0.7, 5.2, 0.5, 1.15, '#82ae4b', 5], [-0.7, 5.5, -0.4, 1.1, '#8db956', 6]]) b.blob(x, y, z, r, r * 0.85, r, c, { seed: i, jag: 0.18, detail: 0, shade: 0.45 });
  },
  autumn: (b) => {
    b.cyl(0, 0, 0, 0.3, 0.2, 2.8, 6, '#6b4f36', { cap: false });
    b.beam([0, 2.1, 0], [1.0, 3.5, -0.6], 0.15, '#6b4f36');
    b.blob(0, 4.4, 0, 1.5, 1.6, 1.5, '#c98334', { seed: 4, jag: 0.17, shade: 0.45 });
    for (const [x, y, z, r, c, i] of [[1.2, 3.6, -0.8, 1.05, '#b9672a', 5], [-1.2, 3.8, 0.5, 1.05, '#c0752e', 6], [0.4, 5.6, 0.3, 1.05, '#e0a044', 7], [0.2, 3.6, 1.2, 0.95, '#bf6d2c', 8]]) b.blob(x, y, z, r, r * 0.9, r, c, { seed: i, jag: 0.18, detail: 0, shade: 0.45 });
  },
  poplar: (b) => {
    b.cyl(0, 0, 0, 0.25, 0.18, 1.6, 5, '#6b4f36', { cap: false });
    b.blob(0, 5.2, 0, 1.0, 4.2, 1.0, '#5b8a3a', { seed: 6, jag: 0.12 });
  },
  palm: (b) => {
    let p = [0, 0, 0];
    for (let i = 1; i <= 5; i++) {
      const q = [0.05 * i * i, i * 1.25, 0];
      b.beam(p, q, 0.34 - i * 0.025, i % 2 ? '#8b7050' : '#7a6145');
      p = q;
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.2, s = Math.sin(a), c = Math.cos(a), w = 0.42;
      const m = [p[0] + s * 1.5, p[1] + 0.35, c * 1.5], e = [p[0] + s * 3.0, p[1] - 0.85, c * 3.0], g = i % 2 ? '#5f9440' : '#4e8238';
      const L = [m[0] + c * w, m[1] - 0.12, m[2] - s * w], R = [m[0] - c * w, m[1] - 0.12, m[2] + s * w];
      for (const [A, B, C] of [[p, L, m], [p, m, R], [m, L, e], [m, e, R]]) { b.tri(A, B, C, g); b.tri(A, C, B, '#3d6a2e'); }
    }
    b.blob(p[0], p[1] - 0.15, 0, 0.3, 0.3, 0.3, '#7b5a34', { detail: 0 });
  },
  cactus: (b) => {
    b.cyl(0, 0, 0, 0.36, 0.33, 3.6, 7, '#4f8450');
    b.blob(0, 3.6, 0, 0.33, 0.3, 0.33, '#5b935b', { jag: 0.03, detail: 1 });
    b.beam([0.2, 1.5, 0], [1.05, 1.7, 0], 0.4, '#4f8450'); b.cyl(1.05, 1.55, 0, 0.24, 0.22, 1.35, 6, '#5b935b');
    b.beam([-0.2, 1.1, 0], [-0.9, 1.25, 0], 0.36, '#4f8450'); b.cyl(-0.9, 1.1, 0, 0.22, 0.2, 1.7, 6, '#5b935b');
  },
  rock: (b) => { b.blob(0, 0.5, 0, 1.5, 1.05, 1.25, '#8a8c8b', { jag: 0.28, detail: 1, seed: 7, shade: 0.4 }); },
  rockRed: (b) => {
    b.blob(0, 0.7, 0, 1.7, 1.4, 1.4, '#b5673f', { jag: 0.26, detail: 1, seed: 8, shade: 0.4 });
    b.blob(1.3, 0.3, 0.7, 0.8, 0.6, 0.8, '#a35a37', { jag: 0.26, detail: 0, seed: 9, shade: 0.4 });
  },
  rockSnow: (b) => {
    b.blob(0, 0.6, 0, 1.7, 1.2, 1.4, '#7f8a92', { jag: 0.28, detail: 1, seed: 10, shade: 0.4 });
    b.blob(-0.1, 1.1, 0, 1.2, 0.75, 1.0, '#eff4f6', { jag: 0.2, detail: 1, seed: 11 });
  },
  bush: (b) => { b.blob(0, 0.5, 0, 0.95, 0.75, 0.9, '#6d9440', { jag: 0.2, detail: 1, seed: 12 }); },
  dryBush: (b) => { b.blob(0, 0.35, 0, 0.8, 0.5, 0.8, '#a9954f', { jag: 0.25, detail: 0, seed: 13 }); },
  lamp: (b) => {
    b.cyl(0, 0, 0, 0.12, 0.07, 7, 6, '#4a5058', { cap: false });
    b.beam([0, 6.9, 0], [0, 7.25, 1.9], 0.09, '#4a5058');
    b.box(0, 7.1, 1.9, 0.34, 0.1, 0.8, '#3a3f46', { bottom: true });
  },
  post: (b) => {
    b.box(0, -0.3, 0, 0.12, 1.25, 0.09, '#eef0ee');
    b.box(0, 0.62, 0, 0.13, 0.16, 0.1, '#d8372a');
  },
  bale: (b) => {
    const seg = 12;
    for (let i = 0; i < seg; i++) {
      const p = (a, x, r = 0.75) => [x, 0.75 + Math.sin(a) * r, Math.cos(a) * r], a = (i / seg) * 6.2832, c = ((i + 1) / seg) * 6.2832;
      b.quad(p(a, 0.6), p(c, 0.6), p(c, -0.6), p(a, -0.6), '#d9b65a');
      b.tri([0.6, 0.75, 0], p(c, 0.6), p(a, 0.6), '#c79f45'); b.tri([-0.6, 0.75, 0], p(a, -0.6), p(c, -0.6), '#c79f45');
    }
  },
  // Tiled cottage with a verandah along the front.
  houseA: (b) => {
    const h = home(b, 10, 6.4, -1.1), wood = '#6e4a2f', wall = '#f3ead9';
    h.block(0, -0.9, 10.3, 1.35, 6.7, '#8d8375');
    h.block(0, 0.45, 10, 2.85, 6.4, wall);
    h.roof(3.3, 5.7, 3.95, 2.7, '#b4553a', { wall, y: 5, z: 3.2, trim: wood });
    // Verandah: a raised floor, posts and its own lean-to roof.
    b.box(0, -0.9, 3.35, 10.3, 1.3, 2.5, '#a39887', { top: '#b8604a' });
    b.box(0, -0.9, 4.85, 2.4, 1.05, 0.6, '#a39887');
    for (const x of [-4.9, -2.45, 0, 2.45, 4.9]) if (x) b.box(x, 0.4, 4.4, 0.2, 2.15, 0.2, wood);
    b.box(0, 2.5, 4.4, 10.1, 0.18, 0.2, wood);
    lean(b, 5.5, 3.25, 2.0, 2.45, 4.85, '#a94e35');
    for (const s of [-1, 1]) { b.box(s * 3.68, 0.95, 4.4, 2.3, 0.08, 0.1, wood); for (let i = 0; i < 6; i++) b.box(s * (2.75 + i * 0.37), 0.4, 4.4, 0.06, 0.55, 0.06, wood); }
    h.door(0, 0, 0.45, '#4d6f6a', 1.35);
    for (const x of [-3, 3]) h.win(0, x, 1.15, 1.3, 1.4, { shutters: '#4d6f6a' });
    for (const s of [1, 3]) for (const x of [-1.4, 1.5]) h.win(s, x, 1.15, 1.0, 1.3, { shutters: '#4d6f6a' });
    for (const x of [-3, 0.6, 3.2]) h.win(2, x, 1.25, 1.1, 1.2);
  },
  // Two storeys under a hipped roof, with a balcony over the porch.
  houseB: (b) => {
    const h = home(b, 9, 7, -1.1), wall = '#f5efe0', trim = '#fffaf0';
    h.block(0, -0.9, 9.3, 1.3, 7.3, '#7f7a72');
    h.block(0, 0.4, 9, 6.0, 7, wall);
    h.block(0, 3.35, 9.24, 0.22, 7.24, trim);
    h.block(0, 6.2, 9.24, 0.22, 7.24, trim);
    h.roof(6.4, 5.2, 4.2, 2.3, '#8c4433', { hip: true });
    b.box(2.6, 7.2, -2.2, 0.9, 1.9, 0.75, '#9a6a55'); b.box(2.6, 9.1, -2.2, 1.1, 0.14, 0.95, '#6f6a64');
    // Porch and balcony.
    b.box(0, -0.9, 3.55, 4.8, 1.25, 2.3, '#8d877d', { top: '#c9b9a2' });
    b.box(0, -0.9, 4.95, 2.4, 1.0, 0.55, '#8d877d');
    for (const s of [-1, 1]) { b.box(s * 2.1, 0.35, 4.4, 0.4, 0.4, 0.4, trim); b.box(s * 2.1, 0.75, 4.4, 0.26, 2.5, 0.26, trim); }
    b.box(0, 3.25, 3.6, 5.0, 0.32, 2.4, trim, { bottom: true });
    rail(b, 4.8, 3.57, 4.7, 0.95, '#54483f', 2.4);
    h.door(0, 0, 0.4, '#7a4a2c', 1.5); h.door(0, 0, 3.57, '#a9c0c4', 1.7, true);
    for (const y of [1.15, 4.3]) {
      for (const x of [-3.2, 3.2]) h.win(0, x, y, 1.35, 1.5);
      for (const s of [1, 3]) for (const x of [-1.8, 1.8]) h.win(s, x, y, 1.2, 1.5);
      for (const x of [-2.9, 0, 2.9]) h.win(2, x, y, 1.2, 1.4);
    }
  },
  // Flat-roofed concrete bungalow: parapets, sunshades and a water tank on top.
  houseC: (b) => {
    const h = home(b, 10, 7.6, -0.3), wall = '#f4eee2', band = '#c9573f', slab = '#dcd6ca';
    h.block(0, -0.9, 10.2, 1.25, 7.8, '#77736d');
    h.block(0, 0.35, 10, 3.15, 7.6, wall);
    parapet(b, 0, 3.5, -0.3, 10.5, 8.1, slab, band);
    b.box(-1.9, 3.55, -1.0, 5.8, 3.0, 5.6, wall);
    parapet(b, -1.9, 6.55, -1.0, 6.3, 6.1, slab, band);
    b.box(-1.9, 7.1, -1.6, 1.9, 0.5, 1.9, '#a9a39a'); b.cyl(-1.9, 7.6, -1.6, 0.85, 0.85, 1.25, 12, '#23262b'); b.cyl(-1.9, 8.85, -1.6, 0.85, 0.3, 0.3, 12, '#2d3137');
    // Upper terrace door and window, looking over the road.
    const u = home(b, 5.8, 5.6, -1.0, -1.9);
    u.win(0, -1.3, 4.4, 1.5, 1.3, { shade: slab }); u.door(0, 1.3, 3.6, '#7a4a2c', 1.1);
    u.win(1, 0, 4.4, 1.5, 1.3, { shade: slab }); u.win(3, 0, 4.4, 1.5, 1.3, { shade: slab }); u.win(2, 0, 4.4, 1.6, 1.3, { shade: slab });
    // Car porch.
    b.box(3.1, 3.05, 4.3, 3.8, 0.28, 2.2, slab, { bottom: true }); for (const x of [1.45, 4.75]) b.box(x, -0.5, 5.15, 0.26, 3.6, 0.26, band);
    h.block(-4.3, 0.35, 0.5, 3.7, 7.9, band);
    h.door(0, -0.6, 0.35, '#7a4a2c', 1.25); b.box(-0.6, -0.9, 3.9, 2.2, 1.1, 0.9, slab);
    h.win(0, -2.6, 1.2, 1.8, 1.45, { shade: slab, bars: true }); h.win(0, 3.1, 1.2, 1.7, 1.45, { bars: true });
    for (const x of [-2, 1.8]) { h.win(1, x, 1.2, 1.4, 1.4, { shade: slab }); h.win(3, x, 1.2, 1.4, 1.4, { shade: slab }); }
    for (const x of [-2.5, 0.6, 3.4]) h.win(2, x, 1.3, 1.3, 1.3, { shade: slab });
  },
  chalet: (b) => cabin(b, true),
  cabin: (b) => cabin(b, false),
  // Mud-brick house: leaning walls, stepped roofs and poles through the front.
  adobe: (b) => {
    const mud = '#d3a274', dark = '#bd8a5d', pole = '#6b4f36';
    taper(b, 0, -0.9, 0, 9.4, 7.6, 4.5, 0.32, mud, dark);
    taper(b, 1.9, 3.3, -0.9, 5.0, 4.6, 2.9, 0.22, '#d9aa7c', dark);
    taper(b, -3.2, -0.9, 3.7, 3.0, 1.6, 3.4, 0.25, '#cc9a6c', dark);
    for (const x of [-1.2, 0.2, 1.6, 3.0, 4.0]) b.beam([x, 3.05, 3.2], [x, 3.05, 4.15], 0.2, pole);
    for (const x of [0.4, 1.9, 3.4]) b.beam([x, 5.7, 1.1], [x, 5.7, 1.75], 0.17, pole);
    const h = home(b, 9.0, 7.36, 0), u = home(b, 4.75, 4.36, -0.9, 1.9);
    h.door(0, 0.2, 0, '#2f7d86', 1.3); b.box(0.2, 2.3, 3.72, 1.9, 0.2, 0.3, pole);
    for (const x of [2.6]) h.win(0, x, 1.1, 1.2, 1.15, { frame: '#2f7d86', lintel: pole });
    for (const s of [1, 3]) for (const x of [-1.8, 1.6]) h.win(s, x, 1.2, 0.95, 1.0, { frame: '#2f7d86', lintel: pole });
    h.win(2, -1.5, 1.2, 1.0, 1.0, { frame: '#2f7d86', lintel: pole }); u.win(0, -0.9, 4.0, 0.95, 1.05, { frame: '#2f7d86', lintel: pole }); u.win(1, 0, 4.0, 0.9, 1.0, { frame: '#2f7d86', lintel: pole });
    // Ladder up to the terrace.
    for (const x of [-2.5, -1.95]) b.beam([x, 0, 5.1], [x, 4.5, 3.6], 0.09, pole);
    for (let i = 1; i < 9; i++) b.beam([-2.5, i * 0.48, 5.1 - i * 0.16], [-1.95, i * 0.48, 5.1 - i * 0.16], 0.07, pole);
  },
  // Barn with a two-pitch roof, braced doors and a vent on the ridge.
  barn: (b) => {
    const red = '#a23c2c', white = '#efe6d3', tin = '#69727a', D = 7.2;
    b.box(0, -0.9, 0, 11.2, 1.4, 14.6, '#7b756b'); b.box(0, 0.5, 0, 11, 4.2, 14.4, red);
    const sec = [[-6.0, 4.35], [-4.0, 7.2], [0, 8.9], [4.0, 7.2], [6.0, 4.35]], zz = D + 0.55;
    for (let i = 0; i < 4; i++) {
      const [x0, y0] = sec[i], [x1, y1] = sec[i + 1], up = [y0 - y1, x1 - x0, 0];
      face(b, [[x0, y0, zz], [x1, y1, zz], [x1, y1, -zz], [x0, y0, -zz]], tin, up);
      face(b, [[x0, y0 - 0.18, zz], [x1, y1 - 0.18, zz], [x1, y1 - 0.18, -zz], [x0, y0 - 0.18, -zz]], '#4a3a30', [-up[0], -up[1], 0]);
      for (let k = 1; k < 8; k++) { const z = -zz + (k * 2 * zz) / 8; b.beam([x0, y0 + 0.02, z], [x1, y1 + 0.02, z], 0.07, '#7d868e'); }
      for (const s of [-1, 1]) b.beam([x0, y0 - 0.08, s * zz], [x1, y1 - 0.08, s * zz], 0.24, white);
    }
    for (const s of [-1, 1]) {
      const P = [[-5.5, 4.7], [-5.5, 4.95], [-3.95, 7.1], [0, 8.75], [3.95, 7.1], [5.5, 4.95], [5.5, 4.7]];
      for (let i = 1; i < P.length - 1; i++) face(b, [[...P[0], s * D], [...P[i], s * D], [...P[i + 1], s * D]], red, [0, 0, s]);
    }
    const h = home(b, 11, 14.4, 0);
    for (const s of [0, 2]) {
      h.on(s, 0, 0.1, 0.08, 4.5, 4.0, 0.16, white);
      for (const k of [-1, 1]) { h.on(s, k * 1.07, 0.25, 0.12, 2.0, 3.65, 0.16, '#8c3022'); h.bar(s, k * 1.07 - 0.95, 0.35, k * 1.07 + 0.95, 3.8, 0.17, white); h.bar(s, k * 1.07 + 0.95, 0.35, k * 1.07 - 0.95, 3.8, 0.17, white); }
      h.on(s, 0, 5.3, 0.06, 1.9, 1.75, 0.12, white); h.on(s, 0, 5.45, 0.1, 1.6, 1.45, 0.12, '#3b2a22');
    }
    for (const s of [1, 3]) { for (const x of [-4.8, -1.6, 1.6, 4.8]) h.win(s, x, 1.7, 1.2, 1.2, { frame: white }); for (const x of [-7.1, 7.1]) h.on(s, x, 0.5, 0.05, 0.25, 4.2, 0.1, white); }
    b.box(0, 8.6, 0, 1.5, 1.3, 1.5, white); hat(b, 0, 9.9, 0, 1.05, 1.05, 0, 0.8, tin);
  },
};

// --- building kit ------------------------------------------------------------------------------

/** A flat polygon that always faces `out`, whichever way round its corners are given. */
function face(b, p, color, out) {
  const u = p[1].map((v, i) => v - p[0][i]), v = p[2].map((q, i) => q - p[0][i]);
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const q = n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0 ? [...p].reverse() : p;
  for (let i = 1; i < q.length - 1; i++) b.tri(q[0], q[i], q[i + 1], color);
}
const dim = (hex, k) => new THREE.Color(hex).multiplyScalar(k).toArray();

/** Four slopes from an eaves rectangle up to a ridge, laid in courses of tiles. */
function hat(b, x, y, z, a, d, ridge, rise, color, { courses = 1, ends = true, step = 0.05 } = {}) {
  for (let i = 0; i < courses; i++) {
    const t0 = i / courses, t1 = (i + 1) / courses, k = dim(color, i % 2 ? 1.07 : 0.94);
    const A = (t, s) => s * (a + (ridge - a) * t), D = (t, s) => s * d * (1 - t), y0 = y + rise * t0 + step, y1 = y + rise * t1;
    for (const s of [-1, 1]) {
      face(b, [[x + A(t0, -1), y0, z + D(t0, s)], [x + A(t0, 1), y0, z + D(t0, s)], [x + A(t1, 1), y1, z + D(t1, s)], [x + A(t1, -1), y1, z + D(t1, s)]], k, [0, d, s * rise]);
      face(b, [[x + A(t0, -1), y0 - step - 0.02, z + D(t0, s)], [x + A(t0, 1), y0 - step - 0.02, z + D(t0, s)], [x + A(t0, 1), y0, z + D(t0, s)], [x + A(t0, -1), y0, z + D(t0, s)]], dim(color, 0.6), [0, 0, s]);
      if (!ends) continue;
      face(b, [[x + A(t0, s), y0, z + D(t0, -1)], [x + A(t0, s), y0, z + D(t0, 1)], [x + A(t1, s), y1, z + D(t1, 1)], [x + A(t1, s), y1, z + D(t1, -1)]].slice(0, t1 === 1 ? 3 : 4), k, [s * rise, a - ridge, 0]);
      face(b, [[x + A(t0, s), y0 - step - 0.02, z + D(t0, -1)], [x + A(t0, s), y0 - step - 0.02, z + D(t0, 1)], [x + A(t0, s), y0, z + D(t0, 1)], [x + A(t0, s), y0, z + D(t0, -1)]], dim(color, 0.6), [s, 0, 0]);
    }
  }
}

/** A single slope from the wall (y0 at z0) down to the eaves (y1 at z1). */
function lean(b, a, y0, z0, y1, z1, color, courses = 4) {
  const at = (t) => [y0 + (y1 - y0) * t, z0 + (z1 - z0) * t], up = [0, z1 - z0, y0 - y1];
  for (let i = 0; i < courses; i++) {
    const [ya, za] = at(i / courses), [yb, zb] = at((i + 1) / courses);
    face(b, [[-a, ya, za], [a, ya, za], [a, yb + 0.05, zb], [-a, yb + 0.05, zb]], dim(color, i % 2 ? 1.07 : 0.94), up);
    face(b, [[-a, yb + 0.05, zb], [a, yb + 0.05, zb], [a, yb - 0.03, zb], [-a, yb - 0.03, zb]], dim(color, 0.6), [0, 0, 1]);
  }
  face(b, [[-a, y0 - 0.12, z0], [a, y0 - 0.12, z0], [a, y1 - 0.12, z1], [-a, y1 - 0.12, z1]], '#5a4231', [0, -up[1], -up[2]]);
  for (const s of [-1, 1]) b.beam([s * a, y0 - 0.04, z0], [s * a, y1 - 0.04, z1], 0.16, '#6e4a2f');
}

/** Box whose walls lean inwards, with a low wall around the roof. */
function taper(b, x, y, z, w, d, h, lean, color, top) {
  const a = w / 2, c = d / 2, a1 = a - lean, c1 = c - lean, y1 = y + h, e = 0.3, yr = y1 - 0.35;
  const ring = (p, q, yy) => [[x - p, yy, z + q], [x + p, yy, z + q], [x + p, yy, z - q], [x - p, yy, z - q]];
  const lo = ring(a, c, y), hi = ring(a1, c1, y1), inn = ring(a1 - e, c1 - e, y1), bed = ring(a1 - e, c1 - e, yr), N = [[0, 0, 1], [1, 0, 0], [0, 0, -1], [-1, 0, 0]];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    face(b, [lo[i], lo[j], hi[j], hi[i]], color, N[i]);
    face(b, [hi[i], hi[j], inn[j], inn[i]], dim(color, 1.06), [0, 1, 0]);
    face(b, [inn[i], inn[j], bed[j], bed[i]], dim(color, 0.85), N[i].map((v) => -v));
  }
  face(b, bed, top, [0, 1, 0]);
}

function parapet(b, x, y, z, w, d, slab, band) {
  b.box(x, y - 0.12, z, w, 0.2, d, slab, { bottom: true });
  const W = w - 0.4, D = d - 0.4;
  for (const s of [-1, 1]) {
    b.box(x, y + 0.08, z + s * (D / 2 - 0.08), W, 0.62, 0.16, '#f4eee2', { top: band }); b.box(x + s * (W / 2 - 0.08), y + 0.08, z, 0.16, 0.62, D, '#f4eee2', { top: band });
    b.box(x, y + 0.7, z + s * (D / 2 - 0.08), W + 0.1, 0.1, 0.26, band); b.box(x + s * (W / 2 - 0.08), y + 0.7, z, 0.26, 0.1, D + 0.1, band);
  }
}

/** Balcony rail along the front at z, returning `back` metres to the wall on both sides. */
function rail(b, w, y, z, h, color, back = 0) {
  b.box(0, y + h, z, w, 0.09, 0.1, color);
  for (let i = 0; i <= Math.round(w / 0.4); i++) b.box(-w / 2 + (i * w) / Math.round(w / 0.4), y, z, 0.05, h, 0.05, color);
  for (const s of [-1, 1]) if (back) { b.box((s * w) / 2, y + h, z - back / 2, 0.1, 0.09, back, color); for (let i = 1; i < 5; i++) b.box((s * w) / 2, y, z - (i * back) / 5, 0.05, h, 0.05, color); }
}

/** A w x d house at z: things are fixed to its walls by side (0 front, 1 right, 2 back, 3 left). */
function home(b, w, d, z0 = 0, x0 = 0) {
  const N = [[0, 1], [1, 0], [0, -1], [-1, 0]], T = [[1, 0], [0, -1], [-1, 0], [0, 1]];
  const at = (s, a, off) => { const o = off + (s % 2 ? w : d) / 2; return [x0 + T[s][0] * a + N[s][0] * o, z0 + T[s][1] * a + N[s][1] * o]; };
  /** Panel on a wall: a along it, off how far its middle stands out. */
  const on = (s, a, y, off, pw, ph, pd, color) => { const [x, z] = at(s, a, off); b.box(x, y, z, s % 2 ? pd : pw, ph, s % 2 ? pw : pd, color, { bottom: true }); };
  const pane = (s, a, y, off, pw, ph, color) => { const p = [[-pw / 2, 0], [pw / 2, 0], [pw / 2, ph], [-pw / 2, ph]].map(([u, v]) => { const [x, z] = at(s, a + u, off); return [x, y + v, z]; }); b.quad(...p, color); };
  return {
    on,
    block: (x, y, bw, bh, bd, color) => b.box(x0 + x, y, z0, bw, bh, bd, color),
    bar: (s, a0, y0, a1, y1, off, color) => { const p = at(s, a0, off), q = at(s, a1, off); b.beam([p[0], y0, p[1]], [q[0], y1, q[1]], 0.13, color); },
    win(s, a, y, pw, ph, { frame = '#fbf7ee', shutters, shade, lintel, bars } = {}) {
      on(s, a, y - 0.1, 0.04, pw + 0.24, ph + 0.2, 0.1, frame);
      pane(s, a, y, 0.1, pw, ph, '#33505e');
      pane(s, a, y + ph * 0.55, 0.103, pw, ph * 0.45, '#5f8392'); // sky in the upper panes
      pane(s, a, y + ph - 0.12, 0.106, pw, 0.12, '#1f323c'); // shadow under the frame
      pane(s, a, y, 0.11, 0.07, ph, frame); pane(s, a, y + ph * 0.52, 0.112, pw, 0.07, frame);
      if (bars) for (const k of [-0.33, -0.17, 0.17, 0.33]) pane(s, a + pw * k, y, 0.114, 0.035, ph, '#2b3036');
      on(s, a, y - 0.2, 0.12, pw + 0.42, 0.11, 0.26, frame);
      if (shutters) for (const k of [-1, 1]) { on(s, a + k * (pw / 2 + 0.38), y - 0.05, 0.05, 0.46, ph + 0.1, 0.1, shutters); pane(s, a + k * (pw / 2 + 0.38), y + 0.12, 0.103, 0.3, ph - 0.24, dim(shutters, 0.72)); }
      if (shade) on(s, a, y + ph + 0.22, 0.3, pw + 0.6, 0.12, 0.62, shade);
      if (lintel) on(s, a, y + ph + 0.06, 0.08, pw + 0.5, 0.18, 0.2, lintel);
    },
    door(s, a, y, color, pw = 1.2, glass = false) {
      on(s, a, y, 0.04, pw + 0.3, 2.35, 0.1, '#fbf7ee');
      on(s, a, y, 0.08, pw, 2.18, 0.1, color);
      const c = glass ? '#33505e' : dim(color, 0.72);
      for (const k of [-1, 1]) { pane(s, a + k * pw * 0.24, y + 0.2, 0.135, pw * 0.36, 0.75, c); pane(s, a + k * pw * 0.24, y + 1.1, 0.135, pw * 0.36, 0.9, c); }
    },
    /** a, dd: half sizes at the eaves. Gabled along x unless `hip`. */
    roof(y, a, dd, rise, color, { hip, wall, z = d / 2, trim = '#6e4a2f' } = {}) {
      hat(b, x0, y, z0, a, dd, hip ? a - dd * 0.85 : a, rise, color, { courses: 7, ends: !!hip });
      if (hip) { face(b, [[-a, y, dd], [a, y, dd], [a, y, -dd], [-a, y, -dd]].map(([p, q, r]) => [x0 + p, q, z0 + r]), '#efe6d3', [0, -1, 0]); const r = a - dd * 0.85; b.beam([x0 - r, y + rise + 0.02, z0], [x0 + r, y + rise + 0.02, z0], 0.24, dim(color, 0.8)); return; }
      for (const s of [-1, 1]) {
        face(b, [[-a, y - 0.06, s * dd], [a, y - 0.06, s * dd], [a, y + rise - 0.08, 0], [-a, y + rise - 0.08, 0]].map(([p, q, r]) => [x0 + p, q, z0 + r]), '#5a4231', [0, -dd, -s * rise]);
        face(b, [[(s * w) / 2, y, -z], [(s * w) / 2, y, z], [(s * w) / 2, y + rise * (1 - 0.02), 0]].map(([p, q, r]) => [x0 + p, q, z0 + r]), wall, [s, 0, 0]);
        for (const k of [-1, 1]) b.beam([x0 + s * a, y, z0 + k * dd], [x0 + s * a, y + rise, z0], 0.2, trim);
        on(s > 0 ? 1 : 3, 0, y + rise * 0.3, 0.04, 0.7, 0.7, 0.1, '#5a4231');
      }
      b.beam([x0 - a, y + rise + 0.04, z0], [x0 + a, y + rise + 0.04, z0], 0.26, dim(color, 0.8));
    },
  };
}

/** Log house with its gable to the road: stone base, balcony and a deep roof, snowed under or not. */
function cabin(b, snow) {
  const W = 8.4, D = 7.6, z0 = -0.7, eave = 4.7, rise = 3.5, half = 5.5, front = D / 2 + 1.5, back = D / 2 + 0.6;
  const logs = ['#8a5a36', '#7a4e2e'], dark = '#5a3a24', cover = snow ? '#f1f6f9' : '#4d6152', h = home(b, W, D, z0);
  h.block(0, -0.9, W + 0.35, 2.0, D + 0.35, '#85837f');
  for (let i = 0; i < 14; i++) b.box((i * 37) % 8 - 3.6, 0.05 + ((i * 13) % 4) * 0.22, z0 + D / 2 + 0.17, 0.62, 0.17, 0.06, i % 2 ? '#9a9892' : '#6f6d69');
  for (let i = 0; i < 9; i++) h.block(0, 1.1 + i * 0.42, W + (i % 2 ? 0.1 : 0), 0.42, D + (i % 2 ? 0 : 0.1), logs[i % 2]);
  for (const x of [-1, 1]) for (const z of [-1, 1]) b.box((x * W) / 2, 1.1, z0 + (z * D) / 2, 0.36, 3.78, 0.36, dark);
  // Gable ends in planks.
  for (const s of [-1, 1]) for (let i = 0; i < 6; i++) {
    const t0 = i / 6, t1 = (i + 1) / 6, y0 = 4.85, a = (W / 2) * (1 - t0 * 0.96), c = (W / 2) * (1 - t1 * 0.96), z = z0 + (s * D) / 2;
    face(b, [[-a, y0 + 2.85 * t0, z], [a, y0 + 2.85 * t0, z], [c, y0 + 2.85 * t1, z], [-c, y0 + 2.85 * t1, z]], i % 2 ? '#94643e' : logs[0], [0, 0, s]);
  }
  // Roof: a thick slab on each side, ridge towards the road.
  const zf = z0 + front, zb = z0 - back, th = snow ? 0.42 : 0.2, n = snow ? 1 : 6;
  for (const s of [-1, 1]) {
    const P = (t, z, up) => [s * half * (1 - t), eave - 0.45 + (rise + 0.45) * t + up, z], out = [s * rise, half, 0];
    for (let i = 0; i < n; i++) face(b, [P(i / n, zf, th), P((i + 1) / n, zf, th), P((i + 1) / n, zb, th), P(i / n, zb, th)], n > 1 ? dim(cover, i % 2 ? 1.1 : 0.92) : cover, out);
    face(b, [P(0, zf, 0), P(1, zf, 0), P(1, zb, 0), P(0, zb, 0)], '#4c3222', out.map((v) => -v));
    face(b, [P(0, zf, 0), P(0, zb, 0), P(0, zb, th), P(0, zf, th)], dim(cover, 0.85), [s, 0, 0]);
    for (const [z, k] of [[zf, 1], [zb, -1]]) { face(b, [P(0, z, 0), P(1, z, 0), P(1, z, th), P(0, z, th)], dim(cover, 0.9), [0, 0, k]); b.beam(P(0, z - k * 0.05, -0.1), P(1, z - k * 0.05, -0.1), 0.24, dark); }
    b.beam([s * 3.3, 3.55, z0 + D / 2], [s * 3.3, 3.55 + 1.3, zf - 0.3], 0.16, dark);
  }
  b.box(2.2, 5.6, z0 - 1.9, 1.1, 3.4, 0.95, '#8a8782'); b.box(2.2, 9.0, z0 - 1.9, 1.35, snow ? 0.3 : 0.14, 1.2, snow ? cover : '#5f5d59');
  // Porch below, balcony above.
  const zp = z0 + D / 2 + 0.65;
  b.box(0, -0.9, zp, W - 0.6, 1.95, 1.3, '#85837f', { top: '#a9805a' }); b.box(-1.9, -0.9, zp + 0.95, 1.9, 1.5, 0.6, '#85837f');
  b.box(0, 3.55, zp, W - 0.4, 0.18, 1.35, '#a0754e', { bottom: true }); rail(b, W - 0.5, 3.73, zp + 0.6, 0.85, dark, 1.2);
  for (const x of [-3.8, 0.2, 3.8]) b.box(x, 1.05, zp + 0.55, 0.2, 2.5, 0.2, dark);
  h.door(0, -1.9, 1.1, '#3f5f4a', 1.25); h.win(0, 1.9, 1.75, 1.9, 1.3, { shutters: '#3f5f4a' });
  h.door(0, 0, 3.73, '#a9805a', 1.4, true); for (const x of [-2.6, 2.6]) h.win(0, x, 4.0, 0.9, 0.95);
  for (const s of [1, 3]) for (const x of [-2, 1.7]) h.win(s, x, 2.0, 1.2, 1.3, { shutters: '#3f5f4a' });
  for (const x of [-2.4, 1.6]) h.win(2, x, 2.0, 1.2, 1.2, { shutters: '#3f5f4a' });
}

// Collision radius per unit of scale; 0 = drive through. `soft` props break instead of stopping the car.
export const SOLID = { pine: 0.35, pineSnow: 0.35, leafy: 0.4, autumn: 0.38, poplar: 0.35, palm: 0.35, cactus: 0.4, rock: 1.25, rockRed: 1.5, rockSnow: 1.4, bush: 0.7, dryBush: 0.5, lamp: 0.15, bale: 0.8, post: 0.1 };
export const SOFT = { cactus: ['#4f8450', '#5b935b'], bush: ['#6d9440', '#587a32'], dryBush: ['#a9954f'], lamp: ['#4a5058', '#ffe2a0'], bale: ['#d9b65a', '#c79f45'], post: ['#eef0ee', '#d8372a'] };
export const BOXES = { houseA: [5.1, 4.8], houseB: [4.6, 4.8], houseC: [5.1, 4.7], chalet: [4.4, 4.6], cabin: [4.4, 4.6], adobe: [4.7, 4.5], barn: [5.5, 7.2] };
// Wall washes, multiplied into the whole house.
export const WASH = { houseA: [[1, 1, 1], [1, 0.9, 0.7], [0.82, 0.95, 0.86], [1, 0.84, 0.76]], houseB: [[1, 1, 1], [1, 0.93, 0.74], [0.95, 0.84, 0.76], [0.84, 0.93, 1]], houseC: [[1, 1, 1], [0.76, 0.93, 0.9], [1, 0.87, 0.66], [0.98, 0.8, 0.78], [0.8, 0.86, 1]] };

const geos = new Map();
export function propGeo(name) {
  if (!geos.has(name)) {
    const b = new Builder();
    make[name](b);
    const g = b.geometry();
    g.userData.shared = true;
    geos.set(name, g);
  }
  return geos.get(name);
}
const propMat = new THREE.MeshLambertMaterial({ vertexColors: true });
propMat.userData.shared = true;
export const vertexMat = () => propMat;

/** Collects thousands of props and draws them as instanced meshes, one per kind and map tile. */
export class Scatter {
  constructor(tile = 300) {
    this.tile = tile;
    this.bins = new Map();
    this.count = 0;
  }

  add(name, x, y, z, h = 0, s = 1, tint = 1) {
    const key = `${name}|${Math.floor(x / this.tile)}|${Math.floor(z / this.tile)}`;
    if (!this.bins.has(key)) this.bins.set(key, { name, list: [] });
    const bin = this.bins.get(key), item = { x, y, z, h, s, tint, bin, i: bin.list.length };
    bin.list.push(item);
    this.count++;
    return item;
  }

  build() {
    const group = (this.group = new THREE.Group()), o = new THREE.Object3D(), c = new THREE.Color();
    this.meshes = [];
    for (const bin of this.bins.values()) {
      const m = new THREE.InstancedMesh(propGeo(bin.name), propMat, bin.list.length);
      let x = 0, z = 0;
      bin.list.forEach((p, i) => {
        o.position.set(p.x, p.y, p.z);
        o.rotation.y = p.h;
        o.scale.setScalar(p.s);
        o.updateMatrix();
        m.setMatrixAt(i, o.matrix);
        m.setColorAt(i, p.tint.length ? c.setRGB(...p.tint) : c.setRGB(p.tint, p.tint, p.tint * 0.97));
        x += p.x; z += p.z;
      });
      m.castShadow = true;
      m.userData.mid = [x / bin.list.length, z / bin.list.length];
      m.computeBoundingSphere();
      m.matrixAutoUpdate = false;
      bin.mesh = m;
      group.add(m);
      this.meshes.push(m);
    }
    return group;
  }

  /** Removes one prop from view after it has been knocked over. */
  hide(item) {
    const o = new THREE.Object3D();
    o.position.set(item.x, -500, item.z);
    o.scale.setScalar(0.001);
    o.updateMatrix();
    item.bin.mesh.setMatrixAt(item.i, o.matrix);
    item.bin.mesh.instanceMatrix.needsUpdate = true;
  }

  update(cx, cz, far) {
    for (const m of this.meshes) {
      m.visible = Math.hypot(m.userData.mid[0] - cx, m.userData.mid[1] - cz) < far;
    }
  }
}

/** Town buildings: boxes with tiled window textures, merged into one mesh per facade. */
export class Buildings {
  constructor(night = false) {
    this.night = night;
    this.walls = Array.from({ length: FACADE_COUNT }, () => new Builder());
    this.trim = new Builder();
    this.glow = new Builder();
    this.colliders = [];
  }

  add(x, y, z, w, d, h, rot, style, R) {
    const b = this.walls[style].at(x, y, z, rot), t = this.trim.at(x, y, z, rot), k = R.range(0.82, 1.06), tint = [k, k * R.range(0.96, 1), k * R.range(0.92, 1)];
    const uv = [26, 28], base = 4.4, u0 = R.int(0, 7) / 8, v0 = R.int(0, 7) / 8;
    // Shop floor.
    t.box(0, -2, 0, w + 0.3, base + 2, d + 0.3, '#4b5058', { top: '#8d9296' });
    const awn = R.pick(['#d8372a', '#2f7f86', '#ffc83d', '#3a56c5', '#efe6d3', '#7fb03a']);
    const g = this.night ? this.glow.at(x, y, z, rot) : t;
    for (const [hx, hz, len, r] of [[0, d / 2, w, 0], [0, -d / 2, w, Math.PI], [w / 2, 0, d, Math.PI / 2], [-w / 2, 0, d, -Math.PI / 2]]) {
      const s = Math.sin(r), c = Math.cos(r), n = Math.max(1, Math.floor(len / 7));
      for (let i = 0; i < n; i++) {
        const o = (i + 0.5 - n / 2) * (len / n), ww = (len / n) * 0.74, q = 0.18;
        const P = (a, yy, off) => [hx + c * a + s * off, yy, hz - s * a + c * off];
        g.quad(P(o - ww / 2, 0.5, q), P(o + ww / 2, 0.5, q), P(o + ww / 2, 3.1, q), P(o - ww / 2, 3.1, q), this.night ? R.pick(['#ffcf8a', '#ff9e6b', '#8fd6ff', '#ffe7bd', '#f58ad0']) : '#7fa3b3');
        // Window frames, a door in one bay and a lit sign board over it.
        for (const k of i === n >> 1 ? [-0.5, -0.17, 0.17, 0.5] : [-0.5, 0, 0.5]) t.quad(P(o + ww * k - 0.07, 0.4, q + 0.03), P(o + ww * k + 0.07, 0.4, q + 0.03), P(o + ww * k + 0.07, 3.2, q + 0.03), P(o + ww * k - 0.07, 3.2, q + 0.03), '#e9e4d8');
        t.quad(P(o - ww / 2 - 0.1, 0.35, q + 0.02), P(o + ww / 2 + 0.1, 0.35, q + 0.02), P(o + ww / 2 + 0.1, 0.62, q + 0.02), P(o - ww / 2 - 0.1, 0.62, q + 0.02), '#8a5a3c');
        if (i === n >> 1) {
          const dw = ww * 0.15;
          t.quad(P(o - dw, 0.1, q + 0.04), P(o + dw, 0.1, q + 0.04), P(o + dw, 2.6, q + 0.04), P(o - dw, 2.6, q + 0.04), '#3a2c25');
          t.quad(P(o - dw * 0.7, 1.0, q + 0.06), P(o + dw * 0.7, 1.0, q + 0.06), P(o + dw * 0.7, 2.4, q + 0.06), P(o - dw * 0.7, 2.4, q + 0.06), '#8fb4c4');
        }
        t.quad(P(o - ww * 0.42, 3.42, q + 0.03), P(o + ww * 0.42, 3.42, q + 0.03), P(o + ww * 0.42, 4.15, q + 0.03), P(o - ww * 0.42, 4.15, q + 0.03), awn);
        if (R() < 0.6) t.quad(P(o - ww / 2 - 0.2, 3.2, 1.5), P(o + ww / 2 + 0.2, 3.2, 1.5), P(o + ww / 2 + 0.2, 3.9, 0.15), P(o - ww / 2 - 0.2, 3.9, 0.15), awn);
      }
    }
    // Main block, with a setback on tall towers.
    const tall = h > 34, h1 = tall ? h * R.range(0.55, 0.75) : h;
    b.box(0, base, 0, w, h1 - base, d, tint, { top: '#7c8288', uv, u0, v0 });
    t.box(0, h1, 0, w + 0.5, 0.7, d + 0.5, '#d8d3c8', { top: '#6f757a' });
    if (tall) {
      b.box(0, h1 + 0.7, 0, w * 0.72, h - h1, d * 0.72, tint, { top: '#7c8288', uv, u0, v0 });
      t.box(0, h + 0.7, 0, w * 0.74, 0.6, d * 0.74, '#d8d3c8', { top: '#6f757a' });
      if (h > 60) t.cyl(0, h + 1, 0, 0.35, 0.08, 14, 5, '#c9ced1');
    }
    const top = (tall ? h : h1) + 0.7;
    for (let i = 0; i < 3; i++) t.box(R.range(-w * 0.25, w * 0.25), top, R.range(-d * 0.25, d * 0.25), R.range(1.5, 4), R.range(1, 2.6), R.range(1.5, 4), '#9aa0a4');
    this.colliders.push({ x, z, hx: w / 2 + 0.2, hz: d / 2 + 0.2, h: rot });
  }

  build() {
    const g = new THREE.Group();
    this.walls.forEach((b, i) => {
      if (b.empty) return;
      const mat = new THREE.MeshLambertMaterial({ map: facade(i), vertexColors: true });
      if (this.night) { mat.emissive.set('#ffffff'); mat.emissiveMap = facadeGlow(i); mat.emissiveIntensity = 1.3; }
      const m = new THREE.Mesh(b.geometry(true), mat);
      m.castShadow = m.receiveShadow = true;
      g.add(m);
    });
    if (!this.trim.empty) {
      const m = new THREE.Mesh(this.trim.geometry(), propMat);
      m.castShadow = m.receiveShadow = true;
      g.add(m);
    }
    if (!this.glow.empty) g.add(new THREE.Mesh(this.glow.geometry(), new THREE.MeshBasicMaterial({ vertexColors: true })));
    return g;
  }
}

export const seeded = rng;
