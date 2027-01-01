import { moveTime, toggle, type GameDef, type ModeDef } from "../modeKit";

export const CONNECT_GAME = {
  name: "Connect Four",
  path: "/connect4",
  reasons: {
    four: { label: "Four in a row", push: "four in a row", won: "with four in a row", onTheBoard: true },
    full: { label: "The board filled up", push: "the board filled up", onTheBoard: true },
    endless: { label: "200 moves without a four", push: "200 moves without a four" },
  },
} as const satisfies GameDef;

export const CONNECT_MODES = {
  "connect:classic": {
    game: "connect",
    name: "Classic",
    title: "Connect Four",
    kind: "async",
    players: 2,
    minPlayers: 2,
    board: "connect",
    slug: "classic",
    blurb: "Drop discs, line up four.",
    wants: "a game of Connect Four",
    settings: [
      toggle("pop", "Pop Out", { short: "Pop Out" }),
      {
        key: "size",
        label: "Board",
        short: "{} board",
        options: [
          { value: 7, label: "7 × 6" },
          { value: 8, label: "8 × 7" },
          { value: 9, label: "9 × 7" },
        ],
        default: 7,
      },
      moveTime(0),
    ],
  },
} as const satisfies Record<`connect:${string}`, ModeDef>;
