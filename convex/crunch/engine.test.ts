import { describe, expect, test } from "vitest";
import {
  ANGEL_LEAST,
  COFFEE,
  GENS,
  MEETING_CAP,
  NIGHT_MIN,
  OPS,
  OP_KEYS,
  PERKS,
  PERKS_OFFERED,
  PERK_KEYS,
  PUSH_CAP,
  REWRITE_MIN,
  SLOW_CAP,
  SPRINT_MIN,
  START_BANK,
  UPGRADES,
  act,
  alive,
  bestOffer,
  canRewrite,
  cantOp,
  closeSprint,
  coffeePerSprint,
  genCost,
  genRate,
  isOp,
  isPerk,
  lastSprint,
  leave,
  minutesAhead,
  minutesFor,
  newGame,
  nightCost,
  offers,
  opCost,
  openUpgrades,
  opsOpen,
  pickPerks,
  pushTake,
  rateOf,
  rustAt,
  shipped,
  sprintDone,
  standing,
  standings,
  startedSprint,
  tapPower,
  upgradeOf,
  waitingOn,
  watched,
  worthIt,
  type Action,
  type CrunchState,
  type Desk,
  type Landed,
  type Op,
  type OpKey,
  type PerkKey,
  type Round,
  type Rules,
} from "./engine";
import { clock, opLine, placeOf, short, sprintPush } from "./text";

const fixed =
  (n = 0.42) =>
  () =>
    n;
const RULES: Rules = { sprints: 6, ops: true };

type Setup = { sprint?: number; scores?: number[]; rules?: Partial<Rules>; perks?: PerkKey[] };

function table(n: number, how: Setup = {}) {
  const g = newGame(n, { ...RULES, ...how.rules }, fixed());
  const sprint = how.sprint ?? 0;
  const s: CrunchState = {
    ...g.s,
    sprint,
    perks: how.perks ?? g.s.perks,
    players: g.s.players.map((p, i) => ({ ...p, score: how.scores?.[i] ?? 0 })),
  };
  return { s, desks: g.desks.map((d) => ({ ...d, sprint })) };
}

const fresh = (over: Partial<Desk> = {}): Desk => ({ ...newGame(1, RULES, fixed()).desks[0], ...over });
const wrote = (lines: number, over: Partial<Desk> = {}): Desk =>
  fresh({ made: lines, shipped: lines, bank: lines, left: 0, done: true, ...over });
const team = (counts: Record<string, number>) => GENS.map((g) => counts[g.key] ?? 0);
const go = (s: CrunchState, desk: Desk, seat: number, ...actions: Action[]) => actions.reduce((d, a) => act(s, d, seat, a), desk);
const lined = (op: OpKey, target = -1, cost = OPS[op].cost): Op => ({ op, target, cost });
const refusal = (s: CrunchState, desk: Desk, seat: number, a: Action) => {
  try {
    act(s, desk, seat, a);
  } catch (e) {
    return (e as Error).message;
  }
  return null;
};

describe("a new game", () => {
  test("everyone starts at the same empty desk", () => {
    const { s, desks } = newGame(3, RULES, fixed());
    expect(desks).toHaveLength(3);
    for (const d of desks) {
      expect(d).toEqual({
        sprint: 0,
        seq: 0,
        bank: START_BANK,
        shipped: 0,
        made: 0,
        lastMade: 0,
        left: SPRINT_MIN,
        coffee: COFFEE,
        gens: [0, 0, 0, 0, 0, 0, 0, 0],
        ups: [],
        rust: 1,
        rewrites: 0,
        perk: null,
        ops: [],
        slow: 0,
        done: false,
      });
    }
    expect(desks[0].gens).not.toBe(desks[1].gens);
    expect(s).toMatchObject({ rules: RULES, sprint: 0, over: false, deadline: null, history: [] });
    expect(s.players).toEqual([0, 1, 2].map(() => ({ score: 0, rate: 1, gens: [0, 0, 0, 0, 0, 0, 0, 0], rust: 1, done: false })));
    expect(s.perks).toEqual(["blackhat", "flow", "hotkeys"]);
  });

  test("the numbers the rest of these tests lean on", () => {
    expect([SPRINT_MIN, COFFEE, START_BANK, REWRITE_MIN, NIGHT_MIN]).toEqual([480, 40, 50, 240, 30]);
    expect(GENS.map((g) => g.key)).toEqual(["duck", "intern", "junior", "senior", "agent", "farm", "datacenter", "dyson"]);
    expect(OP_KEYS).toEqual(["push", "conflict", "meeting", "poach", "firewall"]);
    expect(PERK_KEYS).toHaveLength(8);
    expect(new Set(UPGRADES.map((u) => u.key)).size).toBe(UPGRADES.length);
    expect(UPGRADES).toHaveLength(GENS.length * 3 + 8);
  });

  test("who the sprint is waiting on", () => {
    const { s } = table(3);
    expect(alive(s)).toEqual([0, 1, 2]);
    expect(waitingOn(s)).toEqual([0, 1, 2]);
    expect(sprintDone(s)).toBe(false);
    const one = shipped(s, 1);
    expect(s.players[1].done, "the state isn't changed in place").toBe(false);
    expect(waitingOn(one)).toEqual([0, 2]);
    const all = shipped(shipped(one, 0), 2);
    expect(waitingOn(all)).toEqual([]);
    expect(sprintDone(all)).toBe(true);
    expect(waitingOn({ ...s, over: true })).toEqual([]);
    expect(sprintDone({ ...all, over: true })).toBe(false);
  });

  test("perks on offer are three different ones, whatever the dice say", () => {
    for (const n of [0, 0.1, 0.25, 0.42, 0.5, 0.77, 0.999]) {
      const perks = pickPerks(fixed(n));
      expect(perks).toHaveLength(PERKS_OFFERED);
      expect(new Set(perks).size).toBe(PERKS_OFFERED);
      for (const p of perks) expect(PERK_KEYS).toContain(p);
    }
    expect(isPerk("flow")).toBe(true);
    expect(isPerk("nope")).toBe(false);
    expect(isOp("poach")).toBe(true);
    expect(isOp("nope")).toBe(false);
  });
});

describe("running the clock and tapping", () => {
  test("a minute run writes a minute of lines into the bank, the score and this sprint", () => {
    const { s, desks } = table(2);
    const d = act(s, desks[0], 0, { t: "run", min: 10 });
    expect(d).toMatchObject({ bank: 60, shipped: 10, made: 10, left: 470, seq: 1, coffee: COFFEE });
    expect(act(s, d, 0, { t: "run", min: 2.9 }), "part minutes are dropped").toMatchObject({ left: 468, made: 12, seq: 2 });
    expect(desks[0], "the desk handed in is untouched").toEqual(fresh());
  });

  test("a run pays the rate of the whole team", () => {
    const { s } = table(2);
    const d = act(s, fresh({ gens: team({ duck: 2, intern: 1 }) }), 0, { t: "run", min: 100 });
    expect(d.made).toBeCloseTo((1 + 2 * 0.15 + 0.9) * 100, 6);
    expect(d.left).toBe(380);
  });

  test("no running more minutes than are left, or less than one", () => {
    const { s, desks } = table(2);
    for (const min of [0, -3, 0.5, Number.NaN, 481, Number.POSITIVE_INFINITY])
      expect(refusal(s, desks[0], 0, { t: "run", min }), String(min)).toBe("Not that many minutes left.");
    expect(act(s, desks[0], 0, { t: "run", min: 480 }).left).toBe(0);
    expect(refusal(s, fresh({ left: 0 }), 0, { t: "run", min: 1 })).toBe("Not that many minutes left.");
  });

  test("a tap is a line plus a quarter minute of work, and costs a coffee", () => {
    const { s, desks } = table(2);
    expect(tapPower(desks[0])).toBe(1.25);
    const d = act(s, desks[0], 0, { t: "tap", n: 4 });
    expect(d).toMatchObject({ bank: 55, shipped: 5, made: 5, coffee: 36, left: 480, seq: 1 });
    expect(tapPower(fresh({ gens: team({ intern: 10 }) }))).toBeCloseTo(1 + 0.25 * 10, 9);
    expect(act(s, desks[0], 0, { t: "tap", n: 40 }).coffee).toBe(0);
  });

  test("no tapping without coffee", () => {
    const { s, desks } = table(2);
    for (const n of [0, -1, 0.9, Number.NaN, 41]) expect(refusal(s, desks[0], 0, { t: "tap", n }), String(n)).toBe("Out of coffee.");
    expect(refusal(s, fresh({ coffee: 0 }), 0, { t: "tap", n: 1 })).toBe("Out of coffee.");
  });
});

