// Smoke, dust, sparks, confetti, flying debris and skid marks.
import * as THREE from 'three';
import { puff } from './textures.js';
import { rgb } from './geo.js';

export class Particles {
  constructor(scene, max) {
    this.max = max;
    this.i = 0;
    this.p = Array.from({ length: max }, () => ({ life: 0 }));
    const g = (this.g = new THREE.BufferGeometry());
    this.pos = new THREE.BufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.col = new THREE.BufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.size = new THREE.BufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.pos);
    g.setAttribute('pcolor', this.col);
    g.setAttribute('size', this.size);
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { map: { value: puff() }, scale: { value: 600 } },
      vertexShader: `attribute vec4 pcolor; attribute float size; uniform float scale; varying vec4 vC;
        void main() { vC = pcolor; vec4 m = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * m;
        gl_PointSize = pcolor.a > 0.0 ? min(size * scale / max(0.1, -m.z), 420.0) : 0.0; }`,
      fragmentShader: `uniform sampler2D map; varying vec4 vC;
        void main() { float a = texture2D(map, gl_PointCoord).a * vC.a; if (a < 0.004) discard; gl_FragColor = vec4(vC.rgb, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        }`,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    scene.add(this.points);
  }

  add(x, y, z, o) {
    const p = this.p[this.i];
    this.i = (this.i + 1) % this.max;
    p.x = x; p.y = y; p.z = z;
    p.vx = o.vx || 0; p.vy = o.vy || 0; p.vz = o.vz || 0;
    p.size = o.size ?? 0.6; p.grow = o.grow ?? 1.5; p.life = p.max = o.life ?? 1; p.g = o.g ?? 0; p.drag = o.drag ?? 1.2;
    p.a = o.a ?? 0.5; p.c = rgb(o.c ?? '#ffffff');
  }

  update(dt, viewH) {
    this.mat.uniforms.scale.value = viewH * 0.9;
    for (let i = 0; i < this.max; i++) {
      const p = this.p[i];
      if (p.life <= 0) { this.col.array[i * 4 + 3] = 0; continue; }
      p.life -= dt;
      const k = Math.exp(-p.drag * dt);
      p.vx *= k; p.vz *= k; p.vy = p.vy * k - p.g * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      p.size += p.grow * dt;
      const t = Math.max(0, p.life / p.max), a = p.a * t;
      this.pos.array.set([p.x, p.y, p.z], i * 3);
      this.col.array.set([p.c[0], p.c[1], p.c[2], a], i * 4);
      this.size.array[i] = p.size;
    }
    this.pos.needsUpdate = this.col.needsUpdate = this.size.needsUpdate = true;
  }

  smoke(x, y, z, vx, vz, k = 1, c = '#e8e8e6') {
    this.add(x, y + 0.15, z, { vx: vx * 0.15 + (Math.random() - 0.5), vy: 0.5 + Math.random() * 0.6, vz: vz * 0.15 + (Math.random() - 0.5), size: 0.5, grow: 2.4, life: 0.9 + Math.random() * 0.5, a: 0.3 * k, c });
  }
  dust(x, y, z, vx, vz, c, k = 1) {
    this.add(x, y + 0.15, z, { vx: vx * 0.3 + (Math.random() - 0.5) * 2, vy: 1 + Math.random() * 1.2, vz: vz * 0.3 + (Math.random() - 0.5) * 2, size: 0.6, grow: 2.8, life: 0.8 + Math.random() * 0.6, a: 0.36 * k, c });
  }
  sparks(x, y, z, n, vx = 0, vz = 0) {
    for (let i = 0; i < n; i++) this.add(x, y + 0.4, z, { vx: vx * 0.5 + (Math.random() - 0.5) * 9, vy: 1 + Math.random() * 4, vz: vz * 0.5 + (Math.random() - 0.5) * 9, size: 0.12, grow: -0.1, life: 0.3 + Math.random() * 0.4, a: 1, g: 9, drag: 0.6, c: Math.random() < 0.5 ? '#ffd27a' : '#ff9a3d' });
  }
  confetti(x, y, z, n = 60) {
    const cs = ['#d8372a', '#ffc83d', '#19c2b0', '#f4f1e8', '#3a56c5'];
    for (let i = 0; i < n; i++) this.add(x + (Math.random() - 0.5) * 10, y + Math.random() * 3, z + (Math.random() - 0.5) * 10, { vx: (Math.random() - 0.5) * 8, vy: 3 + Math.random() * 6, vz: (Math.random() - 0.5) * 8, size: 0.28, grow: 0, life: 2.4 + Math.random() * 1.4, a: 1.6, g: 4, drag: 1.4, c: cs[i % 5] });
  }
}

