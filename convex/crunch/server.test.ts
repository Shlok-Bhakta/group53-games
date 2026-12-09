import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { setup, signedIn } from "../test.setup";
import { REMIND_MS } from "../crunch";
import { SPRINT_MIN, newGame, standings, watched, type Action, type CrunchState, type Desk } from "./engine";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-01T12:00:00Z"));
});
afterEach(() => vi.useRealTimers());

type T = ReturnType<typeof setup>;
type Player = Awaited<ReturnType<typeof signedIn>> & { name: string };

const HOUR = 3600_000;
const fromNow = (at: number | null) => Math.round(((at ?? Number.NaN) - Date.now()) / 1000) * 1000;
const NAMES = ["Shlok", "Chris", "Sam", "Alex", "Boiler", "Jump", "Kai", "Mo"];

const scheduled = (t: T) => t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
const pending = async (t: T, name: string) => (await scheduled(t)).filter((s) => s.name === name && s.state.kind === "pending");
const pushes = async (t: T) =>
  (await pending(t, "push:sendToUser")).map((s) => s.args[0] as { userId: Id<"users">; title: string; body: string });
const clearPushes = (t: T) =>
  t.run(async (ctx) => {
    for (const s of await ctx.db.system.query("_scheduled_functions").collect())
      if (s.name === "push:sendToUser" && s.state.kind === "pending") await ctx.scheduler.cancel(s._id);
  });
const get = (t: T, id: Id<"matches">) => t.run((ctx) => ctx.db.get(id));
const stateOf = async (t: T, id: Id<"matches">) => (await get(t, id))!.state as CrunchState;
const deskOf = async (t: T, id: Id<"matches">, p: Player) => (await t.query(internal.testing.crunchDesk, { id, userId: p.userId })) as Desk;
const actAs = (t: T, id: Id<"matches">, p: Player, ...actions: Action[]) =>
  t.mutation(internal.testing.crunchActAs, { id, userId: p.userId, actions });
const ship = (t: T, id: Id<"matches">, p: Player) => actAs(t, id, p, { t: "ship" });
const boardFor = (id: Id<"matches">, p: Player) => p.as.query(api.crunch.board, { id });

const openLobby = (t: T, host: Player, settings?: Record<string, number>) =>
  t.mutation(internal.testing.openLobbyAs, { userId: host.userId, mode: "crunch:classic", settings });

async function game(t: T, n = 2, settings?: Record<string, number>) {
  vi.stubEnv("ALLOW_TEST_HELPERS", "1");
  const players: Player[] = [];
  for (let i = 0; i < n; i++) players.push({ ...(await signedIn(t, NAMES[i])), name: NAMES[i] });
  const id = await openLobby(t, players[0], settings);
  for (const p of players.slice(1)) await p.as.mutation(api.matches.join, { id });
  if ((await get(t, id))!.status === "waiting") await players[0].as.mutation(api.matches.startGame, { id });
  const m = (await get(t, id))!;
  const seats = m.players.map((s) => players.find((p) => p.userId === s.userId)!);
  return { id, players, seats };
}

