// Ties everything together: the frame loop, and moving between menus, races and the open world.
import * as THREE from 'three';
import { Engine, isTouch } from './engine.js';
import { Input } from './input.js';
import { TouchControls } from './touch.js';
import { audio } from './audio.js';
import { save } from './save.js';
import { UI } from './ui.js';
import { Showroom } from './showroom.js';
import { RaceMode } from './race.js';
import { WorldMode } from './openworld.js';
import { MapScreen } from './map.js';
import { CarModel, setClearcoat } from './carmodel.js';
import { makeRivals } from './grid.js';
import { Sky } from './sky.js';
import { HQ } from './worlddef.js';
import { CAR, carSpec, noUpgrades, DIFFICULTY, EVENT, CHAMPS, CHAMP_POINTS, CHAMP_NEED_PLACE, XP, prizeFor } from './data.js';
import { TRACK } from './trackdefs.js';
import { fmtInt, fmtTime, ordinal, hashString } from './util.js';

const $ = (id) => document.getElementById(id);
const nextFrame = () => new Promise((r) => { requestAnimationFrame(() => setTimeout(r, 0)); });
const xpFor = (pos) => (pos === 1 ? XP.win : pos <= 3 ? XP.podium : XP.finish);

class App {
  constructor() {
    this.touchy = isTouch();
    this.canFull = !!document.documentElement.requestFullscreen && !navigator.standalone;
    this.audio = audio;
    this.engine = new Engine($('gl'), save.settings.quality);
    setClearcoat(this.engine.level !== 'low');
    this.input = new Input();
    this.hudRoot = $('hud');
    this.touch = new TouchControls($('touch'), this.input);
    this.ui = new UI(this, $('ui'));
    this.room = new Showroom(this.engine);
    this.mode = null; this.world = null; this.map = null;
    this.isPaused = false; this.showRoom = true; this.busy = false;
    this.frameDt = 0; this.t = 0; this.last = performance.now();
    this.thumbs = new Map();
    document.body.classList.toggle('is-touch', this.touchy);

    this.input.on((name, player) => this._action(name, player));
    addEventListener('resize', () => this._resize());
    addEventListener('orientationchange', () => setTimeout(() => this._resize(), 250));
    document.addEventListener('visibilitychange', () => { if (document.hidden) { if (this.driving) this.pause(); audio.mute(true); } else { audio.mute(false); audio.unlock(); this.last = performance.now(); } });
    addEventListener('pagehide', () => this.world && !this.world.asleep && this.world.savePos());
    const wake = () => {
      audio.unlock();
      if (!this.woke) {
        this.woke = true;
        if (this.touchy) { this.fullscreen(false); if (save.settings.touch === 'tilt') TouchControls.askTilt(); }
      }
    };
    for (const e of ['pointerup', 'keydown', 'touchend']) addEventListener(e, wake);
    this._resize();
    audio.music('menu');
    this.ui.main();
    requestAnimationFrame((n) => this._frame(n));
  }

  get driving() { return !!this.mode && !this.isPaused && !this.busy && !this.ui.open_ && !this.map; }

  // --- frame loop ------------------------------------------------------------------------------------
  _frame(now) {
    requestAnimationFrame((n) => this._frame(n));
    const ms = now - this.last, dt = Math.min(0.1, Math.max(0, ms / 1000));
    this.last = now;
    if (this.busy || document.hidden) return;
    this.t += dt;
    this.frameDt = dt;
    this.input.poll();
    this.input.enabled = this.driving;
    if (this.showRoom) {
      this.room.update(dt, this.t);
      this.engine.render(this.room.views());
      return;
    }
    if (this.map) { this.map.draw(); return; }
    if (!this.mode) return;
    if (this.driving && !this.upright) {
      this.mode.update(dt);
      if (this.showRoom || this.busy || !this.mode) return;
      this.engine.adapt(ms);
      this.dirty = 2;
    }
    // A paused picture only needs drawing once.
    if (this.dirty > 0) { this.dirty--; this.engine.render(this.mode.views(this.t)); }
  }

