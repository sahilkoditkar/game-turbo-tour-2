// Every texture in the game is painted here on a canvas.
import * as THREE from 'three';
import { rng } from './util.js';

const cache = new Map();
let anisotropy = 8;
export const setAnisotropy = (n) => { anisotropy = n; };

function canvasTex(key, w, h, draw, { srgb = true, repeat = true } = {}) {
  if (cache.has(key)) return cache.get(key);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = anisotropy;
  cache.set(key, t);
  return t;
}

function speckle(g, w, h, seed, n, lo, hi, size = 2, alpha = 0.5) {
  const R = rng(seed);
  for (let i = 0; i < n; i++) {
    const v = Math.round(R.range(lo, hi)), s = R.range(0.5, size);
    g.fillStyle = `rgba(${v},${v},${v},${alpha * R.range(0.3, 1)})`;
    const x = R() * w, y = R() * h;
    g.fillRect(x, y, s, s);
    // Wrap at the edges so the tile has no seam.
    if (x + s > w) g.fillRect(x - w, y, s, s);
    if (y + s > h) g.fillRect(x, y - h, s, s);
  }
}

/** Neutral noise that multiplies vertex colours on terrain. */
export const groundDetail = () => canvasTex('ground', 256, 256, (g, w, h) => {
  g.fillStyle = '#e4e4e4';
  g.fillRect(0, 0, w, h);
  const R = rng(5);
  for (let i = 0; i < 70; i++) {
    const x = R() * w, y = R() * h, r = R.range(14, 46), v = R() < 0.5 ? 205 : 250;
    for (const ox of [-w, 0, w]) for (const oy of [-h, 0, h]) {
      const k = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
      k.addColorStop(0, `rgba(${v},${v},${v},.4)`);
      k.addColorStop(1, `rgba(${v},${v},${v},0)`);
      g.fillStyle = k;
      g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
    }
  }
  speckle(g, w, h, 9, 9000, 150, 255, 2.4, 0.5);
});

/*
 * Roads. The texture spans the full width (u) and repeats every 24 m along the road (v).
 */
