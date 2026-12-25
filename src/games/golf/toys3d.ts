import * as THREE from "three";
import { rng, type Theme, type Vec } from "../../../convex/golf/engine";
import type { Platform, Traffic } from "../../../convex/golf/wild";
import { ball, box, fuse, group, lamp, part, rod } from "./models3d";
import { TOYS as T } from "./palette";
import { wildLook } from "./wildart";

const TECH = new Set<Theme>(["orbit", "server", "arcade"]);
const CORNERS = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
] as const;
export const DECK_THICK = 0.5;

export function raft(theme: Theme, hl: number, hw: number) {
  const L = wildLook(theme);
  const g = group();
  if (TECH.has(theme)) {
    g.add(
      part(box(hl * 2, 0.24, hw * 2), L.deckEdge, 0, -0.14, 0),
      part(box(hl * 2 - 0.4, 0.1, hw * 2 - 0.4), L.deck, 0, -0.03, 0),
      part(box(hl * 1.3, 0.3, hw * 1.3), L.deckEdge, 0, -0.38, 0),
      lamp(box(hl * 0.9, 0.12, hw * 0.9), L.edge, 0, -0.55, 0),
    );
    for (let x = -hl + 0.8; x < hl - 0.3; x += 0.8) g.add(part(box(0.09, 0.12, hw * 2 - 0.4), L.deckLine, x, -0.03, 0));
    for (const [x, z] of CORNERS) g.add(lamp(box(0.28, 0.2, 0.28), L.edge, x * (hl - 0.22), 0, z * (hw - 0.22)));
    return fuse(g);
  }
  if (theme === "ice" || theme === "volcano") {
    const cold = theme === "ice";
    g.add(part(box(hl * 2, 0.5, hw * 2), L.deckEdge, 0, -0.27, 0), part(box(hl * 2 - 0.3, 0.1, hw * 2 - 0.3), L.deck, 0, -0.03, 0));
    for (const [x, z, long, yaw] of [
      [-hl * 0.35, -hw * 0.3, hl * 0.7, 0.5],
      [hl * 0.05, hw * 0.25, hl * 0.6, -0.8],
      [hl * 0.35, -hw * 0.1, hl * 0.6, -0.4],
    ]) {
      const crack = part(box(long, 0.12, 0.09), L.deckLine, x, -0.03, z);
      crack.rotation.y = yaw;
      g.add(crack);
    }
    if (!cold) g.add(lamp(box(hl * 1.7, 0.14, hw * 1.7), T.lava, 0, -0.56, 0));
    return fuse(g);
  }
  const n = Math.max(3, Math.round((hl * 2) / 0.6)),
    wide = (hl * 2) / n;
  for (let k = 0; k < n; k++)
    g.add(part(box(wide * 0.9, 0.16, hw * 2 - 0.1), k % 2 ? L.deck : L.deckLine, -hl + wide * (k + 0.5), -0.07 - (k % 2) * 0.02, 0));
  for (const s of [-1, 1]) {
    g.add(
      part(box(hl * 2 + 0.1, 0.24, 0.18), L.deckEdge, 0, -0.05, s * (hw - 0.05)),
      part(rod(0.34, 0.34, hl * 1.9, 8).rotateZ(Math.PI / 2), T.keg, 0, -0.5, s * hw * 0.55),
    );
  }
  for (const [x, z] of CORNERS)
    g.add(
      part(rod(0.1, 0.12, 0.6, 6), L.deckEdge, x * (hl - 0.1), 0.18, z * (hw - 0.05)),
      part(ball(0.13, 0), T.brass, x * (hl - 0.1), 0.52, z * (hw - 0.05)),
    );
  return fuse(g);
}

