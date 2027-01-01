---
name: game-tictactoe
description: The Tic-Tac-Toe package's feature map. Use for any Tic-Tac-Toe work: its one async mode, the Mega switch (nine boards at once) and vanishing pieces, the rules engine, the small and Mega boards, the link preview and the tests.
---

# Tic-Tac-Toe

One game, one mode (`tictactoe:classic`), one rating. Mega is a switch, not a mode: Shlok wanted one entry. Two players, async. X goes first, and a rematch swaps who starts.

It's built on what two-player board games share (`duel.ts`, `DuelFrame`, `useDuel.ts`): read that section of the `game-connect` skill first.

## Files

- `convex/tictactoe/modes.ts`: settings `mega` (a toggle, off), `vanish` ("Oldest piece vanishes", a toggle, on, hidden when Mega is on because it means nothing there), `moveTime` (no limit by default).
- `convex/tictactoe/engine.ts`: pure. `matches.state` is only `{ moves }`, each a cell: 0 to 8, or in Mega `board * 9 + square`. `smallBoard`, `megaBoard`, `openCells`, `endOf`, `play`.
- `convex/tictactoe.ts`: `move({ id, seen, cell })`; a stale `seen` is refused.
- `src/games/tictactoe/`: `TicGame.tsx`, `SmallBoard.tsx`, `MegaBoard.tsx`, `marks.tsx` (the X and O, drawn as strokes), `art.tsx`, `rules.ts`, `summary.ts`.
- `og/games/tictactoe.mjs`, `convex/tictactoe/preview.ts`, `e2e/tictactoe.spec.ts`.

## Rules

- **Vanishing**: each player keeps three pieces. Once both have three, your next move takes your oldest, which shows faded on your turn. Its square is still taken while you choose. Without it, perfect play always draws; with it, 60 moves (`MOST_MOVES`) is a draw.
- **Mega**: the square you pick is the board they play on next. Sent to a finished board, they play anywhere open. Three boards in a row wins. If every board finishes without a line, most boards wins, and equal is a draw.

## The boards

- The small board is nine buttons named by `squareName` ("Top left"), with `data-mark`. Mega is a grid of 81 cells (`data-cell`), smaller than 44px, so the board you're sent to grows while it's your turn, and you press and slide to aim: the cell lights up, so does the board it would send them to, and letting go plays it. Boards you can play on have `data-live`.
- The line through a win is `data-strike`.

## Testing

`npx vitest run convex/tictactoe convex/lib/duel.test.ts` and `npm run test:e2e -- tictactoe.spec` (`SCREENS=1` for review shots). `startDuel(phones, GAME, { mega: 1 })` opens Mega. The Mega test plays the shortest win the engine finds at random.
