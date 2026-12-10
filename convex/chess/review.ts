import { Chess } from "chess.js";

export const REVIEW_DEPTH = 16;

export type Eval = { ply: number; cp?: number; mate?: number; best?: string; pv?: string[]; end?: "w" | "b" | "draw" };

export type Verdict = "best" | "good" | "inaccuracy" | "mistake" | "blunder";

export type MoveReview = {
  ply: number;
  color: "w" | "b";
  before: number;
  after: number;
  loss: number;
  accuracy: number;
  verdict: Verdict;
  best?: string;
  bestSan?: string;
  line?: string[];
};

export type Side = { accuracy: number; inaccuracy: number; mistake: number; blunder: number };

export type Review = { moves: MoveReview[]; white: Side; black: Side; curve: (number | null)[] };

export const KEY_VERDICTS: Verdict[] = ["inaccuracy", "mistake", "blunder"];

export function fensOf(lans: string[]): string[] {
  const chess = new Chess();
  const fens = [chess.fen()];
  for (const lan of lans) {
    chess.move({ from: lan.slice(0, 2), to: lan.slice(2, 4), promotion: lan[4] });
    fens.push(chess.fen());
  }
  return fens;
}

export function terminalEval(fen: string, ply: number): Eval | null {
  const chess = new Chess(fen);
  if (chess.isCheckmate()) return { ply, end: chess.turn() === "w" ? "b" : "w" };
  if (chess.isDraw()) return { ply, end: "draw" };
  return null;
}

export function parseSearch(lines: string[], whiteToMove: boolean, ply: number): Eval {
  const flip = whiteToMove ? 1 : -1;
  let out: Eval = { ply };
  for (const line of lines) {
    if (!line.startsWith("info ") || / multipv [2-9]/.test(line) || / (upper|lower)bound/.test(line)) continue;
    const score = line.match(/ score (cp|mate) (-?\d+)/);
    if (!score) continue;
    const pv = line
      .match(/ pv (.+)$/)?.[1]
      .split(" ")
      .slice(0, 8);
    const value = Number(score[2]) * flip;
    out = score[1] === "cp" ? { ply, cp: value, pv } : { ply, mate: value, pv };
  }
  const best = lines.find((l) => l.startsWith("bestmove "))?.split(" ")[1];
  if (best && best !== "(none)") out.best = best;
  if (!out.pv?.length) delete out.pv;
  return out;
}

export function whiteWin(e: Eval): number {
  if (e.end) return e.end === "w" ? 100 : e.end === "b" ? 0 : 50;
  if (e.mate !== undefined) return e.mate > 0 ? 100 : 0;
  const cp = Math.max(-1000, Math.min(1000, e.cp ?? 0));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

const moveAccuracy = (loss: number) =>
  Math.max(0, Math.min(100, 103.1668100711649 * Math.exp(-0.04354415386753951 * loss) - 3.166924740191411));

const verdictOf = (loss: number, played: string, best: string | undefined): Verdict =>
  loss >= 15 ? "blunder" : loss >= 10 ? "mistake" : loss >= 5 ? "inaccuracy" : played === best ? "best" : "good";

function stdev(xs: number[]) {
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / xs.length);
}

function sideAccuracy(moves: MoveReview[], curve: number[]): number {
  if (!moves.length) return 100;
  const window = Math.max(2, Math.min(8, Math.floor(curve.length / 10)));
  const weightAt = (ply: number) => {
    const from = Math.max(0, Math.min(ply - Math.floor(window / 2), curve.length - window));
    return Math.max(0.5, Math.min(12, stdev(curve.slice(from, from + window))));
  };
  const weights = moves.map((m) => weightAt(m.ply));
  const weighted = moves.reduce((a, m, i) => a + m.accuracy * weights[i], 0) / weights.reduce((a, b) => a + b, 0);
  const harmonic = moves.length / moves.reduce((a, m) => a + 1 / Math.max(m.accuracy, 1), 0);
  return (weighted + harmonic) / 2;
}

function sanOf(fen: string, uci: string | undefined) {
  if (!uci) return undefined;
  try {
    return new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san;
  } catch {
    return undefined;
  }
}

function lineOf(fen: string, pv: string[] | undefined) {
  if (!pv) return undefined;
  const chess = new Chess(fen);
  const sans: string[] = [];
  for (const uci of pv.slice(0, 5)) {
    try {
      sans.push(chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san);
    } catch {
      break;
    }
  }
  return sans;
}

export function reviewOf(lans: string[], evals: Eval[]): Review {
  const fens = fensOf(lans);
  const byPly = new Map(evals.map((e) => [e.ply, e]));
  const curve = fens.map((_, ply) => {
    const e = byPly.get(ply);
    return e ? whiteWin(e) : null;
  });
  const moves: MoveReview[] = [];
  for (let ply = 0; ply < lans.length; ply++) {
    const a = curve[ply];
    const b = curve[ply + 1];
    if (a === null || b === null) continue;
    const color = ply % 2 === 0 ? "w" : "b";
    const before = color === "w" ? a : 100 - a;
    const after = color === "w" ? b : 100 - b;
    const loss = Math.max(0, before - after);
    const e = byPly.get(ply)!;
    moves.push({
      ply,
      color,
      before,
      after,
      loss,
      accuracy: moveAccuracy(loss),
      verdict: verdictOf(loss, lans[ply], e.best),
      best: e.best,
      bestSan: sanOf(fens[ply], e.best),
      line: lineOf(fens[ply], e.pv),
    });
  }
  const known = curve.map((c) => c ?? 50);
  const side = (color: "w" | "b"): Side => {
    const mine = moves.filter((m) => m.color === color);
    const count = (v: Verdict) => mine.filter((m) => m.verdict === v).length;
    return { accuracy: sideAccuracy(mine, known), inaccuracy: count("inaccuracy"), mistake: count("mistake"), blunder: count("blunder") };
  };
  return { moves, white: side("w"), black: side("b"), curve };
}

export function evalText(e: Eval | undefined): string {
  if (!e) return "";
  if (e.end) return e.end === "w" ? "1-0" : e.end === "b" ? "0-1" : "½-½";
  if (e.mate !== undefined) return `${e.mate > 0 ? "" : "−"}M${Math.abs(e.mate)}`;
  const pawns = (e.cp ?? 0) / 100;
  return `${pawns > 0 ? "+" : pawns < 0 ? "−" : ""}${Math.abs(pawns).toFixed(1)}`;
}

export type Kind = "p" | "n" | "b" | "r" | "q";

export const PIECE_VALUES: Record<Kind, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 };

export function capturesAt(lans: string[], ply: number): { w: Kind[]; b: Kind[]; balance: number } {
  const chess = new Chess();
  const taken: { w: Kind[]; b: Kind[] } = { w: [], b: [] };
  let promoted = 0;
  for (const lan of lans.slice(0, ply)) {
    const m = chess.move({ from: lan.slice(0, 2), to: lan.slice(2, 4), promotion: lan[4] });
    if (m.captured) taken[m.color].push(m.captured as Kind);
    if (m.promotion) promoted += (m.color === "w" ? 1 : -1) * (PIECE_VALUES[m.promotion as Kind] - 1);
  }
  const worth = (ks: Kind[]) => ks.reduce((a, k) => a + PIECE_VALUES[k], 0);
  return { ...taken, balance: worth(taken.w) - worth(taken.b) + promoted };
}
