// Picks opponents: cars as quick as yours, with upgrades to close the gap.
import { CARS, DRIVERS, PAINTS, carSpec, rating, noUpgrades, MAX_UPGRADE } from './data.js';
import { rng } from './util.js';

export function makeRivals({ carId, upg = noUpgrades(), count, skill = 0.95, dynamic = false, seed = Date.now() & 0xffff, names = null, spread = 0.03, dirt = false }) {
  const R = rng(seed + 1), mine = rating(carId, upg);
  const fit = (id, level) => rating(id, { engine: level, tires: level, brakes: level, aero: level });
  // Cars that can be tuned to within reach of yours, closest first.
  const pool = CARS.map((c) => {
    let best = 0, off = Infinity;
    for (let l = 0; l <= MAX_UPGRADE; l++) { const d = Math.abs(fit(c.id, l) - mine); if (d < off) { off = d; best = l; } }
    return { id: c.id, level: best, off: off - (dirt && c.rally > 0.5 ? mine * 0.05 : 0) };
  }).sort((a, b) => a.off - b.off).filter((c, i) => i < 3 || (i < 6 && c.off < mine * 0.05));
  const who = names || shuffle(DRIVERS.slice(), R);
  const paints = shuffle(PAINTS.slice(), R);
  return Array.from({ length: count }, (_, i) => {
    const p = pool[i % pool.length], l = Math.max(0, Math.min(MAX_UPGRADE, p.level + R.int(-1, 1)));
    const u = { engine: l, tires: p.level, brakes: p.level, aero: l };
    const spec = carSpec(p.id, u);
    // Whatever gap is left between the cars is made up in the driver, so no grid is a walkover.
    const gap = (mine - rating(p.id, u)) / mine;
    return { spec, name: who[i % who.length], color: paints[i % paints.length], skill: skill * (1 + gap * 0.35) * (1 + R.range(-spread, spread * 0.6)), dynamic };
  });
}

function shuffle(a, R) {
  for (let i = a.length - 1; i > 0; i--) { const j = R.int(0, i); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
