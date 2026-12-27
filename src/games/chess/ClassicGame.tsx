import { useMemo, useState, type ReactNode } from "react";
import { useMutation } from "convex/react";
import type { OptimisticUpdate } from "convex/browser";
import { Chess, type Square } from "chess.js";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import type { FunctionArgs } from "convex/server";
import type { ClassicState } from "../../../convex/chess";
import type { MatchView } from "../../../convex/matches";
import { Board, fromName, squareName, type BoardPiece, type Sq } from "./Board";
import { Marks } from "./marks";
import { checkedKing, usePieces } from "./pieces";
import { PlanButton, PlanMode, usePlanScreen } from "./PlanMode";
import { Promotion } from "./Promotion";
import { useSavedPlan, useScratchPlan } from "./usePlan";
import { same, viewFor } from "./geometry";
import { LightningIcon, TreeStructureIcon } from "@phosphor-icons/react";
import { IconButton } from "@/components/ui/button";
import { GameFrame, InMenu } from "@/components/game/GameFrame";
import { CopyPgn, PgnMenu } from "./pgn";
import { ConfirmMove, draftTargets, realSquare, useMoveDraft, useSendMove, type Dock } from "./dock";
import { BackToNow, LookingAt, MoveChip, MoveLine, useHistory, type History } from "./history";
import { BesideTheBoard, usePhoneLandscape } from "./landscape";
import { capturesAt, latestEval, replay, type Verdict } from "../../../convex/chess/review";
import {
  BestMoveArrow,
  ClassicSide,
  EvalBar,
  ReviewButton,
  ReviewDock,
  SquareVerdict,
  VERDICT_MARK,
  VerdictMark,
  useReview,
  useWatchEvals,
} from "./review";

type Draft = { from: Sq; to: Sq; promotion?: string };

const playMoveOptimistically =
  (meId: Id<"users"> | undefined): OptimisticUpdate<FunctionArgs<typeof api.chess.move>> =>
  (store, { id, from, to, promotion }) => {
    const current = store.getQuery(api.matches.get, { id });
    if (!current) return;
    const c = new Chess((current.state as ClassicState).fen);
    let m;
    try {
      m = c.move({ from, to, promotion: promotion as "q" | undefined });
    } catch {
      return;
    }
    const next: ClassicState = {
      kind: "classic",
      fen: c.fen(),
      moves: [...(current.state as ClassicState).moves, { san: m.san, lan: m.lan, at: Date.now() }],
    };
    store.setQuery(
      api.matches.get,
      { id },
      { ...current, state: next, turn: current.players.find((p) => p.userId !== meId)?.userId, drawOffer: undefined },
    );
  };

