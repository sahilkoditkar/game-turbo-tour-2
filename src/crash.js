// Collisions: car against car as spinning rigid boxes, and car against fixed obstacles.
import { clamp01 } from './util.js';

const axes = [[0, 0], [0, 0], [0, 0], [0, 0]];
const extent = (c, ax, az) => {
  const s = Math.sin(c.h), k = Math.cos(c.h);
  return c.halfL * Math.abs(s * ax + k * az) + c.halfW * Math.abs(k * ax - s * az);
};
const corners = (c) => {
  const s = Math.sin(c.h), k = Math.cos(c.h), out = [];
  for (const i of [-1, 1]) for (const j of [-1, 1]) {
    out.push([c.x + s * c.halfL * i + k * c.halfW * j, c.z + k * c.halfL * i - s * c.halfW * j]);
  }
  return out;
};
const inside = (c, x, z) => {
  const s = Math.sin(c.h), k = Math.cos(c.h), dx = x - c.x, dz = z - c.z;
  return Math.abs(dx * s + dz * k) <= c.halfL + 0.02 && Math.abs(dx * k - dz * s) <= c.halfW + 0.02;
};

/**
 * Resolves an overlap between two boxes. Each needs x, z, h, vx, vz, r, mass, inertia, halfL, halfW.
 * Because the impulse acts at the contact point, a hit on a corner spins the car.
 * @returns {null | {x:number, z:number, power:number}}
 */
export function collideCars(a, b) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const reach = Math.hypot(a.halfL, a.halfW) + Math.hypot(b.halfL, b.halfW);
  if (dx * dx + dz * dz > reach * reach) return null;
  if (Math.abs((a.y ?? 0) - (b.y ?? 0)) > 1.6) return null;
  axes[0][0] = Math.sin(a.h); axes[0][1] = Math.cos(a.h);
  axes[1][0] = Math.cos(a.h); axes[1][1] = -Math.sin(a.h);
  axes[2][0] = Math.sin(b.h); axes[2][1] = Math.cos(b.h);
  axes[3][0] = Math.cos(b.h); axes[3][1] = -Math.sin(b.h);
  let best = Infinity, nx = 0, nz = 0;
  for (const [ax, az] of axes) {
    const d = dx * ax + dz * az;
    const o = extent(a, ax, az) + extent(b, ax, az) - Math.abs(d);
    if (o <= 0) return null;
    if (o < best) { best = o; const s = d < 0 ? -1 : 1; nx = ax * s; nz = az * s; }
  }
  // Contact point: average of the corners each box has pushed into the other.
  let cx = 0, cz = 0, n = 0;
  for (const [x, z] of corners(a)) if (inside(b, x, z)) { cx += x; cz += z; n++; }
  for (const [x, z] of corners(b)) if (inside(a, x, z)) { cx += x; cz += z; n++; }
  if (n) { cx /= n; cz /= n; } else { cx = (a.x + b.x) / 2; cz = (a.z + b.z) / 2; }

  const ima = 1 / a.mass, imb = b.fixed ? 0 : 1 / b.mass;
  const push = best / (ima + imb);
  a.x -= nx * push * ima; a.z -= nz * push * ima;
  b.x += nx * push * imb; b.z += nz * push * imb;

  const rax = cx - a.x, raz = cz - a.z, rbx = cx - b.x, rbz = cz - b.z;
  // Yaw r turns forward (0,1) towards (+1,0), so the velocity of a point is v + r * (rz, -rx).
  const rvx = b.vx + b.r * rbz - (a.vx + a.r * raz);
  const rvz = b.vz - b.r * rbx - (a.vz - a.r * rax);
  const vn = rvx * nx + rvz * nz;
  if (vn >= 0) return { x: cx, z: cz, power: 0 };
  const ta = raz * nx - rax * nz, tb = rbz * nx - rbx * nz;
  const iia = 1 / a.inertia, iib = b.fixed ? 0 : 1 / b.inertia;
  const j = (-(1 + 0.22) * vn) / (ima + imb + ta * ta * iia + tb * tb * iib);
  // Rubbing along each other costs a little speed.
  const tx = -nz, tz = nx;
  const vt = rvx * tx + rvz * tz;
  const taT = raz * tx - rax * tz, tbT = rbz * tx - rbx * tz;
  let jt = -vt / (ima + imb + taT * taT * iia + tbT * tbT * iib);
  const cap = 0.18 * j;
  jt = Math.max(-cap, Math.min(cap, jt));
  const jx = nx * j + tx * jt, jz = nz * j + tz * jt;
  a.vx -= jx * ima; a.vz -= jz * ima; a.r -= (raz * jx - rax * jz) * iia;
  b.vx += jx * imb; b.vz += jz * imb; b.r += (rbz * jx - rbx * jz) * iib;
  a.r = Math.max(-5, Math.min(5, a.r));
  b.r = Math.max(-5, Math.min(5, b.r));
  const loose = (c, im) => { c.spin = Math.max(c.spin || 0, clamp01((j * im - 1.2) / 7)); };
  loose(a, ima);
  loose(b, imb);
  return { x: cx, z: cz, power: clamp01(-vn / 18), dv: -vn };
}