/** A ring buffer of quads laid behind sliding wheels. */
export class Skids {
  constructor(scene, max = 1400) {
    this.max = max;
    this.i = 0;
    const g = (this.g = new THREE.BufferGeometry());
    this.pos = new THREE.BufferAttribute(new Float32Array(max * 12), 3).setUsage(THREE.DynamicDrawUsage);
    this.alpha = new THREE.BufferAttribute(new Float32Array(max * 16), 4).setUsage(THREE.DynamicDrawUsage);
    const ix = new Uint32Array(max * 6);
    for (let i = 0; i < max; i++) ix.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2], i * 6);
    g.setAttribute('position', this.pos);
    g.setAttribute('color', this.alpha);
    g.setIndex(new THREE.BufferAttribute(ix, 1));
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
    m.frustumCulled = false;
    m.renderOrder = 1;
    scene.add(m);
    this.last = new Map();
  }

  /** key identifies the wheel; a = 0 lifts it off the ground. */
  mark(key, x, y, z, h, a, width = 0.22, col = [0.03, 0.03, 0.035]) {
    if (a <= 0.02) { this.last.delete(key); return; }
    const c = Math.cos(h) * width * 0.5, s = -Math.sin(h) * width * 0.5;
    const cur = [x + c, y + 0.03, z + s, x - c, y + 0.03, z - s, a];
    const p = this.last.get(key);
    if (p) {
      const d = Math.hypot(x - (p[0] + p[3]) / 2, z - (p[2] + p[5]) / 2);
      if (d < 0.35) return;
      if (d < 6) {
        const i = this.i;
        this.i = (i + 1) % this.max;
        this.pos.array.set([p[0], p[1], p[2], p[3], p[4], p[5], cur[0], cur[1], cur[2], cur[3], cur[4], cur[5]], i * 12);
        this.alpha.array.set([...col, p[6], ...col, p[6], ...col, a, ...col, a], i * 16);
        this.pos.needsUpdate = this.alpha.needsUpdate = true;
      }
    }
    this.last.set(key, cur);
  }
}

/** Little boxes that tumble away when something is smashed. */
export class Debris {
  constructor(scene, max = 90) {
    this.max = max;
    this.items = [];
    this.i = 0;
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial(), max);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.o = new THREE.Object3D();
    this.o.scale.setScalar(0);
    this.o.updateMatrix();
    for (let i = 0; i < max; i++) { this.items.push({ life: 0 }); this.mesh.setMatrixAt(i, this.o.matrix); this.mesh.setColorAt(i, new THREE.Color('#fff')); }
    scene.add(this.mesh);
  }

  burst(x, y, z, vx, vz, n, cols, size = 0.4) {
    for (let k = 0; k < n; k++) {
      const i = this.i;
      this.i = (i + 1) % this.max;
      this.items[i] = {
        x: x + (Math.random() - 0.5) * 2, y: y + Math.random() * 1.6, z: z + (Math.random() - 0.5) * 2, gy: y,
        vx: vx * (0.5 + Math.random() * 0.6) + (Math.random() - 0.5) * 7, vy: 2 + Math.random() * 6, vz: vz * (0.5 + Math.random() * 0.6) + (Math.random() - 0.5) * 7,
        rx: Math.random() * 6, ry: Math.random() * 6, wx: (Math.random() - 0.5) * 14, wy: (Math.random() - 0.5) * 14,
        s: [size * (0.4 + Math.random()), size * 0.22, size * (0.4 + Math.random())], life: 2.6,
      };
      this.mesh.setColorAt(i, new THREE.Color(cols[k % cols.length]));
    }
    this.mesh.instanceColor.needsUpdate = true;
  }

  update(dt) {
    let any = false;
    for (let i = 0; i < this.max; i++) {
      const p = this.items[i];
      if (p.life <= 0) continue;
      any = true;
      p.life -= dt;
      p.vy -= 16 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < p.gy + 0.08) { p.y = p.gy + 0.08; p.vy *= -0.35; p.vx *= 0.7; p.vz *= 0.7; p.wx *= 0.6; p.wy *= 0.6; }
      p.rx += p.wx * dt; p.ry += p.wy * dt;
      const k = Math.min(1, Math.max(0, p.life * 2));
      this.o.position.set(p.x, p.y, p.z);
      this.o.rotation.set(p.rx, p.ry, 0);
      this.o.scale.set(p.s[0] * k, p.s[1] * k, p.s[2] * k);
      this.o.updateMatrix();
      this.mesh.setMatrixAt(i, this.o.matrix);
    }
    if (any) this.mesh.instanceMatrix.needsUpdate = true;
  }
}

