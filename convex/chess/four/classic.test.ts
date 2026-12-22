import { describe, expect, test } from "vitest";
import { onBoard, type Color4, type Kind } from "./board";
import {
  initialFour,
  inCheck,
  legalMoves,
  legalTargetsFrom,
  liveColors,
  move4,
  retire4,
  fourBoards,
  fourCaptures,
  type FourState,
  type Piece4,
} from "./classic";

const sq = (s: string): [number, number] => [s.charCodeAt(0) - 97, Number(s.slice(1)) - 1];
function custom(turn: Color4, ...specs: string[]): FourState {
  const pieces: Piece4[] = specs.map((spec, id) => {
    const [, color, kind, square] = spec.match(/^(red|blue|yellow|green)([KQRBNP])@(\w+)$/)!;
    const [x, y] = sq(square);
    return { id, color: color as Color4, kind: kind as Kind, x, y, moved: true };
  });
  return { ...initialFour(), pieces, turn };
}
const go = (s: FourState, from: string, to: string) => {
  const next = move4(s, sq(from), sq(to));
  if (!next) throw new Error(`illegal: ${from}-${to}`);
  return next;
};
const KINGS = ["redK@h1", "blueK@a7", "yellowK@g14", "greenK@n8"];

describe("setup", () => {
  test("16 pieces each, kings on h1, a7, g14 and n8, nothing in the corners", () => {
    const s = initialFour();
    expect(s.pieces).toHaveLength(64);
    for (const c of ["red", "blue", "yellow", "green"] as const) expect(s.pieces.filter((p) => p.color === c)).toHaveLength(16);
    const kings = s.pieces.filter((p) => p.kind === "K").map((p) => [p.color, p.x, p.y]);
    expect(kings).toEqual([
      ["red", 7, 0],
      ["blue", 0, 6],
      ["yellow", 6, 13],
      ["green", 13, 7],
    ]);
    expect(onBoard(0, 0)).toBe(false);
    expect(onBoard(2, 11)).toBe(false);
    expect(onBoard(3, 13)).toBe(true);
  });

  test("everyone opens with 20 moves and turns go clockwise", () => {
    let s = initialFour();
    expect(legalMoves(s, "red")).toHaveLength(20);
    expect(legalMoves(s, "blue")).toHaveLength(20);
    s = go(s, "e2", "e4");
    expect(s.turn).toBe("blue");
    s = go(s, "b5", "d5");
    expect(s.turn).toBe("yellow");
    s = go(s, "f13", "f11");
    expect(s.turn).toBe("green");
    s = go(s, "m10", "k10");
    expect(s.turn).toBe("red");
  });

  test("you can only move your own pieces on your turn", () => {
    const s = initialFour();
    expect(move4(s, sq("b5"), sq("c5"))).toBeNull();
    expect(legalTargetsFrom(s, ...sq("b5"))).toEqual([]);
  });
});

describe("pieces", () => {
  test("pawns walk toward the middle for every army", () => {
    const s = initialFour();
    expect(legalTargetsFrom(s, ...sq("e2")).map(([x, y]) => [x, y])).toEqual([sq("e3"), sq("e4")]);
    const blue = { ...s, turn: "blue" as const };
    expect(legalTargetsFrom(blue, ...sq("b5"))).toEqual([sq("c5"), sq("d5")]);
    const yellow = { ...s, turn: "yellow" as const };
    expect(legalTargetsFrom(yellow, ...sq("e13"))).toEqual([sq("e12"), sq("e11")]);
    const green = { ...s, turn: "green" as const };
    expect(legalTargetsFrom(green, ...sq("m5"))).toEqual([sq("l5"), sq("k5")]);
  });

  test("pawns promote to a 1-point queen on their 8th rank", () => {
    let s = custom("red", ...KINGS, "redP@e7");
    s = go(s, "e7", "e8");
    const q = s.pieces.find((p) => p.x === 4 && p.y === 7)!;
    expect(q).toMatchObject({ kind: "Q", promoted: true });
    expect(s.moves.at(-1)?.text, "the new queen also checks green's king along the 8th rank").toBe("e8=Q+");
  });

  test("captures score by piece, and promoted queens are worth 1", () => {
    let s = custom("red", ...KINGS, "redR@e4", "blueN@e9", "blueQ@j4");
    s = go(s, "e4", "e9");
    expect(s.points.red).toBe(3);
    const promoted = custom("red", ...KINGS, "redR@e4", "blueQ@e9");
    promoted.pieces = promoted.pieces.map((p) => (p.kind === "Q" ? { ...p, promoted: true } : p));
    expect(go(promoted, "e4", "e9").points.red).toBe(1);
  });

  test("you can't move into check or leave your king in it", () => {
    const s = custom("red", "redK@h1", "redR@h2", "blueK@a7", "yellowR@h10", "yellowK@g14", "greenK@n8");
    expect(
      legalTargetsFrom(s, ...sq("h2")).every(([x]) => x === 7),
      "the rook on h2 is pinned against the king by yellow's rook",
    ).toBe(true);
    const exposed = custom("red", "redK@h1", "blueK@a7", "yellowR@i10", "yellowK@g14", "greenK@n8");
    expect(legalTargetsFrom(exposed, ...sq("h1"))).not.toContainEqual(sq("i1"));
  });

  test("castling both ways, not through check", () => {
    const s = custom("red", "redK@h1", "redR@k1", "redR@d1", "blueK@a7", "yellowK@g14", "greenK@n8");
    s.pieces = s.pieces.map((p) => (p.color === "red" ? { ...p, moved: false } : p));
    expect(legalTargetsFrom(s, ...sq("h1"))).toEqual(expect.arrayContaining([sq("j1"), sq("f1")]));
    const short = go(s, "h1", "j1");
    expect(short.pieces.find((p) => p.kind === "R" && p.color === "red" && p.x === 8 && p.y === 0)).toBeTruthy();
    expect(short.moves.at(-1)?.text).toBe("O-O");
    const guarded = custom("red", "redK@h1", "redR@k1", "blueK@a7", "yellowR@i10", "yellowK@g14", "greenK@n8");
    guarded.pieces = guarded.pieces.map((p) => (p.color === "red" ? { ...p, moved: false } : p));
    expect(legalTargetsFrom(guarded, ...sq("h1"))).not.toContainEqual(sq("j1"));
  });
});

