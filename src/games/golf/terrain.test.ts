import { describe, expect, it } from "vitest";
import { GRAVITY, type Course, type Zone } from "../../../convex/golf/engine";
import { COURSES } from "../../../convex/golf/holes";
import { RISE, terrainOf } from "./terrain";

const box = (x0: number, y0: number, x1: number, y1: number) => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];
const board = (zones: Zone[]): Course => ({ ...COURSES[0].holes[0], w: 10, h: 30, greens: [{ poly: box(0, 0, 10, 30) }], zones });

describe("the ground's shape in 3D", () => {
  it("is flat where nothing pulls the ball", () => {
    const t = terrainOf(board([]));
    expect(t.low).toBe(0);
    expect(t.high).toBe(0);
  });

  it("drops down a slope as steeply as the slope pulls", () => {
    const t = terrainOf(board([{ kind: "slope", poly: box(-1, 10.25, 11, 20.25), dir: { x: 0, y: 1 }, strength: 6 }]));
    expect(t.at(5, 5) - t.at(5, 25)).toBeCloseTo((6 / GRAVITY) * 10 * RISE, 1);
    expect(t.at(5, 12) - t.at(5, 18)).toBeCloseTo((6 / GRAVITY) * 6 * RISE, 1);
    expect(t.at(2, 5)).toBeCloseTo(t.at(8, 5), 2);
  });

  it("raises a hill and sinks a bowl by the same amount, level around them", () => {
    const mound = (strength: number) =>
      terrainOf(board([{ kind: "mound", poly: box(0, 10, 10, 20), center: { x: 5, y: 15 }, radius: 4, strength }]));
    const tall = (2 * 4 * 6 * RISE) / (Math.PI * GRAVITY);
    expect(mound(6).at(5, 15)).toBeCloseTo(tall, 1);
    expect(mound(-6).at(5, 15)).toBeCloseTo(-tall, 1);
    expect(mound(6).at(5, 25)).toBeCloseTo(0, 2);
  });
});
