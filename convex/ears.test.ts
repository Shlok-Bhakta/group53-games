import { describe, expect, test } from "vitest";
import { EAR_IDS, earLayers, earsOf } from "./ears";
import { EAR_COLORS } from "./palette";

describe("ears", () => {
  test.each(EAR_IDS)("%s has two ears that never reach past the sides of the face", (id) => {
    const layers = earLayers(id);
    expect(layers.map((l) => l.side)).toEqual(["right", "left"]);
    for (const { box, svg } of layers) {
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.left + box.width).toBeLessThanOrEqual(1);
      expect(svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg".*<\/svg>$/);
      expect(svg).toContain(EAR_COLORS[id].fur);
      expect(svg).not.toMatch(/undefined|NaN/);
    }
  });

  test("no ears, and ears this build doesn't know, draw nothing", () => {
    expect(earLayers(undefined)).toEqual([]);
    expect(earLayers("none")).toEqual([]);
    expect(earLayers("secretariat")).toEqual([]);
    expect(earLayers("toString")).toEqual([]);
  });

  test("the runners that were retired wear Gold Ship's, and nothing else changes", () => {
    expect(["spe", "teio", "kitasan"].map(earsOf)).toEqual(["goldship", "goldship", "goldship"]);
    expect(["goldship", "cat", "none", undefined].map(earsOf)).toEqual(["goldship", "cat", "none", "none"]);
  });
});
