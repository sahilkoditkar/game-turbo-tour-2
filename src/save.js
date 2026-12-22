// Player progress, settings and best times, kept in localStorage.
import { CAR, CARS, START_CREDITS, LEVEL_CREDITS, STAR_CREDITS, XP, noUpgrades, upgradeCost, MAX_UPGRADE, CHAMPS, CHAMP_NEED_PLACE } from './data.js';

const KEY = 'turbotour.save.v1';
const SETTINGS_KEY = 'turbotour.settings.v1';
const TIMES_KEY = 'turbotour.times.v1';
const GHOST_KEY = 'turbotour.ghost.v1.';

// Falls back to memory when storage is blocked (private windows, embedded frames).
const memory = new Map();
export const store = {
  get(k) {
    try { const v = localStorage.getItem(k); if (v != null) return v; } catch { /* blocked */ }
    return memory.get(k) ?? null;
  },
  set(k, v) {
    memory.set(k, v);
    try { localStorage.setItem(k, v); return true; } catch { return false; }
  },
  del(k) {
    memory.delete(k);
    try { localStorage.removeItem(k); } catch { /* blocked */ }
  },
};
const read = (k) => {
  try { return JSON.parse(store.get(k)); } catch { return null; }
};

export const xpForLevel = (level) => Math.round(1500 * Math.pow(1.18, level - 1));
/** Level from total XP. Level 2 takes 1,500 XP and each later level 18% more. */
export function levelInfo(xp) {
  let level = 1;
  while (xp >= xpForLevel(level)) { xp -= xpForLevel(level); level++; }
  return { level, into: xp, need: xpForLevel(level) };
}

const freshSave = () => ({
  credits: START_CREDITS, xp: 0,
  cars: { retro62: { upg: noUpgrades(), color: CAR.retro62.color } },
  current: 'retro62',
  discovered: [], boards: [], stars: {}, best: {}, events: {}, champs: {}, champRun: null,
  guide: 0, pos: null,
  stats: { races: 0, wins: 0, nearMisses: 0, topSpeed: 0, distance: 0 },
});

const freshSettings = () => ({
  quality: 'auto', master: 0.8, music: 0.45, sfx: 0.9, units: 'kmh', touch: 'slide', autoGas: true,
  tiltSens: 1, camera: 0, routeLine: true, assist: null, // assist: null = on for touch, off otherwise
});

class Save {
  constructor() {
    this.listeners = new Set();
    this.load();
  }

  load() {
    const f = freshSave(), d = read(KEY);
    this.d = d && typeof d === 'object' ? { ...f, ...d, stats: { ...f.stats, ...d.stats } } : f;
    // Drop anything that no longer exists so an old save can never break the game.
    for (const id of Object.keys(this.d.cars)) {
      if (!CAR[id]) delete this.d.cars[id];
      else this.d.cars[id].upg = { ...noUpgrades(), ...this.d.cars[id].upg };
    }
    if (!Object.keys(this.d.cars).length) this.d.cars = f.cars;
    if (!this.d.cars[this.d.current]) this.d.current = Object.keys(this.d.cars)[0];
    this.settings = { ...freshSettings(), ...read(SETTINGS_KEY) };
    this.times = read(TIMES_KEY) || {};
  }

  commit() { store.set(KEY, JSON.stringify(this.d)); }
  commitSettings() { store.set(SETTINGS_KEY, JSON.stringify(this.settings)); }
  get started() { return this.d.guide > 0 || this.d.xp > 0 || this.d.pos != null; }

  reset() {
    this.d = freshSave();
    this.commit();
  }

  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(ev) { for (const l of this.listeners) l(ev); }

  // --- progression -------------------------------------------------------------------------
  get level() { return levelInfo(this.d.xp).level; }

  addXP(n, why = '') {
    const before = this.level;
    this.d.xp += Math.round(n);
    const after = this.level;
    if (n > 0) this.emit({ type: 'xp', n: Math.round(n), why });
    for (let l = before + 1; l <= after; l++) {
      this.d.credits += LEVEL_CREDITS;
      this.emit({ type: 'level', level: l, credits: LEVEL_CREDITS });
    }
    this.commit();
    return after - before;
  }

