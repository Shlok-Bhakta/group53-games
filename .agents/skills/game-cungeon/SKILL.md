---
name: game-cungeon
description: The Cungeon Drawler package's feature map. Use for any Cungeon work: the shared hub cave and its floors, the generator (rooms, corridors, spawns, shafts), walking and the danger-aware planner, dice combat and overkill, running, chests and boons, gold piles and knockouts, banking at the stairs, kill steals and pushes, the three.js pixel-art scene (lights, god rays, mist, fog of war, models, labels), the screen and its HUD, and the tests.
---

# Cungeon Drawler

A dice dungeon crawler in one shared cave. Everyone walks the same floor at once, rolls dice at monsters, opens chests for boons, and banks their gold by reaching the stairs. Not in `GAMES`: no lobbies, matches or ratings, a plain `GameCard` at `/cungeon` like Stonks. This is the playground prototype: one hub floor, unlimited moves, real time. The planned game (turn limits, async floors, keys and locked doors, safe rooms by the stairs, harder floors) builds on it.

## Files

- `convex/cungeon/engine.ts`: pure and deterministic, shared with phones. `buildFloor(seed)` (4x4 grid of 11-tile cells, rough ellipse rooms, a random spanning tree plus 3 extra links as straight corridors, a flood fill so everything connects; camp in a corner, stairs in the deepest room guarded by a troll, 4 treasure rooms, 2 quiet rooms, spawns placed off the corridor lines, `shafts` for the rooms a sun shaft falls into). `plan(f, from, to, blockers, foes)`: Dijkstra where tiles next to a monster cost 40, a target next to a blocker ends beside it, and the walk stops at the first danger tile (`engaged`). The kit: `START_DICE`, `START_HP`, `DIE_STEPS`, `MAX_DICE`, `BOONS`, `applyBoon`, `offerBoons`, `rollDice` (luck rerolls 1s), `overkill` (triangular: a 10 difference hits for 4), `clash`, `ESCAPE_ON`, `lootOf`, `withGreed`, `chestGold`.
- `convex/cungeon/schema.ts`: `cungeonFloors` (the hub, by `key`), `cungeonEnemies`, `cungeonChests`, `cungeonPiles` (dropped gold), `cungeonPlayers` (position, last walk as a flat `path`, `moves`, the kit, `gold` carried, `banked`, `best`, rooms `seen`, `fighting`, `offer`), `cungeonEvents` (insert only: rolls, kills, chests, loot, knockouts, escapes, flees, boons).
- `convex/cungeon.ts`: `view` (the floor, monsters, chests, piles, everyone, the last 16 events), `enter`, `move({x,y})`, `fight`, `run`, `pick({boon})`, `newFloor({n})` (idempotent on `n`). A kill pushes anyone else who was fighting that monster ("stole your kill"). Floors are cached per seed in the module.
- `src/games/cungeon/scene.ts`: `CungeonScene`, the three.js renderer. `palette.ts`: `STYLES` (jungle, sunlit, crystal; the floor number picks one in turn), `THINGS`, `GRADIENTS`. `Cungeon.tsx`: the screen. `rules.ts`, `CungeonBanner.tsx`.
- `e2e/cungeon.spec.ts`, `e2e/cungeon-screens.spec.ts`.

## The look

Orthographic low-poly in a low-res target (about 160 art pixels across, integer-scaled to the phone, `image-rendering: pixelated`), toon materials with a 3-step ramp, depth-edge ink outlines and a fog-of-war mask in the post pass. Torches and the fire light in 5 bands, dithered only at band edges; spotlights in 3 bands. Each shaft is a god ray: crossed ribbons along one sun direction (`SUN_DIR`, which also aims the sun light, chosen across the camera's view so beams stretch on screen), dithered alpha, dust motes inside the beam, and a pool of three spotlights (`SHAFT_LIGHTS`) moved each frame to the shafts nearest the camera, lighting the floor where each lands. The light count stays small and fixed: one light per shaft, or lights inside room groups that switch on as rooms are revealed, would bloat or recompile every shader. Torches share their light when players bunch up, and the post pass has a highlight shoulder, so a crowd under a shaft never clips to white. Ground mist follows walkers. Labels (avatars, HP bars, floating numbers) are DOM in an overlay, placed each frame from `data-follow` or `data-wx/wy/wh`.

Startup: `setFloor` builds everything, then `compileAsync` compiles the 27 or so programs (in parallel where the browser supports it) before the loop starts and `onReady` fires (`data-booted`). On SwiftShader that compile blocks the page for seconds, so e2e waits up to `BOOT_MS` for the cave to boot. The loop draws at most 30 frames a second.

Walking and the camera use real frame time (capped at 0.5s, stepping through several tiles in one frame if needed); effects use a 0.05s clamp. A slow renderer still finishes a walk on time.

## Testing

`window.__cungeon` (`moveTo`, `floor`, `enemies`) drives the cave without tapping the canvas. The stage exposes `data-x`, `data-y`, `data-hp`, `data-gold`, `data-fighting`, `data-gl`; each player label has `data-at`. Headless Chromium has WebGL2, so e2e renders the real scene. `canDrawGl` falls back to a message when a phone has no WebGL2.
