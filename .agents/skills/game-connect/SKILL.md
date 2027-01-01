---
name: game-connect
description: The Connect Four package's feature map, and what two-player board games share (duel.ts, DuelFrame). Use for any Connect Four work: its one async mode and settings (Pop Out, board size), the rules engine, aiming and dropping, falling discs and the winning four, popping, the result's timing, landscape, the link preview and the tests.
---

# Connect Four

Two players drop discs, four in a row wins. One async mode, `connect:classic`, at `/connect4`. Red goes first, and a rematch swaps who starts.

## Files

- `convex/connect/modes.ts`: settings `pop` (Pop Out, a toggle, off), `size` (7 is 7 × 6, 8 is 8 × 7, 9 is 9 × 7), `moveTime` (no limit by default).
- `convex/connect/engine.ts`: pure. `matches.state` is only `{ moves }`; `boardOf(state, rules)` works out the rest: `discs` (each keeps the number of the move that dropped it as its `id`, so the screen can animate the same disc after a pop), `turn`, `four`, `end`. `play` throws what the player should read.
- `convex/connect.ts`: `move({ id, seen, kind, col })`. `seen` is how many moves the phone saw, and a stale one is refused.
- `src/games/connect/`: `Board.tsx` (the SVG: `RackBack`, discs, `RackFace` with holes cut by a mask, so discs fall behind the face), `ConnectGame.tsx`, `palette.ts`, `art.tsx`, `rules.ts`, `summary.ts`.
- `og/games/connect.mjs`, `convex/connect/preview.ts`, `e2e/connect.spec.ts`.

## Rules

- Pop Out: instead of dropping, take one of your own discs out of the bottom row and everything above falls. If that lines up four for both, whoever popped wins. Without a drop or a pop left it's a draw, and so is the 200th move (`MOST_MOVES`), since pops can go round forever.

## The board

- Press and slide to aim: the column lights up, a ghost shows where it lands, the waiting disc follows. Letting go drops it. Sliding off it (48px above or below, 8px past a side) and letting go changes your mind. The last move is ringed; after a pop, the bottom of that column is.
- A disc is one circle with one gradient. Never ring it or stack circles: Shlok saw rings as extra discs.
- Discs fall with the time real falling takes (`fallSeconds`), bounce once, thud (`sfx("land")`) and shake the rack by how far they fell. Opening a game replays the last move. Reduced motion skips all of it.
- `Pop` in the dock (only with Pop Out on) marks the discs you can pop; it turns itself off after any move.
- No text on the board or dock beyond that button.

## What two-player board games share

- `convex/lib/duel.ts`: `duelHooks(colors, firstState)` (start, pushes, resign, timeout) and `playDuel(ctx, match, { state, by, end, push })`, which passes the turn or finishes.
- `src/components/game/DuelFrame.tsx`: the players, the menu, the result. It waits `celebrateMs` before the result when the ending is `onTheBoard`, then plays the win or lose sound, and eases the board smaller so Rematch is on screen. Someone who missed the end sees it play first (`missedTheEnd`).
- `src/components/game/useDuel.ts`: `seatsOf` (you're always at the bottom), `playAhead` (the optimistic move, through the same engine), `sayWhy`.
- Server tests for both games: `convex/lib/duel.test.ts`.

## Testing

`npx vitest run convex/connect convex/lib/duel.test.ts` and `npm run test:e2e -- connect.spec` (`SCREENS=1` for review shots). Start a game with `startDuel(phones, { mode, path }, settings)`, which returns the pages as `first` and `second` in turn order. The board has `data-moves`, `data-discs`, `data-popping`; columns are gridcells named "Column 1"; `[data-duel-seat=me][data-up]` means it's that phone's move, and a tap before that does nothing.
