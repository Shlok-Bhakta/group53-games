import { useState, type PointerEvent } from "react";
import { motion } from "motion/react";
import { boardAt, squareAt, squareName, type MegaBoard as Position } from "../../../convex/tictactoe/engine";
import { cn } from "@/lib/utils";
import { MarkShape, Strike } from "./marks";

const NINE = Array.from({ length: 9 }, (_, i) => i);

export function MegaBoard({
  board,
  open,
  mySeat,
  firstNew,
  onPlay,
}: {
  board: Position;
  open: number[];
  mySeat: number | null;
  firstNew: number;
  onPlay: (cell: number) => void;
}) {
  const [pressed, setPressed] = useState<number | null>(null);
  const aim = pressed !== null && open.includes(pressed) ? pressed : null;
  const byCell = new Map(board.marks.map((m) => [m.cell, m]));
  const last = board.marks.at(-1);
  const sends = aim === null ? null : squareAt(aim);
  const under = (e: PointerEvent) => {
    const cell = document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-cell]")?.getAttribute("data-cell");
    return cell ? Number(cell) : null;
  };
  return (
    <div
      role="grid"
      aria-label="Mega board"
      data-moves={board.marks.length}
      className="relative grid aspect-square w-full touch-none grid-cols-3 gap-2 select-none phone-landscape:square-fit"
      onPointerDown={(e) => {
        if (open.length === 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        setPressed(under(e));
      }}
      onPointerMove={(e) => e.buttons > 0 && e.currentTarget.hasPointerCapture(e.pointerId) && setPressed(under(e))}
      onPointerUp={() => {
        if (aim !== null) onPlay(aim);
        setPressed(null);
      }}
      onPointerCancel={() => setPressed(null)}
    >
      {NINE.map((b) => {
        const won = board.won[b];
        const live = !board.end && won === null && (board.target === null || board.target === b);
        const zoomed = open.length > 0 && board.target === b;
        return (
          <motion.div
            key={b}
            data-slot="card"
            data-board={b}
            data-live={live || undefined}
            data-won={won ?? undefined}
            initial={false}
            animate={{ scale: zoomed ? 1.2 : 1 }}
            transition={{ type: "spring", bounce: 0.2, duration: 0.35 }}
            style={{ transformOrigin: `${(b % 3) * 50}% ${Math.floor(b / 3) * 50}%` }}
            className={cn(
              "relative grid grid-cols-3 gap-[3px] rounded-md bg-card p-1 transition-[opacity,box-shadow] duration-200",
              zoomed && "z-10 shadow-xl shadow-shade/50",
              live ? "ring-2 ring-primary" : won === null && !board.end && "opacity-60",
              sends === b && "opacity-100 ring-3 ring-foreground",
            )}
          >
            {NINE.map((square) => {
              const cell = b * 9 + square;
              const mark = byCell.get(cell);
              return (
                <span
                  key={square}
                  role="gridcell"
                  aria-label={`${squareName(square)}, ${squareName(b)} board`}
                  data-cell={cell}
                  data-mark={mark ? "XO"[mark.seat] : undefined}
                  className={cn(
                    "grid aspect-square place-items-center rounded-xs",
                    open.includes(cell) ? "bg-muted" : "bg-muted/40",
                    cell === last?.cell && "bg-foreground/20",
                    cell === aim && "bg-primary/40",
                  )}
                >
                  {mark && <MarkShape seat={mark.seat} drawn={mark.id >= firstNew} width={15} />}
                  {cell === aim && mySeat !== null && (
                    <span className="size-full opacity-60">
                      <MarkShape seat={mySeat} width={15} />
                    </span>
                  )}
                </span>
              );
            })}
            {won !== null && (
              <motion.span
                className="absolute inset-0 grid place-items-center rounded-md bg-card/85 p-1"
                initial={last && last.id >= firstNew && boardAt(last.cell) === b ? { opacity: 0, scale: 1.4 } : false}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ type: "spring", bounce: 0.35, duration: 0.45, delay: 0.2 }}
              >
                {won === "tied" ? (
                  <span className="font-display text-title text-muted-foreground" aria-label="Tied">
                    =
                  </span>
                ) : (
                  <MarkShape seat={won} />
                )}
              </motion.span>
            )}
          </motion.div>
        );
      })}
      {board.line && <Strike line={board.line} drawn={!!last && last.id >= firstNew} />}
    </div>
  );
}
