import {
  createContext,
  use,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { useMutation, useQuery } from "convex/react";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowSquareOutIcon,
  BookOpenIcon,
  CaretLeftIcon,
  CaretRightIcon,
  ChartLineIcon,
  CheckIcon,
  ListChecksIcon,
  StarIcon,
  ThumbsUpIcon,
  XIcon,
} from "@phosphor-icons/react";
import type { Id } from "../../../convex/_generated/dataModel";
import { api } from "../../../convex/_generated/api";
import type { ClassicState } from "../../../convex/chess";
import type { MatchView } from "../../../convex/matches";
import type { Opening } from "../../../convex/chess/openings";
import {
  KEY_VERDICTS,
  PRAISED,
  VERDICTS,
  type capturesAt,
  evalText,
  fensOf,
  reviewOf,
  whiteWin,
  type Eval,
  type MoveReview,
  type Review,
  type Verdict,
} from "../../../convex/chess/review";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { AsyncButton } from "@/components/AsyncButton";
import { cn } from "@/lib/utils";
import { fromName } from "./Board";
import type { View } from "./geometry";
import type { History } from "./history";
import { REVIEW_MARKS } from "./palette";

export type ChessReview = {
  status: "running" | "done" | "failed";
  review: Review;
  evals: Map<number, Eval>;
  total: number;
  opening: Opening | null;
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
      review: reviewOf(lans, data.evals, data.book),
      evals: new Map(data.evals.map((e) => [e.ply, e])),
      total: lans.length + 1,
      opening: data.opening,
    };
  }, [data, lans]);
}

export function useWatchEvals(match: MatchView, meId: Id<"users"> | undefined): Map<number, Eval> | null {
  const moves = (match.state as ClassicState).moves.length;
  const watching = match.mode === "chess:classic" && match.status === "active" && !!meId && !match.players.some((p) => p.userId === meId);
  const data = useQuery(api.chess.watchEvals, watching ? { id: match._id } : "skip");
  const request = useMutation(api.chess.requestWatchEvals);
  const missing = !!data && !data.some((e) => e.ply === moves);
  useEffect(() => {
    if (watching && missing) void request({ id: match._id }).catch(() => {});
  }, [watching, missing, moves, match._id, request]);
  return useMemo(() => (data ? new Map(data.map((e) => [e.ply, e])) : null), [data]);
}

type Side = { captured: ReturnType<typeof capturesAt>; accuracy: { w: number; b: number } | null };

export const ClassicSide = createContext<Side | null>(null);

export const useClassicSide = () => use(ClassicSide);

export const VERDICT_TEXT: Record<Verdict, string> = {
  brilliant: "Brilliant",
  great: "Great move",
  best: "Best move",
  excellent: "Excellent",
  good: "Good move",
  book: "Book move",
  forced: "Forced",
  inaccuracy: "Inaccuracy",
  mistake: "Mistake",
  miss: "Miss",
  blunder: "Blunder",
};

export const VERDICT_MARK: Partial<Record<Verdict, string>> = {
  brilliant: "!!",
  great: "!",
  inaccuracy: "?!",
  mistake: "?",
  miss: "×",
  blunder: "??",
};

const VERDICT_ICON: Record<Verdict, ReactNode> = {
  brilliant: "!!",
  great: "!",
  best: <StarIcon weight="fill" />,
  excellent: <ThumbsUpIcon weight="fill" />,
  good: <CheckIcon weight="bold" />,
  book: <BookOpenIcon weight="fill" />,
  forced: <ArrowRightIcon weight="bold" />,
  inaccuracy: "?!",
  mistake: "?",
  miss: <XIcon weight="bold" />,
  blunder: "??",
};

const verdictColor = (v: Verdict) => REVIEW_MARKS[v];

const SHOWS_BEST: Verdict[] = ["excellent", "good", ...KEY_VERDICTS];

export function VerdictMark({ verdict }: { verdict: Verdict | undefined }) {
  const mark = verdict && VERDICT_MARK[verdict];
  if (!mark) return null;
  return (
    <span data-verdict={verdict} className="font-bold" style={{ color: verdictColor(verdict) }}>
      {mark}
    </span>
  );
}

export function VerdictIcon({ verdict, className }: { verdict: Verdict; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("grid size-5 shrink-0 place-items-center rounded-full text-caption font-bold leading-none", className)}
      style={{ backgroundColor: verdictColor(verdict), color: REVIEW_MARKS.ink }}
    >
      {VERDICT_ICON[verdict]}
    </span>
  );
}

const barText = (e: Eval) => {
  if (e.end) return e.end === "draw" ? "½" : e.end === "w" ? "1-0" : "0-1";
  if (e.mate !== undefined) return `M${Math.abs(e.mate)}`;
  const pawns = Math.abs((e.cp ?? 0) / 100);
  return pawns >= 10 ? pawns.toFixed(0) : pawns.toFixed(1);
};

