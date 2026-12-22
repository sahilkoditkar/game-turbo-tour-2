// The turntable behind the menus and in the garages.
import * as THREE from 'three';
import { Sky } from './sky.js';
import { CarModel } from './carmodel.js';
import { CAR } from './data.js';
import { damp } from './util.js';
import { disposeScene } from './engine.js';

export class Showroom {
  constructor(engine) {
    this.engine = engine;
    this.scene = new THREE.Scene();
    this.sky = new Sky(this.scene, 'day', engine);
    this.sky.dome.visible = false;
    this.scene.fog = null;
    this.sky.sunDir.set(0.55, 0.72, 0.62).normalize();
    this.cam = new THREE.PerspectiveCamera(30, 1.6, 0.1, 400);
    const paint = (w, h, fn) => { const c = document.createElement('canvas'); c.width = w; c.height = h; fn(c.getContext('2d')); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
    const flat = (geo, map, o = {}) => { const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map, toneMapped: false, ...o })); this.scene.add(m); return m; };
    // A printed backdrop: teal sky, a big flat sun, two rows of hills.
    flat(new THREE.CylinderGeometry(60, 60, 46, 48, 1, true).translate(0, 12, 0), paint(2048, 512, (g) => {
      const sky = g.createLinearGradient(0, 0, 0, 400);
      sky.addColorStop(0, '#0d7f7c'); sky.addColorStop(0.75, '#5cc4b4'); sky.addColorStop(1, '#d9ecd0');
      g.fillStyle = sky; g.fillRect(0, 0, 2048, 512);
      const hills = (y, a, col, f) => { g.fillStyle = col; g.beginPath(); g.moveTo(0, 512); for (let x = 0; x <= 2048; x += 8) { const t = (x / 2048) * 6.2832; g.lineTo(x, y - a * (0.6 * Math.sin(t * f) + 0.4 * Math.sin(t * f * 2 + 1.7))); } g.lineTo(2048, 512); g.fill(); };
      g.fillStyle = '#ffc83d'; g.beginPath(); g.arc(1024, 326, 74, 0, 7); g.fill();
      hills(352, 26, '#2f8f86', 7); hills(370, 14, '#1f6f6c', 11);
    }), { side: THREE.BackSide });
    const floorTex = paint(1024, 1024, (g) => {
      g.fillStyle = '#f0dfb6'; g.fillRect(0, 0, 1024, 1024);
      g.translate(512, 512);
      for (let i = 0; i < 40; i += 2) { g.fillStyle = '#e4cf9d'; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 740, (i / 40) * 6.2832, ((i + 1) / 40) * 6.2832); g.fill(); }
      for (const [r, col] of [[98, '#17191f'], [94, '#ff4b2b'], [84, '#fff4e0'], [80, '#2b303a']]) { g.fillStyle = col; g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill(); }
    });
    const floor = new THREE.Mesh(new THREE.CircleGeometry(19, 64).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.8, envMapIntensity: 0.6 }));
    floor.receiveShadow = true;
    this.scene.add(floor);
    flat(new THREE.RingGeometry(19, 60, 64).rotateX(-Math.PI / 2), null, { color: '#e4cf9d' });
    this.table = new THREE.Group();
    this.scene.add(this.table);
    this.a = 0.75;
    this.shift = 0; this.shiftWant = 0.16;
    this.drag = 0;
    this.pose = { x: 0, y: 0.02, z: 0, h: 0 };
  }

  show(id, color) {
    if (this.id === id && this.color === color) return;
    if (this.id !== id || !this.model) {
      this.model?.dispose();
      this.model = new CarModel(CAR[id], color || CAR[id].color, { lo: false });
      this.table.add(this.model.root);
      this.pop = 1;
    } else this.model.setColor(color);
    this.id = id; this.color = color;
  }

  update(dt, t) {
    if (!this.held) this.a += dt * 0.22 + this.drag * dt;
    this.drag *= Math.exp(-2.5 * dt);
    this.pop = damp(this.pop || 0, 0, 7, dt);
    this.table.rotation.y = this.a;
    this.table.position.y = this.pop * 0.35;
    this.shift = damp(this.shift, this.shiftWant, 6, dt);
    const e = this.engine, asp = e.w / e.h, d = Math.max(9, 15.6 / Math.min(asp, 1.75)) + this.pop * 1.5;
    this.cam.position.set(0, 1.95, d);
    this.cam.lookAt(0, 0.72, 0);
    this.cam.aspect = asp;
    // Slide the picture sideways so the car sits beside the panel, not behind it.
    this.cam.setViewOffset(e.w, e.h, -this.shift * e.w, 0, e.w, e.h);
    this.sky.update(t);
    this.sky.follow(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 0.1));
  }

  views() { return [{ scene: this.scene, camera: this.cam }]; }
  dispose() { this.model?.dispose(); disposeScene(this.scene); }
}