/** Pushes a car out of something solid. (nx, nz) points away from the obstacle, depth is the overlap. */
export function bounceOff(car, nx, nz, depth, { restitution = 0.18, friction = 0.12, turn = 1, at = null } = {}) {
  car.x += nx * depth;
  car.z += nz * depth;
  const vn = car.vx * nx + car.vz * nz;
  car.touchT = 0.25;
  if (vn >= 0) return 0;
  const speed = Math.hypot(car.vx, car.vz);
  car.vx -= (1 + restitution) * vn * nx;
  car.vz -= (1 + restitution) * vn * nz;
  const loss = 1 - friction * clamp01(-vn / 10) - 0.004;
  car.vx *= loss;
  car.vz *= loss;
  // An off-centre hit throws the car round.
  if (at) {
    const lever = at[1] * nx - at[0] * nz, dv = -(1 + restitution) * vn;
    car.r = Math.max(-3.2, Math.min(3.2, car.r + ((lever * dv * car.mass) / car.inertia) * 0.7));
    car.spin = Math.max(car.spin || 0, clamp01((Math.abs(lever) * dv - 2) / 16) * 0.7);
  }
  // Swing the nose along the obstacle so a glancing hit does not end in it.
  if (turn && speed > 2) {
    const tx = -nz, tz = nx, s = Math.sin(car.h) * tx + Math.cos(car.h) * tz >= 0 ? 1 : -1;
    const want = Math.atan2(tx * s, tz * s);
    let d = want - car.h;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    if (Math.abs(d) < 1.35) car.r += Math.max(-2.2, Math.min(2.2, d * 3)) * clamp01(-vn / 6) * 0.6 * turn;
    if (Math.sin(car.h) * nx + Math.cos(car.h) * nz < 0) car.h += Math.max(-0.05, Math.min(0.05, d * 0.12));
  }
  return -vn;
}

/** Car box against a fixed circle (tree, post). */
export function hitCircle(car, cx, cz, r) {
  const s = Math.sin(car.h), k = Math.cos(car.h), dx = cx - car.x, dz = cz - car.z;
  const f = dx * s + dz * k, l = dx * k - dz * s;
  const qf = Math.max(-car.halfL, Math.min(car.halfL, f)), ql = Math.max(-car.halfW, Math.min(car.halfW, l));
  let ef = f - qf, el = l - ql, d = Math.hypot(ef, el);
  if (d >= r) return null;
  if (d < 1e-4) {
    if (car.halfL - Math.abs(f) < car.halfW - Math.abs(l)) { ef = Math.sign(f) || 1; el = 0; } else { ef = 0; el = Math.sign(l) || 1; }
    d = 0;
  } else { ef /= d; el /= d; }
  return { nx: -(ef * s + el * k), nz: -(ef * k - el * s), depth: r - d, at: [qf * s + ql * k, qf * k - ql * s] };
}

/** Car box against a fixed rotated box {x, z, hx, hz, h}. */
export function hitBox(car, b) {
  const dx = b.x - car.x, dz = b.z - car.z, R = Math.hypot(b.hx, b.hz) + car.radius;
  if (dx * dx + dz * dz > R * R) return null;
  const s = Math.sin(car.h), k = Math.cos(car.h), bs = Math.sin(b.h), bk = Math.cos(b.h);
  const ax = [[s, k], [k, -s], [bs, bk], [bk, -bs]];
  let best = Infinity, nx = 0, nz = 0;
  for (const [x, z] of ax) {
    const d = dx * x + dz * z;
    const e = extent(car, x, z) + b.hz * Math.abs(bs * x + bk * z) + b.hx * Math.abs(bk * x - bs * z);
    const o = e - Math.abs(d);
    if (o <= 0) return null;
    if (o < best) { best = o; const q = d < 0 ? 1 : -1; nx = x * q; nz = z * q; }
  }
  return { nx, nz, depth: best };
}
