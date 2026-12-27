import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Chess } from "chess.js";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { ClassicState } from "../chess";
import { setup, signedIn } from "../test.setup";
import { replay } from "./review";
import {
  MAX_PLAN_MOVES,
  NOW,
  addMove,
  arm,
  attempt,
  checkedPlan,
  disarm,
  emptyPlan,
  lineTo,
  planAt,
  removeMove,
  setMarks,
  toggleMark,
  type Plan,
  type Side,
} from "./plan";

function grow(plan: Plan, played: string[], line: string[]): [Plan, number] {
  const chess = replay(played);
  let at = NOW;
  for (const lan of line) {
    const move = attempt(chess, lan)!;
    [plan, at] = addMove(plan, at, move);
  }
  return [plan, at];
}

function armed(plan: Plan, played: string[], line: string[], me: Side): Plan {
  const [grown, at] = grow(plan, played, line);
  return arm(grown, at, me);
}

const autos = (plan: Plan) => plan.moves.filter((m) => m.auto).map((m) => m.san);

describe("the plan tree", () => {
  test("lines share their start and branch where they differ", () => {
    let plan = emptyPlan(1);
    [plan] = grow(plan, ["e2e4"], ["e7e5", "g1f3", "b8c6"]);
    [plan] = grow(plan, ["e2e4"], ["e7e5", "f1c4", "g8f6"]);
    expect(plan.moves.map((m) => m.san)).toEqual(["e5", "Nf3", "Nc6", "Bc4", "Nf6"]);
    expect(lineTo(plan, plan.moves.at(-1)!.id).map((m) => m.san)).toEqual(["e5", "Bc4", "Nf6"]);
    expect(removeMove(plan, plan.moves[1].id).moves.map((m) => m.san)).toEqual(["e5", "Bc4", "Nf6"]);
  });

  test("arming a line readies every reply of mine on the way, never my very next move", () => {
    const black = armed(emptyPlan(1), ["e2e4"], ["e7e5", "g1f3", "b8c6", "f1b5", "a7a6"], "b");
    expect(autos(black), "it's my move, so the first one waits for Confirm").toEqual(["Nc6", "a6"]);
    const white = armed(emptyPlan(1), ["e2e4"], ["e7e5", "g1f3", "b8c6", "f1b5"], "w");
    expect(autos(white)).toEqual(["Nf3", "Bb5"]);
  });

  test("one reply per move of theirs: arming another turns the first and all that followed it off", () => {
    let plan = armed(emptyPlan(1), ["e2e4"], ["e7e5", "g1f3", "b8c6", "f1b5"], "w");
    plan = armed(plan, ["e2e4"], ["e7e5", "f1c4"], "w");
    expect(autos(plan)).toEqual(["Bc4"]);
    expect(autos(disarm(plan, plan.moves.find((m) => m.san === "Bc4")!.id))).toEqual([]);
  });

  test("the plan follows the game down the line that was played and drops the rest", () => {
    let plan = armed(emptyPlan(1), ["e2e4"], ["e7e5", "g1f3", "b8c6", "f1b5"], "w");
    [plan] = grow(plan, ["e2e4"], ["c7c5", "g1f3"]);
    plan = setMarks(plan, plan.moves[1].id, [{ from: "f3", to: "e5", color: "red" }]);
    const later = planAt(plan, ["e2e4", "e7e5", "g1f3"], "w");
    expect(later).toMatchObject({ ply: 3, marks: [{ from: "f3", to: "e5", color: "red" }] });
    expect(later.moves.map((m) => m.san)).toEqual(["Nc6", "Bb5"]);
    expect(planAt(plan, ["e2e4", "d7d5"], "w")).toEqual(emptyPlan(2));
  });

  test("marks toggle, and drawing one again in another color recolors it", () => {
    const green = toggleMark([], { from: "e2", to: "e4", color: "green" });
    expect(toggleMark(green, { from: "e2", to: "e4", color: "green" })).toEqual([]);
    expect(toggleMark(green, { from: "e2", to: "e4", color: "red" })).toEqual([{ from: "e2", to: "e4", color: "red" }]);
    expect(toggleMark(green, { from: "e2", color: "green" })).toHaveLength(2);
  });

  test("a plan from a phone is checked move by move", () => {
    const fen = replay(["e2e4"]).fen();
    const plan = armed(emptyPlan(1), ["e2e4"], ["e7e5", "g1f3"], "w");
    expect(checkedPlan(plan, fen, "w")).toEqual(plan);
    const with2 = (patch: object) => ({ ...plan, moves: [plan.moves[0], { ...plan.moves[1], ...patch }] });
    expect(() => checkedPlan(with2({ lan: "g1g5" }), fen, "w")).toThrow("doesn't fit");
    expect(() => checkedPlan(with2({ after: 9 }), fen, "w")).toThrow("doesn't fit");
    expect(() => checkedPlan(with2({ id: 1 }), fen, "w")).toThrow("doesn't fit");
    expect(checkedPlan(with2({ san: "a lie" }), fen, "w").moves[1].san).toBe("Nf3");
    expect(() => checkedPlan({ ...plan, marks: [{ from: "z9", color: "red" }] }, fen, "w")).toThrow("not a square");
    expect(autos(checkedPlan(plan, fen, "b")), "only my own replies can play themselves").toEqual([]);
  });

  test("the biggest plan allowed is checked well inside a function's second", () => {
    let plan = emptyPlan(0);
    for (const first of new Chess().moves({ verbose: true }))
      for (const second of new Chess(first.after).moves({ verbose: true }).slice(0, 14)) [plan] = grow(plan, [], [first.lan, second.lan]);
    expect(plan.moves).toHaveLength(MAX_PLAN_MOVES);
    const started = performance.now();
    checkedPlan(plan, new Chess().fen(), "w");
    expect(performance.now() - started).toBeLessThan(700);
  });
});