describe("hiring", () => {
  test("a hire leaves the bank, never the score, and raises the rate", () => {
    const { s, desks } = table(2);
    const d = act(s, desks[0], 0, { t: "buy", gen: 0, n: 1 });
    expect(d).toMatchObject({ bank: 38, shipped: 0, made: 0, left: 480 });
    expect(d.gens).toEqual(team({ duck: 1 }));
    expect(rateOf(d)).toBeCloseTo(1.15, 9);
    expect(desks[0].gens, "the old desk keeps its own team").toEqual(team({}));
  });

  test("each one costs 15% more than the last, rounded up", () => {
    const d = fresh();
    expect(genCost(d, 0)).toBe(12);
    expect(genCost(fresh({ gens: team({ duck: 1 }) }), 0)).toBe(14);
    expect(genCost(fresh({ gens: team({ duck: 2 }) }), 0)).toBe(16);
    expect(genCost(fresh({ gens: team({ duck: 3 }) }), 0)).toBe(19);
    expect(genCost(d, 0, 3)).toBe(12 + 14 + 16);
    expect(GENS.map((_, g) => genCost(d, g))).toEqual(GENS.map((g) => g.cost));
  });

  test("several at once, as long as the bank covers all of them", () => {
    const { s, desks } = table(2);
    const d = act(s, desks[0], 0, { t: "buy", gen: 0, n: 3 });
    expect(d.bank).toBe(8);
    expect(d.gens[0]).toBe(3);
    expect(act(s, desks[0], 0, { t: "buy", gen: 0, n: 2.7 }).gens[0], "part hires are dropped").toBe(2);
    expect(refusal(s, desks[0], 0, { t: "buy", gen: 0, n: 4 })).toBe("Not enough lines.");
    expect(refusal(s, desks[0], 0, { t: "buy", gen: 1, n: 1 })).toBe("Not enough lines.");
    expect(act(s, fresh({ bank: 90 }), 0, { t: "buy", gen: 1, n: 1 }).bank).toBe(0);
  });

  test("nothing that isn't for hire", () => {
    const { s } = table(2);
    const rich = fresh({ bank: 1e15 });
    for (const [gen, n] of [
      [8, 1],
      [-1, 1],
      [1.5, 1],
      [Number.NaN, 1],
      [0, 0],
      [0, -2],
      [0, Number.NaN],
      [0, 101],
    ])
      expect(refusal(s, rich, 0, { t: "buy", gen, n }), `${gen} x${n}`).toBe("That's not for hire.");
    expect(act(s, rich, 0, { t: "buy", gen: 0, n: 100 }).gens[0]).toBe(100);
  });

  test("Hiring Spree takes 15% off every hire this sprint", () => {
    const { s } = table(2, { perks: ["sale", "flow", "vpn"] });
    const d = act(s, fresh(), 0, { t: "perk", perk: "sale" });
    expect(genCost(d, 0)).toBe(11);
    expect(genCost(d, 0, 3)).toBe(11 + 12 + 14);
    expect(genCost(d, 1)).toBe(77);
    expect(act(s, d, 0, { t: "buy", gen: 0, n: 3 }).bank).toBe(50 - 37);
    expect(upgradeOf("keyboard")!.cost, "upgrades aren't on sale").toBe(400);
    expect(refusal(s, { ...d, bank: 399 }, 0, { t: "up", key: "keyboard" })).toBe("Not enough lines.");
  });
});

describe("upgrades", () => {
  test("a team's upgrades open at 1, 10 and 25 of them", () => {
    expect(openUpgrades(fresh()).map((u) => u.key)).toEqual([
      "keyboard",
      "split",
      "vim",
      "espresso",
      "coldbrew",
      "darkmode",
      "monorepo",
      "tabs",
    ]);
    const open = (ducks: number) =>
      openUpgrades(fresh({ gens: team({ duck: ducks }) }))
        .map((u) => u.key)
        .filter((k) => k.startsWith("duck"));
    expect(open(1)).toEqual(["duck1"]);
    expect(open(9)).toEqual(["duck1"]);
    expect(open(10)).toEqual(["duck1", "duck2"]);
    expect(open(24)).toEqual(["duck1", "duck2"]);
    expect(open(25)).toEqual(["duck1", "duck2", "duck3"]);
    expect(["duck1", "duck2", "duck3"].map((k) => upgradeOf(k)!.cost)).toEqual([96, 720, 7200]);
    expect(upgradeOf("dyson3")).toMatchObject({ gen: 7, needs: 25, cost: 150_000_000 * 600, name: "Matrioshka Brain" });
    expect(upgradeOf("nope")).toBeUndefined();
  });

  test("each of a team's upgrades doubles what that team writes", () => {
    const { s } = table(2);
    let d = fresh({ bank: 1e6, gens: team({ duck: 25, intern: 1 }) });
    expect(rateOf(d)).toBeCloseTo(1 + 25 * 0.15 + 0.9, 9);
    d = act(s, d, 0, { t: "up", key: "duck1" });
    expect(d.bank).toBe(1e6 - 96);
    expect(d.ups).toEqual(["duck1"]);
    expect(genRate(d, 0)).toBeCloseTo(0.3, 9);
    expect(genRate(d, 1), "only its own team").toBeCloseTo(0.9, 9);
    d = go(s, d, 0, { t: "up", key: "duck2" }, { t: "up", key: "duck3" });
    expect(genRate(d, 0)).toBeCloseTo(1.2, 9);
    expect(rateOf(d)).toBeCloseTo(1 + 25 * 1.2 + 0.9, 9);
  });

  test("an upgrade has to be open, unowned and paid for", () => {
    const { s } = table(2);
    expect(refusal(s, fresh({ bank: 1e6 }), 0, { t: "up", key: "duck1" })).toBe("That upgrade isn't open.");
    expect(refusal(s, fresh({ bank: 1e6, gens: team({ duck: 9 }) }), 0, { t: "up", key: "duck2" })).toBe("That upgrade isn't open.");
    expect(refusal(s, fresh({ bank: 1e6 }), 0, { t: "up", key: "nope" })).toBe("That upgrade isn't open.");
    expect(refusal(s, fresh({ bank: 1e6 }), 0, { t: "up", key: "constructor" })).toBe("That upgrade isn't open.");
    expect(refusal(s, fresh({ bank: 95, gens: team({ duck: 1 }) }), 0, { t: "up", key: "duck1" })).toBe("Not enough lines.");
    const owned = act(s, fresh({ bank: 1e6 }), 0, { t: "up", key: "keyboard" });
    expect(refusal(s, owned, 0, { t: "up", key: "keyboard" })).toBe("That upgrade isn't open.");
  });

  test("keyboards double a tap's quarter minute", () => {
    const { s } = table(2);
    let d = fresh({ bank: 1e9, gens: team({ intern: 10 }) });
    d = act(s, d, 0, { t: "up", key: "keyboard" });
    expect(tapPower(d)).toBeCloseTo(1 + 0.25 * 2 * 10, 9);
    d = go(s, d, 0, { t: "up", key: "split" }, { t: "up", key: "vim" });
    expect(tapPower(d)).toBeCloseTo(1 + 0.25 * 8 * 10, 9);
    expect(rateOf(d), "the rate itself doesn't move").toBeCloseTo(10, 9);
    const tapped = act(s, d, 0, { t: "tap", n: 2 });
    expect(tapped.made).toBeCloseTo(2 * 21, 9);
  });

  test("coffee upgrades pour 20 more now and every sprint after", () => {
    const { s } = table(2);
    let d = act(s, fresh({ bank: 1e9, coffee: 7 }), 0, { t: "up", key: "espresso" });
    expect(d.coffee).toBe(27);
    expect(coffeePerSprint(d)).toBe(60);
    d = act(s, d, 0, { t: "up", key: "coldbrew" });
    expect(d.coffee).toBe(47);
    expect(coffeePerSprint(d)).toBe(80);
  });

  test("Dark Mode and its kind lift everything by 15% each", () => {
    const { s } = table(2);
    let d = fresh({ bank: 1e9, gens: team({ junior: 4 }) });
    d = act(s, d, 0, { t: "up", key: "darkmode" });
    expect(rateOf(d)).toBeCloseTo(25 * 1.15, 9);
    d = go(s, d, 0, { t: "up", key: "monorepo" }, { t: "up", key: "tabs" });
    expect(rateOf(d)).toBeCloseTo(25 * 1.15 ** 3, 9);
    expect(tapPower(d), "taps ride the rate").toBeCloseTo(1 + 0.25 * 25 * 1.15 ** 3, 9);
  });
});

