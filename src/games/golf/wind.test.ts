import { describe, expect, it } from "vitest";
import { drifter, gustAt, travelOf, wisps } from "./wind";

const FRAME = 1 / 60;
const VIEW = { u0: -12, u1: 12, v0: -15, v1: 15 };
const DIR = { x: 0.6, y: 0.8 };

function play(seconds: number, strength: number, clockAt: (t: number) => number) {
  const drift = drifter();
  const frames: { phase: number; level: number; ends: Map<string, [number, number]> }[] = [];
  for (let t = 0; t < seconds; t += FRAME) {
    const { phase, level } = drift(DIR, t, gustAt(DIR, clockAt(t)));
    frames.push({ phase, level, ends: new Map(wisps(VIEW, strength, phase, level).map((w) => [w.id, [w.head, w.head - w.len]])) });
  }
  return frames;
}

function moves(frames: ReturnType<typeof play>) {
  let slowest = Infinity,
    tailJump = 0;
  for (let i = 1; i < frames.length; i++)
    for (const [id, [head, tail]] of frames[i].ends) {
      const before = frames[i - 1].ends.get(id);
      if (!before) continue;
      slowest = Math.min(slowest, head - before[0]);
      tailJump = Math.max(tailJump, Math.abs(tail - before[1]));
    }
  expect(slowest).toBeLessThan(Infinity);
  return { slowest, tailJump };
}

describe("golf wind", () => {
  it("thins wind zoomed out by dropping whole rows, so the wisps it keeps don't move", () => {
    const row = (w: { id: string }) => Number(w.id.split(":")[0]);
    const all = wisps(VIEW, 4, 3.3, 0.6);
    const kept = new Map(wisps(VIEW, 4, 3.3, 0.6, 0, 4).map((w) => [w.id, w]));
    expect(kept.size).toBeLessThan(all.length / 2);
    expect([...kept.values()].every((w) => row(w) % 4 === 0)).toBe(true);
    const rowsKept = all.filter((w) => row(w) % 4 === 0);
    expect(rowsKept.length).toBeGreaterThan(0);
    for (const w of rowsKept) expect(kept.get(w.id)).toEqual(w);
  });

  it.each([2, 4, 6])("never blows a wisp back upwind, strength %i", (strength) => {
    const { slowest, tailJump } = moves(play(12, strength, (t) => 500 + t));
    expect(slowest).toBeGreaterThan(0);
    expect(tailJump).toBeLessThan(0.3);
  });

  it("keeps wisps smooth when catching up skips the clock ahead", () => {
    const { slowest, tailJump } = moves(play(12, 6, (t) => 500 + t + 2.2 * Math.floor(t / 3)));
    expect(slowest).toBeGreaterThan(0);
    expect(tailJump).toBeLessThan(0.3);
  });

  it("speeds up in a gust and slows in a lull without stopping", () => {
    const frames = play(12, 4, (t) => 500 + t);
    const speeds = frames.slice(1).map((f, i) => (travelOf(f.phase, 4) - travelOf(frames[i].phase, 4)) / FRAME);
    expect(Math.min(...speeds)).toBeGreaterThan(2);
    expect(Math.max(...speeds) / Math.min(...speeds)).toBeGreaterThan(2);
  });

  it("holds still when the frame clock skips back", () => {
    const drift = drifter();
    const a = drift(DIR, 10, 0.5).phase;
    const b = drift(DIR, 10.5, 0.5).phase;
    expect(drift(DIR, 0, 0.5).phase).toBe(b);
    expect(b).toBeGreaterThan(a);
  });
});
