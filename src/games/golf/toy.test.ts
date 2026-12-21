import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { newSim, v, type Course } from "../../../convex/golf/engine";
import { drawFrame } from "./toy";

type Calls = { clip: number; stroke: number };

function fakeContext(calls: Calls, canvas: { width: number; height: number }) {
  const gradient = { addColorStop: () => {} };
  const state: Record<string | symbol, unknown> = {
    canvas,
    globalAlpha: 1,
    clip: () => calls.clip++,
    stroke: () => calls.stroke++,
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient,
    measureText: () => ({ width: 10 }),
  };
  return new Proxy(state, {
    get: (target, key) => (key in target ? target[key] : () => {}),
    set: (target, key, value) => {
      target[key] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

const box = (x0: number, y0: number, x1: number, y1: number) => [v(x0, y0), v(x1, y0), v(x1, y1), v(x0, y1)];
const joined: Course = {
  id: "joined",
  name: "Joined",
  course: "Test",
  theme: "ice",
  par: 4,
  w: 40,
  h: 30,
  tee: v(5, 15),
  cup: v(35, 15),
  off: "oob",
  greens: [{ poly: box(2, 2, 18, 28) }, { poly: box(22, 2, 38, 28) }],
  areas: [
    { poly: box(2, 2, 18, 28), theme: "hills", fade: [v(18, 15), v(22, 15)] },
    { poly: box(22, 2, 30, 28), theme: "desert", surface: "rough", fade: [v(30, 15), v(34, 15)] },
  ],
  zones: [{ kind: "slope", poly: box(24, 4, 36, 26), dir: v(1, 0), strength: 4 }],
  walls: [],
  blocks: [],
  props: [],
  bumpers: [],
  movers: [],
  portals: [],
  wells: [],
  lamps: [],
  boxes: [],
  mines: [],
};

describe("drawing a joined hole", () => {
  let calls: Calls;
  beforeEach(() => {
    calls = { clip: 0, stroke: 0 };
    vi.stubGlobal("document", {
      documentElement: {},
      createElement: () => {
        const canvas = { width: 0, height: 0, getContext: () => fakeContext(calls, canvas) };
        return canvas;
      },
    });
    vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "" }));
  });
  afterEach(() => vi.unstubAllGlobals());

  const frame = (ctx: CanvasRenderingContext2D, s: number) =>
    drawFrame(ctx, {
      c: joined,
      sim: newSim(joined),
      cam: { x: 20, y: 15, s, ox: 195, oy: 422 },
      dpr: 3,
      t: 5,
      trail: [],
      fx: [],
      hits: new Map(),
      aim: null,
    });

  it("draws each fade between rooms once and reuses it, so a frame's clips don't grow with its strips", () => {
    const ctx = fakeContext(calls, { width: 1170, height: 2532 });
    frame(ctx, 16);
    const first = calls.clip;
    calls.clip = 0;
    for (let k = 0; k < 10; k++) frame(ctx, 16);
    expect(calls.clip / 10).toBeLessThan(first / 4);
    expect(calls.clip / 10).toBeLessThanOrEqual(8);
  });

  it("draws the fades again only when the zoom moves past a step", () => {
    const ctx = fakeContext(calls, { width: 1170, height: 2532 });
    frame(ctx, 16);
    calls.clip = 0;
    frame(ctx, 16.5);
    const near = calls.clip;
    calls.clip = 0;
    frame(ctx, 40);
    expect(calls.clip).toBeGreaterThan(near);
  });

  it("strokes every chevron on a slope in one go", () => {
    const ctx = fakeContext(calls, { width: 1170, height: 2532 });
    frame(ctx, 16);
    calls.stroke = 0;
    frame(ctx, 16);
    expect(calls.stroke).toBeLessThan(20);
  });
});
