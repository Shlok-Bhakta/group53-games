import type { Page } from "@playwright/test";
import { anyApi } from "convex/server";
import { admin, createPlayer, expect, fillLobby, getMatch, holdsStill, matchIdOf, openLobby, test, type Phones } from "./fixtures";
import { LANDSCAPE, SAFE_LANDSCAPE, expectFitsScreen, simulateSafeAreas } from "./landscape";

const setRack = (id: string, userId: string, letters: string) => admin().mutation(anyApi.testing.setRack, { id, userId, letters });

async function rackShows(page: Page, letters: string) {
  const names = () =>
    page
      .getByLabel("Your tiles")
      .getByRole("button")
      .evaluateAll((els) => els.map((el) => el.getAttribute("aria-label")));
  await expect.poll(names, `the rack shows ${letters}`).toEqual([...letters].map((l) => `Tile ${l}`));
  await holdsStill(page);
}

async function place(page: Page, letter: string, x: number, y: number) {
  await page
    .getByRole("button", { name: letter === "?" ? "Blank tile" : `Tile ${letter}` })
    .first()
    .click();
  await tapSquare(page, x, y);
}
async function squareOnScreen(page: Page, x: number, y: number) {
  const board = page.getByRole("group", { name: "Board" });
  const box = (await board.boundingBox())!;
  const pt = await board.evaluate(
    (el, [x, y, size]) => {
      const layer = el.firstElementChild as HTMLElement;
      const m = new DOMMatrix(getComputedStyle(layer).transform);
      const base = layer.offsetWidth / size;
      return { x: m.e + (x + 0.5) * base * m.a, y: m.f + (y + 0.5) * base * m.d };
    },
    [x, y, 15] as const,
  );
  return { x: box.x + pt.x, y: box.y + pt.y };
}
async function tapSquare(page: Page, x: number, y: number) {
  const pt = await squareOnScreen(page, x, y);
  await page.mouse.click(pt.x, pt.y);
}
async function panBoard(page: Page, dx: number, dy: number) {
  const rail = (await page.locator("[data-floating-bar]").boundingBox())!;
  const dock = (await page.locator("[data-dock]").boundingBox())!;
  const from = { x: (rail.x + rail.width + dock.x + dock.width) / 2, y: dock.y / 2 };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 10 });
  await page.mouse.up();
}

const sounds = (page: Page) => page.evaluate(() => (window as unknown as { __sfx: string[] }).__sfx);

async function twoPhones(phones: Phones) {
  const [a, b] = await Promise.all([createPlayer("Shlok"), createPlayer("Chris")]);
  const [pa, pb] = await Promise.all([phones.open({ player: a, push: "on" }), phones.open({ player: b, push: "on" })]);
  return { a, b, pa, pb };
}

async function twoPlayerGame(phones: Phones, mode = "classic") {
  const { a, b, pa, pb } = await twoPhones(phones);
  const id = await openLobby(pa, "scrabble", mode);
  await fillLobby(pa, [pb]);
  await expect(pa.getByRole("group", { name: "Board" })).toBeVisible();
  await expect(pb.getByRole("group", { name: "Board" })).toBeVisible();
  const m = await getMatch(id);
  const first = m.players[0].userId === a.userId ? { player: a, page: pa } : { player: b, page: pb };
  const second = first.player === a ? { player: b, page: pb } : { player: a, page: pa };
  return { id, first, second };
}

