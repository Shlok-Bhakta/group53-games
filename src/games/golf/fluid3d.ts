import * as THREE from "three";
import { BAYER, color, NOISE } from "@/pixel3d";
import { TOYS } from "./palette";

export type Clock = { value: number };
export type Frame2d = { x0: number; y0: number; x1: number; y1: number };
export const frameOf = (v: Frame2d) => new THREE.Vector4(v.x0, v.y0, v.x1 - v.x0, v.y1 - v.y0);
export const vec3 = (c: string) => {
  const { r, g, b } = color(c);
  return `vec3(${r.toFixed(4)}, ${g.toFixed(4)}, ${b.toFixed(4)})`;
};

const SPOT = `
  varying vec2 vSpot;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vSpot = w.xz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;
export const flat = (uniforms: Record<string, THREE.IUniform>, body: string, extra: THREE.ShaderMaterialParameters = {}) =>
  new THREE.ShaderMaterial({
    uniforms,
    vertexShader: SPOT,
    fragmentShader: `${BAYER}\n${NOISE}\nuniform float time;\nvarying vec2 vSpot;\n${body}`,
    ...extra,
  });

export const LAVA = `
vec3 lavaAt(vec2 p, float t, float grain) {
  vec2 q = p * 0.24 + 0.8 * vec2(noise(p * 0.24 + t * 0.06), noise(p * 0.24 + 7.0 - t * 0.05));
  float n = fbm(q - t * 0.02) + (grain - 0.5) * 0.04;
  float vein = abs(fbm(q * 1.7 + 11.0 + t * 0.02) - 0.47);
  vec3 c = mix(${vec3(TOYS.lavaDark)}, ${vec3(TOYS.lava)}, step(0.57, n));
  c = mix(c, ${vec3(TOYS.lavaHot)}, step(0.7, n));
  vec3 crust = mix(${vec3(TOYS.lavaCrust)}, ${vec3(TOYS.lavaAsh)}, step(n, 0.42));
  return mix(c, crust, step(n, 0.52) * step(0.018, vein));
}
`;

export const lavaSea = (time: Clock) =>
  flat({ time }, `${LAVA}\nvoid main() { gl_FragColor = vec4(lavaAt(vSpot, time, bayer4(gl_FragCoord.xy)), 1.0); }`);

export const water = (time: Clock, map: THREE.Texture, frame: Frame2d, glint: string) =>
  flat(
    { time, map: { value: map }, frame: { value: frameOf(frame) }, glint: { value: color(glint) } },
    `uniform sampler2D map;
    uniform vec4 frame;
    uniform vec3 glint;
    void main() {
      vec2 p = vSpot + 0.16 * vec2(sin(vSpot.y * 1.7 + time * 1.1), cos(vSpot.x * 1.5 + time * 0.9));
      vec2 uv = vec2((p.x - frame.x) / frame.z, 1.0 - (p.y - frame.y) / frame.w);
      vec3 c = texture2D(map, clamp(uv, 0.002, 0.998)).rgb;
      float swell = noise(vSpot * vec2(0.55, 1.5) + vec2(time * 0.35, time * 0.12)) * noise(vSpot * vec2(0.8, 2.1) - vec2(time * 0.28, 0.0) + 9.0);
      c = mix(c, glint, 0.55 * step(0.42, swell) + 0.45 * step(0.55, swell));
      gl_FragColor = vec4(c, 1.0);
    }`,
  );

export const clouds = (time: Clock, tint: string, thick: number) =>
  flat(
    { time, tint: { value: color(tint) }, thick: { value: thick } },
    `uniform vec3 tint;
    uniform float thick;
    void main() {
      vec2 p = vSpot * 0.09;
      vec2 q = vec2(fbm(p + vec2(time * 0.012, 0.0)), fbm(p + 5.2));
      float n = fbm(p + q * 1.3 + vec2(time * 0.02, time * 0.006));
      float a = smoothstep(0.42, 0.85, n) * thick;
      a = floor(a * 7.0 + bayer4(gl_FragCoord.xy)) / 7.0;
      gl_FragColor = vec4(tint, a);
      #include <colorspace_fragment>
    }`,
    { transparent: true, depthWrite: false },
  );

export const space = (time: Clock, deep: string, haze: string, bright: string) =>
  flat(
    { time },
    `void main() {
      vec2 p = vSpot * 0.035;
      float n = fbm(p + 1.4 * vec2(fbm(p + time * 0.004), fbm(p + 4.1))) + (bayer4(gl_FragCoord.xy) - 0.5) * 0.06;
      vec3 c = mix(${vec3(deep)}, ${vec3(haze)}, step(0.46, n));
      c = mix(c, ${vec3(bright)}, 0.45 * step(0.56, n) + 0.35 * step(0.66, n));
      for (int k = 0; k < 2; k++) {
        float size = k == 0 ? 1.7 : 4.6;
        vec2 cell = floor(vSpot / size);
        vec2 star = (cell + 0.15 + 0.7 * vec2(hash(cell + 3.0), hash(cell + 9.0))) * size;
        float big = k == 0 ? 0.09 : 0.2;
        vec2 off = abs(vSpot - star);
        float lit = step(max(off.x, off.y), big) + (k == 0 ? 0.0 : step(min(off.x, off.y), 0.06) * step(max(off.x, off.y), 0.5));
        float blink = 0.55 + 0.45 * sin(time * (0.6 + hash(cell) * 1.6) + hash(cell + 5.0) * 40.0);
        c = mix(c, vec3(0.86, 0.92, 1.0), min(1.0, lit) * blink * step(k == 0 ? 0.35 : 0.55, hash(cell + 21.0)));
      }
      gl_FragColor = vec4(c, 1.0);
    }`,
  );

export const neon = (time: Clock, floor: string, line: string, hot: string) =>
  flat(
    { time },
    `void main() {
      vec2 g = vSpot / 2.4;
      vec2 wide = max(fwidth(g) * 0.75, vec2(0.022));
      vec2 near = abs(fract(g - 0.5) - 0.5);
      vec2 on = step(near, wide);
      vec2 row = floor(g + 0.5);
      float runX = fract(g.x * 0.045 - time * (0.12 + 0.12 * hash(vec2(row.y, 3.0))) + hash(vec2(row.y, 8.0)));
      float runY = fract(g.y * 0.045 - time * (0.12 + 0.12 * hash(vec2(row.x, 5.0))) + hash(vec2(row.x, 2.0)));
      float pulse = max(on.y * step(0.93, runX), on.x * step(0.93, runY));
      vec3 c = mix(${vec3(floor)}, ${vec3(line)}, max(on.x, on.y));
      gl_FragColor = vec4(mix(c, ${vec3(hot)}, pulse), 1.0);
    }`,
  );

export const circuits = (time: Clock, map: THREE.Texture, frame: Frame2d, hot: string, dark: string) =>
  flat(
    { time, map: { value: map }, frame: { value: frameOf(frame) } },
    `uniform sampler2D map;
    uniform vec4 frame;
    void main() {
      vec3 c = texture2D(map, vec2((vSpot.x - frame.x) / frame.z, 1.0 - (vSpot.y - frame.y) / frame.w)).rgb;
      float wire = smoothstep(0.004, 0.02, c.g - ${color(dark).g.toFixed(4)});
      float run = fract((vSpot.x + vSpot.y * 0.6) * 0.035 - time * 0.16 + noise(vSpot * 0.12) * 2.0);
      gl_FragColor = vec4(mix(c * 1.6, ${vec3(hot)}, wire * step(0.86, run)), 1.0);
    }`,
  );
