// Full-screen map: pan, zoom, pick a place, set a route, fast travel.
import * as W from './worlddef.js';
import { MARK, drawIcon } from './world.js';
import { strokeRoads, strokeWater, showKmh, starRow } from './hud.js';
import { typeName } from './openworld.js';
import { save } from './save.js';
import { EVENT, CHAMPS, REGIONS } from './data.js';
import { TRACK } from './trackdefs.js';
import { clamp, fmtInt, ordinal } from './util.js';

let ground = null;
/** The island painted from the same colours as the 3D ground, with a little hill shading. */
function groundImage(world) {
  if (ground) return ground;
  const n = 420, c = document.createElement('canvas'), g = c.getContext('2d'), im = g.createImageData(n, n), col = [0, 0, 0], step = (W.HALF * 2) / n, t = world.terrain;
  c.width = c.height = n;
  const enc = (v) => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = -W.HALF + (i + 0.5) * step, z = -W.HALF + (j + 0.5) * step, k = (j * n + i) * 4, e = W.inland(x, z);
    if (e < -160) continue;
    const y = t.sample(x, z), dx = (t.sample(x + step, z) - y) / step, dz = (t.sample(x, z + step) - y) / step, ny = 1 / Math.hypot(dx, dz, 1);
    if (y < 0) { const s = clamp(1 + y / 13, 0, 1); im.data.set([60 + 60 * s, 158 + 40 * s, 168 + 30 * s, 255 * clamp((e + 160) / 90, 0, 1)], k); continue; }
    t.o.color(x, z, y, ny, 99, col);
    const sh = clamp(1 + (dx + dz) * 0.9, 0.55, 1.3);
    im.data.set([enc(col[0]) * sh, enc(col[1]) * sh, enc(col[2]) * sh, 255], k);
  }
  g.putImageData(im, 0, 0);
  ground = c;
  return c;
}

export class MapScreen {
  constructor(app, world) {
    this.app = app; this.m = world;
    const el = (this.el = document.createElement('div'));
    el.className = 'screen map';
    const d = save.d, ev = Object.keys(d.events).length;
    el.innerHTML = `<canvas></canvas>
      <div class="map-top"><button class="btn icon tap" data-a="close" aria-label="Close map">✕</button><h2>Sahya</h2>
      <p><b>${ev}</b>/20 events <b>${save.starCount}</b>/63 stars <b>${d.boards.length}</b>/40 boards <b>${d.discovered.length}</b>/${W.places.length} places</p></div>
      <div class="map-zoom"><button class="btn icon tap" data-a="in" aria-label="Zoom in">+</button><button class="btn icon tap" data-a="out" aria-label="Zoom out">−</button><button class="btn icon tap" data-a="me" aria-label="Centre on my car">◎</button></div>
      <div class="map-card" hidden></div><p class="map-hint">${app.touchy ? 'Drag to move, pinch to zoom, tap a place or road' : 'Drag or use the arrow keys, scroll to zoom, click a place or road'}</p><p class="map-credit">Outline: DataMeet · Rivers © OpenStreetMap contributors</p>`;
    app.ui.root.append(el);
    this.c = el.querySelector('canvas'); this.g = this.c.getContext('2d');
    this.card = el.querySelector('.map-card');
    groundImage(world.world);
    this.scale = Math.min(innerWidth, innerHeight * 1.5) / 3200;
    this.x = world.car.x; this.z = world.car.z;
    this.sel = null;
    this.keys = app.input.keys;
    el.addEventListener('click', (e) => {
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (a === 'close') app.closeMap();
      else if (a === 'in') this._zoom(1.5); else if (a === 'out') this._zoom(1 / 1.5);
      else if (a === 'me') { this.x = world.car.x; this.z = world.car.z; this.dirty = true; } else if (a === 'route') this.route(); else if (a === 'travel') this.travel(); else if (a === 'clear') { world.setRoute(null); this.select(null); }
    });
    this._pointers();
    this.resize();
    if (world.goal) this.select(world.goal);
  }

  resize() {
    this.d = Math.min(2, devicePixelRatio || 1);
    this.w = innerWidth; this.h = innerHeight;
    this.c.width = this.w * this.d; this.c.height = this.h * this.d;
    this.dirty = true;
  }

  _zoom(k, px = this.w / 2, py = this.h / 2) {
    const s = clamp(this.scale * k, Math.min(this.w, this.h) / 6800, 1.6), wx = this.x + (px - this.w / 2) / this.scale, wz = this.z + (py - this.h / 2) / this.scale;
    this.x = wx - (px - this.w / 2) / s; this.z = wz - (py - this.h / 2) / s;
    this.scale = s;
    this._clamp();
  }
  _clamp() { this.x = clamp(this.x, -3000, 3000); this.z = clamp(this.z, -3000, 3000); this.dirty = true; }