describe("going out", () => {
  const mateSetup = () =>
    custom(
      "red",
      "redK@h1",
      "redR@d5",
      "blueK@a7",
      "blueP@b9",
      "yellowK@g14",
      "yellowP@f13",
      "yellowP@g13",
      "yellowP@h13",
      "greenK@n8",
      "greenP@m6",
    );

  test("checkmate takes a player out on their turn and scores 20 for the mater", () => {
    let s = mateSetup();
    s = go(s, "d5", "d14");
    expect(inCheck(s, "yellow")).toBe(true);
    expect(s.turn).toBe("blue");
    s = go(s, "b9", "c9");
    expect(s.turn, "yellow has no way out, so play skips to green").toBe("green");
    expect(s.out).toEqual([{ color: "yellow", reason: "checkmate", ply: 2 }]);
    expect(s.points.red).toBe(20);
    expect(s.pieces.filter((p) => p.color === "yellow").every((p) => p.dead)).toBe(true);
  });

  test("dead pieces stay on the board, block, and score nothing", () => {
    let s = mateSetup();
    s = go(s, "d5", "d14");
    s = go(s, "b9", "c9");
    s = go(s, "m6", "l6");
    const before = s.points.red;
    s = go(s, "d14", "f14");
    expect(s.points.red).toBe(before);
  });

  test("stalemating yourself is +20 and out", () => {
    let s = custom("red", "redK@h1", "redR@m4", "redR@f10", "blueK@a7", "yellowK@g14", "greenK@n11");
    expect(inCheck(s, "green"), "green's lone king has m10, m11 and n10, all covered by red's rooks, and isn't in check").toBe(false);
    s = go(s, "h1", "h2");
    s = go(s, "a7", "a8");
    s = go(s, "g14", "h14");
    expect(s.out.map((o) => [o.color, o.reason])).toContainEqual(["green", "stalemate"]);
    expect(s.points.green).toBe(20);
    expect(s.turn).toBe("red");
  });

  test("checking two kings at once scores +5", () => {
    let s = custom("red", "redK@h1", "redN@e10", "blueK@d11", "yellowK@g14", "greenK@n8");
    s = go(s, "e10", "f12");
    expect(s.moves.at(-1)?.checks.sort(), "a knight on f12 forks blue's king on d11 and yellow's on g14").toEqual(["blue", "yellow"]);
    expect(s.points.red).toBe(5);
  });

  test("resigning out of turn greys the army, and the game ends with one player left", () => {
    let s = initialFour();
    s = retire4(s, "green", "resign");
    expect(liveColors(s)).toEqual(["red", "blue", "yellow"]);
    expect(s.turn).toBe("red");
    s = go(s, "e2", "e4");
    s = retire4(s, "blue", "timeout");
    expect(s.turn).toBe("yellow");
    s = retire4(s, "yellow", "resign");
    expect(s.result?.reason).toBe("last_player");
    expect(s.turn).toBeNull();
    expect(s.result?.standings, "nobody scored: the last one standing first, then by who lasted longest").toEqual([
      ["red"],
      ["yellow"],
      ["blue"],
      ["green"],
    ]);
  });

  test("most points wins even if someone else lasted longer", () => {
    let s = mateSetup();
    s = go(s, "d5", "d14");
    s = go(s, "b9", "c9");
    s = retire4(s, "green", "resign");
    s = retire4(s, "red", "resign");
    expect(s.result?.standings[0], "red resigned last-but-one with 20 points").toEqual(["red"]);
    expect(s.result?.standings[1], "blue is the last player standing with 0").toEqual(["blue"]);
  });

  test("fifty quiet rounds end the game and pay +10 to everyone still in", () => {
    let s = custom("red", ...KINGS);
    s.quiet = 4 * 50 - 1;
    s = go(s, "h1", "h2");
    expect(s.result?.reason).toBe("fifty");
    expect(s.points).toEqual({ red: 10, blue: 10, yellow: 10, green: 10 });
  });
});

