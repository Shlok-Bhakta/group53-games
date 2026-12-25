import * as THREE from "three";
import { closest, edges, inPoly, type Course, type Vec } from "../../../convex/golf/engine";
import { boundsOf } from "./brush";
import { frameOf, LAVA, vec3, type Clock } from "./fluid3d";
import { veinsOf } from "./liveart";
import { TOYS as T } from "./palette";
import { gapTo } from "./terrain";

const KIND = { goo: 1, dark: 2, tide: 3 };
const VEIN = 0.34;
const FLOODED = 0.85;

export type Molten = { levels: Float32Array; glow: { value: number }; up: { value: number } };
type Stir = { molten: Molten; dress: (shader: THREE.WebGLProgramParametersWithUniforms) => void };

const lineGap = (p: Vec, line: Vec[]) => {
  let best = 1e9;
  for (let i = 1; i < line.length; i++) {
    const q = closest(p, line[i - 1], line[i]);
    best = Math.min(best, Math.hypot(p.x - q.x, p.y - q.y));
  }
  return best;
};

export function stirOf(c: Course, time: Clock): Stir | null {
  const goo = c.zones.some((z) => z.kind === "poison");
  const dark = c.wild?.surge ?? [],
    tides = c.wild?.tides ?? [];
  if (!goo && !dark.length && !tides.length) return null;
  const res = Math.max(c.w, c.h) > 120 ? 4 : 7;
  const w = Math.ceil(c.w * res),
    h = Math.ceil(c.h * res);
  const data = new Uint8Array(w * h * 2);
  const fill = (poly: Vec[], kind: number, level: (p: Vec) => number) => {
    const b = boundsOf(poly);
    for (let j = Math.max(0, Math.floor(b.y0 * res)); j < Math.min(h, b.y1 * res); j++)
      for (let i = Math.max(0, Math.floor(b.x0 * res)); i < Math.min(w, b.x1 * res); i++) {
        const p = { x: (i + 0.5) / res, y: (j + 0.5) / res };
        if (!inPoly(p, poly)) continue;
        data[(j * w + i) * 2] = kind;
        data[(j * w + i) * 2 + 1] = Math.round(Math.max(0, Math.min(1, level(p))) * 255);
      }
  };
  const paints = new Set(["bridge", "stone", "road", "sand", "green", "ice", "boost", "ramp"]);
  if (goo)
    for (const z of c.zones)
      if (z.kind === "poison") fill(z.poly, KIND.goo, (p) => gapTo(p, z.poly));
      else if (paints.has(z.kind)) fill(z.poly, 0, () => 0);
  dark.forEach((poly, i) => {
    const veins = veinsOf(poly, i).filter((v) => v.length > 1);
    fill(poly, KIND.dark, (p) => 1 - Math.min(...veins.map((v) => lineGap(p, v))) / VEIN);
  });
  tides.forEach((td, i) => {
    const mid = td.poly.reduce((a, p) => ({ x: a.x + p.x / td.poly.length, y: a.y + p.y / td.poly.length }), { x: 0, y: 0 });
    const deep = Math.min(...edges(td.poly).map(([a, b]) => lineGap(mid, [a, b])));
    fill(td.poly, KIND.tide + i, (p) => gapTo(p, td.poly) / (deep || 1));
  });
  const map = new THREE.DataTexture(data, w, h, THREE.RGFormat);
  map.unpackAlignment = 1;
  map.needsUpdate = true;
  const molten: Molten = { levels: new Float32Array(Math.max(1, tides.length)), glow: { value: 0 }, up: { value: 0 } };
  const dress = (shader: THREE.WebGLProgramParametersWithUniforms) => {
    Object.assign(shader.uniforms, {
      stirred: { value: map },
      stirFrame: { value: frameOf({ x0: 0, y0: 0, x1: w / res, y1: h / res }) },
      levels: { value: molten.levels },
      veinGlow: molten.glow,
      surgeUp: molten.up,
      time,
    });
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform sampler2D stirred;
        uniform vec4 stirFrame;
        uniform float levels[${molten.levels.length}];
        uniform float veinGlow;
        uniform float surgeUp;
        float ablaze = 0.0;
        vec3 blaze = vec3(0.0);`,
      )
      .replace("void main() {", `${LAVA}\nvoid main() {`)
      .replace(
        "#include <alphatest_fragment>",
        `#include <alphatest_fragment>
        vec2 spotIn = (vSpot.xz - stirFrame.xy) / stirFrame.zw;
        if (spotIn.x > 0.0 && spotIn.y > 0.0 && spotIn.x < 1.0 && spotIn.y < 1.0) {
          vec2 stir = texture2D(stirred, spotIn).rg;
          int kind = int(stir.r * 255.0 + 0.5);
          float grain = bayer4(gl_FragCoord.xy);
          if (kind == ${KIND.goo}) {
            float slosh = noise(vSpot.xz * 0.9 + vec2(time * 0.22, -time * 0.14)) + (grain - 0.5) * 0.1;
            vec3 slime = mix(${vec3(T.poison)}, ${vec3(T.poisonDeep)}, step(0.52, slosh));
            slime = mix(slime, ${vec3(T.poisonLight)}, step(slosh, 0.2));
            vec2 cell = floor(vSpot.xz * 0.8);
            float beat = fract(time * (0.25 + 0.3 * hash(cell)) + hash(cell + 7.0));
            float bubble = length(fract(vSpot.xz * 0.8) - 0.25 - 0.5 * vec2(hash(cell + 2.0), hash(cell + 4.0)));
            slime = mix(slime, ${vec3(T.poisonLight)}, step(bubble, 0.24 * beat) * step(beat, 0.92));
            diffuseColor.rgb = mix(slime, ${vec3(T.poisonDeep)}, step(stir.g, 0.16));
          } else if (kind == ${KIND.dark}) {
            float vein = step(1.0 - veinGlow * 0.75, stir.g);
            ablaze = max(vein, surgeUp);
            blaze = surgeUp > 0.5 ? lavaAt(vSpot.xz, time, grain) : mix(${vec3(T.lava)}, ${vec3(T.lavaHot)}, step(0.9, veinGlow));
          } else if (kind >= ${KIND.tide}) {
            float level = levels[min(kind - ${KIND.tide}, ${molten.levels.length - 1})] / ${FLOODED.toFixed(2)};
            diffuseColor.rgb = mix(diffuseColor.rgb, ${vec3(T.scorch)}, 0.55);
            float reach = level * 1.08 + (noise(vSpot.xz * 1.3 + time * 0.3) - 0.5) * 0.16 * step(0.01, level);
            ablaze = step(stir.g, reach) * step(0.01, level);
            blaze = mix(lavaAt(vSpot.xz, time, grain), ${vec3(T.lavaHot)}, step(reach - 0.09, stir.g));
          }
        }`,
      )
      .replace("#include <opaque_fragment>", "outgoingLight = mix(outgoingLight, blaze, ablaze);\n#include <opaque_fragment>");
  };
  return { molten, dress };
}