export function turntable(theme: Theme, r: number) {
  const L = wildLook(theme);
  const g = group(part(rod(r + 0.12, r, DECK_THICK, 28), L.deckEdge, 0, -DECK_THICK / 2 - 0.01, 0));
  for (let k = 0; k < 8; k++)
    g.add(part(new THREE.CylinderGeometry(r, r, 0.12, 4, 1, false, (k / 8) * Math.PI * 2, Math.PI / 4), T.wheel[k % 2], 0, -0.03, 0));
  g.add(part(rod(r * 0.22, r * 0.24, 0.16, 12), L.deckEdge, 0, 0, 0), part(rod(r * 0.12, r * 0.12, 0.2, 10), T.wheel[0], 0, 0.02, 0));
  return fuse(g);
}

function sheep(r: number) {
  const g = group();
  const wool = (x: number, y: number, z: number, s: number, tint = T.wool) => g.add(part(ball(s, 1), tint, x, y, z));
  wool(0, 0.85, 0, 0.62, T.woolShade);
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * Math.PI * 2;
    wool(Math.cos(a) * 0.62, 0.78 + (k % 2) * 0.12, Math.sin(a) * 0.44, 0.33, k % 2 ? T.wool : T.woolShade);
  }
  for (const [x, z] of [
    [0, 0],
    [0.35, 0.2],
    [-0.35, 0.18],
    [0.3, -0.22],
    [-0.35, -0.2],
  ])
    wool(x, 1.18, z, 0.36);
  g.add(
    part(ball(0.32, 1).scale(1.15, 0.95, 0.85), T.face, 1, 1.02, 0),
    part(ball(0.22, 1), T.wool, 0.86, 1.32, 0),
    part(ball(0.06, 0), T.white, 1.26, 1.12, 0.14),
    part(ball(0.06, 0), T.white, 1.26, 1.12, -0.14),
  );
  for (const z of [-1, 1]) g.add(part(ball(0.13, 0).scale(1, 0.6, 1.5), T.face, 0.92, 1.12, z * 0.34));
  for (const [x, z] of CORNERS) g.add(part(rod(0.1, 0.09, 0.5, 6), T.face, x * 0.4, 0.25, z * 0.26));
  g.scale.setScalar(r / 0.92);
  return fuse(g);
}
export const bigSheep = (p: Extract<Platform, { kind: "sheep" }>) => sheep(p.r);

function vehicle(tr: Traffic, tint: string) {
  const l = tr.half + tr.r,
    w = tr.r;
  const g = group();
  for (const x of [-l * 0.58, l * 0.56])
    for (const z of [-1, 1]) g.add(part(rod(0.3, 0.3, 0.22, 10).rotateX(Math.PI / 2), T.tyre, x, 0.3, z * (w - 0.1)));
  if (tr.skin === "bus") {
    g.add(
      part(box(l * 2, 1.5, w * 2 - 0.1), tint, 0, 1.05, 0),
      part(box(l * 2 - 0.5, 0.5, w * 2 - 0.04), T.glass, -0.05, 1.32, 0),
      part(box(0.1, 0.62, w * 1.6), T.glass, l, 1.28, 0),
      part(box(l * 1.4, 0.14, w * 1.2), T.white, 0, 1.86, 0),
    );
    for (let x = -l + 1; x < l - 0.4; x += 0.9) g.add(part(box(0.12, 0.52, w * 2 - 0.02), tint, x, 1.32, 0));
  } else
    g.add(
      part(box(l * 2, 0.46, w * 2 - 0.1), tint, 0, 0.52, 0),
      part(box(l * 1.05, 0.42, w * 1.7), T.glass, -l * 0.08, 0.92, 0),
      part(box(l * 0.8, 0.12, w * 1.66), tint, -l * 0.1, 1.16, 0),
      part(box(l * 0.14, 0.4, w * 1.74), tint, -l * 0.08, 0.92, 0),
    );
  for (const z of [-1, 1]) {
    g.add(lamp(box(0.1, 0.18, 0.26), T.light, l, 0.55, z * (w - 0.3)), lamp(box(0.1, 0.18, 0.26), T.brake, -l, 0.55, z * (w - 0.3)));
  }
  return fuse(g);
}

