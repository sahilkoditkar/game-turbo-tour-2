// Menus: main menu, race setup, garages, events, championships, results, pause and settings.
import { CARS, CAR, PAINTS, UPGRADES, MAX_UPGRADE, upgradeCost, carSpec, rating, noUpgrades, DIFFICULTY, EVENT, CHAMPS, CHAMP_POINTS, prizeFor, REGIONS } from './data.js';
import { TRACKS, TRACK, SURFACE_NAME, trackSVG } from './trackdefs.js';
import { save, levelInfo } from './save.js';
import { audio } from './audio.js';
import { TOUCH_LAYOUTS, TouchControls } from './touch.js';
import { CAMERAS } from './camera.js';
import { speedUnit } from './hud.js';
import { fmtInt, fmtTime, ordinal, clamp } from './util.js';

const cr = (n) => `<span class="crd">${fmtInt(n)}<i>cr</i></span>`;
const svg = (t, w = 200, h = 120, pad = 12) => { const s = trackSVG(t, w, h, pad); return `<svg class="tsvg" viewBox="0 0 ${w} ${h}" aria-hidden="true"><path d="${s.d}"/><circle cx="${s.sx}" cy="${s.sz}" r="5"/></svg>`; };
const kmText = (t) => `${(t.len / 1000).toFixed(1)} km`;
const topSpeed = (ms) => Math.round(save.settings.units === 'mph' ? ms * 2.23694 : ms * 3.6);