  _resize() {
    this.engine.resize();
    // On a phone, driving needs landscape.
    this.upright = this.touchy && innerHeight > innerWidth;
    document.body.classList.toggle('upright', this.upright);
    if (this.upright) { audio.quiet(); this.touch.active && this.touch.release(); } else if (this.touch.active) this.touch.show(this.touch.opts);
    this.mode?.resize?.();
    this.map?.resize();
    this.dirty = 2;
  }

  _action(name, player) {
    if (this.busy || this.upright) return;
    if (this.map) { this.map.nav(name); return; }
    if (this.ui.open_) { if (name.startsWith('nav-') || name === 'pause') this.ui.nav(name); return; }
    if (name === 'music') { const s = save.settings; s.music = s.music ? 0 : 0.45; save.commitSettings(); audio.volumes(); return; }
    this.mode?.action(name, player);
  }

  // --- small helpers -----------------------------------------------------------------------------------
  showCar(id, color) { this.room.show(id, color); this.room.shiftWant = innerWidth > innerHeight ? 0.17 : 0; }
  dim(on) { document.body.classList.toggle('dim', on); }
  setQuality() { this.engine.setQuality(save.settings.quality); this.engine.scale = 1; setClearcoat(this.engine.level !== 'low'); this._resize(); }
  syncCamera() { for (const v of this.mode?.views_ || (this.mode?.view ? [this.mode.view] : [])) { v.rig.mode = save.settings.camera; v.rig.snap(); } }
  note(text) { const n = $('note'); n.textContent = text; n.classList.add('show'); clearTimeout(this.nt); this.nt = setTimeout(() => n.classList.remove('show'), 3200); }
  fade() { const f = $('fade'); f.classList.remove('go'); void f.offsetWidth; f.classList.add('go'); }
  async fullscreen(toggle) {
    try {
      if (document.fullscreenElement) { if (toggle) await document.exitFullscreen(); return; }
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
      await screen.orientation?.lock?.('landscape');
    } catch { /* not supported here */ }
  }
  showControls(on, opts) {
    if (this.touchy && on) this.touch.show(opts); else this.touch.hide();
    try { if (on || opts) navigator.wakeLock?.request('screen').catch(() => {}); } catch { /* not supported */ }
  }

  /** Small pictures of the cars for the menus. */
  thumb(id, color) {
    const key = id + color;
    if (this.thumbs.has(key)) return this.thumbs.get(key);
    if (!this.ts) {
      this.ts = new THREE.Scene();
      new Sky(this.ts, 'day', this.engine);
      this.ts.children.filter((c) => c.isMesh).forEach((c) => this.ts.remove(c));
      this.ts.fog = null;
      this.ts.background = new THREE.Color('#e9dcbd');
      this.tc = new THREE.PerspectiveCamera(12.5, 2, 0.1, 60);
      this.tc.position.set(7.6, 2.7, 9.4); this.tc.lookAt(0, 0.55, 0);
    }
    const m = new CarModel(CAR[id], color, { lo: true }), r = this.engine.renderer, e = this.engine, c = document.createElement('canvas'), w = 240, h = 120, exp = r.toneMappingExposure;
    this.ts.add(m.root);
    r.setPixelRatio(1); r.setSize(w, h, false); r.setScissorTest(false); r.setViewport(0, 0, w, h);
    r.toneMappingExposure = 1;
    r.render(this.ts, this.tc);
    c.width = w; c.height = h;
    c.getContext('2d').drawImage(e.canvas, 0, 0);
    r.toneMappingExposure = exp;
    m.dispose();
    e.resize();
    this.dirty = 2;
    const url = c.toDataURL('image/jpeg', 0.85);
    this.thumbs.set(key, url);
    return url;
  }
  forgetThumb() { /* thumbnails are keyed by colour, so nothing goes stale */ }

