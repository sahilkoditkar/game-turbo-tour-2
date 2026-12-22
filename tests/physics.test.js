import test from 'node:test';
import assert from 'node:assert/strict';
import { Car, SURFACE } from '../src/car.js';
import { carSpec, CARS, EVENTS, CHAMPS, CAR } from '../src/data.js';
import { collideCars } from '../src/crash.js';
import { TRACKS, TRACK, trackPath } from '../src/trackdefs.js';
import { RaceSim } from '../src/racesim.js';

const DT = 1 / 120;
const flat = (type = 'asphalt') => ({ ground: (x, z, c, o) => Object.assign(o, { y: 0, type, gx: 0, gz: 0 }) });
const run = (car, sec, env, inp = {}) => {
  Object.assign(car.input, { throttle: 0, brake: 0, steer: 0, handbrake: false }, inp);
  for (let t = 0; t < sec; t += DT) car.step(DT, env);
};
const make = (id, v = 0) => { const c = new Car(carSpec(id)); c.place(0, 0, 0, 0, v); return c; };

test('every car reaches its advertised top speed and no more', () => {
  for (const c of CARS) {
    const car = make(c.id);
    run(car, 70, flat(), { throttle: 1 });
    assert.ok(Math.abs(car.speed * 3.6 - c.top) < 4, `${c.id} ${car.speed * 3.6}`);
  }
});

test('steering right turns right, and full lock at speed runs wide', () => {
  const slow = make('retro62', 12), fast = make('retro62', 45);
  run(slow, 1, flat(), { steer: 1, throttle: 0.3 });
  assert.ok(slow.x < -1, 'right is -x when facing +z');
  run(fast, 1, flat(), { steer: 1, throttle: 0.3 });
  assert.ok(fast.under > 0.2, 'understeer');
  assert.ok(Math.abs(fast.slip) < 0.12, 'still in grip');
  assert.ok(Math.abs(fast.r) < Math.abs(slow.r));
});

test('handbrake starts a drift, throttle and steering hold it, letting go straightens the car', () => {
  for (const id of ['retro62', 'bruiser', 'kanji', 'falco']) {
    const car = make(id, 28);
    run(car, 0.55, flat(), { steer: -1, handbrake: true });
    assert.ok(car.slide > 0.9, `${id} slide ${car.slide}`);
    run(car, 2, flat(), { steer: -0.8, throttle: 1 });
    assert.ok(car.slip > 0.25 && car.slip < 1.1, `${id} holds ${car.slip}`);
    assert.ok(car.speed > 15, `${id} keeps speed ${car.speed}`);
    run(car, 1.5, flat());
    assert.ok(Math.abs(car.slip) < 0.05 && car.slide < 0.1, `${id} straightens ${car.slip} ${car.slide}`);
  }
});

test('leaving the road costs speed and grip, less so in a rally car', () => {
  const top = (id, type) => { const c = make(id, 30); run(c, 40, flat(type), { throttle: 1 }); return c.speed / c.spec.vTop; };
  assert.ok(top('vento', 'grass') < 0.65);
  assert.ok(top('gravel', 'grass') > top('vento', 'grass') + 0.15);
  assert.ok(top('fox', 'dirt') > top('kanji', 'dirt') + 0.03);
});

test('a hit on the corner spins a car, momentum is conserved', () => {
  const a = make('vento', 30), b = make('vento', 10);
  b.x = 1.4; b.z = 4.35;
  const before = a.vz * a.mass + b.vz * b.mass;
  const hit = collideCars(a, b);
  assert.ok(hit && hit.power > 0.5);
  assert.ok(Math.abs(b.r) > 0.8, `spin ${b.r}`);
  assert.ok(Math.abs(a.vz * a.mass + b.vz * b.mass - before) < 1e-6 * before);
  assert.ok(b.vz > 12 && a.vz < 28);
});

test('tracks never cross themselves and all events point at real tracks and cars', () => {
  assert.equal(TRACKS.filter((t) => !t.stage).length, 16);
  assert.equal(TRACKS.filter((t) => t.stage).length, 4);
  for (const t of TRACKS) {
    const p = trackPath(t);
    assert.ok(Math.abs(p.length - t.len) < 30, t.id);
    for (let i = 0; i < p.n; i += 2) for (let j = i + 2; j < p.n; j += 2) {
      let a = j - i;
      if (p.closed) a = Math.min(a, p.n - a);
      if (a * p.ds < 120) continue;
      assert.ok(Math.hypot(p.X[i] - p.X[j], p.Z[i] - p.Z[j]) > t.width * 2 + 6, `${t.id} ${i} ${j}`);
    }
  }
  assert.equal(EVENTS.length, 20);
  for (const e of EVENTS) assert.ok(TRACK[e.track]);
  for (const c of CHAMPS) for (const [t] of c.races) assert.ok(TRACK[t]);
  assert.equal(CARS.length, 12);
  assert.equal(CAR.retro62.price, 0);
  assert.equal(CAR.apex.price, 60000);
});

