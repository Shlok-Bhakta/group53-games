import type { ModeKey, Settings } from "../../../convex/modes";

export const connectRulesText = (_mode: ModeKey, s: Settings): string[] => [
  "Slide along the board to aim, let go to drop. Slide off the board to change your mind.",
  "Four of yours in a row wins: across, up or diagonal.",
  ...(s.pop
    ? [
        "Instead of dropping, you can pop one of your own discs out of the bottom row. Everything above it falls.",
        "If a pop lines up four for both of you, whoever popped wins.",
      ]
    : []),
  ...(s.moveTime ? [`Take longer than ${s.moveTime / 24 === 1 ? "a day" : `${s.moveTime / 24} days`} over a move and you lose.`] : []),
];