function person(seed: number) {
  const shirt = T.shirts[seed % T.shirts.length],
    skin = T.skins[seed % T.skins.length];
  const g = group(
    part(rod(0.2, 0.26, 0.6, 8), shirt, 0, 0.82, 0),
    part(ball(0.24, 1), skin, 0.02, 1.34, 0),
    part(ball(0.26, 1).scale(1, 0.75, 1), T.face, -0.05, 1.44, 0),
  );
  for (const z of [-1, 1]) {
    const leg = part(rod(0.1, 0.1, 0.56, 6), T.dark, z * 0.12, 0.28, z * 0.12);
    leg.rotation.z = z * 0.35;
    const arm = part(rod(0.07, 0.07, 0.5, 6), shirt, z * -0.1, 0.86, z * 0.3);
    arm.rotation.z = z * -0.5;
    g.add(leg, arm);
  }
  return fuse(g);
}

function penguin() {
  const g = group(
    part(ball(0.42, 1).scale(0.92, 1.3, 1), T.penguin, 0, 0.58, 0),
    part(ball(0.38, 1).scale(0.86, 1.25, 0.95), T.white, 0.15, 0.54, 0),
    part(ball(0.28, 1), T.penguin, 0.04, 1.12, 0),
    part(new THREE.ConeGeometry(0.1, 0.3, 5).rotateZ(-Math.PI / 2), T.beak, 0.38, 1.1, 0),
  );
  for (const z of [-1, 1]) {
    const wing = part(box(0.26, 0.6, 0.08), T.penguin, 0, 0.64, z * 0.45);
    wing.rotation.x = z * -0.35;
    g.add(wing, part(box(0.32, 0.08, 0.2), T.beak, 0.14, 0.04, z * 0.18), part(ball(0.06, 0), T.white, 0.26, 1.2, z * 0.12));
  }
  return fuse(g);
}

function ghost(tint: string) {
  const g = group(
    lamp(new THREE.SphereGeometry(0.68, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), tint, 0, 0.95, 0),
    lamp(rod(0.68, 0.68, 0.6, 12), tint, 0, 0.65, 0),
  );
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    g.add(lamp(new THREE.ConeGeometry(0.26, 0.36, 5).rotateX(Math.PI), tint, Math.cos(a) * 0.42, 0.22, Math.sin(a) * 0.42));
  }
  for (const z of [-1, 1])
    g.add(part(ball(0.2, 1).scale(0.6, 1.2, 1), T.white, 0.56, 1.02, z * 0.26), part(ball(0.11, 1), T.glass, 0.68, 1.02, z * 0.24));
  return fuse(g);
}

function packet(tr: Traffic) {
  const l = tr.half + tr.r;
  const g = group(lamp(box(l * 2, 0.8, tr.r * 2), T.packet, 0, 0.55, 0), part(box(l * 2 - 0.2, 0.04, tr.r * 2 - 0.2), T.white, 0, 0.97, 0));
  for (const s of [-1, 1]) {
    const fold = part(box(l * 1.08, 0.05, 0.12), T.signInk, (s * l) / 2, 1, -tr.r * 0.32);
    fold.rotation.y = s * Math.atan2(tr.r * 0.9, l);
    g.add(fold);
  }
  return fuse(g);
}

function log(tr: Traffic) {
  const { r } = tr;
  const g = group(part(rod(r, r, 2.1, 10).rotateX(Math.PI / 2), T.log));
  for (const z of [-1, 1])
    g.add(
      part(rod(r * 0.8, r * 0.8, 0.06, 10).rotateX(Math.PI / 2), T.logEnd, 0, 0, z * 1.05),
      part(rod(r * 1.05, r * 1.05, 0.16, 10).rotateX(Math.PI / 2), T.steelDark, 0, 0, z * 0.7),
    );
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2;
    const bark = part(box(0.12, 0.08, 1.8), T.logEnd, Math.cos(a) * r, Math.sin(a) * r, 0);
    bark.rotation.z = a - Math.PI / 2;
    g.add(bark);
  }
  return fuse(g);
}

