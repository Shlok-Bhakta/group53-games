import * as THREE from "three";
import { closest, type Course, type Vec } from "../../../convex/golf/engine";
import { ditherLights, toneRamp, toon } from "@/pixel3d";
import { cells } from "./brush";
import { circuits, clouds, lavaSea, neon, space, vec3, type Clock } from "./fluid3d";
import { box, Crowd, fuse, group, part } from "./models3d";
import { PLAIN, TOYS, type Look } from "./palette";
import type { Terrain } from "./terrain";
import { conifer, lily, roundTree } from "./toys3d";
import { outsideArt } from "./toy";
import { wildLook } from "./wildart";

export const BEYOND = 1000;
const MARGIN = 32;
const PLOT = 22;
const TREES = { gap: 2.5, seed: 41, reach: 27, low: 1.1, climb: 0.62, tall: 5.2 };
const BLOCKS = { gap: 7.5, seed: 43, reach: 27, low: 1, climb: 0.7, tall: 12 };
const PADS = { gap: 5.5, seed: 45, reach: 15 };
export const FLOOR = { forest: -0.95, city: -0.14 };

const plane = (c: Course, y: number, mat: THREE.Material) => {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(c.w + BEYOND, c.h + BEYOND).rotateX(-Math.PI / 2), mat);
  m.position.set(c.w / 2, y, c.h / 2);
  return m;
};
const resFor = (w: number, h: number, most: number, pixels: number) => Math.min(most, Math.sqrt(pixels / (w * h)), 4096 / Math.max(w, h));

function distances(land: Terrain) {
  const x0 = land.x0 - MARGIN,
    y0 = land.y0 - MARGIN;
  const cols = Math.ceil((land.cols - 1) * land.step + MARGIN * 2) + 1,
    rows = Math.ceil((land.rows - 1) * land.step + MARGIN * 2) + 1;
  const far = new Float32Array(cols * rows).fill(1e6);
  for (let j = 0; j < land.rows; j++)
    for (let i = 0; i < land.cols; i++) {
      if (!land.land[j * land.cols + i]) continue;
      const k = Math.round(land.y0 + j * land.step - y0) * cols + Math.round(land.x0 + i * land.step - x0);
      far[k] = 0;
    }
  const pull = (k: number, o: number, d: number) => {
    if (o >= 0 && o < far.length && far[o] + d < far[k]) far[k] = far[o] + d;
  };
  for (let k = 0; k < far.length; k++)
    for (const [o, d] of [
      [-1, 1],
      [-cols, 1],
      [-cols - 1, 1.41],
      [-cols + 1, 1.41],
    ])
      pull(k, k + o, d);
  for (let k = far.length - 1; k >= 0; k--)
    for (const [o, d] of [
      [1, 1],
      [cols, 1],
      [cols + 1, 1.41],
      [cols - 1, 1.41],
    ])
      pull(k, k + o, d);
  return (p: Vec) => {
    const i = Math.round(p.x - x0),
      j = Math.round(p.y - y0);
    return i < 0 || j < 0 || i >= cols || j >= rows ? 1e6 : far[j * cols + i];
  };
}

function routesOf(c: Course) {
  const runs: { a: Vec; b: Vec; r: number }[] = [];
  for (const p of c.wild?.platforms ?? []) if (p.kind === "ferry") runs.push({ a: p.a, b: p.b, r: Math.hypot(p.hl, p.hw) + 0.4 });
  for (const tr of c.wild?.traffic ?? []) if ("loop" in tr.run) runs.push({ a: tr.a, b: tr.b, r: tr.r + 1 });
  return (p: Vec, r: number) =>
    runs.some((k) => {
      const q = closest(p, k.a, k.b);
      return Math.hypot(p.x - q.x, p.y - q.y) < k.r + r;
    });
}

type Plant = { x: number; y: number; h: number; wide: number; tall: number; yaw: number; tint: number };
function planted(plants: Plant[], geo: THREE.BufferGeometry, mat?: THREE.Material, deep?: (p: Plant) => number, shadows = true) {
  const plots = new Map<string, Plant[]>();
  for (const p of plants) {
    const key = `${Math.floor(p.x / PLOT)}:${Math.floor(p.y / PLOT)}`;
    const had = plots.get(key);
    if (had) had.push(p);
    else plots.set(key, [p]);
  }
  const m = new THREE.Matrix4(),
    q = new THREE.Quaternion(),
    up = new THREE.Vector3(0, 1, 0),
    tint = new THREE.Color();
  return [...plots.values()].map((plot) => {
    const { mesh } = new Crowd(geo, plot.length, mat, shadows);
    mesh.frustumCulled = true;
    plot.forEach((p, i) => {
      m.compose(new THREE.Vector3(p.x, p.h, p.y), q.setFromAxisAngle(up, p.yaw), new THREE.Vector3(p.wide, p.tall, deep?.(p) ?? p.wide));
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, tint.setScalar(p.tint));
    });
    mesh.computeBoundingSphere();
    return mesh;
  });
}

