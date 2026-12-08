import { describe, expect, it } from "vitest";
import { drifter, gustAt, travelOf, wisps } from "./wind";

const FRAME = 1 / 60;
const VIEW = { u0: -20, u1: 20, v0: -30, v1: 30 };

function play(seconds: number, strength: number, from = 0) {
  const dir = { x: 0.6, y: 0.8 };
  const drift = drifter();
  const frames: { phase: number; level: number; heads: Map<string, number> }[] = [];
  for (let t = from; t < from + seconds; t += FRAME) {
    const gust = gustAt(dir, t);
    const phase = drift(dir, t, gust.push);
    frames.push({ phase, level: gust.level, heads: new Map(wisps(VIEW, strength, phase, gust.level).map((w) => [w.id, w.head])) });
  }
  return frames;
}

describe("golf wind", () => {
  it.each([2, 4, 6])("never blows a wisp back upwind, strength %i", (strength) => {
    const frames = play(60, strength, 500);
    for (let i = 1; i < frames.length; i++)
      for (const [id, head] of frames[i].heads) {
        const before = frames[i - 1].heads.get(id);
        if (before !== undefined) expect(head).toBeGreaterThan(before);
      }
  });

  it("speeds up in a gust and slows in a lull without stopping", () => {
    const frames = play(30, 4, 500);
    const speeds = frames.slice(1).map((f, i) => (travelOf(f.phase, 4) - travelOf(frames[i].phase, 4)) / FRAME);
    const slowest = Math.min(...speeds),
      fastest = Math.max(...speeds);
    expect(slowest).toBeGreaterThan(2);
    expect(fastest / slowest).toBeGreaterThan(2.5);
    const gustiest = frames.reduce((a, f, i) => (f.level > frames[a].level ? i : a), 1);
    const calmest = frames.reduce((a, f, i) => (i > 0 && f.level < frames[a].level ? i : a), 1);
    expect(speeds[gustiest - 1]).toBeGreaterThan(speeds[calmest - 1]);
  });

  it("keeps a wisp where it was when the frame clock skips back", () => {
    const dir = { x: 1, y: 0 };
    const drift = drifter();
    const a = drift(dir, 10, 1);
    const b = drift(dir, 10.5, 1);
    expect(drift(dir, 0, 1)).toBe(b);
    expect(b).toBeGreaterThan(a);
  });
});
