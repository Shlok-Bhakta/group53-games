import { motion } from "motion/react";
import { cn } from "@/lib/utils";

export function ToMove({ mine, className }: { mine: boolean; className?: string }) {
  if (!mine)
    return (
      <span className="pointer-events-none rounded-full bg-muted px-3 py-1.5 text-footnote font-semibold text-muted-foreground">
        To move
      </span>
    );
  return (
    <motion.span
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ type: "spring", bounce: 0.2, duration: 0.3 }}
      className={cn("pointer-events-none rounded-full bg-primary px-3.5 py-2 font-display text-callout text-primary-foreground", className)}
    >
      Your move
    </motion.span>
  );
}
