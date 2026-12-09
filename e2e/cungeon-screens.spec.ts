import type { Page } from "@playwright/test";
import { anyApi } from "convex/server";
import { FRAME_COLOR } from "../convex/palette";
import { buildFloor, campSpots } from "../convex/cungeon/engine";
import { admin, createPlayer, expect, phone, readyForShot, test } from "./fixtures";

test.skip(!process.env.SCREENS, "Set SCREENS=1 to capture review screenshots");

type HookWindow = {
  __cungeon: { moveTo: (x: number, y: number) => void; floor: () => { seed: number }; enemies: () => { x: number; y: number }[] };
};

const BOOT_MS = 40_000;

async function intoCave(page: Page) {
  await page.goto("/cungeon");
  await expect(page.locator("[data-cungeon]")).toHaveAttribute("data-booted", "yes", { timeout: BOOT_MS });
  await expect(page.getByRole("heading", { name: "Floor 1", level: 1 })).toBeVisible();
  await expect.poll(() => page.evaluate(() => typeof (window as unknown as Partial<HookWindow>).__cungeon)).toBe("object");
}

for (const scheme of ["dark", "light"] as const) {
  test(`cungeon screens ${scheme}`, async ({ browser }) => {
    test.setTimeout(180_000);
    const me = await createPlayer("WashableBowl700", { frame: "holo", glow: true, badge: "🐐" });
    const chris = await createPlayer("chrisis14", { frame: "comet", frameColor: FRAME_COLOR.blue });
    const pages: Page[] = [];
    for (const [i, player] of [me, chris].entries()) {
      const context = await browser.newContext({
        viewport: { width: 393, height: 852 },
        deviceScaleFactor: 3,
        isMobile: true,
        hasTouch: true,
        colorScheme: scheme,
      });
      const pushEndpoint = `https://push.example.com/cungeon-${scheme}-${i}`;
      await admin().mutation(anyApi.testing.seedPush, { userId: player.userId, endpoint: pushEndpoint });
      pages.push(await phone(context, { player, notifications: "granted", pushEndpoint }));
    }
    const [page, other] = pages;
    await intoCave(other);
    await intoCave(page);
    const spot = campSpots(buildFloor(await page.evaluate(() => (window as unknown as HookWindow).__cungeon.floor().seed)))[7];
    await other.evaluate(([x, y]) => (window as unknown as HookWindow).__cungeon.moveTo(x, y), [spot.x, spot.y]);
    await expect(page.locator(`[data-player="${chris.userId}"]`)).toHaveAttribute("data-at", `${spot.x},${spot.y}`);

    const shot = async (name: string) => {
      await readyForShot(page);
      await page.screenshot({ path: `e2e/.state/screens/${scheme}-cungeon-${name}.png`, animations: "allow" });
    };
    await shot("camp");

    await page.getByRole("button", { name: "Menu" }).click();
    await expect(page.getByRole("region", { name: "Hauls" })).toBeVisible();
    await shot("menu");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("region", { name: "Hauls" })).toHaveCount(0);

    const at = {
      x: Number(await page.locator("[data-cungeon]").getAttribute("data-x")),
      y: Number(await page.locator("[data-cungeon]").getAttribute("data-y")),
    };
    const foes = await page.evaluate(() => (window as unknown as HookWindow).__cungeon.enemies());
    const foe = foes.reduce((a, b) => (Math.abs(b.x - at.x) + Math.abs(b.y - at.y) < Math.abs(a.x - at.x) + Math.abs(a.y - at.y) ? b : a));
    await page.evaluate(([x, y]) => (window as unknown as HookWindow).__cungeon.moveTo(x, y), [foe.x, foe.y]);
    const fight = page.getByRole("region", { name: /^Fighting a / });
    await expect(fight).toBeVisible({ timeout: 20_000 });
    await shot("fight");
    await fight.getByRole("button", { name: "Roll" }).click();
    await expect(fight.locator("[data-round]").or(page.locator("[data-fighting=no]")).first()).toBeVisible();
    await shot("rolled");
    await page.setViewportSize({ width: 852, height: 393 });
    await shot("landscape");
  });
}
