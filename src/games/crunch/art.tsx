import { motion } from "motion/react";
import { Tiles } from "@/Tiles";

const BARS = [0.14, 0.2, 0.3, 0.46, 0.7, 1];

export function CrunchBanner() {
  return (
    <div className="flex h-[150px] items-center justify-center">
      <Tiles word="CRUNCH" states={["green", "green", "yellow", "green", "hit", "green"]} size="lg" flip label="Crunch" />
    </div>
  );
}

export function CrunchModeArt() {
  return (
    <span className="flex size-20 items-end gap-[5px] px-2 pb-3" aria-hidden="true">
      {BARS.map((h, i) => (
        <motion.span
          key={i}
          className="flex-1 origin-bottom rounded-xs"
          style={{ height: `${h * 100}%`, background: i === BARS.length - 2 ? "var(--tile-hit)" : "var(--tile-green)" }}
          initial={{ scaleY: 0 }}
          animate={{ scaleY: 1 }}
          transition={{ duration: 0.35, delay: 0.1 + i * 0.09 }}
        />
      ))}
    </span>
  );
}