describe("plans on the server", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubEnv("ALLOW_TEST_HELPERS", "1");
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  async function game() {
    const t = setup();
    const players = [await signedIn(t, "Shlok"), await signedIn(t, "Chris")];
    for (const p of players) await t.run((ctx) => ctx.db.patch(p.userId, { isTest: true }));
    let id!: Id<"matches">;
    for (const p of players) id = await p.as.mutation(api.matches.queue, { mode: "chess:classic" });
    const match = async () => (await t.run((ctx) => ctx.db.get(id)))!;
    const seats = (await match()).players;
    const [white, black] = ["w", "b"].map((c) => players.find((p) => p.userId === seats.find((s) => s.color === c)!.userId)!);
    const play = (who: typeof white, lan: string) =>
      who.as.mutation(api.chess.move, { id, from: lan.slice(0, 2), to: lan.slice(2, 4), promotion: lan[4] });
    const sans = async () => ((await match()).state as ClassicState).moves.map((m) => m.san);
    const pushes = async (who: typeof white) =>
      (await t.run((ctx) => ctx.db.query("testPushes").collect()))
        .filter((p) => p.userId === who.userId)
        .map((p) => `${p.title} | ${p.body}`);
    const save = (who: typeof white, plan: Plan) => who.as.mutation(api.chess.savePlan, { id, plan });
    const read = (who: typeof white) => who.as.query(api.chess.plan, { id });
    return { t, id, white, black, match, play, sans, pushes, save, read };
  }

  test("a readied reply plays itself the moment they make the move, and the rest of the line stays ready", async () => {
    const g = await game();
    await g.play(g.white, "e2e4");
    await g.save(g.white, armed(emptyPlan(1), ["e2e4"], ["e7e5", "g1f3", "b8c6", "f1b5"], "w"));
    expect(await g.read(g.black), "nobody sees the other side's plan").toBeNull();
    await g.play(g.black, "e7e5");
    expect(await g.sans()).toEqual(["e4", "e5", "Nf3"]);
    const m = await g.match();
    expect(m).toMatchObject({ turn: g.black.userId, moveCount: 3 });
    expect((m.state as ClassicState).moves.map((x) => !!x.planned)).toEqual([false, false, true]);
    expect((await g.pushes(g.white)).at(-1)).toMatch(/ played e5 \| Your plan answered with Nf3\.$/);
    expect((await g.pushes(g.black)).at(-1)).toMatch(/ played Nf3 \| They had it planned\. Your move\.$/);
    expect((await g.read(g.white))!.moves.map((x) => x.san)).toEqual(["Nc6", "Bb5"]);
    await g.play(g.black, "b8c6");
    expect(await g.sans()).toEqual(["e4", "e5", "Nf3", "Nc6", "Bb5"]);
  });

  test("another move than the planned one just waits for them, and the plan is dropped", async () => {
    const g = await game();
    await g.play(g.white, "e2e4");
    await g.save(g.white, armed(emptyPlan(1), ["e2e4"], ["e7e5", "g1f3"], "w"));
    await g.play(g.black, "c7c5");
    expect(await g.sans()).toEqual(["e4", "c5"]);
    expect(await g.match()).toMatchObject({ turn: g.white.userId, moveCount: 2 });
    expect((await g.read(g.white))!.moves).toEqual([]);
  });

  test("a line that isn't readied never plays, and neither does a plan on your own move", async () => {
    const g = await game();
    await g.save(g.white, grow(emptyPlan(0), [], ["e2e4", "e7e5", "g1f3"])[0]);
    expect(await g.sans()).toEqual([]);
    await g.play(g.white, "e2e4");
    await g.play(g.black, "e7e5");
    expect(await g.sans()).toEqual(["e4", "e5"]);
  });

  test("two plans play each other out, up to checkmate", async () => {
    const g = await game();
    const mate = ["f2f3", "e7e5", "g2g4", "d8h4"];
    await g.save(g.white, armed(emptyPlan(0), [], mate.slice(0, 3), "w"));
    await g.save(g.black, armed(emptyPlan(0), [], mate, "b"));
    await g.play(g.white, "f2f3");
    expect(await g.sans()).toEqual(["f3", "e5", "g4", "Qh4#"]);
    expect(await g.match()).toMatchObject({ status: "finished", moveCount: 4, result: { winners: [g.black.userId], reason: "checkmate" } });
  });

  test("a plan saved just as they moved is kept, but the reply waits for a tap", async () => {
    const g = await game();
    await g.play(g.white, "e2e4");
    const late = armed(emptyPlan(1), ["e2e4"], ["e7e5", "g1f3", "b8c6", "f1b5"], "w");
    await g.play(g.black, "e7e5");
    await g.save(g.white, late);
    expect(await g.sans()).toEqual(["e4", "e5"]);
    const kept = (await g.read(g.white))!;
    expect(kept.moves.map((m) => m.san)).toEqual(["Nf3", "Nc6", "Bb5"]);
    expect(autos(kept)).toEqual(["Bb5"]);
    await g.play(g.white, "g1f3");
    await g.play(g.black, "b8c6");
    expect(await g.sans()).toEqual(["e4", "e5", "Nf3", "Nc6", "Bb5"]);
  });

  test("only players can save a plan, and only while the game is on", async () => {
    const g = await game();
    const sam = await signedIn(g.t, "Sam");
    await expect(sam.as.mutation(api.chess.savePlan, { id: g.id, plan: emptyPlan(0) })).rejects.toThrow("not playing");
    expect(await sam.as.query(api.chess.plan, { id: g.id })).toBeNull();
    await g.black.as.mutation(api.matches.resign, { id: g.id });
    await expect(g.save(g.white, emptyPlan(0))).rejects.toThrow("over");
  });
});