  // --- loading ---------------------------------------------------------------------------------------------
  async _load(mode, title) {
    const el = $('load'), bar = el.querySelector('i'), txt = el.querySelector('p');
    this.busy = true;
    audio.quiet();
    el.querySelector('b').textContent = title;
    txt.textContent = ''; bar.style.transform = 'scaleX(0)';
    el.classList.add('show');
    await nextFrame();
    for (const [label, f] of mode.load()) { txt.textContent = label; bar.style.transform = `scaleX(${f})`; await nextFrame(); }
    mode.warm?.();
    this.showRoom = false;
    this.dim(false);
    this.ui.clear();
    this.isPaused = false;
    this.mode = mode;
    this.busy = false;
    this.last = performance.now();
    this.dirty = 2;
    mode.start();
    el.classList.remove('show');
  }

  toMenu() {
    this._endRace();
    if (this.world && !this.world.asleep) this.world.sleep();
    this.mode = null;
    this.touch.hide();
    this.isPaused = false;
    this.dim(false);
    this.showRoom = true;
    this.room.sky.apply();
    audio.quiet();
    audio.music('menu');
    this.input.split = false;
    this.ui.main();
  }
  _endRace() { if (this.race) { this.race.dispose(); this.race = null; } }

  // --- races outside the career ------------------------------------------------------------------------------
  quickRace(kind, S) {
    const t = TRACK[S.track], d = DIFFICULTY[S.diff], humans = kind === 'split' ? 2 : 1;
    const me = [{ spec: carSpec(S.car), name: humans > 1 ? 'Player 1' : 'You', human: 0, color: CAR[S.car].color }];
    if (humans > 1) me.push({ spec: carSpec(S.car2), name: 'Player 2', human: 1, color: S.car2 === S.car ? '#19c2b0' : CAR[S.car2].color });
    const rivals = kind === 'trial' ? [] : makeRivals({ carId: S.car, upg: noUpgrades(), count: Math.max(0, S.field - humans), skill: d.skill, dynamic: !!d.dynamic, dirt: t.surface !== 'asphalt' });
    const run = () => this._race({
      track: t, laps: S.laps, kind, entries: [...rivals, ...me], title: kind === 'trial' ? CAR[S.car].name : t.stage ? 'Stage' : `${S.laps} ${S.laps === 1 ? 'lap' : 'laps'}`,
      restart: run, quit: () => this.toMenu(), quitLabel: 'Quit to menu',
      onDone: (rows) => {
        const mine = rows.find((r) => r.human === 0), best = kind === 'trial' && save.bestTime(t.id, S.car);
        const win = rows.find((r) => r.human != null);
        this.ui.results({
          title: kind === 'trial' ? fmtTime(mine.time) : kind === 'split' ? `${win.name} wins the duel` : mine.pos === 1 ? 'You win' : `You finished ${ordinal(mine.pos)}`,
          sub: kind === 'trial' ? (this.race?.newBest ? 'That is your new best.' : `Your best is ${fmtTime(best)}.`) : t.name,
          rows: this._rows(rows), buttons: [[kind === 'trial' ? 'Go again' : 'Race again', run, true], ['Change setup', () => { this.toMenu(); this.ui.setupRace(kind); }], ['Main menu', () => this.toMenu()]],
        });
      },
    });
    return run();
  }
  _rows(rows, extra) {
    const t0 = rows[0].time;
    return rows.map((r) => ({ pos: r.pos, name: r.name, color: r.c.color, me: r.human != null, time: r.pos === 1 ? fmtTime(r.time) : `${r.est ? '~' : ''}+${(r.time - t0).toFixed(r.est ? 1 : 3)}`, extra: extra?.(r) }));
  }

  _race(o) {
    this._endRace();
    if (this.world && !this.world.asleep) this.world.sleep();
    this.touch.hide();
    this.input.split = o.kind === 'split';
    this.race = new RaceMode(this, o);
    this.raceOpts = o;
    return this._load(this.race, o.track.name);
  }

  // --- career -------------------------------------------------------------------------------------------------
  playWorld() {
    if (this.world) return this._backToWorld();
    this.world = new WorldMode(this);
    this.input.split = false;
    return this._load(this.world, 'Turbo Tour');
  }
  _backToWorld() {
    this._endRace();
    this.input.split = false;
    this.ui.clear();
    this.dim(false);
    this.showRoom = false;
    this.isPaused = false;
    this.mode = this.world;
    this.world.refreshCar();
    this.world.start();
    this.fade();
    this.dirty = 2;
  }
  dropWorld() { if (this.world) { this.world.dispose(); this.world = null; } }

