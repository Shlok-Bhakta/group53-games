import { describe, expect, test, vi } from "vitest";
import { botLine, generateHole, problems } from "./gen";

describe("generated holes", () => {
  const cases = [
    { seed: 101, n: 0, terrain: 0, style: 0, hazards: 1 },
    { seed: 101, n: 4, terrain: 1, style: 0, hazards: 2 },
    { seed: 202, n: 2, terrain: 0, style: 1, hazards: 1 },
    { seed: 202, n: 7, terrain: 1, style: 1, hazards: 0 },
    { seed: 303, n: 5, terrain: 2, style: 2, hazards: 2 },
    { seed: 404, n: 3, terrain: 3, style: 0, hazards: 1 },
    { seed: 406, n: 6, terrain: 3, style: 1, hazards: 1 },
  ];
  for (const o of cases)
    test(`seed ${o.seed}, hole ${o.n + 1}, terrain ${o.terrain}, style ${o.style}`, () => {
      const log: string[] = [];
      const c = generateHole(o, (m) => log.push(m));
      expect(
        log.some((l) => l.startsWith("kept")),
        log.join("\n"),
      ).toBe(true);
      expect(
        problems(
          c,
          c.zones.some((z) => z.kind === "ramp"),
        ),
      ).toBeNull();
      expect(c.par).toBeGreaterThanOrEqual(2);
      expect(c.par).toBeLessThanOrEqual(7);
      if (o.terrain === 1) expect(c.theme).toBe("ice");
      if (o.terrain === 0) expect(c.theme).toBe("hills");
      if (o.terrain === 3) expect(c.theme).toBe("desert");
      if (o.terrain === 3) expect(c.zones.some((z) => z.kind === "water")).toBe(false);
      if (o.style === 1) expect(c.greens.every((g) => g.rim === false)).toBe(true);
      if (o.style === 0) expect(c.greens.every((g) => g.rim !== false)).toBe(true);
      const line = botLine(c).flat();
      const onLine = c.boxes.filter((b) => line.some((p) => p.x === b.x && p.y === b.y));
      expect(onLine.length).toBeGreaterThanOrEqual(1);
      expect(onLine.some((b) => c.boxes.some((o) => o !== b && Math.hypot(o.x - b.x, o.y - b.y) < 2.01))).toBe(true);
    }, 240_000);

  test("a seed's hole doesn't depend on what was generated before it (the caches)", async () => {
    const a = { seed: 101, n: 0, terrain: 0, style: 0, hazards: 1 },
      b = { seed: 101, n: 0, terrain: 1, style: 1, hazards: 2 };
    generateHole(a);
    const after = generateHole(b);
    vi.resetModules();
    const fresh = (await import("./gen")).generateHole(b);
    expect(after).toEqual(fresh);
  }, 120_000);
});
