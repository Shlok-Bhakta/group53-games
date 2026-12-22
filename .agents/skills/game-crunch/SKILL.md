---
name: game-crunch
description: The Crunch package's feature map. Use for any Crunch work: its one async mode and settings, the idle economy (hires, upgrades, coffee taps, perks, the Rust rewrite, All-Nighters), sprints and the minutes budget, ops and their price curve, what's secret and what's public, sprints closing, the deadline and the intern, pushes and reminders, the bots and the balance sims, the screen and its local prediction, the link preview and the tests.
---

# Crunch

**Retired** (`retired: true` on `CRUNCH_GAME`, see Retiring a game in AGENTS.md): no new games, no rematches, folded under Retired on Games and left out of Crew's ratings. Why, from the one real game and the bots (December 2026): the ringed best buy plays the sprint for you, a sprint is about 12 seconds of Run, the last two sprints are about 91% of a score, and a raider loses every game to three builders, so the ops nobody needed went unused (3 of 15 chances) and the intern covered 4 of 18 sprints. Bringing it back means a redesign, not a retune. Tests open lobbies with `testing:openLobbyAs`.

AGENTS.md is the overview and the `framework` skill covers matches, secrets, pushes and the harness; the `ui` skill covers `GameFrame`, sheets and landscape. Crunch is our own idle game, made PvP: everyone runs a startup, the score is lines of code written, and you spend minutes on ops against whoever's ahead. One async mode, `crunch:classic` (2 to 8, `minPlayers` 2 so the host taps Start).

The rule everything else follows from: **nothing may favour whoever has the most free time.** An ordinary idle game pays whoever checks in most (they reinvest sooner and it compounds). Here nothing is earned on the wall clock. The game is a fixed number of sprints, every sprint hands every player the same minutes, and you burn them whenever you open the app, as fast as you like. Checking in ten times gets you exactly what one sitting does. Everyone's sprint is hidden until they ship and ops land all at once when the sprint closes, so there's nothing to gain by playing last either.

## Settings

In `convex/crunch/modes.ts`, read by `rulesOf` in `convex/crunch.ts`: `sprints` (6, 8, 10; default 8), `sprintTime` Time per sprint (no limit, 12h, 1 day, 2 days; default 1 day), `ops` (on/off). Endings: `sprints` (the last sprint closed), `resign` / `last_player`.

## File map

