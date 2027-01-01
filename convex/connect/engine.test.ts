import { describe, expect, test } from "vitest";
import { MOST_MOVES, boardOf, connectRules, landingRow, play, poppable, type ConnectMove, type ConnectState } from "./engine";

const RULES = connectRules({ size: 7, pop: 0 });
const POP = connectRules({ size: 7, pop: 1 });
const drop = (col: number): ConnectMove => ({ kind: "drop", col });
const pop = (col: number): ConnectMove => ({ kind: "pop", col });
const played = (moves: ConnectMove[], rules = RULES) => moves.reduce<ConnectState>((s, m) => play(s, rules, m), { moves: [] });
const ended = (cols: number[], rules = RULES) => boardOf(played(cols.map(drop), rules), rules);

describe("Connect Four", () => {
  test("discs stack from the bottom and turns alternate", () => {
    const board = ended([3, 3, 2]);
    expect(board.discs).toEqual([
      { id: 2, seat: 0, col: 2, row: 0 },
      { id: 0, seat: 0, col: 3, row: 0 },
      { id: 1, seat: 1, col: 3, row: 1 },
    ]);
    expect(board.turn).toBe(1);
    expect(landingRow(board, RULES, 3)).toBe(2);
    expect(board.end).toBeNull();
  });

  test.each([
    ["across", [0, 0, 1, 1, 2, 2, 3], 0],
    ["up", [0, 1, 0, 1, 0, 1, 0], 0],
    ["rising", [0, 1, 1, 2, 2, 3, 2, 3, 3, 6, 3], 0],
    ["falling", [6, 5, 5, 4, 4, 3, 4, 3, 3, 0, 3], 0],
    ["for the second player", [6, 0, 6, 1, 5, 2, 5, 3], 1],
  ])("four %s wins", (_, cols, winner) => {
    const board = ended(cols);
    expect(board.end).toEqual({ winner, reason: "four" });
    expect(board.four).toHaveLength(4);
    expect(() => play({ moves: cols.map(drop) }, RULES, drop(5))).toThrow("This game is over.");
  });

  test("one disc finishing two lines marks all of both", () => {
    const board = ended([0, 0, 1, 1, 2, 2, 6, 0, 6, 1, 6, 2, 4, 5, 5, 4, 3]);
    expect(board.end?.winner).toBe(0);
    expect(board.four.length).toBeGreaterThan(4);
  });

  test("a full column, a missing one and a pop without Pop Out are refused", () => {
    const full = played([0, 0, 0, 0, 0, 0].map(drop));
    expect(landingRow(boardOf(full, RULES), RULES, 0)).toBeNull();
    expect(() => play(full, RULES, drop(0))).toThrow("That column is full.");
    for (const col of [-1, 7, 0.5]) expect(() => play(full, RULES, drop(col))).toThrow("There's no such column.");
    expect(() => play(full, RULES, pop(0))).toThrow("You can only pop your own disc.");
  });

  test("a pop takes your own bottom disc and drops the rest", () => {
    const state = played([0, 0, 1].map(drop), POP);
    const before = boardOf({ moves: [...state.moves, drop(2)] }, POP);
    expect(poppable(before, POP, 0)).toEqual([0, 1]);
    const after = boardOf(play(play(state, POP, drop(2)), POP, pop(0)), POP);
    expect(after.discs.filter((d) => d.col === 0)).toEqual([{ id: 1, seat: 1, col: 0, row: 0 }]);
    expect(() => play(state, POP, pop(0))).toThrow("You can only pop your own disc.");
  });

  test("a pop that lines up four for both goes to whoever popped", () => {
    const state = played([0, 0, 2, 1, 1, 3, 3, 1, 2, 2, 0, 3, 6, 0].map(drop), POP);
    expect(boardOf(state, POP).end).toBeNull();
    const board = boardOf(play(state, POP, pop(0)), POP);
    const rowOf = (row: number) => board.discs.filter((d) => d.row === row && d.col < 4).map((d) => d.seat);
    expect([rowOf(1), rowOf(2)]).toEqual([
      [0, 0, 0, 0],
      [1, 1, 1, 1],
    ]);
    expect(board.end).toEqual({ winner: 0, reason: "four" });
  });

  test("a full board with no four is a draw, and a game that never ends is called at the limit", () => {
    const columns = [0, 1, 2, 3, 4, 5, 6];
    const filler = [
      0, 1, 0, 1, 0, 1, 1, 0, 1, 0, 1, 0, 2, 3, 2, 3, 2, 3, 3, 2, 3, 2, 3, 2, 4, 5, 4, 5, 4, 5, 5, 4, 5, 4, 5, 4, 6, 6, 6, 6, 6, 6,
    ];
    const board = ended(filler);
    expect(columns.every((c) => landingRow(board, RULES, c) === null)).toBe(true);
    expect(board.end).toEqual({ winner: null, reason: "full" });
    const loop = [drop(0), drop(6), pop(0), pop(6)];
    const endless = Array.from({ length: MOST_MOVES }, (_, i) => loop[i % 4]);
    expect(boardOf({ moves: endless.slice(0, -1) }, POP).end).toBeNull();
    expect(boardOf({ moves: endless }, POP).end).toEqual({ winner: null, reason: "endless" });
  });

  test.each([7, 8, 9])("random games on a board %i wide always end, and a pop can hand over the win", (size) => {
    let handedOver = 0;
    for (const popOn of [0, 1]) {
      const rules = connectRules({ size, pop: popOn });
      let n = size * 31 + popOn + 1;
      const pick = (of: number) => (n = (n * 48271) % 2147483647) % of;
      for (let game = 0; game < 25; game++) {
        let s: ConnectState = { moves: [] };
        for (;;) {
          const board = boardOf(s, rules);
          if (board.end) break;
          expect(board.discs.every((d) => d.row < rules.h)).toBe(true);
          const drops = Array.from({ length: rules.w }, (_, c) => c).filter((c) => landingRow(board, rules, c) !== null);
          const options = [...drops.map(drop), ...poppable(board, rules, board.turn).map(pop)];
          expect(options.length).toBeGreaterThan(0);
          s = play(s, rules, options[pick(options.length)]);
        }
        expect(s.moves.length).toBeLessThanOrEqual(MOST_MOVES);
        if (boardOf(s, rules).end!.winner === s.moves.length % 2) handedOver++;
      }
      if (!popOn) expect(handedOver).toBe(0);
    }
    expect(handedOver).toBeGreaterThan(0);
  });
});
