import { motion } from "motion/react";
import { SEAT_COLORS } from "../seats";

const COLORS = [SEAT_COLORS.red, SEAT_COLORS.blue];

export function MarkShape({ seat, drawn = false, width = 13 }: { seat: number; drawn?: boolean; width?: number }) {
  const stroke = {
    stroke: COLORS[seat],
    strokeWidth: width,
    strokeLinecap: "round" as const,
    fill: "none",
    initial: drawn ? { pathLength: 0, opacity: 0 } : false,
    animate: { pathLength: 1, opacity: 1 },
  };
  const second = drawn ? 0.14 : 0;
  return (
    <svg viewBox="0 0 100 100" className="block size-full" aria-hidden="true">
      {seat === 0 ? (
        <>
          <motion.path d="M24 24 L76 76" {...stroke} transition={{ duration: 0.16, opacity: { duration: 0.01 } }} />
          <motion.path
            d="M76 24 L24 76"
            {...stroke}
            transition={{ duration: 0.16, delay: second, opacity: { duration: 0.01, delay: second } }}
          />
        </>
      ) : (
        <motion.path d="M50 20 A30 30 0 1 1 49.9 20" {...stroke} transition={{ duration: 0.3, opacity: { duration: 0.01 } }} />
      )}
    </svg>
  );
}

const PAST_THE_END = 0.14;

export function Strike({ line, drawn }: { line: readonly number[]; drawn: boolean }) {
  const at = (i: number) => [(i % 3) * 100 + 50, Math.floor(i / 3) * 100 + 50];
  const [x1, y1] = at(line[0]);
  const [x2, y2] = at(line[2]);
  return (
    <svg viewBox="0 0 300 300" className="pointer-events-none absolute inset-0 z-20 size-full" aria-hidden="true" data-strike>
      <motion.line
        x1={x1 + (x1 - x2) * PAST_THE_END}
        y1={y1 + (y1 - y2) * PAST_THE_END}
        x2={x2 + (x2 - x1) * PAST_THE_END}
        y2={y2 + (y2 - y1) * PAST_THE_END}
        stroke="var(--foreground)"
        strokeWidth={9}
        strokeLinecap="round"
        initial={drawn ? { pathLength: 0, opacity: 0 } : false}
        animate={{ pathLength: 1, opacity: 1 }}
        transition={{ delay: 0.35, duration: 0.35, opacity: { delay: 0.35, duration: 0.01 } }}
      />
    </svg>
  );
}
