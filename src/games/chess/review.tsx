import { createContext, use, useEffect, useMemo, useRef, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { useMutation, useQuery } from "convex/react";
import { ArrowLeftIcon, CaretLeftIcon, CaretRightIcon, ChartLineIcon } from "@phosphor-icons/react";
import { api } from "../../../convex/_generated/api";
import type { ClassicState } from "../../../convex/chess";
import type { MatchView } from "../../../convex/matches";
import {
  KEY_VERDICTS,
  type capturesAt,
  evalText,
  reviewOf,
  type Eval,
  type MoveReview,
  type Review,
  type Verdict,
} from "../../../convex/chess/review";
import { Button } from "@/components/ui/button";
import { AsyncButton } from "@/components/AsyncButton";
import { fromName } from "./Board";
import type { View } from "./geometry";
import type { History } from "./history";
import { REVIEW_MARKS } from "./palette";

export type ChessReview = {
  status: "running" | "done" | "failed";
  review: Review;
  evals: Map<number, Eval>;
  total: number;
};

const RENUDGE_MS = 150_000;

export function useReview(match: MatchView): ChessReview | null {
  const finished = match.mode === "chess:classic" && match.status === "finished";
  const lans = useMemo(() => (match.state as ClassicState).moves.map((m) => m.lan), [match.state]);
  const data = useQuery(api.chess.review, finished && lans.length > 0 ? { id: match._id } : "skip");
  const request = useMutation(api.chess.requestReview);
  const asked = useRef<string | null>(null);
  useEffect(() => {
    if (!finished || lans.length === 0 || data === undefined || data?.status === "done" || asked.current === match._id) return;
    asked.current = match._id;
    void request({ id: match._id }).catch(() => {});
  }, [finished, lans.length, data, match._id, request]);
  const running = data?.status === "running";
  useEffect(() => {
    if (!running) return;
    const nudge = setInterval(() => void request({ id: match._id }).catch(() => {}), RENUDGE_MS);
    return () => clearInterval(nudge);
  }, [running, match._id, request]);
  return useMemo(() => {
    if (!data) return null;
    return {
      status: data.status,
      review: reviewOf(lans, data.evals),
      evals: new Map(data.evals.map((e) => [e.ply, e])),
      total: lans.length + 1,
    };
  }, [data, lans]);
}

type Side = { captured: ReturnType<typeof capturesAt>; accuracy: { w: number; b: number } | null };

export const ClassicSide = createContext<Side | null>(null);

export const useClassicSide = () => use(ClassicSide);

export const VERDICT_TEXT: Record<Verdict, string> = {
  best: "Best move",
  good: "Good move",
  inaccuracy: "Inaccuracy",
  mistake: "Mistake",
  blunder: "Blunder",
};

export const VERDICT_MARK: Partial<Record<Verdict, string>> = { inaccuracy: "?!", mistake: "?", blunder: "??" };

const verdictColor = (v: Verdict) => (v === "good" ? REVIEW_MARKS.best : REVIEW_MARKS[v]);

export function VerdictMark({ verdict }: { verdict: Verdict | undefined }) {
  const mark = verdict && VERDICT_MARK[verdict];
  if (!mark) return null;
  return (
    <span data-verdict={verdict} className="font-bold" style={{ color: verdictColor(verdict) }}>
      {mark}
    </span>
  );
}

export function BestMoveArrow({ move, view }: { move: MoveReview | undefined; view: View }) {
  if (!move || !KEY_VERDICTS.includes(move.verdict) || !move.best) return null;
  const [fx, fy] = view.toScreen(...fromName(move.best.slice(0, 2)));
  const [tx, ty] = view.toScreen(...fromName(move.best.slice(2, 4)));
  const dx = tx - fx;
  const dy = ty - fy;
  const len = Math.sqrt(dx * dx + dy * dy);
  const head = 0.45;
  const ex = tx + 0.5 - (dx / len) * head;
  const ey = ty + 0.5 - (dy / len) * head;
  return (
    <svg viewBox="0 0 8 8" className="pointer-events-none absolute inset-0 z-20 size-full" data-best-move={move.best} aria-hidden="true">
      <line x1={fx + 0.5} y1={fy + 0.5} x2={ex} y2={ey} stroke={REVIEW_MARKS.arrow} strokeWidth={0.2} strokeLinecap="round" />
      <polygon
        points={`${tx + 0.5},${ty + 0.5} ${ex - (dy / len) * 0.3},${ey + (dx / len) * 0.3} ${ex + (dy / len) * 0.3},${ey - (dx / len) * 0.3}`}
        fill={REVIEW_MARKS.arrow}
      />
    </svg>
  );
}

export function SquareVerdict({ move, square, view }: { move: MoveReview | undefined; square: string | undefined; view: View }) {
  const mark = move && VERDICT_MARK[move.verdict];
  if (!mark || !square) return null;
  const [c, r] = view.toScreen(...fromName(square));
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute z-20 grid size-[5.5%] -translate-x-1/2 translate-y-[-30%] place-items-center rounded-full text-caption font-bold leading-none shadow-sm shadow-shade/40"
      style={{
        left: `${((c + 1) / 8) * 100 - 1}%`,
        top: `${(r / 8) * 100}%`,
        backgroundColor: verdictColor(move.verdict),
        color: REVIEW_MARKS.ink,
      }}
    >
      {mark}
    </span>
  );
}