function piston(tr: Traffic) {
  const l = tr.half + tr.r;
  const g = group(
    part(rod(0.24, 0.24, 6.4, 8).rotateZ(Math.PI / 2), T.steelDark, -l - 3, 0.62, 0),
    part(box(l * 2 - 0.8, 1.2, tr.r * 2), T.steel, -0.4, 0.62, 0),
  );
  for (let k = 0; k < 4; k++) g.add(part(box(0.82, 0.31, tr.r * 2 + 0.04), k % 2 ? T.dark : T.hazardStripe, l - 0.4, 0.17 + k * 0.3, 0));
  return fuse(g);
}

export function lookOfUser(tr: Traffic, theme: Theme, seed: number): { key: string; make: () => THREE.BufferGeometry } {
  const size = `${tr.r.toFixed(2)}:${tr.half.toFixed(2)}`;
  const of = (key: string, make: () => THREE.BufferGeometry) => ({ key: `${key}:${size}`, make });
  switch (tr.skin) {
    case "car": {
      const tint = T.cars[seed % T.cars.length];
      return of(`car${tint}`, () => vehicle(tr, tint));
    }
    case "bus":
      return of("bus", () => vehicle(tr, T.bus));
    case "piston":
      return of("piston", () => piston(tr));
    case "barrel":
      return of("barrel", () => log(tr));
    case "packet":
      return of("packet", () => packet(tr));
    case "sheep":
      return of("sheep", () => sheep(tr.r));
    case "ghost": {
      const tint = T.ghosts[seed % T.ghosts.length];
      return of(`ghost${tint}`, () => ghost(tint));
    }
    default:
      return theme === "ice" ? of("penguin", penguin) : of(`person${seed % 6}`, () => person(seed % 6));
  }
}

export function cannon(r: number) {
  const barrel = group(
    part(rod(0.62, 0.8, 2.5, 12), T.cannon, 0, 0.75, 0),
    part(rod(0.78, 0.78, 0.4, 12), T.brass, 0, 1.95, 0),
    part(rod(0.86, 0.86, 0.26, 12), T.brass, 0, 0.35, 0),
    part(rod(0.5, 0.5, 0.06, 12), T.dark, 0, 2.16, 0),
    part(ball(0.8, 1), T.cannon, 0, -0.45, 0),
  );
  barrel.rotation.z = -0.95;
  barrel.position.y = 0.85;
  const g = group(part(rod(r + 0.3, r + 0.5, 0.2, 18), T.brass, 0, 0.1, 0), barrel);
  for (const z of [-1, 1])
    g.add(
      part(rod(0.6, 0.6, 0.24, 12).rotateX(Math.PI / 2), T.keg, 0.1, 0.62, z * 0.92),
      part(rod(0.18, 0.18, 0.34, 8).rotateX(Math.PI / 2), T.brass, 0.1, 0.62, z * 0.92),
    );
  return fuse(g);
}

export function keg() {
  const g = group(part(rod(0.44, 0.44, 0.96, 10), T.keg, 0, 0.5, 0), part(rod(0.54, 0.54, 0.44, 10), T.keg, 0, 0.5, 0));
  for (const y of [0.2, 0.8]) g.add(part(rod(0.53, 0.53, 0.12, 10), T.kegHoop, 0, y, 0));
  g.add(part(rod(0.38, 0.38, 0.04, 10), T.kegDark, 0, 1, 0));
  const fuseCord = part(rod(0.05, 0.05, 0.45, 5), T.woolShade, 0.1, 1.18, 0);
  fuseCord.rotation.z = -0.5;
  g.add(fuseCord);
  return fuse(g);
}

