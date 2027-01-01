import { motion } from "motion/react";
import { cn } from "@/lib/utils";
import { MarkShape } from "./marks";

const SQUARES = [0, 1, null, 1, 0, null, null, 1, 0] as const;

function Grid({ className, gap }: { className: string; gap: string }) {
  return (
    <div className={cn("grid grid-cols-3", className, gap)}>
      {SQUARES.map((seat, i) => (
        <motion.span
          key={i}
          className="aspect-square rounded-md bg-card p-1"
          initial={{ opacity: 0, scale: 0.6 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ type: "spring", bounce: 0.3, duration: 0.4, delay: i * 0.05 }}
        >
          {seat !== null && <MarkShape seat={seat} drawn />}
        </motion.span>
      ))}
    </div>
  );
}

export const TicBanner = () => (
  <div className="flex justify-center" aria-label="Tic-Tac-Toe" role="img">
    <Grid className="w-40" gap="gap-1.5" />
  </div>
);
export const TicModeArt = () => <Grid className="w-20" gap="gap-1" />;
