import { useEffect, useEffectEvent, useId, useRef, useState, type PointerEvent } from "react";
import { AnimatePresence, animate, motion, useMotionValue, useReducedMotion } from "motion/react";
import { landingRow, poppable, type ConnectBoard, type ConnectMove, type ConnectRules, type Disc } from "../../../convex/connect/engine";
import { sfx } from "@/sound";
import { DISCS, FRAME } from "./palette";

const CELL = 100;
const PAD = 18;
const SLOT = 100;
const LIP = 12;
const FOOT = 16;
const HOLE_R = 41;
const DISC_R = 43;
const SECONDS_PER_ROOT_CELL = 0.155;
const BOUNCE = 0.05;
const RING_STAGGER_S = 0.09;
const LET_GO_MARGIN = 48;
const SIDE_MARGIN = 8;

const xOf = (col: number) => PAD + (col + 0.5) * CELL;
const yOf = (row: number, h: number) => SLOT + PAD + (h - 0.5 - row) * CELL;
const SLOT_Y = SLOT / 2;
const fallSeconds = (distance: number) => SECONDS_PER_ROOT_CELL * Math.sqrt(Math.max(0, distance) / CELL);

const faster = (t: number) => t * t;
const slower = (t: number) => 1 - (1 - t) * (1 - t);

export function DiscShape({ seat, r = DISC_R }: { seat: number; r?: number }) {
  const id = useId();
  return (
    <>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={DISCS[seat].top} />
          <stop offset="1" stopColor={DISCS[seat].face} />
        </linearGradient>
      </defs>
      <circle r={r} fill={`url(#${id})`} />
    </>
  );
}

function FallingDisc({
  disc,
  h,
  fromSlot,
  faded,
  cheer,
  onLand,
}: {
  disc: Disc;
  h: number;
  fromSlot: boolean;
  faded: number | null;
  cheer: number | null;
  onLand: (distance: number) => void;
}) {
  const target = yOf(disc.row, h);
  const y = useMotionValue(fromSlot ? SLOT_Y : target);
  const still = useReducedMotion();
  const landed = useEffectEvent(onLand);
  useEffect(() => {
    const distance = target - y.get();
    if (distance <= 0) return;
    if (still) {
      y.jump(target);
      landed(distance);
      return;
    }
    const fall = fallSeconds(distance);
    const rise = distance * BOUNCE;
    const hop = 2 * fallSeconds(rise);
    const controls = animate(y, [y.get(), target, target - rise, target], {
      duration: fall + hop,
      times: [0, fall / (fall + hop), (fall + hop / 2) / (fall + hop), 1],
      ease: [faster, slower, faster],
    });
    const thud = setTimeout(() => landed(distance), fall * 1000);
    return () => {
      controls.stop();
      clearTimeout(thud);
    };
  }, [target, still, y]);
  return (
    <motion.g
      data-disc={disc.id}
      style={{ x: xOf(disc.col), y }}
      initial={false}
      animate={{ opacity: faded === null ? 1 : 0.45 }}
      transition={{ delay: faded ?? 0, duration: 0.25 }}
      exit={{ y: yOf(-1.4, h), opacity: 0, transition: { duration: 0.28, ease: faster, opacity: { delay: 0.16, duration: 0.12 } } }}
    >
      <motion.g
        initial={false}
        animate={cheer === null ? { scale: 1 } : { scale: [1, 1.12, 1] }}
        transition={{ delay: cheer ?? 0, duration: 0.35 }}
      >
        <DiscShape seat={disc.seat} />
      </motion.g>
    </motion.g>
  );
}