- `convex/crunch.ts`: `act` (`{ id, sprint, seq, actions }`: a batch of engine actions; `seq` is how many actions the server had applied for this player when the phone made them, and a stale one is refused), `board` (my desk, and everyone else's once I've shipped), internal `deadline` and `remind`, `crunchHooks`, and `actAs` / `rulesOf` / `REMIND_MS` for tests. Never rename these.
- `convex/crunch/engine.ts`: pure rules. `newGame`, `act`, `shipped`, `closeSprint`, `leave`, `standings`, `waitingOn`, `sprintDone`, `lastSprint`, `opsOpen`, `rateOf`, `genRate`, `genCost`, `tapPower`, `coffeePerSprint`, `openUpgrades`, `offers`, `bestOffer`, `worthIt`, `minutesAhead`, `minutesFor`, `nightCost`, `rustAt`, `canRewrite`, `standing`, `opCost`, `cantOp`, `pushTake`, `watched`, and the tables `GENS`, `UPGRADES`, `PERKS`, `OPS`.
- `convex/crunch/bot.ts`: `plan` and `playSprint` (a whole sprint as a list of actions, by `Style`), `STYLES` (`builder`, `raider`, `casual`, `intern`) and `spend`. Used by the deadline (the intern), the sims and the test helper.
- `convex/crunch/text.ts`: `short` (1.23K, 4.5M: the one number format, shared with the screen), `clock` (minutes as `6h 12m`), `opLine`, `placeOf`, `sprintPush`.
- `convex/crunch/preview.ts`: the link preview, public numbers only.
- `src/games/crunch/`: `CrunchGame.tsx` (the screen, and the shared menu's scores, "Sprints so far" as a `MenuLog` and Resign through `InMenu`; `WhileOpen` sits in the scores slot, so opening the menu stops the clock), `useDesk.ts` (local prediction and the send queue), `OpsSheet.tsx`, `parts.tsx` (`Count`, `KeyCap`, `DayBar`, `Tile`, `Mins`, icons), `brief.ts` (the short wording for perks, ops and boosts), `art.tsx`, `rules.ts`, `summary.ts`.
- `og/games/crunch.mjs` (colours under `CRUNCH` in `og/palette.mjs`).

## Rules and invariants

- **Sprints and minutes.** A sprint gives `SPRINT_MIN` (480) minutes. `run` spends minutes for `rateOf(desk)` lines each; nothing else earns on a clock. Score is `Desk.shipped`: every line ever written, so spending never lowers it. `Desk.bank` is what's left to spend.
- **Hires** (`GENS`, eight tiers from Rubber Duck to Dyson Sphere) cost `GROWTH` (1.15) more each. **Upgrades** (`UPGRADES`): three doublers per tier (needing 1, 10, 25 owned), three tap doublers, two coffee ones, three +15% ones. `offers(desk)` lists everything with its cost, lines a minute gained and minutes until affordable; `bestOffer` is the fastest payback that still pays for itself before the game ends (`worthIt`), which is what the screen's ringed tile and the bots use.
- **Coffee.** `COFFEE` (40) taps a sprint, each worth `tapPower` (a line plus a quarter minute of production, doubled per tap upgrade). A budget, not a rate, so an autoclicker gets nothing extra.
- **Perks.** Each sprint `pickPerks` draws `PERKS_OFFERED` (3) of the eight, the same for everyone; a player picks one, once.
- **The rewrite.** Once a game, `REWRITE_MIN` (240) minutes for a permanent `rustAt(sprint)` multiplier (3% per sprint waited). The sims put the best sprint in the middle of the game; never rewriting costs about a third of your score, and rewriting in the last sprint loses.
- **All-Nighter.** `NIGHT_MIN` (30) more minutes for `nightCost` lines (a tenth of last sprint's lines, doubling each time in a sprint). It's what late-game lines are for, and how a rich leader buys minutes to defend.
- **Ops cost minutes, never lines** (`OPS`, `opCost`), so their price tracks your economy by itself. One attack a sprint (`MAX_OPS`) plus two firewalls (`MAX_WALLS`); closed in sprint 1; only Force Push in the last sprint. The price is the base times `standing`: `(my score / their score / STANDING_PAR) ^ STANDING_POWER`, clamped to `CHEAPEST`..`DEAREST`. So the base price is what you pay at 80% of their score, level costs about 2.4 times that, and well behind costs 0.4.
- **Closing** (`closeSprint`): anyone not shipped is shipped. For each target, ops arrive from the highest-ranked attacker down and firewalls (and the VPN perk) stop the first ones, so the trailing players' ops are the ones that land. Force Push takes `PUSH_GAP` (half) of however much more than the attacker the target wrote that sprint, nothing if they wrote less, and costs the target only `PUSH_LOSS` (half) of what's taken, capped at `PUSH_CAP` of their sprint. Merge Conflict slows the next sprint (`CONFLICT_SLOW`, capped at `SLOW_CAP`). Meeting Invite moves `MEETING_MIN` minutes of next sprint (capped at `MEETING_CAP`). Poach moves `POACH_SHARE` of the top team, at least one (capped at `POACH_CAP`). Several of the same op on one target share its cap.
- **What's secret.** Each player's `Desk` is their secret. `matches.state` (`CrunchState`) only changes when someone ships (their `done`) and when a sprint closes (scores, rates, teams, the round's ops in `history`). `board` returns my desk, and `watched` views of the others only once I've shipped (or the game's over), never their ops. Someone who resigned never gets them: a sprint closing marks their desk done too, and that must not read as having shipped. It also returns `started` per seat, the one thing anyone learns early.
- **Winning** (`standings`): most lines; equal scores share a place; anyone out is last. Leaving makes you `out`; under two left ends it.

## Why the numbers are what they are

Balanced with bot tournaments (`plan` with different `Style`s, hundreds of seeded games each) and two tables of Haiku agents, each handed a personality and, for the "at work" ones, 12 actions a sprint. What they settled:

- Sabotage that's cheap at parity erases skill: with the first price curve a sloppy builder finished level with a sharp one. Hence the steep curve (cheap only when clearly behind) and one attack a sprint. With those, the better builder of four wins about 40% and the weakest still climbs from about 60% to 75% of the leader.
- Pure harm drags the leader under second place and the lead just rotates. Hence Force Push is positive-sum (the thief gains twice what the victim loses) and scaled to the gap, and Merge Conflict is small.
- A rewrite that resets your team is a knife edge (either mandatory at 100x or a trap), so it costs minutes instead and keeps everything.
- The capped players finished first and second at one table and said the cap never bound; the constraint that matters is minutes, which everyone has the same.
- Nobody bought All-Nighters at a quarter of a sprint's lines; a tenth.

Change a constant and rerun `npx vitest run convex/crunch/sim.test.ts`: it guards the coarse results.

## Deadline, pushes and reminders

`s.deadline` is set from `sprintTime` when a sprint opens. `crunch:deadline` (scheduled then) closes the sprint with `force`: each absent player's sprint is played from wherever they left it by `STYLES.intern` (no perk, no ops, no rewrite, a sloppy shopper), and they're listed in `Round.covered`. Crunch leaves `turn` unset and keeps `matches.waitingOn`, so it runs its own reminders: `crunch:remind` pushes everyone still owed every 6 hours twice, then every 12. Pushes: "Crunch is on" at the start; at each close every live player gets "Sprint N is up" with whatever hit them or they landed, and their place; the last one out of 3+ gets "Everyone's waiting on you".

## The screen

`GameFrame`, not fullscreen. The screen shows two currencies and keeps them apart by glyph: a bare number is lines, an hourglass (`Mins` in `parts.tsx`) is minutes, on the bar, on prices and on ops alike. Portrait, top to bottom:

- **Players** (`data-seat`, `data-score`, `data-status` of `idle`, `working`, `shipped` or `out`, `data-shipped`): avatars ranked by score with the lines under each, a check or a code badge for shipped and at it, and your own tinted. Your number is live; the others' are last sprint's until you ship, then live too.
- **The sprint line**: `Sprint N/M` and, when sprints have a deadline, an alarm with the wall time it closes. Never hours-left, which read as game minutes.
- **The hero** (while playing): the bank as the big number, because it's the one you spend, lines a minute under it, and the key (`role=button` "Crunch", `data-coffee`, coffee left as its corner badge). Your score lives in your players chip.
- **The minutes bar** (`DayBar`): Run / Pause (`data-run`) on its left end, the minutes left inside it, and icon chips on its right for the perk, the Rust multiplier, a conflict and lined-up ops. Any change in minutes that Run didn't cause floats off it as `−32m` or `+30m`, which is how a player learns that buying early spends minutes.
- **The shop** (one scroller, no tabs): the perk pick until one's chosen (three cards, `data-perk`, with last sprint's ops above them as `data-incoming`), then **Hire** tiles (icon, name, `×owned`, price; what you own, what you could reach this sprint, and the next two tiers) and **Boosts** tiles (icon, effect, name, price: the rewrite, the All-Nighter, then the cheapest open upgrade of each kind, since a dearer one with the same effect is never the better buy). A tile shows lines when you can pay now, an hourglass and the wait when tapping it would run the clock, and goes dim with its line price when it's out of reach this sprint. `data-offer`, `data-wait`, `data-cost`; the fastest payback is ringed and carries `data-best`.
- **The dock**: Ops (a lock until sprint 2, a count once something's lined up) and Ship (`data-ship`), which stays the quiet colour until you're out of minutes or nothing in reach pays for itself (`data-ready`), then fills. It confirms and says what you're leaving unspent.

Once shipped, the hero, bar and shop give way to the live table (`data-watch`, rows `data-watch-seat` with `data-made`) and the dock says who it's waiting on. The root (`data-crunch`) exposes `data-sprint`, `data-left`, `data-bank`, `data-shipped`, `data-done`, `data-unsent` and `data-running`. Landscape: players, hero and bar on the left, the shop in the side column.

The Ops sheet: the minutes bar pinned on top, a row of targets (an arrow down on anyone cheap to hit, up on anyone dear), the attacks as a two-by-two of toggles (`data-op`, `data-cost`; tap again to cancel, and the target locks while one is lined up) and the firewall row with a slot for each you can raise. `data-ops` on the pinned block counts what's lined up. The short wording on perk cards and op tiles is in `brief.ts`, built from the engine's constants; the full sentences stay in the engine for labels and How to play.

Motion answers taps and nothing loops: the key sinks, rings and throws `+N` while the bank bumps; a tile's icon and count pop when you buy, the price drops off the bank and the rate bumps; perk cards deal in; Ship launches a rocket up the screen; a sprint that closes with a hit on you shakes the screen and flips red HIT tiles. Haptics on the key where the phone has them.

`useDesk` keeps the screen instant: every tap is applied locally with the same engine, queued with the `seq` it was made at, and sent in batches (at most one flight at a time, about four a second while the clock runs, a ship at once). Neighbouring runs, taps and buys of the same hire merge into one action before they're sent. A refused batch drops the queue and the screen snaps back to the server's desk. So does the server's desk moving past an action this phone hasn't sent yet (the same player on a second phone): the rest of the queue was built on a desk that no longer exists. That check runs wherever the queue is read or rebuilt (a new action, a send, the effect after a render), because a Run tick or a send timer can fire between the server's update and the effect. Only single taps merge; a run-then-buy keeps its own run, because adding two runs together rounds differently from running them one after the other and can leave a buy a hair short. Leaving the screen mid-flight still sends what's queued, each batch from the seq the last one landed on. Run stops when the page is hidden, a sheet, a confirm or the game menu opens (a `WhileOpen` inside `<InMenu>`, which only mounts while the menu is open), the clock hits zero or the sprint changes; the two confirms are keyed by sprint so one left open over a deadline can't act on the next sprint.

Sounds: pick on a tap, chips on a buy, play on a perk, place/recall on lining up or cancelling an op, bingo on the rewrite, land on shipping, knock when someone else ships, turn on a new sprint (slam if something hit you), win/lose.

## Driving it in tests

- Unit: `engine.test.ts` builds tables with `newGame` and a seeded rng; `sim.test.ts` plays whole games with the bots; `server.test.ts` opens with `testing:openLobbyAs`, then `matches.join` and `startGame`.
- `testing:crunchActAs({ id, userId, actions })` (a batch for someone, at their current `seq`), `crunchDesk({ id, userId })`, `crunchBots({ id, userIds, style? })` (a bot plays the current sprint for each, `raider` by default; the sprint closes when the last ships).
- e2e (`e2e/crunch.spec.ts`): `testing:openLobbyAs` (the mode page can't open one while it's retired) and `fillLobby`; wait on `data-unsent="0"` before asking the server what it has. `SCREENS=1 npm run test:e2e -- crunch` writes `e2e/.state/screens/crunch-*.png`.

## Playtesting the rules with agents

`bun e2e/playtest-crunch.ts` is the game at a command line: the pure engine and a JSON file under `e2e/.state`, no browser and no backend, so a table of cheap agents (Haiku) can play a whole game in about four minutes. `new --players Ada,Linus,Grace,Ken --budgets 0,12,0,12 --sprints 8` deals a table (a budget caps that player's commands per sprint, standing in for someone with two minutes on their phone); each agent then loops `look --as Name`, `do "perk flow; until intern; tap; op push Linus; ship" --as Name` and `wait --as Name` until it prints GAME OVER; `status` shows every desk and every refused command. A sprint closes when all have shipped or `DEADLINE_MIN` (7) real minutes after it opened, so one stuck agent can't hang the table. Give each agent a personality (a min-maxer with all day, someone at work, a chaos gremlin, a casual who won't do maths) and ask what was tense, what was obvious, what was confusing and what felt unfair. Run a table after any change to prices or effects: the bots find broken numbers, the agents find rules nobody can read.

## Gotchas

- `CrunchState`, `Player`, `Round`, `Landed`, `Desk` and `Op` are stored: never rename their fields; new ones optional (`Desk.nights`, `Round.covered` already are). `GENS` order and every `key` in `GENS`, `UPGRADES`, `PERKS` and `OPS` are stored too.
- `Desk.seq` never resets, so a queued action from the last sprint can't apply to this one; the queue also carries its sprint.
- Every `act` rewrites one small secret row and nothing else; the match row is only rewritten on a ship or a close. A sprint is about 40 to 100 small writes a player.
- `rateOf` is derived, never stored; `Player.rate` in the public state is a snapshot from the last close.

## Tests

- `npx vitest run convex/crunch`.
- `npm run test:e2e -- crunch`: the retired card and page, two phones through two sprints with an op landing, resigning from the menu, a whole game to the result, landscape, screenshots.
- `node e2e/og-preview.mjs` renders `e2e/.state/og-crunch-match.png`.
