import { motion } from "motion/react";
import type { ModeKey } from "../../../convex/modes";
import card from "./art/card.webp";
import live from "./art/live.webp";
import marathon from "./art/marathon.webp";
import turns from "./art/turns.webp";

const PIXELS = "aspect-[13/7] w-full rounded-md [image-rendering:pixelated]";

export function Golf3DBanner() {
  return (
    <motion.img
      src={card}
      alt="A ball beside the cup in 3D"
      draggable={false}
      initial={{ opacity: 0, rotateX: 70, scale: 0.9 }}
      animate={{ opacity: 1, rotateX: 0, scale: 1 }}
      transition={{ type: "spring", bounce: 0.2, duration: 0.8 }}
      className={PIXELS}
    />
  );
}

const ART: Record<string, { src: string; alt: string }> = {
  "golf3d:turns": { src: turns, alt: "A hole on an island in 3D" },
  "golf3d:marathon": { src: marathon, alt: "A long course across the ice in 3D" },
  "golf3d:live": { src: live, alt: "An arcade hole in 3D" },
};

export function Golf3DModeArt({ mode }: { mode: ModeKey }) {
  const { src, alt } = ART[mode];
  return <img src={src} alt={alt} draggable={false} className={PIXELS} />;
}
