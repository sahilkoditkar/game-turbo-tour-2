// Sky dome, sun, ambient light and fog for each time of day.
import * as THREE from 'three';

export const SKIES = {
  day: { top: '#2f7fd0', mid: '#79b8ea', low: '#dcebf2', ground: '#8d9a86', sun: '#fff3d8', sunI: 3.3, hemi: 1.35, elev: 46, az: 40, cloud: 0.5, cloudCol: '#ffffff', fog: 0.00036, exposure: 0.92 },
  world: { top: '#2a78c8', mid: '#74b3e4', low: '#f1e6d2', ground: '#8f9a80', sun: '#ffe9c0', sunI: 3.5, hemi: 1.25, elev: 38, az: 128, cloud: 0.46, cloudCol: '#fffaf0', fog: 0.00034, exposure: 0.92 },
  sunset: { top: '#34508f', mid: '#d98a72', low: '#ffc98a', ground: '#7a6a62', sun: '#ffb469', sunI: 3.4, hemi: 0.95, elev: 14, az: 285, cloud: 0.55, cloudCol: '#ffcfae', fog: 0.00042, exposure: 1.0 },
  overcast: { top: '#8fa2b2', mid: '#b3c1ca', low: '#d5dcdf', ground: '#7f8a80', sun: '#f3f0e6', sunI: 1.9, hemi: 1.75, elev: 52, az: 80, cloud: 0.85, cloudCol: '#e9eef0', fog: 0.00062, exposure: 0.94 },
  night: { top: '#0a1230', mid: '#1b2a57', low: '#4a4a7c', ground: '#20243a', sun: '#a9c0ff', sunI: 0.75, hemi: 0.75, elev: 40, az: 210, cloud: 0.3, cloudCol: '#39456e', fog: 0.0005, exposure: 1.25, night: true },
};