const ROAD = {
  track: { base: '#54565b', edge: '#f1efe8', edgeW: 0.012, rubber: true },
  highway: { base: '#5a5b5f', edge: '#f1efe8', edgeW: 0.012, lanes: [[0.25, 'dash'], [0.49, 'line', '#e8b93a'], [0.51, 'line', '#e8b93a'], [0.75, 'dash']] },
  coast: { base: '#5e5d5c', edge: '#f1efe8', edgeW: 0.014, lanes: [[0.5, 'dash', '#e8b93a']] },
  lane: { base: '#66625c', edge: '#d8d2c2', edgeW: 0, lanes: [[0.5, 'dash']], worn: true },
  street: { base: '#4f5157', edge: '#d8d8d4', edgeW: 0, lanes: [[0.49, 'line', '#e8b93a'], [0.51, 'line', '#e8b93a']] },
  dirt: { dirt: true, base: '#a2805a' },
  snow: { dirt: true, base: '#cfd9e0', rut: '92,116,136', chips: ['rgba(120,140,156,.3)', 'rgba(255,255,255,.7)'] },
  sand: { dirt: true, base: '#dcb87c', rut: '120,82,40', chips: ['rgba(140,98,52,.3)', 'rgba(255,232,186,.5)'] },
  cobble: { cobble: true, base: '#5d5650' },
  plain: { base: '#57585c', edgeW: 0 },
};
export const ROAD_U0 = 0.1, ROAD_U1 = 0.9; // the margins outside are plain, for verges in the same mesh
export const roadTexture = (kind) => canvasTex('road-' + kind, 640, 1024, (g, W, h) => {
  g.fillStyle = '#e8e8e8';
  g.fillRect(0, 0, W, h);
  speckle(g, W, h, 33, 5000, 150, 255, 2.5, 0.45);
  g.save();
  g.translate(W * ROAD_U0 - 3, 0);
  g.beginPath();
  g.rect(0, 0, W * (ROAD_U1 - ROAD_U0) + 6, h);
  g.clip();
  paintRoad(g, W * (ROAD_U1 - ROAD_U0) + 6, h, ROAD[kind]);
  g.restore();
});
function paintRoad(g, w, h, o) {
  g.fillStyle = o.base;
  g.fillRect(0, 0, w, h);
  if (o.cobble) {
    // Rows of setts, each its own shade, with a smoother gutter down both sides.
    const R = rng(5), rows = 86, rh = h / rows, cols = 44, cw = w / cols;
    for (let j = 0; j < rows; j++) for (let i = -1; i < cols; i++) {
      const v = R.range(-16, 16), edge = i < 2 || i > cols - 4;
      g.fillStyle = edge ? `rgb(${120 + v},${114 + v},${106 + v})` : `rgb(${143 + v},${130 + v},${116 + v * 0.8})`;
      g.beginPath();
      g.roundRect((i + (j % 2) / 2) * cw + 0.8, j * rh + 0.8, cw - 1.6 - R(), rh - 1.6, 3);
      g.fill();
    }
    speckle(g, w, h, 17, 9000, 40, 220, 2, 0.14);
    return;
  }
  if (o.dirt) {
    const R = rng(3), rut = o.rut || '70,48,28', chips = o.chips || ['rgba(60,42,26,.35)', 'rgba(224,200,160,.4)'];
    speckle(g, w, h, 11, 16000, 60, 235, 4, 0.16);
    for (const x of [0.27, 0.73]) {
      const k = g.createLinearGradient((x - 0.13) * w, 0, (x + 0.13) * w, 0);
      k.addColorStop(0, `rgba(${rut},0)`); k.addColorStop(0.5, `rgba(${rut},.42)`); k.addColorStop(1, `rgba(${rut},0)`);
      g.fillStyle = k;
      g.fillRect((x - 0.13) * w, 0, 0.26 * w, h);
    }
    for (let i = 0; i < 400; i++) {
      g.fillStyle = R() < 0.5 ? chips[0] : chips[1];
      g.beginPath();
      g.ellipse(R() * w, R() * h, R.range(1, 5), R.range(1, 4), 0, 0, 7);
      g.fill();
    }
    return;
  }
  speckle(g, w, h, 21, 26000, 30, 190, 2.2, 0.28);
  if (o.rubber) {
    const k = g.createLinearGradient(0, 0, w, 0);
    k.addColorStop(0.1, 'rgba(20,20,24,0)'); k.addColorStop(0.36, 'rgba(20,20,24,.22)'); k.addColorStop(0.5, 'rgba(20,20,24,.12)');
    k.addColorStop(0.64, 'rgba(20,20,24,.22)'); k.addColorStop(0.9, 'rgba(20,20,24,0)');
    g.fillStyle = k;
    g.fillRect(0, 0, w, h);
  }
  if (o.worn) {
    const R = rng(8);
    for (let i = 0; i < 16; i++) {
      g.fillStyle = `rgba(${R() < 0.5 ? '40,38,36' : '130,124,114'},.07)`;
      g.fillRect(R() * w, R() * h, R.range(30, 150), R.range(40, 200));
    }
  }
  if (o.edgeW) {
    g.fillStyle = o.edge;
    g.fillRect(w * 0.028, 0, w * o.edgeW * 1.4, h);
    g.fillRect(w * (0.972 - o.edgeW * 1.4), 0, w * o.edgeW * 1.4, h);
  }
  for (const [x, type, col = '#eeeae0'] of o.lanes || []) {
    g.fillStyle = col;
    if (type === 'line') g.fillRect(w * x - 3, 0, 6, h);
    else for (let i = 0; i < 3; i++) g.fillRect(w * x - 4, (i / 3) * h, 8, h / 7);
  }
}

export const checker = () => canvasTex('checker', 256, 64, (g, w, h) => {
  for (let i = 0; i < 16; i++) for (let j = 0; j < 4; j++) {
    g.fillStyle = (i + j) % 2 ? '#111' : '#f4f1e8';
    g.fillRect((i * w) / 16, (j * h) / 4, w / 16, h / 4);
  }
});