const field = (n, over = {}) => Array.from({ length: n }, (_, i) => ({ spec: carSpec('vento'), name: 'AI' + i, skill: 0.93 + i * 0.008, ...over }));
const finish = (sim, max = 600) => {
  const contacts = { n: 0, resets: 0 };
  while (sim.time < max && !sim.cars.every((c) => c.finished)) {
    sim.update(1 / 60);
    for (const e of sim.events) { if (e.type === 'contact') contacts.n++; if (e.type === 'reset') contacts.resets++; }
    sim.events.length = 0;
    for (const c of sim.cars) if (c.car.hits) c.car.hits = null;
  }
  return contacts;
};

test('a full field races cleanly on tight, fast, dirt and snow tracks', () => {
  for (const [id, laps] of [['monte', 2], ['monza', 1], ['st-timber', 1], ['neon', 1], ['canyon', 1], ['st-summit', 1]]) {
    const sim = new RaceSim({ track: TRACK[id], laps, entries: field(10) });
    const c = finish(sim);
    assert.ok(sim.cars.every((x) => x.finished), `${id}: all finish`);
    assert.ok(c.resets <= 2, `${id}: ${c.resets} resets`);
    const t = sim.cars.map((x) => x.finishTime);
    assert.ok(Math.max(...t) - Math.min(...t) < 40, `${id}: spread ${Math.max(...t) - Math.min(...t)}`);
  }
});

test('dynamic rivals stay close to slow and quick drivers alike', () => {
  for (const skill of [0.82, 0.98]) {
    const entries = field(8, { dynamic: true, skill: 0.95 });
    entries[7] = { spec: carSpec('vento'), name: 'You', human: 0 };
    const sim = new RaceSim({ track: TRACK.meadow, laps: 3, entries });
    const you = sim.cars[7];
    sim.autopilot(you);
    you.driver.skill = skill;
    let sum = 0, k = 0;
    while (!you.finished && sim.time < 500) {
      sim.update(1 / 60);
      sim.events.length = 0;
      if (sim.time > 40) { sum += Math.min(...sim.cars.slice(0, 7).map((c) => Math.abs(sim.gap(c, you)))); k++; }
    }
    assert.ok(you.finished);
    assert.ok(sum / k < 2.5, `skill ${skill}: nearest rival ${(sum / k).toFixed(2)} s away`);
  }
});

test('kerbs jolt the car instead of launching it, and every surface keeps it on the ground', () => {
  for (const type of Object.keys(SURFACE)) {
    // A 14 cm step up, later a 14 cm step down.
    const env = { ground: (x, z, c, o) => Object.assign(o, { y: z > 20 && z < 60 ? 0.14 : 0, gx: 0, gz: 0, type }) };
    const c = new Car(carSpec('vento'));
    c.place(0, 0, 0, 0, 20);
    let gap = 0;
    for (let i = 0; i < 480; i++) { c.input.throttle = 0.6; c.step(1 / 120, env); gap = Math.max(gap, c.gap); }
    assert.ok(Number.isFinite(c.y) && Number.isFinite(c.x), `${type}: position stays a number`);
    assert.ok(gap < 0.35, `${type}: rose ${gap.toFixed(2)} m`);
  }
});

test('a drop lands with an event and settles on the springs', () => {
  const env = { ground: (x, z, c, o) => Object.assign(o, { y: 0, gx: 0, gz: 0, type: 'asphalt' }) };
  const c = new Car(carSpec('vento'));
  c.place(0, 1.5, 0, 0, 20);
  c.y = 1.5;
  for (let i = 0; i < 240; i++) c.step(1 / 120, env);
  assert.ok(c.hits.some((h) => h.type === 'land' && h.power > 0.2));
  assert.ok(Math.abs(c.y) < 0.02 && c.gap === 0);
});

test('the handbrake slows the car under power, a deep drift scrubs speed, opposite lock ends it gently', () => {
  const env = { ground: (x, z, c, o) => Object.assign(o, { y: 0, gx: 0, gz: 0, type: 'asphalt' }) };
  const run = (c, s, inp, f) => { Object.assign(c.input, { steer: 0, throttle: 0, brake: 0, handbrake: false }, inp); for (let i = 0; i < s * 120; i++) { c.step(1 / 120, env); f?.(c); } };
  for (const id of ['retro62', 'vento', 'apex']) {
    const a = new Car(carSpec(id));
    a.place(0, 0, 0, 0, 25);
    run(a, 1.5, { throttle: 1, handbrake: true });
    assert.ok(a.speed < 21, `${id}: handbrake ${a.speed}`);
    const b = new Car(carSpec(id));
    b.place(0, 0, 0, 0, 25);
    run(b, 0.45, { throttle: 1, handbrake: true, steer: -1 });
    const v = b.speed;
    run(b, 2.5, { throttle: 1, steer: -1 });
    assert.ok(b.slip > 0.25 && b.speed < v + 3, `${id}: slip ${b.slip}, ${v} to ${b.speed}`);
    let other = 0;
    run(b, 1.2, { throttle: 1, steer: 1 }, (c) => { other = Math.min(other, c.slip); });
    assert.ok(Math.abs(b.slip) < 0.14 && other > -0.2, `${id}: ends at ${b.slip}, swung to ${other}`);
  }
});
