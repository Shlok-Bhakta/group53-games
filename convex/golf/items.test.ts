import { describe, expect, test } from "vitest";
import { compile, POWERS, RARITY, rarityOf, usable, v, type Course, type Power, type Vec } from "./engine";
import { hyp } from "./dmath";
import {
  advance,
  afterPhase,
  applyCmd,
  newWorld,
  stepWorld,
  TELEPORT,
  TPS,
  type Ball,
  type Cmd,
  type Rules,
  type WorldState,
} from "./world";

const box = (x0: number, y0: number, x1: number, y1: number) => [v(x0, y0), v(x1, y0), v(x1, y1), v(x0, y1)];
const FIELD: Course = {
  id: "field",
  name: "Field",
  course: "Test",
  theme: "hills",
  par: 4,
  w: 80,
  h: 30,
  tee: v(4, 15),
  tees: [v(4, 10), v(4, 20)],
  cup: v(74, 15),
  off: "oob",
  greens: [{ poly: box(1, 1, 78, 29) }],
  zones: [{ kind: "water", poly: box(30, 1, 33, 29) }],
  walls: [{ pts: [v(50, 1), v(50, 29)], w: 0.4, h: 0.6, style: "wood" }],
  blocks: [],
  props: [],
  bumpers: [],
  movers: [],
  portals: [],
  wells: [],
  lamps: [],
  boxes: [v(20, 5)],
  mines: [],
};
const W = compile(FIELD);
const TURNS: Rules = { cap: 99, turns: true, knockFree: true, markR: 0, respawn: true, v: 2 };
const LIVE: Rules = { ...TURNS, turns: false };

let seq = 1;
const cmd = (tick: number, by: string, kind: Cmd["kind"], extra: Partial<Cmd> = {}): Cmd => ({ tick, by, seq: seq++, kind, ...extra });
function game(ids: string[], rules: Rules = TURNS): WorldState {
  const s = newWorld(FIELD, { rules, seed: 7 });
  ids.forEach((id, i) => applyCmd(s, FIELD, { tick: 0, by: id, seq: i, kind: "join" }));
  return s;
}
const ball = (s: WorldState, id: string) => s.balls.find((b) => b.id === id)!;
const put = (b: Ball, at: Vec) => Object.assign(b, { x: at.x, y: at.y, rest: { ...at }, safe: { ...at } });
const far = (a: Vec, b: Vec) => hyp(a.x - b.x, a.y - b.y);
const run = (s: WorldState, seconds: number, cmds: Cmd[] = []) => advance(s, W, s.tick + Math.round(TPS * seconds), cmds);
const at = (s: WorldState, seconds = 0) => s.tick + Math.round(TPS * seconds);
const evs = (s: WorldState, type: string, id?: string) => s.events.filter((e) => e.ev.type === type && (id === undefined || e.id === id));
const turn = (s: WorldState, id: string) => run(s, 0.01, [cmd(s.tick, id, "turn")]);
const shot = (s: WorldState, id: string, a: number, p: number) => cmd(s.tick, id, "shot", { a, p });

describe("boxes on a new hole", () => {
  const draws = (lucky: boolean) => {
    const got: Power[] = [];
    for (let k = 0; k < 400; k++) {
      const s = newWorld(FIELD, { rules: { ...LIVE, behind: lucky ? [`p${k}`] : [] } });
      applyCmd(s, FIELD, { tick: 0, by: `p${k}`, seq: 0, kind: "join" });
      Object.assign(ball(s, `p${k}`), { x: 20, y: 7, vx: 0, vy: -6, mode: "roll", seed: k * 7919 });
      for (let i = 0; i < TPS && ball(s, `p${k}`).bag.length === 0; i++) stepWorld(s, W);
      got.push(ball(s, `p${k}`).bag[0]);
    }
    return got;
  };
  const share = (items: Power[], tier: number) => items.filter((p) => rarityOf(p) === tier).length / items.length;

  test("give only the new items, mostly common and rarely legendary", () => {
    const got = draws(false);
    expect(got.every((p) => POWERS.includes(p))).toBe(true);
    expect(share(got, 0)).toBeGreaterThan(0.38);
    expect(share(got, 3)).toBeLessThan(0.11);
    expect(new Set(got).size).toBeGreaterThan(14);
  });

  test("give whoever's trailing better odds", () => {
    const even = draws(false),
      behind = draws(true);
    expect(share(behind, 3) + share(behind, 2)).toBeGreaterThan(share(even, 3) + share(even, 2) + 0.1);
  });

  test("every item has a tier", () => {
    for (const p of POWERS) expect(RARITY[p]).toBeDefined();
  });
});