export class UI {
  constructor(app, root) {
    this.app = app;
    this.root = root;
    this.stack = [];
    this.setup = { track: 'meadow', car: 'retro62', car2: 'pocket', laps: 2, field: 6, diff: 'medium' };
    root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-a]');
      if (!b || b.disabled) return;
      const top = this.top;
      if (!top || !top.el.contains(b)) return;
      const fn = top.on[b.dataset.a];
      if (fn) fn(b.dataset.v, b);
    });
    root.addEventListener('input', (e) => { const t = e.target, fn = this.top?.on[t.dataset?.i]; if (fn) fn(t.type === 'checkbox' ? t.checked : +t.value, t); });
    root.addEventListener('pointerover', (e) => { if (e.pointerType === 'mouse') { const b = e.target.closest('button'); if (b && !b.disabled && b !== this.hover) { this.hover = b; } } });
    addEventListener('keydown', (e) => {
      if (!this.open_) return;
      if (e.repeat && (e.code === 'Enter' || e.code === 'Space')) { e.preventDefault(); return; }
      const d = { ArrowUp: 'nav-up', ArrowDown: 'nav-down', ArrowLeft: 'nav-left', ArrowRight: 'nav-right' }[e.code];
      if (d && !(e.target.type === 'range' && (d === 'nav-left' || d === 'nav-right'))) { e.preventDefault(); this.nav(d); }
    });
  }

  get top() { return this.stack[this.stack.length - 1]; }
  get open_() { return this.stack.length > 0; }

  /** @param s {cls, html():string, on:{}, back?:fn, focus?:selector, enter?:fn} */
  push(s) {
    const el = (s.el = document.createElement('div'));
    el.className = `screen ${s.cls || ''}`;
    s.on ||= {};
    s.on.back ||= () => this.back();
    if (this.top) this.top.el.hidden = true;
    this.stack.push(s);
    this.root.append(el);
    el.innerHTML = s.html();
    s.enter?.(el);
    this._focus(s.focus);
    return s;
  }
  replace(s) { this.top?.el.remove(); this.stack.pop(); return this.push(s); }
  pop() {
    this.stack.pop()?.el.remove();
    if (this.top) { this.top.el.hidden = false; this.refresh(); }
  }
  clear() { while (this.stack.length) this.stack.pop().el.remove(); }

  /** Draws the top screen again, keeping focus and scroll position. */
  refresh() {
    const t = this.top;
    if (!t) return;
    const f = document.activeElement, key = f && t.el.contains(f) ? [f.dataset.a || f.dataset.i, f.dataset.v] : null;
    const sc = [...t.el.querySelectorAll('.scroll')].map((e) => [e.scrollTop, e.scrollLeft]);
    t.el.innerHTML = t.html();
    [...t.el.querySelectorAll('.scroll')].forEach((e, i) => { if (sc[i]) [e.scrollTop, e.scrollLeft] = sc[i]; });
    t.enter?.(t.el);
    const again = key && [...t.el.querySelectorAll('button,input')].find((b) => (b.dataset.a || b.dataset.i) === key[0] && b.dataset.v === key[1] && !b.disabled);
    if (again) again.focus({ preventScroll: true }); else this._focus(t.focus);
  }
  _focus(sel) {
    const el = this.top.el, b = (sel && el.querySelector(sel)) || el.querySelector('.btn.hot:not(:disabled)') || el.querySelector('button:not(:disabled)');
    b?.focus({ preventScroll: true });
  }

  back() {
    const t = this.top;
    if (!t) return;
    audio.ui('back');
    if (t.back) t.back(); else if (this.stack.length > 1) this.pop();
  }

  nav(name) {
    const t = this.top;
    if (!t) return;
    if (name === 'nav-back' || name === 'pause') { this.back(); return; }
    const f = document.activeElement, inside = f && t.el.contains(f);
    if (name === 'nav-ok') { if (inside) f.click(); else this._focus(); return; }
    if (!name.startsWith('nav-')) return;
    if (inside && f.type === 'range' && (name === 'nav-left' || name === 'nav-right')) { f.value = +f.value + (name === 'nav-right' ? 1 : -1) * (+f.step || 1); f.dispatchEvent(new Event('input', { bubbles: true })); return; }
    const all = [...t.el.querySelectorAll('button:not(:disabled),input')].filter((b) => b.offsetParent);
    if (!inside) { all[0]?.focus(); return; }
    const a = f.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2, hor = name === 'nav-left' || name === 'nav-right', sg = name === 'nav-left' || name === 'nav-up' ? -1 : 1;
    let best = null, bs = Infinity;
    for (const b of all) {
      if (b === f) continue;
      const r = b.getBoundingClientRect(), dx = r.left + r.width / 2 - ax, dy = r.top + r.height / 2 - ay;
      // How far past the edge it is in the chosen direction, and how far it is off to the side.
      const edge = hor ? (sg > 0 ? r.left - a.right : a.left - r.right) : sg > 0 ? r.top - a.bottom : a.top - r.bottom;
      if (edge < -4 || (hor ? dx : dy) * sg <= 0) continue;
      const side = hor ? Math.max(0, r.top - a.bottom, a.top - r.bottom, Math.abs(dy) - (a.height + r.height) / 2) : Math.max(0, r.left - a.right, a.left - r.right);
      const s = Math.max(0, edge) + side * 3 + Math.abs(hor ? dy : dx) * 0.12;
      if (s < bs) { bs = s; best = b; }
    }
    if (best) { best.focus(); best.scrollIntoView({ block: 'nearest', inline: 'nearest' }); audio.ui('move'); }
  }

  /** A button wired to an action name. */
  b(a, label, { v = '', hot = false, off = false, cls = '' } = {}) { return `<button class="btn ${hot ? 'hot' : ''} ${cls}" data-a="${a}" data-v="${v}" ${off ? 'disabled' : ''}>${label}</button>`; }
  head(title, sub = '', side = '') { return `<header><button class="btn icon" data-a="back" aria-label="Back">‹</button><div><h2>${title}</h2>${sub ? `<p>${sub}</p>` : ''}</div>${side}</header>`; }
  wallet() { return `<div class="wallet"><span>Lv ${save.level}</span>${cr(save.d.credits)}</div>`; }
  ok(fn) { return (...a) => { audio.ui('ok'); fn(...a); }; }

  // --- main menu ---------------------------------------------------------------------------------
  main() {
    this.clear();
    this.app.showCar(save.d.current, save.car.color);
    const items = [['play', 'Play', () => (save.started ? `Level ${save.level} · ${fmtInt(save.d.credits)} cr` : 'Open-world career')], ['quick', 'Quick Race', () => 'One race, your rules'], ['split', 'Split Screen', () => (this.app.touchy && !this.app.input.pads.length ? 'Needs a keyboard or gamepads' : 'Two players, one screen')], ['trial', 'Time Trial', () => 'Chase your own ghost']];
    this.push({
      cls: 'main',
      focus: '[data-a=play]',
      html: () => `<div class="title"><h1><span>Turbo</span><span>Tour</span></h1></div>
        <nav>${items.map(([a, n, s], i) => `<button class="mi" data-a="${a}" style="--i:${i}"><b>${n}</b><i>${s()}</i></button>`).join('')}</nav>
        <footer><button class="btn sm" data-a="settings">Settings</button><button class="btn sm" data-a="how">How to play</button>${this.app.canFull ? '<button class="btn sm" data-a="full">Full screen</button>' : ''}</footer>
        <p class="cap"><b>${CAR[save.d.current].name}</b></p>`,
      on: {
        play: this.ok(() => this.app.playWorld()), quick: this.ok(() => this.setupRace('race')), split: this.ok(() => this.setupRace('split')), trial: this.ok(() => this.setupRace('trial')),
        settings: this.ok(() => this.settings()), how: this.ok(() => this.how()), full: () => this.app.fullscreen(true),
      },
      back: () => {},
    });
  }

  how() {
    const row = (k, v) => `<tr><td>${k.split(' ').map((x) => `<kbd>${x.replace('_', ' ')}</kbd>`).join('')}</td><td>${v}</td></tr>`;
    this.push({ cls: 'panel', html: () => `${this.head('How to play')}<div class="scroll body cols"><section><h3>Keyboard</h3><table>${row('W A S D', 'Drive (or the arrow keys)')}${row('Space', 'Handbrake: hold it into a corner to drift')}${row('Enter', 'Enter an event or garage')}${row('M', 'Map')}${row('C', 'Change camera')}${row('B', 'Look back')}${row('R', 'Back on the road')}${row('Esc', 'Pause')}</table></section>
      <section><h3>Gamepad</h3><table>${row('RT LT', 'Accelerate, brake')}${row('A', 'Handbrake')}${row('X', 'Enter an event or garage')}${row('Y', 'Camera')}${row('LB', 'Look back')}${row('Back', 'Map')}</table><h3>Split screen</h3><p>Player 1 drives with WASD and Space. Player 2 uses the arrow keys and right Shift. One gamepad goes to player 2; with two, each player gets one.</p></section>
      <section><h3>Phone</h3><p>Pick one of four steering layouts in Settings: slide, wheel, tilt or buttons. The car accelerates by itself unless you turn that off.</p><h3>Drifting</h3><p>Tap the handbrake as you turn in, then steer into the slide and stay on the gas. Let go to straighten up.</p><h3>Road surfaces</h3><p>Dirt, sand and packed snow are slower and slide more. The two rally cars, Rally Fox and Gravel King, lose the least.</p><h3>The map</h3><p>The island is Pune district at 1:32: its outline, its rivers and its city. Outline: DataMeet India community (CC BY 2.5 IN, city wards MIT). Rivers and lakes: © OpenStreetMap contributors (ODbL).</p></section></div>` });
  }

  // --- quick race, split screen, time trial --------------------------------------------------------
  setupRace(kind) {
    const S = this.setup, name = { race: 'Quick Race', split: 'Split Screen', trial: 'Time Trial' }[kind];
    this.app.dim(true);
    const step = (key, a, b) => (d) => { S[key] = clamp(S[key] + +d, a, b); audio.ui('move'); this.refresh(); };
    const minField = kind === 'split' ? 2 : 2;
    const stepper = (label, key, a, b, show = (v) => v) => `<div class="opt"><label>${label}</label><div class="stepper">${this.b(key, '−', { v: '-1', cls: 'icon', off: S[key] <= a })}<b>${show(S[key])}</b>${this.b(key, '+', { v: '1', cls: 'icon', off: S[key] >= b })}</div></div>`;
    const carBtn = (key, label) => { const c = CAR[S[key]]; return `<div class="opt"><label>${label}</label><button class="carbtn" data-a="pick" data-v="${key}"><img alt="" src="${this.app.thumb(c.id, c.color)}"><span><b>${c.name}</b><i>Class ${c.cls} · ${topSpeed(c.top / 3.6)} ${speedUnit()}</i></span></button></div>`; };
    this.push({
      cls: 'setup',
      focus: '.track.on',
      html: () => {
        const t = TRACK[S.track], best = save.bestTrackTime(t.id), mine = save.bestTime(t.id, S.car);
        return `${this.head(name)}<div class="tracks scroll">${TRACKS.map((q) => `<button class="track ${q.id === S.track ? 'on' : ''}" data-a="track" data-v="${q.id}" style="--rc:${REGIONS[q.region].color}">${svg(q, 130, 78, 9)}<b>${q.name}</b></button>`).join('')}</div>
        <aside class="scroll"><div class="tinfo"><h3>${t.name}</h3><p>${kmText(t)}${t.stage ? ' point-to-point stage' : ''} · ${REGIONS[t.region].name}${t.like ? `<br>Inspired by ${t.like}` : ''}${SURFACE_NAME[t.surface] ? `<br>${SURFACE_NAME[t.surface]}` : ''}</p></div>
        ${kind === 'split' ? carBtn('car', 'Player 1') + carBtn('car2', 'Player 2') : carBtn('car', 'Car')}
        ${kind === 'trial' ? `<div class="opt"><label>Your best in this car</label><b class="time">${fmtTime(mine)}</b></div>${best && best.car !== S.car ? `<div class="opt"><label>Fastest: ${CAR[best.car].name}</label><b class="time">${fmtTime(best.time)}</b></div>` : ''}<p class="dim">${mine ? 'Your ghost is waiting on the track.' : 'Set a lap and it becomes your ghost.'}</p>` : `${t.stage ? '' : stepper('Laps', 'laps', 1, 10)}${stepper('Cars on the grid', 'field', minField, 12)}
        <div class="opt"><label>Difficulty</label><div class="seg">${Object.entries(DIFFICULTY).map(([k, d]) => `<button data-a="diff" data-v="${k}" class="${S.diff === k ? 'on' : ''}">${d.name}</button>`).join('')}</div>${S.diff === 'dynamic' ? '<p class="dim">Rivals adjust their pace to stay close to you.</p>' : ''}</div>`}
        </aside><div class="go">${this.b('go', kind === 'trial' ? 'Start lap' : 'Start race', { hot: true })}</div>`;
      },
      on: {
        track: (id) => { S.track = id; S.laps = TRACK[id].laps; audio.ui('move'); this.refresh(); },
        laps: step('laps', 1, 10), field: step('field', minField, 12),
        diff: (d) => { S.diff = d; audio.ui('move'); this.refresh(); },
        pick: this.ok((key) => this.pickCar(S[key], (id) => { S[key] = id; })),
        go: this.ok(() => this.app.quickRace(kind, S)),
      },
      back: () => { this.app.dim(false); this.pop(); },
    });
  }

  stats(id, upg, next = null) {
    const f = (u) => { const s = carSpec(id, u); return [s.vTop / 106, s.power / 900, s.grip / 2.12, s.brake / 2.6, (s.aero + 0.15) / 1.7]; };
    const a = f(upg), b = next && f(next), names = ['Top speed', 'Power', 'Grip', 'Brakes', 'Aero'];
    return `<div class="stats">${names.map((n, i) => `<label>${n}</label><div class="bar"><i style="width:${clamp(a[i] * 100, 4, 100)}%"></i>${b && b[i] > a[i] + 0.002 ? `<u style="left:${a[i] * 100}%;width:${(b[i] - a[i]) * 100}%"></u>` : ''}</div>`).join('')}</div>`;
  }
  strip(ids, cur, tag) {
    return `<div class="strip"><div class="scroll">${ids.map((id) => `<button class="ccard ${id === cur ? 'on' : ''}" data-a="car" data-v="${id}"><img alt="" src="${this.app.thumb(id, save.d.cars[id]?.color || CAR[id].color)}"><b>${CAR[id].name}</b><i>${tag(CAR[id])}</i></button>`).join('')}</div></div>`;
  }
  _strip(el) { el.querySelector('.ccard.on')?.scrollIntoView({ block: 'nearest', inline: 'center' }); }

  /** Any car, for modes outside the career. */
  pickCar(id, done) {
    let cur = id;
    const show = () => this.app.showCar(cur, CAR[cur].color);
    this.app.dim(false); show();
    this.push({
      cls: 'shop', focus: '.ccard.on',
      html: () => { const c = CAR[cur]; return `${this.head('Choose a car', 'Every car is available here, in standard trim')}<aside class="scroll"><h3>${c.name}</h3><p>${c.blurb}</p>${this.stats(cur, noUpgrades())}${this.b('ok', `Drive the ${c.name}`, { hot: true })}</aside>${this.strip(CARS.map((q) => q.id), cur, (q) => `Class ${q.cls}`)}`; },
      enter: (el) => this._strip(el),
      on: { car: (v) => { cur = v; audio.ui('move'); show(); this.refresh(); }, ok: this.ok(() => { done(cur); this.app.dim(true); this.pop(); }) },
      back: () => { this.app.dim(true); this.pop(); },
    });
  }

  // --- garages --------------------------------------------------------------------------------------
  garage(place, onClose) {
    const kind = place.kind, tabs = kind === 'hq' ? ['Cars', 'Paint', 'Upgrades'] : kind === 'dealer' ? ['Buy'] : ['Upgrades'];
    let tab = tabs[0], cur = kind === 'dealer' ? (CARS.find((c) => !save.owns(c.id)) || CARS[0]).id : save.d.current, look = null;
    const show = () => this.app.showCar(cur, look || save.d.cars[cur]?.color || CAR[cur].color);
    show();
    const body = () => {
      const c = CAR[cur], own = save.d.cars[cur], upg = own?.upg || noUpgrades();
      if (tab === 'Cars') return `<h3>${c.name}</h3><p>${c.blurb}</p>${this.stats(cur, upg)}<p class="dim">You own ${Object.keys(save.d.cars).length} of ${CARS.length} cars. Buy more at Peacock Motors.</p>${this.b('use', cur === save.d.current ? 'Driving this one' : 'Drive this one', { hot: true, off: cur === save.d.current })}`;
      if (tab === 'Buy') {
        const now = save.d.cars[save.d.current].upg, diff = rating(cur, upg) - rating(save.d.current, now);
        return `<h3>${c.name}</h3><p>${c.blurb}</p>${this.stats(cur, upg)}<p class="dim">Class ${c.cls} · ${topSpeed(c.top / 3.6)} ${speedUnit()}${own ? '' : diff > 0 ? ' · Faster than your current car' : ' · Slower than your current car'}</p>${own ? this.b('use', cur === save.d.current ? 'Driving this one' : 'Drive this one', { hot: true, off: cur === save.d.current }) : this.b('buy', save.d.credits < c.price ? `${fmtInt(c.price - save.d.credits)} cr short` : `Buy for ${fmtInt(c.price)} cr`, { hot: true, off: save.d.credits < c.price })}`;
      }
      if (tab === 'Paint') return `<h3>Paint the ${c.name}</h3><p>Paint is free. Tap a colour to apply it.</p><div class="paints">${[c.color, ...PAINTS.filter((p) => p !== c.color)].map((p) => `<button data-a="paint" data-v="${p}" class="${own.color === p ? 'on' : ''}" style="--c:${p}" aria-label="Paint ${p}"></button>`).join('')}</div>`;
      return `<h3>${c.name}</h3>${this.stats(cur, upg)}<div class="ups">${Object.entries(UPGRADES).map(([k, u]) => { const l = upg[k], cost = l < MAX_UPGRADE ? upgradeCost(cur, l) : 0; return `<button class="up" data-a="up" data-v="${k}" ${!cost || cost > save.d.credits ? 'disabled' : ''}><span><b>${u.name}</b><i>${u.blurb}</i></span><span class="pips">${'<i class="on"></i>'.repeat(l)}${'<i></i>'.repeat(MAX_UPGRADE - l)}</span><em>${cost ? fmtInt(cost) + ' cr' : 'Max'}</em></button>`; }).join('')}</div>`;
    };
    this.push({
      cls: `shop ${kind === 'tuning' || tab !== 'Cars' ? '' : ''}`,
      html: () => `${this.head(place.name, tabs.length > 1 ? '' : kind === 'dealer' ? 'Twelve cars, one bank balance' : 'Upgrades for the car you came in', this.wallet())}
        ${tabs.length > 1 ? `<div class="tabs">${tabs.map((t) => `<button data-a="tab" data-v="${t}" class="${t === tab ? 'on' : ''}">${t}</button>`).join('')}</div>` : ''}
        <aside class="scroll">${body()}</aside>${tab === 'Cars' ? this.strip(CARS.filter((c) => save.owns(c.id)).map((c) => c.id), cur, (c) => (c.id === save.d.current ? 'Driving' : `Class ${c.cls}`)) : tab === 'Buy' ? this.strip(CARS.map((c) => c.id), cur, (c) => (save.owns(c.id) ? 'Owned' : `${fmtInt(c.price)} cr`)) : ''}`,
      enter: (el) => this._strip(el),
      on: {
        tab: (t) => { tab = t; if (t !== 'Cars') cur = save.d.current; audio.ui('move'); show(); this.refresh(); },
        car: (id) => { cur = id; audio.ui('move'); show(); this.refresh(); },
        use: () => { save.selectCar(cur); audio.ui('ok'); this.refresh(); },
        buy: () => { if (save.buyCar(cur)) audio.ui('buy'); else audio.ui('no'); show(); this.refresh(); },
        paint: (c) => { save.paint(cur, c); this.app.forgetThumb(cur); audio.ui('ok'); show(); this.refresh(); },
        up: (k) => { if (save.buyUpgrade(cur, k)) audio.ui('buy'); else audio.ui('no'); this.refresh(); },
      },
      back: onClose,
    });
  }

  // --- events ----------------------------------------------------------------------------------------
  event(id, { start, close }) {
    const e = EVENT[id], t = TRACK[e.track], best = save.d.events[id];
    this.push({
      cls: 'card-screen', back: close,
      html: () => `<div class="card"><div class="art" style="--rc:${REGIONS[t.region].color}">${svg(t, 300, 200, 18)}</div><div class="txt"><h2>${t.name}</h2><p>${t.stage ? `Point-to-point stage, ${kmText(t)}` : `${e.laps} laps of ${kmText(t)}`}${t.like ? `, inspired by ${t.like}` : ''}${SURFACE_NAME[t.surface] ? `. ${SURFACE_NAME[t.surface]}: rally cars do well here` : ''}</p>
        <ul class="prizes">${[1, 2, 3].map((p) => `<li><i>${ordinal(p)}</i>${cr(prizeFor(e.purse, p))}</li>`).join('')}</ul><p class="dim">${e.field} cars, matched to your ${CAR[save.d.current].name}.${best ? ` Your best finish: ${ordinal(best)}.` : ''}</p>
        <div class="row">${this.b('go', 'Start race', { hot: true })}${this.b('back', 'Not now')}</div></div></div>`,
      on: { go: this.ok(start) },
    });
  }

  champ(id, { start, close }) {
    const c = CHAMPS.find((q) => q.id === id), run = save.d.champRun?.id === id ? save.d.champRun : null;
    this.push({
      cls: 'card-screen', back: close,
      html: () => {
        const lock = save.champLock(id), best = save.d.champs[id];
        return `<div class="card wide"><div class="txt"><h2>${c.name}</h2><p>${c.blurb}</p>${lock ? `<ul class="lock">${lock.map((l) => `<li>${l}</li>`).join('')}</ul>` : ''}
        <ol class="rounds">${c.races.map(([t, l], i) => `<li class="${run && i < run.round ? 'done' : run && i === run.round ? 'next' : ''}">${svg(TRACK[t], 120, 70, 8)}<b>${TRACK[t].name}</b><i>${TRACK[t].stage ? kmText(TRACK[t]) : `${l} laps`}</i></li>`).join('')}</ol>
        <p class="dim">${c.field} drivers. Points ${CHAMP_POINTS.slice(0, 6).join(', ')} and so on. ${best ? `Your best: ${ordinal(best)}.` : `Winner takes a ${fmtInt(c.bonus)} cr bonus.`}</p>
        <div class="row">${this.b('go', run ? `Race round ${run.round + 1}` : 'Enter', { hot: true, off: !!lock })}${run ? this.b('fresh', 'Start over') : ''}${this.b('back', 'Not now')}</div></div></div>`;
      },
      on: { go: this.ok(() => start(false)), fresh: this.ok(() => start(true)) },
    });
  }

  /** @param o {title, sub, rows:[{pos,name,color,time,me,extra}], money:[[label,text]], buttons:[[label, fn, hot]], cls} */
  results(o) {
    const on = {};
    o.buttons.forEach(([, fn], i) => { on['b' + i] = this.ok(fn); });
    this.clear();
    this.push({
      cls: `card-screen results ${o.cls || ''}`, back: o.buttons[o.buttons.length - 1][1],
      html: () => `<div class="card wide"><div class="txt"><h2>${o.title}</h2>${o.sub ? `<p>${o.sub}</p>` : ''}<div class="res"><ol class="scroll">${o.rows.map((r) => `<li class="${r.me ? 'me' : ''}"><i>${r.pos}</i><span style="--c:${r.color || '#999'}"></span><b>${r.name}</b><em>${r.time}</em>${r.extra ? `<u>${r.extra}</u>` : ''}</li>`).join('')}</ol>
        ${o.money?.length ? `<dl>${o.money.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}${o.level ? this.levelBar() : ''}</dl>` : ''}</div>
        <div class="row">${o.buttons.map(([l, , hot], i) => this.b('b' + i, l, { hot })).join('')}</div></div></div>`,
      on,
    });
  }
  levelBar() { const l = levelInfo(save.d.xp); return `<div class="lv"><dt>Level ${l.level}</dt><dd class="bar"><i style="width:${(l.into / l.need) * 100}%"></i></dd></div>`; }

  // --- pause and settings --------------------------------------------------------------------------------
  pause(o) {
    this.push({
      cls: 'pausem', back: o.resume,
      html: () => `<div class="pcol"><h2>Paused</h2>${this.b('resume', 'Resume', { hot: true })}${o.restart ? this.b('restart', 'Restart') : ''}${o.map ? this.b('map', 'Map') : ''}${o.garage ? this.b('fast', 'Go to Festival HQ') : ''}${this.b('settings', 'Settings')}${this.b('quit', o.quitLabel)}</div>`,
      on: { resume: this.ok(o.resume), restart: this.ok(() => o.restart()), map: this.ok(() => o.map()), fast: this.ok(() => o.garage()), settings: this.ok(() => this.settings()), quit: this.ok(o.quit) },
    });
  }

  settings() {
    const s = save.settings, touch = this.app.touchy;
    const seg = (k, opts) => `<div class="seg">${opts.map(([v, l]) => `<button data-a="${k}" data-v="${v}" class="${String(s[k]) === String(v) ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    const tog = (k, l, v = s[k]) => `<div class="opt"><label>${l}</label><div class="seg"><button data-a="${k}" data-v="true" class="${v ? 'on' : ''}">On</button><button data-a="${k}" data-v="false" class="${v ? '' : 'on'}">Off</button></div></div>`;
    const vol = (k, l) => `<div class="opt"><label>${l}</label><input type="range" min="0" max="1" step="0.05" value="${s[k]}" data-i="${k}" aria-label="${l}"></div>`;
    const put = (k, cast = (v) => v, after) => (v) => { s[k] = cast(v); save.commitSettings(); audio.ui('move'); after?.(); this.refresh(); };
    const bool = (v) => v === 'true';
    let ask = false;
    const drawT = `<section><h3>Touch controls</h3><div class="layouts">${Object.entries(TOUCH_LAYOUTS).map(([k, [n, d]]) => `<button data-a="touch" data-v="${k}" class="$ON_${k}"><b>${n}</b><i>${d}</i></button>`).join('')}</div></section>`;
    this.push({
      cls: 'panel',
      html: () => `${this.head('Settings')}<div class="scroll body cols">
        ${touch ? drawT.replace(/\$ON_(\w+)/g, (_, k) => (k === s.touch ? 'on' : '')) : ''}
        <section><h3>Driving</h3>${touch ? tog('autoGas', 'Accelerate automatically') : ''}${touch && s.touch === 'tilt' ? `<div class="opt"><label>Tilt sensitivity</label><input type="range" min="0.5" max="2" step="0.1" value="${s.tiltSens}" data-i="tiltSens" aria-label="Tilt sensitivity"></div>` : ''}${tog('assist', 'Brake for corners automatically', s.assist ?? touch)}${tog('routeLine', 'Route arrows on the road')}
        <div class="opt"><label>Camera</label>${seg('camera', CAMERAS.map((c, i) => [i, c]))}</div><div class="opt"><label>Speed in</label>${seg('units', [['kmh', 'km/h'], ['mph', 'mph']])}</div></section>
        <section><h3>Picture</h3><div class="opt"><label>Quality</label>${seg('quality', [['auto', 'Auto'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']])}</div><p class="dim">Auto picks a level for this device and lowers the resolution when things get busy. Scenery changes with the next race or visit.</p></section>
        <section><h3>Sound</h3>${vol('master', 'Overall')}${vol('sfx', 'Effects')}${vol('music', 'Music')}</section>
        <section><h3>Progress</h3>${ask ? `<p>This deletes your cars, credits, stars and level. Best times stay.</p><div class="row">${this.b('wipe', 'Delete progress', { cls: 'danger' })}${this.b('keep', 'Keep it')}</div>` : this.b('ask', 'Reset career', { cls: 'sm', off: !!this.app.mode })}</section></div>`,
      on: {
        touch: async (v) => { if (v === 'tilt' && !(await TouchControls.askTilt())) { audio.ui('no'); this.app.note('Tilt needs permission to use motion sensors.'); return; } put('touch')(v); },
        autoGas: put('autoGas', bool), assist: put('assist', bool), routeLine: put('routeLine', bool), camera: put('camera', Number, () => this.app.syncCamera()), units: put('units'), quality: put('quality', undefined, () => this.app.setQuality()),
        master: (v) => { s.master = v; audio.volumes(); save.commitSettings(); }, sfx: (v) => { s.sfx = v; audio.volumes(); save.commitSettings(); }, music: (v) => { s.music = v; audio.volumes(); save.commitSettings(); }, tiltSens: (v) => { s.tiltSens = v; save.commitSettings(); },
        ask: () => { ask = true; this.refresh(); }, keep: () => { ask = false; this.refresh(); }, wipe: () => { save.reset(); ask = false; this.app.dropWorld(); audio.ui('ok'); this.refresh(); },
      },
      back: () => { this.pop(); if (this.stack.length === 1 && this.top.cls === 'main') this.app.showCar(save.d.current, save.car.color); },
    });
  }
}