export function ClassicGame({
  match,
  meId,
  above,
  below,
  dock,
}: {
  match: MatchView;
  meId: Id<"users"> | undefined;
  above?: ReactNode;
  below?: ReactNode;
  dock: Dock;
}) {
  const state = match.state as ClassicState;
  const chess = useMemo(() => new Chess(state.fen), [state.fen]);
  const me = match.players.find((p) => p.userId === meId);
  const myColor = (me?.color as "w" | "b" | undefined) ?? "w";
  const myTurn = match.status === "active" && !!me && chess.turn() === myColor;
  const [selected, setSelected] = useState<Sq | null>(null);
  const [draft, setDraft] = useMoveDraft<Draft & { choosing?: boolean }>(`${match._id}:${match.status}:${state.fen}`);
  const [sending, send] = useSendMove(state.moves.length);
  const preview = useMemo(() => {
    if (!draft || draft.choosing || !myTurn) return null;
    const after = new Chess(state.fen);
    return { chess: after, move: after.move({ from: squareName(draft.from), to: squareName(draft.to), promotion: draft.promotion }) };
  }, [draft, state.fen, myTurn]);
  const history = useHistory(match._id, state.moves.length);
  const lans = useMemo(() => state.moves.map((m) => m.lan), [state.moves]);
  const sans = useMemo(() => state.moves.map((m) => m.san), [state.moves]);
  const chessReview = useReview(match);
  const watchEvals = useWatchEvals(match, meId);
  const [reviewing, setReviewing] = useState<string | null>(null);
  const finished = match.status === "finished";
  const inReview = reviewing === match._id && finished;
  const captured = useMemo(() => capturesAt(lans, history.at), [lans, history.at]);
  const verdicts = useMemo(() => new Map(chessReview?.review.moves.map((m) => [m.ply, m.verdict])), [chessReview]);
  const side = useMemo(
    () => ({
      captured,
      accuracy: chessReview?.status === "done" ? { w: chessReview.review.white.accuracy, b: chessReview.review.black.accuracy } : null,
    }),
    [captured, chessReview],
  );
  const reviewed = inReview ? chessReview?.review.moves.find((m) => m.ply === history.at - 1) : undefined;
  const past = useMemo(() => (history.live ? null : replay(lans.slice(0, history.at))), [history.live, history.at, lans]);
  const shown = preview && !past ? draft : null;
  const display = past ?? preview?.chess ?? chess;
  const pieces = usePieces(display);

  const move = useMutation(api.chess.move).withOptimisticUpdate(playMoveOptimistically(meId));

  const moved = shown && chess.get(squareName(shown.from) as Square);
  if (shown && moved)
    pieces.push({
      key: "ghost",
      color: moved.color,
      kind: moved.type.toUpperCase() as BoardPiece["kind"],
      x: shown.from[0],
      y: shown.from[1],
      ghost: true,
    });

  const pickable = myTurn && !sending;
  const mineIn = (pos: Chess, sq: Sq) => pos.get(squareName(sq) as Square)?.color === myColor;
  const legalFrom = (sq: Sq) => chess.moves({ square: squareName(sq) as Square, verbose: true }).map((m) => fromName(m.to));
  const from = selected && realSquare(shown, selected);
  const targets: Sq[] = from && pickable ? draftTargets(shown, from, legalFrom(from)) : [];
  const last = state.moves.at(-1);
  const lastLan = past ? state.moves[history.at - 1]?.lan : last?.lan;
  const lastMove: [Sq, Sq] | null = shown
    ? [shown.from, shown.to]
    : lastLan
      ? [fromName(lastLan.slice(0, 2)), fromName(lastLan.slice(2, 4))]
      : null;
  const king = checkedKing(display);
  const view = useMemo(() => viewFor("two", myColor), [myColor]);
  const landscape = usePhoneLandscape();
  const barEvals = inReview ? (chessReview?.evals ?? null) : watchEvals;

  const onMove = (at: Sq, to: Sq) => {
    const from = realSquare(shown, at);
    if (shown && same(from, shown.from) && same(to, shown.from)) return setDraft(null);
    const piece = chess.get(squareName(from) as Square);
    setDraft({ from, to, choosing: piece?.type === "p" && (to[1] === 7 || to[1] === 0) });
  };
  const confirm = (d: Draft, san: string) =>
    send(san, () => move({ id: match._id, from: squareName(d.from), to: squareName(d.to), promotion: d.promotion }));
  const planColor = me && !finished ? myColor : null;
  const planLans = useMemo(() => (planColor ? lans : lans.slice(0, history.at)), [planColor, lans, history.at]);
  const saved = useSavedPlan(match._id, lans, planColor);
  const scratch = useScratchPlan(planLans);
  const planScreen = usePlanScreen(match);
  if (planScreen.on)
    return (
      <PlanMode
        match={match}
        fen={planColor ? state.fen : display.fen()}
        last={planLans.at(-1)}
        planning={planColor ? saved : scratch}
        bottom={myColor}
        me={planColor}
        onPlay={(lan) => {
          setDraft({ from: fromName(lan.slice(0, 2)), to: fromName(lan.slice(2, 4)), promotion: lan[4] });
          planScreen.close();
        }}
        onDone={planScreen.close}
      />
    );
  const ready = saved.plan?.moves.filter((m) => m.auto).length;
  const planButton = (
    <PlanButton ready={ready} onOpen={planScreen.open}>
      {me ? undefined : "Analysis board"}
    </PlanButton>
  );
  const moveList = <MoveList moves={state.moves} history={history} verdicts={verdicts} />;
  const finishedDock =
    finished && state.moves.length > 0 ? (
      <>
        {inReview && (
          <ReviewDock
            chess={chessReview}
            match={match}
            sans={sans}
            history={history}
            askedForRematch={!!me && match.rematch?.status === "pending" && match.rematch.waitingOn.includes(me.userId)}
            onClose={() => setReviewing(null)}
          />
        )}
        <div hidden={inReview}>
          {dock()}
          <div className="mt-2.5 grid grid-cols-[1fr_auto_auto] gap-2.5 phone-landscape:grid-cols-[1fr_auto]">
            <ReviewButton onOpen={() => setReviewing(match._id)} />
            <IconButton label="Analysis board" variant="card" size="icon-xl" onClick={planScreen.open} className="phone-landscape:size-12">
              <TreeStructureIcon weight="bold" />
            </IconButton>
            <CopyPgn match={match} review={chessReview} className="px-3 phone-landscape:hidden" />
          </div>
        </div>
      </>
    ) : null;

  const boardBlock = (
    <>
      <Board
        label="Classic chess board"
        pieces={pieces}
        view={view}
        canSelect={(sq) => pickable && mineIn(display, sq) && mineIn(chess, realSquare(shown, sq))}
        selected={past ? null : selected}
        targets={past ? [] : targets}
        onSelect={setSelected}
        onMove={onMove}
        lastMove={lastMove}
        check={king ? [king] : []}
        disabled={!pickable || !!past}
      >
        {history.live && !shown && <Marks marks={saved.plan?.marks} view={view} />}
        <BestMoveArrow move={reviewed} view={view} />
        <SquareVerdict move={reviewed} square={lastLan?.slice(2, 4)} view={view} />
      </Board>
      <BackToNow history={history} />
    </>
  );

  return (
    <LookingAt value={history}>
      <ClassicSide value={side}>
        <GameFrame
          dock={
            finishedDock ??
            dock(
              sending ? (
                <ConfirmMove move={sending} busy />
              ) : shown && preview ? (
                <ConfirmMove
                  move={preview.move.san}
                  onCancel={() => setDraft(null)}
                  onConfirm={() => void confirm(shown, preview.move.san)}
                />
              ) : undefined,
              planButton,
            )
          }
          aside={
            landscape && (
              <BesideTheBoard finished={finished}>
                {finished && moveList}
                {!inReview && above}
                {!finished && moveList}
                {!inReview && below}
              </BesideTheBoard>
            )
          }
        >
          {!landscape && above}
          {barEvals ? (
            <div className="flex w-full gap-1.5 phone-landscape:justify-center">
              <EvalBar value={latestEval(barEvals, history.at)} flipped={myColor === "b"} />
              <div className="relative min-w-0 flex-1 phone-landscape:flex-none phone-landscape:square-fit">{boardBlock}</div>
            </div>
          ) : (
            <div className="relative phone-landscape:square-fit">{boardBlock}</div>
          )}
          {!landscape && below}
          {!landscape && moveList}
          <Promotion
            open={!!draft?.choosing && myTurn}
            color={myColor}
            onClose={() => setDraft(null)}
            onPick={(promotion) => draft && setDraft({ from: draft.from, to: draft.to, promotion })}
          />
          {finished && (
            <InMenu>
              <PgnMenu match={match} review={chessReview} />
            </InMenu>
          )}
        </GameFrame>
      </ClassicSide>
    </LookingAt>
  );
}

