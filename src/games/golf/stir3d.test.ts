import type * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { Course, Zone } from "../../../convex/golf/engine";
import { COURSES } from "../../../convex/golf/holes";
import { stirOf } from "./stir3d";

const box = (x0: number, y0: number, x1: number, y1: number) => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];
const board = (zones: Zone[], wild: Partial<NonNullable<Course["wild"]>> = {}): Course => ({
  ...COURSES[0].holes[0],
  w: 20,
  h: 20,
  greens: [{ poly: box(0, 0, 20, 20) }],
  zones,
  wild: { ...wild } as Course["wild"],
});

function stirredAt(c: Course) {
  const shader = {
    uniforms: {} as Record<string, THREE.IUniform>,
    vertexShader: "",
    fragmentShader: "",
  } as THREE.WebGLProgramParametersWithUniforms;
  stirOf(c, { value: 0 })!.dress(shader);
  const { image } = shader.uniforms.stirred.value as THREE.DataTexture;
  const { data, width } = image as { data: Uint8Array; width: number };
  const res = width / c.w;
  return (x: number, y: number) => data[(Math.floor(y * res) * width + Math.floor(x * res)) * 2];
}

describe("ground that moves in 3D", () => {
  it("leaves still ground alone", () => {
    expect(stirOf(board([]), { value: 0 })).toBeNull();
  });

  it("bubbles poison, but not the bridge over it", () => {
    const at = stirredAt(
      board([
        { kind: "poison", poly: box(4, 4, 16, 16) },
        { kind: "bridge", poly: box(9, 0, 11, 20) },
      ]),
    );
    expect(at(6, 10)).toBeGreaterThan(0);
    expect(at(10, 10)).toBe(0);
    expect(at(2, 2)).toBe(0);
  });

  it("tells each rising lava pool apart from the dark stone that surges", () => {
    const tide = (x0: number, x1: number) => ({ poly: box(x0, 12, x1, 18), period: 6, phase: 0 });
    const at = stirredAt(
      board([], { surge: [box(2, 2, 8, 8)], tides: [tide(2, 8), tide(12, 18)] } as Partial<NonNullable<Course["wild"]>>),
    );
    const kinds = [at(5, 5), at(5, 15), at(15, 15)];
    expect(new Set(kinds).size).toBe(3);
    expect(kinds).not.toContain(0);
  });
});
