import type { Page } from "@playwright/test";
import { buildFloor, campSpots } from "../convex/cungeon/engine";
import { createPlayer, expect, ready, test } from "./fixtures";
import { expectFitsScreen, rotate } from "./landscape";

type Hook = {
  moveTo: (x: number, y: number) => void;
  floor: () => { seed: number; n: number };
  enemies: () => { id: string; x: number; y: number }[];
};
type HookWindow = { __cungeon: Hook };

async function intoCave(page: Page) {
  await page.goto("/cungeon");
  await expect(page.locator("[data-cungeon]")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Floor 1", level: 1 })).toBeVisible();
  await expect.poll(() => page.evaluate(() => typeof (window as unknown as Partial<HookWindow>).__cungeon)).toBe("object");
}

const seedOn = (page: Page) => page.evaluate(() => (window as unknown as HookWindow).__cungeon.floor().seed);
const moveTo = (page: Page, x: number, y: number) =>
  page.evaluate(([x, y]) => (window as unknown as HookWindow).__cungeon.moveTo(x, y), [x, y]);

test.describe("cungeon drawler", () => {
  test("has a card on Games that opens the cave", async ({ phones }) => {
    const page = await phones.open({ player: await createPlayer("Shlok"), push: "on" });
    await page.goto("/games");
    await ready(page);
    await page.getByRole("link", { name: "Play Cungeon Drawler" }).click();
    await expect(page).toHaveURL(/\/cungeon$/);
    await intoCave(page);
    await expect(page.locator("[data-cungeon]")).toHaveAttribute("data-gl", "on");
  });

  test("two phones share the cave: a walk lands live on the other phone", async ({ phones }) => {
    const [shlok, chris] = await Promise.all([createPlayer("Shlok"), createPlayer("Chris")]);
    const [a, b] = await Promise.all([phones.open({ player: shlok, push: "on" }), phones.open({ player: chris, push: "on" })]);
    await intoCave(a);
    await intoCave(b);
    await expect(a.locator("[data-player]")).toHaveCount(2);
    await expect(b.locator("[data-player]")).toHaveCount(2);

    const target = campSpots(buildFloor(await seedOn(a)))[6];
    await moveTo(a, target.x, target.y);
    await expect(a.locator("[data-cungeon]")).toHaveAttribute("data-x", String(target.x));
    await expect(b.locator(`[data-player="${shlok.userId}"]`)).toHaveAttribute("data-at", `${target.x},${target.y}`);
  });

  test("walking at a monster starts a fight, and rolling plays it out", async ({ phones }) => {
    test.setTimeout(60_000);
    const page = await phones.open({ player: await createPlayer("Shlok"), push: "on" });
    await intoCave(page);
    const stage = page.locator("[data-cungeon]");
    const foe = await page.evaluate(() => (window as unknown as HookWindow).__cungeon.enemies()[0]);
    await moveTo(page, foe.x, foe.y);
    await expect(stage).toHaveAttribute("data-fighting", "yes");
    const fight = page.getByRole("region", { name: /^Fighting a / });
    await expect(fight).toBeVisible();

    for (let round = 0; round < 60 && (await stage.getAttribute("data-fighting")) === "yes"; round++) {
      const roll = fight.getByRole("button", { name: "Roll" });
      await expect(roll).toBeEnabled();
      const before = await fight.locator("[data-round]").getAttribute("data-round");
      await roll.click();
      await expect
        .poll(
          async () =>
            (await stage.getAttribute("data-fighting")) === "no" ||
            (await fight.locator("[data-round]").getAttribute("data-round")) !== before,
        )
        .toBe(true);
      if ((await stage.getAttribute("data-fighting")) === "yes")
        await expect(fight.locator("[data-round]")).not.toHaveAttribute("data-round", "");
    }
    await expect(stage).toHaveAttribute("data-fighting", "no");
  });

  test("fits a phone turned sideways, menu included", async ({ phones }) => {
    const page = await phones.open({ player: await createPlayer("Shlok"), push: "on" });
    await intoCave(page);
    await rotate(page, "landscape");
    await expectFitsScreen(page);
    await page.getByRole("button", { name: "Menu" }).click();
    await expect(page.getByRole("region", { name: "Hauls" })).toBeVisible();
    await expectFitsScreen(page);
  });
});
