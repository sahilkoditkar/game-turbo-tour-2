import test from 'node:test';
import assert from 'node:assert/strict';
import { levelInfo, xpForLevel } from '../src/save.js';
import { GhostRecorder, GhostLap } from '../src/ghost.js';
import { starsFor } from '../src/challenges.js';
import { CARS, CHAMPS, EVENTS, UPGRADES, MAX_UPGRADE, upgradeCost, prizeFor, carSpec } from '../src/data.js';
import { TRACK } from '../src/trackdefs.js';

test('level 2 needs 1,500 XP and each level after that 18% more', () => {
  assert.equal(xpForLevel(1), 1500);
  assert.equal(levelInfo(1499).level, 1);
  assert.equal(levelInfo(1500).level, 2);
  assert.equal(levelInfo(1500 + 1769).level, 2);
  assert.equal(levelInfo(1500 + 1770).level, 3);
});

test('twelve cars from free to 60,000, each upgrade dearer than the last', () => {
  assert.equal(CARS.length, 12);
  assert.equal(CARS[0].price, 0);
  assert.equal(Math.max(...CARS.map((c) => c.price)), 60000);
  assert.equal(Object.keys(UPGRADES).length, 4);
  for (const c of CARS) {
    for (let l = 1; l < MAX_UPGRADE; l++) assert.ok(upgradeCost(c.id, l) > upgradeCost(c.id, l - 1));
    assert.ok(carSpec(c.id, { engine: 5, tires: 5, brakes: 5, aero: 5 }).vTop > carSpec(c.id).vTop);
  }
});

test('events and championships refer to real tracks and pay more for a better place', () => {
  assert.equal(EVENTS.length, 20);
  assert.equal(EVENTS.filter((e) => TRACK[e.track].stage).length, 4);
  assert.deepEqual(CHAMPS.map((c) => c.level), [1, 5, 8, 12]);
  for (const e of EVENTS) assert.ok(prizeFor(e.purse, 1) > prizeFor(e.purse, 2) && prizeFor(e.purse, 2) > prizeFor(e.purse, 3));
});

test('stars', () => { assert.deepEqual([99, 100, 150, 200].map((v) => starsFor([100, 150, 200], v)), [0, 1, 2, 3]); });

// Positions are taken on the 1/120 s physics step, which is up to 0.4 m at this speed.
test('a ghost lap survives being saved', () => {
  const r = new GhostRecorder(), at = (t) => ({ x: 400 * Math.sin(t / 9), y: 3 + Math.sin(t), z: -300 * Math.cos(t / 9), h: (t / 3) % 6 });
  for (let t = 0; t < 40; t += 1 / 120) r.add(t, at(t));
  const g = GhostLap.load(r.encode()), o = {};
  for (const t of [0.5, 7.31, 22.2, 38]) { g.at(t, o); const e = at(t); assert.ok(Math.hypot(o.x - e.x, o.y - e.y, o.z - e.z) < 0.5, `${t}`); }
  assert.equal(GhostLap.load('rubbish'), null);
});
