import { describe, expect, test } from "vitest";
import { compile, groundAt, HAZARDS, inPoly, poseOf, standable, v, type Course, type Vec } from "./engine";
import { reachable } from "./distance";
import { asPlayed, joinRooms } from "./chain";
import { buildHole, roomOf } from "./build";
import { problems } from "./gen";
import { withTees } from "./holes";

const box = (x0: number, y0: number, x1: number, y1: number) => [v(x0, y0), v(x1, y0), v(x1, y1), v(x0, y1)];
function room(extra: Partial<Course>): Course {
  return withTees({
    id: "room",
    name: "Room",
    course: "Test",
    theme: "hills",
    par: 2,
    w: 20,
    h: 30,
    tee: v(10, 25),
    cup: v(10, 6),
    off: "oob",
    greens: [{ poly: box(3, 3, 17, 28) }],
    zones: [],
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
    ...extra,
  });
}
const far = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y);

describe("joining rooms into a marathon", () => {
  test("the next hole starts at the last cup, through a gap in the wall, into the next room", () => {
    const a = room({ bumpers: [{ at: v(7, 15), r: 0.8, kick: 5 }] });
    const b = room({ name: "Next", par: 3, boxes: [v(10, 14)], bumpers: [{ at: v(12, 12), r: 0.8, kick: 5 }] });
    const c = joinRooms(a, b);
    const w = compile(c);
    expect(c.name).toBe("Next");
    expect(c.par).toBe(4);
    expect(c.gates).toHaveLength(1);
    expect(c.bumpers).toHaveLength(2);
    expect(c.boxes).toHaveLength(2);
    expect(c.tees!.length).toBeGreaterThanOrEqual(3);
    expect(far(c.tee, c.cup)).toBeGreaterThan(19 + 6);
    expect(c.tee.x).toBeCloseTo(c.cup.x, 6);
    expect(c.tee.y - c.cup.y).toBeGreaterThan(25);
    expect(reachable(c, w, c.tee.x, c.tee.y)).toBe(true);
    expect(problems(c)).toBeNull();
    const [p, q] = c.gates![0];
    const door = v((p.x + q.x) / 2, (p.y + q.y) / 2);
    expect(HAZARDS).not.toContain(groundAt(w, door));
    expect(far(p, q)).toBeGreaterThan(3);
    const [cp, ...more] = c.checkpoints ?? [];
    expect(more).toEqual([]);
    expect(far(cp, c.cup)).toBeCloseTo(far(b.tee, b.cup), 6);
    expect(standable(w, cp)).toBe(true);
    expect(joinRooms(a, b)).toEqual(c);
  });

  test("a cup by a side wall opens that wall, and the next room is turned to meet it, slopes and all", () => {
    const a = room({ cup: v(14.5, 15) });
    const b = room({
      zones: [{ kind: "slope", poly: box(3, 12, 17, 18), dir: v(0, -1), strength: 5 }],
      wind: { dir: v(0, -1), strength: 4 },
    });
    const c = joinRooms(a, b);
    expect(c.gates).toHaveLength(1);
    expect(c.wind).toEqual({ dir: { x: 1, y: 0 }, strength: 4 });
    expect(c.cup.x - c.tee.x).toBeGreaterThan(20);
    expect(Math.abs(c.cup.y - c.tee.y)).toBeLessThan(1e-6);
    const slope = c.zones.find((z) => z.kind === "slope");
    expect(slope?.kind === "slope" && slope.dir).toEqual({ x: 1, y: 0 });
    expect(reachable(c, compile(c), c.tee.x, c.tee.y)).toBe(true);
  });

  test("the old cup's bowl is filled in so there's room to tee up on it", () => {
    const bowl = { kind: "mound" as const, poly: box(7, 3, 13, 9), center: v(10, 6), radius: 3, strength: -4 };
    const c = joinRooms(room({ zones: [bowl] }), room({}));
    expect(c.gates).toHaveLength(1);
    expect(c.zones.some((z) => z.kind === "mound")).toBe(false);
  });

  test("a room with no way to the next one is played on its own", () => {
    const walledIn = room({ greens: [{ poly: box(3, 3, 17, 28) }], tee: v(10, 25), cup: v(10, 6) });
    const nowhere = { ...walledIn, greens: [] };
    expect(joinRooms(nowhere, walledIn)).toBe(walledIn);
  });

  test("a generated marathon: every hole after the first is its room joined to the one before", () => {
    const s = { course: 0, style: 0, chain: 1, holes: 3, terrain: 0, hazards: 1, seed: 3, boxes: 2 };
    const rooms = [0, 1, 2].map((n) => roomOf(s, n));
    const holes: Course[] = [];
    rooms.forEach((made, n) => holes.push(buildHole(s, n, `m:test:${n}`, made, n ? asPlayed(rooms[n - 1], holes[n - 1]) : undefined)));
    expect(holes[0].gates).toBeUndefined();
    for (const n of [1, 2]) {
      const c = holes[n];
      expect(c.gates, `hole ${n + 1}`).toHaveLength(1);
      expect(c.name).toBe(rooms[n].name);
      expect(c.par).toBe(rooms[n].par + 1);
      expect(c.bumpers.length).toBe(rooms[n].bumpers.length + rooms[n - 1].bumpers.length);
      expect(
        problems(
          c,
          c.zones.some((z) => z.kind === "ramp"),
        ),
      ).toBeNull();
    }
    expect(buildHole(s, 1, "m:test:1", rooms[1])).toEqual(holes[1]);
  }, 240_000);

  test("a room of another terrain keeps its own look and its own ground", () => {
    const a = room({ theme: "ice", surface: "packed", zones: [{ kind: "ice", poly: box(5, 16, 15, 20) }] });
    const b = room({ name: "Next" });
    const c = joinRooms(a, b);
    const w = compile(c);
    expect(c.gates).toHaveLength(1);
    expect(c.theme).toBe("hills");
    expect(c.areas).toHaveLength(1);
    const [area] = c.areas!;
    expect(area.theme).toBe("ice");
    expect(area.surface).toBe("packed");
    expect(inPoly(c.tee, area.poly)).toBe(true);
    expect(inPoly(c.cup, area.poly)).toBe(false);
    expect(c.zones[0]).toEqual({ kind: "packed", poly: area.poly });
    expect(groundAt(w, v(c.tee.x, c.tee.y + 4))).toBe("packed");
    expect(groundAt(w, c.cup)).toBe("green");
    const ice = c.zones.find((z) => z.kind === "ice")!;
    const mid = ice.poly.reduce((m, p) => v(m.x + p.x / ice.poly.length, m.y + p.y / ice.poly.length), v(0, 0));
    expect(groundAt(w, mid)).toBe("ice");
    const [from, to] = area.fade!;
    const [p, q] = c.gates![0];
    expect(far(from, v((p.x + q.x) / 2, (p.y + q.y) / 2))).toBeLessThan(1e-6);
    const tee = c.checkpoints![0];
    expect(far(from, to) + far(to, tee)).toBeCloseTo(far(from, tee), 6);
    expect(far(to, tee)).toBeLessThan(far(from, tee));
  });

  test("rooms of the same terrain join with no areas and no extra ground", () => {
    const c = joinRooms(room({}), room({ name: "Next" }));
    expect(c.areas).toBeUndefined();
    expect(c.zones).toEqual([]);
  });

  test("the same ground under another look is only an area, not a new zone", () => {
    const c = joinRooms(room({ theme: "desert" }), room({ name: "Next" }));
    expect(c.areas?.map((x) => x.theme)).toEqual(["desert"]);
    expect(c.zones).toEqual([]);
  });

  test("only the room just played is an area: an earlier join never leaks into the next hole", () => {
    const a = room({ theme: "ice", surface: "packed" });
    const b = room({ name: "Second", theme: "desert", cup: v(14.5, 15) });
    const third = room({ name: "Third" });
    const first = joinRooms(a, b);
    expect(first.areas?.map((x) => x.theme)).toEqual(["ice"]);
    const second = joinRooms(asPlayed(b, first), third);
    expect(second.areas?.map((x) => x.theme)).toEqual(["desert"]);
    expect(second.zones.filter((z) => z.kind === "packed")).toEqual([]);
  });

  test("the doorway into the next room slides open and shut, so the shot through has to be timed", () => {
    const c = joinRooms(room({}), room({ name: "Next" }));
    const door = c.movers.find((m) => m.kind === "door");
    if (door?.kind !== "door") throw new Error("no door");
    expect([door.a, door.b]).toEqual(c.gates![0]);
    const states = new Set<boolean>();
    for (let t = 0; t < door.period; t += 0.05) {
      const pose = poseOf(door, t);
      if (pose.kind === "door") states.add(pose.closed);
    }
    expect(states).toEqual(new Set([true, false]));
  });

  test("the room you just finished is the same way round when the next hole opens from it", () => {
    const a = room({ cup: v(14.5, 15), bumpers: [{ at: v(6, 9), r: 0.8, kick: 5 }] });
    const b = room({ bumpers: [{ at: v(13, 20), r: 0.8, kick: 5 }] });
    const c = room({ name: "Third" });
    const first = joinRooms(a, b);
    expect(first.turned).toBe(1);
    const second = joinRooms(asPlayed(b, first), c);
    const inFirst = v(first.bumpers[1].at.x - first.cup.x, first.bumpers[1].at.y - first.cup.y);
    const inSecond = v(second.bumpers[0].at.x - second.tee.x, second.bumpers[0].at.y - second.tee.y);
    expect(inSecond.x).toBeCloseTo(inFirst.x, 6);
    expect(inSecond.y).toBeCloseTo(inFirst.y, 6);
  });
});