  /** Opens a menu on top of the paused world. */
  _overWorld() { this.world.savePos(); audio.quiet(); this.touch.hide(); this.world.hud.el.hidden = true; this.dirty = 2; }
  _closeOver() {
    this.ui.clear();
    this.showRoom = false;
    const w = this.world;
    w.hud.el.hidden = false;
    this.last = performance.now();
    w.resume();
    this.showControls(true, { world: true });
    this.dirty = 2;
  }
  openMap() { this._overWorld(); this.map = new MapScreen(this, this.world); }
  closeMap() { this.map?.close(); this.map = null; audio.ui('back'); this._closeOver(); }

  openGarage(place) {
    this._overWorld();
    this.world.view.sound(false);
    this.showRoom = true;
    this.room.sky.apply();
    this.ui.garage(place, () => { this._closeOver(); this.world.refreshCar(); });
  }
  openEvent(id) {
    this._overWorld();
    this.ui.event(id, { close: () => this._closeOver(), start: () => this._event(id) });
  }
  _event(id) {
    const e = EVENT[id], t = TRACK[e.track];
    const start = () => {
      const upg = save.car.upg, car = save.d.current;
      return this._race({
        track: t, laps: e.laps, kind: 'race', title: t.stage ? 'Stage' : `${e.laps} laps`,
        entries: [...makeRivals({ carId: car, upg, count: e.field - 1, skill: 0.95, dynamic: true, dirt: t.surface !== 'asphalt' }), { spec: carSpec(car, upg), name: 'You', human: 0, color: save.car.color }],
        restart: start, quit: () => this._backToWorld(), quitLabel: 'Leave the race',
        onDone: (rows) => {
          const pos = rows.find((r) => r.human === 0).pos, prize = prizeFor(e.purse, pos), xp = xpFor(pos), best = save.d.events[id], lv = save.level;
          save.d.stats.races++; if (pos === 1) save.d.stats.wins++;
          save.d.events[id] = Math.min(best ?? 99, pos);
          if (save.d.guide === 1) save.d.guide = 2;
          save.addCredits(prize, 'prize');
          const up = save.addXP(xp, 'event');
          this.ui.results({
            title: pos === 1 ? 'You win' : `You finished ${ordinal(pos)}`, sub: t.name, rows: this._rows(rows), level: true,
            money: [['Prize', `+${fmtInt(prize)} cr`], ['Experience', `+${fmtInt(xp)} XP`], ...(up ? [[`Level ${lv + up} reached`, `+${fmtInt(up * 2000)} cr`]] : [])],
            buttons: [['Back to the island', () => this._backToWorld(), true], ['Race again', start]],
            cls: '',
          });
          this.ui.top.back = () => this._backToWorld();
        },
      });
    };
    return start();
  }

