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
    this.sky = new Sky(this.scene, 'sunset', engine);
    this.cam = new THREE.PerspectiveCamera(30, 1.6, 0.1, 6000);
    const c = document.createElement('canvas');
    c.width = c.height = 1024;
    const g = c.getContext('2d');
    g.fillStyle = '#d9c9a8'; g.fillRect(0, 0, 1024, 1024);
    // Poster sunburst around the turntable.
    g.translate(512, 512);
    for (let i = 0; i < 32; i += 2) { g.fillStyle = '#cfbb94'; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 740, (i / 32) * 6.2832, ((i + 1) / 32) * 6.2832); g.fill(); }
    for (const [r, col] of [[176, '#17191f'], [168, '#ff4b2b'], [152, '#fff4e0'], [146, '#22262e']]) { g.fillStyle = col; g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill(); }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const floor = new THREE.Mesh(new THREE.CircleGeometry(19, 64).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: t, roughness: 0.55, metalness: 0 }));
    floor.receiveShadow = true;
    this.scene.add(floor);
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
    const e = this.engine, asp = e.w / e.h, d = Math.max(9.4, 13.5 / Math.min(asp, 1.75)) + this.pop * 1.5;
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