describe("perks", () => {
  const every: PerkKey[] = [...PERK_KEYS];

  test("one a sprint, and only one that's on offer", () => {
    const { s, desks } = table(2, { perks: ["flow", "overtime", "vpn"] });
    expect(refusal(s, desks[0], 0, { t: "perk", perk: "angel" })).toBe("That perk isn't on offer.");
    const d = act(s, desks[0], 0, { t: "perk", perk: "flow" });
    expect(d.perk).toBe("flow");
    expect(refusal(s, d, 0, { t: "perk", perk: "overtime" })).toBe("One perk a sprint.");
    expect(refusal(s, d, 0, { t: "perk", perk: "flow" })).toBe("One perk a sprint.");
  });

  test("Flow State: everything writes 30% more", () => {
    const { s } = table(2, { perks: every });
    const d = act(s, fresh({ gens: team({ intern: 10 }) }), 0, { t: "perk", perk: "flow" });
    expect(rateOf(d)).toBeCloseTo(13, 9);
    expect(act(s, d, 0, { t: "run", min: 10 }).made).toBeCloseTo(130, 9);
  });

  test("Overtime: 90 more minutes", () => {
    const { s } = table(2, { perks: every });
    expect(act(s, fresh({ left: 100 }), 0, { t: "perk", perk: "overtime" }).left).toBe(190);
  });

  test("Double Shot: a whole sprint's coffee on top of what's in the cup", () => {
    const { s } = table(2, { perks: every });
    expect(act(s, fresh(), 0, { t: "perk", perk: "caffeine" }).coffee).toBe(80);
    expect(act(s, fresh({ coffee: 3 }), 0, { t: "perk", perk: "caffeine" }).coffee).toBe(43);
    expect(act(s, fresh({ coffee: 60, ups: ["espresso"] }), 0, { t: "perk", perk: "caffeine" }).coffee).toBe(120);
  });

  test("Angel Check: a quarter of last sprint in lines, and never under 200", () => {
    const { s } = table(2, { perks: every });
    expect(act(s, fresh(), 0, { t: "perk", perk: "angel" })).toMatchObject({ bank: 50 + ANGEL_LEAST, shipped: 200, made: 200 });
    expect(act(s, fresh({ lastMade: 800 }), 0, { t: "perk", perk: "angel" }).made).toBe(200);
    expect(act(s, fresh({ lastMade: 2000, shipped: 2000, bank: 10 }), 0, { t: "perk", perk: "angel" })).toMatchObject({
      bank: 510,
      shipped: 2500,
      made: 500,
      left: 480,
    });
  });

  test("Hot Keys: taps hit three times as hard", () => {
    const { s } = table(2, { perks: every });
    const d = act(s, fresh({ gens: team({ intern: 10 }) }), 0, { t: "perk", perk: "hotkeys" });
    expect(tapPower(d)).toBeCloseTo(1 + 0.25 * 3 * 10, 9);
    expect(rateOf(d)).toBeCloseTo(10, 9);
  });

  test("the rest change nothing on the desk until they're used", () => {
    const { s } = table(2, { perks: every });
    for (const perk of ["sale", "blackhat", "vpn"] as const)
      expect(act(s, fresh(), 0, { t: "perk", perk })).toEqual({ ...fresh(), perk, seq: 1 });
    for (const key of PERK_KEYS) expect(PERKS[key].name.length).toBeGreaterThan(0);
  });
});

describe("what an op costs", () => {
  test("the price follows how I stand against them", () => {
    const { s } = table(4, { sprint: 1, scores: [800, 1000, 100, 0] });
    expect(standing(s, 0, 1), "80% of their score is par").toBeCloseTo(1, 9);
    expect(standing(s, 2, 1), "far behind is cheapest").toBe(0.4);
    expect(standing(s, 1, 2), "ahead of them is dearest").toBe(3);
    expect(standing(s, 1, 0), "just ahead is already dearest").toBe(3);
    const close = table(2, { sprint: 1, scores: [900, 1000] }).s;
    expect(standing(close, 0, 1)).toBeCloseTo((900 / 1000 / 0.8) ** 4, 9);
    expect(standing(s, 0, 3), "someone with nothing is dearest").toBe(3);
    expect(standing(s, 3, 1)).toBe(0.4);
    const level = table(2, { sprint: 1, scores: [1000, 1000] }).s;
    expect(standing(level, 0, 1)).toBeCloseTo(1.25 ** 4, 9);
    const nobody = table(2, { sprint: 1 }).s;
    expect(standing(nobody, 0, 1)).toBe(3);
  });

  test("in minutes, to the nearest five", () => {
    const { s } = table(3, { sprint: 1, scores: [800, 1000, 100] });
    const d = fresh();
    const price = (seat: number, target: number) =>
      (["push", "conflict", "meeting", "poach"] as const).map((op) => opCost(s, d, seat, op, target));
    expect(price(0, 1), "at par").toEqual([80, 50, 70, 70]);
    expect(price(2, 1), "far behind").toEqual([30, 20, 30, 30]);
    expect(price(1, 2), "ahead").toEqual([240, 150, 210, 210]);
    const level = table(2, { sprint: 1, scores: [1000, 1000] }).s;
    expect(opCost(level, d, 0, "push", 1)).toBe(195);
    expect(opCost(level, d, 0, "conflict", 1)).toBe(120);
  });

  test("a firewall is 20 whoever's ahead", () => {
    const { s } = table(3, { sprint: 1, scores: [800, 1000, 100] });
    for (const seat of [0, 1, 2]) expect(opCost(s, fresh(), seat, "firewall", -1)).toBe(20);
  });

  test("Black Hat halves it", () => {
    const { s } = table(3, { sprint: 1, scores: [800, 1000, 100] });
    const hat = fresh({ perk: "blackhat" });
    expect(opCost(s, hat, 0, "push", 1)).toBe(40);
    expect(opCost(s, hat, 2, "push", 1)).toBe(15);
    expect(opCost(s, hat, 1, "push", 2)).toBe(120);
    expect(opCost(s, hat, 0, "conflict", 1)).toBe(25);
    expect(opCost(s, hat, 0, "firewall", -1)).toBe(10);
  });
});

describe("lining up ops", () => {
  const scores = [800, 1000, 100];

  test("closed in sprint 1, and when ops are off", () => {
    const first = table(3, { scores });
    expect(opsOpen(first.s)).toBe(false);
    expect(cantOp(first.s, fresh(), 0, "push", 1)).toBe("Ops open in sprint 2.");
    expect(refusal(first.s, fresh(), 0, { t: "op", op: "firewall", target: -1 })).toBe("Ops open in sprint 2.");
    const off = table(3, { sprint: 2, scores, rules: { ops: false } });
    expect(opsOpen(off.s)).toBe(false);
    expect(refusal(off.s, fresh(), 0, { t: "op", op: "push", target: 1 })).toBe("Ops are off in this game.");
    expect(refusal(off.s, fresh(), 0, { t: "op", op: "firewall", target: -1 })).toBe("Ops are off in this game.");
    expect(opsOpen(table(3, { sprint: 1 }).s)).toBe(true);
  });

  test("an op spends its minutes on the spot", () => {
    const { s } = table(3, { sprint: 1, scores });
    const d = act(s, fresh(), 0, { t: "op", op: "push", target: 1 });
    expect(d.left).toBe(400);
    expect(d.ops).toEqual([{ op: "push", target: 1, cost: 80 }]);
    expect(d).toMatchObject({ bank: 50, shipped: 0, made: 0, seq: 1 });
    expect(act(s, fresh({ left: 80 }), 0, { t: "op", op: "push", target: 1 }).left).toBe(0);
  });

  test("one attack a sprint and two firewalls", () => {
    const { s } = table(3, { sprint: 1, scores });
    const wall: Action = { t: "op", op: "firewall", target: 2 };
    const d = go(s, fresh(), 0, { t: "op", op: "push", target: 1 }, wall, wall);
    expect(d.left).toBe(480 - 80 - 20 - 20);
    expect(d.ops.map((o) => o.op)).toEqual(["push", "firewall", "firewall"]);
    expect(d.ops[1], "a firewall is aimed at nobody").toEqual({ op: "firewall", target: -1, cost: 20 });
    expect(refusal(s, d, 0, wall)).toBe("2 firewalls a sprint.");
    expect(refusal(s, d, 0, { t: "op", op: "conflict", target: 2 })).toBe("One op a sprint.");
    expect(refusal(s, d, 0, { t: "op", op: "poach", target: 1 })).toBe("One op a sprint.");
    expect(refusal(s, d, 0, { t: "op", op: "push", target: 1 }), "nor the same one again").toBe("One op a sprint.");
    const walled = go(s, fresh(), 0, wall, wall);
    expect(act(s, walled, 0, { t: "op", op: "meeting", target: 1 }).ops, "firewalls don't use up the attack").toHaveLength(3);
  });

  test("the target has to be someone else who's still playing", () => {
    const { s } = table(3, { sprint: 1, scores });
    const gone = leave(s, 2);
    for (const op of ["push", "conflict", "meeting", "poach"] as const) {
      for (const target of [0, -1, 3, 1.5, Number.NaN])
        expect(refusal(s, fresh(), 0, { t: "op", op, target }), `${op} at ${target}`).toBe("Pick someone still playing.");
      expect(refusal(gone, fresh(), 0, { t: "op", op, target: 2 })).toBe("Pick someone still playing.");
    }
  });

  test("not without the minutes", () => {
    const { s } = table(3, { sprint: 1, scores });
    expect(refusal(s, fresh({ left: 79 }), 0, { t: "op", op: "push", target: 1 })).toBe("Not enough minutes left.");
    expect(refusal(s, fresh({ left: 19 }), 0, { t: "op", op: "firewall", target: -1 })).toBe("Not enough minutes left.");
    expect(refusal(s, fresh({ left: 239 }), 1, { t: "op", op: "push", target: 2 })).toBe("Not enough minutes left.");
    expect(cantOp(s, fresh({ left: 240 }), 1, "push", 2)).toBeNull();
    expect(cantOp(s, fresh({ left: 39, perk: "blackhat" }), 0, "push", 1)).toBe("Not enough minutes left.");
    expect(cantOp(s, fresh({ left: 40, perk: "blackhat" }), 0, "push", 1)).toBeNull();
  });

  test("only Force Push, and firewalls, in the last sprint", () => {
    const { s } = table(3, { sprint: 5, scores });
    expect(lastSprint(s)).toBe(true);
    expect(lastSprint(table(3, { sprint: 4 }).s)).toBe(false);
    for (const op of ["conflict", "meeting", "poach"] as const)
      expect(refusal(s, fresh(), 0, { t: "op", op, target: 1 })).toBe("Nothing left for that to hit. Force Push still works.");
    const d = go(s, fresh(), 0, { t: "op", op: "push", target: 1 }, { t: "op", op: "firewall", target: -1 });
    expect(d.ops.map((o) => o.op)).toEqual(["push", "firewall"]);
  });

  test("calling one off gives its minutes back", () => {
    const { s } = table(3, { sprint: 1, scores });
    const d = go(s, fresh(), 0, { t: "op", op: "firewall", target: -1 }, { t: "op", op: "push", target: 1 });
    expect(d.left).toBe(380);
    const off = act(s, d, 0, { t: "unop", at: 1 });
    expect(off.left).toBe(460);
    expect(off.ops).toEqual([{ op: "firewall", target: -1, cost: 20 }]);
    expect(act(s, off, 0, { t: "op", op: "conflict", target: 1 }).ops, "and frees the attack").toHaveLength(2);
    expect(act(s, off, 0, { t: "unop", at: 0 })).toMatchObject({ left: 480, ops: [] });
    for (const at of [1, -1, 0.5, Number.NaN]) expect(refusal(s, off, 0, { t: "unop", at }), String(at)).toBe("That op isn't lined up.");
  });

  test("the refund is what was paid, even if the price has moved since", () => {
    const { s } = table(3, { sprint: 1, scores, perks: ["blackhat", "flow", "vpn"] });
    const d = go(s, fresh(), 0, { t: "op", op: "push", target: 1 }, { t: "perk", perk: "blackhat" });
    expect(d.left).toBe(400);
    expect(act(s, d, 0, { t: "unop", at: 0 }).left).toBe(480);
    const cheap = go(s, fresh(), 0, { t: "perk", perk: "blackhat" }, { t: "op", op: "push", target: 1 });
    expect(cheap.ops[0].cost).toBe(40);
    expect(act(s, cheap, 0, { t: "unop", at: 0 }).left).toBe(480);
  });
});