export function scorch() {
  const g = group();
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * Math.PI * 2;
    g.add(
      part(new THREE.CircleGeometry(0.55 + (k % 3) * 0.12, 8).rotateX(-Math.PI / 2), T.scorch, Math.cos(a) * 0.55, 0.05, Math.sin(a) * 0.5),
    );
  }
  return fuse(g);
}

export function wreck(seed: number, size: number) {
  const r = rng(seed);
  const g = group();
  for (let k = 0; k < 9; k++) {
    const slab = part(
      box(0.5 + r() * 0.6, 0.16, 0.26),
      k % 2 ? T.steelDark : T.log,
      (r() - 0.5) * 2.4 * size,
      0.1 + r() * 0.2,
      (r() - 0.5) * 2.4 * size,
    );
    slab.rotation.set(r() * 0.5, r() * 6, r() * 0.5);
    g.add(slab);
  }
  return fuse(g);
}

export function stump() {
  return fuse(
    group(
      part(rod(0.52, 0.66, 0.42, 9), T.stumpRing, 0, 0.18, 0),
      part(rod(0.42, 0.42, 0.04, 9), T.stump, 0, 0.4, 0),
      part(rod(0.2, 0.2, 0.05, 9), T.stumpRing, 0, 0.41, 0),
    ),
  );
}

export function planet(look: number, ringed: boolean) {
  const [light, dark] = T.planets[look];
  const g = new THREE.IcosahedronGeometry(1, 3);
  const at = g.getAttribute("position"),
    tint = new Float32Array(at.count * 3);
  const a = new THREE.Color(light),
    b = new THREE.Color(dark);
  for (let i = 0; i < at.count; i += 3) {
    const y = (at.getY(i) + at.getY(i + 1) + at.getY(i + 2)) / 3,
      x = (at.getX(i) + at.getX(i + 1) + at.getX(i + 2)) / 3;
    const band = Math.sin(y * 7 + Math.sin(x * 4) * 0.7) > 0.25;
    for (let k = 0; k < 3; k++) tint.set((band ? b : a).toArray(), (i + k) * 3);
  }
  const body = fuse(group(new THREE.Mesh(g, part(g, light).material)));
  body.setAttribute("color", new THREE.BufferAttribute(tint, 3));
  if (!ringed) return body;
  const hoop = part(new THREE.RingGeometry(1.35, 1.85, 26).rotateX(-Math.PI / 2), light);
  hoop.rotation.set(0.35, 0, 0.3);
  const ring = fuse(group(hoop));
  const both = new THREE.BufferGeometry();
  for (const name of ["position", "normal", "color"]) {
    const p = body.getAttribute(name).array,
      q = ring.getAttribute(name).array;
    const all = new Float32Array(p.length + q.length);
    all.set(p);
    all.set(q, p.length);
    both.setAttribute(name, new THREE.BufferAttribute(all, 3));
  }
  return both;
}

export function puff(low: string, high: string, seed: number) {
  const r = rng(seed * 77 + 3);
  const g = group(part(ball(0.72, 1).scale(1, 0.62, 1), low, 0, 0.42, 0));
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + r() * 0.5,
      s = 0.42 + r() * 0.14;
    g.add(part(ball(s, 1).scale(1, 0.72, 1), low, Math.cos(a) * 0.6, 0.3 + r() * 0.1, Math.sin(a) * 0.6));
  }
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + r();
    g.add(part(ball(0.34 + r() * 0.12, 1).scale(1, 0.75, 1), high, Math.cos(a) * 0.32, 0.72 + r() * 0.14, Math.sin(a) * 0.32));
  }
  return fuse(g);
}