export function EvalGraph({ review, history }: { review: Review; history: History }) {
  const ref = useRef<HTMLDivElement>(null);
  const n = review.curve.length - 1;
  const known = review.curve.findIndex((c) => c === null);
  const last = known === -1 ? n : known - 1;
  const points = review.curve.slice(0, last + 1).map((c, i) => `${i},${100 - (c ?? 50)}`);
  const area = last >= 0 ? `0,100 ${points.join(" ")} ${last},100` : "";
  const keys = review.moves.filter((m) => KEY_VERDICTS.includes(m.verdict));
  const pick = (e: ReactPointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    history.go(Math.round(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * n));
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Home") history.go(0);
    if (e.key === "End") history.go(n);
  };
  const x = (ply: number) => `${(ply / Math.max(n, 1)) * 100}%`;
  return (
    <div
      ref={ref}
      role="slider"
      tabIndex={0}
      aria-label="Evaluation graph"
      aria-valuemin={0}
      aria-valuemax={n}
      aria-valuenow={history.at}
      onKeyDown={onKey}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture?.(e.pointerId);
        pick(e);
      }}
      onPointerMove={(e) => e.buttons > 0 && pick(e)}
      className="relative h-[72px] w-full touch-none overflow-hidden rounded-md"
      style={{ backgroundColor: REVIEW_MARKS.black }}
    >
      <svg viewBox={`0 0 ${Math.max(n, 1)} 100`} preserveAspectRatio="none" className="absolute inset-0 size-full" aria-hidden="true">
        {area && <polygon points={area} fill={REVIEW_MARKS.white} />}
        <line
          x1={0}
          y1={50}
          x2={n}
          y2={50}
          stroke={REVIEW_MARKS.mistake}
          strokeOpacity={0.5}
          strokeWidth={1}
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <span className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-primary" style={{ left: x(history.at) }} />
      {keys.map((m) => (
        <span
          key={m.ply}
          data-graph-verdict={m.verdict}
          className="pointer-events-none absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full ring-1 ring-shade/40"
          style={{
            left: x(m.ply + 1),
            top: `${100 - (review.curve[m.ply + 1] ?? 50)}%`,
            backgroundColor: verdictColor(m.verdict),
          }}
        />
      ))}
    </div>
  );
}

export function ReviewDock({
  chess,
  match,
  sans,
  history,
  onClose,
}: {
  chess: ChessReview | null;
  match: MatchView;
  sans: string[];
  history: History;
  onClose: () => void;
}) {
  const request = useMutation(api.chess.requestReview);
  const review = chess?.review;
  const ply = history.at - 1;
  const move = review?.moves.find((m) => m.ply === ply);
  const keys = (review?.moves ?? []).filter((m) => KEY_VERDICTS.includes(m.verdict)).map((m) => m.ply);
  const prev = keys.filter((k) => k < ply).at(-1);
  const next = keys.find((k) => k > ply);
  const done = chess?.evals.size ?? 0;
  const total = chess?.total ?? sans.length + 1;
  const evalNow = chess?.evals.get(history.at);
  return (
    <section aria-label="Game review" className="flex flex-col gap-2.5">
      {review ? <EvalGraph review={review} history={history} /> : <div className="h-[72px] rounded-md bg-muted" />}
      <div className="flex min-h-12 items-center gap-3 px-1" data-review-line>
        {chess?.status === "failed" ? (
          <>
            <p className="flex-1 font-semibold">Review failed</p>
            <AsyncButton size="sm" variant="secondary" onClick={() => request({ id: match._id })}>
              Retry
            </AsyncButton>
          </>
        ) : ply < 0 ? (
          <p className="flex-1 font-semibold">Start position</p>
        ) : move ? (
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 truncate font-semibold">
              <span className="font-display tabular-nums">
                {Math.floor(ply / 2) + 1}
                {ply % 2 ? "…" : "."} {sans[ply]}
              </span>
              <span style={{ color: verdictColor(move.verdict) }}>{VERDICT_TEXT[move.verdict]}</span>
            </p>
            <p className="truncate text-footnote text-muted-foreground">
              {KEY_VERDICTS.includes(move.verdict) && move.bestSan
                ? `Best was ${move.bestSan}${move.line && move.line.length > 1 ? `, then ${move.line.slice(1, 4).join(" ")}` : ""}`
                : move.verdict === "best"
                  ? "Stockfish agrees"
                  : `Stockfish liked ${move.bestSan ?? "another move"}`}
            </p>
          </div>
        ) : (
          <p className="flex-1 text-callout text-muted-foreground" data-reviewing>
            Stockfish is reviewing… {done} of {total}
          </p>
        )}
        {evalNow && (
          <span className="shrink-0 rounded-sm bg-muted px-2 py-1 font-display text-callout tabular-nums" data-eval>
            {evalText(evalNow)}
          </span>
        )}
      </div>
      <div role="group" aria-label="Review moves" className="grid grid-cols-[1fr_60px_60px] gap-2.5">
        <Button variant="card" size="dock" icon={<ArrowLeftIcon weight="bold" />} onClick={onClose}>
          Result
        </Button>
        <Button
          variant="card"
          size="dock-square"
          aria-label="Previous mistake"
          disabled={prev === undefined}
          onClick={() => prev !== undefined && history.go(prev + 1)}
          className="h-[60px] w-[60px]"
        >
          <CaretLeftIcon weight="bold" />
        </Button>
        <Button
          variant="card"
          size="dock-square"
          aria-label="Next mistake"
          disabled={next === undefined}
          onClick={() => next !== undefined && history.go(next + 1)}
          className="h-[60px] w-[60px]"
        >
          <CaretRightIcon weight="bold" />
        </Button>
      </div>
    </section>
  );
}

export function ReviewButton({ onOpen }: { onOpen: () => void }) {
  return (
    <Button variant="card" size="xl" icon={<ChartLineIcon weight="bold" />} onClick={onOpen} className="w-full">
      Game review
    </Button>
  );
}
