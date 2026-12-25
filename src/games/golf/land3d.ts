import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import {
  CUP_R,
  groundAt,
  inPoly,
  rng,
  type Block,
  type Course,
  type Prop,
  type Theme,
  type Vec,
  type World,
} from "../../../convex/golf/engine";
import { BAYER, color, ditherLights, NOISE, sway, toneRamp, toon, unlit } from "@/pixel3d";
import { LOOKS, PLAIN, type CoursePalette, type Look } from "./palette";
import { gapTo, type Terrain } from "./terrain";
import { allCups, groundArt, waterArt } from "./toy";

const RAIL_SCALE = 1.15;
export const RAIL_H = 0.6 * RAIL_SCALE;
const SEA_DROP = 0.8;
const GROUND_TONES = toneRamp([70, 110, 158, 206, 255]);
const CONTOUR = 0.4;
const UP = new THREE.Vector3(0, 1, 0);

export const lookOf = (theme: Theme): Look => (theme === "ice" ? LOOKS.ice : theme === "desert" ? LOOKS.desert : LOOKS.grass);
const paintOf = (theme: Theme) => lookOf(theme).course;

type P3 = [number, number, number];
class Soup {
  private at: number[] = [];
  private tint: number[] = [];
  tri(a: P3, b: P3, c: P3, ca: THREE.Color, cb = ca, cc = ca) {
    this.at.push(...a, ...b, ...c);
    for (const q of [ca, cb, cc]) this.tint.push(q.r, q.g, q.b);
  }
  quad(a: P3, b: P3, c: P3, d: P3, near: THREE.Color, far = near) {
    this.tri(a, b, c, near, near, far);
    this.tri(a, c, d, near, far, far);
  }
  mesh(mat: THREE.Material) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.at, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.tint, 3));
    g.computeVertexNormals();
    return new THREE.Mesh(g, mat);
  }
}

function walk(pts: Vec[], closed: boolean, gap: number): Vec[] {
  const out: Vec[] = [];
  const n = pts.length - (closed ? 0 : 1);
  for (let i = 0; i < n; i++) {
    const a = pts[i],
      b = pts[(i + 1) % pts.length];
    const steps = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / gap));
    for (let k = 0; k < steps; k++) out.push({ x: a.x + ((b.x - a.x) * k) / steps, y: a.y + ((b.y - a.y) * k) / steps });
  }
  if (!closed) out.push(pts[pts.length - 1]);
  return out.filter((p, i) => i === 0 || Math.hypot(p.x - out[i - 1].x, p.y - out[i - 1].y) > 1e-4);
}

function sides(pts: Vec[], closed: boolean): Vec[] {
  const n = pts.length;
  const away = (i: number) => {
    const a = pts[closed ? (i + n) % n : Math.max(0, i)],
      b = pts[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    return l ? { x: (b.y - a.y) / l, y: -(b.x - a.x) / l } : null;
  };
  return pts.map((_, i) => {
    const p = away(i - 1) ?? away(i)!,
      q = away(i) ?? p;
    const x = p.x + q.x,
      y = p.y + q.y,
      l = Math.hypot(x, y) || 1;
    const miter = Math.min(1.4, 1 / Math.max(0.3, (p.x * x + p.y * y) / l));
    return { x: (x / l) * miter, y: (y / l) * miter };
  });
}

const area = (poly: Vec[]) =>
  poly.reduce((s, p, i) => s + p.x * poly[(i + 1) % poly.length].y - poly[(i + 1) % poly.length].x * p.y, 0) / 2;

export function rail(
  soup: Soup,
  land: Terrain,
  pts: Vec[],
  closed: boolean,
  half: number,
  tall: number,
  colors: { rail: string; railLine: string },
) {
  const line = walk(pts, closed, 0.8);
  const off = sides(line, closed);
  const top = color(colors.rail),
    side = color(colors.railLine);
  const spots = line.map((p, i) => {
    const h = land.at(p.x, p.y);
    const l: Vec = { x: p.x + off[i].x * half, y: p.y + off[i].y * half },
      r: Vec = { x: p.x - off[i].x * half, y: p.y - off[i].y * half };
    return { l, r, h };
  });
  const n = spots.length;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = spots[i],
      b = spots[(i + 1) % n];
    const at = (p: Vec, y: number): P3 => [p.x, y, p.y];
    soup.quad(at(a.l, a.h + tall), at(a.r, a.h + tall), at(b.r, b.h + tall), at(b.l, b.h + tall), top);
    soup.quad(at(a.l, a.h - 0.4), at(a.l, a.h + tall), at(b.l, b.h + tall), at(b.l, b.h - 0.4), side);
    soup.quad(at(a.r, a.h + tall), at(a.r, a.h - 0.4), at(b.r, b.h - 0.4), at(b.r, b.h + tall), side);
  }
  if (closed || n < 2) return;
  for (const [end, flip] of [
    [spots[0], 1],
    [spots[n - 1], -1],
  ] as const) {
    const { l, r, h } = end;
    const a: P3 = [l.x, h + tall, l.y],
      b: P3 = [l.x, h - 0.4, l.y],
      c: P3 = [r.x, h - 0.4, r.y],
      d: P3 = [r.x, h + tall, r.y];
    if (flip > 0) soup.quad(d, c, b, a, side);
    else soup.quad(a, b, c, d, side);
  }
}

