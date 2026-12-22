import { describe, expect, test } from "vitest";
import { RUNNERS, RUNNER_IDS, earLayers } from "./ears";
import { RUNNER_COLORS } from "./palette";

describe("ears", () => {
  test.each(RUNNER_IDS)("%s has two ears that never reach past the sides of the face", (id) => {
    const layers = earLayers(id);
    expect(layers.map((l) => l.side)).toEqual(["right", "left"]);
    for (const { box, svg } of layers) {
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.left + box.width).toBeLessThanOrEqual(1);
      expect(svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg".*<\/svg>$/);
      expect(svg).toContain(RUNNER_COLORS[id].fur);
      expect(svg).not.toMatch(/undefined|NaN/);
    }
  });

  test.each(RUNNER_IDS)("%s wears each ornament on its own ear", (id) => {
    const decorated = new Set(RUNNERS[id].ornaments.map((o) => o.ear));
    expect(decorated.size).toBeGreaterThan(0);
    const inkedShapes = (side: "left" | "right") =>
      earLayers(id)
        .find((l) => l.side === side)!
        .svg.match(/stroke=/g)!.length;
    for (const side of ["left", "right"] as const) expect(inkedShapes(side) > 1).toBe(decorated.has(side));
  });

  test("no ears, and ears this build doesn't know, draw nothing", () => {
    expect(earLayers(undefined)).toEqual([]);
    expect(earLayers("none")).toEqual([]);
    expect(earLayers("secretariat")).toEqual([]);
    expect(earLayers("toString")).toEqual([]);
  });
});