describe("turn phases", () => {
  test("a shot item works before the shot and not after it", () => {
    const s = game(["a", "b"]);
    turn(s, "a");
    ball(s, "a").bag = ["rocket", "rocket"];
    run(s, 0.1, [cmd(s.tick, "a", "use", { i: 0 })]);
    expect(ball(s, "a").armed).toBe("rocket");
    run(s, 8, [shot(s, "a", 0, 0.3)]);
    expect(ball(s, "a").mode).toBe("aim");
    run(s, 0.1, [cmd(s.tick, "a", "use", { i: 0 })]);
    expect(ball(s, "a").bag).toEqual(["rocket"]);
  });

  test("an attack works after the shot, and holding one keeps the turn open until End turn", () => {
    const s = game(["a", "b"]);
    turn(s, "a");
    const a = ball(s, "a");
    a.bag = ["laser", "shove"];
    run(s, 8, [shot(s, "a", 0, 0.3)]);
    expect(afterPhase(s, a)).toBe(true);
    const b = ball(s, "b");
    put(b, v(a.x + 8, a.y));
    run(s, 3, [cmd(s.tick, "a", "fire", { i: 0, x: b.x, y: b.y })]);
    expect(evs(s, "pop", "b")).toHaveLength(1);
    expect(afterPhase(s, a)).toBe(true);
    run(s, 0.1, [cmd(s.tick, "a", "end")]);
    expect(afterPhase(s, a)).toBe(false);
    run(s, 0.1, [cmd(s.tick, "a", "fire", { i: 0, x: b.x, y: b.y })]);
    expect(a.bag).toEqual(["shove"]);
  });

  test("a command naming a different item than its slot holds does nothing", () => {
    const s = game(["a", "b"], LIVE);
    ball(s, "a").bag = ["mine", "laser"];
    run(s, 0.1, [cmd(s.tick, "a", "fire", { i: 0, item: "laser", x: 20, y: 20 })]);
    expect(ball(s, "a").bag).toEqual(["mine", "laser"]);
  });

  test("Mulligan only works after the shot, and gives the shot back", () => {
    const s = game(["a", "b"]);
    turn(s, "a");
    const a = ball(s, "a");
    a.bag = ["mulligan"];
    run(s, 0.1, [cmd(s.tick, "a", "use", { i: 0 })]);
    expect(a.bag).toEqual(["mulligan"]);
    const from = { x: a.x, y: a.y };
    run(s, 8, [shot(s, "a", 0, 0.5)]);
    expect(far(a, from)).toBeGreaterThan(3);
    run(s, 0.1, [cmd(s.tick, "a", "use", { i: 0 })]);
    expect(far(a, from)).toBeLessThan(0.01);
    expect(a.strokes).toBe(0);
    expect(a.turnShots).toBe(0);
    run(s, 8, [shot(s, "a", 0, 0.2)]);
    expect(a.strokes).toBe(1);
  });

  test("Brake and Jump work straight from the bag while rolling", () => {
    const s = game(["a", "b"]);
    turn(s, "a");
    const a = ball(s, "a");
    a.bag = ["brake"];
    expect(usable(a, "brake", true, true)).toBe(false);
    run(s, 0.3, [shot(s, "a", 0, 0.8)]);
    expect(a.mode).toBe("roll");
    run(s, 0.1, [cmd(s.tick, "a", "use", { i: 0 })]);
    run(s, 0.2);
    expect(a.mode).toBe("aim");
    expect(a.x).toBeLessThan(25);
  });

  test("only the player on turn can use items, except the Electromagnet", () => {
    const s = game(["a", "b"]);
    turn(s, "a");
    ball(s, "b").bag = ["laser", "shield"];
    run(s, 0.1, [cmd(s.tick, "b", "fire", { i: 0, x: 10, y: 10 })]);
    expect(ball(s, "b").bag).toEqual(["laser", "shield"]);
    run(s, 0.1, [cmd(s.tick, "b", "use", { i: 1 })]);
    expect(ball(s, "b").bag).toEqual(["laser"]);
    expect(ball(s, "b").shieldUntil).toBeGreaterThan(ball(s, "b").t);
  });

  test("the Electromagnet lasts until the end of its owner's next turn", () => {
    const s = game(["a", "b"]);
    turn(s, "a");
    ball(s, "b").bag = ["shield"];
    run(s, 0.1, [cmd(s.tick, "b", "use", { i: 0 })]);
    const shielded = () => ball(s, "b").shieldUntil > ball(s, "b").t;
    turn(s, "b");
    expect(shielded()).toBe(true);
    turn(s, "a");
    expect(shielded()).toBe(false);
  });

  test("a ball that sinks with an attack in hand waits at the cup for a parting shot", () => {
    const s = game(["a", "b"]);
    turn(s, "a");
    const a = ball(s, "a");
    a.bag = ["honey"];
    put(a, v(72, 15));
    run(s, 6, [shot(s, "a", 0, 0.12)]);
    expect(a.mode).toBe("sunk");
    expect(s.done).toHaveLength(0);
    run(s, 0.1, [cmd(s.tick, "a", "fire", { i: 0, x: 60, y: 15 })]);
    expect(s.patches.some((p) => p.kind === "honey")).toBe(true);
    turn(s, "b");
    expect(s.done!.map((d) => d.id)).toEqual(["a"]);
  });
});