function drop(
  soup: Soup,
  land: Terrain,
  poly: Vec[],
  levels: { out: number; down: number; tint: THREE.Color; rough: number }[],
  seed: number,
  floor?: number,
) {
  const line = walk(poly, true, 0.9);
  const outward = area(poly) > 0 ? 1 : -1;
  const off = sides(line, true);
  const r = rng(seed);
  const rings = [{ out: -0.12, down: 0, tint: levels[0].tint, rough: 0 }, ...levels].map((lv, k) =>
    line.map((p, i): P3 => {
      const out = (lv.out + (r() - 0.5) * lv.rough) * outward;
      const h = land.at(p.x, p.y);
      const y = k === 0 ? h - 0.03 : floor === undefined ? h - lv.down - r() * lv.rough * 0.5 : Math.min(h, floor - lv.down);
      return [p.x + off[i].x * out, y, p.y + off[i].y * out];
    }),
  );
  for (let k = 0; k + 1 < rings.length; k++)
    for (let i = 0; i < line.length; i++) {
      const j = (i + 1) % line.length;
      const tint = levels[k].tint.clone().multiplyScalar(0.88 + r() * 0.24);
      const far = levels[k].tint.clone().lerp(levels[Math.min(levels.length - 1, k + 1)].tint, 0.4);
      if (outward > 0) soup.quad(rings[k][i], rings[k][j], rings[k + 1][j], rings[k + 1][i], tint, far);
      else soup.quad(rings[k][j], rings[k][i], rings[k + 1][i], rings[k + 1][j], tint, far);
    }
}

function groundMesh(c: Course, land: Terrain, res: number, time: { value: number }) {
  const { cols, rows, step, x0, y0, heights } = land;
  const at: number[] = [],
    uv: number[] = [],
    index: number[] = [];
  const { canvas, view } = groundArt(c, res, paintOf);
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const x = x0 + i * step,
        y = y0 + j * step;
      at.push(x, heights[j * cols + i], y);
      uv.push((x - view.x0) / (view.x1 - view.x0), 1 - (y - view.y0) / (view.y1 - view.y0));
    }
  const near = (i: number, j: number) => {
    for (let b = -1; b <= 2; b++)
      for (let a = -1; a <= 2; a++) {
        const p = i + a,
          q = j + b;
        if (p >= 0 && q >= 0 && p < cols && q < rows && land.land[q * cols + p]) return true;
      }
    return false;
  };
  for (let j = 0; j + 1 < rows; j++)
    for (let i = 0; i + 1 < cols; i++) {
      if (!near(i, j)) continue;
      const k = j * cols + i;
      index.push(k, k + cols, k + 1, k + 1, k + cols, k + cols + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.magFilter = THREE.NearestFilter;
  const mat = new THREE.MeshToonMaterial({ map, gradientMap: GROUND_TONES, alphaTest: 0.5 });
  mat.onBeforeCompile = (shader) => {
    ditherLights(shader);
    shader.uniforms.time = time;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vSpot;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSpot = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vSpot;\nuniform float time;\n${NOISE}`)
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        float rise = vSpot.y / ${CONTOUR.toFixed(2)};
        float climb = fwidth(rise);
        float level = abs(fract(rise - 0.5) - 0.5);
        diffuseColor.rgb *= 1.0 - 0.3 * step(0.02, climb) * step(level, climb * 0.55);
        float cloud = noise(vSpot.xz * 0.085 + vec2(time * 0.05, time * 0.03)) * 0.7 + noise(vSpot.xz * 0.2 + time * 0.04) * 0.3;
        diffuseColor.rgb *= 1.0 - 0.13 * step(0.6 + 0.05 * bayer4(gl_FragCoord.xy), cloud);`,
      );
  };
  const mesh = new THREE.Mesh(g, mat);
  mesh.receiveShadow = true;
  return mesh;
}