describe("history", () => {
  function scrappyGame() {
    let seed = 7;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let s = initialFour();
    for (let ply = 0; ply < 160 && s.turn; ply++) {
      if (ply === 40) s = retire4(s, "yellow", "resign");
      if (ply === 90 && s.turn) s = retire4(s, s.turn, "timeout");
      if (!s.turn) break;
      const options = legalMoves(s, s.turn);
      const m = options[Math.floor(rand() * options.length)];
      const piece = s.pieces.find((p) => p.id === m.pieceId)!;
      s = move4(s, [piece.x, piece.y], m.to)!;
    }
    return s;
  }

  test("stepping back through a game shows each board as it stood, resignations and timeouts included", () => {
    const s = scrappyGame();
    expect(s.out.map((o) => o.reason)).toEqual(expect.arrayContaining(["resign", "timeout"]));
    const slow = [initialFour()];
    for (let i = 0; i < s.moves.length; i++) {
      let p = slow[i];
      for (const o of s.out) if (o.ply === i && (o.reason === "resign" || o.reason === "timeout")) p = retire4(p, o.color, o.reason);
      slow.push(move4(p, s.moves[i].from, s.moves[i].to)!);
    }
    const boards = fourBoards(s);
    expect(boards).toHaveLength(s.moves.length + 1);
    const outAt = (i: number) => s.out.filter((o) => o.ply <= i).map((o) => o.color);
    boards.forEach((b, i) => {
      expect(
        b.out.map((o) => o.color),
        "whoever had gone out by then",
      ).toEqual(outAt(i));
      const greyed = slow[i].pieces.map((p) => (outAt(i).includes(p.color) ? { ...p, dead: true } : p));
      expect(b.pieces).toEqual(greyed);
      if (i < s.moves.length) expect(b.turn).toBe(s.moves[i].color);
    });
    expect(boards.at(-1)!.pieces).toEqual(s.pieces);
    expect(boards[40].out.map((o) => o.color)).toContain("yellow");
    expect(boards[39].out).toEqual([]);
  }, 60_000);

  test("a long game steps back in a blink", () => {
    const s = scrappyGame();
    const took = [1, 2, 3].map(() => {
      const t = performance.now();
      fourBoards(s);
      return performance.now() - t;
    });
    expect(Math.min(...took)).toBeLessThan(500);
  }, 60_000);

  test("each seat's captures name the army every piece came from, and whether it was already grey", () => {
    const s = scrappyGame();
    const boards = fourBoards(s);
    const expected: Record<Color4, { kind: Kind; color: Color4; dead: boolean }[]> = { red: [], blue: [], yellow: [], green: [] };
    s.moves.forEach((m, i) => {
      const victim = boards[i].pieces.find((p) => p.x === m.to[0] && p.y === m.to[1]);
      if (m.captured) expected[m.color].push({ kind: m.captured, color: victim!.color, dead: !!victim!.dead });
    });
    const captures = fourCaptures(s);
    expect(captures).toEqual(expected);
    expect(Object.values(captures).flat().length).toBeGreaterThan(10);
    expect(
      Object.values(captures)
        .flat()
        .some((c) => c.dead),
    ).toBe(true);
    expect(fourCaptures(s, 0)).toEqual({ red: [], blue: [], yellow: [], green: [] });
  });

  test("a castled rook is still found where it went", () => {
    let s = custom("red", "redK@h1", "redR@k1", "blueK@a7", "yellowK@g14", "yellowQ@e9", "greenK@n8");
    s = { ...s, pieces: s.pieces.map((p) => (p.color === "red" ? { ...p, moved: false } : p)) };
    for (const [from, to] of [
      ["h1", "j1"],
      ["a7", "a8"],
      ["e9", "e5"],
      ["n8", "n9"],
      ["j1", "k1"],
      ["a8", "a7"],
      ["e5", "i1"],
    ])
      s = go(s, from, to);
    expect(s.moves[0].text).toBe("O-O");
    expect(fourCaptures(s).yellow).toEqual([{ kind: "R", color: "red", dead: false }]);
  });
});