  addCredits(n, why = '') {
    this.d.credits += Math.round(n);
    this.emit({ type: 'credits', n: Math.round(n), why });
    this.commit();
  }

  /** Records a star result. Pays only for stars not earned before; returns how many were new. */
  setStars(id, stars, value) {
    const had = this.d.stars[id] || 0;
    if (value > (this.d.best[id] || 0)) this.d.best[id] = value;
    const fresh = Math.max(0, stars - had);
    if (fresh) {
      this.d.stars[id] = stars;
      this.addCredits(fresh * STAR_CREDITS, 'stars');
      this.addXP(fresh * XP.star, 'stars');
    }
    this.commit();
    return fresh;
  }
  get starCount() { return Object.values(this.d.stars).reduce((a, b) => a + b, 0); }

  discover(id) {
    if (this.d.discovered.includes(id)) return false;
    this.d.discovered.push(id);
    this.addXP(XP.discover, 'discovery');
    return true;
  }
  isDiscovered(id) { return this.d.discovered.includes(id); }

  smash(i) {
    if (this.d.boards.includes(i)) return false;
    this.d.boards.push(i);
    this.addXP(XP.board, 'bonus board');
    return true;
  }

  // --- cars ----------------------------------------------------------------------------------
  owns(id) { return !!this.d.cars[id]; }
  get car() { return this.d.cars[this.d.current]; }

  buyCar(id) {
    const c = CARS.find((x) => x.id === id);
    if (!c || this.owns(id) || this.d.credits < c.price) return false;
    this.d.credits -= c.price;
    this.d.cars[id] = { upg: noUpgrades(), color: c.color };
    this.d.current = id;
    this.commit();
    this.emit({ type: 'car', id });
    return true;
  }
  selectCar(id) {
    if (!this.owns(id)) return false;
    this.d.current = id;
    this.commit();
    this.emit({ type: 'car', id });
    return true;
  }
  paint(id, color) {
    if (!this.owns(id)) return;
    this.d.cars[id].color = color;
    this.commit();
    this.emit({ type: 'car', id });
  }
  buyUpgrade(id, part) {
    const c = this.d.cars[id];
    if (!c || c.upg[part] >= MAX_UPGRADE) return false;
    const cost = upgradeCost(id, c.upg[part]);
    if (this.d.credits < cost) return false;
    this.d.credits -= cost;
    c.upg[part]++;
    this.commit();
    this.emit({ type: 'car', id });
    return true;
  }

  // --- championships -------------------------------------------------------------------------
  /** null when open, otherwise the reasons it is locked. */
  champLock(id) {
    const c = CHAMPS.find((x) => x.id === id), why = [];
    if (this.level < c.level) why.push(`Reach level ${c.level}`);
    if (c.need && !(this.d.champs[c.need] <= CHAMP_NEED_PLACE)) {
      why.push(`Finish top ${CHAMP_NEED_PLACE} in the ${CHAMPS.find((x) => x.id === c.need).name}`);
    }
    return why.length ? why : null;
  }

  // --- time trial ----------------------------------------------------------------------------
  bestTime(track, car) { return this.times[`${track}|${car}`] ?? null; }
  bestTrackTime(track) {
    let b = null;
    for (const [k, v] of Object.entries(this.times)) if (k.startsWith(track + '|') && (b == null || v < b.time)) b = { time: v, car: k.split('|')[1] };
    return b;
  }
  setTime(track, car, t, ghost) {
    const k = `${track}|${car}`;
    if (this.times[k] != null && this.times[k] <= t) return false;
    this.times[k] = t;
    store.set(TIMES_KEY, JSON.stringify(this.times));
    if (ghost) store.set(GHOST_KEY + k, ghost);
    return true;
  }
  ghost(track, car) { return store.get(GHOST_KEY + `${track}|${car}`); }
}

export const save = new Save();
