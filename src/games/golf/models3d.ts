import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Vec } from "../../../convex/golf/engine";
import { color, toon, unlit } from "@/pixel3d";
import { PLAIN } from "./palette";
import type { Terrain } from "./terrain";

const mats = new Map<string, THREE.MeshToonMaterial>();
const matte = (c: string) => {
  let m = mats.get(c);
  if (!m) mats.set(c, (m = toon(c)));
  return m;
};
let coat: THREE.MeshToonMaterial | null = null;
export const forgetMaterials = () => {
  for (const m of mats.values()) m.dispose();
  mats.clear();
  coat?.dispose();
  coat = null;
};
export const freeModel = (root: THREE.Object3D) =>
  root.traverse((o) => {
    if (o instanceof THREE.Mesh) o.geometry.dispose();
  });
export const part = (geo: THREE.BufferGeometry, tint: string, x = 0, y = 0, z = 0) => {
  const m = new THREE.Mesh(geo, matte(tint));
  m.position.set(x, y, z);
  return m;
};
export const lamp = (geo: THREE.BufferGeometry, tint: string, x = 0, y = 0, z = 0) => {
  const m = new THREE.Mesh(geo, unlit(tint));
  m.position.set(x, y, z);
  return m;
};
export const ball = (r: number, detail = 1) => new THREE.IcosahedronGeometry(r, detail);
export const rod = (r0: number, r1: number, h: number, n = 8) => new THREE.CylinderGeometry(r0, r1, h, n);
export const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z);
export const group = (...of: THREE.Object3D[]) => {
  const g = new THREE.Group();
  for (const o of of) g.add(o);
  return g;
};

export const shadowed = <T extends THREE.Object3D>(o: T): T => {
  o.traverse((m) => {
    if (m instanceof THREE.Mesh) m.castShadow = m.receiveShadow = true;
  });
  return o;
};

const LAMP_GLOW = 1.7;
export function fuse(o: THREE.Object3D): THREE.BufferGeometry {
  o.updateMatrixWorld(true);
  const all: THREE.BufferGeometry[] = [];
  o.traverse((m) => {
    if (!(m instanceof THREE.Mesh)) return;
    const from = m.geometry as THREE.BufferGeometry;
    const g = from.index ? from.toNonIndexed() : from.clone();
    for (const name of Object.keys(g.attributes)) if (name !== "position" && name !== "normal") g.deleteAttribute(name);
    g.applyMatrix4(m.matrixWorld);
    const mat = m.material as THREE.MeshToonMaterial | THREE.MeshBasicMaterial;
    const { r, g: green, b } = mat.color.clone().multiplyScalar(mat instanceof THREE.MeshBasicMaterial ? LAMP_GLOW : 1);
    const n = g.getAttribute("position").count;
    const tint = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) tint.set([r, green, b], i * 3);
    g.setAttribute("color", new THREE.BufferAttribute(tint, 3));
    all.push(g);
  });
  return mergeGeometries(all);
}

export const painted = () => (coat ??= toon(PLAIN.white, { vertexColors: true, side: THREE.DoubleSide, shadowSide: THREE.DoubleSide }));

export class Crowd {
  readonly mesh: THREE.InstancedMesh;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler(0, 0, 0, "YXZ");
  private readonly at = new THREE.Vector3();
  private readonly size = new THREE.Vector3();
  constructor(geo: THREE.BufferGeometry, n: number, mat: THREE.Material = painted(), shadows = true) {
    this.mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, n));
    this.mesh.count = n;
    this.mesh.castShadow = shadows;
    this.mesh.receiveShadow = shadows;
    this.mesh.frustumCulled = false;
  }
  put(i: number, x: number, y: number, z: number, size: number, yaw = 0, roll = 0, tall = size, pitch = 0) {
    this.m.compose(this.at.set(x, y, z), this.q.setFromEuler(this.e.set(pitch, yaw, roll)), this.size.set(size, tall, size));
    this.mesh.setMatrixAt(i, this.m);
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  hide(i: number) {
    this.put(i, 0, -50, 0, 0);
  }
}