describe("names that aren't ops or perks", () => {
  test("nothing inherited from Object counts as one", () => {
    for (const k of ["constructor", "toString", "__proto__", "hasOwnProperty", ""]) {
      expect(isOp(k), k).toBe(false);
      expect(isPerk(k), k).toBe(false);
    }
    expect(OP_KEYS.every(isOp) && PERK_KEYS.every(isPerk)).toBe(true);
  });

  test("a desk whose minutes aren't a number can't run or line anything up", () => {
    const { s } = table(2, { sprint: 1, scores: [100, 300] });
    const broken = fresh({ left: Number.NaN });
    expect(refusal(s, broken, 0, { t: "run", min: 1_000_000 })).toBe("Not that many minutes left.");
    expect(refusal(s, broken, 0, { t: "op", op: "push", target: 1 })).toBe("Not enough minutes left.");
    expect(refusal(s, fresh({ coffee: Number.NaN }), 0, { t: "tap", n: 5 })).toBe("Out of coffee.");
  });
});

describe("having started a sprint", () => {
  test("counts from where the desk was when the sprint opened", () => {
    const { s } = table(2, { sprint: 0 });
    const played = go(s, fresh(), 0, { t: "tap", n: 1 }, { t: "ship" });
    expect(startedSprint(fresh())).toBe(false);
    expect(startedSprint(played)).toBe(true);
    const next = closeSprint(shipped(shipped(s, 0), 1), [played, go(s, fresh(), 1, { t: "ship" })], fixed());
    expect(next.desks.map(startedSprint), "nobody has touched sprint 2 yet").toEqual([false, false]);
    expect(startedSprint(act(next.s, next.desks[0], 0, { t: "tap", n: 1 }))).toBe(true);
  });
});

describe("the rewrite", () => {
  test("240 minutes for a multiplier that grows 3% a sprint waited", () => {
    expect([0, 1, 4, 9].map(rustAt).map((x) => Math.round(x * 100))).toEqual([103, 106, 115, 130]);
    const first = table(2);
    const d = act(first.s, fresh({ gens: team({ intern: 10 }) }), 0, { t: "rewrite" });
    expect(d).toMatchObject({ left: 240, rewrites: 1, bank: 50, gens: team({ intern: 10 }) });
    expect(d.rust).toBeCloseTo(1.03, 9);
    expect(rateOf(d)).toBeCloseTo(10.3, 9);
    const later = table(2, { sprint: 4 });
    const late = act(later.s, fresh(), 0, { t: "rewrite" });
    expect(late.rust).toBeCloseTo(1.15, 9);
    expect(act(later.s, late, 0, { t: "run", min: 100 }).made).toBeCloseTo(115, 9);
  });

  test("once a game, and only with 240 minutes in hand", () => {
    const { s } = table(2, { sprint: 2 });
    expect(canRewrite(fresh())).toBe(true);
    expect(canRewrite(fresh({ left: 239 }))).toBe(false);
    expect(refusal(s, fresh({ left: 239 }), 0, { t: "rewrite" })).toBe("A rewrite takes 240 minutes.");
    const d = act(s, fresh({ left: 240 }), 0, { t: "rewrite" });
    expect(d.left).toBe(0);
    expect(canRewrite(d)).toBe(false);
    expect(refusal(s, d, 0, { t: "rewrite" })).toBe("One rewrite a game.");
    expect(refusal(s, { ...d, left: 480 }, 0, { t: "rewrite" })).toBe("One rewrite a game.");
  });
});

describe("All-Nighters", () => {
  test("30 minutes for a tenth of last sprint, 500 at least, doubling each time", () => {
    const { s } = table(2);
    expect(nightCost(fresh())).toBe(500);
    expect(nightCost(fresh({ lastMade: 4999 }))).toBe(500);
    expect(nightCost(fresh({ lastMade: 20_001 }))).toBe(2001);
    let d = act(s, fresh({ bank: 2000, left: 0 }), 0, { t: "night" });
    expect(d).toMatchObject({ bank: 1500, left: 30, nights: 1, shipped: 0 });
    expect(nightCost(d)).toBe(1000);
    d = act(s, d, 0, { t: "night" });
    expect(d).toMatchObject({ bank: 500, left: 60, nights: 2 });
    expect(nightCost(d)).toBe(2000);
    expect(refusal(s, d, 0, { t: "night" })).toBe("Not enough lines.");
    expect(refusal(s, fresh({ bank: 499 }), 0, { t: "night" })).toBe("Not enough lines.");
  });

  test("the price is back to normal next sprint", () => {
    const { s } = table(2);
    const d = go(s, fresh({ bank: 1e6, lastMade: 30_000 }), 0, { t: "night" }, { t: "night" }, { t: "ship" });
    expect(d.nights).toBe(2);
    const r = closeSprint(shipped(s, 0), [d, fresh()], fixed());
    expect(r.desks[0].nights).toBe(0);
    expect(r.desks[0].lastMade).toBe(d.made);
    expect(nightCost(r.desks[0])).toBe(Math.max(500, Math.ceil(d.made * 0.1)));
  });
});

describe("shipping", () => {
  test("runs out whatever minutes are left and locks the desk", () => {
    const { s, desks } = table(2);
    const d = act(s, desks[0], 0, { t: "ship" });
    expect(d).toMatchObject({ made: 480, shipped: 480, bank: 530, left: 0, done: true, coffee: COFFEE, seq: 1 });
    const spent = go(s, desks[0], 0, { t: "run", min: 480 }, { t: "ship" });
    expect(spent).toMatchObject({ made: 480, left: 0, done: true });
    for (const a of [
      { t: "run", min: 1 },
      { t: "tap", n: 1 },
      { t: "buy", gen: 0, n: 1 },
      { t: "up", key: "keyboard" },
      { t: "perk", perk: "flow" },
      { t: "op", op: "firewall", target: -1 },
      { t: "unop", at: 0 },
      { t: "rewrite" },
      { t: "night" },
      { t: "ship" },
    ] satisfies Action[])
      expect(refusal(s, d, 0, a), a.t).toBe("You've shipped this sprint.");
  });

  test("nobody acts once the game is over, or once they're out", () => {
    const { s, desks } = table(3);
    expect(refusal({ ...s, over: true }, desks[0], 0, { t: "run", min: 1 })).toBe("This game is over.");
    expect(refusal({ ...s, over: true }, desks[0], 0, { t: "ship" })).toBe("This game is over.");
    expect(refusal(leave(s, 1), desks[1], 1, { t: "run", min: 1 })).toBe("You've shipped this sprint.");
  });

  test("every action counts one on the desk's seq, a refused one none", () => {
    const { s, desks } = table(2);
    const d = go(s, desks[0], 0, { t: "tap", n: 1 }, { t: "buy", gen: 0, n: 1 }, { t: "run", min: 5 }, { t: "ship" });
    expect(d.seq).toBe(4);
    expect(refusal(s, desks[0], 0, { t: "buy", gen: 3, n: 1 })).toBe("Not enough lines.");
    expect(desks[0].seq).toBe(0);
  });
});

