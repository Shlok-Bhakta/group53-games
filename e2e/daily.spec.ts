import type { Page } from "@playwright/test";
import { anyApi } from "convex/server";
import { addDays } from "../convex/daily/days";
import { admin, createPlayer, expect, ready, test, type Phones, type Player } from "./fixtures";
import { SAFE_LANDSCAPE, expectFitsScreen, rotate, simulateSafeAreas } from "./landscape";

type Sent = { title: string; body: string; url: string; tag?: string };
const pushesOf = (p: Player): Promise<Sent[]> => admin().query(anyApi.testing.pushesOf, { userId: p.userId });

const utcToday = () => new Date().toISOString().slice(0, 10);

async function phoneOn(day: string, phones: Phones, player: Player) {
  const page = await phones.open({ player, push: "on" });
  await page.clock.setFixedTime(`${day}T12:00:00Z`);
  return page;
}

const SCRANDLE = (right: number, day: string) =>
  `${"🟩".repeat(right)}${"🟥".repeat(10 - right)} ${right}/10 | ${day} | https://scrandle.com`;

async function pasteBySheet(page: Page, text: string) {
  await page.getByRole("button", { name: "Paste result" }).click();
  const sheet = page.getByRole("dialog", { name: "Paste your result" });
  await sheet.getByRole("textbox", { name: "Result" }).fill(text);
  await sheet.getByRole("button", { name: "Post" }).click();
  await expect(sheet).toHaveCount(0);
}