const MOST_BITS = 2600;
class Bits {
  readonly mesh: THREE.InstancedMesh;
  private n = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly at = new THREE.Vector3();
  private readonly size = new THREE.Vector3();
  private readonly tints = new Map<string, THREE.Color>();
  constructor(mat: THREE.Material) {
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, MOST_BITS);
    this.mesh.frustumCulled = false;
    this.mesh.setColorAt(0, new THREE.Color());
  }
  start() {
    this.n = 0;
  }
  add(x: number, y: number, z: number, sx: number, sy: number, sz: number, tint: string, yaw = 0, spin = 0) {
    if (this.n >= MOST_BITS || sx <= 0 || sy <= 0 || sz <= 0) return;
    let c = this.tints.get(tint);
    if (!c) this.tints.set(tint, (c = color(tint)));
    this.m.compose(this.at.set(x, y, z), this.q.setFromEuler(this.e.set(spin, yaw, spin * 0.7)), this.size.set(sx, sy, sz));
    this.mesh.setMatrixAt(this.n, this.m);
    this.mesh.setColorAt(this.n++, c);
  }
  end() {
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

export class Strokes {
  readonly solid = new Bits(toon(PLAIN.white));
  readonly glow = new Bits(unlit(PLAIN.white));
  readonly air = new Bits(unlit(PLAIN.white, { transparent: true, opacity: 0.8, depthWrite: false }));
  readonly breeze = new Bits(unlit(PLAIN.white, { transparent: true, opacity: 0.3, depthWrite: false }));
  private readonly all = [this.solid, this.glow, this.air, this.breeze];
  constructor(
    private readonly land: Terrain,
    private readonly motion: number,
  ) {
    this.air.mesh.renderOrder = this.breeze.mesh.renderOrder = 3;
  }
  get meshes() {
    return this.all.map((b) => b.mesh);
  }
  start() {
    for (const b of this.all) b.start();
  }
  end() {
    for (const b of this.all) b.end();
  }
  circle(at: Vec, r: number, tint: string, thick: number, fill = 1, from = 0, sweep = Math.PI * 2) {
    const n = Math.max(6, Math.min(48, Math.round((Math.abs(sweep) * r) / 0.45)));
    const long = ((Math.abs(sweep) * r) / n) * fill * 1.06;
    for (let k = 0; k < n; k++) {
      const a = from + ((k + 0.5) / n) * sweep;
      const x = at.x + Math.cos(a) * r,
        y = at.y + Math.sin(a) * r;
      this.glow.add(x, this.land.at(x, y) + 0.09, y, thick, 0.05, long, tint, -a);
    }
  }
  dots(line: Vec[], gap: number, size: number, tint: string, crawl = 0) {
    let next = gap * (1 - (crawl % 1));
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1],
        b = line[i];
      const d = Math.hypot(b.x - a.x, b.y - a.y);
      for (; next <= d; next += gap) {
        const x = a.x + ((b.x - a.x) * next) / d,
          y = a.y + ((b.y - a.y) * next) / d;
        this.glow.add(x, this.land.at(x, y) + 0.2, y, size, size, size, tint);
      }
      next -= d;
    }
  }
  chevrons(at: Vec, dir: Vec, long: number, t: number, up: number, tint: string = PLAIN.white) {
    const yaw = -Math.atan2(dir.y, dir.x);
    for (let k = 0; k < 3; k++) {
      const u = (((t * 1.6 * this.motion + k / 3) % 1) - 0.5) * long;
      for (const s of [-1, 1]) {
        const x = at.x + dir.x * u - dir.y * s * 0.26,
          y = at.y + dir.y * u + dir.x * s * 0.26;
        this.glow.add(x, this.land.at(x, y) + up, y, 0.62, 0.08, 0.17, tint, yaw + s * 0.8);
      }
    }
  }
}
