import type { Page } from "@playwright/test";
import { anyApi } from "convex/server";
import { admin, createPlayer, expect, fillLobby, getMatch, holdsStill, ready, readyForShot, resign, test, type Phones } from "./fixtures";
import { excuse } from "./rules";
import { SAFE_LANDSCAPE, SAFE_PORTRAIT, expectFitsScreen, rotate, simulateSafeAreas } from "./landscape";

type Wordle = {
  round: number;
  players: { rows: number; coins: number; done: boolean; won: boolean; picked: boolean; effects: { item: string }[] }[];
};
const stateOf = async (id: string) => (await getMatch(id)).state as Wordle;
const answerOf = (id: string): Promise<string> => admin().query(anyApi.testing.wordleWord, { id });
const SHOTS = !!process.env.SCREENS;
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  await readyForShot(page);
  await page.screenshot({ path: `e2e/.state/screens/wordle-${name}.png` });
};
const WRONG = ["pious", "ghost", "flame", "brick", "shard", "dumpy"];

async function startGame(phones: Phones, settings: Record<string, number> = {}, names = ["Shlok", "Chris"]) {
  const players = await Promise.all(names.map((n) => createPlayer(n)));
  const pages = await Promise.all(players.map((p) => phones.open({ player: p, push: "on" })));
  const id: string = await admin().mutation(anyApi.testing.openLobbyAs, { userId: players[0].userId, mode: "wordle:classic", settings });
  await pages[0].goto(`/wordle/${id}`);
  await expect(pages[0].getByRole("heading", { name: "Waiting for players" })).toBeVisible();
  await fillLobby(pages[0], pages.slice(1));
  for (const p of pages) await expect(p.getByRole("group", { name: "Keyboard" })).toBeVisible({ timeout: 20_000 });
  const m = await getMatch(id);
  const seatOf = (i: number) => m.players.findIndex((x: { userId: string }) => x.userId === players[i].userId);
  return { id, pages, players, seatOf };
}

async function type(page: Page, word: string) {
  const keys = page.getByRole("group", { name: "Keyboard" });
  for (const ch of word) await keys.getByRole("button", { name: ch.toUpperCase(), exact: true }).click();
  await keys.getByRole("button", { name: "Enter" }).click();
}

async function guessOn(page: Page, id: string, seat: number, word: string) {
  const before = (await stateOf(id)).players[seat].rows;
  await type(page, word);
  await expect.poll(async () => (await stateOf(id)).players[seat].rows).toBe(before + 1);
  await expect(page.getByRole("grid", { name: "Your board" })).toHaveAttribute("data-played", String(before + 1));
}

test("PvP Wordle is retired: folded away on Games, and its page opens no new games", async ({ phones }) => {
  const page = await phones.open({ player: await createPlayer("Shlok"), push: "on" });
  await page.goto("/games");
  await expect(page.getByRole("heading", { name: "Scrabble" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "PvP Wordle" })).toHaveCount(0);
  const shelf = page.getByRole("region", { name: "Retired games" });
  await shelf.getByRole("button", { name: "Retired" }).click();
  await expect(shelf.getByRole("heading", { name: "PvP Wordle" })).toBeVisible();
  await shelf.getByRole("link", { name: "Past PvP Wordle games" }).click();
  await expect(page).toHaveURL(/\/wordle$/);
  await expect(page.getByRole("button", { name: "Retired" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Open a game" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Challenge" })).toHaveCount(0);
  await ready(page);
  await shot(page, "mode");
});