const around = (c: Course) => ({ x0: -MARGIN, y0: -MARGIN, x1: c.w + MARGIN, y1: c.h + MARGIN });

function forest(c: Course, land: Terrain) {
  const L = wildLook(c.theme);
  const away = distances(land),
    onRoute = routesOf(c);
  const pointed: Plant[] = [],
    round: Plant[] = [];
  cells(around(c), TREES.gap, TREES.seed, (x, y, r) => {
    const wide = 1.1 + r() * 0.8,
      d = away({ x, y }) - wide - 0.5;
    if (d < 0 || d > TREES.reach || onRoute({ x, y }, wide)) return;
    const tall = Math.min(TREES.tall, TREES.low + d * TREES.climb) * (0.85 + r() * 0.35);
    const leafy = r() < 0.2;
    (leafy ? round : pointed).push({
      x,
      y,
      h: FLOOR.forest,
      wide: wide * Math.min(1.1, 0.7 + tall * 0.1),
      tall: leafy ? Math.min(tall, wide * 1.7) : tall - FLOOR.forest * 0.4,
      yaw: r() * 6,
      tint: 0.85 + r() * 0.45,
    });
  });
  return [...planted(pointed, conifer(L.offAlt, L.offHot)), ...planted(round, roundTree(TOYS.leaf, TOYS.leafLight))];
}

const roofs = [50, 120, 200, 255];
function facade() {
  const mat = new THREE.MeshToonMaterial({ gradientMap: toneRamp(roofs) });
  mat.onBeforeCompile = (shader) => {
    ditherLights(shader);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWall;\nvarying vec3 vFace;\nvarying float vHome;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vec3 size = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        vWall = (position + vec3(0.5, 0.0, 0.5)) * size;
        vFace = normal;
        vHome = instanceMatrix[3].x + instanceMatrix[3].z * 1.7;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWall;\nvarying vec3 vFace;\nvarying float vHome;\nfloat lit = 0.0;")
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        if (abs(vFace.y) < 0.5) {
          vec2 w = vec2((abs(vFace.x) > 0.5 ? vWall.z : vWall.x) * 1.05, vWall.y * 0.85);
          vec2 cell = floor(w), at = fract(w);
          float pane = step(0.2, at.x) * step(at.x, 0.72) * step(0.25, at.y) * step(at.y, 0.75) * step(0.8, vWall.y);
          float on = step(0.55, fract(sin(dot(cell, vec2(12.9, 78.2)) + floor(vHome) + vFace.x * 3.0 + vFace.z * 7.0) * 43758.5));
          diffuseColor.rgb = mix(diffuseColor.rgb, ${vec3(TOYS.pane)}, pane);
          lit = pane * on;
        }`,
      )
      .replace("#include <opaque_fragment>", `outgoingLight = mix(outgoingLight, ${vec3(TOYS.window)}, lit);\n#include <opaque_fragment>`);
  };
  return mat;
}