export const kerbTexture = () => canvasTex('kerb', 16, 128, (g, w, h) => {
  g.fillStyle = '#f0ece2'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#d23a2b'; g.fillRect(0, 0, w, h / 2);
});

export const chevronTexture = (a = '#d8372a', b = '#f4f1e8') => canvasTex('chev' + a + b, 128, 128, (g, w, h) => {
  g.fillStyle = b; g.fillRect(0, 0, w, h);
  g.fillStyle = a;
  g.beginPath();
  g.moveTo(20, 0); g.lineTo(70, 0); g.lineTo(118, 64); g.lineTo(70, 128); g.lineTo(20, 128); g.lineTo(68, 64);
  g.fill();
});

export const wallTexture = (kind) => canvasTex('wall-' + kind, 256, 64, (g, w, h) => {
  if (kind === 'city') {
    g.fillStyle = '#d9d7d0'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#d8372a'; g.fillRect(0, 0, w / 2, 18);
    g.fillStyle = '#f4f1e8'; g.fillRect(w / 2, 0, w / 2, 18);
    speckle(g, w, h, 4, 900, 90, 200, 2, 0.25);
    g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(0, 0, 2, h);
  } else if (kind === 'wood') {
    g.fillStyle = '#7b5a3b'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#5a4029';
    for (const y of [0, 21, 42, 62]) g.fillRect(0, y, w, 3);
    speckle(g, w, h, 6, 700, 40, 140, 6, 0.2);
  } else {
    const k = g.createLinearGradient(0, 0, 0, h);
    for (const [t, c] of [[0, '#eceff0'], [0.18, '#aeb6ba'], [0.3, '#f3f5f5'], [0.48, '#8c959a'], [0.52, '#e6eaeb'], [0.7, '#a9b1b5'], [0.82, '#eff2f2'], [1, '#7d868b']]) k.addColorStop(t, c);
    g.fillStyle = k; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(60,66,70,.7)'; g.fillRect(0, 0, 5, h); g.fillRect(w / 2, 0, 5, h);
  }
});

/** Building fronts: 8 x 8 windows per tile. The matching glow map lights some of them at night. */
const FACADES = [
  { wall: '#cfc4b2', win: '#46606f', w: 0.5, h: 0.6 },
  { wall: '#a9584a', win: '#38474f', w: 0.42, h: 0.58 },
  { wall: '#8b98a5', win: '#355067', w: 0.86, h: 0.7 },
  { wall: '#5d6f80', win: '#8fb6c9', w: 0.94, h: 0.88 },
  { wall: '#e6dccb', win: '#54707a', w: 0.6, h: 0.5 },
];
export const FACADE_COUNT = FACADES.length;
export const facade = (i) => canvasTex('fac' + i, 256, 256, (g, w, h) => {
  const f = FACADES[i], R = rng(40 + i), c = w / 8;
  g.fillStyle = f.wall; g.fillRect(0, 0, w, h);
  speckle(g, w, h, i + 60, 2500, 90, 255, 2, 0.14);
  for (let x = 0; x < 8; x++) for (let y = 0; y < 8; y++) {
    const ww = c * f.w, wh = c * f.h, px = x * c + (c - ww) / 2, py = y * c + (c - wh) / 2;
    g.fillStyle = f.win; g.fillRect(px, py, ww, wh);
    g.fillStyle = `rgba(255,255,255,${R.range(0.02, 0.28)})`; g.fillRect(px, py, ww, wh * R.range(0.3, 1));
    g.fillStyle = 'rgba(0,0,0,.3)'; g.fillRect(px, py, ww, 2);
  }
});
export const facadeGlow = (i) => canvasTex('glow' + i, 256, 256, (g, w, h) => {
  const f = FACADES[i], R = rng(90 + i), c = w / 8;
  g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
  for (let x = 0; x < 8; x++) for (let y = 0; y < 8; y++) {
    if (R() > 0.42) continue;
    const ww = c * f.w, wh = c * f.h;
    g.fillStyle = R.pick(['#ffdf9e', '#ffc873', '#cfe6ff', '#ffe9c4', '#ffb35c']);
    g.globalAlpha = R.range(0.35, 1);
    g.fillRect(x * c + (c - ww) / 2, y * c + (c - wh) / 2, ww, wh);
    g.globalAlpha = 1;
  }
});

