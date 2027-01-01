import { moveTime, toggle, type GameDef, type ModeDef } from "../modeKit";

export const TICTACTOE_GAME = {
  name: "Tic-Tac-Toe",
  path: "/tictactoe",
  reasons: {
    line: { label: "Three in a row", push: "three in a row", won: "with three in a row", onTheBoard: true },
    boards: { label: "Most boards", push: "most boards won", won: "on boards" },
    full: { label: "The board filled up", push: "the board filled up", onTheBoard: true },
    endless: { label: "60 moves without a line", push: "60 moves without a line" },
  },
} as const satisfies GameDef;

const vanish = toggle("vanish", "Oldest piece vanishes", { short: "Pieces stay", on: true });

export const TICTACTOE_MODES = {
  "tictactoe:classic": {
    game: "tictactoe",
    name: "Classic",
    title: "tic-tac-toe",
    kind: "async",
    players: 2,
    minPlayers: 2,
    board: "tictactoe",
    slug: "classic",
    blurb: "Three in a row, or nine boards at once.",
    wants: "a game of tic-tac-toe",
    settings: [toggle("mega", "Mega", { short: "Mega" }), { ...vanish, when: { key: "mega", is: [0] } }, moveTime(0)],
  },
} as const satisfies Record<`tictactoe:${string}`, ModeDef>;
