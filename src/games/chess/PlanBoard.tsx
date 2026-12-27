import { useMemo, useState, type ReactNode } from "react";
import { Chess, type Square } from "chess.js";
import { CaretLeftIcon, LightningIcon, PencilSimpleIcon, SkipBackIcon, TrashIcon, XIcon } from "@phosphor-icons/react";
import {
  MARK_COLORS,
  NOW,
  addMove,
  arm,
  attempt,
  branch,
  disarm,
  lineTo,
  removeMove,
  repliesIn,
  setMarks,
  sideAt,
  toggleMark,
  type MarkColor,
  type Plan,
  type PlanMove,
  type Side,
} from "../../../convex/chess/plan";
import { Button } from "@/components/ui/button";
import { ConfirmButton } from "@/components/ConfirmButton";
import { GameFrame } from "@/components/game/GameFrame";
import { plural } from "@/lib/text";
import { cn } from "@/lib/utils";
import { Board, fromName, squareName, type Sq } from "./Board";
import { viewFor } from "./geometry";
import { usePhoneLandscape } from "./landscape";
import { DrawLayer, Marks } from "./marks";
import { PLAN_MARKS } from "./palette";
import { checkedKing, usePieces } from "./pieces";
import { PlanTree } from "./PlanTree";
import { Promotion } from "./Promotion";
import type { Planning } from "./usePlan";

const TOOL = "px-1 phone-landscape:h-11 phone-landscape:[&_svg]:hidden";

export function PlanBoard({
  fen,
  last,
  planning,
  bottom,
  me,
  opponent,
  onPlay,
  exit,
}: {
  fen: string;
  last?: string;
  planning: Planning;
  bottom: Side;
  me: Side | null;
  opponent?: string;
  onPlay?: (lan: string) => void;
  exit: { label: string; icon: ReactNode; onClick: () => void };
}) {
  const { plan, setPlan } = planning;
  const [cursor, setCursor] = useState(NOW);
  const [selected, setSelected] = useState<Sq | null>(null);
  const [promoting, setPromoting] = useState<string | null>(null);
  const [pen, setPen] = useState<MarkColor>("green");
  const [drawing, setDrawing] = useState(false);
  const landscape = usePhoneLandscape();
  const view = useMemo(() => viewFor("two", bottom), [bottom]);
  const line = useMemo(() => (plan ? lineTo(plan, cursor) : []), [plan, cursor]);
  const here = line.at(-1);
  const at = here?.id ?? NOW;
  const route = line.map((m) => m.lan).join(" ");
  const chess = useMemo(() => {
    const position = new Chess(fen);
    for (const lan of route ? route.split(" ") : []) attempt(position, lan);
    return position;
  }, [fen, route]);
  const position = chess.fen();
  const [touched, setTouched] = useState(position);
  if (plan && !here && cursor !== NOW) setCursor(NOW);
  if (touched !== position) {
    setTouched(position);
    setSelected(null);
    setPromoting(null);
  }
  const pieces = usePieces(chess);
  const king = checkedKing(chess);
  const legal = selected ? chess.moves({ square: squareName(selected) as Square, verbose: true }) : [];
  const moved = here?.lan ?? last;
  const marks = here ? here.marks : plan?.marks;

  const play = (lan: string) => {
    const move = plan && attempt(new Chess(position), lan);
    if (!move) return;
    const [next, id] = addMove(plan, at, move);
    if (next !== plan) setPlan(next);
    setCursor(id);
  };
  const onMove = (from: Sq, to: Sq) => {
    const lan = squareName(from) + squareName(to);
    if (legal.some((m) => m.promotion && m.to === squareName(to))) setPromoting(lan);
    else play(lan);
  };
  const remove = () => {
    if (!plan || !here) return;
    setPlan(removeMove(plan, at));
    setCursor(here.after);
  };
  const doomed = plan && here ? branch(plan, at).size : 0;
  const trash = (
    <Button
      variant="card"
      size="dock"
      disabled={!here}
      icon={<TrashIcon weight="bold" />}
      className={TOOL}
      onClick={doomed > 1 ? undefined : remove}
    >
      Delete
    </Button>
  );

  const tree = plan && <PlanTree plan={plan} at={at} me={me} onGo={setCursor} />;
  const tools = (
    <div role="group" aria-label="Plan tools" className="grid grid-cols-5 gap-2 phone-landscape:grid-cols-3">
      <Button
        variant="card"
        size="dock"
        disabled={!here}
        icon={<SkipBackIcon weight="bold" />}
        className={TOOL}
        onClick={() => setCursor(NOW)}
      >
        Start
      </Button>
      <Button
        variant="card"
        size="dock"
        disabled={!here}
        icon={<CaretLeftIcon weight="bold" />}
        className={TOOL}
        onClick={() => here && setCursor(here.after)}
      >
        Back up
      </Button>
      <Button
        variant={drawing ? "default" : "card"}
        size="dock"
        aria-pressed={drawing}
        icon={<PencilSimpleIcon weight="bold" />}
        className={TOOL}
        onClick={() => {
          setSelected(null);
          setDrawing(!drawing);
        }}
      >
        Draw
      </Button>
      {doomed > 1 ? (
        <ConfirmButton
          trigger={trash}
          title={`Delete ${here!.san}?`}
          detail={`${plural(doomed - 1, "move")} planned after it ${doomed === 2 ? "goes" : "go"} too.`}
          keep="Keep"
          confirm="Delete"
          onConfirm={remove}
        />
      ) : (
        trash
      )}
      <Button variant="card" size="dock" icon={exit.icon} className={TOOL} onClick={exit.onClick}>
        {exit.label}
      </Button>
    </div>
  );

  return (
    <GameFrame
      aside={landscape && tree}
      dock={
        <div className="flex flex-col gap-2">
          {drawing ? (
            <Pens pen={pen} onPen={setPen} onClear={marks?.length && plan ? () => setPlan(setMarks(plan, at, [])) : undefined} />
          ) : (
            <NextStep chess={chess} plan={plan} line={line} me={me} opponent={opponent} setPlan={setPlan} onPlay={onPlay} />
          )}
          {tools}
        </div>
      }
    >
      <div data-plan-board className="rounded-sm ring-3 ring-primary phone-landscape:square-fit">
        <Board
          label="Plan board"
          pieces={pieces}
          view={view}
          canSelect={(sq) => chess.get(squareName(sq) as Square)?.color === chess.turn()}
          selected={selected}
          targets={legal.map((m) => fromName(m.to))}
          onSelect={setSelected}
          onMove={onMove}
          lastMove={moved ? [fromName(moved.slice(0, 2)), fromName(moved.slice(2, 4))] : null}
          check={king ? [king] : []}
          disabled={drawing || !plan}
        >
          <Marks marks={marks} view={view} />
          {drawing && plan && (
            <DrawLayer view={view} color={pen} onDraw={(mark) => setPlan(setMarks(plan, at, toggleMark(marks ?? [], mark)))} />
          )}
        </Board>
      </div>
      {!landscape && <div className="min-h-22 flex-1 basis-0 overflow-y-auto overscroll-contain pt-1">{tree}</div>}
      <Promotion
        open={!!promoting}
        color={chess.turn()}
        onClose={() => setPromoting(null)}
        onPick={(piece) => {
          play(`${promoting}${piece}`);
          setPromoting(null);
        }}
      />
    </GameFrame>
  );
}