const WATER = {
  vertexShader: `
    varying vec2 vSpot;
    void main() {
      vec4 w = modelMatrix * vec4(position, 1.0);
      vSpot = w.xz;
      gl_Position = projectionMatrix * viewMatrix * w;
    }`,
  fragmentShader: `
    ${NOISE}
    uniform sampler2D map;
    uniform vec4 frame;
    uniform float time;
    uniform vec3 glint;
    varying vec2 vSpot;
    void main() {
      vec2 p = vSpot + 0.16 * vec2(sin(vSpot.y * 1.7 + time * 1.1), cos(vSpot.x * 1.5 + time * 0.9));
      vec2 uv = vec2((p.x - frame.x) / frame.z, 1.0 - (p.y - frame.y) / frame.w);
      vec3 c = texture2D(map, clamp(uv, 0.002, 0.998)).rgb;
      float swell = noise(vSpot * vec2(0.55, 1.5) + vec2(time * 0.35, time * 0.12)) * noise(vSpot * vec2(0.8, 2.1) - vec2(time * 0.28, 0.0) + 9.0);
      c = mix(c, glint, 0.55 * step(0.42, swell) + 0.45 * step(0.55, swell));
      gl_FragColor = vec4(c, 1.0);
    }`,
};

function waterOf(c: Course, land: Terrain, time: { value: number }, sea: number | null) {
  const group = new THREE.Group();
  const ponds = c.zones.filter((z) => z.kind === "water");
  if (!ponds.length && sea === null) return group;
  const { canvas, view } = waterArt(c, 6, paintOf);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      map: { value: map },
      frame: { value: new THREE.Vector4(view.x0, view.y0, view.x1 - view.x0, view.y1 - view.y0) },
      time,
      glint: { value: color(lookOf(c.theme).course.waterLight) },
    },
    ...WATER,
  });
  if (sea !== null) {
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(c.w + 240, c.h + 240).rotateX(-Math.PI / 2), mat);
    plane.position.set(c.w / 2, sea, c.h / 2);
    group.add(plane);
  }
  for (const z of ponds) {
    const lowest = Math.min(...walk(z.poly, true, 1).map((p) => land.at(p.x, p.y)));
    const shape = new THREE.Shape(z.poly.map((p) => new THREE.Vector2(p.x, -p.y)));
    const pond = new THREE.Mesh(new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2), mat);
    pond.position.y = lowest - 0.42;
    group.add(pond);
  }
  return group;
}

const CLOUDS = {
  vertexShader: WATER.vertexShader,
  fragmentShader: `
    ${BAYER}
    ${NOISE}
    uniform float time;
    uniform vec3 tint;
    uniform float thick;
    varying vec2 vSpot;
    void main() {
      vec2 p = vSpot * 0.09;
      vec2 q = vec2(fbm(p + vec2(time * 0.012, 0.0)), fbm(p + 5.2));
      float n = fbm(p + q * 1.3 + vec2(time * 0.02, time * 0.006));
      float a = smoothstep(0.42, 0.85, n) * thick;
      a = floor(a * 7.0 + bayer4(gl_FragCoord.xy)) / 7.0;
      gl_FragColor = vec4(tint, a);
      #include <colorspace_fragment>
    }`,
};

