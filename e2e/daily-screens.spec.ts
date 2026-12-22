import { anyApi } from "convex/server";
import { FRAME_COLOR } from "../convex/palette";
import { localDay } from "../convex/daily/days";
import { admin, createPlayer, expect, phone, readyForShot, test, type Player } from "./fixtures";

test.skip(!process.env.SCREENS, "Set SCREENS=1 to capture review screenshots");

const KRILLION_DAY = 128;
const CONNECTIONS_DAY = 1258;
const MINELLION_DAY = 25;
const DAY = localDay(new Date());
const scrandle = (right: number) => `${"🟩".repeat(right)}${"🟥".repeat(10 - right)} ${right}/10 | ${DAY} | https://scrandle.com`;
const krillion = (tiers: string) => `Krillion #${KRILLION_DAY} 🦐\n0\n\n${tiers}`;
const minellion = (blocks: number, depth: string, tiers: string) =>
  `Minellion #${MINELLION_DAY}\n${blocks} blocks · ${depth}\n${tiers}\nhttps://minellion.io`;
const connections = (rows: string[]) => `Connections\nPuzzle #${CONNECTIONS_DAY}\n${rows.join("\n")}`;
const post = (p: Player, text: string) => admin().mutation(anyApi.testing.dailyAs, { userId: p.userId, text, day: DAY });

for (const scheme of ["dark", "light"] as const) {
  test(`daily screens ${scheme}`, async ({ browser }) => {
    test.setTimeout(120_000);
    const [me, chris, boiler, wes] = await Promise.all([
      createPlayer("WashableBowl700", { frame: "holo", glow: true, badge: "🐐" }),
      createPlayer("chrisis14", { frame: "comet", frameColor: FRAME_COLOR.blue, badge: "🤡" }),
      createPlayer("Boiler", { frame: "fire", badge: "🔥" }),
      createPlayer("Wes", { frame: "neon", frameColor: FRAME_COLOR.pink }),
    ]);
    await post(me, scrandle(8));
    await post(chris, scrandle(9));
    await post(boiler, scrandle(6));
    await post(wes, scrandle(8));
    await post(chris, krillion("🐟🏮🐟🐟🐟🏮🏮"));
    await post(me, krillion("🐟🦑🐟🦑🌟🏮🦑"));
    await post(boiler, minellion(118, "Y -54 (Ancient City)", "🟦🟨🟦⬜🟪🟪🟨"));
    await post(wes, minellion(96, "Y 8 (Iron level)", "🟫🟫⬜🟨🟫⬜🟦"));
    await post(boiler, connections(["🟪🟪🟪🟪", "🟦🟦🟦🟦", "🟨🟨🟨🟨", "🟩🟩🟩🟩"]));
    await post(wes, connections(["🟨🟨🟨🟨", "🟦🟦🟩🟦", "🟩🟩🟩🟩", "🟦🟦🟦🟦", "🟪🟪🟪🟪"]));

    const context = await browser.newContext({
      viewport: { width: 393, height: 852 },
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
      colorScheme: scheme,
    });
    const pushEndpoint = `https://push.example.com/daily-${scheme}`;
    await admin().mutation(anyApi.testing.seedPush, { userId: me.userId, endpoint: pushEndpoint });
    const page = await phone(context, { player: me, notifications: "granted", pushEndpoint });
    const shot = async (name: string, full = false) => {
      await readyForShot(page);
      await page.screenshot({ path: `e2e/.state/screens/${scheme}-daily-${name}.png`, fullPage: full, animations: "allow" });
    };

    await page.clock.setFixedTime(new Date(`${DAY}T12:00:00`));
    await page.goto("/");
    await expect(page.locator("[data-daily=connections]")).toBeVisible();
    await shot("home");
    await page.goto("/daily");
    await expect(page.getByRole("list", { name: "Scrandle today" })).toBeVisible();
    await shot("page", true);
    await page.getByRole("button", { name: "Menu" }).click();
    await expect(page.getByRole("dialog", { name: "Dailies" })).toBeVisible();
    await shot("menu");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.getByRole("button", { name: "Paste result" }).click();
    await page
      .getByRole("dialog", { name: "Paste your result" })
      .getByRole("textbox")
      .fill(minellion(131, "fell out of the world", "🟧🟪🟦🟦🟪🟨🟪"));
    await shot("sheet");
    await page.goto("/daily/scrandle");
    await expect(page.getByRole("list", { name: "Last 30 days" })).toBeVisible();
    await shot("history", true);
    await context.close();
  });
}