test.describe("Scrabble", () => {
  test("the game card opens the Scrabble page with its two modes", async ({ phones }) => {
    const me = await createPlayer("Shlok");
    const page = await phones.open({ player: me, push: "on" });
    await page.goto("/games");
    await page.getByRole("link", { name: "Play Scrabble" }).click();
    await expect(page).toHaveURL(/\/scrabble$/);
    await expect(page.getByRole("region", { name: "Async" }).getByRole("link")).toHaveText([/2–8/]);
    await expect(page.getByRole("region", { name: "Real-time" }).getByRole("link")).toHaveText([/2–8/]);
    await page.getByRole("region", { name: "Real-time" }).getByRole("link").click();
    await expect(page.getByRole("heading", { name: "Live", level: 1 })).toBeVisible();
    await expect(page.getByText("Each turn has a 90-second timer.")).toBeVisible();
    await page.getByRole("button", { name: "Settings" }).click();
    await page.getByRole("radiogroup", { name: "Turn timer" }).getByRole("radio", { name: "30s" }).click();
    await expect(page.getByText("Each turn has a 30-second timer.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Settings" })).toContainText("30s turns");
    await page.getByRole("button", { name: "Open a game" }).click();
    await expect(page.getByRole("heading", { name: "Waiting for players" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Needs 2 to start" })).toBeDisabled();
    expect((await getMatch(matchIdOf(page))).settings).toEqual({ turnTime: 30 });
  });

  test("the host's setting changes show up live in everyone's lobby", async ({ phones }) => {
    const { pa, pb } = await twoPhones(phones);
    const id = await openLobby(pa, "scrabble", "classic");
    await pb.goto(`/scrabble/${id}?accept=1`);
    await expect(pb.getByRole("heading", { name: "Waiting for Shlok to start" })).toBeVisible();
    await pa.getByRole("button", { name: "Settings" }).click();
    await pa.getByRole("radiogroup", { name: "Board" }).getByRole("radio", { name: "21×21" }).click();
    await pa.getByRole("radiogroup", { name: "Rules" }).getByRole("radio", { name: "Letter League" }).click();
    await pa.getByRole("radiogroup", { name: "Word list" }).getByRole("radio", { name: "Expanded" }).click();
    await expect(pb.getByRole("list", { name: "Settings" })).toHaveText(/21×21 board.*Letter League rules.*Expanded words/);
    await pa.getByRole("button", { name: "Start with 2" }).click();
    await expect(pb.getByRole("group", { name: "Board" })).toBeVisible();
    const match = await getMatch(id);
    expect(match.state.size).toBe(21);
    expect(match.settings.words).toBe(1);
  });

  test("two phones play words, plans survive a reload, and the other phone sees it all live", async ({ phones }) => {
    const { id, first, second } = await twoPlayerGame(phones);
    await setRack(id, first.player.userId, "CATSDOG");
    await setRack(id, second.player.userId, "ZORPHIE");
    const p1 = first.page;
    const p2 = second.page;
    await expect(p1.getByText("Your turn")).toBeVisible();
    await expect(p2.getByText(/is on it|Waiting for/)).toBeVisible();

    await place(p1, "C", 6, 7);
    await place(p1, "A", 7, 7);
    await place(p1, "T", 8, 7);
    await expect(p1.getByRole("button", { name: "Play CAT for 10" })).toBeEnabled();
    expect(await sounds(p1)).toEqual(expect.arrayContaining(["pick", "place"]));
    await expect.poll(() => p1.evaluate(() => (window as unknown as { __music?: string }).__music)).toBe("53_1");
    await expect(p2.locator("[data-ghost]")).toHaveCount(3);
    await expect(p2.locator('[data-ghost="7,7"]')).toBeVisible();
    expect((await p2.locator("[data-ghost]").allTextContents()).join("")).toBe("");
    await p1.reload();
    await expect(p1.getByRole("button", { name: "Play CAT for 10" })).toBeEnabled();
    await p1.getByRole("button", { name: "Play CAT for 10" }).click();
    await expect.poll(() => sounds(p1)).toContain("play");

    await expect(p2.locator('[data-cell="7,7"]')).toHaveAttribute("data-letter", "A");
    await expect(p2.locator("[data-ghost]")).toHaveCount(0);
    await expect.poll(() => sounds(p2)).toEqual(expect.arrayContaining(["land", "turn"]));
    await expect(p2.getByText("Your turn")).toBeVisible();
    await p2.getByRole("button", { name: "Menu" }).click();
    await expect(p2.getByRole("list", { name: "Scores" }).getByLabel("10 points")).toBeVisible();
    await p2.keyboard.press("Escape");
    await expect(p1.getByLabel("Your tiles").getByRole("button")).toHaveCount(7);

    await place(p2, "Z", 7, 8);
    await place(p2, "R", 7, 9);
    await expect(p2.getByRole("button", { name: "AZR isn't a word" })).toBeDisabled();
    await p2.getByRole("button", { name: "Recall tiles" }).click();
    await place(p2, "H", 7, 6);
    await tapSquare(p2, 7, 6);
    await expect(p2.getByRole("button", { name: "Tile H" })).toBeVisible();

    await place(p1, "S", 9, 7);
    await expect(p1.getByRole("button", { name: "Planned: CATS, 6" })).toBeDisabled();
  });

  test("a game link opened in Discord's browser sends the game to your phone", async ({ phones }) => {
    const { pa } = await twoPhones(phones);
    await createPlayer("Sam");
    const id = await openLobby(pa, "scrabble", "classic");

    const link = await phones.open({
      installed: false,
      context: {
        viewport: { width: 393, height: 852 },
        isMobile: true,
        hasTouch: true,
        userAgent:
          "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Discord/250.0",
      },
    });
    await link.goto(`/scrabble/${id}?accept=1`);
    await expect(link.getByRole("heading", { name: "Shlok wants Scrabble" })).toBeVisible();
    await link.getByRole("button", { name: "I'm Chris" }).click();
    await expect(link.getByRole("status")).toHaveText("Sent to your phone. Tap the notification to jump in.");
    if (process.env.SCREENS) await link.screenshot({ path: "e2e/.state/screens/scrabble-link.png", fullPage: true });
    await link.getByRole("button", { name: "I'm Sam" }).click();
    await expect(link.getByRole("status")).toContainText("Your notifications are off");
    await expect(link.getByRole("heading", { name: /New here/ })).toBeVisible();
  });

  test("the board fills the screen; the dock has the bag, Swap, Play and Shuffle, and the menu has scores, words and Resign", async ({
    phones,
  }) => {
    const { id, first, second } = await twoPlayerGame(phones);
    const p = first.page;
    const board = (await p.getByRole("group", { name: "Board" }).boundingBox())!;
    expect(board.width).toBeGreaterThanOrEqual(390);
    expect(board.height).toBeGreaterThan(500);
    const dock = p.getByLabel("Your tiles").locator("..");
    await expect(dock.getByRole("button", { name: /^Bag, \d+ left$/ })).toBeVisible();
    await expect(dock.getByRole("button", { name: "Swap or pass" })).toBeVisible();
    await expect(dock.getByRole("button", { name: "Shuffle tiles" })).toBeVisible();
    await expect(p.getByRole("button", { name: "Resign" })).toHaveCount(0);

    await p.getByRole("button", { name: /^Bag/ }).click();
    await expect(p.getByRole("heading", { name: "86 in the bag" })).toBeVisible();
    await expect(p.getByRole("list", { name: "Unseen letters" }).getByRole("listitem")).toHaveCount(27);
    await p.keyboard.press("Escape");

    await p.getByRole("button", { name: "Swap or pass" }).click();
    await p.getByRole("button", { name: "Pass turn" }).click();
    await expect(second.page.getByText("Your turn")).toBeVisible();

    await setRack(id, second.player.userId, "CATSXYZ");
    await rackShows(second.page, "CATSXYZ");
    await place(second.page, "C", 6, 7);
    await place(second.page, "A", 7, 7);
    await place(second.page, "T", 8, 7);
    await second.page.getByRole("button", { name: "Play CAT for 10" }).click();

    await p.getByRole("button", { name: "Menu" }).click();
    const menu = p.getByRole("dialog");
    await expect(menu.getByRole("list", { name: "Scores" }).getByRole("listitem")).toHaveCount(2);
    await expect(menu.getByRole("list", { name: "Scores" }).locator('[aria-current="true"]')).toContainText("Your turn");
    await expect(menu.getByRole("region", { name: "Words played" }).getByRole("button", { name: "CAT" })).toBeVisible();
    await expect(menu.getByRole("region", { name: "Game settings" })).toContainText("Tiles in hand");
    await expect(menu.getByRole("button", { name: "Resign" })).toBeVisible();
  });

  test("tiles drag from the rack onto the board and back", async ({ phones }) => {
    const { id, first } = await twoPlayerGame(phones);
    await setRack(id, first.player.userId, "HIXYZQJ");
    const p = first.page;
    await rackShows(p, "HIXYZQJ");
    const tile = p.getByRole("button", { name: "Tile H" });
    const from = (await tile.boundingBox())!;
    const board = (await p.getByRole("group", { name: "Board" }).boundingBox())!;
    const target = await p.getByRole("group", { name: "Board" }).evaluate((el) => {
      const layer = el.firstElementChild as HTMLElement;
      const m = new DOMMatrix(getComputedStyle(layer).transform);
      const base = layer.offsetWidth / 15;
      return { x: m.e + 7.5 * base * m.a, y: m.f + 7.5 * base * m.d };
    });
    await p.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await p.mouse.down();
    for (let i = 1; i <= 8; i++)
      await p.mouse.move(from.x + ((board.x + target.x - from.x) * i) / 8, from.y + ((board.y + target.y - from.y) * i) / 8);
    await p.mouse.up();
    await expect(p.locator('[data-draft][data-cell="7,7"]')).toHaveAttribute("data-letter", "H");
    await place(p, "I", 8, 7);
    await expect(p.getByRole("button", { name: "Play HI for 10" })).toBeEnabled();
  });

  test("on its side, the board sits between the side rail and the dock, every corner pans into the open, and words play", async ({
    phones,
  }) => {
    const { id, first, second } = await twoPlayerGame(phones);
    await setRack(id, first.player.userId, "CATSDOG");
    const p = first.page;
    await p.setViewportSize(LANDSCAPE);
    await simulateSafeAreas(p, SAFE_LANDSCAPE);
    await rackShows(p, "CATSDOG");
    await expectFitsScreen(p);

    const rail = (await p.locator("[data-floating-bar]").boundingBox())!;
    const dock = (await p.locator("[data-dock]").boundingBox())!;
    expect(rail.height, "the top bar turns into a rail down the left").toBeGreaterThan(rail.width);
    expect(dock.x, "the dock sits right of the rail").toBeGreaterThan(rail.x + rail.width);
    const open = { left: rail.x + rail.width, right: dock.x + dock.width, bottom: dock.y };
    const inOpen = async (x: number, y: number) => {
      const pt = await squareOnScreen(p, x, y);
      return pt.x > open.left && pt.x < open.right && pt.y > 0 && pt.y < open.bottom;
    };

    await panBoard(p, 900, 900);
    await expect.poll(() => inOpen(0, 0), "the top-left square pans out from under the rail").toBe(true);
    await panBoard(p, -900, -900);
    await expect.poll(() => inOpen(14, 14), "the bottom-right square pans out from above the dock").toBe(true);
    await panBoard(p, 100, 230);
    await expect.poll(() => inOpen(7, 7)).toBe(true);
    await holdsStill(p);

    await place(p, "C", 6, 7);
    await place(p, "A", 7, 7);
    await place(p, "T", 8, 7);
    await p.getByRole("button", { name: "Play CAT for 10" }).click();
    await expect(second.page.locator('[data-cell="7,7"]')).toHaveAttribute("data-letter", "A");
    await expect(second.page.getByText("Your turn")).toBeVisible();
    await holdsStill(p);
    await expectFitsScreen(p);
  });

  test("live games show the turn clock and skip you when it runs out", async ({ phones }) => {
    const { id, first, second } = await twoPlayerGame(phones, "live");
    await expect(first.page.getByLabel(/seconds left/)).toBeVisible();
    await expect(second.page.getByLabel(/seconds left/)).toBeVisible();
    await expect(first.page.getByText("Your turn")).toBeVisible();
    await admin().mutation(anyApi.scrabble.turnTimeout, { id, moveCount: 0 });
    await expect(second.page.getByText("Your turn")).toBeVisible();
    await expect(first.page.getByText(/ran out of time/)).toBeVisible();
  });
});