function city(c: Course, land: Terrain) {
  const away = distances(land),
    onRoute = routesOf(c);
  const homes: (Plant & { deep: number; roof: number })[] = [];
  cells(around(c), BLOCKS.gap, BLOCKS.seed, (x, y, r) => {
    const w = 2 + r() * 1.6,
      deep = 2 + r() * 1.6,
      room = Math.hypot(w, deep);
    const d = away({ x, y }) - room - 0.6;
    if (d < 0 || d > BLOCKS.reach || onRoute({ x, y }, room)) return;
    const tall = Math.min(4 + r() * (BLOCKS.tall - 4), BLOCKS.low + d * BLOCKS.climb + r());
    homes.push({ x, y, h: FLOOR.city, wide: w * 2, deep: deep * 2, tall, yaw: 0, tint: 1, roof: Math.floor(r() * TOYS.roofs.length) });
  });
  const wall = facade();
  const block = box(1, 1, 1).translate(0, 0.5, 0);
  const walls = planted(homes, block, wall, (p) => (p as (typeof homes)[number]).deep);
  const tints = TOYS.roofs.map((t) => new THREE.Color(t).multiplyScalar(1.25));
  const roofOf = new Map(homes.map((h) => [`${h.x.toFixed(2)}:${h.y.toFixed(2)}`, tints[h.roof]]));
  const m = new THREE.Matrix4(),
    at = new THREE.Vector3();
  for (const mesh of walls)
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m);
      at.setFromMatrixPosition(m);
      const tint = roofOf.get(`${at.x.toFixed(2)}:${at.z.toFixed(2)}`);
      if (tint) mesh.setColorAt(i, tint);
    }
  const vents = fuse(
    group(
      part(box(0.42, 0.7, 0.4), TOYS.steel, -0.18, 0.35, -0.14),
      part(box(0.22, 1.1, 0.24), TOYS.steelDark, 0.24, 0.55, 0.2),
      part(box(1.02, 0.22, 0.05), TOYS.steelDark, 0, 0.1, 0.5),
      part(box(1.02, 0.22, 0.05), TOYS.steelDark, 0, 0.1, -0.5),
      part(box(0.05, 0.22, 1.02), TOYS.steelDark, 0.5, 0.1, 0),
      part(box(0.05, 0.22, 1.02), TOYS.steelDark, -0.5, 0.1, 0),
    ),
  );
  const tops = homes.map((h) => ({ ...h, h: h.h + h.tall, tall: 0.8 }));
  return [...walls, ...planted(tops, vents, undefined, (p) => (p as (typeof homes)[number]).deep)];
}

function floating(c: Course, land: Terrain, sea: number) {
  const away = distances(land),
    onRoute = routesOf(c);
  const leaves: Plant[] = [],
    flowers: Plant[] = [];
  const cold = c.theme === "ice";
  cells(around(c), PADS.gap, PADS.seed, (x, y, r) => {
    const s = (0.45 + r() * 0.45) * (cold ? 1.7 : 1),
      d = away({ x, y }) - s - 1.9;
    if (d < 0 || d > PADS.reach || onRoute({ x, y }, s)) return;
    (r() < 0.4 ? flowers : leaves).push({ x, y, h: sea + 0.05, wide: s, tall: cold ? 1 : s, yaw: r() * 6, tint: 0.9 + r() * 0.3 });
  });
  return [...planted(leaves, lily(c.theme, false)), ...planted(flowers, lily(c.theme, true))];
}

function ground(c: Course, y: number, most: number) {
  const pad = 18;
  const { canvas, view } = outsideArt(c, resFor(c.w + pad * 2, c.h + pad * 2, most, 5e6), pad);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.magFilter = THREE.NearestFilter;
  return { map, view, lay: (mat: THREE.Material) => plane(c, y, mat) };
}

function floorOf(c: Course, y: number, res: number) {
  const { map, view, lay } = ground(c, y, res);
  map.wrapS = map.wrapT = THREE.MirroredRepeatWrapping;
  const mesh = lay(toon(PLAIN.white, { map }));
  const at = mesh.geometry.getAttribute("position"),
    uv = mesh.geometry.getAttribute("uv");
  for (let i = 0; i < at.count; i++)
    uv.setXY(i, (at.getX(i) + c.w / 2 - view.x0) / (view.x1 - view.x0), 1 - (at.getZ(i) + c.h / 2 - view.y0) / (view.y1 - view.y0));
  mesh.receiveShadow = true;
  return mesh;
}

export function outside(c: Course, land: Terrain, time: Clock, look: Look, sea: number | null): THREE.Object3D[] {
  const L = wildLook(c.theme);
  if (c.off === "lava" && sea !== null) return [plane(c, sea, lavaSea(time))];
  if (sea !== null) return c.wild ? floating(c, land, sea) : [];
  if (c.wild)
    switch (c.theme) {
      case "forest":
        return [floorOf(c, FLOOR.forest, 5), ...forest(c, land)];
      case "city":
        return [floorOf(c, FLOOR.city, 9), ...city(c, land)];
      case "orbit":
        return [plane(c, -30, space(time, L.off, L.offAlt, L.offHot))];
      case "arcade":
        return [plane(c, -5, neon(time, L.off, L.offHot, L.edge))];
      case "server": {
        const { map, view, lay } = ground(c, -4.5, 6);
        map.wrapS = map.wrapT = THREE.MirroredRepeatWrapping;
        return [lay(circuits(time, map, view, L.edge, L.off))];
      }
    }
  return [
    [-8.4, 0.55],
    [-11, 0.4],
  ].map(([depth, thick]) => plane(c, depth, clouds(time, look.cloud, thick)));
}