export function RackFace({ w, h, mask }: { w: number; h: number; mask: string }) {
  const width = w * CELL + PAD * 2;
  const height = h * CELL + PAD * 2;
  const holes = Array.from({ length: w * h }, (_, i) => ({ cx: xOf(i % w), cy: SLOT + PAD + (Math.floor(i / w) + 0.5) * CELL }));
  return (
    <>
      <defs>
        <linearGradient id={`${mask}-face`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={FRAME.shine} />
          <stop offset="0.35" stopColor={FRAME.face} />
        </linearGradient>
        <linearGradient id={`${mask}-rim`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={FRAME.edge} />
          <stop offset="1" stopColor={FRAME.shine} />
        </linearGradient>
        <mask id={mask}>
          <rect y={SLOT} width={width} height={height + LIP} fill={FRAME.mark} />
          {holes.map((c, i) => (
            <circle key={i} {...c} r={HOLE_R} fill={FRAME.cut} />
          ))}
        </mask>
      </defs>
      <g mask={`url(#${mask})`}>
        <rect y={SLOT + LIP} width={width} height={height} rx={34} fill={FRAME.edge} />
        <rect y={SLOT} width={width} height={height} rx={34} fill={`url(#${mask}-face)`} />
      </g>
      {holes.map((c, i) => (
        <circle key={i} {...c} r={HOLE_R + 1} fill="none" stroke={`url(#${mask}-rim)`} strokeWidth={5} />
      ))}
    </>
  );
}

export function RackBack({ w, h }: { w: number; h: number }) {
  const width = w * CELL + PAD * 2;
  const bottom = SLOT + h * CELL + PAD * 2;
  return (
    <>
      {[28, width - 28 - 84].map((x) => (
        <rect key={x} x={x} y={bottom - 30} width={84} height={30 + LIP + FOOT} rx={12} fill={FRAME.edge} />
      ))}
      <rect x={PAD} y={SLOT + PAD} width={w * CELL} height={h * CELL} fill={FRAME.hole} />
    </>
  );
}

export const rackBox = (w: number, h: number) => ({ width: w * CELL + PAD * 2, height: SLOT + h * CELL + PAD * 2 + LIP + FOOT });

export function Board({
  board,
  rules,
  moves,
  mySeat,
  myTurn,
  popping,
  replayLast,
  onMove,
}: {
  board: ConnectBoard;
  rules: ConnectRules;
  moves: ConnectMove[];
  mySeat: number | null;
  myTurn: boolean;
  popping: boolean;
  replayLast: boolean;
  onMove: (move: ConnectMove) => void;
}) {
  const { w, h } = rules;
  const svg = useRef<SVGSVGElement>(null);
  const mask = useId();
  const [pressed, setPressed] = useState<number | null>(null);
  const [rest, setRest] = useState(Math.floor((w - 1) / 2));
  const [firstNew] = useState(moves.length - (replayLast ? 1 : 0));
  const shake = useMotionValue(0);
  const still = useReducedMotion();

  const aim = myTurn ? pressed : null;
  const ghostRow = aim !== null && !popping ? landingRow(board, rules, aim) : null;
  const canPop = popping && mySeat !== null ? poppable(board, rules, mySeat) : [];
  const lastId = moves.length - 1;
  const last = board.discs.find((d) => d.id === lastId);
  const watched = lastId >= firstNew;
  const lastFall = watched && !still ? (last ? fallSeconds(yOf(last.row, h) - SLOT_Y) : fallSeconds(CELL)) : 0;
  const line = board.discs.filter((d) => board.four.includes(d.id)).sort((a, b) => a.col - b.col || a.row - b.row);
  const lastMove = moves.at(-1);
  const popped = lastMove?.kind === "pop" ? [{ id: lastId, col: lastMove.col, row: 0 }] : [];
  const marked = line.length ? line : last ? [last] : popped;
  const upNext = board.end ? null : board.turn;

  const colAt = (e: PointerEvent) => {
    const el = svg.current!;
    const box = el.getBoundingClientRect();
    if (e.clientY < box.top - LET_GO_MARGIN || e.clientY > box.bottom + LET_GO_MARGIN) return null;
    if (e.clientX < box.left - SIDE_MARGIN || e.clientX > box.right + SIDE_MARGIN) return null;
    const at = new DOMPoint(e.clientX, e.clientY).matrixTransform(el.getScreenCTM()!.inverse());
    return Math.max(0, Math.min(w - 1, Math.floor((at.x - PAD) / CELL)));
  };
  const point = (e: PointerEvent) => {
    const col = colAt(e);
    setPressed(col);
    if (col !== null) setRest(col);
  };
  const letGo = (e: PointerEvent) => {
    if (pressed === null) return;
    const col = colAt(e);
    setPressed(null);
    if (col === null || !myTurn) return;
    if (popping ? canPop.includes(col) : landingRow(board, rules, col) !== null) onMove({ kind: popping ? "pop" : "drop", col });
    else sfx("invalid");
  };
  const land = (distance: number) => {
    sfx("land", { live: true });
    if (!still) void animate(shake, [0, 2 + distance / CELL, 0], { duration: 0.18 });
  };
  const { width, height } = rackBox(w, h);

  return (
    <div className="w-full phone-landscape:square-fit">
      <svg
        ref={svg}
        viewBox={`0 0 ${width} ${height}`}
        role="grid"
        aria-label="Connect Four board"
        data-discs={board.discs.length}
        data-moves={moves.length}
        data-popping={popping || undefined}
        className="block w-full touch-none overflow-visible select-none phone-landscape:h-full"
        onPointerDown={(e) => {
          if (!myTurn) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          point(e);
        }}
        onPointerMove={(e) => e.buttons > 0 && e.currentTarget.hasPointerCapture(e.pointerId) && point(e)}
        onPointerUp={letGo}
        onPointerCancel={() => setPressed(null)}
      >
        {upNext !== null && !popping && (
          <motion.g
            key={`${upNext}:${moves.length}`}
            data-waiting-disc={upNext}
            style={{ y: SLOT_Y }}
            initial={{ opacity: 0, x: xOf(myTurn ? rest : Math.floor((w - 1) / 2)) }}
            animate={{ opacity: myTurn ? 1 : 0.35, x: xOf(myTurn ? rest : Math.floor((w - 1) / 2)) }}
            transition={{ x: { type: "spring", bounce: 0.1, duration: 0.18 }, opacity: { duration: 0.2, delay: lastFall } }}
          >
            <DiscShape seat={upNext} />
          </motion.g>
        )}
        <motion.g style={{ y: shake }}>
          <RackBack w={w} h={h} />
          {ghostRow !== null && aim !== null && (
            <g transform={`translate(${xOf(aim)} ${yOf(ghostRow, h)})`} opacity={0.35} data-ghost={aim}>
              <DiscShape seat={board.turn} />
            </g>
          )}
          <AnimatePresence initial={false}>
            {board.discs.map((d) => (
              <FallingDisc
                key={d.id}
                disc={d}
                h={h}
                fromSlot={d.id >= firstNew}
                faded={line.length && !line.includes(d) ? lastFall : null}
                cheer={line.includes(d) && watched ? lastFall + 0.15 + line.indexOf(d) * RING_STAGGER_S : null}
                onLand={land}
              />
            ))}
          </AnimatePresence>
          <RackFace w={w} h={h} mask={mask} />
          {aim !== null && (
            <rect
              x={PAD + aim * CELL}
              y={SLOT}
              width={CELL}
              height={h * CELL + PAD * 2}
              fill={FRAME.mark}
              opacity={0.16}
              mask={`url(#${mask})`}
            />
          )}
          {marked.map((d, i) => (
            <motion.circle
              key={`${d.id}:${line.length > 0}`}
              data-marked={d.col}
              cx={xOf(d.col)}
              cy={yOf(d.row, h)}
              r={HOLE_R + 1}
              fill="none"
              stroke={FRAME.mark}
              strokeWidth={line.length ? 9 : 5}
              initial={watched ? { opacity: 0 } : false}
              animate={{ opacity: line.length ? 1 : 0.75 }}
              transition={{ delay: lastFall + 0.15 + (line.length ? i * RING_STAGGER_S : 0), duration: 0.15 }}
            />
          ))}
          {canPop.map((col) => (
            <g key={col} transform={`translate(${xOf(col)} ${yOf(0, h)})`} data-poppable={col}>
              <circle r={HOLE_R + 1} fill="none" stroke={FRAME.mark} strokeWidth={7} />
              <path
                d="M0 -18 V14 M-15 0 L0 16 L15 0"
                fill="none"
                stroke={FRAME.mark}
                strokeWidth={8}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </g>
          ))}
        </motion.g>
        {Array.from({ length: w }, (_, col) => (
          <rect
            key={col}
            role="gridcell"
            aria-label={`Column ${col + 1}`}
            data-col={col}
            x={PAD + col * CELL}
            y={0}
            width={CELL}
            height={height}
            fill="transparent"
          />
        ))}
      </svg>
    </div>
  );
}