describe("Crunch on the server", () => {
  test("retired: nobody can open, challenge or rematch it, and a game already going plays out", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2, { sprints: 6, sprintTime: 0 });
    const [a, b] = seats;
    await expect(a.as.mutation(api.matches.queue, { mode: "crunch:classic" })).rejects.toThrow("Crunch is retired.");
    await expect(a.as.mutation(api.matches.challenge, { mode: "crunch:classic", opponents: [b.userId] })).rejects.toThrow(
      "Crunch is retired.",
    );
    for (let sprint = 0; sprint < 6; sprint++) {
      await ship(t, id, a);
      await ship(t, id, b);
    }
    expect((await get(t, id))!.status).toBe("finished");
    await expect(a.as.mutation(api.matches.rematch, { id })).rejects.toThrow("Crunch is retired.");
  });

  test("starting hands everyone a secret desk, waits on all of them, arms the deadline and tells them", async () => {
    const t = setup();
    const { id, players } = await game(t, 3);
    const m = (await get(t, id))!;
    const s = m.state as CrunchState;
    expect(m.status).toBe("active");
    expect(m.turn).toBeUndefined();
    expect(new Set(m.waitingOn)).toEqual(new Set(players.map((p) => p.userId)));
    expect(s).toMatchObject({ sprint: 0, over: false, history: [], rules: { sprints: 8, ops: true } });
    expect(s.players).toEqual(newGame(3, s.rules, () => 0).s.players);
    expect(s.perks).toHaveLength(3);
    expect(fromNow(s.deadline), "a day per sprint by default").toBe(24 * HOUR);

    const secrets = await t.run((ctx) => ctx.db.query("secrets").collect());
    expect(secrets.map((x) => x.userId).sort()).toEqual(players.map((p) => p.userId).sort());
    for (const x of secrets) expect(x.data).toEqual(newGame(1, s.rules, () => 0).desks[0]);

    const deadlines = await pending(t, "crunch:deadline");
    expect(deadlines.map((d) => [d.args[0], d.scheduledTime])).toEqual([[{ id, sprint: 0 }, s.deadline]]);
    const reminders = await pending(t, "crunch:remind");
    expect(reminders.map((d) => [d.args[0], fromNow(d.scheduledTime)])).toEqual([[{ id, sprint: 0, strikes: 0 }, REMIND_MS]]);

    const sent = (await pushes(t)).filter((x) => x.title === "Crunch is on");
    expect(sent.map((x) => x.userId).sort()).toEqual(players.map((p) => p.userId).sort());
    expect(sent[0].body).toBe("Sprint 1 is up. 8 sprints, most lines shipped wins.");
    for (const p of players) expect((await p.as.query(api.matches.attention, {})).myTurn).toBe(1);
  });

  test("the settings set the length, the clock and whether ops are on", async () => {
    const t = setup();
    const { id } = await game(t, 2, { sprints: 6, sprintTime: 0, ops: 0 });
    const s = await stateOf(t, id);
    expect(s.rules).toEqual({ sprints: 6, ops: false });
    expect(s.deadline).toBeNull();
    expect(await pending(t, "crunch:deadline")).toEqual([]);
    expect(await pending(t, "crunch:remind")).toHaveLength(1);

    const t2 = setup();
    const timed = await game(t2, 2, { sprints: 10, sprintTime: 48, ops: 1 });
    const s2 = await stateOf(t2, timed.id);
    expect(s2.rules).toEqual({ sprints: 10, ops: true });
    expect(fromNow(s2.deadline)).toBe(48 * HOUR);
  });

  test("a batch of actions is applied in order, to the sender's desk alone", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2);
    const [a, b] = seats;
    const r = await a.as.mutation(api.crunch.act, {
      id,
      sprint: 0,
      seq: 0,
      actions: [
        { t: "tap", n: 4 },
        { t: "buy", gen: 0, n: 1 },
        { t: "run", min: 10 },
      ],
    });
    expect(r).toEqual({ seq: 3 });
    const desk = await deskOf(t, id, a);
    expect(desk).toMatchObject({ seq: 3, left: 470, coffee: 36, done: false, gens: [1, 0, 0, 0, 0, 0, 0, 0] });
    expect(desk.made).toBeCloseTo(5 + 11.5, 9);
    expect(desk.bank).toBeCloseTo(50 + 5 - 12 + 11.5, 9);
    expect(await deskOf(t, id, b)).toEqual(newGame(1, { sprints: 8, ops: true }, () => 0).desks[0]);
    expect((await a.as.mutation(api.crunch.act, { id, sprint: 0, seq: 3, actions: [] })).seq, "an empty batch is fine").toBe(3);
  });

  test("a stale seq, another sprint, or a batch with one bad action changes nothing", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2);
    const [a] = seats;
    const run: Action[] = [{ t: "run", min: 10 }];
    await a.as.mutation(api.crunch.act, { id, sprint: 0, seq: 0, actions: run });
    const before = await deskOf(t, id, a);
    await expect(a.as.mutation(api.crunch.act, { id, sprint: 0, seq: 0, actions: run }), "a double send").rejects.toThrow(
      /changed while you were looking/,
    );
    await expect(a.as.mutation(api.crunch.act, { id, sprint: 0, seq: 2, actions: run }), "from the future").rejects.toThrow(
      /changed while you were looking/,
    );
    await expect(a.as.mutation(api.crunch.act, { id, sprint: 1, seq: 1, actions: run }), "for another sprint").rejects.toThrow(
      /changed while you were looking/,
    );
    await expect(
      a.as.mutation(api.crunch.act, {
        id,
        sprint: 0,
        seq: 1,
        actions: [
          { t: "run", min: 5 },
          { t: "buy", gen: 3, n: 1 },
        ],
      }),
    ).rejects.toThrow("Not enough lines.");
    await expect(a.as.mutation(api.crunch.act, { id, sprint: 0, seq: 1, actions: [{ t: "run", min: 999 }] })).rejects.toThrow(
      "Not that many minutes left.",
    );
    await expect(
      a.as.mutation(api.crunch.act, { id, sprint: 0, seq: 1, actions: [{ t: "op", op: "firewall", target: -1 }] }),
    ).rejects.toThrow("Ops open in sprint 2.");
    const flood: Action[] = Array.from({ length: 401 }, () => ({ t: "tap", n: 1 }));
    await expect(a.as.mutation(api.crunch.act, { id, sprint: 0, seq: 1, actions: flood })).rejects.toThrow("That's too much at once.");
    expect(await deskOf(t, id, a)).toEqual(before);
    expect((await a.as.mutation(api.crunch.act, { id, sprint: 0, seq: 1, actions: run })).seq).toBe(2);
  });

  test("a perk or an op that doesn't exist is refused by name", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2);
    const [a] = seats;
    await expect(a.as.mutation(api.crunch.act, { id, sprint: 0, seq: 0, actions: [{ t: "perk", perk: "nope" }] })).rejects.toThrow(
      "That perk isn't on offer.",
    );
    await expect(a.as.mutation(api.crunch.act, { id, sprint: 0, seq: 0, actions: [{ t: "op", op: "nope", target: 1 }] })).rejects.toThrow(
      "That's not an op.",
    );
    await expect(a.as.mutation(api.crunch.act, { id, sprint: 0, seq: 0, actions: [{ t: "up", key: "nope" }] })).rejects.toThrow(
      "That upgrade isn't open.",
    );
    for (const op of ["constructor", "toString", "__proto__"]) {
      await expect(
        a.as.mutation(api.crunch.act, {
          id,
          sprint: 0,
          seq: 0,
          actions: [
            { t: "op", op, target: 1 },
            { t: "run", min: 1_000_000 },
          ],
        }),
        `an op called ${op} once bought unlimited minutes`,
      ).rejects.toThrow("That's not an op.");
    }
    expect((await deskOf(t, id, a)).left).toBe(SPRINT_MIN);
    const s = await stateOf(t, id);
    const r = await a.as.mutation(api.crunch.act, { id, sprint: 0, seq: 0, actions: [{ t: "perk", perk: s.perks[0] }] });
    expect(r.seq).toBe(1);
    expect((await deskOf(t, id, a)).perk).toBe(s.perks[0]);
  });

  test("nobody acts after the deadline, from outside the table, or signed out", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2, { sprintTime: 12 });
    const [a] = seats;
    const stranger = await signedIn(t, "Lurker");
    const run: Action[] = [{ t: "run", min: 10 }];
    await expect(stranger.as.mutation(api.crunch.act, { id, sprint: 0, seq: 0, actions: run })).rejects.toThrow(
      "You're not playing in this game.",
    );
    await expect(t.mutation(api.crunch.act, { id, sprint: 0, seq: 0, actions: run })).rejects.toThrow("Sign in first.");
    const { deadline } = await stateOf(t, id);
    vi.setSystemTime(deadline! - 1);
    expect((await a.as.mutation(api.crunch.act, { id, sprint: 0, seq: 0, actions: run })).seq, "the last millisecond still counts").toBe(1);
    vi.setSystemTime(deadline!);
    await expect(a.as.mutation(api.crunch.act, { id, sprint: 0, seq: 1, actions: run })).rejects.toThrow("Time's up on this sprint.");
    await expect(a.as.mutation(api.crunch.act, { id, sprint: 0, seq: 1, actions: [{ t: "ship" }] })).rejects.toThrow(
      "Time's up on this sprint.",
    );
    expect((await deskOf(t, id, a)).seq).toBe(1);
  });

  test("nothing I do shows in the public state until the sprint closes", async () => {
    const t = setup();
    const { id, seats } = await game(t, 3, { sprintTime: 0 });
    const [a, b, c] = seats;
    const before = (await get(t, id))!;
    await actAs(t, id, a, { t: "tap", n: 40 }, { t: "buy", gen: 0, n: 3 }, { t: "run", min: 100 }, { t: "buy", gen: 1, n: 1 });
    const mid = (await get(t, id))!;
    expect(JSON.stringify(mid.state)).toBe(JSON.stringify(before.state));
    expect(mid.moveCount, "the match row isn't even rewritten").toBe(before.moveCount);

    await ship(t, id, a);
    const shippedState = await stateOf(t, id);
    const was = before.state as CrunchState;
    expect(shippedState, "shipping shows only that I'm done").toEqual({
      ...was,
      players: was.players.map((p, i) => (i === 0 ? { ...p, done: true } : p)),
    });

    await ship(t, id, b);
    await ship(t, id, c);
    const s1 = await stateOf(t, id);
    expect(s1.sprint).toBe(1);
    expect(s1.players[0].gens).toEqual([3, 1, 0, 0, 0, 0, 0, 0]);
    expect(s1.players[0].score).toBeGreaterThan(SPRINT_MIN);

    await actAs(
      t,
      id,
      a,
      { t: "op", op: "firewall", target: -1 },
      { t: "op", op: "conflict", target: 1 },
      { t: "run", min: 30 },
      { t: "ship" },
    );
    const s2 = await stateOf(t, id);
    expect(s2, "nor do lined-up ops, even once shipped").toEqual({
      ...s1,
      players: s1.players.map((p, i) => (i === 0 ? { ...p, done: true } : p)),
    });
    expect(JSON.stringify(s2)).not.toMatch(/conflict|firewall/);
  });

  test("the board is my own desk, and everyone else's only once I've shipped, never their ops", async () => {
    const t = setup();
    const { id, seats } = await game(t, 3, { sprintTime: 0 });
    const [a, b, c] = seats;
    for (const p of seats) await ship(t, id, p);
    await actAs(t, id, a, { t: "op", op: "firewall", target: -1 }, { t: "op", op: "conflict", target: 1 }, { t: "run", min: 30 });
    await actAs(t, id, b, { t: "tap", n: 4 });

    const mine = (await boardFor(id, a))!;
    expect(mine).toMatchObject({ sprint: 1, seat: 0, others: [null, null, null] });
    expect(mine.desk).toEqual(await deskOf(t, id, a));
    expect(mine.desk!.ops.map((o) => o.op)).toEqual(["firewall", "conflict"]);
    const theirs = (await boardFor(id, c))!;
    expect(theirs).toMatchObject({ sprint: 1, seat: 2, others: [null, null, null] });
    expect(theirs.desk).toEqual(await deskOf(t, id, c));

    await ship(t, id, a);
    expect((await boardFor(id, b))!.others, "someone shipping doesn't open their desk to those still playing").toEqual([null, null, null]);
    expect((await boardFor(id, c))!.others).toEqual([null, null, null]);

    const after = (await boardFor(id, a))!;
    expect(after.desk!.done).toBe(true);
    expect(after.others[0], "my own desk isn't repeated").toBeNull();
    expect(after.others[1]).toEqual(watched(await deskOf(t, id, b)));
    expect(after.others[2]).toEqual(watched(await deskOf(t, id, c)));
    expect(after.others[1]).toMatchObject({ made: 4 * 1.25, left: SPRINT_MIN, done: false });
    expect(Object.keys(after.others[1]!).sort()).toEqual(["done", "gens", "left", "made", "rate", "rust"]);

    await ship(t, id, c);
    const late = (await boardFor(id, c))!;
    expect(late.others[0]).toEqual(watched(await deskOf(t, id, a)));
    expect(JSON.stringify(late.others)).not.toMatch(/conflict|firewall|ops|bank|perk/);
  });

  test("a viewer who isn't playing, or isn't signed in, gets nobody's desk mid-sprint", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2, { sprintTime: 0 });
    await actAs(t, id, seats[0], { t: "tap", n: 4 }, { t: "ship" });
    const stranger = await signedIn(t, "Lurker");
    expect(await stranger.as.query(api.crunch.board, { id })).toEqual({
      sprint: 0,
      seat: -1,
      desk: null,
      others: [null, null],
      started: [true, false],
    });
    expect(await t.query(api.crunch.board, { id })).toBeNull();
    const waiting = await openLobby(t, seats[0]);
    expect(await seats[0].as.query(api.crunch.board, { id: waiting }), "nothing before it starts").toBeNull();
  });

  test("shipping stops the sprint waiting on me, and the last of three is told everyone's waiting", async () => {
    const t = setup();
    const { id, seats } = await game(t, 3, { sprintTime: 0 });
    const [a, b, c] = seats;
    await clearPushes(t);
    await ship(t, id, a);
    expect((await get(t, id))!.waitingOn).toEqual([b.userId, c.userId]);
    expect(await pushes(t)).toEqual([]);
    expect((await a.as.query(api.matches.attention, {})).myTurn).toBe(0);
    expect((await c.as.query(api.matches.attention, {})).myTurn).toBe(1);
    await expect(ship(t, id, a)).rejects.toThrow("You've shipped this sprint.");

    await ship(t, id, b);
    expect((await get(t, id))!.waitingOn).toEqual([c.userId]);
    const sent = await pushes(t);
    expect(sent.map((x) => [x.userId, x.title, x.body])).toEqual([
      [c.userId, "Everyone's waiting on you", "Sprint 1 ships as soon as you do."],
    ]);
    expect((await stateOf(t, id)).sprint).toBe(0);
  });

  test("in a two-player game the last one isn't nagged", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2, { sprintTime: 0 });
    await clearPushes(t);
    await ship(t, id, seats[1]);
    expect((await get(t, id))!.waitingOn).toEqual([seats[0].userId]);
    expect(await pushes(t)).toEqual([]);
  });

  test("the last ship closes the sprint: scores go public, the next one is armed and everyone's told", async () => {
    const t = setup();
    const { id, seats } = await game(t, 3, { sprintTime: 12 });
    const [a, b, c] = seats;
    await actAs(t, id, a, { t: "tap", n: 40 });
    await clearPushes(t);
    vi.setSystemTime(Date.now() + HOUR);
    for (const p of seats) await ship(t, id, p);

    const m = (await get(t, id))!;
    const s = m.state as CrunchState;
    expect(s.sprint).toBe(1);
    expect(s.history).toEqual([{ made: [530, 480, 480], score: [530, 480, 480], ops: [] }]);
    expect(s.players.map((p) => [p.score, p.done])).toEqual([
      [530, false],
      [480, false],
      [480, false],
    ]);
    expect(m.waitingOn).toEqual(seats.map((p) => p.userId));
    expect(fromNow(s.deadline), "a fresh clock from the moment it closed").toBe(12 * HOUR);
    for (const p of seats) expect(await deskOf(t, id, p)).toMatchObject({ sprint: 1, left: SPRINT_MIN, made: 0, done: false, coffee: 40 });
    expect((await deskOf(t, id, a)).lastMade).toBe(530);

    const deadlines = (await pending(t, "crunch:deadline")).map((d) => [d.args[0], d.scheduledTime]);
    expect(deadlines).toContainEqual([{ id, sprint: 1 }, s.deadline]);
    const reminders = (await pending(t, "crunch:remind")).map((d) => [d.args[0], fromNow(d.scheduledTime)]);
    expect(reminders).toContainEqual([{ id, sprint: 1, strikes: 0 }, REMIND_MS]);

    const sent = (await pushes(t)).filter((x) => x.title === "Sprint 2 is up");
    expect(sent.map((x) => x.userId)).toEqual(seats.map((p) => p.userId));
    expect(sent.map((x) => x.body)).toEqual(["You're 1st with 530 lines.", "You're 2nd with 480 lines.", "You're 2nd with 480 lines."]);
    for (const p of [a, b, c]) expect((await p.as.query(api.matches.attention, {})).myTurn).toBe(1);
  });

  test("ops land when the sprint closes, and each player's push names what hit them", async () => {
    const t = setup();
    const { id, seats } = await game(t, 3, { sprintTime: 0 });
    const [a, b] = seats;
    for (const p of seats) await ship(t, id, p);
    await actAs(t, id, a, { t: "op", op: "conflict", target: 1 }, { t: "op", op: "firewall", target: -1 });
    await actAs(t, id, b, { t: "op", op: "meeting", target: 0 });
    expect((await deskOf(t, id, a)).left).toBe(SPRINT_MIN - 120 - 20);
    expect((await deskOf(t, id, b)).left).toBe(SPRINT_MIN - 170);
    await clearPushes(t);
    for (const p of seats) await ship(t, id, p);

    const s = await stateOf(t, id);
    expect(s.sprint).toBe(2);
    expect(s.history).toHaveLength(2);
    expect(s.history[1].ops).toEqual([
      { by: 1, op: "meeting", target: 0, blocked: true },
      { by: 0, op: "conflict", target: 1 },
    ]);
    expect(s.history[1].made).toEqual([340, 310, 480]);
    expect(s.players.map((p) => p.score)).toEqual([820, 790, 960]);
    expect(s.players[1].rate, "the conflict shows in the public rate").toBeCloseTo(0.9, 9);
    expect((await deskOf(t, id, b)).slow).toBeCloseTo(0.1, 9);
    expect((await deskOf(t, id, a)).left, "the meeting bounced").toBe(SPRINT_MIN);
    expect((await deskOf(t, id, a)).ops).toEqual([]);

    const up = (await pushes(t)).filter((x) => x.title === "Sprint 3 is up");
    expect(up.map((x) => x.userId)).toEqual(seats.map((p) => p.userId));
    const [toA, toB, toC] = up;
    expect(toB.body).toBe(`Your Meeting Invite hit ${a.name}'s firewall. ${a.name} left you a merge conflict. You're 3rd with 790 lines.`);
    expect(toA.body).toContain(`${b.name}'s Meeting Invite hit your firewall. `);
    expect(toA.body).toMatch(new RegExp(`ou left ${b.name} a merge conflict\\. You're 2nd with 820 lines\\.$`));
    expect(toC.body, "nothing about ops that weren't theirs").toBe("You're 1st with 960 lines.");
  });

  test("the deadline ships whoever's absent with the intern, and says so", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2, { sprintTime: 12 });
    const [a, b] = seats;
    await actAs(t, id, a, { t: "tap", n: 5 }, { t: "ship" });
    await t.finishInProgressScheduledFunctions();
    await clearPushes(t);
    vi.advanceTimersByTime(12 * HOUR + 1000);
    await t.finishInProgressScheduledFunctions();

    const m = (await get(t, id))!;
    const s = m.state as CrunchState;
    expect(s.sprint).toBe(1);
    expect(s.history).toHaveLength(1);
    expect(s.history[0].covered).toEqual([1]);
    expect(s.history[0].made[0]).toBe(Math.round(5 * 1.25 + SPRINT_MIN));
    expect(s.history[0].made[1], "the intern hires, it doesn't just run the clock").toBeGreaterThan(SPRINT_MIN + 50);
    expect(s.players[1].gens.reduce((x, y) => x + y, 0)).toBeGreaterThan(0);
    expect(fromNow(s.deadline)).toBe(12 * HOUR);
    expect(m.waitingOn).toEqual([a.userId, b.userId]);
    const desk = await deskOf(t, id, b);
    expect(desk).toMatchObject({ sprint: 1, left: SPRINT_MIN, done: false, perk: null, ops: [], rewrites: 0 });
    expect(desk.lastMade).toBeCloseTo(s.history[0].made[1], -1);

    const up = (await pushes(t)).filter((x) => x.title === "Sprint 2 is up");
    expect(up.find((x) => x.userId === b.userId)!.body).toMatch(/^The intern covered your last sprint\. You're 1st with /);
    expect(up.find((x) => x.userId === a.userId)!.body).toMatch(/^You're 2nd with 486 lines\.$/);
  });

  test("the intern picks a sprint up from wherever it was left, and an old deadline does nothing", async () => {
    const t = setup();
    const { id, seats } = await game(t, 3, { sprintTime: 24 });
    const [a, b, c] = seats;
    for (const p of seats) await ship(t, id, p);
    await t.mutation(internal.crunch.deadline, { id, sprint: 0 });
    expect((await stateOf(t, id)).sprint, "sprint 1's deadline, long after it closed").toBe(1);

    await ship(t, id, c);
    await actAs(t, id, a, { t: "op", op: "firewall", target: -1 }, { t: "tap", n: 40 });
    const half = await deskOf(t, id, a);
    await t.mutation(internal.crunch.deadline, { id, sprint: 1 });
    const s = await stateOf(t, id);
    expect(s.sprint).toBe(2);
    expect(s.history[1].covered).toEqual([0, 1]);
    expect(s.history[1].made[2]).toBe(SPRINT_MIN);
    expect(s.history[1].made[0]).toBeGreaterThan(half.made + half.left);
    expect((await deskOf(t, id, a)).seq).toBeGreaterThan(half.seq);
    expect((await get(t, id))!.waitingOn).toEqual([a.userId, b.userId, c.userId]);
  });

  test("reminders go only to whoever still owes a sprint", async () => {
    const t = setup();
    const { id, seats } = await game(t, 3, { sprintTime: 0 });
    const [a, b, c] = seats;
    await ship(t, id, a);
    await t.finishInProgressScheduledFunctions();
    await clearPushes(t);
    vi.advanceTimersByTime(REMIND_MS + 1000);
    await t.finishInProgressScheduledFunctions();
    const sent = await pushes(t);
    expect(sent.map((x) => x.userId)).toEqual([b.userId, c.userId]);
    expect(sent.map((x) => [x.title, x.body])).toEqual([
      ["Sprint 1 is waiting", "Your sprint is still open."],
      ["Sprint 1 is waiting", "Your sprint is still open."],
    ]);
  });

  test("a reminder counts down to the intern, backs off, and stops for a sprint that's closed", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2, { sprintTime: 24 });
    const [a, b] = seats;
    await ship(t, id, b);
    await clearPushes(t);
    const reminders = async () =>
      (await pending(t, "crunch:remind")).map((d) => [(d.args[0] as { strikes: number }).strikes, fromNow(d.scheduledTime)]);
    expect(await reminders()).toEqual([[0, REMIND_MS]]);

    vi.setSystemTime(Date.now() + 6 * HOUR);
    await t.mutation(internal.crunch.remind, { id, sprint: 0, strikes: 0 });
    expect((await pushes(t)).map((x) => [x.userId, x.title, x.body])).toEqual([
      [a.userId, "Sprint 1 is waiting", "18h left, then the intern ships it for you."],
    ]);
    expect(await reminders(), "the second comes six hours on").toContainEqual([1, REMIND_MS]);

    await clearPushes(t);
    vi.setSystemTime(Date.now() + 7 * HOUR);
    await t.mutation(internal.crunch.remind, { id, sprint: 0, strikes: 1 });
    expect((await pushes(t)).map((x) => x.body)).toEqual(["11h left, then the intern ships it for you."]);
    expect(
      (await reminders()).some(([strikes]) => strikes === 2),
      "none past the deadline",
    ).toBe(false);

    await clearPushes(t);
    await t.mutation(internal.crunch.remind, { id, sprint: 3, strikes: 0 });
    expect(await pushes(t)).toEqual([]);
    await ship(t, id, a);
    await clearPushes(t);
    await t.mutation(internal.crunch.remind, { id, sprint: 0, strikes: 0 });
    expect(await pushes(t), "sprint 1 has closed").toEqual([]);
  });

  test("with no deadline the reminders slow to twice a day", async () => {
    const t = setup();
    const { id } = await game(t, 2, { sprintTime: 0 });
    const next = async (strikes: number) => {
      await t.mutation(internal.crunch.remind, { id, sprint: 0, strikes });
      const made = (await pending(t, "crunch:remind")).find((d) => (d.args[0] as { strikes: number }).strikes === strikes + 1)!;
      return fromNow(made.scheduledTime);
    };
    expect(await next(0)).toBe(REMIND_MS);
    expect(await next(1)).toBe(2 * REMIND_MS);
    expect(await next(2)).toBe(2 * REMIND_MS);
  });

  test("resigning from three leaves a game for two, and closes the sprint if they were the last one out", async () => {
    const t = setup();
    const { id, seats } = await game(t, 3, { sprintTime: 0 });
    const [a, b, c] = seats;
    await c.as.mutation(api.matches.resign, { id });
    const m = (await get(t, id))!;
    const s = m.state as CrunchState;
    expect(m.status).toBe("active");
    expect(s).toMatchObject({ sprint: 0, over: false });
    expect(s.players[2]).toMatchObject({ out: true, done: true });
    expect(m.waitingOn).toEqual([a.userId, b.userId]);
    await expect(actAs(t, id, c, { t: "run", min: 1 })).rejects.toThrow("You've shipped this sprint.");
    await c.as.mutation(api.matches.resign, { id });
    expect((await stateOf(t, id)).players.filter((p) => p.out)).toHaveLength(1);

    await ship(t, id, a);
    expect((await stateOf(t, id)).sprint, "a two-player sprint now").toBe(0);
    await clearPushes(t);
    await ship(t, id, b);
    expect((await stateOf(t, id)).sprint).toBe(1);
    await actAs(t, id, a, { t: "tap", n: 3 });
    expect((await boardFor(id, c))!.others, "whoever left doesn't get to watch the desks").toEqual([null, null, null]);
    const up = (await pushes(t)).filter((x) => x.title === "Sprint 2 is up");
    expect(
      up.map((x) => x.userId),
      "whoever left isn't told",
    ).toEqual([a.userId, b.userId]);

    const t2 = setup();
    const other = await game(t2, 3, { sprintTime: 0 });
    await ship(t2, other.id, other.seats[0]);
    await ship(t2, other.id, other.seats[1]);
    await other.seats[2].as.mutation(api.matches.resign, { id: other.id });
    const closed = (await get(t2, other.id))!;
    expect((closed.state as CrunchState).sprint, "the two who'd shipped were only waiting on them").toBe(1);
    expect((closed.state as CrunchState).history).toHaveLength(1);
    expect(closed.waitingOn).toEqual([other.seats[0].userId, other.seats[1].userId]);
    expect(closed.status).toBe("active");

    await other.seats[0].as.mutation(api.matches.resign, { id: other.id });
    const ended = (await get(t2, other.id))!;
    expect(ended.status).toBe("finished");
    expect(ended.result).toMatchObject({
      reason: "last_player",
      draw: false,
      winners: [other.seats[1].userId],
      standings: [[other.seats[1].userId], [other.seats[0].userId, other.seats[2].userId]],
    });
  });

  test("resigning a two-player game ends it", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2);
    const [a, b] = seats;
    await actAs(t, id, b, { t: "tap", n: 40 }, { t: "ship" });
    await b.as.mutation(api.matches.resign, { id });
    const m = (await get(t, id))!;
    expect(m.status).toBe("finished");
    expect(m.result).toMatchObject({ reason: "resign", draw: false, winners: [a.userId], standings: [[a.userId], [b.userId]] });
    expect(m.waitingOn).toBeUndefined();
    expect((m.state as CrunchState).over).toBe(true);
    await expect(actAs(t, id, a, { t: "run", min: 1 })).rejects.toThrow("This game is over.");
    await expect(a.as.mutation(api.matches.resign, { id })).rejects.toThrow(/not in an active game/);
    expect((await boardFor(id, a))!.others[1], "everything shows once it's over").toEqual(watched(await deskOf(t, id, b)));
  });

  test("a whole game: the last sprint ends it with standings by lines shipped and ratings recorded", async () => {
    const t = setup();
    const { id, seats } = await game(t, 3, { sprints: 6, sprintTime: 12 });
    const userIds = seats.map((p) => p.userId);
    for (let sprint = 0; sprint < 6; sprint++) {
      const m = (await get(t, id))!;
      expect(m.status).toBe("active");
      expect((m.state as CrunchState).sprint).toBe(sprint);
      await t.mutation(internal.testing.crunchBots, { id, userIds, style: sprint % 2 ? "raider" : "builder" });
    }
    const m = (await get(t, id))!;
    const s = m.state as CrunchState;
    expect(m.status).toBe("finished");
    expect(s.over).toBe(true);
    expect(s.sprint).toBe(5);
    expect(s.history).toHaveLength(6);
    expect(s.deadline).toBeNull();
    expect(m.waitingOn).toBeUndefined();
    for (const p of s.players) expect(p.score).toBeGreaterThan(6 * SPRINT_MIN);

    const places = standings(s).map((g) => g.map((seat) => userIds[seat]));
    const byScore = [...s.players.keys()].sort((x, y) => s.players[y].score - s.players[x].score);
    expect(places.flat()).toEqual(byScore.map((seat) => userIds[seat]));
    expect(m.result).toEqual({ reason: "sprints", draw: false, winners: places[0], standings: places });

    expect(m.ratingChanges!.map((c) => c.userId)).toEqual(userIds);
    const ratings = await t.run((ctx) => ctx.db.query("ratings").collect());
    expect(ratings.map((r) => [r.mode, r.games])).toEqual(userIds.map(() => ["crunch:classic", 1]));
    expect(ratings.reduce((n, r) => n + r.wins, 0)).toBe(places[0].length === 1 ? 1 : 0);
    const winner = ratings.find((r) => r.userId === places[0][0])!;
    const last = ratings.find((r) => r.userId === places.at(-1)![0])!;
    expect(winner.rating).toBeGreaterThan(last.rating);

    const said = (await pushes(t)).filter((x) => /^You (won|placed|tied)/.test(x.title));
    for (const x of said) expect(x.body).toMatch(/^Crunch vs .*: most lines shipped\.$/);
    expect(said.map((x) => x.userId).sort()).toEqual([...userIds].sort());
    expect(said.find((x) => x.userId === places[0][0])!.title).toMatch(/^You won/);
    expect((await pushes(t)).filter((x) => x.title === "The last sprint is up")).toHaveLength(3);

    const board = (await boardFor(id, seats[0]))!;
    expect(board.others[1]).toEqual(watched(await deskOf(t, id, seats[1])));
    await expect(ship(t, id, seats[0])).rejects.toThrow("This game is over.");
    const after = (await get(t, id))!;
    await t.mutation(internal.crunch.deadline, { id, sprint: 5 });
    await t.mutation(internal.crunch.remind, { id, sprint: 5, strikes: 0 });
    expect((await get(t, id))!.moveCount, "timers left over do nothing").toBe(after.moveCount);
  });

  test("the link preview shows only what's public", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2, { sprints: 6, sprintTime: 0 });
    const [a, b] = seats;
    await actAs(t, id, a, { t: "tap", n: 40 }, { t: "buy", gen: 0, n: 3 }, { t: "run", min: 200 }, { t: "ship" });
    type Preview = { points: number[]; crunch: Record<string, unknown> };
    const mid = (await t.query(internal.previews.match, { id }))! as unknown as Preview;
    expect(mid.crunch).toEqual({
      sprint: 1,
      sprints: 6,
      over: false,
      score: [0, 0],
      rate: [1, 1],
      done: [true, false],
      out: [false, false],
      ops: 0,
    });
    expect(mid.points).toEqual([0, 0]);
    expect(JSON.stringify(mid)).not.toMatch(/bank|coffee|shipped|perk|"gens"|"left"/);

    await ship(t, id, b);
    const desk = await deskOf(t, id, a);
    const next = (await t.query(internal.previews.match, { id }))! as unknown as Preview;
    expect(next.crunch).toMatchObject({ sprint: 2, score: [Math.round(desk.shipped), SPRINT_MIN], done: [false, false], ops: 0 });
    expect(next.points).toEqual([Math.round(desk.shipped), SPRINT_MIN]);
    expect(JSON.stringify(next)).not.toContain(String(desk.bank));

    await b.as.mutation(api.matches.resign, { id });
    const over = (await t.query(internal.previews.match, { id }))! as unknown as Preview & { result: { reason: string; winner: string } };
    expect(over.crunch).toMatchObject({ over: true, out: [false, true] });
    expect(over.result).toMatchObject({ reason: "resign", winner: a.name });
  });
});