export const crowdTexture = () => canvasTex('crowd', 512, 128, (g, w, h) => {
  g.fillStyle = '#39424e'; g.fillRect(0, 0, w, h);
  const R = rng(77), cols = ['#d8372a', '#ffc83d', '#f4f1e8', '#19c2b0', '#3a56c5', '#e88b5a', '#8fbf5a', '#d96a9a'];
  for (let row = 0; row < 8; row++) for (let i = 0; i < 74; i++) {
    if (R() < 0.12) continue;
    const x = i * 7 + R.range(0, 2), y = row * 16 + 5 + R.range(-1, 1);
    g.fillStyle = R.pick(cols); g.fillRect(x, y + 4, 5, 7);
    g.fillStyle = R.pick(['#e8b894', '#a8714d', '#f0cba8', '#6d4630']); g.fillRect(x + 1, y, 3, 4);
  }
});

export const BRANDS = [
  ['VOLTA', '#19c2b0', '#0f2a33'], ['KESTREL OIL', '#ffc83d', '#17191f'], ['Nimbus', '#f4f1e8', '#3a56c5'], ['TREADWELL', '#17191f', '#f4f1e8'],
  ['PIPPA COLA', '#d8372a', '#fff4e0'], ['Orbit Tools', '#ff7a1a', '#17191f'], ['TURBO TOUR', '#17191f', '#ffc83d'], ['Halcyon', '#2f7f86', '#fff4e0'],
];
export const brandTexture = (i) => canvasTex('brand' + i, 512, 128, (g, w, h) => {
  const [t, bg, fg] = BRANDS[i % BRANDS.length];
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.fillStyle = fg;
  g.fillRect(0, h - 12, w, 5);
  g.font = 'italic 900 74px "Arial Narrow", "Helvetica Neue", Arial, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(t, w / 2, h / 2 - 2, w - 40);
});

export function labelTexture(key, text, bg, fg, w = 256, h = 128) {
  return canvasTex('label-' + key, w, h, (g) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.strokeStyle = fg; g.lineWidth = 8; g.strokeRect(8, 8, w - 16, h - 16);
    g.fillStyle = fg;
    g.font = `italic 900 ${Math.round(h * 0.55)}px "Arial Narrow", Arial, sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, w / 2, h / 2 + 4, w - 40);
  });
}

export const puff = () => canvasTex('puff', 64, 64, (g, w) => {
  const k = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
  k.addColorStop(0, 'rgba(255,255,255,1)'); k.addColorStop(0.4, 'rgba(255,255,255,.55)'); k.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = k; g.fillRect(0, 0, w, w);
}, { repeat: false });

export const blobShadow = () => canvasTex('blob', 128, 128, (g, w) => {
  // Soft under the body, dark under the sills, darkest where the tyres touch.
  for (let i = 0; i < 22; i++) { const m = w * (0.02 + i * 0.0085); g.fillStyle = 'rgba(0,0,0,.062)'; g.beginPath(); g.roundRect(m, m, w - 2 * m, w - 2 * m, w * 0.2); g.fill(); }
  for (const x of [0.2, 0.8]) for (const y of [0.235, 0.765]) {
    const k = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    k.addColorStop(0, 'rgba(0,0,0,.85)'); k.addColorStop(0.5, 'rgba(0,0,0,.5)'); k.addColorStop(1, 'rgba(0,0,0,0)');
    g.save(); g.translate(x * w, y * w); g.scale(w * 0.11, w * 0.1); g.fillStyle = k; g.fillRect(-1, -1, 2, 2); g.restore();
  }
}, { repeat: false });

export const beamTexture = () => canvasTex('beam', 8, 128, (g, w, h) => {
  const k = g.createLinearGradient(0, 0, 0, h);
  k.addColorStop(0, 'rgba(255,255,255,0)'); k.addColorStop(1, 'rgba(255,255,255,1)');
  g.fillStyle = k; g.fillRect(0, 0, w, h);
}, { repeat: false });