describe("checkpoint pads", () => {
  test("a ball on its pad can't be shoved, teleported or robbed", () => {
    const s = game(["a", "b"]);
    turn(s, "a");
    const a = ball(s, "a"),
      b = ball(s, "b");
    put(a, v(12, 15));
    a.bag = ["shove", "teleport", "pickpocket"];
    b.bag = ["rocket"];
    const home = { ...b };
    for (let i = 0; i < 3; i++) run(s, 1, [cmd(s.tick, "a", "fire", { i: 0, x: b.x, y: b.y })]);
    expect(far(b, home)).toBeLessThan(0.01);
    expect(b.bag).toEqual(["rocket"]);
    expect(evs(s, "fizzle", "a").length).toBeGreaterThanOrEqual(2);
  });
});

describe("checkpoint pads, ball hits", () => {
  test("a shot rolls through a ball sitting on its pad", () => {
    const s = game(["a", "b"]);
    turn(s, "a");
    const a = ball(s, "a"),
      b = ball(s, "b");
    put(a, v(12, 15));
    const home = { x: b.home!.x, y: b.home!.y };
    put(b, home);
    run(s, 8, [shot(s, "a", Math.atan2(home.y - 15, home.x - 12), 0.4)]);
    expect(far(b, home)).toBeLessThan(0.01);
  });
});

describe("the Teleporter", () => {
  test("trades places with the first ball it hits, even beside the cup", () => {
    const s = game(["a", "b"]);
    turn(s, "a");
    const a = ball(s, "a"),
      b = ball(s, "b");
    put(a, v(62, 15));
    put(b, v(73, 15));
    a.bag = ["teleport"];
    run(s, 0.1, [cmd(s.tick, "a", "fire", { i: 0, x: 73, y: 15 })]);
    expect(far(a, v(73, 15))).toBeLessThan(0.01);
    expect(far(b, v(62, 15))).toBeLessThan(0.01);
  });

  test("falls short past its range", () => {
    const s = game(["a", "b"]);
    turn(s, "a");
    const a = ball(s, "a"),
      b = ball(s, "b");
    put(a, v(55, 15));
    put(b, v(55 + TELEPORT.range + 2, 15));
    a.bag = ["teleport"];
    run(s, 0.1, [cmd(s.tick, "a", "fire", { i: 0, x: b.x, y: b.y })]);
    expect(far(a, v(55, 15))).toBeLessThan(0.01);
    expect(a.bag).toEqual([]);
  });

  test("an Electromagnet sends it back", () => {
    const s = game(["a", "b"]);
    turn(s, "a");
    const a = ball(s, "a"),
      b = ball(s, "b");
    put(a, v(55, 15));
    put(b, v(62, 15));
    b.bag = ["shield"];
    a.bag = ["teleport"];
    run(s, 0.1, [cmd(s.tick, "b", "use", { i: 0 }), cmd(at(s, 0.05), "a", "fire", { i: 0, x: 62, y: 15 })]);
    expect(far(a, v(55, 15))).toBeLessThan(0.01);
    expect(evs(s, "reflect", "b")).toHaveLength(1);
  });
});

describe("Ghost", () => {
  test("passes through walls and water and stops on the far side", () => {
    const s = game(["a", "b"]);
    turn(s, "a");
    const a = ball(s, "a");
    put(a, v(26, 15));
    a.bag = ["phase"];
    run(s, 0.1, [cmd(s.tick, "a", "use", { i: 0 })]);
    run(s, 10, [shot(s, "a", 0, 0.75)]);
    expect(a.mode).toBe("aim");
    expect(a.x).toBeGreaterThan(50);
    expect(evs(s, "pop", "a")).toHaveLength(0);
  });

  test("blows up and costs a stroke if it stops in the water", () => {
    const s = game(["a", "b"]);
    turn(s, "a");
    const a = ball(s, "a");
    put(a, v(27, 15));
    a.bag = ["phase"];
    run(s, 0.1, [cmd(s.tick, "a", "use", { i: 0 })]);
    run(s, 10, [shot(s, "a", 0, 0.24)]);
    expect(evs(s, "pop", "a")).toHaveLength(1);
    expect(a.strokes).toBe(2);
    expect(far(a, a.home!)).toBeLessThan(1.5);
  });
});