describe("closing a sprint", () => {
  test("whoever hasn't shipped is shipped", () => {
    const { s, desks } = table(2);
    const before = structuredClone(desks);
    const r = closeSprint(s, desks, fixed());
    expect(desks, "the desks handed in are untouched").toEqual(before);
    expect(r.round).toEqual({ made: [480, 480], score: [480, 480], ops: [] });
    expect(r.s).toMatchObject({ sprint: 1, over: false, deadline: null });
    expect(r.s.history).toEqual([r.round]);
    expect(r.s.players).toEqual([0, 1].map(() => ({ score: 480, rate: 1, gens: team({}), rust: 1, done: false })));
    for (const d of r.desks)
      expect(d).toMatchObject({ sprint: 1, left: 480, made: 0, lastMade: 480, shipped: 480, bank: 530, done: false });
    expect(waitingOn(r.s)).toEqual([0, 1]);
  });

  test("the public numbers are whatever the desks came to", () => {
    const { s } = table(2);
    const a = go(s, fresh(), 0, { t: "tap", n: 40 }, { t: "buy", gen: 0, n: 3 }, { t: "run", min: 100 }, { t: "ship" });
    const r = closeSprint(shipped(s, 0), [a, fresh()], fixed());
    expect(r.s.players[0].score).toBe(Math.round(a.shipped));
    expect(r.s.players[0].gens).toEqual(team({ duck: 3 }));
    expect(r.s.players[0].rate).toBeCloseTo(1.45, 9);
    expect(r.round.made[0]).toBe(Math.round(a.made));
    expect(r.s.players[1]).toMatchObject({ score: 480, rate: 1 });
  });

  test("Force Push takes half the gap in this sprint's lines, and costs them half of that", () => {
    const { s } = table(2, { sprint: 1, scores: [9000, 3000] });
    const desks = [wrote(1000, { shipped: 9000, bank: 20, ops: [lined("push", 1)] }), wrote(3000)];
    const r = closeSprint(s, desks, fixed());
    expect(r.round.ops).toEqual([{ by: 0, op: "push", target: 1, took: 1000 }]);
    expect(r.desks[0]).toMatchObject({ shipped: 10_000, bank: 1020 });
    expect(r.desks[1], "their bank is left alone").toMatchObject({ shipped: 2500, bank: 3000 });
    expect(r.round.made, "what was written isn't what was kept").toEqual([1000, 3000]);
    expect(r.round.score).toEqual([10_000, 2500]);
    expect(r.s.players.map((p) => p.score)).toEqual([10_000, 2500]);
  });

  test("nothing comes from someone who wrote less", () => {
    const { s } = table(2, { sprint: 1, scores: [3000, 1000] });
    const r = closeSprint(s, [wrote(3000, { ops: [lined("push", 1)] }), wrote(1000)], fixed());
    expect(r.round.ops).toEqual([{ by: 0, op: "push", target: 1, took: 0 }]);
    expect(r.round.score).toEqual([3000, 1000]);
    const level = closeSprint(s, [wrote(2000, { ops: [lined("push", 1)] }), wrote(2000)], fixed());
    expect(level.round.score).toEqual([2000, 2000]);
  });

  test("one victim never loses more than 24% of their sprint", () => {
    const one = table(2, { sprint: 1 });
    const solo = closeSprint(one.s, [wrote(0, { ops: [lined("push", 1)] }), wrote(1000)], fixed());
    expect(solo.round.ops[0].took).toBe(480);
    expect(solo.round.score).toEqual([480, 1000 - PUSH_CAP * 1000]);

    const three = table(4, { sprint: 1 });
    const mob = closeSprint(
      three.s,
      [wrote(0, { ops: [lined("push", 3)] }), wrote(0, { ops: [lined("push", 3)] }), wrote(500, { ops: [lined("push", 3)] }), wrote(1000)],
      fixed(),
    );
    expect(mob.round.score[3]).toBe(760);
    const took = mob.round.ops.map((o) => o.took!);
    expect(took.reduce((a, b) => a + b, 0)).toBe(480);
    expect(mob.round.ops.map((o) => o.by)).toEqual([2, 1, 0]);
    expect(took[1], "a bigger gap takes a bigger share").toBeGreaterThan(took[0]);
    expect(took[1]).toBe(took[2]);
    expect(mob.round.score.slice(0, 3)).toEqual([took[2], took[1], 500 + took[0]]);
  });

  test("Merge Conflict slows their next sprint by a tenth, and only that one", () => {
    const { s } = table(2, { sprint: 1 });
    const desks = [wrote(100, { ops: [lined("conflict", 1)] }), wrote(100, { gens: team({ intern: 10 }) })];
    const r = closeSprint(s, desks, fixed());
    expect(r.round.ops).toEqual([{ by: 0, op: "conflict", target: 1 }]);
    expect(r.desks[1].slow).toBeCloseTo(0.1, 9);
    expect(rateOf(r.desks[1])).toBeCloseTo(9, 9);
    expect(r.s.players[1].rate, "the public rate shows it").toBeCloseTo(9, 9);
    expect(r.desks[0].slow).toBe(0);
    const after = closeSprint(r.s, r.desks, fixed());
    expect(after.desks[1].slow).toBe(0);
    expect(after.round.made[1]).toBe(Math.round(9 * 480));
  });

  test("however many pile on, a conflict never slows anyone more than 20%", () => {
    const { s } = table(4, { sprint: 1 });
    const hit = () => wrote(100, { ops: [lined("conflict", 3)] });
    const two = closeSprint(s, [hit(), hit(), wrote(100), wrote(100)], fixed());
    expect(two.desks[3].slow).toBeCloseTo(SLOW_CAP, 9);
    const three = closeSprint(s, [hit(), hit(), hit(), wrote(100)], fixed());
    expect(three.desks[3].slow).toBeCloseTo(SLOW_CAP, 9);
    expect(three.round.ops).toHaveLength(3);
  });

  test("Meeting Invite moves 30 minutes of their next sprint into mine", () => {
    const { s } = table(3, { sprint: 1 });
    const r = closeSprint(s, [wrote(100, { ops: [lined("meeting", 2)] }), wrote(100), wrote(100)], fixed());
    expect(r.round.ops).toEqual([{ by: 0, op: "meeting", target: 2, took: 30 }]);
    expect(r.desks.map((d) => d.left)).toEqual([510, 480, 450]);
  });

  test("seven meetings on one calendar still take no more than the hour", () => {
    const { s } = table(8, { sprint: 1 });
    const desks = [wrote(100), ...Array.from({ length: 7 }, () => wrote(100, { ops: [lined("meeting", 0)] }))];
    const r = closeSprint(s, desks, fixed());
    expect(480 - r.desks[0].left, "what the target lost").toBeLessThanOrEqual(MEETING_CAP);
    expect(r.desks.slice(1).map((d) => d.left)).toEqual(Array(7).fill(488));
  });

  test("someone handed a hire this close can't lose it to a poach in the same close", () => {
    const { s } = table(3, { sprint: 1, scores: [100, 300, 200] });
    const r = closeSprint(
      s,
      [
        wrote(100, { gens: team({ duck: 4 }), ops: [lined("poach", 1)] }),
        wrote(100, { gens: team({ duck: 2, senior: 1 }) }),
        wrote(100, { gens: team({ duck: 1 }), ops: [lined("poach", 0)] }),
      ],
      fixed(),
    );
    expect(r.desks[0].gens, "took the senior, lost a duck").toEqual(team({ duck: 3, senior: 1 }));
    expect(r.desks[2].gens).toEqual(team({ duck: 2 }));
    expect(r.desks[1].gens).toEqual(team({ duck: 2 }));
  });

  test("the rounded score is the one the next sprint's desk carries", () => {
    const { s } = table(2, { sprint: 1 });
    const r = closeSprint(s, [wrote(483.75), wrote(100.2)], fixed());
    expect(r.desks.map((d) => [d.shipped, d.bank])).toEqual([
      [484, 484],
      [100, 100],
    ]);
    expect(r.s.players.map((p) => p.score)).toEqual([484, 100]);
  });

  test("someone who left writes nothing in the rounds after", () => {
    const { s, desks } = table(3, { sprint: 1 });
    const r = closeSprint(leave(s, 2), [wrote(100), wrote(200), { ...desks[2], made: 999, shipped: 999 }], fixed());
    expect(r.round.made).toEqual([100, 200, 0]);
  });

  test("meetings on one calendar share an hour at most", () => {
    const { s } = table(4, { sprint: 1 });
    const hit = () => wrote(100, { ops: [lined("meeting", 3)] });
    const two = closeSprint(s, [hit(), hit(), wrote(100), wrote(100)], fixed());
    expect(two.desks.map((d) => d.left)).toEqual([510, 510, 480, 480 - MEETING_CAP]);
    const three = closeSprint(s, [hit(), hit(), hit(), wrote(100)], fixed());
    expect(three.desks.map((d) => d.left)).toEqual([500, 500, 500, 480 - MEETING_CAP]);
    expect(three.round.ops.map((o) => o.took)).toEqual([20, 20, 20]);
  });

  test("Poach moves a tenth of their top team, rounded up", () => {
    const { s } = table(2, { sprint: 1 });
    const desks = [
      wrote(100, { gens: team({ duck: 4 }), ops: [lined("poach", 1)] }),
      wrote(100, { gens: team({ intern: 30, junior: 12 }) }),
    ];
    const r = closeSprint(s, desks, fixed());
    expect(r.round.ops).toEqual([{ by: 0, op: "poach", target: 1, took: 2, gen: 2 }]);
    expect(r.desks[0].gens).toEqual(team({ duck: 4, junior: 2 }));
    expect(r.desks[1].gens).toEqual(team({ intern: 30, junior: 10 }));
    expect(r.s.players.map((p) => p.gens)).toEqual([team({ duck: 4, junior: 2 }), team({ intern: 30, junior: 10 })]);
    expect(r.s.players[0].rate).toBeCloseTo(1 + 4 * 0.15 + 12, 9);
    expect(desks[1].gens, "the desk handed in keeps its team").toEqual(team({ intern: 30, junior: 12 }));
  });

  test("a poach takes at least one, and nothing from an empty office", () => {
    const { s } = table(3, { sprint: 1 });
    const small = closeSprint(s, [wrote(100, { ops: [lined("poach", 1)] }), wrote(100, { gens: team({ duck: 3 }) }), wrote(100)], fixed());
    expect(small.round.ops[0]).toMatchObject({ took: 1, gen: 0 });
    expect(small.desks.map((d) => d.gens[0])).toEqual([1, 2, 0]);
    const empty = closeSprint(s, [wrote(100, { ops: [lined("poach", 1)] }), wrote(100), wrote(100)], fixed());
    expect(empty.round.ops[0].took).toBe(0);
    expect(empty.round.ops[0].gen).toBeUndefined();
    expect(empty.desks.map((d) => d.gens)).toEqual([team({}), team({}), team({})]);
  });

  test("poachers share a fifth of the team at most, the lowest-ranked served first", () => {
    const { s } = table(4, { sprint: 1, scores: [300, 200, 100, 900] });
    const hit = () => wrote(100, { ops: [lined("poach", 3)] });
    const r = closeSprint(s, [hit(), hit(), hit(), wrote(100, { gens: team({ senior: 20 }) })], fixed());
    expect(r.round.ops.map((o) => [o.by, o.took])).toEqual([
      [2, 2],
      [1, 1],
      [0, 1],
    ]);
    expect(r.desks.map((d) => d.gens[3])).toEqual([1, 1, 2, 16]);
    const lone = closeSprint(s, [hit(), hit(), hit(), wrote(100, { gens: team({ agent: 1 }) })], fixed());
    expect(lone.round.ops.map((o) => o.took)).toEqual([1, 0, 0]);
    expect(lone.desks.map((d) => d.gens[4])).toEqual([0, 0, 1, 0]);
  });

  test("a firewall stops the highest-ranked attacker, so the trailing one lands", () => {
    const { s } = table(3, { sprint: 1, scores: [100, 1000, 5000] });
    const desks = [
      wrote(100, { ops: [lined("firewall")] }),
      wrote(100, { ops: [lined("conflict", 0)] }),
      wrote(100, { ops: [lined("meeting", 0)] }),
    ];
    const r = closeSprint(s, desks, fixed());
    expect(r.round.ops).toEqual([
      { by: 2, op: "meeting", target: 0, blocked: true },
      { by: 1, op: "conflict", target: 0 },
    ]);
    expect(r.desks[0]).toMatchObject({ left: 480 });
    expect(r.desks[0].slow).toBeCloseTo(0.1, 9);
    expect(r.desks[2].left, "a blocked meeting books nothing").toBe(480);
  });

  test("level attackers are stopped in seat order", () => {
    const { s } = table(3, { sprint: 1, scores: [100, 1000, 1000] });
    const desks = [
      wrote(100, { ops: [lined("firewall")] }),
      wrote(100, { ops: [lined("conflict", 0)] }),
      wrote(100, { ops: [lined("conflict", 0)] }),
    ];
    const r = closeSprint(s, desks, fixed());
    expect(r.round.ops.map((o) => [o.by, !!o.blocked])).toEqual([
      [1, true],
      [2, false],
    ]);
  });

  test("a blocked Force Push takes nothing", () => {
    const { s } = table(2, { sprint: 1 });
    const r = closeSprint(s, [wrote(0, { ops: [lined("push", 1)] }), wrote(1000, { ops: [lined("firewall")] })], fixed());
    expect(r.round.ops).toEqual([{ by: 0, op: "push", target: 1, blocked: true }]);
    expect(r.round.score).toEqual([0, 1000]);
  });

  test("the VPN perk is a firewall, on top of two bought ones", () => {
    const one = table(2, { sprint: 1 });
    const vpn = closeSprint(one.s, [wrote(0, { ops: [lined("push", 1)] }), wrote(1000, { perk: "vpn" })], fixed());
    expect(vpn.round.ops[0].blocked).toBe(true);
    expect(vpn.round.score).toEqual([0, 1000]);

    const { s } = table(5, { sprint: 1, scores: [9000, 400, 300, 200, 100] });
    const hit = () => wrote(100, { ops: [lined("conflict", 0)] });
    const fort = wrote(100, { perk: "vpn", ops: [lined("firewall"), lined("firewall")] });
    const r = closeSprint(s, [fort, hit(), hit(), hit(), hit()], fixed());
    expect(r.round.ops.map((o) => [o.by, !!o.blocked])).toEqual([
      [1, true],
      [2, true],
      [3, true],
      [4, false],
    ]);
    expect(r.desks[0].slow).toBeCloseTo(0.1, 9);
  });

  test("a firewall nobody ran into isn't in the log", () => {
    const { s } = table(2, { sprint: 1 });
    const r = closeSprint(s, [wrote(100, { ops: [lined("firewall"), lined("firewall")] }), wrote(100)], fixed());
    expect(r.round.ops).toEqual([]);
    expect(r.desks[0].ops).toEqual([]);
  });

  test("the next sprint starts from a clean desk that keeps what was built", () => {
    const { s } = table(2, { sprint: 2 });
    const mine = wrote(4000, {
      sprint: 2,
      seq: 37,
      shipped: 9000,
      bank: 1234,
      lastMade: 2000,
      coffee: 3,
      gens: team({ duck: 5, intern: 2 }),
      ups: ["espresso", "duck1"],
      rust: 1.09,
      rewrites: 1,
      perk: "flow",
      ops: [lined("firewall"), lined("conflict", 1)],
      slow: 0.1,
      nights: 2,
    });
    const r = closeSprint(s, [mine, wrote(100, { sprint: 2 })], fixed());
    expect(r.desks[0]).toEqual({
      ...mine,
      sprint: 3,
      opened: mine.seq,
      made: 0,
      lastMade: 4000,
      left: 480,
      coffee: 60,
      perk: null,
      ops: [],
      slow: 0,
      nights: 0,
      done: false,
    });
    expect(r.s.players[0]).toEqual({
      score: 9000,
      rate: rateOf(r.desks[0]),
      gens: team({ duck: 5, intern: 2 }),
      rust: 1.09,
      done: false,
    });
    expect(rateOf(r.desks[0])).toBeCloseTo((1 + 5 * 0.3 + 2 * 0.9) * 1.09, 9);
  });

  test("new perks are drawn for the next sprint", () => {
    const { s, desks } = table(2);
    const r = closeSprint(s, desks, fixed(0.9));
    expect(r.s.perks).toEqual(pickPerks(fixed(0.9)));
    expect(r.s.perks).not.toEqual(s.perks);
  });

  test("the last sprint ends the game", () => {
    const { s } = table(2, { sprint: 5, scores: [100, 200] });
    const desks = [fresh({ sprint: 5, shipped: 100 }), fresh({ sprint: 5, shipped: 200, perk: "flow", ops: [lined("firewall")] })];
    const r = closeSprint(s, desks, fixed(0.9));
    expect(r.s).toMatchObject({ over: true, sprint: 5, perks: s.perks });
    expect(r.s.history).toHaveLength(1);
    expect(r.s.players.map((p) => p.done)).toEqual([true, true]);
    expect(r.s.players.map((p) => p.score)).toEqual([580, 200 + Math.round(480 * 1.3)]);
    expect(r.desks.map((d) => d.done)).toEqual([true, true]);
    expect(r.desks[1].ops).toEqual([]);
    expect(waitingOn(r.s)).toEqual([]);
    expect(sprintDone(r.s)).toBe(false);
    expect(standings(r.s)).toEqual([[1], [0]]);
    expect(refusal(r.s, r.desks[0], 0, { t: "run", min: 1 })).toBe("This game is over.");
  });

  test("a game is as many sprints as the rules say", () => {
    for (const sprints of [6, 8, 10]) {
      let { s, desks } = newGame(2, { sprints, ops: true }, fixed());
      let closes = 0;
      while (!s.over) {
        const r = closeSprint(s, desks, fixed());
        s = r.s;
        desks = r.desks;
        closes++;
      }
      expect(closes).toBe(sprints);
      expect(s.history).toHaveLength(sprints);
      expect(s.sprint).toBe(sprints - 1);
      expect(s.players.map((p) => p.score)).toEqual([480 * sprints, 480 * sprints]);
    }
  });

  test("whoever the intern covered is on the round", () => {
    const { s, desks } = table(3);
    expect(closeSprint(s, desks, fixed(), [0, 2]).round.covered).toEqual([0, 2]);
    expect(closeSprint(s, desks, fixed(), [0, 2]).s.history[0].covered).toEqual([0, 2]);
    expect("covered" in closeSprint(s, desks, fixed()).round).toBe(false);
    expect("covered" in closeSprint(s, desks, fixed(), []).round).toBe(false);
  });

  test("someone who left neither lands ops nor takes them", () => {
    const { s } = table(3, { sprint: 1, scores: [500, 400, 300] });
    const gone = leave(s, 2);
    const left = fresh({ sprint: 1, shipped: 300, gens: team({ intern: 5 }), ops: [lined("conflict", 0)] });
    const r = closeSprint(gone, [wrote(100, { shipped: 600 }), wrote(100, { shipped: 500, ops: [lined("poach", 2)] }), left], fixed());
    expect(r.round.ops).toEqual([]);
    expect(r.s.over).toBe(false);
    expect(r.s.players[2]).toEqual(gone.players[2]);
    expect(r.desks[2]).toEqual({ ...left, ops: [], done: true });
    expect(r.desks[0].slow).toBe(0);
    expect(r.desks[1].gens).toEqual(team({}));
    expect(waitingOn(r.s)).toEqual([0, 1]);
  });

  test("a sprint closed with one player left ends the game", () => {
    const { s, desks } = table(3);
    const alone = { ...s, players: s.players.map((p, i) => (i === 0 ? p : { ...p, out: true, done: true })) };
    const r = closeSprint(alone, desks, fixed());
    expect(r.s.over).toBe(true);
    expect(r.s.sprint).toBe(0);
  });
});