function MoveList({ moves, history, verdicts }: { moves: ClassicState["moves"]; history: History; verdicts: Map<number, Verdict> }) {
  const pairs = Array.from({ length: Math.ceil(moves.length / 2) }, (_, i) => [moves[2 * i], moves[2 * i + 1]] as const);
  return (
    <MoveLine history={history} marks={[...verdicts.values()].filter((v) => VERDICT_MARK[v]).length} empty="No moves yet. White starts.">
      {pairs.map(([w, b], i) => (
        <span key={i} className="flex h-full shrink-0 items-center gap-1.5">
          <span className="text-muted-foreground">{i + 1}.</span>
          <MoveChip ply={2 * i} history={history}>
            <span>
              {w.san}
              {w.planned && <PlannedMark />}
              <VerdictMark verdict={verdicts.get(2 * i)} />
            </span>
          </MoveChip>
          {b && (
            <MoveChip ply={2 * i + 1} history={history}>
              <span>
                {b.san}
                {b.planned && <PlannedMark />}
                <VerdictMark verdict={verdicts.get(2 * i + 1)} />
              </span>
            </MoveChip>
          )}
        </span>
      ))}
    </MoveLine>
  );
}

const PlannedMark = () => (
  <LightningIcon weight="fill" size={12} aria-label="planned" data-planned className="ml-0.5 inline-block align-baseline" />
);