function clouds(c: Course, time: { value: number }, look: Look) {
  const group = new THREE.Group();
  for (const [depth, thick] of [
    [-5.5, 0.55],
    [-9, 0.4],
  ]) {
    const mat = new THREE.ShaderMaterial({
      uniforms: { time, tint: { value: color(look.cloud) }, thick: { value: thick } },
      ...CLOUDS,
      transparent: true,
      depthWrite: false,
    });
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(c.w + 240, c.h + 240).rotateX(-Math.PI / 2), mat);
    plane.position.set(c.w / 2, depth, c.h / 2);
    group.add(plane);
  }
  return group;
}

const painted = () => {
  const m = toon(PLAIN.white, { vertexColors: true, side: THREE.DoubleSide });
  m.shadowSide = THREE.DoubleSide;
  return m;
};

export function landscape(c: Course, world: World, land: Terrain, time: { value: number }) {
  const look = lookOf(c.theme);
  const at = (p: Vec) => paintOf((c.areas ?? []).find((a) => inPoly(p, a.poly))?.theme ?? c.theme);
  const group = new THREE.Group();
  const long = Math.max(c.w, c.h);
  group.add(groundMesh(c, land, long > 70 ? 12 : 18, time));

  const shore = c.greens.flatMap((g) => walk(g.poly, true, 1).map((p) => land.at(p.x, p.y)));
  const sea = c.off === "water" ? Math.min(...shore, 0) - SEA_DROP : null;
  group.add(waterOf(c, land, time, sea));
  if (sea === null) group.add(clouds(c, time, look));

  const cliffs = new Soup();
  const [earth, rock, deep] = look.cliffs.map(color);
  const dark = color(look.void);
  c.greens.forEach((g, i) => {
    const hole = c.greens.some((o, k) => k !== i && inPoly(g.poly[0], o.poly));
    if (hole)
      drop(
        cliffs,
        land,
        g.poly,
        [
          { out: 0, down: 0.8, tint: earth, rough: 0 },
          { out: 0, down: 2.4, tint: rock, rough: 0 },
          { out: 0, down: 5, tint: dark, rough: 0 },
        ],
        i + 3,
      );
    else if (sea !== null)
      drop(
        cliffs,
        land,
        g.poly,
        [
          { out: 0.5, down: -0.25, tint: color(look.course.sand), rough: 0.1 },
          { out: 1.3, down: 0.05, tint: color(look.course.sand), rough: 0.3 },
          { out: 2, down: 1, tint: rock, rough: 0 },
        ],
        i + 3,
        sea,
      );
    else
      drop(
        cliffs,
        land,
        g.poly,
        [
          { out: 0.75, down: 0.25, tint: color(look.tuft), rough: 0.25 },
          { out: 0.8, down: 1.1, tint: earth, rough: 0.4 },
          { out: 0.3, down: 2.6, tint: rock, rough: 0.6 },
          { out: -0.6, down: 4.8, tint: deep, rough: 0.8 },
          { out: -1.6, down: 7.5, tint: dark, rough: 0.8 },
        ],
        i + 3,
      );
  });
  for (const z of c.zones)
    if (z.kind === "water") drop(cliffs, land, z.poly, [{ out: 0, down: 1.6, tint: earth, rough: 0 }], 5);
    else if (z.kind === "void" || z.kind === "lava")
      drop(
        cliffs,
        land,
        z.poly,
        [
          { out: 0, down: 0.7, tint: earth, rough: 0 },
          { out: 0, down: 2.2, tint: rock, rough: 0 },
          { out: 0, down: 4.8, tint: deep, rough: 0 },
          { out: 0, down: 8, tint: dark, rough: 0 },
        ],
        7,
      );
  group.add(cliffs.mesh(painted()));

  const rails = new Soup();
  for (const g of c.greens) if (g.rim !== false) rail(rails, land, g.poly, true, 0.3, RAIL_H, look.course);
  for (const w of c.walls) rail(rails, land, w.pts, !!w.closed, Math.max(0.5, w.w) / 2, Math.min(1.6, w.h) * RAIL_SCALE, at(w.pts[0]));
  const railing = rails.mesh(painted());
  railing.castShadow = railing.receiveShadow = true;
  group.add(railing);

  const cupWall = unlit(look.course.cup, { side: THREE.DoubleSide });
  for (const k of allCups(c)) {
    const well = new THREE.Mesh(new THREE.CylinderGeometry(CUP_R + 0.02, CUP_R + 0.02, 1.2, 20, 1, true), cupWall);
    const base = new THREE.Mesh(new THREE.CircleGeometry(CUP_R, 20).rotateX(-Math.PI / 2), cupWall);
    well.position.set(k.x, land.at(k.x, k.y) - 0.6, k.y);
    base.position.set(k.x, land.at(k.x, k.y) - 1.1, k.y);
    group.add(well, base);
  }

  for (const p of c.props) {
    const made = propOf(p, at(p.at));
    made.position.set(p.at.x, land.at(p.at.x, p.at.y), p.at.y);
    group.add(shadowed(made));
  }
  for (const b of c.blocks) group.add(shadowed(blockOf(b, land, at(b.poly[0]))));
  group.add(...growth(c, world, land, time, look));
  if (sea === null) group.add(...islets(c, look));
  return { group, sea };
}

