import type { ModeKey, Settings } from "../../../convex/modes";

export const ticRulesText = (_mode: ModeKey, s: Settings): string[] => [
  ...(s.mega
    ? [
        "Nine boards make one big board. Win a small board to claim its square, and three claimed squares in a row wins.",
        "The square you pick decides which board they play in next: top left sends them to the top left board.",
        "If that board is finished, they can play in any open one.",
        "If every board fills up with no line, whoever won more boards wins.",
      ]
    : [
        "Three in a row wins.",
        ...(s.vanish ? ["You only keep three pieces. Once six are down, each new one removes the oldest, which fades first."] : []),
      ]),
  ...(s.moveTime ? [`Take longer than ${s.moveTime / 24 === 1 ? "a day" : `${s.moveTime / 24} days`} over a move and you lose.`] : []),
];
