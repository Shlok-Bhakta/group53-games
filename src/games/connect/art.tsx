import { useId } from "react";
import { motion } from "motion/react";
import { DiscShape, RackBack, RackFace, rackBox } from "./Board";

const COLUMNS = 7;
const ROWS = 4;
const DROPS = [3, 2, 3, 4, 2, 4, 4, 5, 5, 1];

function Rack({ w, h, drops, delay }: { w: number; h: number; drops: readonly number[]; delay: number }) {
  const mask = useId();
  const { width, height } = rackBox(w, h);
  const discs = drops.map((col, i) => ({ col, seat: i % 2, row: drops.slice(0, i).filter((c) => c === col).length }));
  return (
    <svg viewBox={`0 60 ${width} ${height - 60}`} className="block size-full overflow-visible" aria-hidden="true">
      <RackBack w={w} h={h} />
      {discs.map(({ col, seat, row }, i) => (
        <motion.g
          key={i}
          initial={{ x: 68 + col * 100, y: 50, opacity: 0 }}
          animate={{ y: 168 + (h - 1 - row) * 100, opacity: 1 }}
          transition={{ type: "spring", bounce: 0.3, duration: 0.45, delay: i * delay, opacity: { duration: 0.01, delay: i * delay } }}
        >
          <DiscShape seat={seat} />
        </motion.g>
      ))}
      <RackFace w={w} h={h} mask={mask} />
    </svg>
  );
}

export function ConnectBanner() {
  return (
    <div className="mx-auto w-full max-w-[270px]" aria-label="Connect Four" role="img">
      <Rack w={COLUMNS} h={ROWS} drops={DROPS} delay={0.08} />
    </div>
  );
}

export function ConnectModeArt() {
  return (
    <span className="block size-20">
      <Rack w={3} h={3} drops={[1, 0, 1, 2, 0]} delay={0.1} />
    </span>
  );
}