const vert = `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.0);
  gl_Position = p.xyww;
}`;
const frag = `
varying vec3 vDir;
uniform vec3 top, mid, low, ground, sunCol, cloudCol, sunDir;
uniform float cloud, night, time;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + 11.7; a *= 0.5; }
  return s;
}
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 c = mix(low, mid, smoothstep(0.0, 0.22, h));
  c = mix(c, top, smoothstep(0.15, 0.85, h));
  c = mix(c, ground, smoothstep(0.0, -0.12, h));
  float sd = max(dot(d, sunDir), 0.0);
  c += sunCol * (pow(sd, 8.0) * 0.14 + pow(sd, 90.0) * 0.35) * (1.0 - night * 0.8);
  c += sunCol * smoothstep(0.9993, 0.9997, sd) * mix(9.0, 2.5, night);
  if (h > 0.01) {
    vec2 p = d.xz / (h + 0.12) * 1.25 + time * 0.004;
    float n = fbm(p);
    float m = smoothstep(1.0 - cloud, 1.0 - cloud + 0.24, n + 0.1) * smoothstep(0.01, 0.16, h);
    float lit = smoothstep(0.2, 0.9, fbm(p + sunDir.xz * 0.16));
    vec3 cc = mix(cloudCol, cloudCol * 0.72, lit) + sunCol * pow(sd, 6.0) * 0.25;
    c = mix(c, cc, m * 0.86);
    if (night > 0.5) {
      vec2 g = d.xz / (h + 0.3) * 90.0;
      float s = hash(floor(g));
      vec2 q = fract(g) - 0.5;
      c += vec3(0.9, 0.95, 1.0) * step(0.985, s) * smoothstep(0.16, 0.0, length(q)) * (1.0 - m) * smoothstep(0.05, 0.3, h);
    }
  }
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const domeGeo = new THREE.SphereGeometry(1, 32, 20);
const envCache = new Map();

export class Sky {
  constructor(scene, name, engine) {
    const p = (this.preset = SKIES[name] || SKIES.day);
    this.scene = scene;
    const e = (p.elev * Math.PI) / 180, a = (p.az * Math.PI) / 180;
    this.sunDir = new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e));
    const C = (c) => new THREE.Color(c);
    this.mat = new THREE.ShaderMaterial({
      vertexShader: vert, fragmentShader: frag, side: THREE.BackSide, depthWrite: false,
      uniforms: {
        top: { value: C(p.top) }, mid: { value: C(p.mid) }, low: { value: C(p.low) }, ground: { value: C(p.ground) },
        sunCol: { value: C(p.sun) }, cloudCol: { value: C(p.cloudCol) }, sunDir: { value: this.sunDir },
        cloud: { value: p.cloud }, night: { value: p.night ? 1 : 0 }, time: { value: 0 },
      },
    });
    this.dome = new THREE.Mesh(domeGeo, this.mat);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -10;

    // Reflections for car paint come from the same sky.
    if (!envCache.has(name)) {
      const s = new THREE.Scene();
      s.add(this.dome);
      // Dark ground and a broken skyline give the paint a horizon to reflect.
      const dark = new THREE.MeshBasicMaterial({ color: C(p.ground).multiplyScalar(p.night ? 0.25 : 0.32), side: THREE.DoubleSide });
      s.add(new THREE.Mesh(new THREE.CircleGeometry(9, 32).rotateX(-Math.PI / 2).translate(0, -0.35, 0), dark));
      for (let i = 0; i < 26; i++) {
        const t = (i / 26) * Math.PI * 2, h = 0.7 + 0.55 * Math.abs(Math.sin(i * 7.3));
        const q = new THREE.Mesh(new THREE.PlaneGeometry(1.7, h), dark);
        q.position.set(Math.sin(t) * 7, h / 2 - 0.4, Math.cos(t) * 7);
        q.rotation.y = t;
        s.add(q);
      }
      const pm = new THREE.PMREMGenerator(engine.renderer);
      envCache.set(name, pm.fromScene(s, 0, 0.1, 10).texture);
      pm.dispose();
    }
    scene.add(this.dome);
    scene.environment = envCache.get(name);
    scene.environmentIntensity = p.night ? 0.8 : 0.55;
    scene.fog = new THREE.FogExp2(p.low, p.fog);

    this.hemi = new THREE.HemisphereLight(C(p.mid).lerp(C('#ffffff'), 0.45), C(p.ground), p.hemi);
    this.sun = new THREE.DirectionalLight(p.sun, p.sunI);
    scene.add(this.hemi, this.sun, this.sun.target);
    this.span = 75;
    if (engine.q.shadow) {
      this.sun.castShadow = true;
      this.sun.shadow.mapSize.set(engine.q.shadow, engine.q.shadow);
      const c = this.sun.shadow.camera;
      c.left = c.bottom = -this.span; c.right = c.top = this.span; c.near = 60; c.far = 420;
      this.sun.shadow.bias = -0.00012; // a few centimetres: more than that lifts shadows off whatever casts them
      this.sun.shadow.normalBias = 0.035;
    }
    this.engine = engine;
    this.apply();
    this._r = new THREE.Vector3(); this._u = new THREE.Vector3(); this._f = new THREE.Vector3();
  }

  /** Keeps the shadow area around `focus`, snapped to whole texels so shadows do not crawl. */
  follow(focus, forward) {
    const s = this.sun, f = this._f.copy(focus);
    if (forward) f.addScaledVector(forward, this.span * 0.55);
    const texel = (this.span * 2) / (s.shadow.mapSize.x || 1024);
    const r = this._r.set(0, 1, 0).cross(this.sunDir).normalize(), u = this._u.crossVectors(this.sunDir, r);
    const a = Math.round(f.dot(r) / texel) * texel - f.dot(r), b = Math.round(f.dot(u) / texel) * texel - f.dot(u);
    f.addScaledVector(r, a).addScaledVector(u, b);
    s.target.position.copy(f);
    s.position.copy(f).addScaledVector(this.sunDir, 240);
    s.target.updateMatrixWorld();
    s.updateMatrixWorld();
  }

  /** Call when this scene becomes the one on screen. */
  apply() { this.engine.renderer.toneMappingExposure = this.preset.exposure; }

  update(t) { this.mat.uniforms.time.value = t; }
}