test.describe("dailies", () => {
  test("a pasted result lands live on the other phone's Home, and beating someone pushes them", async ({ phones }) => {
    test.setTimeout(60_000);
    const day = utcToday();
    const [shlok, chris] = await Promise.all([createPlayer("Shlok"), createPlayer("Chris")]);
    const [a, b] = await Promise.all([phoneOn(day, phones, shlok), phoneOn(day, phones, chris)]);

    await b.goto("/");
    await ready(b);
    const strip = b.getByRole("region", { name: "Dailies" });
    await expect(strip.getByRole("button", { name: "Paste" })).toBeVisible();
    await strip.getByRole("link", { name: "Today's games" }).click();

    await expect(b).toHaveURL(/\/daily$/);
    await ready(b);
    await pasteBySheet(b, SCRANDLE(6, day));
    await expect(b.getByRole("list", { name: "Scrandle today" }).getByText("6/10")).toBeVisible();
    await b.goto("/");

    await a.goto("/daily");
    await ready(a);
    await pasteBySheet(a, SCRANDLE(9, day));
    await expect(a.getByRole("list", { name: "Scrandle today" }).locator("[data-entry=mine]")).toContainText("9/10");

    const card = strip.locator("[data-daily=scrandle]");
    await expect(card).toContainText("2 in");
    await expect(card.locator("[data-entry=theirs]").first()).toContainText("9/10");
    await expect
      .poll(() => pushesOf(chris))
      .toEqual([expect.objectContaining({ title: "Shlok beat your Scrandle", body: "9/10 vs your 6/10", url: "/daily/scrandle" })]);
    expect(await pushesOf(shlok)).toEqual([]);

    await expect(strip.getByRole("link", { name: "Today's games" })).toHaveCount(0);
    await strip.getByRole("heading", { name: "Dailies" }).getByRole("link").click();
    await expect(b).toHaveURL(/\/daily$/);
    await b.getByRole("button", { name: "Back" }).click();

    await card.click();
    await expect(b.getByRole("heading", { name: "Scrandle", level: 1 })).toBeVisible();
    await expect(b.getByRole("list", { name: "Last 30 days" })).toContainText("Shlok");
  });

  test("an evening Scrandle, dated tomorrow in UK time, still shows on Home, after the morning's", async ({ phones }) => {
    const day = utcToday();
    const page = await phoneOn(day, phones, await createPlayer("Shlok"));
    await page.goto("/daily");
    await ready(page);
    await pasteBySheet(page, SCRANDLE(6, day));
    await pasteBySheet(page, SCRANDLE(7, addDays(day, 1)));
    const lists = page.getByRole("list", { name: "Scrandle today" });
    await expect(lists).toHaveCount(2);
    await expect(lists.first().locator("[data-entry=mine]")).toContainText("7/10");
    await expect(page.getByRole("link", { name: "Scrandle history" }).locator("..")).toContainText("7/10");
    await page.goto("/");
    await ready(page);
    const cards = page.getByRole("region", { name: "Dailies" }).locator("[data-daily=scrandle]");
    await expect(cards).toHaveCount(2);
    await expect(cards.first().locator("[data-entry=mine]")).toContainText("7/10");
    if (process.env.SCREENS) await page.screenshot({ path: "e2e/.state/screens/daily-tomorrow-scrandle.png" });
  });

  test("a game's name in the Play list opens the game, and the menu has the rules and Share", async ({ phones }) => {
    const page = await phoneOn(utcToday(), phones, await createPlayer("Shlok"));
    await page.context().route("https://scrandle.com/**", (route) => route.fulfill({ contentType: "text/html", body: "Scrandle" }));
    await page.goto("/daily");
    await ready(page);
    await page.getByRole("button", { name: "Menu" }).click();
    const menu = page.getByRole("dialog", { name: "Dailies" });
    await expect(menu.getByRole("button", { name: "How to play" })).toBeVisible();
    await expect(menu.getByRole("button", { name: "Share this game" })).toBeVisible();
    await menu.getByRole("button", { name: "Close" }).click();
    await expect(menu).toHaveCount(0);
    const play = page.getByRole("region", { name: "Play" });
    const opened = page.waitForEvent("popup");
    await play.getByText("Scrandle", { exact: true }).click();
    await expect(await opened).toHaveURL(/^https:\/\/scrandle\.com/);
    await play.getByRole("link", { name: "Scrandle history" }).click();
    await expect(page.getByRole("heading", { name: "Scrandle", level: 1 })).toBeVisible();
  });

  test("the paste button reads the clipboard in one tap, refuses a second result, and removes yours", async ({ phones }) => {
    const day = utcToday();
    const page = await phoneOn(day, phones, await createPlayer("Shlok"));
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto("/daily");
    await ready(page);
    await page.evaluate((t) => navigator.clipboard.writeText(t), SCRANDLE(7, day));
    await page.getByRole("button", { name: "Paste result" }).click();
    await expect(page.getByText("Scrandle 7/10 posted")).toBeVisible();
    await expect(page.getByRole("list", { name: "Scrandle today" })).toContainText("7/10");

    await page.evaluate((t) => navigator.clipboard.writeText(t), SCRANDLE(7, day));
    await page.getByRole("button", { name: "Paste result" }).click();
    await expect(page.getByRole("list", { name: "Scrandle today" }).locator("li")).toHaveCount(1);

    await page.evaluate((t) => navigator.clipboard.writeText(t), "Wordle 1,234 3/6\n🟩🟩🟩🟩🟩");
    await page.getByRole("button", { name: "Paste result" }).click();
    const sheet = page.getByRole("dialog", { name: "Paste your result" });
    await expect(sheet.getByText("Not a result from a daily we know")).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Post" })).toBeDisabled();
    await sheet.getByRole("textbox", { name: "Result" }).fill(SCRANDLE(10, day));
    await sheet.getByRole("button", { name: "Post" }).click();
    await expect(page.getByText("You already posted today's Scrandle.")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);

    await page.getByRole("button", { name: "Remove my result" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Remove" }).click();
    await expect(page.getByRole("list", { name: "Scrandle today" })).toHaveCount(0);
  });

  test("a Minellion dig pasted from the clipboard posts its blocks", async ({ phones }) => {
    const page = await phoneOn(utcToday(), phones, await createPlayer("Shlok"));
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto("/daily");
    await ready(page);
    await page.evaluate(
      (t) => navigator.clipboard.writeText(t),
      "Minellion #25\n118 blocks · Y -54 (Ancient City)\n🟦🟨🟦⬜🟪🟪🟨\nhttps://minellion.io",
    );
    await page.getByRole("button", { name: "Paste result" }).click();
    await expect(page.getByText("Minellion 118 posted")).toBeVisible();
    await expect(page.getByRole("list", { name: "Minellion today" })).toContainText("118");
  });

  test("the Dailies page fits a phone on its side", async ({ phones }) => {
    const day = utcToday();
    const page = await phoneOn(day, phones, await createPlayer("Shlok"));
    await page.goto("/daily");
    await ready(page);
    await pasteBySheet(page, SCRANDLE(8, day));
    await simulateSafeAreas(page, SAFE_LANDSCAPE);
    await rotate(page, "landscape");
    await ready(page);
    await expectFitsScreen(page, SAFE_LANDSCAPE);
  });
});