const DUST = { dirt: '#b08d63', grass: '#8c8a5c', sand: '#d9b27c', snow: '#f1f5f7', packed: '#f1f5f7', hardsand: '#dfbd87', cobble: '#dcdcd8', water: '#dff1f6', asphalt: '#dcdcd8', kerb: '#dcdcd8' };

const LOOSE = new Set(['dirt', 'grass', 'sand', 'snow', 'packed', 'hardsand']), RUT_DIRT = [0.2, 0.14, 0.08], RUT_SNOW = [0.34, 0.42, 0.5];

/** Tyre smoke, dust and marks for one car. */
export function carEffects(car, model, pose, fx, key, dt) {
  const { particles, skids } = fx;
  const v = car.speed, onGround = car.gap < 0.12;
  const loose = LOOSE.has(car.surface), white = car.surface === 'snow' || car.surface === 'packed';
  const splash = car.surface === 'water';
  const slip = splash ? 0 : Math.abs(car.slip) * (v > 5 ? 1 : 0);
  const launch = car.input.throttle > 0.8 && car.vf < 9 && car.vf > 0.5 && !loose ? 0.6 : 0;
  const lock = car.input.brake > 0.92 && v > 12 ? 0.3 : 0;
  const mark = onGround ? Math.max(slip > 0.13 ? Math.min(1, (slip - 0.1) * 2.4) : 0, car.under * 0.45, launch, lock) : 0;
  const s = Math.sin(pose.h), c = Math.cos(pose.h), p = model.parts;
  for (let i = 0; i < 4; i++) {
    const w = model.wheels[i].position, x = pose.x + c * w.x + s * w.z, z = pose.z - s * w.x + c * w.z;
    const y = pose.y + (car.wy ? car.wy[i] : 0) + car.nx * (x - pose.x) + car.nz * (z - pose.z);
    const rear = i > 1, m = rear ? mark : Math.max(car.under * 0.5, lock, slip > 0.3 ? 0.3 : 0) * (onGround ? 1 : 0);
    if (splash) {
      skids.mark(key + i, x, y, z, pose.h, 0, p.tw);
      if (onGround && v > 2 && Math.random() < dt * Math.min(70, v * 6)) particles.dust(x, y + 0.35, z, car.vx * 1.1, car.vz * 1.1, DUST.water, Math.min(1.1, v / 11));
      continue;
    }
    if (loose) skids.mark(key + i, x, y, z, pose.h, onGround && v > 3 ? 0.22 : 0, p.tw, white ? RUT_SNOW : RUT_DIRT);
    else skids.mark(key + i, x, y, z, pose.h, m * 0.62, p.tw);
    if (!rear || !onGround) continue;
    if (loose && v > 6 && Math.random() < dt * Math.min(40, v * 1.4)) particles.dust(x, y, z, car.vx, car.vz, DUST[car.surface], Math.min(1.2, v / 22));
    else if (!loose && m > 0.3 && Math.random() < dt * 42 * m) particles.smoke(x, y, z, car.vx, car.vz, m);
  }
}
