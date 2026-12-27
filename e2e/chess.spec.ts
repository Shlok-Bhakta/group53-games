import type { Page } from "@playwright/test";
import { anyApi } from "convex/server";
import {
  admin,
  createPlayer,
  expect,
  getMatch,
  holdsStill,
  matchIdOf,
  onScreen,
  ready,
  realtimePair,
  resign,
  settled,
  test,
  type Phones,
} from "./fixtures";
import { LANDSCAPE, SAFE_LANDSCAPE, expectFitsScreen, rotate, simulateSafeAreas } from "./landscape";

const rtCommands = (id: string) => admin().query(anyApi.testing.rtCommands, { id });

async function tapMove(page: Page, from: string, to: string) {
  await page.locator(`[data-square=${from}]`).click();
  await page.locator(`[data-square=${to}]`).click();
}

async function classicTurn(page: Page) {
  await expect(
    onScreen(page).locator("span:not(a *)", { hasText: /^Your move$/ }),
    "the chip under the board, not one on a game in a list sliding out behind it",
  ).toBeVisible();
}

async function classicMove(page: Page, from: string, to: string) {
  await classicTurn(page);
  await tapMove(page, from, to);
  await page.getByRole("button", { name: /^Confirm/ }).click();
}

function piecesOn(page: Page, piece: string, square: string) {
  return page.evaluate(
    ([piece, square]) => {
      const sq = document.querySelector(`[data-square="${square}"]`)!.getBoundingClientRect();
      return [...document.querySelectorAll(`[data-piece="${piece}"]`)]
        .filter((el) => {
          const b = el.getBoundingClientRect();
          return Math.abs(b.x - sq.x) < 2 && Math.abs(b.y - sq.y) < 2;
        })
        .map((el) => el.getAttribute("data-status") ?? "here");
    },
    [piece, square] as const,
  );
}
const pieceOn = async (page: Page, piece: string, square: string) => (await piecesOn(page, piece, square)).length > 0;
const restsOn = async (page: Page, piece: string, square: string) => (await piecesOn(page, piece, square)).some((s) => s !== "moving");
const readyOn = async (page: Page, piece: string, square: string) => (await piecesOn(page, piece, square)).includes("ready");

function currentMoveCut(page: Page) {
  return page.getByLabel("Moves", { exact: true }).evaluate((list) => {
    const line = list.getBoundingClientRect();
    const move = list.querySelector("[aria-current=step] > span")!.getBoundingClientRect();
    const FADED_EDGE = 16;
    return Math.round(Math.max(0, line.left + FADED_EDGE - move.left, move.right - (line.right - FADED_EDGE)));
  });
}

async function startClassic(phones: Phones) {
  const [shlok, chris] = await Promise.all([createPlayer("Shlok"), createPlayer("Chris")]);
  const [a, b] = await Promise.all([phones.open({ player: shlok, push: "on" }), phones.open({ player: chris, push: "on" })]);

  await a.goto("/chess/mode/classic");
  await a.getByRole("button", { name: "Find a game" }).click();
  await expect(a.getByRole("heading", { name: "Looking for an opponent" })).toBeVisible();
  const id = matchIdOf(a);

  await b.goto("/chess/mode/classic");
  await expect(b.getByRole("region", { name: "Open seats" })).toContainText("Shlok");
  await b.getByRole("button", { name: "Join a game" }).click();
  await expect(b.getByRole("grid", { name: "Classic chess board" })).toBeVisible();
  await expect(a.getByRole("grid", { name: "Classic chess board" })).toBeVisible();

  const m = await getMatch(id);
  const aWhite = m.players.find((p: { color: string }) => p.color === "w").userId === shlok.userId;
  const [white, black] = aWhite ? [a, b] : [b, a];
  const [whitePlayer, blackPlayer] = aWhite ? [shlok, chris] : [chris, shlok];
  return { id, white, black, whitePlayer, blackPlayer };
}

