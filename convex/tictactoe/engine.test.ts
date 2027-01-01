import { describe, expect, test } from "vitest";
import { MOST_MOVES, endOf, megaBoard, openCells, play, smallBoard, ticRules, type TicState } from "./engine";

const CLASSIC = ticRules({ mega: 0, vanish: 0 });
const VANISH = ticRules({ mega: 0, vanish: 1 });
const MEGA = ticRules({ mega: 1, vanish: 1 });
const played = (cells: number[], rules = CLASSIC) => cells.reduce<TicState>((s, c) => play(s, rules, c), { moves: [] });

describe("Tic-Tac-Toe", () => {
  test("three in a row wins and ends it", () => {
    const won = played([0, 3, 1, 4, 2]);
    expect(smallBoard(won, CLASSIC)).toMatchObject({ line: [0, 1, 2], end: { winner: 0, reason: "line" } });
    expect(openCells(won, CLASSIC)).toEqual([]);
    expect(() => play(won, CLASSIC, 5)).toThrow("This game is over.");
  });

  test("a full board without a line is a draw", () => {
    expect(endOf(played([0, 1, 2, 4, 3, 5, 7, 6, 8]), CLASSIC)).toEqual({ winner: null, reason: "full" });
  });

  test("a taken square, or one off the board, is refused", () => {
    for (const cell of [0, 9, -1, 0.5]) expect(() => play(played([0]), CLASSIC, cell)).toThrow("That square is taken.");
  });

  test("with vanishing on, the seventh piece removes the first, whose square opens up again", () => {
    const six = played([0, 1, 4, 8, 5, 3], VANISH);
    expect(smallBoard(six, VANISH).fading).toBe(0);
    expect(openCells(six, VANISH)).not.toContain(0);
    const seven = play(six, VANISH, 2);
    expect(smallBoard(seven, VANISH).marks.map((m) => m.cell)).toEqual([1, 4, 8, 5, 3, 2]);
    expect(openCells(seven, VANISH)).toContain(0);
  });

  test("a line that needs the vanishing piece doesn't count", () => {
    const six = played([0, 3, 1, 4, 8, 7], VANISH);
    const after = smallBoard(play(six, VANISH, 2), VANISH);
    expect(after.end).toBeNull();
  });

  test("vanishing games are called at the limit", () => {
    const around = [0, 1, 2, 5, 8, 7, 6, 3];
    let s: TicState = { moves: [] };
    let n = 7;
    while (!endOf(s, VANISH)) {
      const safe = openCells(s, VANISH).filter((c) => endOf({ moves: [...s.moves, c] }, VANISH)?.reason !== "line");
      const from = safe.length ? safe : openCells(s, VANISH);
      n = (n * 48271) % 2147483647;
      s = play(s, VANISH, from[n % from.length] ?? around[0]);
    }
    expect(s.moves.length).toBeLessThanOrEqual(MOST_MOVES);
    expect(endOf({ moves: s.moves }, VANISH)).toEqual({ winner: null, reason: "endless" });
  });
});

describe("Mega", () => {
  const at = (board: number, square: number) => board * 9 + square;

  test("the square you pick sends them to that board", () => {
    const s = played([at(4, 0)], MEGA);
    expect(megaBoard(s).target).toBe(0);
    expect(openCells(s, MEGA)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(() => play(s, MEGA, at(5, 5))).toThrow("You have to play in the top left board.");
  });

  test("winning a small board claims it, and being sent to a finished one opens every other", () => {
    const s = played([at(0, 0), at(0, 3), at(3, 0), at(0, 4), at(4, 0), at(0, 5)], MEGA);
    expect(megaBoard(s).won[0]).toBe(1);
    const sent = play(s, MEGA, at(5, 0));
    expect(megaBoard(sent).target).toBeNull();
    const open = openCells(sent, MEGA);
    expect(open.some((c) => c < 9)).toBe(false);
    expect(open).toHaveLength(81 - 9 - 3);
  });

  test("random games always end, with a winner only when they earned it", () => {
    const reasons = new Set<string>();
    let n = 11;
    for (let game = 0; game < 120; game++) {
      let s: TicState = { moves: [] };
      for (let end = null; !end; end = endOf(s, MEGA)) {
        const open = openCells(s, MEGA);
        n = (n * 48271) % 2147483647;
        s = play(s, MEGA, open[n % open.length]);
      }
      const { won, end, line } = megaBoard(s);
      const count = (seat: number) => won.filter((w) => w === seat).length;
      reasons.add(end!.reason);
      if (end!.reason === "line") expect(line!.every((b) => won[b] === end!.winner)).toBe(true);
      if (end!.reason === "boards") expect(count(end!.winner!)).toBeGreaterThan(count(1 - end!.winner!));
      if (end!.reason === "full") expect(count(0)).toBe(count(1));
    }
    expect(reasons).toContain("line");
    expect(reasons).toContain("boards");
  });
});
