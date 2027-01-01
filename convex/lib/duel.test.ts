import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { REMINDER_MS } from "../modes";
import { setup, signedIn } from "../test.setup";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2027-01-01T12:00:00Z"));
});
afterEach(() => vi.useRealTimers());

type T = ReturnType<typeof setup>;

const get = async (t: T, id: Id<"matches">) => (await t.run((ctx) => ctx.db.get(id)))!;
const pushes = async (t: T) =>
  (await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect()))
    .filter((s) => s.name === "push:sendToUser" && s.state.kind === "pending")
    .map((s) => s.args[0] as { userId: Id<"users">; title: string; body: string });

async function game(t: T, mode: string, settings?: Record<string, number>) {
  vi.stubEnv("ALLOW_TEST_HELPERS", "1");
  const both = [await signedIn(t, "Shlok"), await signedIn(t, "Chris")];
  const id = await both[0].as.mutation(api.matches.queue, { mode, settings });
  await both[1].as.mutation(api.matches.queue, { mode });
  const m = await get(t, id);
  const seats = m.players.map((p) => both.find((b) => b.userId === p.userId)!);
  return { id, seats };
}

describe("Connect Four on the server", () => {
  const dropAll = async (t: T, id: Id<"matches">, seats: Awaited<ReturnType<typeof game>>["seats"], cols: number[], from = 0) => {
    for (const [i, col] of cols.entries())
      await seats[(from + i) % 2].as.mutation(api.connect.move, { id, seen: from + i, kind: "drop", col });
  };

  test("the first seat starts, moves pass the turn and push, and four in a row ends it with ratings", async () => {
    const t = setup();
    const { id, seats } = await game(t, "connect:classic");
    const m = await get(t, id);
    expect(m).toMatchObject({ status: "active", turn: seats[0].userId, state: { moves: [] } });
    expect(m.players.map((p) => p.color)).toEqual(["red", "yellow"]);
    await dropAll(t, id, seats, [3]);
    expect((await get(t, id)).turn).toBe(seats[1].userId);
    expect((await pushes(t)).find((p) => p.title.endsWith("dropped in column 4"))).toMatchObject({
      userId: seats[1].userId,
      body: "Your move.",
    });
    await dropAll(t, id, seats, [0, 3, 0, 3, 0, 3], 1);
    const done = await get(t, id);
    expect(done).toMatchObject({ status: "finished", result: { winners: [seats[0].userId], draw: false, reason: "four" } });
    expect(done.ratingChanges).toHaveLength(2);
    expect((await pushes(t)).filter((p) => p.body.endsWith("four in a row."))).toHaveLength(2);
    const preview = await t.query(internal.previews.match, { id });
    expect(preview).toMatchObject({ connect: { w: 7, h: 6 }, toMove: null, result: { how: "with four in a row" } });
  });

  test("a move off turn, from a stale board, or a pop with Pop Out off is refused", async () => {
    const t = setup();
    const { id, seats } = await game(t, "connect:classic");
    await expect(seats[1].as.mutation(api.connect.move, { id, seen: 0, kind: "drop", col: 0 })).rejects.toThrow("It's not your turn.");
    await dropAll(t, id, seats, [0, 1]);
    await expect(seats[0].as.mutation(api.connect.move, { id, seen: 0, kind: "drop", col: 0 })).rejects.toThrow("The board changed");
    await expect(seats[0].as.mutation(api.connect.move, { id, seen: 2, kind: "pop", col: 0 })).rejects.toThrow("only pop your own");
  });

  test("Pop Out and the board size come from the settings", async () => {
    const t = setup();
    const { id, seats } = await game(t, "connect:classic", { pop: 1, size: 9 });
    await dropAll(t, id, seats, [8, 1]);
    await seats[0].as.mutation(api.connect.move, { id, seen: 2, kind: "pop", col: 8 });
    expect(await t.query(internal.previews.match, { id })).toMatchObject({ connect: { w: 9, h: 7, discs: [{ col: 1, row: 0, seat: 1 }] } });
  });

  test("resigning, or running out of time, gives the other player the win", async () => {
    const t = setup();
    const first = await game(t, "connect:classic");
    await first.seats[1].as.mutation(api.matches.resign, { id: first.id });
    expect((await get(t, first.id)).result).toMatchObject({ winners: [first.seats[0].userId], reason: "resign" });

    const t2 = setup();
    const timed = await game(t2, "connect:classic", { moveTime: 24 });
    for (let strikes = 0; strikes < 3; strikes++) {
      vi.advanceTimersByTime(REMINDER_MS);
      await t2.mutation(internal.matches.remind, { id: timed.id, moveCount: 0, strikes });
    }
    expect((await get(t2, timed.id)).result).toMatchObject({ winners: [timed.seats[1].userId], reason: "timeout" });
  });
});

describe("Tic-Tac-Toe on the server", () => {
  const playAll = async (t: T, id: Id<"matches">, seats: Awaited<ReturnType<typeof game>>["seats"], cells: number[]) => {
    for (const [i, cell] of cells.entries()) await seats[i % 2].as.mutation(api.tictactoe.move, { id, seen: i, cell });
  };

  test("three in a row wins, and a full board draws", async () => {
    const t = setup();
    const won = await game(t, "tictactoe:classic");
    await playAll(t, won.id, won.seats, [0, 3, 1, 4, 2]);
    expect((await get(t, won.id)).result).toMatchObject({ winners: [won.seats[0].userId], reason: "line" });
    const t2 = setup();
    const drawn = await game(t2, "tictactoe:classic", { vanish: 0 });
    await playAll(t2, drawn.id, drawn.seats, [0, 1, 2, 4, 3, 5, 7, 6, 8]);
    expect((await get(t2, drawn.id)).result).toMatchObject({ winners: [], draw: true, reason: "full" });
  });

  test("the Mega switch plays nine boards, and the push says which board you're sent to", async () => {
    const t = setup();
    const { id, seats } = await game(t, "tictactoe:classic", { mega: 1 });
    await playAll(t, id, seats, [4 * 9]);
    expect((await pushes(t)).find((p) => p.title.includes("took the top left square of the middle board"))).toMatchObject({
      userId: seats[1].userId,
      body: "Your move, in the top left board.",
    });
    await expect(seats[1].as.mutation(api.tictactoe.move, { id, seen: 1, cell: 40 })).rejects.toThrow("top left board");
    expect(await t.query(internal.previews.match, { id })).toMatchObject({ tictactoe: { target: 0, won: Array(9).fill(null) } });
  });
});