  openChamp(id) {
    this._overWorld();
    this.ui.champ(id, { close: () => this._closeOver(), start: (fresh) => { if (fresh || save.d.champRun?.id !== id) { save.d.champRun = { id, round: 0, points: {}, seed: Date.now() & 0xffff }; save.commit(); } this._champRound(); } });
  }
  _champRound() {
    const run = save.d.champRun, c = CHAMPS.find((q) => q.id === run.id), [tid, laps] = c.races[run.round], t = TRACK[tid], car = save.d.current, upg = save.car.upg;
    // The same seed every round keeps the same drivers in the same cars.
    const rivals = makeRivals({ carId: car, upg, count: c.field - 1, skill: c.skill, seed: run.seed ^ hashString(c.id) % 9999, dirt: t.surface !== 'asphalt' });
    const start = () => this._race({
      track: t, laps, kind: 'race', title: `${c.name}, round ${run.round + 1} of ${c.races.length}`,
      entries: [...rivals, { spec: carSpec(car, upg), name: 'You', human: 0, color: save.car.color }],
      restart: start, quit: () => this._backToWorld(), quitLabel: 'Leave the race',
      onDone: (rows) => {
        const pos = rows.find((r) => r.human === 0).pos, xp = Math.round(xpFor(pos) / 2), prev = { ...run.points };
        for (const r of rows) run.points[r.name] = (run.points[r.name] || 0) + (CHAMP_POINTS[r.pos - 1] || 0);
        run.round++;
        save.d.stats.races++; if (pos === 1) save.d.stats.wins++;
        const table = rows.map((r) => ({ name: r.name, color: r.c.color, me: r.human != null, p: run.points[r.name], best: r.pos })).sort((a, b) => b.p - a.p || a.best - b.best);
        const standings = table.map((r, i) => ({ pos: i + 1, name: r.name, color: r.color, me: r.me, time: `${r.p} pts`, extra: `+${r.p - (prev[r.name] || 0)}` }));
        const lastRound = run.round >= c.races.length, place = standings.find((r) => r.me).pos, money = [];
        let bonus = 0, cxp = xp;
        if (lastRound) {
          bonus = prizeFor(c.bonus, place); cxp += Math.round(XP.champ * (place === 1 ? 1 : place <= 3 ? 0.65 : 0.3));
          save.d.champs[c.id] = Math.min(save.d.champs[c.id] ?? 99, place);
          save.d.champRun = null;
          save.addCredits(bonus, 'championship');
          money.push(['Championship bonus', `+${fmtInt(bonus)} cr`]);
        }
        const up = save.addXP(cxp, 'championship');
        money.push(['Experience', `+${fmtInt(cxp)} XP`]);
        if (up) money.push(['Level up', `+${fmtInt(up * 2000)} cr`]);
        const nextC = CHAMPS[CHAMPS.indexOf(c) + 1];
        this.ui.results({
          title: lastRound ? (place === 1 ? `${c.name} champion` : `${ordinal(place)} in the ${c.name}`) : `${ordinal(pos)} at ${t.name}`,
          sub: lastRound ? (place <= CHAMP_NEED_PLACE && nextC ? `That qualifies you for the ${nextC.name} at level ${nextC.level}.` : place > CHAMP_NEED_PLACE && nextC ? `Finish in the top ${CHAMP_NEED_PLACE} to qualify for the ${nextC.name}.` : c.blurb) : `Standings after round ${run.round} of ${c.races.length}`,
          rows: standings, money, level: true,
          buttons: lastRound ? [['Back to the island', () => this._backToWorld(), true]] : [[`Next: ${TRACK[c.races[run.round][0]].name}`, () => this._champRound(), true], ['Back to the island', () => this._backToWorld()]],
          cls: lastRound && place === 1 ? 'gold' : '',
        });
        if (lastRound) audio.chime(true);
      },
    });
    return start();
  }

  // --- pause ----------------------------------------------------------------------------------------------------
  pause() {
    if (!this.driving) return;
    this.isPaused = true;
    this.mode.paused(true);
    this.touch.hide();
    this.dirty = 2;
    const w = this.mode === this.world, o = this.raceOpts, resume = () => this.resume();
    this.ui.pause(w
      ? { resume, map: () => { this.resume(); this.openMap(); }, garage: () => { this.resume(); this.world.fastTravel(HQ); }, quit: () => this.toMenu(), quitLabel: 'Save and quit to menu' }
      : { resume, restart: () => o.restart(), quit: () => { this.ui.clear(); o.quit(); }, quitLabel: o.quitLabel });
  }
  resume() {
    this.ui.clear();
    this.isPaused = false;
    this.last = performance.now();
    this.showControls(!this.race?.split || this.mode === this.world, { world: this.mode === this.world });
  }
}

try {
  window.game = new App();
  $('load').classList.remove('show');
} catch (e) {
  console.error(e);
  const n = $('fatal');
  n.hidden = false;
  n.querySelector('p').textContent = /webgl/i.test(String(e)) ? 'This browser has 3D graphics (WebGL) turned off. Turn on hardware acceleration, or try another browser.' : 'Something went wrong while starting. Reload the page to try again.';
}
