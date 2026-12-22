import { Chess } from "chess.js";

export const REVIEW_DEPTH = 16;

export type Score = { cp?: number; mate?: number };

export type Eval = Score & { ply: number; best?: string; pv?: string[]; end?: "w" | "b" | "draw"; second?: Score };

export const VERDICTS = [
  "brilliant",
  "great",
  "best",
  "excellent",
  "good",
  "book",
  "forced",
  "inaccuracy",
  "mistake",
  "miss",
  "blunder",
] as const;

export type Verdict = (typeof VERDICTS)[number];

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

export type Side = { accuracy: number; counts: Record<Verdict, number> };

export type Review = { moves: MoveReview[]; white: Side; black: Side; curve: (number | null)[] };

export const KEY_VERDICTS: Verdict[] = ["inaccuracy", "mistake", "miss", "blunder"];

export const PRAISED: Verdict[] = ["brilliant", "great"];

const playLan = (chess: Chess, lan: string) => chess.move({ from: lan.slice(0, 2), to: lan.slice(2, 4), promotion: lan[4] });

export function replay(lans: string[]): Chess {
  const chess = new Chess();
  for (const lan of lans) playLan(chess, lan);
  return chess;
}

export function withHistory(fen: string, lans: string[]): Chess {
  const fresh = new Chess(fen);
  try {
    const played = replay(lans);
    return played.fen() === fen ? played : fresh;
  } catch {
    return fresh;
  }
}

export function fensOf(lans: string[]): string[] {
  const chess = new Chess();
  const fens = [chess.fen()];
  for (const lan of lans) {
    playLan(chess, lan);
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
  let second: Score | undefined;
  for (const line of lines) {
    if (!line.startsWith("info ") || / (upper|lower)bound/.test(line)) continue;
    const score = line.match(/ score (cp|mate) (-?\d+)/);
    if (!score) continue;
    const value = Number(score[2]) * flip;
    const rank = Number(line.match(/ multipv (\d+)/)?.[1] ?? 1);
    if (rank === 2) second = score[1] === "cp" ? { cp: value } : { mate: value };
    if (rank !== 1) continue;
    const pv = line
      .match(/ pv (.+)$/)?.[1]
      .split(" ")
      .slice(0, 8);
    out = score[1] === "cp" ? { ply, cp: value, pv } : { ply, mate: value, pv };
  }
  const best = lines.find((l) => l.startsWith("bestmove "))?.split(" ")[1];
  if (best && best !== "(none)") out.best = best;
  if (!out.pv?.length) delete out.pv;
  if (second) out.second = second;
  return out;
}

export function whiteWin(e: Partial<Eval>): number {
  if (e.end) return e.end === "w" ? 100 : e.end === "b" ? 0 : 50;
  if (e.mate !== undefined) return e.mate > 0 ? 100 : 0;
  const cp = Math.max(-1000, Math.min(1000, e.cp ?? 0));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

const moveAccuracy = (loss: number) =>
  Math.max(0, Math.min(100, 103.1668100711649 * Math.exp(-0.04354415386753951 * loss) - 3.166924740191411));

const byLoss = (loss: number): Verdict =>
  loss >= 20 ? "blunder" : loss >= 10 ? "mistake" : loss >= 5 ? "inaccuracy" : loss >= 2 ? "good" : "excellent";

const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

export function isSacrifice(fen: string, lan: string): boolean {
  const chess = new Chess(fen);
  let played;
  try {
    played = playLan(chess, lan);
  } catch {
    return false;
  }
  if (chess.isCheckmate()) return false;
  const gained = played.captured ? VALUE[played.captured] : 0;
  return chess
    .moves({ verbose: true })
    .filter((m) => m.captured && m.captured !== "p")
    .some((m) => {
      const lost = VALUE[m.captured!] - (chess.isAttacked(m.to, played.color) ? VALUE[m.piece] : 0);
      return lost - gained >= 2;
    });
}

export function isFreeCapture(fen: string, lan: string): boolean {
  const chess = new Chess(fen);
  let played;
  try {
    played = playLan(chess, lan);
  } catch {
    return false;
  }
  if (!played.captured) return false;
  return VALUE[played.captured] > VALUE[played.piece] || !chess.isAttacked(played.to, chess.turn());
}

export type Judged = {
  ply: number;
  lan: string;
  fen: string;
  before: number;
  after: number;
  second?: number;
  best?: string;
  book: boolean;
  previous?: Verdict;
};

export function judge(m: Judged): Verdict {
  const loss = Math.max(0, m.before - m.after);
  if (m.book && loss < 10) return "book";
  if (new Chess(m.fen).moves().length === 1) return "forced";
  const base = m.lan === m.best ? "best" : byLoss(loss);
  if (base === "best" || base === "excellent") {
    if (m.after >= 50 && m.before < 90 && isSacrifice(m.fen, m.lan)) return "brilliant";
    if (
      base === "best" &&
      m.second !== undefined &&
      m.before - m.second >= 10 &&
      m.after >= 35 &&
      m.before < 92 &&
      !isFreeCapture(m.fen, m.lan)
    )
      return "great";
    return base;
  }
  const punishable = m.previous === "mistake" || m.previous === "blunder" || m.previous === "miss";
  if ((base === "mistake" || base === "blunder") && punishable && m.before >= 55 && m.after >= 35) return "miss";
  return base;
}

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

export function reviewOf(lans: string[], evals: Eval[], book = 0): Review {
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
    const mine = (win: number) => (color === "w" ? win : 100 - win);
    const before = mine(a);
    const after = mine(b);
    const loss = Math.max(0, before - after);
    const e = byPly.get(ply)!;
    const verdict = judge({
      ply,
      lan: lans[ply],
      fen: fens[ply],
      before,
      after,
      second: e.second && mine(whiteWin(e.second)),
      best: e.best,
      book: ply < book,
      previous: moves.at(-1)?.ply === ply - 1 ? moves.at(-1)!.verdict : undefined,
    });
    moves.push({
      ply,
      color,
      before,
      after,
      loss,
      accuracy: moveAccuracy(loss),
      verdict,
      best: e.best,
      bestSan: sanOf(fens[ply], e.best),
      line: lineOf(fens[ply], e.pv),
    });
  }
  const known = curve.map((c) => c ?? 50);
  const side = (color: "w" | "b"): Side => {
    const mine = moves.filter((m) => m.color === color);
    const counts = Object.fromEntries(VERDICTS.map((v) => [v, mine.filter((m) => m.verdict === v).length])) as Record<Verdict, number>;
    return { accuracy: sideAccuracy(mine, known), counts };
  };
  return { moves, white: side("w"), black: side("b"), curve };
}

export function latestEval(evals: Map<number, Eval>, ply: number): Eval | undefined {
  for (let at = ply; at >= 0; at--) {
    const e = evals.get(at);
    if (e) return e;
  }
  return undefined;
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
    const m = playLan(chess, lan);
    if (m.captured) taken[m.color].push(m.captured as Kind);
    if (m.promotion) promoted += (m.color === "w" ? 1 : -1) * (PIECE_VALUES[m.promotion as Kind] - 1);
  }
  const worth = (ks: Kind[]) => ks.reduce((a, k) => a + PIECE_VALUES[k], 0);
  return { ...taken, balance: worth(taken.w) - worth(taken.b) + promoted };
}