export function EvalBar({ value, flipped }: { value: Eval | undefined; flipped: boolean }) {
  const white = value ? whiteWin(value) : 50;
  const whiteAhead = white >= 50;
  return (
    <div
      role="meter"
      aria-label="Evaluation"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(white)}
      aria-valuetext={value ? evalText(value) : "Waiting for Stockfish"}
      data-eval-bar={value ? evalText(value) : ""}
      data-eval-ply={value?.ply}
      className={cn("relative flex w-5 shrink-0 overflow-hidden rounded-sm", flipped ? "flex-col" : "flex-col-reverse")}
      style={{ backgroundColor: REVIEW_MARKS.black }}
    >
      <div
        className="w-full shrink-0 transition-[height] duration-300 ease-out motion-reduce:transition-none"
        style={{ height: `${white}%`, backgroundColor: REVIEW_MARKS.white }}
      />
      {value && (
        <span
          aria-hidden="true"
          className={cn(
            "absolute inset-x-0 text-center text-caption font-semibold tabular-nums tracking-tighter",
            whiteAhead === !flipped ? "bottom-1" : "top-1",
          )}
          style={{ color: whiteAhead ? REVIEW_MARKS.black : REVIEW_MARKS.white }}
        >
          {barText(value)}
        </span>
      )}
    </div>
  );
}

export function BestMoveArrow({ move, view }: { move: MoveReview | undefined; view: View }) {
  if (!move || !SHOWS_BEST.includes(move.verdict) || !move.best) return null;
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
  if (!move || !square) return null;
  const [c, r] = view.toScreen(...fromName(square));
  return (
    <span
      data-square-verdict={move.verdict}
      aria-hidden="true"
      className="pointer-events-none absolute z-20 size-[5.5%] -translate-x-1/2 translate-y-[-30%] rounded-full shadow-sm shadow-shade/40"
      style={{ left: `${((c + 1) / 8) * 100 - 1}%`, top: `${(r / 8) * 100}%` }}
    >
      <VerdictIcon verdict={move.verdict} className="size-full" />
    </span>
  );
}

const inside = (at: string) => `clamp(5px, ${at}, calc(100% - 5px))`;

export function EvalGraph({ review, history }: { review: Review; history: History }) {
  const ref = useRef<HTMLDivElement>(null);
  const n = review.curve.length - 1;
  const known = review.curve.findIndex((c) => c === null);
  const last = known === -1 ? n : known - 1;
  const points = review.curve.slice(0, last + 1).map((c, i) => `${i},${100 - (c ?? 50)}`);
  const area = last >= 0 ? `0,100 ${points.join(" ")} ${last},100` : "";
  const keys = review.moves.filter((m) => KEY_VERDICTS.includes(m.verdict) || PRAISED.includes(m.verdict));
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
            left: inside(x(m.ply + 1)),
            top: inside(`${100 - (review.curve[m.ply + 1] ?? 50)}%`),
            backgroundColor: verdictColor(m.verdict),
          }}
        />
      ))}
    </div>
  );
}

const LICHESS = "https://lichess.org";

const openingUrl = (opening: Opening) => `${LICHESS}/opening/${opening.key}`;

const analysisUrl = (fen: string) => `${LICHESS}/analysis/standard/${fen.replaceAll(" ", "_")}`;

function explain(move: MoveReview, opening: Opening | null): string {
  const then = move.line && move.line.length > 1 ? `, then ${move.line.slice(1, 4).join(" ")}` : "";
  switch (move.verdict) {
    case "book":
      return opening?.name ?? "Straight from the opening book";
    case "forced":
      return "The only legal move";
    case "brilliant":
      return "A sacrifice that works";
    case "great":
      return "The only move that holds";
    case "best":
      return "Stockfish agrees";
    case "miss":
      return move.bestSan ? `Missed ${move.bestSan}${then}` : "Missed the punishment";
    case "inaccuracy":
    case "mistake":
    case "blunder":
      return move.bestSan ? `Best was ${move.bestSan}${then}` : "Stockfish wanted another move";
    default:
      return `Stockfish liked ${move.bestSan ?? "another move"}`;
  }
}