const STEP =
  "h-14 w-full rounded-lg text-body whitespace-normal leading-tight phone-landscape:h-12 phone-landscape:px-2 phone-landscape:text-callout";

function NextStep({
  chess,
  plan,
  line,
  me,
  opponent,
  setPlan,
  onPlay,
}: {
  chess: Chess;
  plan: Plan | null;
  line: PlanMove[];
  me: Side | null;
  opponent?: string;
  setPlan: (plan: Plan) => void;
  onPlay?: (lan: string) => void;
}) {
  const last = line.at(-1);
  if (plan && me && last && sideAt(plan.ply + line.length - 1) === me) {
    if (line.length === 1)
      return (
        <Button size="xl" className={STEP} onClick={() => onPlay?.(last.lan)}>
          Play {last.san}
        </Button>
      );
    const theirs = line.at(-2)!;
    if (last.auto)
      return (
        <Button
          variant="card"
          size="xl"
          aria-pressed
          className={cn(STEP, "justify-between px-4")}
          onClick={() => setPlan(disarm(plan, last.id))}
        >
          <LightningIcon weight="fill" className="text-primary" />
          <span className="min-w-0 flex-1 text-left">
            {last.san} answers {theirs.san}
          </span>
          <span className="flex items-center gap-1 text-footnote text-muted-foreground">
            <XIcon weight="bold" className="size-4" /> Turn off
          </span>
        </Button>
      );
    const waiting = repliesIn(plan, line, me).filter((m) => !m.auto).length;
    return (
      <Button size="xl" className={STEP} icon={<LightningIcon weight="fill" />} onClick={() => setPlan(arm(plan, last.id, me))}>
        {waiting === 1 ? `If ${theirs.san}, play ${last.san}` : `Auto-play these ${waiting} replies`}
      </Button>
    );
  }
  return (
    <p data-next-step className="flex h-14 items-center justify-center text-center text-callout text-muted-foreground phone-landscape:h-12">
      {stepText(chess, me, last, opponent)}
    </p>
  );
}

function stepText(chess: Chess, me: Side | null, last: PlanMove | undefined, opponent = "them") {
  if (chess.isCheckmate()) return "Checkmate";
  if (chess.isGameOver()) return "Draw";
  if (me === null) return chess.turn() === "w" ? "White to move" : "Black to move";
  if (chess.turn() !== me) return `Make a move for ${opponent}`;
  return last ? `Your reply to ${last.san}` : "Try a move";
}

function Pens({ pen, onPen, onClear }: { pen: MarkColor; onPen: (pen: MarkColor) => void; onClear?: () => void }) {
  return (
    <div className="flex h-14 items-center justify-between phone-landscape:h-12" role="group" aria-label="Arrow color">
      {MARK_COLORS.map((color) => (
        <Button
          key={color}
          variant="bare"
          size="swatch"
          aria-label={color[0].toUpperCase() + color.slice(1)}
          aria-pressed={pen === color}
          onClick={() => onPen(color)}
          className="grid place-items-center"
        >
          <span
            className={cn("size-8 rounded-full", pen === color && "outline-3 outline-offset-2 outline-foreground")}
            style={{ backgroundColor: PLAN_MARKS[color] }}
          />
        </Button>
      ))}
      <Button variant="secondary" size="sm" disabled={!onClear} onClick={onClear}>
        Clear
      </Button>
    </div>
  );
}