test("two phones: guesses land live, colors show once you're done, the shop's fog hits the next word", async ({ phones }) => {
  test.setTimeout(180_000);
  const { id, pages, seatOf } = await startGame(phones);
  const [pa, pb] = pages;
  excuse(pb, "text-uncovered");
  const [sa, sb] = [seatOf(0), seatOf(1)];
  const answer = await answerOf(id);
  const wrong = WRONG.filter((w) => w !== answer);

  await type(pa, "zzzzz");
  await expect(pa.getByText("Not in the word list.")).toBeVisible();
  expect((await stateOf(id)).players[sa].rows).toBe(0);
  for (let i = 0; i < 5; i++) await pa.getByRole("group", { name: "Keyboard" }).getByRole("button", { name: "Delete" }).click();

  await guessOn(pa, id, sa, wrong[0]);
  await expect(pb.locator(`[data-seat="${sa}"]`)).toHaveAttribute("data-rows", "1");
  await shot(pa, "playing");

  await guessOn(pa, id, sa, answer);
  await expect(pa.locator("[data-my-word]")).toHaveAttribute("data-my-word", "won");
  await expect(pb.locator(`[data-seat="${sa}"]`)).toHaveAttribute("data-done", "won");
  await expect(pa.locator(`[data-board-of="${sb}"] [data-marks]`)).toHaveAttribute("data-marks", "");

  await guessOn(pb, id, sb, wrong[1]);
  await expect(pa.locator(`[data-board-of="${sb}"] [data-marks]`)).not.toHaveAttribute("data-marks", "");
  await guessOn(pb, id, sb, answer);
  await expect(pb.locator(`[data-board-of="${sa}"] [data-marks]`)).toHaveAttribute("data-marks", /22222$/);
  await shot(pa, "done");

  const coins = (n: number) => ({ coins: n, earned: 0, startCoins: n });
  await admin().mutation(anyApi.testing.wordlePatch, {
    id,
    players: sa === 0 ? [coins(14), coins(40)] : [coins(40), coins(14)],
    stock: [
      { item: "fog", left: 1 },
      { item: "clue", left: 2 },
      { item: "shield", left: 1 },
    ],
  });
  await pb.getByRole("button", { name: /^Shop/ }).click();
  await pb.getByRole("button", { name: /^Fog, / }).click();
  await pb.getByRole("button", { name: /^Buy 1 for / }).click();
  await expect.poll(async () => (await stateOf(id)).players[sb].picked).toBe(true);

  await pa.getByRole("button", { name: /^Shop/ }).click();
  await expect(pa.locator('[data-item="fog"]'), "a richer player's claim doesn't count against you").toHaveAttribute("data-left", "1");
  await pa.getByRole("button", { name: /^Clue, / }).click();
  await expect(pa.locator("[data-cart]")).toHaveAttribute("data-cart", "1");
  await expect(pa.getByRole("button", { name: /^Fog, / }), "Clue and Fog cost more than 14").toBeDisabled();
  await shot(pa, "shop");
  await pa.getByRole("button", { name: "Remove Clue" }).click();
  await pa.getByRole("button", { name: /^Fog, / }).click();
  await pa.getByRole("button", { name: /^Buy 1 for / }).click();
  await expect.poll(async () => (await stateOf(id)).players[sb].picked, "Chris goes back to the shop").toBe(false);

  await expect(pb.getByRole("button", { name: /^Shop again/ })).toBeVisible();
  await pb.getByRole("button", { name: /^Shop again/ }).click();
  await expect(pb.locator("[data-lost]")).toBeVisible();
  await expect(pb.locator('[data-item="fog"]')).toHaveAttribute("data-left", "0");
  await shot(pb, "shop-again");
  await pb.getByRole("button", { name: "Pass", exact: true }).click();
  await expect.poll(async () => (await stateOf(id)).round).toBe(1);

  await expect(pb.locator("[data-incoming]")).toBeVisible();
  await expect(pb.locator("[data-incoming]")).toContainText(/fogged you/);
  const next = await answerOf(id);
  const misses = WRONG.filter((w) => w !== next);
  await guessOn(pb, id, sb, misses[0]);
  await guessOn(pb, id, sb, misses[1]);
  await expect(pb.locator("[data-fog]")).toHaveAttribute("data-fog", "1");
  await shot(pb, "fogged");

  const coinsBefore = (await stateOf(id)).players[sb].coins;
  await pb.getByRole("button", { name: "Cards" }).click();
  await shot(pb, "cards");
  await pb.getByRole("button", { name: /^Buy Hint now for / }).click();
  await expect.poll(async () => (await stateOf(id)).players[sb].coins).toBeLessThan(coinsBefore);
  await expect(pb.getByRole("gridcell", { name: /^Hint: [A-Z]$/ })).toBeVisible();

  await pa.getByRole("button", { name: "Menu" }).click();
  const menu = pa.getByRole("dialog", { name: "PvP Wordle" });
  const mine = menu.getByRole("region", { name: "Scores" }).getByRole("listitem").filter({ hasText: "You" });
  await expect(mine.getByLabel("1 of 5 words")).toBeVisible();
  await expect(mine).toContainText("· 2 guesses used");
  const words = menu.getByRole("region", { name: "Words so far" });
  await expect(words.locator(`[data-log-word="${answer}"]`)).toContainText("You");
  await expect(words.locator(`[data-log-word="${answer}"]`)).toContainText("Chris");
  await words.scrollIntoViewIfNeeded();
  await shot(pa, "log");
});

