import type { Page } from "@playwright/test";
import { anyApi } from "convex/server";
import { FRAME_COLOR } from "../convex/palette";
import { buildFloor, campSpots } from "../convex/cungeon/engine";
import { admin, createPlayer, expect, phone, readyForShot, test } from "./fixtures";

test.skip(!process.env.SCREENS, "Set SCREENS=1 to capture review screenshots");

type HookWindow = {
  __cungeon: {
    moveTo: (x: number, y: number) => void;
    floor: () => { seed: number; n: number; depth: number; wyrm: boolean };
    enemies: () => { x: number; y: number; guard: boolean }[];
    merchant: () => { x: number; y: number };
  };
};

const BOOT_MS = 40_000;

const caveReady = () => {
  const stage = document.querySelector<HTMLElement>("[data-cungeon]");
  const hook = (window as unknown as Partial<HookWindow>).__cungeon;
  return !!stage && !!hook && stage.dataset.booted === stage.dataset.floor && String(hook.floor().n) === stage.dataset.floor;
};
const drawn = (page: Page) =>
  expect.poll(() => page.evaluate(caveReady), { timeout: BOOT_MS, message: "the floor the phone is on is drawn" }).toBe(true);

async function intoCave(page: Page) {
  await page.goto("/cungeon");
  await drawn(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^(Camp|Floor)/);
}

for (const scheme of ["dark", "light"] as const) {
  test(`cungeon screens ${scheme}`, async ({ browser }) => {
    test.setTimeout(480_000);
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
        reducedMotion: "reduce",
      });
      const pushEndpoint = `https://push.example.com/cungeon-${scheme}-${i}`;
      await admin().mutation(anyApi.testing.seedPush, { userId: player.userId, endpoint: pushEndpoint });
      pages.push(await phone(context, { player, notifications: "granted", pushEndpoint }));
    }
    const [page, other] = pages;
    await intoCave(other);
    await intoCave(page);
    await expect(page.getByRole("region", { name: "Start a run" })).toContainText("2 here");
    const shot = async (name: string) => {
      await readyForShot(page);
      await page.screenshot({ path: `e2e/.state/screens/${scheme}-cungeon-${name}.png`, animations: "allow" });
    };
    await shot("camp");
    await page
      .getByRole("region", { name: "Start a run" })
      .getByRole("button", { name: /^Co-op/ })
      .click();
    await expect(page.getByRole("heading", { name: "Floor 1/5", level: 1 })).toBeVisible();
    await drawn(page);
    await expect(other.getByRole("heading", { name: "Floor 1/5", level: 1 })).toBeVisible();
    await drawn(other);
    const fl = await page.evaluate(() => (window as unknown as HookWindow).__cungeon.floor());
    const f = buildFloor(fl.seed, fl.depth, fl.wyrm);
    const spot = campSpots(f)[7];
    await other.evaluate(([x, y]) => (window as unknown as HookWindow).__cungeon.moveTo(x, y), [spot.x, spot.y]);
    await expect(page.locator(`[data-player="${chris.userId}"]`)).toHaveAttribute("data-at", `${spot.x},${spot.y}`);
    await shot("run");

    const patch = (userId: string, fields: Record<string, unknown>) =>
      admin().mutation(anyApi.testing.cungeonPatch, { userId, patch: fields });
    await patch(me.userId, { gold: 120, edge: 1, items: ["fang", "lantern"], bag: ["bomb", "potion"], dice: [8, 6, 6] });
    await page.getByRole("button", { name: "Menu" }).click();
    await expect(page.getByRole("region", { name: "Your kit" })).toContainText("Vampire fang");
    await shot("menu");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("region", { name: "Your kit" })).toHaveCount(0);

    await page.evaluate(([x, y]) => (window as unknown as HookWindow).__cungeon.moveTo(x, y), [f.merchant.x, f.merchant.y]);
    await expect(page.getByRole("dialog", { name: "Merchant" })).toBeVisible();
    await shot("shop");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Merchant" })).toHaveCount(0);

    await patch(me.userId, { offer: ["giant", "twins", "smoke"] });
    await expect(page.getByRole("region", { name: "Pick an item" })).toBeVisible();
    await shot("items");
    await page.getByRole("region", { name: "Pick an item" }).getByRole("button", { name: "Skip" }).click();
    await expect(page.getByRole("region", { name: "Pick an item" })).toHaveCount(0);
    const kinds = ["goblin", "ghost", "wraith", "golem", "mimic", "wyrm", "spider"];
    const around = campSpots(f).slice(2, 2 + kinds.length);
    await admin().mutation(anyApi.testing.cungeonSpawn, {
      spawns: around.map((s, i) => ({ kind: kinds[i], x: s.x, y: s.y, elite: kinds[i] === "spider" })),
    });
    await expect
      .poll(async () => (await page.evaluate(() => (window as unknown as HookWindow).__cungeon.enemies())).length)
      .toBe(kinds.length);
    await shot("monsters");

    const at = {
      x: Number(await page.locator("[data-cungeon]").getAttribute("data-x")),
      y: Number(await page.locator("[data-cungeon]").getAttribute("data-y")),
    };
    const foes = (await page.evaluate(() => (window as unknown as HookWindow).__cungeon.enemies())).filter((e) => !e.guard);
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
    await page.setViewportSize({ width: 393, height: 852 });

    await patch(chris.userId, { down: true, hp: 0 });
    await expect(other.getByRole("region", { name: "You're down" })).toBeVisible();
    await readyForShot(other);
    await other.screenshot({ path: `e2e/.state/screens/${scheme}-cungeon-down.png`, animations: "allow" });

    await page.getByRole("button", { name: "Menu" }).click();
    await page.getByRole("button", { name: "End the run" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "End the run" }).click();
    await expect(page.getByRole("region", { name: "Run results" })).toBeVisible();
    await shot("results");
  });
}