export function ReviewDock({
  chess,
  match,
  sans,
  history,
  askedForRematch,
  onClose,
}: {
  chess: ChessReview | null;
  match: MatchView;
  sans: string[];
  history: History;
  askedForRematch: boolean;
  onClose: () => void;
}) {
  const request = useMutation(api.chess.requestReview);
  const [summary, setSummary] = useState(false);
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
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold">Start position</p>
            {chess?.opening && <p className="truncate text-footnote text-muted-foreground">{chess.opening.name}</p>}
          </div>
        ) : move ? (
          <>
            <VerdictIcon verdict={move.verdict} className="size-7 text-callout" />
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1.5 truncate font-semibold">
                <span className="font-display tabular-nums">
                  {Math.floor(ply / 2) + 1}
                  {ply % 2 ? "…" : "."} {sans[ply]}
                </span>
                <span style={{ color: verdictColor(move.verdict) }}>{VERDICT_TEXT[move.verdict]}</span>
              </p>
              <p className="truncate text-footnote text-muted-foreground">{explain(move, chess?.opening ?? null)}</p>
            </div>
          </>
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
      <div
        role="group"
        aria-label="Review moves"
        className="grid grid-cols-[1fr_60px_60px_60px] gap-2.5 phone-landscape:grid-cols-[1fr_48px_48px_48px]"
      >
        <Button
          variant={askedForRematch ? "default" : "card"}
          size="dock"
          icon={<ArrowLeftIcon weight="bold" />}
          onClick={onClose}
          className={cn(askedForRematch && "phone-landscape:px-0 phone-landscape:text-caption")}
        >
          {askedForRematch ? "Rematch?" : "Result"}
        </Button>
        <Button
          variant="card"
          size="dock-square"
          aria-label="Review summary"
          disabled={!review}
          onClick={() => setSummary(true)}
          className="h-[60px] w-full"
        >
          <ListChecksIcon weight="bold" />
        </Button>
        <Button
          variant="card"
          size="dock-square"
          aria-label="Previous mistake"
          disabled={prev === undefined}
          onClick={() => prev !== undefined && history.go(prev + 1)}
          className="h-[60px] w-full"
        >
          <CaretLeftIcon weight="bold" />
        </Button>
        <Button
          variant="card"
          size="dock-square"
          aria-label="Next mistake"
          disabled={next === undefined}
          onClick={() => next !== undefined && history.go(next + 1)}
          className="h-[60px] w-full"
        >
          <CaretRightIcon weight="bold" />
        </Button>
      </div>
      {chess && <ReviewSummary open={summary} onClose={() => setSummary(false)} chess={chess} match={match} at={history.at} />}
    </section>
  );
}

function ReviewSummary({
  open,
  onClose,
  chess,
  match,
  at,
}: {
  open: boolean;
  onClose: () => void;
  chess: ChessReview;
  match: MatchView;
  at: number;
}) {
  const { review, opening, status } = chess;
  const name = (color: string) => match.players.find((p) => p.color === color)?.name ?? "?";
  const fen = useMemo(() => (open ? fensOf((match.state as ClassicState).moves.map((m) => m.lan))[at] : null), [open, match.state, at]);
  const accuracy = (n: number) => (status === "done" ? `${Math.round(n)}%` : "…");
  return (
    <Sheet open={open} onClose={onClose} title="Game review" closable>
      <div role="table" aria-label="Move counts" className="grid grid-cols-[1fr_72px_72px] items-center gap-y-2 tabular-nums">
        <div role="row" className="contents">
          <span role="columnheader">
            <span className="sr-only">Move</span>
          </span>
          <span role="columnheader" className="truncate text-center font-semibold">
            {name("w")}
          </span>
          <span role="columnheader" className="truncate text-center font-semibold">
            {name("b")}
          </span>
        </div>
        <div role="row" className="contents" data-summary="accuracy">
          <span role="rowheader" className="font-semibold">
            Accuracy
          </span>
          <span role="cell" className="text-center font-display text-heading">
            {accuracy(review.white.accuracy)}
          </span>
          <span role="cell" className="text-center font-display text-heading">
            {accuracy(review.black.accuracy)}
          </span>
        </div>
        {VERDICTS.map((v) => (
          <div key={v} role="row" className="contents" data-summary={v}>
            <span role="rowheader" className="flex items-center gap-2.5">
              <VerdictIcon verdict={v} />
              {VERDICT_TEXT[v]}
            </span>
            <span role="cell" className="text-center font-semibold" style={{ color: review.white.counts[v] ? verdictColor(v) : undefined }}>
              {review.white.counts[v]}
            </span>
            <span role="cell" className="text-center font-semibold" style={{ color: review.black.counts[v] ? verdictColor(v) : undefined }}>
              {review.black.counts[v]}
            </span>
          </div>
        ))}
      </div>
      <div className="-mx-4 flex flex-col">
        {opening && (
          <ExternalRow href={openingUrl(opening)} icon={<BookOpenIcon weight="fill" />} detail={opening.eco}>
            {opening.name}
          </ExternalRow>
        )}
        {fen && (
          <ExternalRow href={analysisUrl(fen)} icon={<ChartLineIcon weight="bold" />} detail="Lichess analysis board">
            Explore this position
          </ExternalRow>
        )}
      </div>
    </Sheet>
  );
}

function ExternalRow({ href, icon, detail, children }: { href: string; icon: ReactNode; detail: string; children: ReactNode }) {
  return (
    <Button asChild variant="row" size="row" className="min-h-14">
      <a href={href} target="_blank" rel="noreferrer">
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-muted [&_svg]:size-5">{icon}</span>
        <span className="min-w-0 flex-1 text-left">
          <span className="line-clamp-2 font-semibold">{children}</span>
          <span className="block truncate text-footnote text-muted-foreground">{detail}</span>
        </span>
        <ArrowSquareOutIcon className="size-5 shrink-0 text-muted-foreground" />
      </a>
    </Button>
  );
}

export function ReviewButton({ onOpen }: { onOpen: () => void }) {
  return (
    <Button variant="card" size="xl" icon={<ChartLineIcon weight="bold" />} onClick={onOpen} className="w-full phone-landscape:h-12">
      Game review
    </Button>
  );
}