const shadowed = <T extends THREE.Object3D>(o: T): T => {
  o.traverse((m) => {
    if (m instanceof THREE.Mesh) m.castShadow = m.receiveShadow = true;
  });
  return o;
};

const mats = new Map<string, THREE.MeshToonMaterial>();
export const matte = (c: string) => {
  let m = mats.get(c);
  if (!m) mats.set(c, (m = toon(c)));
  return m;
};
export const part = (geo: THREE.BufferGeometry, tint: string, x = 0, y = 0, z = 0) => {
  const m = new THREE.Mesh(geo, matte(tint));
  m.position.set(x, y, z);
  return m;
};
const ball = (r: number, detail = 1) => new THREE.IcosahedronGeometry(r, detail);
const rod = (r0: number, r1: number, h: number, n = 8) => new THREE.CylinderGeometry(r0, r1, h, n);

function boulder(r: number, seed: number) {
  const g = ball(r, 1);
  const pos = g.getAttribute("position");
  const kept = new Map<string, number>();
  const rand = rng(seed);
  for (let i = 0; i < pos.count; i++) {
    const key = [pos.getX(i), pos.getY(i), pos.getZ(i)].map((q) => q.toFixed(3)).join();
    const k = kept.get(key) ?? 0.8 + rand() * 0.3;
    kept.set(key, k);
    pos.setXYZ(i, pos.getX(i) * k, pos.getY(i) * k, pos.getZ(i) * k);
  }
  g.computeVertexNormals();
  return g;
}

