import { describe, expect, test, vi } from "vitest";
import { botLine, generateHole, problems } from "./gen";
import { compile, DT, groundAt, HAZARDS, newSim, shoot, step } from "./engine";
import { distanceField } from "./distance";

describe("generated holes", () => {
  const cases = [
    { seed: 101, n: 0, terrain: 0, style: 0, hazards: 1 },
    { seed: 101, n: 4, terrain: 1, style: 0, hazards: 2 },
    { seed: 202, n: 2, terrain: 0, style: 1, hazards: 1 },
    { seed: 202, n: 7, terrain: 1, style: 1, hazards: 0 },
    { seed: 303, n: 5, terrain: 2, style: 2, hazards: 2 },
    { seed: 404, n: 3, terrain: 3, style: 0, hazards: 1 },
    { seed: 404, n: 6, terrain: 3, style: 1, hazards: 1 },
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
      expect(generateHole(o)).toEqual(c);
      const line = botLine(c).flat();
      const onLine = c.boxes.filter((b) => line.some((p) => p.x === b.x && p.y === b.y));
      expect(onLine.length).toBeGreaterThanOrEqual(1);
      expect(onLine.some((b) => c.boxes.some((o) => o !== b && Math.hypot(o.x - b.x, o.y - b.y) < 2.01))).toBe(true);
    }, 240_000);

  test("a course's holes aren't all the same shape", () => {
    const names = new Set<string>();
    const shapes = new Set<string>();
    const winds = new Set<string>();
    for (let n = 0; n < 5; n++) {
      const log: string[] = [];
      const c = generateHole({ seed: 7, n, terrain: 0, style: 0, hazards: 1 }, (m) => log.push(m));
      winds.add(c.wind ? `${c.wind.dir.x},${c.wind.dir.y},${c.wind.strength}` : "calm");
      if (c.wind) expect(Math.hypot(c.wind.dir.x, c.wind.dir.y)).toBeCloseTo(1, 5);
      names.add(c.name);
      shapes.add(log.find((l) => l.startsWith("kept"))!.split(" ")[1]);
    }
    expect(shapes.size).toBeGreaterThanOrEqual(3);
    expect(winds.size).toBeGreaterThanOrEqual(2);
    expect(names.size).toBeGreaterThanOrEqual(4);
  }, 120_000);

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

describe("set pieces", () => {
  const made = (seed: number, n: number, style = 0) => {
    const log: string[] = [];
    const c = generateHole({ seed, n, terrain: 0, style, hazards: 1 }, (m) => log.push(m));
    return { c, kind: log.find((l) => l.startsWith("kept"))?.split(" ")[1] };
  };
  const apart = (c: { tee: { x: number; y: number }; cup: { x: number; y: number } }) => Math.hypot(c.tee.x - c.cup.x, c.tee.y - c.cup.y);
  const between = (c: { tee: { x: number; y: number }; cup: { x: number; y: number } }) => ({
    x: (c.tee.x + c.cup.x) / 2,
    y: (c.tee.y + c.cup.y) / 2,
  });

  test("plinko: rows of pegs down a slope that runs to the cup", () => {
    const { c, kind } = made(2, 6);
    expect(kind).toBe("plinko");
    const slope = c.zones.find((z) => z.kind === "slope");
    expect(slope?.kind === "slope" && slope.dir.y < 0 && slope.strength > 0.85 * 4.6).toBe(true);
    expect(c.cup.y).toBeLessThan(c.tee.y);
    expect(c.bumpers.length).toBeGreaterThan(8);
  }, 120_000);

  test("horseshoe: the cup is a hop across the water from the tee, and a long walk round", () => {
    const { c, kind } = made(6, 4);
    expect(kind).toBe("horseshoe");
    const w = compile(c);
    expect(apart(c)).toBeLessThan(20);
    expect(groundAt(w, between(c))).toBe("water");
    expect(distanceField(c, w)(c.tee.x, c.tee.y)).toBeGreaterThan(apart(c) * 2);
  }, 120_000);

  test("a cape fairway bends back round a bay to a green near the tee", () => {
    const { c, kind } = made(1, 1, 1);
    expect(kind).toBe("fairway-cape");
    const w = compile(c);
    expect(HAZARDS).toContain(groundAt(w, between(c)));
    expect(distanceField(c, w)(c.tee.x, c.tee.y)).toBeGreaterThan(apart(c) * 2);
    expect(problems(c)).toBeNull();
  }, 120_000);

  test("an island green is still joined to the land by a causeway", () => {
    const { c, kind } = made(2, 0, 1);
    expect(kind).toBe("fairway-island");
    expect(c.greens.length).toBeGreaterThan(1);
    expect(problems(c)).toBeNull();
  }, 120_000);

  test("islands: a straight shot through the boost and off the ramp lands on the next one", () => {
    const { c, kind } = made(1, 3);
    expect(kind).toBe("islands");
    const w = compile(c);
    const ramp = c.zones.find((z) => z.kind === "ramp")!;
    const lip = Math.min(...ramp.poly.map((p) => p.y));
    const lands = [0.5, 0.66, 0.84].some((power) => {
      const sim = newSim(c);
      shoot(sim, -Math.PI / 2, power);
      for (let i = 0; i < 12 / DT && sim.mode === "roll"; i++) step(sim, w);
      return sim.mode === "aim" && sim.y < lip - 4 && sim.strokes === 1;
    });
    expect(lands).toBe(true);
  }, 120_000);

  test("a long hill keeps both its ends on the board when the hole is framed", () => {
    const { c } = made(1, 8);
    const long = c.zones.flatMap((z) => (z.kind === "mound" && z.to ? [z] : []));
    expect(long.length).toBe(1);
    const onBoard = (p: { x: number; y: number }) => p.x > 0 && p.x < c.w && p.y > 0 && p.y < c.h;
    expect(onBoard(long[0].center) && onBoard(long[0].to!)).toBe(true);
    expect(Math.hypot(long[0].to!.x - long[0].center.x, long[0].to!.y - long[0].center.y)).toBeGreaterThan(5);
  }, 120_000);

  test("rocks and bushes are solid, on dry ground, and something to bank off", () => {
    const { c } = made(1, 2);
    expect(c.props.length).toBeGreaterThan(2);
    const w = compile(c);
    for (const p of c.props) {
      expect(p.solid).toBe(true);
      expect(HAZARDS).not.toContain(groundAt(w, p.at));
    }
    const rock = c.props[0];
    const sim = newSim(c);
    Object.assign(sim, { x: rock.at.x, y: rock.at.y + rock.r + 2, rest: { x: rock.at.x, y: rock.at.y + rock.r + 2 } });
    shoot(sim, -Math.PI / 2, 0.3);
    let bounced = false;
    for (let i = 0; i < 2 / DT && sim.mode === "roll"; i++) {
      step(sim, w);
      bounced ||= sim.vy > 0;
    }
    expect(bounced).toBe(true);
  }, 120_000);
});