describe("standings and leaving", () => {
  test("most lines first, level scores share a place", () => {
    const { s } = table(4, { scores: [5, 9, 5, 1] });
    expect(standings(s)).toEqual([[1], [0, 2], [3]]);
    expect(standings(table(3).s)).toEqual([[0, 1, 2]]);
  });

  test("anyone out is last, whatever they'd shipped", () => {
    const { s } = table(4, { scores: [5, 9, 5, 1] });
    expect(standings(leave(s, 1))).toEqual([[0, 2], [3], [1]]);
    expect(standings(leave(leave(s, 1), 0))).toEqual([[2], [3], [0, 1]]);
  });

  test("leaving stops the sprint waiting on you, and ends it with one left", () => {
    const { s } = table(3);
    const two = leave(s, 1);
    expect(s.players[1].out, "the state isn't changed in place").toBeUndefined();
    expect(two.players[1]).toMatchObject({ out: true, done: true });
    expect(two.over).toBe(false);
    expect(alive(two)).toEqual([0, 2]);
    expect(waitingOn(two)).toEqual([0, 2]);
    expect(sprintDone(leave(shipped(shipped(s, 0), 2), 1))).toBe(true);
    const one = leave(two, 0);
    expect(one.over).toBe(true);
    expect(alive(one)).toEqual([2]);
    expect(standings(one)).toEqual([[2], [0, 1]]);
    expect(leave(table(2).s, 0).over).toBe(true);
  });
});

