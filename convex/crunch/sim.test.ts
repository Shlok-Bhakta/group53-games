import { describe, expect, test } from "vitest";
import { STYLES, plan, playSprint, spend, type Style } from "./bot";
import {
  MAX_OPS,
  MAX_WALLS,
  PERKS_OFFERED,
  SLOW_CAP,
  SPRINT_MIN,
  act,
  alive,
  closeSprint,
  leave,
  newGame,
  rateOf,
  shipped,
  standings,
  type Action,
  type CrunchState,
  type Desk,
  type OpKey,
  type Rng,
  type Round,
  type Rules,
} from "./engine";

function mulberry(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const STYLE_KEYS = ["builder", "raider", "casual", "intern"] as const;
const mixed = (n: number, seed: number): Style[] => Array.from({ length: n }, (_, i) => STYLES[STYLE_KEYS[(seed + i) % STYLE_KEYS.length]]);
const whole = (x: number) => Number.isInteger(x);
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const teams = (desks: Desk[]) => desks[0].gens.map((_, g) => sum(desks.map((d) => d.gens[g])));

function checkDesk(d: Desk) {
  const numbers = {
    bank: d.bank,
    shipped: d.shipped,
    made: d.made,
    lastMade: d.lastMade,
    left: d.left,
    coffee: d.coffee,
    rust: d.rust,
    slow: d.slow,
  };
  for (const [name, x] of Object.entries(numbers)) {
    if (!Number.isFinite(x)) throw new Error(`${name} is ${x}`);
    if (x < 0) throw new Error(`Negative ${name}: ${x}`);
  }
  if (!whole(d.left) || !whole(d.coffee) || !whole(d.seq) || !whole(d.nights ?? 0)) throw new Error("Part of a minute, a coffee or a step");
  if (d.gens.some((c) => !whole(c) || c < 0)) throw new Error(`Bad team counts ${d.gens}`);
  if (d.ops.filter((o) => o.op !== "firewall").length > MAX_OPS) throw new Error("More than one attack lined up");
  if (d.ops.filter((o) => o.op === "firewall").length > MAX_WALLS) throw new Error("More than two firewalls lined up");
  if (d.ops.some((o) => !whole(o.cost) || o.cost <= 0)) throw new Error("An op without a price");
  if (d.rust < 1 || d.slow > SLOW_CAP + 1e-9 || d.rewrites > 1) throw new Error("Rust or a conflict out of range");
  const rate = rateOf(d);
  if (!Number.isFinite(rate) || rate <= 0) throw new Error(`Rate is ${rate}`);
}

function checkClose(before: CrunchState, desksBefore: Desk[], s: CrunchState, desks: Desk[], round: Round) {
  for (const d of desks) checkDesk(d);
  const live = alive(before);
  const n = before.players.length;
  if (JSON.stringify(teams(desksBefore)) !== JSON.stringify(teams(desks))) throw new Error("A close made or lost team members");
  if (s.history.length !== before.history.length + 1 || s.history.at(-1) !== round)
    throw new Error("The round isn't the last of the history");
  if (round.made.length !== n || round.score.length !== n) throw new Error("A round that's missing a seat");
  for (const x of [...round.made, ...round.score])
    if (!Number.isFinite(x) || x < 0 || !whole(x)) throw new Error(`A round with ${x} in it`);
  for (const o of round.ops) {
    if (!live.includes(o.by) || !live.includes(o.target) || o.by === o.target) throw new Error("An op between the wrong people");
    if (o.took !== undefined && (!Number.isFinite(o.took) || o.took < 0)) throw new Error(`An op took ${o.took}`);
    if (o.blocked && o.took !== undefined) throw new Error("A blocked op took something");
  }
  for (const i of live) {
    const p = s.players[i];
    if (p.score !== Math.round(desks[i].shipped)) throw new Error(`Seat ${i}'s score ${p.score} isn't its desk's ${desks[i].shipped}`);
    if (p.score !== round.score[i]) throw new Error("The round's score isn't the player's");
    if (p.score < before.players[i].score) throw new Error("A score went down");
    if (JSON.stringify(p.gens) !== JSON.stringify(desks[i].gens)) throw new Error("The public team isn't the desk's");
    if (Math.abs(p.rate - rateOf(desks[i])) > 1e-9 * p.rate || p.rust !== desks[i].rust)
      throw new Error("The public rate isn't the desk's");
    if (p.done !== s.over || desks[i].done !== s.over) throw new Error("Done doesn't match the game being over");
  }
  if (s.over) return;
  if (s.sprint !== before.sprint + 1) throw new Error("The sprint didn't move on");
  if (s.perks.length !== PERKS_OFFERED || new Set(s.perks).size !== PERKS_OFFERED) throw new Error(`Perks on offer: ${s.perks}`);
  for (const i of live) {
    const d = desks[i];
    if (d.sprint !== s.sprint || d.made !== 0 || d.perk !== null || d.ops.length || (d.nights ?? 0) !== 0)
      throw new Error("A desk that wasn't reset");
    if (d.left < 0 || d.left > 2 * SPRINT_MIN) throw new Error(`A sprint of ${d.left} minutes`);
  }
  if (sum(live.map((i) => desks[i].left)) !== SPRINT_MIN * live.length) throw new Error("Meetings made or lost minutes");
}

type Seen = { ops: Set<OpKey>; blocked: number; landed: number };
type Leaver = { seat: number; sprint: number };

function playOut(seed: number, styles: Style[], rules: Rules, leavers: Leaver[] = [], seen?: Seen) {
  const rng = mulberry(seed);
  const n = styles.length;
  let { s, desks } = newGame(n, rules, rng);
  let closes = 0;
  const where = (seat: number, a?: Action) =>
    `Seed ${seed}, ${n} players, sprint ${s.sprint}, seat ${seat}${a ? ` ${JSON.stringify(a)}` : ""}`;
  for (const d of desks) checkDesk(d);
  while (!s.over) {
    if (closes > rules.sprints) throw new Error(`Seed ${seed}: still going after ${closes} sprints`);
    for (const who of leavers) if (who.sprint === s.sprint && !s.players[who.seat].out) s = leave(s, who.seat);
    if (s.over) break;
    for (const seat of alive(s)) {
      let desk = desks[seat];
      for (const a of plan(s, desk, seat, styles[seat], rng)) {
        try {
          desk = act(s, desk, seat, a);
          checkDesk(desk);
        } catch (e) {
          throw new Error(`${where(seat, a)}: ${(e as Error).message}`);
        }
      }
      if (!desk.done) throw new Error(`${where(seat)}: a plan that doesn't ship`);
      desks = desks.map((d, i) => (i === seat ? desk : d));
      s = shipped(s, seat);
    }
    const before = s;
    const r = closeSprint(s, desks, rng);
    try {
      checkClose(before, desks, r.s, r.desks, r.round);
    } catch (e) {
      throw new Error(`${where(-1)} closing: ${(e as Error).message}`);
    }
    for (const o of r.round.ops) {
      seen?.ops.add(o.op);
      if (seen) seen[o.blocked ? "blocked" : "landed"]++;
    }
    s = r.s;
    desks = r.desks;
    closes++;
  }
  return { s, desks, closes };
}

function checkEnd(s: CrunchState, n: number) {
  const groups = standings(s);
  expect(
    groups.flat().sort((a, b) => a - b),
    "everyone has exactly one place",
  ).toEqual(Array.from({ length: n }, (_, i) => i));
  const inPlay = groups.filter((g) => !s.players[g[0]].out);
  const scores = inPlay.map((g) => s.players[g[0]].score);
  expect(scores).toEqual([...scores].sort((a, b) => b - a));
  expect(new Set(scores).size, "level scores share a place").toBe(scores.length);
  for (const g of inPlay) for (const seat of g) expect(s.players[seat].score).toBe(s.players[g[0]].score);
}

describe("bots playing whole games", () => {
  for (let n = 2; n <= 8; n++) {
    test(`${n} players, every length, ops on and off`, () => {
      for (const sprints of [6, 8, 10]) {
        for (const ops of [true, false]) {
          const seed = n * 1000 + sprints * 10 + (ops ? 1 : 0);
          const { s, closes } = playOut(seed, mixed(n, seed), { sprints, ops });
          expect(closes, `seed ${seed}`).toBe(sprints);
          expect(s.history).toHaveLength(sprints);
          expect(s.sprint).toBe(sprints - 1);
          expect(s.history.flatMap((h) => (ops ? [] : h.ops))).toEqual([]);
          expect(s.history[0].ops, "ops are closed in sprint 1").toEqual([]);
          for (const p of s.players) expect(p.score).toBeGreaterThanOrEqual(sprints * SPRINT_MIN);
          checkEnd(s, n);
        }
      }
    });
  }

  test("every op lands somewhere, and firewalls stop some", () => {
    const seen: Seen = { ops: new Set(), blocked: 0, landed: 0 };
    for (let seed = 1; seed <= 8; seed++) playOut(seed, mixed(5, seed), { sprints: 8, ops: true }, [], seen);
    for (const style of ["raider", "casual"] as const)
      for (let seed = 1; seed <= 4; seed++)
        playOut(100 + seed, [STYLES[style], STYLES[style], STYLES[style], STYLES[style]], { sprints: 8, ops: true }, [], seen);
    expect([...seen.ops].sort()).toEqual(["conflict", "meeting", "poach", "push"]);
    expect(seen.blocked).toBeGreaterThan(0);
    expect(seen.landed).toBeGreaterThan(seen.blocked);
  });

  test("people leaving mid-game don't break a sprint, and finish last", () => {
    for (let seed = 1; seed <= 10; seed++) {
      const n = 4 + (seed % 4);
      const rng = mulberry(seed);
      const leavers = [
        { seat: Math.floor(rng() * n), sprint: Math.floor(rng() * 6) },
        { seat: Math.floor(rng() * n), sprint: Math.floor(rng() * 6) },
      ];
      const { s, closes } = playOut(seed, mixed(n, seed), { sprints: 6, ops: true }, leavers);
      const gone = [...new Set(leavers.map((l) => l.seat))].sort((a, b) => a - b);
      expect(s.players.flatMap((p, i) => (p.out ? [i] : []))).toEqual(gone);
      expect(closes, "a game that keeps two players runs its full length").toBe(6);
      expect(
        [...standings(s).at(-1)!].sort((a, b) => a - b),
        "whoever left shares last",
      ).toEqual(gone);
      checkEnd(s, n);
    }
  });

  test("a game ends on the spot when only one is left", () => {
    const { s, closes } = playOut(5, mixed(3, 5), { sprints: 8, ops: true }, [
      { seat: 0, sprint: 2 },
      { seat: 2, sprint: 3 },
    ]);
    expect(s.over).toBe(true);
    expect(closes).toBe(3);
    expect(s.sprint).toBe(3);
    expect(standings(s)).toEqual([[1], [0, 2]]);
  });

  test("the intern can finish a sprint from wherever its player left it", () => {
    for (let seed = 1; seed <= 6; seed++) {
      const rng = mulberry(seed);
      const styles = mixed(4, seed);
      let { s, desks } = newGame(4, { sprints: 6, ops: true }, rng);
      while (!s.over) {
        const late = s.sprint % 4;
        const full = plan(s, desks[late], late, styles[late], rng);
        const kept = full.slice(0, Math.floor(rng() * full.length));
        const half = kept.reduce((d, a) => act(s, d, late, a), desks[late]);
        expect(half.done).toBe(false);
        const covered = playSprint(s, half, late, STYLES.intern, rng);
        checkDesk(covered);
        expect(covered).toMatchObject({ done: true, left: 0, perk: half.perk, ops: half.ops, rewrites: half.rewrites });
        expect(covered.made).toBeGreaterThanOrEqual(half.made);
        desks = desks.map((d, i) => (i === late ? covered : playSprint(s, d, i, styles[i], rng)));
        const before = s;
        const r = closeSprint(s, desks, rng, [late]);
        checkClose(before, desks, r.s, r.desks, r.round);
        expect(r.round.covered).toEqual([late]);
        s = r.s;
        desks = r.desks;
      }
    }
  });
});

describe("spend", () => {
  test("only buys what the bank covers right now, and never touches the clock", () => {
    let bought = 0;
    for (let seed = 1; seed <= 4; seed++) {
      const rng = mulberry(seed);
      const styles = mixed(3, seed);
      let { s, desks } = newGame(3, { sprints: 6, ops: true }, rng);
      while (!s.over) {
        for (const seat of alive(s)) {
          const run = Math.floor(rng() * desks[seat].left);
          const start = run > 0 ? act(s, desks[seat], seat, { t: "run", min: run }) : desks[seat];
          const buys = spend(s, start, seat);
          let desk = start;
          for (const a of buys) {
            expect(["buy", "up"]).toContain(a.t);
            const next = act(s, desk, seat, a);
            checkDesk(next);
            expect(next.bank).toBeLessThan(desk.bank);
            expect(next).toMatchObject({ left: start.left, made: start.made, shipped: start.shipped, ops: [], perk: null, done: false });
            desk = next;
          }
          expect(spend(s, desk, seat), "nothing worth buying is left on the table").toEqual([]);
          expect(start, "the desk handed in is untouched").toMatchObject({ bank: start.bank, seq: start.seq });
          bought += buys.length;
        }
        desks = desks.map((d, i) => playSprint(s, d, i, styles[i], rng));
        const r = closeSprint(s, desks, rng);
        s = r.s;
        desks = r.desks;
      }
    }
    expect(bought).toBeGreaterThan(50);
  });

  test("buys nothing when nothing would pay for itself", () => {
    const { s, desks } = newGame(2, { sprints: 6, ops: true }, mulberry(1));
    const last = { ...s, sprint: 5 };
    expect(spend(last, { ...desks[0], bank: 1e9, left: 0 }, 0)).toEqual([]);
    expect(spend(s, { ...desks[0], bank: 0 }, 0)).toEqual([]);
    expect(spend(s, desks[0], 0).length).toBeGreaterThan(0);
  });
});

function finalScores(seed: number, styles: Style[], rules: Rules) {
  const rng = mulberry(seed);
  let { s, desks } = newGame(styles.length, rules, rng);
  while (!s.over) {
    desks = desks.map((d, i) => playSprint(s, d, i, styles[i], rng));
    const r = closeSprint(s, desks, rng);
    s = r.s;
    desks = r.desks;
  }
  return s.players.map((p) => p.score);
}

describe("balance, coarsely", () => {
  const GAMES = 10;

  test("a builder beats a casual player, with ops or without", () => {
    for (const ops of [true, false]) {
      let wins = 0;
      for (let seed = 1; seed <= GAMES; seed++) {
        const seat = seed % 2;
        const scores = finalScores(seed, seat ? [STYLES.casual, STYLES.builder] : [STYLES.builder, STYLES.casual], { sprints: 8, ops });
        if (scores[seat] > scores[1 - seat]) wins++;
      }
      expect(wins, `ops ${ops}`).toBeGreaterThanOrEqual(GAMES - 1);
    }
  });

  test("a builder comes out on top of a table of casual players all aiming at them", () => {
    let wins = 0;
    for (let seed = 1; seed <= GAMES; seed++) {
      const seat = seed % 4;
      const scores = finalScores(
        seed,
        [0, 1, 2, 3].map((i) => (i === seat ? STYLES.builder : STYLES.casual)),
        { sprints: 8, ops: true },
      );
      if (scores[seat] === Math.max(...scores)) wins++;
    }
    expect(wins).toBeGreaterThanOrEqual(GAMES - 2);
  });

  test("among raiders, rewriting in sprint 5 outscores never rewriting", () => {
    for (const sprints of [8, 10]) {
      let rewrote = 0;
      let never = 0;
      for (let seed = 1; seed <= 12; seed++) {
        const a = seed % 4;
        const b = (seed + 1 + (seed % 3)) % 4;
        const styles: Style[] = [0, 1, 2, 3].map((i) => ({ ...STYLES.raider, rewrite: i === b ? -1 : 4 }));
        const scores = finalScores(seed * 31, styles, { sprints, ops: true });
        rewrote += scores[a];
        never += scores[b];
      }
      expect(rewrote / never, `${sprints} sprints`).toBeGreaterThan(1.1);
    }
  });

  test("the intern is a real penalty, but far better than an empty sprint", () => {
    for (let seed = 1; seed <= 6; seed++) {
      const [builder, intern] = finalScores(seed, [STYLES.builder, STYLES.intern], { sprints: 8, ops: false });
      expect(intern).toBeLessThan(builder * 0.75);
      expect(intern).toBeGreaterThan(8 * SPRINT_MIN * 100);
    }
  });
});
