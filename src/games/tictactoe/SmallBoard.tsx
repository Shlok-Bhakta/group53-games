import { AnimatePresence, motion } from "motion/react";
import { squareName, type SmallBoard as Position } from "../../../convex/tictactoe/engine";
import { Button } from "@/components/ui/button";
import { MarkShape, Strike } from "./marks";

export function SmallBoard({
  board,
  myTurn,
  firstNew,
  onPlay,
}: {
  board: Position;
  myTurn: boolean;
  firstNew: number;
  onPlay: (cell: number) => void;
}) {
  return (
    <div role="group" aria-label="Board" className="relative grid aspect-square w-full grid-cols-3 gap-2 phone-landscape:square-fit">
      {Array.from({ length: 9 }, (_, cell) => {
        const mark = board.marks.find((m) => m.cell === cell);
        return (
          <Button
            key={cell}
            variant="card"
            size="piece"
            aria-label={squareName(cell)}
            data-mark={mark ? "XO"[mark.seat] : undefined}
            disabled={!myTurn || !!mark}
            className="relative aspect-square h-full rounded-lg disabled:opacity-100"
            onClick={() => onPlay(cell)}
          >
            <AnimatePresence initial={false}>
              {mark && (
                <motion.span
                  key={mark.id}
                  className="absolute inset-2"
                  initial={false}
                  animate={{ opacity: mark.id === board.fading ? 0.3 : 1 }}
                  exit={{ opacity: 0, scale: 0.6 }}
                  transition={{ duration: 0.25 }}
                >
                  <MarkShape seat={mark.seat} drawn={mark.id >= firstNew} />
                </motion.span>
              )}
            </AnimatePresence>
          </Button>
        );
      })}
      {board.line && <Strike line={board.line} drawn={board.marks.at(-1)!.id >= firstNew} />}
    </div>
  );
}