function propOf(p: Prop, C: CoursePalette) {
  const g = new THREE.Group();
  const { r } = p,
    seed = p.seed ?? 1,
    rand = rng(seed);
  const turn = rand() * Math.PI * 2;
  switch (p.kind) {
    case "rock":
    case "asteroid":
    case "crystal":
    case "skull": {
      const big = part(boulder(r * 1.05, seed), C.rock, 0, r * 0.42, 0);
      big.scale.y = 0.95;
      const cap = part(boulder(r * 0.72, seed + 1), C.rockLight, -r * 0.12, r * 0.85, -r * 0.1);
      cap.scale.y = 0.75;
      g.add(big, cap);
      break;
    }
    case "cactus": {
      const w = r * 0.42,
        h = 1.5 + r * 1.1;
      g.add(
        part(rod(r * 0.95, r * 1.05, 0.22, 10), C.sand, 0, 0.08, 0),
        part(rod(w * 0.85, w, h), C.bush, 0, h / 2, 0),
        part(ball(w * 0.86), C.bushLight, 0, h, 0),
      );
      for (const [side, up] of [
        [1, 0.42],
        [-1, 0.6],
      ]) {
        g.add(
          part(rod(w * 0.5, w * 0.5, r * 0.75).rotateZ(Math.PI / 2), C.bush, side * r * 0.6, h * up, 0),
          part(rod(w * 0.45, w * 0.5, h * 0.36), C.bush, side * r * 0.9, h * (up + 0.17), 0),
          part(ball(w * 0.46), C.bushLight, side * r * 0.9, h * (up + 0.35), 0),
        );
      }
      break;
    }
    case "snowman": {
      const hat = r * 0.36;
      g.add(
        part(ball(r * 1.02, 2), C.bush, 0, r * 0.7, 0),
        part(ball(r * 0.68, 2), C.bush, 0, r * 1.85, 0),
        part(rod(r * 0.6, r * 0.66, r * 0.2, 12), C.bumper, 0, r * 1.42, 0),
        part(new THREE.ConeGeometry(r * 0.12, r * 0.6, 6).rotateX(Math.PI / 2), PLAIN.carrot, 0, r * 1.9, r * 0.85),
        part(ball(r * 0.1, 0), PLAIN.coal, r * 0.25, r * 2.08, r * 0.6),
        part(ball(r * 0.1, 0), PLAIN.coal, -r * 0.25, r * 2.08, r * 0.6),
        part(rod(hat * 1.7, hat * 1.7, r * 0.1, 12), PLAIN.coal, 0, r * 2.42, 0),
        part(rod(hat, hat, r * 0.55, 12), PLAIN.coal, 0, r * 2.68, 0),
      );
      break;
    }
    case "tree":
    case "cherry":
    case "maple":
    case "palm": {
      const h = Math.max(1.4, p.h * 0.6);
      const crown = p.kind === "cherry" ? LOOKS.grass.bloom : p.kind === "maple" ? C.pad : C.bush;
      g.add(
        part(rod(0.16, 0.24, h), PLAIN.trunk, 0, h / 2, 0),
        part(ball(r), crown, 0, h + r * 0.5, 0),
        part(ball(r * 0.7), C.bushLight, -r * 0.3, h + r * 1.1, r * 0.1),
      );
      break;
    }
    case "pine":
      g.add(part(rod(0.14, 0.2, 0.8), PLAIN.trunk, 0, 0.4, 0));
      for (let k = 0; k < 3; k++)
        g.add(part(new THREE.ConeGeometry(r * (1 - k * 0.24), r * 1.2, 8), k % 2 ? C.bushLight : C.bush, 0, 1.1 + k * r * 0.7, 0));
      break;
    case "lamp":
    case "lantern":
    case "beacon":
      g.add(part(rod(0.1, 0.14, p.h), C.woodLine, 0, p.h / 2, 0), part(ball(Math.max(0.25, r * 0.5)), C.box, 0, p.h, 0));
      break;
    default:
      g.add(part(ball(r * 0.95), C.bush, 0, r * 0.5, 0));
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2 + rand() * 1.2;
        g.add(
          part(
            ball(r * (0.4 + rand() * 0.16)),
            k % 2 ? C.bushLight : C.bush,
            Math.cos(a) * r * 0.5,
            r * (0.75 + rand() * 0.35),
            Math.sin(a) * r * 0.5,
          ),
        );
      }
  }
  g.rotation.y = p.kind === "snowman" ? 0 : turn;
  return g;
}

function blockOf(b: Block, land: Terrain, C: CoursePalette) {
  const tall = Math.min(b.h, 3);
  const shape = new THREE.Shape(b.poly.map((p) => new THREE.Vector2(p.x, -p.y)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: tall, bevelEnabled: false }).rotateX(-Math.PI / 2);
  const wood = b.style === "crate" || b.style === "cabin" || b.style === "mill" || b.style === "roof";
  return part(g, wood ? C.wood : C.rock, 0, land.at(b.poly[0].x, b.poly[0].y) + (b.roof ? 1.4 : 0), 0);
}

function blades(n: number, h: number) {
  return mergeGeometries(
    Array.from({ length: n }, (_, k) => {
      const a = (k / n) * Math.PI * 2;
      const g = new THREE.ConeGeometry(0.09, h * (0.7 + (k % 2) * 0.4), 3);
      g.translate(0, h * 0.4, 0);
      g.rotateZ(0.35);
      g.rotateY(a);
      g.translate(Math.cos(a) * 0.08, 0, -Math.sin(a) * 0.08);
      return g;
    }),
  );
}

function scatter(
  geo: THREE.BufferGeometry,
  tint: string,
  spots: { x: number; y: number; h: number; s: number; a: number }[],
  time: { value: number } | null,
) {
  const mat = toon(tint);
  if (time)
    mat.onBeforeCompile = (shader) => {
      ditherLights(shader);
      sway(shader, time);
    };
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, spots.length));
  mesh.count = spots.length;
  const m = new THREE.Matrix4(),
    q = new THREE.Quaternion();
  spots.forEach((p, i) => {
    m.compose(new THREE.Vector3(p.x, p.h, p.y), q.setFromAxisAngle(UP, p.a), new THREE.Vector3(p.s, p.s, p.s));
    mesh.setMatrixAt(i, m);
  });
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return mesh;
}

