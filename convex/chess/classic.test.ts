import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { ClassicState } from "../chess";
import { setup, signedIn } from "../test.setup";
import { replay, withHistory } from "./review";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-20T12:00:00Z"));
});
afterEach(() => vi.useRealTimers());

const KNIGHTS_OUT_AND_BACK = ["g1f3", "g8f6", "f3g1", "f6g8"];

async function classicGame() {
  const t = setup();
  const players = [await signedIn(t, "Shlok"), await signedIn(t, "Chris")];
  let id: Id<"matches"> | undefined;
  for (const p of players) id = await p.as.mutation(api.matches.queue, { mode: "chess:classic" });
  const match = async () => (await t.run((ctx) => ctx.db.get(id!)))!;
  const play = async (...lans: string[]) => {
    for (const lan of lans) {
      const { turn } = await match();
      const mover = players.find((p) => p.userId === turn)!;
      await mover.as.mutation(api.chess.move, { id: id!, from: lan.slice(0, 2), to: lan.slice(2, 4) });
    }
  };
  const store = (state: ClassicState) => t.run((ctx) => ctx.db.patch(id!, { state }));
  return { match, play, store };
}

describe("threefold repetition", () => {
  test("the third time the same position comes up, a Classic game is drawn", async () => {
    const g = await classicGame();
    await g.play(...KNIGHTS_OUT_AND_BACK, ...KNIGHTS_OUT_AND_BACK.slice(0, 3));
    expect((await g.match()).status, "twice isn't enough").toBe("active");
    await g.play(KNIGHTS_OUT_AND_BACK[3]);
    expect(await g.match()).toMatchObject({ status: "finished", result: { draw: true, winners: [], reason: "repetition" } });
  });

  test("a game whose stored moves don't lead to its stored position plays on from the position", async () => {
    const g = await classicGame();
    const fen = replay(["e2e4", "e7e5"]).fen();
    const at = Date.now();
    await g.store({ kind: "classic", fen, moves: [{ san: "e4", lan: "e2e4", at }] });
    await g.play("g1f3");
    expect(((await g.match()).state as ClassicState).fen).toBe(replay(["e2e4", "e7e5", "g1f3"]).fen());
  });

  test("the history is only trusted when it reaches the position", () => {
    const lans = [...KNIGHTS_OUT_AND_BACK, ...KNIGHTS_OUT_AND_BACK];
    const fen = replay(lans).fen();
    expect(withHistory(fen, lans).isThreefoldRepetition()).toBe(true);
    expect(withHistory(fen, lans.slice(4)).isThreefoldRepetition()).toBe(false);
    expect(withHistory(fen, ["e2e5"]).fen(), "a stored move that isn't legal doesn't stop the game").toBe(fen);
  });
});
