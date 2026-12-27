import { Chess, type Move } from "chess.js";

export const MARK_COLORS = ["green", "red", "blue", "yellow"] as const;
export type MarkColor = (typeof MARK_COLORS)[number];
export type Mark = { from: string; to?: string; color: MarkColor };
export type PlanMove = { id: number; after: number; lan: string; san: string; auto?: boolean; marks?: Mark[] };
export type Plan = { ply: number; moves: PlanMove[]; marks?: Mark[] };
export type Side = "w" | "b";

export const NOW = 0;
export const MAX_PLAN_MOVES = 300;
export const MAX_MARKS = 40;

export const emptyPlan = (ply: number): Plan => ({ ply, moves: [] });

export const sideAt = (ply: number): Side => (ply % 2 === 0 ? "w" : "b");

export const nextMoves = (plan: Plan, after: number) => plan.moves.filter((m) => m.after === after);

export function lineTo(plan: Plan, id: number): PlanMove[] {
  const byId = new Map(plan.moves.map((m) => [m.id, m]));
  const line: PlanMove[] = [];
  for (let m = byId.get(id); m; m = byId.get(m.after)) line.unshift(m);
  return line;
}

export function branch(plan: Plan, id: number): Set<number> {
  const ids = new Set([id]);
  for (const m of plan.moves) if (ids.has(m.after)) ids.add(m.id);
  return ids;
}

export function attempt(chess: Chess, lan: string): Move | null {
  try {
    return chess.move({ from: lan.slice(0, 2), to: lan.slice(2, 4), promotion: lan[4] });
  } catch {
    return null;
  }
}

export function addMove(plan: Plan, after: number, { lan, san }: { lan: string; san: string }): [Plan, number] {
  const had = nextMoves(plan, after).find((m) => m.lan === lan);
  if (had) return [plan, had.id];
  const id = plan.moves.reduce((top, m) => Math.max(top, m.id), NOW) + 1;
  return [{ ...plan, moves: [...plan.moves, { id, after, lan, san }] }, id];
}

export function removeMove(plan: Plan, id: number): Plan {
  const gone = branch(plan, id);
  return { ...plan, moves: plan.moves.filter((m) => !gone.has(m.id)) };
}

const withoutAuto = ({ auto: _, ...m }: PlanMove): PlanMove => m;

export function disarm(plan: Plan, id: number): Plan {
  const off = branch(plan, id);
  return { ...plan, moves: plan.moves.map((m) => (off.has(m.id) ? withoutAuto(m) : m)) };
}

export const repliesIn = (plan: Plan, line: PlanMove[], me: Side) => line.filter((_, i) => i > 0 && sideAt(plan.ply + i) === me);

export function arm(plan: Plan, id: number, me: Side): Plan {
  let next = plan;
  for (const reply of repliesIn(plan, lineTo(plan, id), me)) {
    for (const rival of nextMoves(next, reply.after)) if (rival.id !== reply.id && rival.auto) next = disarm(next, rival.id);
    next = { ...next, moves: next.moves.map((m) => (m.id === reply.id ? { ...m, auto: true } : m)) };
  }
  return next;
}

export function setMarks(plan: Plan, id: number, marks: Mark[]): Plan {
  if (id === NOW) return { ...plan, marks };
  return { ...plan, moves: plan.moves.map((m) => (m.id === id ? { ...m, marks } : m)) };
}

export function toggleMark(marks: Mark[], mark: Mark): Mark[] {
  const others = marks.filter((m) => m.from !== mark.from || m.to !== mark.to);
  const same = marks.some((m) => m.from === mark.from && m.to === mark.to && m.color === mark.color);
  return same ? others : [...others, mark];
}

export function follow(plan: Plan, lans: string[]): Plan {
  if (plan.ply > lans.length) return emptyPlan(lans.length);
  let now = plan;
  while (now.ply < lans.length) {
    const played = nextMoves(now, NOW).find((m) => m.lan === lans[now.ply]);
    if (!played) return emptyPlan(lans.length);
    const kept = branch(now, played.id);
    now = {
      ply: now.ply + 1,
      ...(played.marks && { marks: played.marks }),
      moves: now.moves.filter((m) => m.id !== played.id && kept.has(m.id)).map((m) => (m.after === played.id ? { ...m, after: NOW } : m)),
    };
  }
  return now;
}

export function planAt(plan: Plan, lans: string[], me: Side | null): Plan {
  const now = follow(plan, lans);
  if (me === null || sideAt(now.ply) !== me) return now;
  return { ...now, moves: now.moves.map((m) => (m.after === NOW && m.auto ? withoutAuto(m) : m)) };
}

export function preparedReply(plan: Plan, lans: string[], me: Side): string | null {
  const now = follow(plan, lans);
  if (sideAt(now.ply) !== me) return null;
  return nextMoves(now, NOW).find((m) => m.auto)?.lan ?? null;
}

const SQUARE = /^[a-h][1-8]$/;

function checkedMarks(marks: Mark[] | undefined): Mark[] | undefined {
  if (!marks?.length) return undefined;
  if (marks.length > MAX_MARKS) throw new Error("That's a lot of arrows. Clear some first.");
  if (!marks.every((m) => SQUARE.test(m.from) && (m.to === undefined || SQUARE.test(m.to)))) throw new Error("That's not a square.");
  return marks;
}

export function checkedPlan(plan: Plan, fen: string, me: Side | null): Plan {
  if (plan.moves.length > MAX_PLAN_MOVES) throw new Error("That's a big plan. Delete a line first.");
  const fens = new Map([[NOW, fen]]);
  const depths = new Map([[NOW, 0]]);
  const moves: PlanMove[] = [];
  for (const m of plan.moves) {
    const from = fens.get(m.after);
    const chess = from === undefined || fens.has(m.id) ? null : new Chess(from);
    const played = chess && attempt(chess, m.lan);
    if (!played || nextMoves({ ...plan, moves }, m.after).some((s) => s.lan === played.lan))
      throw new Error("That plan doesn't fit the game any more.");
    const depth = depths.get(m.after)! + 1;
    const mine = sideAt(plan.ply + depth - 1) === me;
    const mineBefore = moves.find((p) => p.id === moves.find((t) => t.id === m.after)?.after);
    const reachable = depth <= 3 || !!mineBefore?.auto;
    const auto = m.auto && mine && depth > 1 && reachable && !nextMoves({ ...plan, moves }, m.after).some((s) => s.auto);
    const marks = checkedMarks(m.marks);
    fens.set(m.id, chess.fen());
    depths.set(m.id, depth);
    moves.push({ id: m.id, after: m.after, lan: played.lan, san: played.san, ...(auto && { auto }), ...(marks && { marks }) });
  }
  const marks = checkedMarks(plan.marks);
  return { ply: plan.ply, moves, ...(marks && { marks }) };
}