  _pointers() {
    const c = this.c, P = new Map();
    let moved = 0, pinch = 0;
    c.addEventListener('pointerdown', (e) => { P.set(e.pointerId, [e.clientX, e.clientY]); if (P.size === 1) moved = 0; pinch = 0; try { c.setPointerCapture(e.pointerId); } catch { /* synthetic */ } });
    c.addEventListener('pointermove', (e) => {
      const p = P.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p[0], dy = e.clientY - p[1];
      p[0] = e.clientX; p[1] = e.clientY;
      moved += Math.abs(dx) + Math.abs(dy);
      if (P.size === 1) { this.x -= dx / this.scale; this.z -= dy / this.scale; this._clamp(); } else if (P.size === 2) {
        const [a, b] = [...P.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (pinch) this._zoom(d / pinch, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
        pinch = d; moved = 99;
      }
    });
    const up = (e) => { if (!P.delete(e.pointerId)) return; if (e.type === 'pointerup' && moved < 9 && !P.size) this._tap(e.clientX, e.clientY); pinch = 0; };
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
    c.addEventListener('wheel', (e) => { e.preventDefault(); this._zoom(Math.exp(-e.deltaY * 0.0014), e.clientX, e.clientY); }, { passive: false });
  }

  _tap(px, py) {
    const x = this.x + (px - this.w / 2) / this.scale, z = this.z + (py - this.h / 2) / this.scale;
    let b = null, bd = 30 / this.scale;
    for (const p of W.places) { const d = Math.hypot(p.x - x, p.z - z); if (d < bd) { bd = d; b = p; } }
    if (b) return this.select(b);
    const r = this.m._nearestRoad(x, z), q = r && r.road.path.at(r.s, {});
    if (q && Math.hypot(q.x - x, q.z - z) * this.scale < 34) this.select({ x: q.x, z: q.z, name: r.road.name, pin: true });
    else this.select(null);
    return undefined;
  }

  select(p) {
    this.sel = p;
    this.dirty = true;
    const c = this.card;
    c.hidden = !p;
    if (!p) return;
    this.app.audio.ui('move');
    let sub = 'Pin on the road', info = '';
    if (!p.pin) {
      sub = `${typeName(p)} · ${REGIONS[W.regionAt(p.x, p.z)].name}`;
      if (p.event) { const e = EVENT[p.event], t = TRACK[e.track], b = save.d.events[p.event]; info = `${t.stage ? `${(t.len / 1000).toFixed(1)} km` : `${e.laps} laps`}, ${e.field} cars, ${fmtInt(e.purse)} cr${b ? `. Best finish ${ordinal(b)}` : ''}`; } else if (p.champ) { const l = save.champLock(p.champ), ch = CHAMPS.find((q) => q.id === p.champ); info = l ? l.join('. ') : `${ch.races.length} races, ${fmtInt(ch.bonus)} cr bonus`; } else if (p.targets) info = `${starRow(save.d.stars[p.id] || 0)} ${p.targets.map((t) => (p.unit === 'points' ? fmtInt(t) : showKmh(t))).join(' / ')}`;
    }
    const known = !p.pin && save.isDiscovered(p.id), on = this.m.goal === p;
    c.innerHTML = `<h3>${p.name}</h3><p>${sub}</p>${info ? `<p class="dim">${info}</p>` : ''}<div class="row">${on ? '<button class="btn" data-a="clear">Clear route</button>' : '<button class="btn hot" data-a="route">Set route</button>'}${p.pin ? '' : `<button class="btn" data-a="travel" ${known ? '' : 'disabled'}>${known ? 'Fast travel' : 'Drive there first'}</button>`}</div>`;
  }
  route() { if (this.sel && this.m.setRoute(this.sel)) { this.app.audio.ui('ok'); this.app.closeMap(); } else this.app.audio.ui('no'); }
  travel() { if (this.sel && !this.sel.pin && save.isDiscovered(this.sel.id)) { this.app.audio.ui('ok'); const p = this.sel; this.app.closeMap(); this.m.fastTravel(p); } }

  /** Keyboard and gamepad: move the map and pick whatever is nearest the middle. */
  nav(name) {
    const s = 90 / this.scale, D = { 'nav-left': [-s, 0], 'nav-right': [s, 0], 'nav-up': [0, -s], 'nav-down': [0, s] }[name];
    if (D) {
      this.x += D[0]; this.z += D[1]; this._clamp();
      let b = null, bd = 70 / this.scale;
      for (const p of W.places) { const d = Math.hypot(p.x - this.x, p.z - this.z); if (d < bd) { bd = d; b = p; } }
      if (b !== this.sel) this.select(b);
      this.cross = true;
    } else if (name === 'nav-ok' || name === 'enter') this.route();
    else if (name === 'camera') this.travel();
    else if (name === 'nav-back' || name === 'pause' || name === 'map') this.app.closeMap();
  }

  draw() {
    if (!this.dirty) return;
    this.dirty = false;
    const { g, d, scale: s, m } = this, X = (x) => (x - this.x) * s + this.w / 2, Z = (z) => (z - this.z) * s + this.h / 2;
    g.setTransform(d, 0, 0, d, 0, 0);
    g.fillStyle = '#3c9ea8'; g.fillRect(0, 0, this.w, this.h);
    g.imageSmoothingQuality = 'high';
    g.drawImage(ground, X(-W.HALF), Z(-W.HALF), W.HALF * 2 * s, W.HALF * 2 * s);
    g.save();
    g.translate(this.w / 2 - this.x * s, this.h / 2 - this.z * s); g.scale(s, s);
    g.lineCap = g.lineJoin = 'round';
    const min = (r, px) => Math.max(r, px / s);

    strokeWater(g, '#4aa7bd', 2 / s);
    strokeRoads(g, (r) => min(r.path.width + 8, { highway: 6, coast: 5, lane: 4, street: 3, dirt: 3 }[r.kind]), () => 'rgba(23,25,31,.75)');
    strokeRoads(g, (r) => min(r.path.width, { highway: 4, coast: 3, lane: 2.2, street: 1.5, dirt: 1.4 }[r.kind]), (r) => ({ highway: '#ffc83d', coast: '#fff4e0', dirt: '#c9a06a', snow: '#a9dcf7', sand: '#ecc682', cobble: '#e3bfa6' })[r.top] || '#fff4e0');
    if (m.guide) {
      g.beginPath();
      for (const p of m.guide.route.pts.slice(Math.max(0, m.guide.i - 1))) g.lineTo(p[0], p[2]);
      g.lineWidth = min(12, 6); g.strokeStyle = '#ff4b2b'; g.stroke();
    }
    g.restore();
    if (s > 0.16) {
      g.font = 'italic 600 13px "Avenir Next Condensed", "Arial Narrow", sans-serif'; g.textAlign = 'center'; g.lineWidth = 3;
      for (const v of W.rivers) for (const f of v.path.length > 2000 ? [0.3, 0.7] : [0.5]) {
        const i = Math.floor(v.path.n * f), x = X(v.path.X[i]), y = Z(v.path.Z[i]);
        let a = Math.atan2(v.path.TZ[i], v.path.TX[i]);
        if (Math.abs(a) > Math.PI / 2) a += Math.PI;
        g.save(); g.translate(x, y); g.rotate(a); g.strokeStyle = 'rgba(12,60,78,.85)'; const name = v.name === 'Mula-Mutha' && f < 0.5 ? 'Mula' : v.name; g.strokeText(name, 0, -7); g.fillStyle = '#e4f6fb'; g.fillText(name, 0, -7); g.restore();
      }
    }
    const r = clamp(9 + s * 16, 9, 17);
    for (const p of W.places) {
      const x = X(p.x), y = Z(p.z), known = save.isDiscovered(p.id), big = p === this.sel ? 1.45 : 1;
      if (x < -30 || y < -30 || x > this.w + 30 || y > this.h + 30) continue;
      g.beginPath(); g.arc(x, y, r * big + 2, 0, 7); g.fillStyle = p === this.sel ? '#fff4e0' : '#17191f'; g.fill();
      drawIcon(g, p.type, x, y, r * big, known ? MARK[p.type] : '#98a2a8');
      if (save.d.stars[p.id] === 3 || save.d.events[p.event] === 1 || save.d.champs[p.champ] === 1) { g.fillStyle = '#ffc83d'; g.strokeStyle = '#17191f'; g.lineWidth = 3; g.font = `900 ${r}px sans-serif`; g.textAlign = 'center'; g.strokeText('★', x + r * 0.9, y - r * 0.4); g.fillText('★', x + r * 0.9, y - r * 0.4); }
    }
    if (this.sel?.pin) { const x = X(this.sel.x), y = Z(this.sel.z); g.beginPath(); g.arc(x, y, 9, 0, 7); g.fillStyle = '#ff4b2b'; g.fill(); g.lineWidth = 3; g.strokeStyle = '#fff4e0'; g.stroke(); }
    const c = m.car;
    g.save(); g.translate(X(c.x), Z(c.z)); g.rotate(Math.PI - c.h);
    g.beginPath(); g.moveTo(0, -15); g.lineTo(11, 12); g.lineTo(0, 6); g.lineTo(-11, 12); g.closePath();
    g.fillStyle = '#ff4b2b'; g.fill(); g.lineWidth = 3; g.strokeStyle = '#fff4e0'; g.stroke();
    g.restore();
    if (this.cross) { g.strokeStyle = '#17191f'; g.lineWidth = 2; g.beginPath(); g.arc(this.w / 2, this.h / 2, 26, 0, 7); g.stroke(); }
  }

  close() { this.el.remove(); }
}