export type Beast = { body: THREE.Group; limbs: THREE.Object3D[] };
export function bigfoot(solid: (g: THREE.BufferGeometry) => THREE.Mesh): Beast {
  const limb = (x: number, y: number, z: number, long: number, thick: number, end: string) => {
    const m = solid(
      fuse(
        group(
          part(rod(thick, thick * 0.85, long, 7), T.fur, 0, -long / 2, 0),
          part(ball(thick * 1.25, 1).scale(1.4, 0.7, 1), end, thick * 0.4, -long, 0),
        ),
      ),
    );
    m.position.set(x, y, z);
    return m;
  };
  const torso = group(
    part(ball(0.95, 1).scale(0.85, 1.15, 1.15), T.fur, 0, 2, 0),
    part(ball(0.62, 1).scale(0.6, 1.1, 1), T.furLight, 0.42, 1.95, 0),
    part(ball(0.6, 1), T.fur, 0.12, 3.15, 0),
    part(ball(0.42, 1).scale(0.6, 0.95, 1), T.furFace, 0.46, 3.1, 0),
    part(box(0.3, 0.12, 0.7), T.fur, 0.5, 3.4, 0),
  );
  for (const z of [-1, 1]) torso.add(part(ball(0.09, 0), T.dark, 0.72, 3.18, z * 0.17));
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2;
    const tuft = part(
      new THREE.ConeGeometry(0.2, 0.55, 4).rotateX(Math.PI),
      k % 2 ? T.fur : T.furLight,
      Math.cos(a) * 0.62,
      1.2,
      Math.sin(a) * 0.85,
    );
    torso.add(tuft);
  }
  const limbs = [
    limb(0, 1.2, -0.45, 1.05, 0.34, T.furFace),
    limb(0, 1.2, 0.45, 1.05, 0.34, T.furFace),
    limb(0.05, 2.6, -1.1, 1.5, 0.26, T.furFace),
    limb(0.05, 2.6, 1.1, 1.5, 0.26, T.furFace),
  ];
  return { body: group(solid(fuse(torso)), ...limbs), limbs };
}

export const streetLight = () =>
  fuse(
    group(
      part(rod(0.09, 0.12, 2.4, 6), T.pole, 0, 1.2, 0),
      part(box(0.44, 1.4, 0.44), T.pole, 0, 2.7, 0),
      part(rod(0.3, 0.36, 0.16, 8), T.pole, 0, 0.08, 0),
    ),
  );

export function lily(theme: Theme, bloom: boolean) {
  if (theme === "ice") {
    const L = wildLook(theme);
    return fuse(group(part(rod(1, 1.08, 0.34, 7), L.deckEdge, 0, 0, 0), part(rod(0.94, 0.98, 0.12, 7), T.white, 0, 0.16, 0)));
  }
  const g = group(part(new THREE.CylinderGeometry(1, 1, 0.08, 10, 1, false, 0, 5.5), T.lilyPad));
  if (bloom)
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      const petal = part(new THREE.ConeGeometry(0.2, 0.62, 4), T.lilyFlower, Math.cos(a) * 0.2, 0.3, Math.sin(a) * 0.2);
      petal.rotation.set(Math.sin(a) * 0.6, 0, -Math.cos(a) * 0.6);
      g.add(petal);
    }
  return fuse(g);
}

export function conifer(low: string, high: string) {
  const g = group(part(rod(0.16, 0.2, 0.3, 5), T.log, 0, 0.1, 0));
  for (let k = 0; k < 3; k++) {
    const cone = part(new THREE.ConeGeometry(1 - k * 0.27, 0.46, 6), k % 2 ? high : low, 0, 0.36 + k * 0.23, 0);
    cone.rotation.y = k * 0.5;
    g.add(cone);
  }
  return fuse(g);
}
export function roundTree(low: string, high: string) {
  return fuse(
    group(
      part(rod(0.14, 0.2, 0.5, 5), T.log, 0, 0.2, 0),
      part(ball(0.8, 1).scale(1, 0.42, 1), low, 0, 0.56, 0),
      part(ball(0.55, 1).scale(1, 0.42, 1), high, -0.15, 0.8, 0.1),
    ),
  );
}

export const placeOf = (p: Vec, q: Vec, k: number): Vec => ({ x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k });