test.describe("chess", () => {
  test("game links stay locked until notifications are on", async ({ phones }) => {
    const me = await createPlayer("Shlok");
    const chris = await createPlayer("Chris");
    const id = await admin().action(anyApi.testing.startMatch, { mode: "chess:classic", a: me.userId, b: chris.userId });
    const page = await phones.open({ player: me });
    await page.goto(`/chess/${id}`);
    await expect(page.getByText("Turn on notifications to play")).toBeVisible();
    await expect(page.getByRole("grid")).toHaveCount(0);
  });

  test("classic: find a game, play moves live on both phones, resign, and see the leaderboard", async ({ phones }) => {
    test.setTimeout(60_000);
    const g = await startClassic(phones);

    await g.white.locator("[data-square=e2]").click();
    await expect(g.white.locator("[data-target]"), "picking up a piece shows where it can go").toHaveCount(2);
    await expect(g.black.getByRole("grid")).toHaveAttribute("data-disabled", "true");
    await g.black.locator("[data-square=e7]").click();
    await expect(g.black.locator("[data-target]"), "only for whoever's move it is").toHaveCount(0);

    const grid = g.white.getByRole("grid");
    await tapMove(g.white, "e2", "e3");
    await expect(g.white.getByRole("button", { name: /^Confirm/ })).toBeVisible();
    await expect.poll(() => pieceOn(g.white, "wP", "e3")).toBe(true);
    const boardYOnPage = () => grid.evaluate((el) => el.getBoundingClientRect().y + window.scrollY);
    let pendingY = NaN;
    await expect
      .poll(
        async () => {
          const y = await boardYOnPage();
          const steady = Math.abs(y - pendingY) < 0.5;
          pendingY = y;
          return steady;
        },
        { intervals: [250], message: "the board holds still" },
      )
      .toBe(true);
    expect((await getMatch(g.id)).state.moves, "the move waits on this phone only").toHaveLength(0);
    await expect.poll(() => pieceOn(g.black, "wP", "e2")).toBe(true);
    await expect(g.black.getByRole("button", { name: /^Confirm/ })).toHaveCount(0);
    await g.white.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect.poll(() => pieceOn(g.white, "wP", "e2")).toBe(true);
    expect(await boardYOnPage(), "swapping the dock for Confirm doesn't shift the board").toBeCloseTo(pendingY, 0);
    const confirm = g.white.getByRole("button", { name: /^Confirm/ });
    await tapMove(g.white, "e2", "e3");
    await expect(g.white.locator("[data-ghost]"), "a waiting move leaves a faint copy at home").toHaveCount(1);
    await tapMove(g.white, "e3", "e2");
    await expect(confirm, "moving the piece back home takes the move back").toHaveCount(0);
    await expect(g.white.locator("[data-ghost]")).toHaveCount(0);
    await tapMove(g.white, "d2", "d4");
    await expect(confirm, "moving another piece replaces it, with no Cancel needed").toContainText("d4");
    await tapMove(g.white, "e2", "e4");
    await expect(confirm).toContainText("e4");
    await expect.poll(() => pieceOn(g.white, "wP", "d2")).toBe(true);
    await confirm.click();
    await expect(g.black.getByLabel("Moves")).toContainText("e4");
    expect((await getMatch(g.id)).state.moves.map((m: { san: string }) => m.san)).toEqual(["e4"]);
    await expect(g.white.getByLabel("Moves")).toContainText("e4");

    await classicMove(g.black, "e7", "e5");
    await expect(g.white.getByLabel("Moves")).toContainText("e5");

    const from = await g.white.locator("[data-square=g1]").boundingBox();
    const to = await g.white.locator("[data-square=f3]").boundingBox();
    await g.white.mouse.move(from!.x + from!.width / 2, from!.y + from!.height / 2);
    await g.white.mouse.down();
    await g.white.mouse.move(to!.x + to!.width / 2, to!.y + to!.height / 2, { steps: 8 });
    await g.white.mouse.up();
    await expect(g.white.getByRole("button", { name: /^Confirm/ })).toContainText("Nf3");
    await expect.poll(() => pieceOn(g.white, "wN", "f3")).toBe(true);
    expect((await getMatch(g.id)).state.moves).toHaveLength(2);
    await expect.poll(() => pieceOn(g.black, "wN", "g1")).toBe(true);
    await g.white.getByRole("button", { name: /^Confirm/ }).click();
    await expect(g.black.getByLabel("Moves")).toContainText("Nf3");

    const stored = await getMatch(g.id);
    expect(stored.state.moves.map((m: { san: string }) => m.san)).toEqual(["e4", "e5", "Nf3"]);

    await tapMove(g.black, "b8", "c6");
    await expect(g.black.getByRole("button", { name: /^Confirm/ })).toBeVisible();
    await resign(g.white);
    await expect(g.white.getByRole("heading", { name: "You lost" })).toBeVisible();
    await expect(g.black.getByRole("heading", { name: "You won" })).toBeVisible();
    await expect(g.black.getByRole("button", { name: /^Confirm/ })).toHaveCount(0);
    await expect(g.black.getByText("1216", { exact: true })).toBeVisible();

    await g.black.goto("/chess/mode/classic");
    const board = g.black.getByRole("list", { name: "Classic leaderboard" });
    await expect(board.getByRole("listitem").first()).toContainText("You");
    await expect(board.getByRole("listitem").first()).toContainText("1216");
    await expect(board).toContainText("1184");

    await g.black.goto("/crew");
    const ratings = g.black.getByRole("region", { name: "Ratings" });
    await expect(ratings.getByRole("link", { name: /Chess Classic/ })).toContainText("You lead");
    await expect(ratings).toContainText("1216");
    await g.black.getByRole("button", { name: new RegExp(g.whitePlayer.name) }).click();
    const sheet = g.black.getByRole("dialog");
    await expect(sheet).toContainText("Chess Classic");
    await expect(sheet).toContainText("0 won, 1 lost");
    await expect(sheet).toContainText("1184");
  });

  test("a game opened from a push goes back to Home, and back again from there leaves nothing stuck", async ({ phones }) => {
    const g = await startClassic(phones);
    const cold = await g.white.context().newPage();
    await cold.goto(`/chess/${g.id}`);
    await classicMove(cold, "e2", "e4");
    await expect.poll(async () => (await getMatch(g.id)).state.fen).toContain(" b ");
    await cold.getByRole("button", { name: "Back" }).click();
    await expect(cold).toHaveURL(/\/$/);
    await expect(cold.getByRole("heading", { name: "Home" })).toBeVisible();

    await cold.goto("/chess/mode/classic");
    await cold.locator(`a[href="/chess/${g.id}"]`).first().click();
    await expect(cold).toHaveURL(new RegExp(`/chess/${g.id}`));
    await expect(cold.getByRole("button", { name: "Back" })).toHaveCount(1);
    await cold.getByRole("button", { name: "Back" }).click();
    await expect(cold, "opened from inside the app, Back still goes where you came from").toHaveURL(/\/chess\/mode\/classic$/);
  });

  test("classic: step back through the moves, stay put as a move lands, and tap the board to come back", async ({ phones }) => {
    const g = await startClassic(phones);
    await classicMove(g.white, "e2", "e4");
    await classicMove(g.black, "e7", "e5");
    await classicMove(g.white, "g1", "f3");
    const p = g.white;
    await expect(g.black.getByLabel("Moves")).toContainText("Nf3");
    const back = p.getByRole("button", { name: "Previous move" });
    const next = p.getByRole("button", { name: "Next move" });
    const current = p.getByLabel("Moves").locator("[aria-current=step]");
    await expect(next).toBeDisabled();
    await expect(current).toHaveText("Nf3");

    await back.click();
    await expect(current).toHaveText("e5");
    await expect.poll(() => pieceOn(p, "wN", "g1")).toBe(true);
    await back.click();
    await back.click();
    await expect(back).toBeDisabled();
    await expect(current).toHaveCount(0);
    await expect.poll(() => pieceOn(p, "wP", "e2")).toBe(true);
    await p.getByLabel("Moves").getByRole("button", { name: "e4" }).click();
    await expect(current).toHaveText("e4");
    await expect.poll(() => pieceOn(p, "bP", "e7")).toBe(true);

    await classicMove(g.black, "b8", "c6");
    await expect(p.getByLabel("Moves")).toContainText("Nc6");
    await expect(current, "a move landing doesn't pull the board away from someone looking back").toHaveText("e4");
    await expect.poll(() => pieceOn(p, "bN", "b8")).toBe(true);
    await next.click();
    await expect(current).toHaveText("e5");
    await expect.poll(() => pieceOn(p, "bP", "e5")).toBe(true);

    await p.getByRole("button", { name: "Back to the current position" }).click();
    await expect(current, "tapping the board goes back to now").toHaveText("Nc6");
    await expect(next).toBeDisabled();
    await expect.poll(() => pieceOn(p, "bN", "c6")).toBe(true);
    await classicMove(p, "f1", "c4");
    await expect(g.black.getByLabel("Moves")).toContainText("Bc4");
  });

  test("looking at an old move shows a way back in place of Your move, and nothing on the board shifts", async ({ phones }) => {
    const g = await startClassic(phones);
    await classicMove(g.white, "e2", "e4");
    await classicMove(g.black, "e7", "e5");
    const p = g.white;
    const chip = p.locator("span:not(a *)", { hasText: /^Your move$/ });
    await expect(chip).toBeVisible();
    await holdsStill(p);
    const boxes = async () => [
      await p.getByRole("grid", { name: "Classic chess board" }).boundingBox(),
      await p.getByLabel("Moves").boundingBox(),
      await p.getByRole("button", { name: "Offer draw" }).boundingBox(),
    ];
    const before = await boxes();
    const pill = p.getByRole("button", { name: "Back to now" });
    await expect(pill).toHaveCount(0);

    await p.getByRole("button", { name: "Previous move" }).click();
    await expect(pill).toBeVisible();
    await expect(chip, "it isn't your move on a board from the past").toHaveCount(0);
    await holdsStill(p);
    expect(await boxes()).toEqual(before);

    await pill.click();
    await expect(pill).toHaveCount(0);
    await expect(chip).toBeVisible();
    await expect.poll(() => pieceOn(p, "bP", "e5")).toBe(true);
  });

  test("plan ahead: ready answers to different moves, and the right one plays itself on both phones", async ({ phones }) => {
    test.setTimeout(60_000);
    const g = await startClassic(phones);
    const p = g.white;
    await classicMove(p, "e2", "e4");
    await expect(g.black.getByLabel("Moves")).toContainText("e4");
    await p.getByRole("button", { name: "Plan ahead" }).click();
    const board = p.getByRole("grid", { name: "Plan board" });
    await expect(board).toBeVisible();
    await expect(p.locator("[data-next-step]")).toContainText(`Make a move for ${g.blackPlayer.name}`);
    const lines = p.getByRole("list", { name: "Lines" });

    await tapMove(p, "e7", "e5");
    await expect(p.locator("[data-next-step]")).toHaveText("Your reply to e5");
    await tapMove(p, "g1", "f3");
    await tapMove(p, "b8", "c6");
    await tapMove(p, "f1", "b5");
    await p.getByRole("button", { name: "Auto-play these 2 replies" }).click();
    await expect(p.getByRole("button", { name: /Bb5 answers Nc6/ })).toBeVisible();
    await p.getByRole("button", { name: "Start" }).click();
    await expect.poll(() => pieceOn(p, "bP", "e7")).toBe(true);
    await tapMove(p, "c7", "c5");
    await tapMove(p, "b1", "c3");
    await p.getByRole("button", { name: "If c5, play Nc3" }).click();
    await expect(lines.getByRole("listitem")).toHaveCount(2);
    await expect(lines.locator("[data-auto]")).toHaveCount(3);
    expect((await getMatch(g.id)).state.moves, "a plan is only a plan").toHaveLength(1);

    await p.getByRole("button", { name: "Back up" }).click();
    await p.getByRole("button", { name: "Delete" }).click();
    await p.getByRole("alertdialog").getByRole("button", { name: "Keep" }).click();
    await expect(p.getByRole("alertdialog")).toHaveCount(0);

    await p.getByRole("button", { name: "Start" }).click();
    await p.getByRole("button", { name: "Draw", exact: true }).click();
    const box = async (sq: string) => (await p.locator(`[data-square=${sq}]`).boundingBox())!;
    const [from, to] = [await box("d2"), await box("d4")];
    await p.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await p.mouse.down();
    await p.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 5 });
    await p.mouse.up();
    await p.getByRole("button", { name: "Red", exact: true }).click();
    await p.locator("[data-draw-layer]").click({ position: { x: 5, y: 5 } });
    await expect(board.locator("[data-marks='2']")).toBeVisible();
    await ready(p);

    await p.getByRole("button", { name: "Done" }).click();
    await expect(p.getByRole("button", { name: "Plan, 3 ready" })).toBeVisible();
    await expect(p.locator("[data-marks='2']"), "the arrows stay on the board while the position does").toBeVisible();
    await expect(g.black.locator("[data-marks]")).toHaveCount(0);

    await classicMove(g.black, "e7", "e5");
    for (const page of [g.white, g.black]) {
      await expect(page.getByLabel("Moves")).toContainText("Nf3");
      await expect(page.getByLabel("Moves").locator("[data-planned]")).toHaveCount(1);
      await expect.poll(() => pieceOn(page, "wN", "f3")).toBe(true);
    }
    await expect(p.locator("[data-marks]")).toHaveCount(0);
    await expect(p.getByRole("button", { name: "Plan, 1 ready" })).toBeVisible();

    await p.getByRole("button", { name: "Plan, 1 ready" }).click();
    await expect(lines.getByRole("button")).toHaveText(["Nc6", "Bb5"]);
    await classicMove(g.black, "b8", "c6");
    await expect(p.getByText(`${g.blackPlayer.name} played Nc6. You answered Bb5.`), "it says so while you're planning").toBeVisible();
    await expect(lines.getByRole("button")).toHaveCount(0);
    expect((await getMatch(g.id)).state.moves.map((m: { san: string }) => m.san)).toEqual(["e4", "e5", "Nf3", "Nc6", "Bb5"]);
    await p.getByRole("button", { name: "Back", exact: true }).click();
    await expect(p.getByRole("grid", { name: "Classic chess board" }), "Back leaves the plan, not the game").toBeVisible();
  });

  test("the game moving on closes a promotion picked in a line that's gone, and says who played what", async ({ phones }) => {
    const [shlok, chris] = await Promise.all([createPlayer("Shlok"), createPlayer("Chris")]);
    const id = await admin().action(anyApi.testing.startMatch, { mode: "chess:classic", a: shlok.userId, b: chris.userId });
    const p = await phones.open({ player: shlok, push: "on" });
    const other = await phones.open({ player: chris, push: "on" });
    await Promise.all([p.goto(`/chess/${id}`), other.goto(`/chess/${id}`)]);
    await classicMove(p, "e2", "e4");
    await p.getByRole("button", { name: "Plan ahead" }).click();
    for (const [from, to] of [
      ["d7", "d5"],
      ["e4", "d5"],
      ["c7", "c6"],
      ["d5", "c6"],
      ["g8", "f6"],
      ["c6", "b7"],
      ["f6", "g8"],
      ["b7", "a8"],
    ])
      await tapMove(p, from, to);
    await expect(p.getByRole("dialog", { name: "Promote to" })).toBeVisible();
    await classicMove(other, "e7", "e5");
    await expect(p.getByText("Chris played e5.")).toBeVisible();
    await expect(p.getByRole("dialog", { name: "Promote to" })).toHaveCount(0);
    await expect(p.locator("[data-next-step]")).toHaveText("Try a move");
    await tapMove(p, "g1", "f3");
    await tapMove(p, "b8", "c6");
    await tapMove(p, "f1", "b5");
    await p.getByRole("button", { name: "If Nc6, play Bb5" }).click();
    await expect(p.getByRole("list", { name: "Lines" }).getByRole("button")).toHaveText(["Nf3", "Nc6", "Bb5"]);

    await other.getByRole("button", { name: "Plan ahead" }).click();
    for (const [from, to] of [
      ["g1", "f3"],
      ["b8", "c6"],
      ["f1", "b5"],
      ["a7", "a6"],
    ])
      await tapMove(other, from, to);
    await other.getByRole("button", { name: "Auto-play these 2 replies" }).click();
    await expect(other.getByRole("button", { name: /a6 answers Bb5/ })).toBeVisible();
    await p.getByRole("list", { name: "Lines" }).getByRole("button", { name: "Nf3" }).click();
    await p.getByRole("button", { name: "Play Nf3" }).click();
    await p.getByRole("button", { name: /^Confirm/ }).click();
    await expect(
      other.getByText("Shlok played Nf3. You answered Nc6. Shlok answered Bb5. You answered a6."),
      "both plans play each other out in one go",
    ).toBeVisible();
  });

  test("plan ahead on your own move: Play takes it back to the game, waiting for Confirm", async ({ phones }) => {
    const g = await startClassic(phones);
    const p = g.white;
    await p.getByRole("button", { name: "Plan ahead" }).click();
    await tapMove(p, "d2", "d4");
    await p.getByRole("button", { name: "Play d4" }).click();
    await expect(p.getByRole("button", { name: /^Confirm/ })).toContainText("d4");
    expect((await getMatch(g.id)).state.moves).toHaveLength(0);
    await p.getByRole("button", { name: /^Confirm/ }).click();
    await expect(g.black.getByLabel("Moves")).toContainText("d4");
    await p.getByRole("button", { name: "Plan ahead" }).click();
    await resign(g.black);
    await expect(p.getByRole("heading", { name: "You won" }), "the end of the game closes the plan").toBeVisible();
    await p.setViewportSize({ width: 360, height: 740 });
    await ready(p);
    const pgn = (await p.getByRole("button", { name: "PGN", exact: true }).boundingBox())!;
    const grid = (await p.getByRole("grid").boundingBox())!;
    expect(pgn.x + pgn.width, "the three buttons fit a narrow phone").toBeLessThanOrEqual(grid.x + grid.width + 1);
    await p.getByRole("button", { name: "Analysis board" }).click();
    await tapMove(p, "d7", "d5");
    await expect(p.locator("[data-next-step]")).toHaveText("White to move");
    await expect(p.locator("[data-eval-bar], [data-eval]"), "no engine on the analysis board, ever").toHaveCount(0);
  });

  test("the analysis board on its own keeps its lines, flips, and fits a phone on its side", async ({ phones }) => {
    const p = await phones.open({ player: await createPlayer("Shlok"), push: "on" });
    await p.goto("/chess");
    await p.getByRole("link", { name: "Analysis board" }).click();
    await expect(p.getByRole("grid", { name: "Plan board" })).toBeVisible();
    await tapMove(p, "e2", "e4");
    await tapMove(p, "c7", "c5");
    await p.getByRole("button", { name: "Back up" }).click();
    await tapMove(p, "e7", "e5");
    const lines = p.getByRole("list", { name: "Lines" });
    await expect(lines.getByRole("listitem")).toHaveCount(2);
    await p.reload();
    await expect(lines.getByRole("button")).toHaveText(["e4", "c5", "e5"]);
    const y = async () => (await p.locator("[data-square=e1]").boundingBox())!.y;
    const before = await y();
    await p.getByRole("button", { name: "Flip" }).click();
    await expect.poll(y).toBeLessThan(before);
    await p.setViewportSize(LANDSCAPE);
    await simulateSafeAreas(p, SAFE_LANDSCAPE);
    await rotate(p, "landscape");
    await ready(p);
    await expectFitsScreen(p);
  });

  test("a draw is offered only after a second tap, and accepting it ends the game", async ({ phones }) => {
    const g = await startClassic(phones);
    await holdsStill(g.black);
    const boardYOnPage = () => g.black.getByRole("grid").evaluate((el) => el.getBoundingClientRect().y + window.scrollY);
    const before = await boardYOnPage();
    await g.white.getByRole("button", { name: "Offer draw" }).click();
    const ask = g.white.getByRole("alertdialog", { name: "Offer a draw?" });
    await expect(ask).toBeVisible();
    await ask.getByRole("button", { name: "Keep playing" }).click();
    await expect(ask).toHaveCount(0);
    expect((await getMatch(g.id)).drawOffer, "backing out sends nothing").toBeUndefined();

    await g.white.getByRole("button", { name: "Offer draw" }).click();
    await ask.getByRole("button", { name: "Offer draw" }).click();
    await expect(g.white.getByRole("button", { name: "Draw offered" })).toBeDisabled();
    await expect(g.black.getByText("Draw offered")).toBeVisible();
    await holdsStill(g.black);
    expect(await boardYOnPage(), "the offer takes the dock button's place, so the board stays put").toBeCloseTo(before, 0);
    await g.black.getByRole("button", { name: "Accept" }).click();
    for (const p of [g.white, g.black]) await expect(p.getByRole("heading", { name: "Draw" })).toBeVisible();
    expect((await getMatch(g.id)).result).toMatchObject({ draw: true, reason: "agreement" });
  });

  test("classic: checkmate ends the game for both players", async ({ phones }) => {
    const g = await startClassic(phones);
    await classicMove(g.white, "f2", "f3");
    await expect(g.black.getByLabel("Moves")).toContainText("f3");
    await classicMove(g.black, "e7", "e5");
    await expect(g.white.getByLabel("Moves")).toContainText("e5");
    await classicMove(g.white, "g2", "g4");
    await expect(g.black.getByLabel("Moves")).toContainText("g4");
    await classicMove(g.black, "d8", "h4");
    await expect(g.black.getByRole("heading", { name: "You won" })).toBeVisible();
    await expect(g.white.getByRole("heading", { name: "You lost" })).toBeVisible();
    await expect(g.white.getByText("Checkmate")).toBeVisible();
  });

  test("classic: captured pieces follow the game, and Stockfish reviews it once it's over", async ({ phones }) => {
    test.setTimeout(120_000);
    const [shlok, chris] = await Promise.all([createPlayer("Shlok"), createPlayer("Chris")]);
    const id = await admin().action(anyApi.testing.startMatch, { mode: "chess:classic", a: shlok.userId, b: chris.userId });
    const [white, black] = await Promise.all([phones.open({ player: shlok, push: "on" }), phones.open({ player: chris, push: "on" })]);
    await Promise.all([white.goto(`/chess/${id}`), black.goto(`/chess/${id}`)]);
    const whiteTook = (page: typeof white) => page.locator("[data-captured]", { has: page.locator('img[src="/pieces/bP.svg"]') });

    await classicMove(white, "e2", "e4");
    await classicMove(black, "d7", "d5");
    await classicMove(white, "e4", "d5");
    await expect(whiteTook(black), "the pawn white took shows on black's phone too").toHaveAttribute("aria-label", "Took 1 pawn");
    await expect(whiteTook(white)).toContainText("+1");
    await classicMove(black, "d8", "d5");
    await expect(white.getByLabel("Took 1 pawn")).toHaveCount(2);
    await expect(white.getByText("+1")).toHaveCount(0);
    await classicMove(white, "d1", "h5");
    await classicMove(black, "d5", "h5");
    await expect(white.getByLabel("Took 1 pawn, 1 queen")).toContainText("+9");

    await expect(white.getByRole("meter", { name: "Evaluation" }), "no eval bar for the players while it's on").toHaveCount(0);
    await white.getByLabel("Moves").getByRole("button", { name: "exd5" }).click();
    await expect(white.getByLabel("Took 1 pawn")).toHaveCount(1);
    await expect(white.getByLabel("Took 1 pawn, 1 queen"), "stepping back puts the queen back").toHaveCount(0);
    await white.getByRole("button", { name: "Back to the current position" }).click();

    await resign(white);
    await expect(white.getByRole("heading", { name: "You lost" })).toBeVisible();
    await black.getByRole("button", { name: "Rematch" }).click();
    await expect(white.getByText("Chris wants a rematch")).toBeVisible();
    await white.getByRole("button", { name: "Game review" }).click();
    const review = white.getByRole("region", { name: "Game review" });
    await expect(review.getByRole("slider", { name: "Evaluation graph" })).toBeVisible();
    await expect(white.locator("[data-accuracy]"), "both players get an accuracy once Stockfish is done").toHaveCount(2, {
      timeout: 60_000,
    });
    await expect(black.locator("[data-accuracy]")).toHaveCount(2);
    await expect
      .poll(() => currentMoveCut(white), { message: "the marks widen the move line, and the current move stays in view" })
      .toBe(0);
    const blunder = white.getByLabel("Moves").locator("[data-verdict=blunder]");
    await expect(blunder, "hanging the queen is a blunder").toHaveCount(1);
    await expect(white.getByLabel("Moves").getByRole("button", { name: "Qh5??" })).toBeVisible();

    await review.getByRole("button", { name: "Previous mistake" }).click();
    await expect(white.getByLabel("Moves").locator("[aria-current=step]")).toHaveText("Qh5??");
    await expect(review.locator("[data-review-line]")).toContainText("Blunder");
    await expect(review.locator("[data-review-line]")).toContainText("Best was");
    await expect(white.locator("[data-best-move]"), "the board points at what Stockfish would have played").toBeVisible();
    await expect(review.locator("[data-eval]")).toHaveText(/^−\d+\.\d$/);
    await expect(white.getByRole("meter", { name: "Evaluation" }), "the eval bar follows the move shown").toHaveAttribute(
      "data-eval-bar",
      /^−\d+\.\d$/,
    );
    await expect(white.locator("[data-square-verdict=blunder]")).toBeVisible();

    await white.getByLabel("Moves").getByRole("button", { name: "e4", exact: true }).click();
    await expect(review.locator("[data-review-line]")).toContainText("Book move");
    await expect(review.locator("[data-review-line]")).toContainText("Scandinavian Defense");
    await expect(white.locator("[data-square-verdict=book]")).toBeVisible();

    await review.getByRole("button", { name: "Review summary" }).click();
    const summary = white.getByRole("dialog", { name: "Game review" });
    await expect(summary.getByRole("columnheader", { name: "Shlok" })).toBeVisible();
    await expect(summary.locator("[data-summary=blunder]").getByRole("cell").first(), "white's one blunder").toHaveText("1");
    await expect(summary.locator("[data-summary=book]").getByRole("cell").first()).toHaveText("2");
    await expect(summary.getByRole("link", { name: /Scandinavian Defense/ })).toHaveAttribute(
      "href",
      /^https:\/\/lichess\.org\/opening\/Scandinavian_Defense/,
    );
    await expect(summary.getByRole("link", { name: /Explore this position/ })).toHaveAttribute(
      "href",
      "https://lichess.org/analysis/standard/rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR_b_KQkq_-_0_1",
    );
    await summary.getByRole("button", { name: "Close" }).click();
    await expect(summary).toHaveCount(0);

    const graph = (await review.getByRole("slider", { name: "Evaluation graph" }).boundingBox())!;
    await white.mouse.click(graph.x + 2, graph.y + graph.height / 2);
    await expect(review.locator("[data-review-line]")).toContainText("Start position");
    await expect(white.locator("[data-best-move]")).toHaveCount(0);

    await review.getByRole("button", { name: "Rematch?" }).click();
    await expect(white.getByRole("heading", { name: "You lost" })).toBeAttached();
    await expect(white.getByText("Chris wants a rematch"), "looking at the review doesn't turn the rematch down").toBeVisible();

    await white.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await white.getByRole("button", { name: "PGN", exact: true }).click();
    await expect(white.getByText("PGN copied")).toBeVisible();
    const pgn = await white.evaluate(() => navigator.clipboard.readText());
    expect(pgn).toContain('[White "Shlok"]');
    expect(pgn).toContain('[Result "0-1"]');
    expect(pgn).toContain('[Annotator "Stockfish 18 lite, depth 16"]');
    expect(pgn).toMatch(/3\. Qh5 \$4 \{\[%eval -\d+\.\d\d\] Blunder\. \S+ was best\.\} Qxh5 \{\[%eval -\d+\.\d\d\]\}/);

    await white.setViewportSize(LANDSCAPE);
    await simulateSafeAreas(white, SAFE_LANDSCAPE);
    await rotate(white, "landscape");
    await ready(white);
    await expectFitsScreen(white);
    await expect(white.getByRole("button", { name: "PGN", exact: true }), "sideways, PGN is only in the menu").toBeHidden();
    await expect(white.getByLabel("Moves"), "the result leaves room for the moves").toBeInViewport({ ratio: 0.99 });
    await expect(white.locator("[data-panel-fade]"), "what's scrolled off fades out instead of being sliced").toBeInViewport({
      ratio: 0.99,
    });
    await expect(white.getByRole("button", { name: /^(Accept r|R)ematch$/ })).toBeInViewport({ ratio: 0.99 });
    await expect(white.getByRole("button", { name: "Game review" })).toBeInViewport({ ratio: 0.99 });

    await white.getByRole("button", { name: "Game review" }).click();
    await ready(white);
    await expect(white.getByRole("region", { name: "Game review" })).toBeVisible();
    await expectFitsScreen(white);
  });

  test("classic: choosing a promotion previews it until confirmed", async ({ phones }) => {
    test.setTimeout(60_000);
    const g = await startClassic(phones);
    for (const [page, from, to] of [
      [g.white, "a2", "a4"],
      [g.black, "h7", "h5"],
      [g.white, "a4", "a5"],
      [g.black, "h5", "h4"],
      [g.white, "a5", "a6"],
      [g.black, "h4", "h3"],
      [g.white, "a6", "b7"],
      [g.black, "h3", "g2"],
    ] as const) {
      await classicMove(page, from, to);
      await expect.poll(async () => (await getMatch(g.id)).state.moves.at(-1)?.lan.slice(2, 4)).toBe(to);
    }
    await classicTurn(g.white);
    await tapMove(g.white, "b7", "a8");
    await g.white.getByRole("button", { name: "Knight", exact: true }).click();
    await expect(g.white.getByRole("button", { name: /^Confirm/ })).toContainText("bxa8=N");
    await expect.poll(() => pieceOn(g.white, "wN", "a8")).toBe(true);
    expect((await getMatch(g.id)).state.moves).toHaveLength(8);
    await expect.poll(() => pieceOn(g.black, "bR", "a8")).toBe(true);
    await g.white.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect.poll(() => pieceOn(g.white, "bR", "a8")).toBe(true);
    await tapMove(g.white, "b7", "a8");
    await g.white.getByRole("button", { name: "Queen", exact: true }).click();
    await g.white.getByRole("button", { name: /^Confirm/ }).click();
    await expect(g.black.getByLabel("Moves")).toContainText("bxa8=Q");
    await expect.poll(() => pieceOn(g.black, "wQ", "a8")).toBe(true);
    expect((await getMatch(g.id)).state.moves).toHaveLength(9);
  });

  test("challenge someone, they accept from the inbox on the home screen", async ({ phones }) => {
    const [shlok, chris] = await Promise.all([createPlayer("Shlok"), createPlayer("Chris")]);
    const [a, b] = await Promise.all([phones.open({ player: shlok, push: "on" }), phones.open({ player: chris, push: "on" })]);

    await a.goto("/chess/mode/classic");
    await a.getByRole("button", { name: "Challenge Chris" }).click();
    await expect(a.getByRole("heading", { name: "Challenge sent" })).toBeVisible();

    await expect(a.getByRole("heading", { name: "Challenge sent to Chris" }), "the lobby says who it's waiting on").toBeVisible();
    await b.goto("/");
    const invite = b.getByRole("region", { name: "Challenge from Shlok" });
    await expect(invite, "the challenge shows up live on Home").toBeVisible();
    await expect(invite).toContainText("Classic");
    await invite.getByRole("button", { name: "Accept" }).click();
    await expect(b.getByRole("grid", { name: "Classic chess board" })).toBeVisible();
    await expect(a.getByRole("grid", { name: "Classic chess board" })).toBeVisible();
  });

  test("challenge two people at once, each gets their own game", async ({ phones }) => {
    const [shlok, chris, sam] = await Promise.all([createPlayer("Shlok"), createPlayer("Chris"), createPlayer("Sam")]);
    const [a, b, c] = await Promise.all([
      phones.open({ player: shlok, push: "on" }),
      phones.open({ player: chris, push: "on" }),
      phones.open({ player: sam, push: "on" }),
    ]);

    await a.goto("/chess/mode/classic");
    await a.getByRole("button", { name: "Challenge Chris" }).click();
    await expect(a.getByRole("heading", { name: "Challenge sent" })).toBeVisible();
    const toChris = matchIdOf(a);

    await a.goto("/chess/mode/classic");
    await expect(a.getByRole("link", { name: "Challenge sent to Chris" })).toBeVisible();
    await expect(a.getByRole("button", { name: "Challenge Chris" }), "already challenged").toContainText("Sent");
    await expect(a.getByRole("button", { name: "Find a game" }), "a sent challenge doesn't hide finding a game").toBeVisible();
    await a.getByRole("button", { name: "Challenge Sam" }).click();
    await expect(a.getByRole("heading", { name: "Challenge sent" })).toBeVisible();
    const toSam = matchIdOf(a);
    expect(toSam, "a second challenge is its own game").not.toBe(toChris);

    await a.goto("/chess/mode/classic");
    await expect(a.getByRole("link", { name: "Challenge sent to Chris" })).toBeVisible();
    await expect(a.getByRole("link", { name: "Challenge sent to Sam" })).toBeVisible();
    await a.getByRole("button", { name: "Challenge Chris" }).click();
    await a.waitForURL(new RegExp(`/chess/${toChris}$`));

    for (const [page, from] of [
      [b, toChris],
      [c, toSam],
    ] as const) {
      await page.goto("/");
      await page.getByRole("region", { name: "Challenge from Shlok" }).getByRole("button", { name: "Accept" }).click();
      await expect(page.getByRole("grid", { name: "Classic chess board" })).toBeVisible();
      await expect.poll(async () => (await getMatch(from)).status).toBe("active");
    }
  });

  test("real-time: countdown, then pieces move without turns and show up on the other phone", async ({ phones }) => {
    test.setTimeout(60_000);
    const [shlok, chris] = await Promise.all([createPlayer("Shlok"), createPlayer("Chris")]);
    const [a, b] = await Promise.all([phones.open({ player: shlok, push: "on" }), phones.open({ player: chris, push: "on" })]);

    await a.goto("/chess/mode/realtime");
    await a.getByRole("button", { name: "Find a game" }).click();
    await a.waitForURL(/\/chess\/[a-z0-9]+$/);
    const id = matchIdOf(a);
    const shown = await a.evaluateHandle(() => {
      const seen: string[] = [];
      new MutationObserver(() => {
        const now = document.querySelector("[data-countdown]") ? "countdown" : document.querySelector("[data-playing]") ? "playing" : null;
        if (now && seen.at(-1) !== now) seen.push(now);
      }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-countdown", "data-playing"] });
      return seen;
    });
    await b.goto(`/chess/${id}`);
    await b.getByRole("button", { name: "Join game" }).click();
    const boardOf = (p: Page) => p.getByRole("grid", { name: "Real-time chess board" });
    await expect(boardOf(a)).toBeVisible();
    await expect(boardOf(b)).toBeVisible();

    await expect.poll(async () => (await getMatch(id)).state?.startAt ?? null, { timeout: 10_000 }).not.toBeNull();
    const m = await getMatch(id);
    const white = m.players.find((p: { color: string }) => p.color === "w").userId === shlok.userId ? a : b;
    const black = white === a ? b : a;
    for (const p of [white, black]) await expect(boardOf(p), "the countdown's over").toHaveAttribute("data-playing", "true");
    await tapMove(white, "e2", "e4");
    await tapMove(black, "d7", "d5");

    await expect
      .poll(() => pieceOn(black, "wP", "e4"), { timeout: 6000, message: "the white pawn lands on e4 on black's screen" })
      .toBe(true);

    await expect
      .poll(async () => (await rtCommands(id)).map((c: { color: string }) => c.color).sort(), {
        message: "both moves are stored once each, as separate inserts",
      })
      .toEqual(["b", "w"]);

    await tapMove(white, "e4", "e5");
    await expect(white.locator("[data-premove]"), "a cooling-down pawn takes a premove, drawn as an arrow").toHaveCount(1);
    await white.locator("[data-square=e4]").click();
    await expect(white.locator("[data-premove]"), "tapping the piece again cancels it").toHaveCount(0);
    await tapMove(white, "e4", "e5");
    await expect
      .poll(() => pieceOn(black, "wP", "e5"), { timeout: 9000, message: "the premove fires by itself the moment the cooldown ends" })
      .toBe(true);
    expect(await shown.evaluate((seen) => seen.slice(seen.indexOf("playing"))), "the board never unlocked before the countdown").toEqual([
      "playing",
    ]);

    await resign(white);
    await expect(black.getByRole("heading", { name: "You won" })).toBeVisible();
  });

  test("real-time: taking the king ends the game on its own, with no further moves", async ({ phones }) => {
    const { id, white, black } = await realtimePair(phones, { cooldown: 2, speed: 15 });

    await tapMove(white, "e2", "e4");
    await expect.poll(() => restsOn(white, "wP", "e4"), { timeout: 10_000 }).toBe(true);
    await tapMove(white, "d1", "h5");
    await expect.poll(() => readyOn(white, "wQ", "h5"), { timeout: 10_000 }).toBe(true);
    await tapMove(white, "h5", "f7");
    await expect.poll(() => readyOn(white, "wQ", "f7"), { timeout: 10_000 }).toBe(true);
    await tapMove(white, "f7", "e8");

    await expect(white.getByRole("heading", { name: "You won" })).toBeVisible({ timeout: 8000 });
    await expect(black.getByRole("heading", { name: "You lost" })).toBeVisible();
    await expect(black.getByText("King captured")).toBeVisible();
    expect((await getMatch(id)).result.reason).toBe("king");
  });

  test("real-time: a drag the phone cancels leaves the piece where it was", async ({ phones }) => {
    const { id, white } = await realtimePair(phones);
    const box = async (sq: string) => (await white.locator(`[data-square=${sq}]`).boundingBox())!;
    const [e2, e4] = [await box("e2"), await box("e4")];
    await white.mouse.move(e2.x + 10, e2.y + 10);
    await white.mouse.down();
    await white.mouse.move(e4.x + 10, e4.y + 10, { steps: 6 });
    await white
      .getByRole("grid", { name: "Real-time chess board" })
      .evaluate(
        (el, [x, y]) => el.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true, pointerId: 1, clientX: x, clientY: y })),
        [e4.x + 10, e4.y + 10],
      );
    await white.mouse.up();
    await tapMove(white, "d2", "d4");
    await expect.poll(async () => (await rtCommands(id)).length, { message: "only the tapped move is sent" }).toBe(1);
    expect(await pieceOn(white, "wP", "e2")).toBe(true);
  });

  test("real-time: your own move never jumps backwards on your screen", async ({ phones }) => {
    const { white } = await realtimePair(phones);
    const index = await white.locator('[data-piece="wP"]').evaluateAll((els) => {
      const sq = document.querySelector("[data-square=e2]")!.getBoundingClientRect();
      return els.findIndex((el) => Math.abs(el.getBoundingClientRect().x - sq.x) < 2 && Math.abs(el.getBoundingClientRect().y - sq.y) < 2);
    });
    expect(index).toBeGreaterThanOrEqual(0);
    const pawn = white.locator('[data-piece="wP"]').nth(index);
    const e2 = (await white.locator("[data-square=e2]").boundingBox())!;
    const e4 = (await white.locator("[data-square=e4]").boundingBox())!;
    const flight = await pawn.evaluateHandle(
      (el) =>
        new Promise<{ ys: number[]; landed: boolean }>((recording) => {
          const seen = { ys: [] as number[], landed: false };
          let left = false;
          const frame = () => {
            seen.ys.push(el.getBoundingClientRect().y);
            const moving = el.getAttribute("data-status") === "moving";
            left ||= moving;
            seen.landed = left && !moving;
            if (!seen.landed) requestAnimationFrame(frame);
            recording(seen);
          };
          requestAnimationFrame(frame);
        }),
    );
    await tapMove(white, "e2", "e4");
    await expect.poll(() => flight.evaluate((f) => f.landed), { timeout: 10_000, message: "the pawn takes off and lands" }).toBe(true);
    const ys = await flight.evaluate((f) => f.ys);
    expect(Math.abs(ys[0] - e2.y), "recording started before the move").toBeLessThan(2);
    expect(ys.filter((y) => y < e2.y - 2 && y > e4.y + 2).length, "and caught the pawn on its way").toBeGreaterThan(2);
    for (let i = 1; i < ys.length; i++) expect(ys[i], `frame ${i}: ${ys.join(",")}`).toBeLessThanOrEqual(ys[i - 1] + 0.5);
    expect(Math.abs(ys.at(-1)! - e4.y)).toBeLessThan(2);
  });

  test("the game header scrolls with the page and the menu button lines up with the title", async ({ phones }) => {
    const g = await startClassic(phones);
    const heading = g.white.getByRole("heading", { name: "Chess Classic", exact: true, level: 1 });
    const header = g.white.locator("header", { has: heading });
    expect(await header.evaluate((el) => getComputedStyle(el).position), "nothing with text is pinned to the top, where iOS blurs").toBe(
      "static",
    );
    const title = (await heading.boundingBox())!;
    const block = (await heading.locator("..").boundingBox())!;
    const menu = (await g.white.getByRole("button", { name: "Menu" }).boundingBox())!;
    expect(Math.abs(block.y + block.height / 2 - (menu.y + menu.height / 2)), "the title centers on the menu button").toBeLessThan(4);
    expect(title.y, "the title starts below the strip covering the band iOS blurs").toBeGreaterThanOrEqual(32);
    await g.white.getByRole("button", { name: "Menu" }).click();
    const drawer = g.white.getByRole("dialog");
    await expect(drawer.getByRole("region", { name: "Players" }).getByRole("listitem")).toContainText([/You.*Your move/, /Black/]);
    await drawer.getByRole("button", { name: "Settings" }).click();
    await expect(drawer.getByText("Time to move")).toBeVisible();
    await expect(drawer.getByRole("button", { name: "How to play" })).toBeVisible();
    await expect(drawer.getByRole("button", { name: "Share this game" })).toBeVisible();
    await expect(drawer.getByRole("button", { name: "Resign" })).toBeVisible();
  });

  test("mashing Find a game or a challenge only ever makes one game", async ({ phones }) => {
    const shlok = await createPlayer("Shlok");
    await createPlayer("Chris");
    const a = await phones.open({ player: shlok, push: "on" });
    await a.goto("/chess/mode/classic");
    const find = a.getByRole("button", { name: "Find a game" });
    await find.evaluate((el: HTMLElement) => {
      for (let i = 0; i < 8; i++) el.click();
    });
    await a.waitForURL(/\/chess\/[a-z0-9]+$/);
    await a.goto("/chess/mode/realtime");
    const row = a.getByRole("button", { name: "Challenge Chris" });
    await expect(row).toBeVisible();
    await row.evaluate((el: HTMLElement) => {
      for (let i = 0; i < 8; i++) el.click();
    });
    await a.waitForURL(/\/chess\/[a-z0-9]+$/);
    const count = async () => {
      const all = await admin().query(anyApi.testing.allMatches, {});
      return ["chess:classic", "chess:realtime"].map((mode) => all.filter((m: { mode: string }) => m.mode === mode).length);
    };
    expect(await settled(count)).toEqual([1, 1]);
  });

  test("real-time pieces sit on their squares while waiting for the other player", async ({ phones }) => {
    const shlok = await createPlayer("Shlok");
    const chris = await createPlayer("Chris");
    const a = await phones.open({ player: shlok, push: "on" });
    const id = await admin().action(anyApi.testing.startMatch, { mode: "chess:realtime", a: shlok.userId, b: chris.userId });
    await a.goto(`/chess/${id}`);
    await expect(a.getByText(/Waiting for Chris/)).toBeVisible();
    const corner = (await a.locator("[data-square]").first().boundingBox())!;
    const boxes = await a.locator("[data-piece]").evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()));
    expect(boxes).toHaveLength(32);
    const inCorner = boxes.filter((b) => Math.abs(b.x - corner.x) < 2 && Math.abs(b.y - corner.y) < 2);
    expect(inCorner.length).toBeLessThanOrEqual(1);
  });

  test("rematch: ask in place, the other player accepts, and both land in the new game", async ({ phones }) => {
    const g = await startClassic(phones);
    await resign(g.white);
    await expect(g.black.getByRole("heading", { name: "You won" })).toBeVisible();
    const oldUrl = g.white.url();

    await g.white.getByRole("button", { name: "Rematch" }).click();
    await expect(g.white.getByText(`Rematch sent to ${g.blackPlayer.name}`)).toBeVisible();
    await expect(g.black.getByText(/wants a rematch/)).toBeVisible();
    expect(g.white.url()).toBe(oldUrl);

    await g.black.getByRole("button", { name: "Accept rematch" }).click();
    await g.white.waitForURL((u) => u.toString() !== oldUrl);
    await g.black.waitForURL((u) => u.toString() !== oldUrl);
    expect(g.white.url()).toBe(g.black.url());
    await expect(g.white.getByRole("grid", { name: "Classic chess board" })).toBeVisible();
    const next = await getMatch(matchIdOf(g.white));
    expect(next.players.find((p: { color: string }) => p.color === "w").userId, "colors swap: last game's black is white now").toBe(
      g.blackPlayer.userId,
    );
  });

  test("rematch: it waits for whoever left, who accepts it from Home later", async ({ phones }) => {
    test.setTimeout(60_000);
    const g = await startClassic(phones);
    await resign(g.white);
    await expect(g.black.getByRole("heading", { name: "You won" })).toBeVisible();
    const oldUrl = g.white.url();
    await g.black.goto("/");
    await ready(g.black);

    await g.white.getByRole("button", { name: "Rematch" }).click();
    await expect(g.white.getByText(`Rematch sent to ${g.blackPlayer.name}`)).toBeVisible();
    const pushesOf = (player: typeof g.blackPlayer) => admin().query(anyApi.testing.pushesOf, { userId: player.userId });
    await expect
      .poll(async () => (await pushesOf(g.blackPlayer)).at(-1), { message: "their phone gets it" })
      .toMatchObject({ title: `${g.whitePlayer.name} wants a rematch`, url: expect.stringMatching(/accept=1$/) });
    await g.white.goto("/chess/mode/classic");
    await expect(g.white.getByRole("link", { name: `Rematch sent to ${g.blackPlayer.name}` })).toBeVisible();
    await expect(
      g.white.getByRole("button", { name: `Challenge ${g.blackPlayer.name}` }),
      "a rematch isn't a challenge already sent",
    ).not.toContainText("Sent");
    await g.white.goto("/");
    await expect(
      g.white.getByRole("region", { name: "Waiting" }).getByRole("link", { name: new RegExp(`${g.blackPlayer.name}.*Sent`) }),
    ).toBeVisible();

    const card = g.black.getByRole("region", { name: `Rematch from ${g.whitePlayer.name}` });
    await expect(card, "leaving the result doesn't turn it down").toBeVisible();
    await card.getByRole("button", { name: "Accept" }).click();
    await expect(g.black.getByRole("grid", { name: "Classic chess board" })).toBeVisible();
    const next = matchIdOf(g.black);
    expect(g.black.url()).not.toBe(oldUrl);
    const row = g.white.getByRole("region", { name: "Waiting" }).getByRole("link", { name: new RegExp(g.blackPlayer.name) });
    await expect(row, "it's on").toContainText("Their move");
    await expect(row).toHaveAttribute("href", `/chess/${next}`);

    await g.white.goto(oldUrl);
    await expect(g.white.getByRole("heading", { name: "You lost" }), "the old game can still be looked at").toBeVisible();
    await g.white.getByRole("link", { name: "Go to the rematch" }).click();
    await expect.poll(() => matchIdOf(g.white)).toBe(next);
  });

  test("rematch: no thanks, and taking it back", async ({ phones }) => {
    const g = await startClassic(phones);
    await resign(g.white);
    const secondTapHits = g.white.evaluate(
      () =>
        new Promise<string>((resolve) =>
          new MutationObserver((_, observer) => {
            const cancel = [...document.querySelectorAll("button")].find((b) => b.textContent === "Cancel");
            if (!cancel) return;
            observer.disconnect();
            const { x, y, width, height } = cancel.getBoundingClientRect();
            const hit = document.elementFromPoint(x + width / 2, y + height / 2);
            resolve(!hit ? "off screen" : cancel.contains(hit) ? "Cancel" : "nothing");
          }).observe(document.body, { childList: true, subtree: true }),
        ),
    );
    await g.white.getByRole("button", { name: "Rematch" }).click();
    expect(await secondTapHits, "a double tap on Rematch doesn't take it straight back").toBe("nothing");
    await expect(g.black.getByText(`${g.whitePlayer.name} wants a rematch`)).toBeVisible();
    await g.white.getByRole("button", { name: "Cancel" }).click();
    for (const p of [g.white, g.black]) await expect(p.getByRole("button", { name: "Rematch", exact: true })).toBeVisible();
    await expect(g.white.getByText(/passed on a rematch/), "nobody turned it down").toHaveCount(0);

    await g.white.getByRole("button", { name: "Rematch" }).click();
    await g.black.getByRole("button", { name: "No thanks" }).click();
    await expect(g.white.getByText(`${g.blackPlayer.name} passed on a rematch.`)).toBeVisible();
    for (const p of [g.white, g.black])
      await expect(p.getByRole("button", { name: "Rematch", exact: true }), "either can ask again").toBeVisible();
  });

  test("someone else can watch a game but not touch it, with Stockfish's eval bar the players don't get", async ({ phones }) => {
    test.setTimeout(90_000);
    const g = await startClassic(phones);
    const boiler = await createPlayer("Boiler");
    const c = await phones.open({ player: boiler, push: "on" });
    await c.goto(`/chess/${g.id}`);
    await expect(c.getByText("You're watching.")).toBeVisible();
    const [blackBar, grid, whiteBar] = await Promise.all(
      [
        c.getByText(g.blackPlayer.name, { exact: true }),
        c.getByRole("grid", { name: "Classic chess board" }),
        c.getByText(g.whitePlayer.name, { exact: true }),
      ].map(async (l) => (await l.boundingBox())!),
    );
    expect(blackBar.y, "black's name is at the top, by black's pieces").toBeLessThan(grid.y);
    expect(whiteBar.y, "white's is under white's").toBeGreaterThan(grid.y + grid.height - 1);
    await c.getByRole("button", { name: "Menu", exact: true }).click();
    await expect(c.getByRole("dialog").getByRole("button", { name: "Share this game" })).toBeVisible();
    await expect(c.getByRole("dialog").getByRole("button", { name: "Resign" }), "watching isn't playing").toHaveCount(0);
    await c.getByRole("dialog").getByRole("button", { name: "Close" }).click();
    await expect(c.getByRole("dialog")).toHaveCount(0);
    await classicMove(g.white, "e2", "e4");
    await expect(c.getByLabel("Moves")).toContainText("e4");
    const bar = c.getByRole("meter", { name: "Evaluation" });
    await expect(bar, "the spectator gets Stockfish's eval bar beside the board").toBeVisible();
    await expect(bar, "Stockfish weighs in on the position after e4").toHaveAttribute("data-eval-ply", "1", { timeout: 30_000 });
    await expect(bar).toHaveAttribute("data-eval-bar", /^[+−]?\d+\.\d$/);
    await expect(g.white.getByRole("meter", { name: "Evaluation" }), "players never see the engine mid-game").toHaveCount(0);
    await expect(g.black.getByRole("meter", { name: "Evaluation" })).toHaveCount(0);
    const board = (await c.getByRole("grid", { name: "Classic chess board" }).boundingBox())!;
    const beside = (await bar.boundingBox())!;
    expect(beside.x + beside.width, "the bar sits left of the board").toBeLessThanOrEqual(board.x);
    expect(Math.abs(beside.height - board.height), "the bar is as tall as the board").toBeLessThan(2);
    await c.getByRole("button", { name: "Previous move" }).click();
    await c.getByRole("button", { name: "Analysis board" }).click();
    await expect.poll(() => pieceOn(c, "wP", "e2"), "it starts from the position they were looking at").toBe(true);
    await expect(c.locator("[data-next-step]")).toHaveText("White to move");
    await expect(bar).toHaveCount(0);
  });

  test("landscape: classic, 4-player and real-time boards fill the height with everything else beside them", async ({ phones }) => {
    const [shlok, chris, sam, alex] = await Promise.all(["Shlok", "Chris", "Sam", "Alex"].map((n) => createPlayer(n)));
    const page = await phones.open({ player: shlok, push: "on" });
    await page.setViewportSize(LANDSCAPE);
    await page.goto("/");
    await simulateSafeAreas(page, SAFE_LANDSCAPE);
    const open = async (id: string) => {
      await page.goto(`/chess/${id}`);
      await rotate(page, "landscape");
    };
    const fitsBesideTheBoard = async (board: string) => {
      await ready(page);
      await expectFitsScreen(page);
      const grid = (await page.getByRole("grid", { name: board }).boundingBox())!;
      expect(grid.height, "the board fills the height").toBeGreaterThan(LANDSCAPE.height * 0.8);
      const menu = (await page.getByRole("button", { name: "Menu" }).boundingBox())!;
      expect(menu.x, "the menu sits beside the board").toBeGreaterThan(grid.x + grid.width);
    };

    const classic = await admin().action(anyApi.testing.startMatch, { mode: "chess:classic", a: shlok.userId, b: chris.userId });
    await open(classic);
    await fitsBesideTheBoard("Classic chess board");
    await tapMove(page, "e2", "e4");
    await expect(page.getByRole("button", { name: /^Confirm/ })).toBeVisible();
    await holdsStill(page);
    await expectFitsScreen(page);
    await page.getByRole("button", { name: /^Confirm/ }).click();
    await expect(page.getByLabel("Moves")).toContainText("e4");
    await fitsBesideTheBoard("Classic chess board");

    const four = await admin().action(anyApi.testing.startFour, {
      mode: "chess:four",
      players: [shlok, chris, sam, alex].map((p) => p.userId),
    });
    await open(four);
    await fitsBesideTheBoard("4-player chess board");
    await expect(page.getByText("Your move")).toBeVisible();
    await tapMove(page, "e2", "e4");
    await expect(page.getByRole("button", { name: /^Confirm/ })).toBeVisible();
    await holdsStill(page);
    await expectFitsScreen(page);

    const realtime = await admin().action(anyApi.testing.startMatch, { mode: "chess:realtime", a: shlok.userId, b: chris.userId });
    await open(realtime);
    await expect(page.getByText(/Waiting for Chris/)).toBeVisible();
    await fitsBesideTheBoard("Real-time chess board");
  });
});