test("resigning is in the menu, and once you're out you watch", async ({ phones }) => {
  test.setTimeout(120_000);
  const { id, pages, seatOf } = await startGame(phones, {}, ["Shlok", "Chris", "Sam"]);
  const [pa] = pages;
  await pa.locator(`[data-seat="${seatOf(0)}"]`).click();
  await expect(pa.getByRole("dialog", { name: "You" })).toContainText("0 guesses so far");
  await expect(pa.getByRole("dialog", { name: "You" }).getByRole("button", { name: "Resign" })).toHaveCount(0);
  await pa.getByRole("button", { name: "Close" }).click();
  await expect(pa.getByRole("dialog", { name: "You" })).toHaveCount(0);
  await resign(pa);
  await expect(pa.getByText("You\u2019re out. Stick around to see who wins.")).toBeVisible();
  expect((await getMatch(id)).status).toBe("active");
});

test("a whole game to the result, then everyone's words in the log", async ({ phones }) => {
  test.setTimeout(120_000);
  const { id, pages, players } = await startGame(phones, { goal: 3, shop: 0 });
  for (let r = 0; r < 3; r++) {
    const answer = await answerOf(id);
    for (const p of players) await admin().mutation(anyApi.testing.wordleGuessAs, { id, userId: p.userId, word: answer });
  }
  await expect.poll(async () => (await getMatch(id)).status).toBe("finished");
  for (const p of pages) await expect(p.getByRole("region", { name: "Result" })).toBeVisible();
  await expect(pages[0].getByText(/^It was /)).toBeVisible();
  await shot(pages[0], "result");
});

test("on its side: the keyboard on the left, the board in the side column, all on screen", async ({ phones }) => {
  test.setTimeout(120_000);
  const { id, pages, seatOf } = await startGame(phones);
  const [pa] = pages;
  await simulateSafeAreas(pa, SAFE_LANDSCAPE);
  await rotate(pa, "landscape");
  await expect(pa.getByRole("group", { name: "Keyboard" })).toBeVisible();
  await holdsStill(pa);
  await expectFitsScreen(pa);
  const keys = (await pa.getByRole("group", { name: "Keyboard" }).boundingBox())!;
  const board = (await pa.getByRole("grid", { name: "Your board" }).boundingBox())!;
  expect(board.x, "the board sits right of the keyboard").toBeGreaterThan(keys.x + keys.width / 2);
  await shot(pa, "landscape");
  await guessOn(pa, id, seatOf(0), await answerOf(id));
  await expect(pa.locator("[data-my-word]")).toBeVisible();
  await holdsStill(pa);
  await expectFitsScreen(pa);
  await rotate(pa, "portrait");
  await holdsStill(pa);
  await expectFitsScreen(pa, SAFE_PORTRAIT);
});

test("wordle-screens", async ({ phones }) => {
  test.skip(!SHOTS, "Screenshots only");
  test.setTimeout(180_000);
  const { id, pages, players, seatOf } = await startGame(phones, {}, ["Shlok", "Chris", "Sam", "Alex"]);
  const [pa] = pages;
  const answer = await answerOf(id);
  for (const p of players.slice(1)) {
    for (const w of WRONG.filter((x) => x !== answer).slice(0, 2))
      await admin().mutation(anyApi.testing.wordleGuessAs, { id, userId: p.userId, word: w });
  }
  await guessOn(
    pa,
    id,
    seatOf(0),
    WRONG.find((w) => w !== answer)!,
  );
  await shot(pa, "four-playing");
  await pa.emulateMedia({ colorScheme: "light" });
  await shot(pa, "four-playing-light");
});
