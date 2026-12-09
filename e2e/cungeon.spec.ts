import type { Page } from "@playwright/test";
import { aimFor, buildFloor, campSpots, isFloor } from "../convex/cungeon/engine";
import { createPlayer, expect, holdsStill, ready, test } from "./fixtures";
import { expectFitsScreen, rotate } from "./landscape";

type Hook = {
  moveTo: (x: number, y: number) => void;
  floor: () => { seed: number; n: number };
  enemies: () => { id: string; kind: string; x: number; y: number }[];
};
type HookWindow = { __cungeon: Hook };

const BOOT_MS = 40_000;

async function intoCave(page: Page) {
  await page.goto("/cungeon");
  await expect(page.locator("[data-cungeon]")).toHaveAttribute("data-booted", "yes", { timeout: BOOT_MS });
  await expect(page.locator("[data-cungeon]")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Floor 1", level: 1 })).toBeVisible();
  await expect.poll(() => page.evaluate(() => typeof (window as unknown as Partial<HookWindow>).__cungeon)).toBe("object");
}

async function restingX(page: Page, label: string) {
  let last = Number.NaN;
  await expect
    .poll(
      async () => {
        const x = await page.evaluate(async (sel) => {
          for (let i = 0; i < 10; i++) await new Promise(requestAnimationFrame);
          return document.querySelector(sel)!.getBoundingClientRect().x;
        }, label);
        const still = Math.abs(x - last) < 0.02;
        last = x;
        return still;
      },
      { message: "the view comes to rest" },
    )
    .toBe(true);
  return last;
}

const seedOn = (page: Page) => page.evaluate(() => (window as unknown as HookWindow).__cungeon.floor().seed);
const moveTo = (page: Page, x: number, y: number) =>
  page.evaluate(([x, y]) => (window as unknown as HookWindow).__cungeon.moveTo(x, y), [x, y]);

test.describe("cungeon drawler", () => {
  test.describe.configure({ timeout: 120_000 });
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
    const page = await phones.open({ player: await createPlayer("Shlok"), push: "on" });
    await intoCave(page);
    const stage = page.locator("[data-cungeon]");
    const at = { x: Number(await stage.getAttribute("data-x")), y: Number(await stage.getAttribute("data-y")) };
    const away = (e: { x: number; y: number }) => Math.abs(e.x - at.x) + Math.abs(e.y - at.y);
    const weak = (await page.evaluate(() => (window as unknown as HookWindow).__cungeon.enemies())).filter(
      (e) => e.kind === "slime" || e.kind === "bat",
    );
    const foe = weak.reduce((a, b) => (away(b) < away(a) ? b : a));
    await moveTo(page, foe.x, foe.y);
    await expect(stage).toHaveAttribute("data-fighting", "yes");
    const fight = page.getByRole("region", { name: /^Fighting a / });
    await expect(fight).toBeVisible();

    for (let round = 0; round < 12 && (await stage.getAttribute("data-fighting")) === "yes"; round++) {
      const before = await stage.getAttribute("data-last-roll");
      await fight.getByRole("button", { name: "Roll" }).click();
      await expect(stage).not.toHaveAttribute("data-last-roll", before ?? "");
    }
    await expect(stage).toHaveAttribute("data-fighting", "no");
  });

  test("dragging the view moves the cave with your finger pixel for pixel, not in jumps", async ({ phones }) => {
    const player = await createPlayer("Shlok");
    const page = await phones.open({ player, push: "on" });
    await intoCave(page);
    const label = `[data-follow="p:${player.userId}"]`;
    const box = (await page.locator("[data-cungeon]").boundingBox())!;
    let x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let i = 0; i < 6; i++) await page.mouse.move((x += 5), y);
    let was = await restingX(page, label);
    for (let i = 0; i < 4; i++) {
      await page.mouse.move((x += 1), y);
      const now = await restingX(page, label);
      expect(now - was, `a 1px drag moves the cave 1px (step ${i})`).toBeGreaterThan(0.6);
      expect(now - was, `a 1px drag moves the cave 1px (step ${i})`).toBeLessThan(1.4);
      was = now;
    }
    await page.mouse.up();
  });

  test("tapping rock beside the floor walks to the floor next to it, with no error", async ({ phones }) => {
    const page = await phones.open({ player: await createPlayer("Shlok"), push: "on" });
    await intoCave(page);
    const stage = page.locator("[data-cungeon]");
    const at = { x: Number(await stage.getAttribute("data-x")), y: Number(await stage.getAttribute("data-y")) };
    const f = buildFloor(await seedOn(page));
    const blockers = [...f.chests, f.fire];
    let rock = null;
    for (let r = 1; r < 8 && !rock; r++)
      for (let dy = -r; dy <= r && !rock; dy++)
        for (let dx = -r; dx <= r && !rock; dx++) {
          const s = { x: at.x + dx, y: at.y + dy };
          if (!isFloor(f, s.x, s.y) && isFloor(f, s.x, s.y + 1) && !(s.x === at.x && s.y + 1 === at.y)) rock = s;
        }
    expect(rock, "a rock tile next to the floor near camp").not.toBeNull();
    const aim = aimFor(f, at, rock!, blockers, f.enemies)!;
    await moveTo(page, rock!.x, rock!.y);
    await expect(stage).toHaveAttribute("data-x", String(aim.x));
    await expect(stage).toHaveAttribute("data-y", String(aim.y));
    await expect(page.getByText(/hiccuped|can't get there/)).toHaveCount(0);
  });

  test("fits a phone turned sideways, menu included", async ({ phones }) => {
    const page = await phones.open({ player: await createPlayer("Shlok"), push: "on" });
    await intoCave(page);
    await rotate(page, "landscape");
    await expectFitsScreen(page);
    await page.getByRole("button", { name: "Menu" }).click();
    await expect(page.getByRole("region", { name: "Hauls" })).toBeVisible();
    await holdsStill(page);
    await expectFitsScreen(page);
  });
});
