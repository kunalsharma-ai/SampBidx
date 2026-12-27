import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

export const T = THREE;
const cache = new Map();
/** Satin plastic by default; `metal` and `glow` make the accents. */
export function mat(color, o = {}) {
  const k = JSON.stringify([color, o]);
  if (!cache.has(k)) cache.set(k, new THREE.MeshPhysicalMaterial({ color, roughness: o.rough ?? 0.42, metalness: o.metal ?? 0, clearcoat: o.coat ?? 0.55, clearcoatRoughness: 0.25, emissive: o.glow ? color : 0x000000, emissiveIntensity: o.glow ?? 0, envMapIntensity: o.metal ? 2.3 : 0.55, side: o.side ?? THREE.FrontSide }));
  return cache.get(k);
}
export const steel = (c = "#cfd8ea") => mat(c, { metal: 0.92, rough: 0.24, coat: 0.3 });
export const gold = () => mat("#f1cf8d", { metal: 0.92, rough: 0.26, coat: 0.3 });
export const glow = (c, n = 1) => mat(c, { glow: n, rough: 0.6, coat: 0 });

export function put(parent, geo, m, x = 0, y = 0, z = 0, r) {
  const o = new THREE.Mesh(geo, typeof m === "string" ? mat(m) : m);
  o.position.set(x, y, z); if (r) o.rotation.set(...r); o.castShadow = o.receiveShadow = true; parent.add(o); return o;
}
/** Box standing on y. */
export const box = (p, m, x, y, z, w, h, d, r = 0.08, rot) => put(p, new RoundedBoxGeometry(w, h, d, 5, Math.min(r, w / 2.01, h / 2.01, d / 2.01)), m, x, y + h / 2, z, rot);
/** Cylinder with soft edges standing on y. */
export function cyl(p, m, x, y, z, rad, h, b = 0.05, rTop = rad, rot) {
  b = Math.min(b, h / 2.01, rad / 2); const pts = [[0, 0]]; const n = 6;
  for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI / 2; pts.push([rad - b + Math.sin(a) * b, b - Math.cos(a) * b]); }
  for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI / 2; pts.push([rTop - b + Math.cos(a) * b, h - b + Math.sin(a) * b]); }
  pts.push([0, h]);
  const o = put(p, new THREE.LatheGeometry(pts.map(([a, c]) => new THREE.Vector2(a, c)), 72), m, x, y, z, rot); return o;
}
export const ball = (p, m, x, y, z, r, s) => { const o = put(p, new THREE.SphereGeometry(r, 48, 32), m, x, y, z); if (s) o.scale.set(...s); return o; };
export const ring = (p, m, x, y, z, r, t, rot = [Math.PI / 2, 0, 0], arc = Math.PI * 2) => put(p, new THREE.TorusGeometry(r, t, 20, 96, arc), m, x, y, z, rot);
export const cone = (p, m, x, y, z, r, h) => put(p, new THREE.ConeGeometry(r, h, 48), m, x, y + h / 2, z);
export const tube = (p, m, pts, r) => put(p, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((v) => new THREE.Vector3(...v))), 60, r, 16), m);
export const group = (p, x = 0, y = 0, z = 0, rot = [0, 0, 0], s = 1) => { const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.set(...rot); g.scale.setScalar(s); p.add(g); return g; };
/** Flat outline with thickness and soft edges, facing z, centred. */
export function slab(p, m, pts, depth, bevel = 0.04, x = 0, y = 0, z = 0, rot, holes = []) {
  const s = pts instanceof THREE.Shape ? pts : new THREE.Shape(pts.map(([a, b]) => new THREE.Vector2(a, b)));
  for (const h of holes) s.holes.push(h);
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 5, curveSegments: 32 }); g.translate(0, 0, -depth / 2);
  return put(p, g, m, x, y, z, rot);
}
export function check(p, m, x, y, z, s, rot) { return slab(p, m, [[-0.5, 0.02], [-0.3, 0.22], [-0.1, 0.02], [0.34, 0.46], [0.54, 0.26], [-0.1, -0.38]].map(([a, b]) => [a * s, b * s]), 0.1 * s, 0.05 * s, x, y, z, rot); }
export function arrow(p, m, x, y, z, s, rot) { return slab(p, m, [[-0.17, -0.55], [0.17, -0.55], [0.17, 0.02], [0.48, 0.02], [0, 0.56], [-0.48, 0.02], [-0.17, 0.02]].map(([a, b]) => [a * s, b * s]), 0.2 * s, 0.06 * s, x, y, z, rot); }
export function shield(p, m, x, y, z, s, depth = 0.22, rot) {
  const h = new THREE.Shape(); h.moveTo(0, 0.62 * s); h.bezierCurveTo(0.2 * s, 0.5 * s, 0.36 * s, 0.46 * s, 0.5 * s, 0.46 * s); h.bezierCurveTo(0.52 * s, -0.05 * s, 0.36 * s, -0.42 * s, 0, -0.64 * s); h.bezierCurveTo(-0.36 * s, -0.42 * s, -0.52 * s, -0.05 * s, -0.5 * s, 0.46 * s); h.bezierCurveTo(-0.36 * s, 0.46 * s, -0.2 * s, 0.5 * s, 0, 0.62 * s);
  return slab(p, m, h, depth * s, 0.06 * s, x, y, z, rot);
}
export function gear(p, m, x, y, z, r, teeth, depth, rot) {
  const pts = []; for (let i = 0; i < teeth; i++) for (const [f, k] of [[0.02, 0.8], [0.18, 1], [0.48, 1], [0.64, 0.8]]) { const a = ((i + f) / teeth) * Math.PI * 2; pts.push([Math.cos(a) * r * k, Math.sin(a) * r * k]); }
  const hole = new THREE.Path(); hole.absarc(0, 0, r * 0.34, 0, Math.PI * 2, true); return slab(p, m, pts, depth, 0.04 * r, x, y, z, rot, [hole]);
}
export function pawn(p, c, x, z, s = 1, head = "#ffe1c9", y = 0) { const g = group(p, x, y, z, [0, 0, 0], s); cyl(g, c, 0, 0, 0, 0.34, 0.72, 0.16, 0.2); ball(g, head, 0, 0.98, 0, 0.25); return g; }
export function sheet(p, x, y, z, w, h, o = {}) {
  const g = group(p, x, y, z, o.rot ?? [0, 0, 0]); const d = 0.07; box(g, o.paper ?? "#ffffff", 0, 0, 0, w, h, d, 0.05);
  const L = o.lines ?? 4; for (let i = 0; i < L; i++) box(g, i ? (o.ink ?? "#c7d6f5") : (o.head ?? "#2f6bff"), i ? (i % 2 ? -0.06 * w : -0.13 * w) : -0.14 * w, h * (0.8 - i * (0.6 / L)), d / 2 + 0.01, w * (i ? (i % 2 ? 0.64 : 0.5) : 0.48), h * 0.07, 0.03, 0.015);
  return g;
}
export function tree(p, x, z, s = 1, c = "#38c79a", y = 0) { const g = group(p, x, y, z, [0, 0, 0], s); cyl(g, "#c79a6b", 0, 0, 0, 0.05, 0.25, 0.01); ball(g, c, 0, 0.5, 0, 0.27, [1, 1.2, 1]); }
export function plane(p, m, m2, x, y, z, s, rot) {
  const g = group(p, x, y, z, rot, s); const tri = (a, b, c, mm) => { const e = new THREE.BufferGeometry().setFromPoints([...a, ...b, ...c].reduce((o, _, i, v) => (i % 3 ? o : [...o, new THREE.Vector3(v[i], v[i + 1], v[i + 2])]), [])); e.computeVertexNormals(); const o = put(g, e, mm); return o; };
  const D = (c) => mat(c, { side: THREE.DoubleSide }); tri([0, 0, 1], [-0.62, 0.12, -0.6], [-0.08, 0, -0.45], D(m)); tri([0, 0, 1], [0.08, 0, -0.45], [0.62, 0.12, -0.6], D(m)); tri([0, 0, 1], [-0.08, 0, -0.45], [0, -0.3, -0.5], D(m2)); tri([0, 0, 1], [0, -0.3, -0.5], [0.08, 0, -0.45], D(m2)); return g;
}

