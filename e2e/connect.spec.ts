import type { Page } from "@playwright/test";
import { createPlayer, expect, getMatch, holdsStill, ready, readyForShot, startDuel, test } from "./fixtures";
import { PORTRAIT, SAFE_LANDSCAPE, SAFE_PORTRAIT, expectFitsScreen, rotate, simulateSafeAreas } from "./landscape";

const GAME = { mode: "connect:classic", path: "/connect4" };
const board = (page: Page) => page.getByRole("grid", { name: "Connect Four board" });
const column = (page: Page, n: number) => page.getByRole("gridcell", { name: `Column ${n}`, exact: true });
const mover = (page: Page) => page.locator("[data-duel-seat=me][data-up]");
const result = (page: Page) => page.getByRole("region", { name: "Result" });
const movesOf = async (id: string) => (await getMatch(id)).state.moves as { kind: string; col: number }[];

const shot = async (page: Page, name: string) => {
  if (!process.env.SCREENS) return;
  await readyForShot(page);
  await page.screenshot({ path: `e2e/.state/screens/connect-${name}.png` });
};

async function drop(page: Page, n: number) {
  await expect(mover(page)).toBeVisible();
  const before = Number(await board(page).getAttribute("data-moves"));
  await column(page, n).click();
  await expect(board(page)).toHaveAttribute("data-moves", String(before + 1));
}

async function dropAll(pages: [Page, Page], columns: number[]) {
  for (const [i, n] of columns.entries()) await drop(pages[i % 2], n);
}

test("the mode page has one switch for Pop Out, and finding a game seats you both", async ({ phones }) => {
  const [me, chris] = [await createPlayer("Shlok"), await createPlayer("Chris")];
  const page = await phones.open({ player: me, push: "on" });
  await page.goto("/games");
  await page.getByRole("link", { name: "Connect Four" }).click();
  await ready(page);
  await page.getByRole("switch", { name: "Pop Out" }).click();
  await shot(page, "mode");
  await page.getByRole("button", { name: "Find a game" }).click();
  const guest = await phones.open({ player: chris, push: "on" });
  await guest.goto("/connect4");
  await guest.getByRole("button", { name: "Join a game" }).click();
  for (const p of [page, guest]) await expect(board(p)).toBeVisible();
  await expect(page.getByRole("button", { name: "Pop", exact: true })).toBeVisible();
});

for (const colorScheme of ["dark", "light"] as const)
  test(`a game to four in a row on two ${colorScheme} phones`, async ({ phones }) => {
    const { id, first, second } = await startDuel(phones, GAME, undefined, { colorScheme });
    await first.setViewportSize(PORTRAIT);
    await simulateSafeAreas(first, SAFE_PORTRAIT);
    await expect(mover(first)).toBeVisible();
    await shot(first, `start-${colorScheme}`);
    await column(second, 1).click();
    expect(await movesOf(id), "a tap off turn does nothing").toHaveLength(0);

    await dropAll([first, second], [4, 4, 3, 5]);
    await expect(board(second)).toHaveAttribute("data-discs", "4");
    await expect(mover(first)).toBeVisible();

    const box = (await column(first, 2).boundingBox())!;
    await first.mouse.move(box.x + box.width / 2, box.y + 200);
    await first.mouse.down();
    await expect(first.locator("[data-ghost]")).toHaveAttribute("data-ghost", "1");
    await shot(first, `aim-${colorScheme}`);
    await first.mouse.move(box.x + box.width / 2, PORTRAIT.height - 20);
    await expect(first.locator("[data-ghost]")).toHaveCount(0);
    await first.mouse.move(box.x + box.width / 2, box.y + 200);
    await expect(first.locator("[data-ghost]")).toHaveAttribute("data-ghost", "1");
    await first.mouse.move(1, box.y + 200);
    await expect(first.locator("[data-ghost]"), "off the side counts too").toHaveCount(0);
    await first.mouse.up();
    expect(await movesOf(id), "letting go off the board changes your mind").toHaveLength(4);

    await dropAll([first, second], [2, 6, 1]);
    for (const p of [first, second]) await expect(result(p)).toBeVisible();
    await expect(result(first).getByRole("heading", { name: "You won" })).toBeAttached();
    await expect(result(second).getByRole("heading", { name: "You lost" })).toBeAttached();
    await expect(result(second), "the board already says why").not.toContainText("in a row");
    await shot(first, `won-${colorScheme}`);
    await shot(second, `lost-${colorScheme}`);
    await holdsStill(first);
    await expectFitsScreen(first, SAFE_PORTRAIT);
    await expect(first.getByRole("button", { name: "Rematch" }), "the way on is on screen without scrolling").toBeInViewport({ ratio: 1 });
    await first.getByRole("button", { name: "Rematch" }).click();
    await second.getByRole("button", { name: "Accept rematch" }).click();
    await expect(board(first)).toHaveAttribute("data-moves", "0");
    await expect(mover(second), "the other one starts the rematch").toBeVisible();
  });

test("Pop takes your own bottom disc, and everything above it falls", async ({ phones }) => {
  const { id, first, second } = await startDuel(phones, GAME, { pop: 1, size: 9 });
  const pop = first.getByRole("button", { name: "Pop", exact: true });
  await expect(pop).toBeDisabled();
  await dropAll([first, second], [1, 1]);
  await pop.click();
  await expect(pop).toHaveAttribute("aria-pressed", "true");
  await shot(first, "pop");
  await column(first, 5).click();
  await expect(pop, "a column with nothing of yours to pop changes nothing").toHaveAttribute("aria-pressed", "true");
  await column(first, 1).click();
  await expect(board(second)).toHaveAttribute("data-moves", "3");
  await expect(board(second)).toHaveAttribute("data-discs", "1");
  await expect(second.locator("[data-marked]"), "the popped column is marked").toHaveAttribute("data-marked", "0");
  expect((await movesOf(id)).at(-1)).toEqual({ kind: "pop", col: 0 });
});

test("on its side the board, players, pop and result all fit", async ({ phones }) => {
  const { first, second } = await startDuel(phones, GAME, { pop: 1 });
  await simulateSafeAreas(first, SAFE_LANDSCAPE);
  await rotate(first, "landscape");
  await dropAll([first, second], [4, 1]);
  await expect(mover(first)).toBeVisible();
  await holdsStill(first);
  await expectFitsScreen(first);
  await shot(first, "landscape");
  await dropAll([first, second], [4, 1, 4, 1, 4]);
  await expect(first.getByRole("button", { name: "Rematch" })).toBeVisible();
  await holdsStill(first);
  await expectFitsScreen(first);
  await shot(first, "landscape-won");
});