describe("what's worth buying", () => {
  test("offers list every hire and every open upgrade", () => {
    const d = fresh();
    const list = offers(d);
    expect(list).toHaveLength(GENS.length + 8);
    expect(list[0]).toEqual({
      key: "duck",
      name: "Rubber Duck",
      text: GENS[0].text,
      cost: 12,
      gain: 0.15,
      wait: 0,
      owned: 0,
      action: { t: "buy", gen: 0, n: 1 },
    });
    expect(list[1]).toMatchObject({ key: "intern", cost: 90, gain: 0.9, wait: 40 });
    expect(list[2]).toMatchObject({ key: "junior", wait: 750 });
    expect(list.find((o) => o.key === "darkmode")).toMatchObject({ cost: 5000, wait: 4950, action: { t: "up", key: "darkmode" } });
    expect(list.find((o) => o.key === "darkmode")!.gain).toBeCloseTo(0.15, 9);
    expect(list.find((o) => o.key === "duck1")).toBeUndefined();
  });

  test("gains count every multiplier on the desk", () => {
    const d = fresh({ gens: team({ duck: 4 }), ups: ["darkmode"], perk: "flow", rust: 1.06, slow: 0.1 });
    const boost = 1.15 * 1.3 * 1.06 * 0.9;
    const list = offers(d);
    const gain = (key: string) => list.find((o) => o.key === key)!.gain;
    expect(gain("duck")).toBeCloseTo(0.15 * boost, 9);
    expect(gain("duck1"), "a doubler is worth the team again").toBeCloseTo(4 * 0.15 * boost, 9);
    expect(gain("monorepo")).toBeCloseTo(rateOf(d) * 0.15, 9);
    expect(gain("keyboard"), "a tap upgrade is its coffee spread over a sprint").toBeCloseTo((40 * 0.25 * rateOf(d)) / 480, 9);
    expect(gain("espresso")).toBeCloseTo((20 * 0.25 * rateOf(d)) / 480, 9);
    expect(list.find((o) => o.key === "duck")).toMatchObject({ owned: 4, cost: genCost(d, 0) });
  });

  test("an offer is worth it if it pays for itself before the game ends, and can be afforded this sprint", () => {
    const d = fresh();
    const list = offers(d);
    const offer = (key: string) => list.find((o) => o.key === key)!;
    expect(worthIt(offer("duck"), d, 2880)).toBe(true);
    expect(worthIt(offer("duck"), d, 80), "80 minutes to pay back, 80 left").toBe(false);
    expect(worthIt(offer("duck"), d, 81)).toBe(true);
    expect(worthIt(offer("intern"), d, 2880)).toBe(true);
    expect(worthIt(offer("intern"), d, 140), "100 to pay back after a 40 minute wait").toBe(false);
    expect(worthIt(offer("intern"), d, 141)).toBe(true);
    expect(worthIt(offer("junior"), d, 100_000), "can't be afforded this sprint").toBe(false);
    expect(worthIt({ ...offer("duck"), gain: 0 }, d, 2880)).toBe(false);
    expect(worthIt(offer("intern"), fresh({ left: 39 }), 2880)).toBe(false);
  });

  test("the best offer is the fastest payback, waiting included", () => {
    const { s } = table(2);
    expect(minutesAhead(s, fresh())).toBe(480 * 6);
    expect(minutesAhead(table(2, { sprint: 5 }).s, fresh({ left: 100 }))).toBe(100);
    expect(bestOffer(s, fresh())!.key).toBe("duck");
    expect(bestOffer(s, fresh({ bank: 90 }))!.key).toBe("duck");
    const flush = fresh({ bank: 1e6, gens: team({ duck: 40 }) });
    const best = bestOffer(s, flush)!;
    const cheapest = Math.min(...offers(flush).map((o) => o.cost / o.gain));
    expect(best.cost / best.gain).toBe(cheapest);
  });

  test("nothing's worth buying with no time to earn it back", () => {
    const last = table(2, { sprint: 5 }).s;
    expect(bestOffer(last, fresh({ left: 0, bank: 1e9 }))).toBeNull();
    expect(bestOffer(last, fresh({ left: 60 }))).toBeNull();
    expect(bestOffer(last, fresh({ left: 81 }))!.key).toBe("duck");
  });

  test("minutesFor is the run that affords a price", () => {
    expect(minutesFor(fresh(), 50)).toBe(0);
    expect(minutesFor(fresh(), 12)).toBe(0);
    expect(minutesFor(fresh(), 90)).toBe(40);
    expect(minutesFor(fresh(), 90.5)).toBe(41);
    const ducky = fresh({ bank: 38, gens: team({ duck: 1 }) });
    expect(minutesFor(ducky, 90)).toBe(46);
    const { s } = table(2);
    for (const cost of [51, 77, 90, 400, 12_345]) {
      for (const desk of [
        fresh({ left: 1e6 }),
        { ...ducky, left: 1e6 },
        fresh({ left: 1e6, gens: team({ duck: 7, intern: 3 }), bank: 0.3 }),
      ]) {
        const min = minutesFor(desk, cost);
        expect(act(s, desk, 0, { t: "run", min }).bank).toBeGreaterThanOrEqual(cost);
        if (min > 1) expect(act(s, desk, 0, { t: "run", min: min - 1 }).bank).toBeLessThan(cost);
      }
    }
  });

  test("pushTake previews a Force Push from last sprint's lines", () => {
    const { s } = table(3, { sprint: 1 });
    expect(pushTake(s, 0, 1), "nothing to go on in sprint 1").toBe(0);
    const round: Round = { made: [1000, 3000, 1000], score: [1000, 3000, 1000], ops: [] };
    const later = { ...s, history: [{ ...round, made: [9, 9, 9] }, round] };
    expect(pushTake(later, 0, 1)).toBe(1000);
    expect(pushTake(later, 1, 0)).toBe(0);
    expect(pushTake(later, 0, 2)).toBe(0);
  });

  test("watched is the part of a desk the others get to see", () => {
    const d = fresh({
      made: 700,
      left: 12,
      bank: 99,
      gens: team({ intern: 10 }),
      ups: ["darkmode"],
      rust: 1.06,
      perk: "vpn",
      ops: [lined("push", 1)],
      done: true,
    });
    const w = watched(d);
    expect(w).toEqual({ made: 700, rate: rateOf(d), left: 12, gens: team({ intern: 10 }), rust: 1.06, done: true });
    expect(Object.keys(w).sort()).toEqual(["done", "gens", "left", "made", "rate", "rust"]);
  });
});