const MOST_TUFTS = 900;
function growth(c: Course, world: World, land: Terrain, time: { value: number }, look: Look) {
  const r = rng(Math.round(c.w * 131 + c.h * 17 + c.cup.x * 7));
  const tufts: { x: number; y: number; h: number; s: number; a: number }[] = [];
  const blooms: typeof tufts = [];
  const add = (p: Vec, h: number) => {
    const spot = { ...p, h, s: 0.7 + r() * 0.7, a: r() * 6.28 };
    if (r() < 0.12) blooms.push({ ...spot, h: h + 0.22, s: 0.6 + r() * 0.5 });
    else tufts.push(spot);
  };
  if (c.surface === "rough" || c.surface === "snow") {
    const tries = Math.min(MOST_TUFTS, Math.round(c.w * c.h * (c.theme === "ice" ? 0.05 : 0.22)));
    for (let i = 0; i < tries; i++) {
      const patch = { x: r() * c.w, y: r() * c.h };
      for (let k = 0; k < 3 && tufts.length < MOST_TUFTS; k++) {
        const p = { x: patch.x + (r() - 0.5) * 1.6, y: patch.y + (r() - 0.5) * 1.6 };
        const g = groundAt(world, p);
        if (g === "rough" || (c.theme === "ice" && g === "snow")) add(p, land.at(p.x, p.y));
      }
    }
  }
  for (const g of c.greens) {
    if (g.rim === false || c.greens.some((o) => o !== g && inPoly(g.poly[0], o.poly))) continue;
    const line = walk(g.poly, true, 0.7);
    const off = sides(line, true),
      out = area(g.poly) > 0 ? 1 : -1;
    line.forEach((p, i) => {
      if (r() < 0.45) return;
      const k = (0.5 + r() * 0.25) * out;
      add({ x: p.x + off[i].x * k, y: p.y + off[i].y * k }, land.at(p.x, p.y) - 0.2);
    });
  }
  const icy = c.theme === "ice";
  const leaf = icy ? new THREE.OctahedronGeometry(0.16, 0).scale(0.7, 1.6, 0.7) : blades(5, 0.5);
  const half = tufts.length >> 1;
  return [
    scatter(leaf, look.tuft, tufts.slice(0, half), icy ? null : time),
    scatter(leaf, look.tuftAlt, tufts.slice(half), icy ? null : time),
    scatter(new THREE.OctahedronGeometry(0.13, 0), look.bloom, blooms.slice(0, blooms.length >> 1), null),
    scatter(new THREE.OctahedronGeometry(0.13, 0), look.bloomAlt, blooms.slice(blooms.length >> 1), null),
  ];
}

function islets(c: Course, look: Look) {
  const r = rng(Math.round(c.cup.x * 91 + c.tee.y * 13));
  const out: THREE.Object3D[] = [];
  const want = Math.round((c.w + c.h) / 7);
  for (let i = 0; i < want * 6 && out.length < want; i++) {
    const p = { x: -9 + r() * (c.w + 18), y: -9 + r() * (c.h + 18) };
    const gap = Math.min(...c.greens.map((g) => (inPoly(p, g.poly) ? 0 : gapTo(p, g.poly))));
    const size = 0.8 + r() * 1.3;
    if (gap < size + 2.2 || out.some((o) => Math.hypot(o.position.x - p.x, o.position.z - p.y) < 6)) continue;
    const g = new THREE.Group();
    const stem = new THREE.ConeGeometry(size, size * 2.4, 7).rotateX(Math.PI);
    g.add(part(stem, look.cliffs[1], 0, -size * 1.2, 0), part(rod(size * 1.08, size, 0.35, 7), look.course.rough, 0, 0.1, 0));
    if (r() < 0.75) {
      const plant = propOf({ kind: c.theme === "desert" ? "cactus" : "pine", at: p, r: size * 0.5, h: 2, seed: i + 1 }, look.course);
      plant.position.y = 0.25;
      g.add(plant);
    }
    g.position.set(p.x, -2.6 - r() * 2.4, p.y);
    g.userData.bob = r() * 6.28;
    out.push(g);
  }
  return out;
}

export { Soup };
