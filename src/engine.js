// Renderer, quality levels and the automatic resolution control.
import * as THREE from 'three';
import { setAnisotropy } from './textures.js';
import { clamp } from './util.js';

export const QUALITY = {
  low: { pr: 1, shadow: 0, veg: 420, density: 0.5, far: 3200, particles: 220, aniso: 2 },
  medium: { pr: 1.35, shadow: 1024, veg: 700, density: 0.8, far: 4200, particles: 420, aniso: 4 },
  high: { pr: 2, shadow: 2048, veg: 1100, density: 1, far: 5200, particles: 700, aniso: 8 },
};

export const isTouch = () => matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;

export class Engine {
  constructor(canvas, quality) {
    this.canvas = canvas;
    this.setQuality(quality);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: this.level !== 'low', powerPreference: 'high-performance' });
    const r = this.renderer;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.info.autoReset = false;
    setAnisotropy(Math.min(this.q.aniso, r.capabilities.getMaxAnisotropy()));
    this.scale = 1;
    this.slow = 0; this.fast = 0;
    this.resize();
  }

  setQuality(name) {
    this.level = name === 'auto' || !QUALITY[name] ? (isTouch() ? 'medium' : 'high') : name;
    this.auto = name === 'auto';
    this.q = QUALITY[this.level];
  }

  resize() {
    this.w = Math.max(1, window.innerWidth);
    this.h = Math.max(1, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.q.pr) * this.scale);
    this.renderer.setSize(this.w, this.h, false);
  }

  /** Lowers the resolution when frames run long, and raises it again when there is room. */
  adapt(ms) {
    if (!this.auto) return;
    if (ms > 24) { this.slow++; this.fast = 0; } else if (ms < 17.5) { this.fast++; this.slow = Math.max(0, this.slow - 1); }
    if (this.slow > 45 && this.scale > 0.55) this._scale(this.scale * 0.86);
    else if (this.fast > 900 && this.scale < 1) this._scale(this.scale * 1.08);
  }
  _scale(s) {
    this.scale = clamp(s, 0.55, 1);
    this.slow = this.fast = 0;
    this.resize();
  }

  /** @param views [{scene, camera, x, y, w, h, before}] with the rectangle as fractions of the screen */
  render(views) {
    const r = this.renderer;
    r.info.reset();
    r.setScissorTest(views.length > 1);
    for (const v of views) {
      const x = Math.round((v.x || 0) * this.w), w = Math.round((v.w ?? 1) * this.w), h = Math.round((v.h ?? 1) * this.h);
      const y = Math.round((1 - (v.y || 0) - (v.h ?? 1)) * this.h);
      r.setViewport(x, y, w, h);
      r.setScissor(x, y, w, h);
      const asp = w / h;
      if (Math.abs(v.camera.aspect - asp) > 0.001) { v.camera.aspect = asp; v.camera.updateProjectionMatrix(); }
      v.before?.();
      r.render(v.scene, v.camera);
    }
  }
}

/** Frees the GPU memory of a scene. Shared textures and prop geometry stay. */
export function disposeScene(scene) {
  scene.traverse((o) => {
    if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose();
    if (o.isInstancedMesh) o.dispose();
    const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of ms) if (!m.userData.shared) m.dispose();
    if (o.isLight && o.shadow?.map) o.shadow.dispose();
  });
}
