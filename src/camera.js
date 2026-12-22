// Chase, far and bonnet cameras.
import * as THREE from 'three';
import { clamp, damp, lerp, wrapAngle } from './util.js';

export const CAMERAS = ['Chase', 'Far', 'Bonnet'];

export class CameraRig {
  constructor(mode = 0) {
    this.cam = new THREE.PerspectiveCamera(62, 16 / 9, 0.35, 7000);
    this.mode = mode;
    this.h = null;
    this.fov = 62;
    this.shake = 0;
    this.dist = 5.6;
    this.y = null;
    this.side = 0; this.into = 0;
    this.orbit = null;
    this.t = 0;
  }

  snap() { this.h = null; this.y = null; }
  kick(p) { this.shake = Math.min(1, this.shake + p); }

  update(car, pose, dt, { back = false, heightAt = null, narrow = false } = {}) {
    this.t += dt;
    const v = car.speed, cam = this.cam;
    this.shake = Math.max(0, this.shake - dt * 2.6);
    const rough = car.surface !== 'asphalt' && car.gap < 0.1 ? clamp(v / 50, 0, 1) * 0.35 : 0;
    const k = (this.shake + rough + clamp((v - 60) / 60, 0, 1) * 0.12) * 0.05;
    const jx = Math.sin(this.t * 47) * k, jy = Math.sin(this.t * 61 + 1) * k;

    // Look part-way towards the direction of travel, so slides show the side of the car.
    const travel = v > 4 ? Math.atan2(car.vx, car.vz) : pose.h;
    const rev = car.vf < -1.5;
    const aim = pose.h + (rev ? 0 : clamp(wrapAngle(travel - pose.h), -0.9, 0.9) * 0.62);
    if (this.h == null) this.h = aim;
    this.h += wrapAngle(aim - this.h) * (1 - Math.exp(-(this.mode === 0 ? 7 : 5.5) * dt));
    let h = this.h;

    if (this.orbit) {
      const o = this.orbit, a = pose.h + o.a, s = Math.sin(a), c = Math.cos(a);
      cam.position.set(pose.x + s * o.r, pose.y + o.y, pose.z + c * o.r);
      if (heightAt) cam.position.y = Math.max(cam.position.y, heightAt(cam.position.x, cam.position.z) + 0.6);
      cam.lookAt(pose.x, pose.y + 0.7, pose.z);
      this._fov(o.fov || 48, dt);
      return cam;
    }
    if (this.mode === 2) {
      if (back) h = pose.h + Math.PI; else h = pose.h;
      const s = Math.sin(h), c = Math.cos(h), up = car.spec.car.body === 'f1' ? 1.12 : 1.2;
      const f = back ? -0.2 : 0.35;
      cam.position.set(pose.x + s * f + jx, pose.y + up + jy, pose.z + c * f);
      const gy = car.nx * s + car.nz * c;
      cam.lookAt(cam.position.x + s * 20, cam.position.y - 0.7 + gy * 18, cam.position.z + c * 20);
      this._fov(68 + clamp(v / 90, 0, 1) * 14, dt);
      return cam;
    }
    if (back) h = pose.h + Math.PI;
    const far = this.mode === 1, len = car.spec.len;
    this.dist = damp(this.dist, (far ? 6.6 : 3.2) + len * 0.68 + clamp(car.ax, -8, 10) * 0.045 + clamp(v / 80, 0, 1) * 0.7, 5, dt);
    const s = Math.sin(h), c = Math.cos(h), d = this.dist, up = far ? 2.9 : 1.92;
    const slope = clamp(car.nx * s + car.nz * c, -0.3, 0.3);
    this.y = this.y == null ? pose.y : damp(this.y, pose.y, 12, dt);
    // The camera swings a little wide of the car and looks into the bend.
    this.side = damp(this.side, back ? 0 : clamp(-car.ay * 0.03, -0.5, 0.5), 3.5, dt);
    this.into = damp(this.into, back ? 0 : clamp(car.r * 1.5, -0.95, 0.95) * clamp(v / 14, 0, 1), 4, dt);
    cam.position.set(pose.x - s * d + c * this.side + jx, this.y + up - slope * d * 0.55 + jy, pose.z - c * d - s * this.side);
    if (heightAt) cam.position.y = Math.max(cam.position.y, heightAt(cam.position.x, cam.position.z) + 0.75);
    const look = back ? -4 : 5;
    cam.lookAt(pose.x + s * look * (back ? -1 : 1) + c * this.into, this.y + 0.92 + slope * 3.6, pose.z + c * look * (back ? -1 : 1) - s * this.into);
    if (!back) cam.rotateZ(clamp(-car.ay * 0.0011, -0.025, 0.025));
    this._fov((far ? 56 : 60) + clamp(v / 85, 0, 1) * 17 + clamp(car.ax, -4, 9) * 0.6 + (narrow ? -8 : 0), dt);
    return cam;
  }

  _fov(want, dt) {
    this.fov = damp(this.fov, want, 4, dt);
    // On wide phones keep the vertical view, on narrow windows widen it so the road still fits.
    const a = this.cam.aspect, f = a < 1.4 ? lerp(this.fov, 88, clamp((1.4 - a) / 0.9, 0, 1)) : this.fov;
    if (Math.abs(this.cam.fov - f) > 0.02) { this.cam.fov = f; this.cam.updateProjectionMatrix(); }
  }
}
