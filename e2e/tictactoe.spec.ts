import type { Page } from "@playwright/test";
import { megaBoard, openCells, play, squareName, ticRules, type TicState } from "../convex/tictactoe/engine";
import { createPlayer, expect, getMatch, holdsStill, ready, readyForShot, startDuel, test } from "./fixtures";
import { PORTRAIT, SAFE_LANDSCAPE, SAFE_PORTRAIT, expectFitsScreen, rotate, simulateSafeAreas } from "./landscape";

const GAME = { mode: "tictactoe:classic", path: "/tictactoe" };
const mover = (page: Page) => page.locator("[data-duel-seat=me][data-up]");
const square = (page: Page, i: number) =>
  page.getByRole("group", { name: "Board" }).getByRole("button", { name: squareName(i), exact: true });
const mega = (page: Page) => page.getByRole("grid", { name: "Mega board" });
const cell = (page: Page, i: number) => mega(page).locator(`[data-cell="${i}"]`);
const result = (page: Page) => page.getByRole("region", { name: "Result" });
const movesOf = async (id: string) => (await getMatch(id)).state.moves as number[];

const shot = async (page: Page, name: string) => {
  if (!process.env.SCREENS) return;
  await readyForShot(page);
  await page.screenshot({ path: `e2e/.state/screens/tictactoe-${name}.png` });
};

async function playAll(pages: [Page, Page], cells: number[], from = 0) {
  for (const [i, c] of cells.entries()) {
    const page = pages[(from + i) % 2];
    await expect(mover(page)).toBeVisible();
    await square(page, c).click();
    await expect(mover(page)).toHaveCount(0);
  }
}

async function playMega(pages: [Page, Page], cells: number[], from = 0) {
  for (const [i, c] of cells.entries()) {
    const page = pages[(from + i) % 2];
    await expect(mega(page)).toHaveAttribute("data-moves", String(from + i));
    await expect(mover(page)).toBeVisible();
    await cell(page, c).click();
    await expect(mega(page)).toHaveAttribute("data-moves", String(from + i + 1));
  }
}

function shortestMegaWin() {
  const rules = ticRules({ mega: 1 });
  let n = 7;
  let best: number[] = [];
  for (let game = 0; game < 300; game++) {
    let s: TicState = { moves: [] };
    while (!megaBoard(s).end) {
      const open = openCells(s, rules);
      n = (n * 48271) % 2147483647;
      s = play(s, rules, open[n % open.length]);
    }
    if (megaBoard(s).end!.reason === "line" && (!best.length || s.moves.length < best.length)) best = s.moves;
  }
  return best;
}

test("Mega is a switch on the one Tic-Tac-Toe page, and hides what it doesn't use", async ({ phones }) => {
  const [me, chris] = [await createPlayer("Shlok"), await createPlayer("Chris")];
  const page = await phones.open({ player: me, push: "on" });
  await page.goto("/games");
  await page.getByRole("link", { name: "Tic-Tac-Toe" }).click();
  await ready(page);
  await expect(page.getByRole("switch", { name: "Oldest piece vanishes" })).toBeChecked();
  await shot(page, "mode");
  await page.getByRole("switch", { name: "Mega" }).click();
  await expect(page.getByRole("switch", { name: "Oldest piece vanishes" })).toHaveCount(0);
  await page.getByRole("button", { name: "Find a game" }).click();
  await expect(page.getByRole("switch", { name: "Mega" })).toBeChecked();
  const guest = await phones.open({ player: chris, push: "on" });
  await guest.goto("/tictactoe");
  await guest.getByRole("button", { name: "Join a game" }).click();
  for (const p of [page, guest]) await expect(mega(p)).toBeVisible();
});

for (const colorScheme of ["dark", "light"] as const)
  test(`pieces vanish and three in a row wins on two ${colorScheme} phones`, async ({ phones }) => {
    const { first, second } = await startDuel(phones, GAME, undefined, { colorScheme });
    await first.setViewportSize(PORTRAIT);
    await simulateSafeAreas(first, SAFE_PORTRAIT);
    await playAll([first, second], [0, 1, 4, 7, 5, 3]);
    await expect(mover(first)).toBeVisible();
    await shot(first, `fading-${colorScheme}`);
    await playAll([first, second], [2], 6);
    for (const p of [first, second]) await expect(square(p, 0), "the first piece is gone").not.toHaveAttribute("data-mark");
    await playAll([first, second], [0, 8], 7);
    for (const p of [first, second]) await expect(p.locator("[data-strike]")).toBeVisible();
    await expect(result(first).getByRole("heading", { name: "You won" })).toBeAttached();
    await expect(result(second), "the board already says why").not.toContainText("in a row");
    await shot(first, `won-${colorScheme}`);
    await holdsStill(first);
    await expectFitsScreen(first, SAFE_PORTRAIT);
    await expect(first.getByRole("button", { name: "Rematch" }), "the way on is on screen without scrolling").toBeInViewport({ ratio: 1 });
  });

for (const colorScheme of ["dark", "light"] as const)
  test(`a whole Mega game on two ${colorScheme} phones`, async ({ phones }) => {
    test.setTimeout(90_000);
    const { id, first, second } = await startDuel(phones, GAME, { mega: 1 }, { colorScheme });
    await first.setViewportSize(PORTRAIT);
    await simulateSafeAreas(first, SAFE_PORTRAIT);
    const moves = shortestMegaWin();
    await playMega([first, second], moves.slice(0, 1));
    const sent = moves[0] % 9;
    await expect(mega(second).locator("[data-live]")).toHaveCount(1);
    await expect(mega(second).locator("[data-live]")).toHaveAttribute("data-board", String(sent));
    await holdsStill(second);
    await cell(second, ((sent + 4) % 9) * 9).click();
    expect(await movesOf(id), "a board you weren't sent to ignores taps").toHaveLength(1);
    await playMega([first, second], moves.slice(1, -3), 1);
    await shot(moves.length % 2 ? first : second, `mega-${colorScheme}`);
    await playMega([first, second], moves.slice(-3), moves.length - 3);
    for (const p of [first, second]) await expect(result(p)).toBeVisible();
    await shot(first, `mega-over-${colorScheme}`);
    await holdsStill(first);
    await expectFitsScreen(first, SAFE_PORTRAIT);
    await expect(first.getByRole("button", { name: "Rematch" }), "the way on is on screen without scrolling").toBeInViewport({ ratio: 1 });
  });

test("on its side both boards fit, with the result beside them", async ({ phones }) => {
  const { first, second } = await startDuel(phones, GAME);
  await simulateSafeAreas(first, SAFE_LANDSCAPE);
  await rotate(first, "landscape");
  await playAll([first, second], [0, 3, 1, 4]);
  await expect(mover(first)).toBeVisible();
  await holdsStill(first);
  await expectFitsScreen(first);
  await shot(first, "landscape");
  await playAll([first, second], [2], 4);
  await expect(first.getByRole("button", { name: "Rematch" })).toBeVisible();
  await holdsStill(first);
  await expectFitsScreen(first);
});

test("Mega fits on its side too", async ({ phones }) => {
  const { first, second } = await startDuel(phones, GAME, { mega: 1 });
  await simulateSafeAreas(second, SAFE_LANDSCAPE);
  await rotate(second, "landscape");
  await playMega([first, second], [40]);
  await expect(mover(second)).toBeVisible();
  await holdsStill(second);
  await expectFitsScreen(second);
  await shot(second, "mega-landscape");
});