let renderer, env;
/** Draws a scene many times with moved lights, so shadows and corners turn soft, and averages the pictures. */
export async function shoot(build, { w = 640, h = 640, samples = 48, view = 5, look = [0, 0.8, 0], from = [6, 5.2, 8], ground = 0, exposure = 1.02 } = {}) {
  if (!renderer) { renderer = new THREE.WebGLRenderer({ alpha: true, antialias: false, preserveDrawingBuffer: true }); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.toneMapping = THREE.NeutralToneMapping; env = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.03).texture; }
  renderer.setSize(w, h, false); renderer.toneMappingExposure = exposure;
  const scene = new THREE.Scene(); scene.environment = env; scene.environmentIntensity = 0.6; build(scene);
  if (ground) { const g = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.ShadowMaterial({ opacity: ground, color: 0x0b1440 })); g.rotation.x = -Math.PI / 2; g.receiveShadow = true; g.position.y = -0.002; scene.add(g); }
  const cam = new THREE.PerspectiveCamera(20, w / h, 0.1, 200); const dir = new THREE.Vector3(...from).normalize(); const dist = view / (2 * Math.tan((10 * Math.PI) / 180)); cam.position.copy(dir.multiplyScalar(dist)).add(new THREE.Vector3(...look)); cam.lookAt(...look);
  const mk = (c, i) => { const l = new THREE.DirectionalLight(c, i); l.castShadow = true; l.shadow.mapSize.set(1024, 1024); const e = view * 0.95; Object.assign(l.shadow.camera, { left: -e, right: e, top: e, bottom: -e, near: 1, far: 60 }); l.shadow.bias = -0.0006; l.shadow.normalBias = 0.02; l.target.position.set(...look); scene.add(l, l.target); return l; };
  const key = mk(0xfff6ea, 2.3), sky = mk(0xdfe9ff, 1.9); const L = new THREE.Vector3(...look);
  const sum = new Float32Array(w * h * 4), px = new Uint8Array(w * h * 4); const gl = renderer.getContext(); const hal = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
  for (let i = 0; i < samples; i++) {
    const a = hal(i + 1, 2), b = hal(i + 1, 3), c = hal(i + 1, 5), d = hal(i + 1, 7);
    key.position.set(-4 + (a - 0.5) * 3.4, 9, 6 + (b - 0.5) * 3.4).normalize().multiplyScalar(25).add(L);
    const up = Math.sqrt(1 - c * 0.92), rr = Math.sqrt(1 - up * up), t = d * Math.PI * 2; sky.position.set(Math.cos(t) * rr, up, Math.sin(t) * rr).multiplyScalar(25).add(L);
    cam.setViewOffset(w, h, a - 0.5, b - 0.5, w, h); renderer.render(scene, cam); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); for (let k = 0; k < sum.length; k++) sum[k] += px[k];
  }
  const out = document.createElement("canvas"); out.width = w; out.height = h; const x = out.getContext("2d"), im = x.createImageData(w, h);
  for (let r = 0; r < h; r++) for (let q = 0; q < w; q++) { const s = ((h - 1 - r) * w + q) * 4, t = (r * w + q) * 4; const al = sum[s + 3] / samples; if (al > 0.4) for (let k = 0; k < 3; k++) im.data[t + k] = Math.min(255, (sum[s + k] / samples) * (255 / al)); im.data[t + 3] = al; }
  x.putImageData(im, 0, 0); return out.toDataURL("image/png");
}