describe("Freeze", () => {
  test("ices balls so their next shot carries about half as far", () => {
    const carry = (iced: boolean) => {
      const s = game(["a", "b"]);
      turn(s, "a");
      const a = ball(s, "a"),
        b = ball(s, "b");
      put(b, v(52, 15));
      a.bag = ["freeze"];
      if (iced) run(s, 0.1, [cmd(s.tick, "a", "fire", { i: 0, x: 52, y: 15 })]);
      turn(s, "b");
      run(s, 10, [shot(s, "b", 0, 0.3)]);
      return b.x - 52;
    };
    const plain = carry(false),
      iced = carry(true);
    expect(iced / plain).toBeGreaterThan(0.35);
    expect(iced / plain).toBeLessThan(0.65);
  });

  test("turns water to ice for two of its owner's turns", () => {
    const s = game(["a", "b"]);
    turn(s, "a");
    ball(s, "a").bag = ["freeze"];
    run(s, 0.1, [cmd(s.tick, "a", "fire", { i: 0, x: 31, y: 15 })]);
    const ice = () => s.patches.some((p) => p.kind === "ice");
    for (const who of ["b", "a", "b"]) {
      turn(s, who);
      expect(ice()).toBe(true);
    }
    turn(s, "a");
    expect(ice()).toBe(false);
  });
});

describe("things you place", () => {
  test("a Bumper bounces balls, shrinks with each hit and goes after three", () => {
    const s = game(["a", "b"], LIVE);
    const a = ball(s, "a");
    put(a, v(12, 15));
    a.bag = ["bumper"];
    run(s, 0.1, [cmd(s.tick, "a", "fire", { i: 0, x: 18, y: 15 })]);
    const bumper = () => s.patches.find((p) => p.kind === "bumper");
    expect(bumper()?.uses).toBe(3);
    for (let k = 0; k < 3; k++) {
      put(a, v(12, 15));
      run(s, 6, [shot(s, "a", 0, 0.4)]);
      expect(a.x).toBeLessThan(18);
    }
    expect(bumper()).toBeUndefined();
  });

  test("a Boost Pad launches balls along it three times", () => {
    const s = game(["a", "b"], LIVE);
    const a = ball(s, "a");
    put(a, v(54, 15));
    a.bag = ["pad"];
    run(s, 0.1, [cmd(s.tick, "a", "fire", { i: 0, x: 58, y: 15 })]);
    const pad = () => s.patches.find((p) => p.kind === "pad");
    expect(pad()?.uses).toBe(3);
    put(a, v(54, 15));
    run(s, 8, [shot(s, "a", 0, 0.2)]);
    expect(a.x).toBeGreaterThan(64);
    expect(pad()?.uses).toBe(2);
  });

  test("can't go by the cup", () => {
    const s = game(["a", "b"], LIVE);
    ball(s, "a").bag = ["bumper"];
    run(s, 0.1, [cmd(s.tick, "a", "fire", { i: 0, x: 73, y: 15 })]);
    expect(ball(s, "a").bag).toEqual(["bumper"]);
    expect(s.patches).toHaveLength(0);
  });

  test("Honey lasts two of its owner's turns", () => {
    const s = game(["a", "b"]);
    turn(s, "a");
    ball(s, "a").bag = ["honey"];
    run(s, 0.1, [cmd(s.tick, "a", "fire", { i: 0, x: 40, y: 15 })]);
    turn(s, "b");
    turn(s, "a");
    expect(s.patches).toHaveLength(1);
    turn(s, "b");
    turn(s, "a");
    expect(s.patches).toHaveLength(0);
  });

  test("Gust sets the wind until its owner's next turn", () => {
    const s = game(["a", "b"]);
    turn(s, "a");
    ball(s, "a").bag = ["gust"];
    run(s, 0.1, [cmd(s.tick, "a", "fire", { i: 0, x: 4, y: 5 })]);
    expect(s.patches.find((p) => p.kind === "wind")?.dir?.y).toBeLessThan(-0.9);
    turn(s, "b");
    expect(s.patches).toHaveLength(1);
    turn(s, "a");
    expect(s.patches).toHaveLength(0);
  });
});