describe("the words", () => {
  test("short keeps numbers to three figures", () => {
    const cases: [number, string][] = [
      [0, "0"],
      [5, "5"],
      [0.5, "0.5"],
      [12.34, "12.3"],
      [100.4, "100"],
      [99.96, "100"],
      [999, "999"],
      [999.6, "1.00K"],
      [1000, "1.00K"],
      [1234, "1.23K"],
      [12_345, "12.3K"],
      [123_456, "123K"],
      [999_499, "999K"],
      [999_500, "1.00M"],
      [4_500_000, "4.50M"],
      [1.5e9, "1.50B"],
      [2.5e12, "2.50T"],
      [3e15, "3.00Qa"],
      [4e18, "4.00Qi"],
      [-1500, "-1.50K"],
    ];
    for (const [n, text] of cases) expect(short(n), String(n)).toBe(text);
  });

  test("clock reads minutes as hours and minutes", () => {
    expect([0, 5, 59, 60, 61, 125, 480, 570].map(clock)).toEqual(["0m", "5m", "59m", "1h 00m", "1h 01m", "2h 05m", "8h 00m", "9h 30m"]);
  });

  const names = ["Shlok", "Chris", "Sam"];
  const seen = (seat: number) => (i: number) => (i === seat ? "you" : names[i]);

  test("a line for every op that lands", () => {
    const them = seen(1);
    const lines: [Landed, string][] = [
      [{ by: 0, op: "push", target: 1, took: 1500 }, "Shlok force-pushed you for 1.50K lines"],
      [{ by: 1, op: "push", target: 2, took: 320 }, "you force-pushed Sam for 320 lines"],
      [{ by: 0, op: "push", target: 1, took: 0 }, "Shlok's Force Push found nothing to take from you"],
      [{ by: 1, op: "push", target: 0, took: 0 }, "your Force Push found nothing to take from Shlok"],
      [{ by: 0, op: "conflict", target: 1 }, "Shlok left you a merge conflict"],
      [{ by: 1, op: "conflict", target: 2 }, "you left Sam a merge conflict"],
      [{ by: 0, op: "meeting", target: 1, took: 30 }, "Shlok booked 30 minutes of your next sprint"],
      [{ by: 1, op: "meeting", target: 2, took: 20 }, "you booked 20 minutes of Sam's next sprint"],
      [{ by: 0, op: "poach", target: 1, took: 2, gen: 2 }, "Shlok poached 2 Junior Devs from you"],
      [{ by: 1, op: "poach", target: 0, took: 1, gen: 0 }, "you poached 1 Rubber Duck from Shlok"],
      [{ by: 0, op: "poach", target: 2, took: 0 }, "Shlok tried to poach from Sam, who had nobody"],
      [{ by: 2, op: "firewall", target: -1 }, "Sam put up a firewall"],
    ];
    for (const [o, text] of lines) expect(opLine(o, them)).toBe(text);
  });

  test("and one for every op a firewall stopped", () => {
    const them = seen(1);
    expect(opLine({ by: 0, op: "push", target: 1, blocked: true }, them)).toBe("Shlok's Force Push hit your firewall");
    expect(opLine({ by: 1, op: "conflict", target: 2, blocked: true }, them)).toBe("your Merge Conflict hit Sam's firewall");
    expect(opLine({ by: 0, op: "meeting", target: 2, blocked: true }, them)).toBe("Shlok's Meeting Invite hit Sam's firewall");
    expect(opLine({ by: 2, op: "poach", target: 0, blocked: true }, them)).toBe("Sam's Poach hit Shlok's firewall");
  });

  test("places count everyone ahead, ties included", () => {
    const { s } = table(4, { scores: [5, 9, 5, 1] });
    expect([0, 1, 2, 3].map((seat) => placeOf(s, seat))).toEqual([2, 1, 2, 4]);
    expect(placeOf(leave(s, 1), 1)).toBe(4);
  });

  test("the sprint push says what hit me, what I landed, and where I stand", () => {
    const { s } = table(3, { sprint: 2, scores: [2000, 5000, 4000] });
    const round: Round = {
      made: [0, 0, 0],
      score: [2000, 5000, 4000],
      ops: [
        { by: 0, op: "conflict", target: 1 },
        { by: 1, op: "push", target: 0, took: 1500 },
        { by: 2, op: "meeting", target: 1, took: 30 },
      ],
    };
    expect(sprintPush(s, 0, round, names)).toEqual({
      title: "Sprint 3 is up",
      body: "You left Chris a merge conflict. Chris force-pushed you for 1.50K lines. You're 3rd with 2.00K lines.",
    });
    expect(sprintPush(s, 2, round, names)).toEqual({
      title: "Sprint 3 is up",
      body: "You booked 30 minutes of Chris's next sprint. You're 2nd with 4.00K lines.",
    });
    const second: Round = { ...round, ops: [round.ops[1], round.ops[0]] };
    expect(sprintPush(s, 0, second, names).body, "every sentence starts with a capital").toBe(
      "Chris force-pushed you for 1.50K lines. You left Chris a merge conflict. You're 3rd with 2.00K lines.",
    );
    expect(sprintPush(s, 1, round, names).body).toMatch(
      /^Shlok left you a merge conflict\. .*Sam booked 30 minutes of your next sprint\. You're 1st with 5\.00K lines\.$/,
    );
  });

  test("a quiet sprint is just the place, and the intern is owned up to", () => {
    const { s } = table(3, { sprint: 2, scores: [2000, 5000, 5000] });
    const quiet: Round = { made: [0, 0, 0], score: [2000, 5000, 5000], ops: [{ by: 1, op: "conflict", target: 2 }] };
    expect(sprintPush(s, 0, quiet, names)).toEqual({ title: "Sprint 3 is up", body: "You're 3rd with 2.00K lines." });
    expect(sprintPush(s, 2, quiet, names).body).toBe("Chris left you a merge conflict. You're 1st with 5.00K lines.");
    const covered: Round = { ...quiet, covered: [0, 2] };
    expect(sprintPush(s, 0, covered, names).body).toBe("The intern covered your last sprint. You're 3rd with 2.00K lines.");
    expect(sprintPush(s, 2, covered, names).body).toBe(
      "The intern covered your last sprint. Chris left you a merge conflict. You're 1st with 5.00K lines.",
    );
    expect(sprintPush(s, 1, covered, names).body).toBe("You left Sam a merge conflict. You're 1st with 5.00K lines.");
  });

  test("the last sprint is announced as the last", () => {
    const quiet: Round = { made: [0, 0], score: [0, 0], ops: [] };
    expect(sprintPush(table(2, { sprint: 5 }).s, 0, quiet, names).title).toBe("The last sprint is up");
    expect(sprintPush(table(2, { sprint: 4 }).s, 0, quiet, names).title).toBe("Sprint 5 is up");
    expect(sprintPush(table(2, { sprint: 1 }).s, 0, quiet, names).body).toBe("You're 1st with 0 lines.");
  });
});
