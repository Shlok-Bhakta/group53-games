import type { Page } from "@playwright/test";
import { anyApi } from "convex/server";
import { adjacent, aimFor, buildFloor, campSpots, isFloor, plan, type Floor, type Spot } from "../convex/cungeon/engine";
import { admin, createPlayer, expect, holdsStill, ready, test } from "./fixtures";
import { expectFitsScreen, rotate } from "./landscape";

type Hook = {
  moveTo: (x: number, y: number) => void;
  floor: () => { seed: number; n: number; depth: number; wyrm: boolean };
  enemies: () => { id: string; kind: string; x: number; y: number; guard: boolean }[];
  merchant: () => Spot;
};
type HookWindow = { __cungeon: Hook };

const BOOT_MS = 40_000;

async function intoCave(page: Page) {
  await page.goto("/cungeon");
  await expect(page.locator("[data-cungeon]")).toHaveAttribute("data-booted", "yes", { timeout: BOOT_MS });
  await expect(page.locator("[data-cungeon]")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^(Camp|Floor \d+)/);
  await expect.poll(() => page.evaluate(() => typeof (window as unknown as Partial<HookWindow>).__cungeon)).toBe("object");
}

async function startRun(page: Page, mode: "Co-op" | "Versus" | "Endless") {
  await page
    .getByRole("region", { name: "Start a run" })
    .getByRole("button", { name: new RegExp(`^${mode}`) })
    .click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    mode === "Co-op" ? "Floor 1/5" : mode === "Versus" ? "Floor 1/4" : "Floor 1",
  );
  await expect(page.locator("[data-cungeon]")).toHaveAttribute("data-booted", "yes", { timeout: BOOT_MS });
  await expect.poll(() => page.evaluate(() => typeof (window as unknown as Partial<HookWindow>).__cungeon)).toBe("object");
}

const floorOn = async (page: Page) => {
  const fl = await page.evaluate(() => (window as unknown as HookWindow).__cungeon.floor());
  return buildFloor(fl.seed, fl.depth, fl.wyrm);
};
const patch = (userId: string, fields: Record<string, unknown>) => admin().mutation(anyApi.testing.cungeonPatch, { userId, patch: fields });
const besideOf = (f: Floor, thing: Spot) => {
  const from = campSpots(f)[0];
  const walk = plan(f, from, thing, [...f.chests, f.fire, f.merchant], [thing])!;
  return walk.path.at(-1) ?? from;
};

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

    const target = campSpots(await floorOn(a))[6];
    await moveTo(a, target.x, target.y);
    await expect(a.locator("[data-cungeon]")).toHaveAttribute("data-x", String(target.x));
    await expect(b.locator(`[data-player="${shlok.userId}"]`)).toHaveAttribute("data-at", `${target.x},${target.y}`);
  });

  test("walking at a monster starts a fight, and rolling plays it out", async ({ phones }) => {
    const player = await createPlayer("Shlok");
    const page = await phones.open({ player, push: "on" });
    await intoCave(page);
    await startRun(page, "Co-op");
    await patch(player.userId, { dice: [20, 20], hp: 99, maxHp: 99 });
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
    const f = await floorOn(page);
    const blockers = [...f.chests, f.fire, f.merchant];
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
    await expect(page.getByRole("region", { name: "Your kit" })).toBeVisible();
    await holdsStill(page);
    await expectFitsScreen(page);
  });

  test("starting a co-op run from camp takes both phones to floor 1 with monsters to fight", async ({ phones }) => {
    const [shlok, chris] = await Promise.all([createPlayer("Shlok"), createPlayer("Chris")]);
    const [a, b] = await Promise.all([phones.open({ player: shlok, push: "on" }), phones.open({ player: chris, push: "on" })]);
    await intoCave(a);
    await intoCave(b);
    await expect(a.getByRole("heading", { name: "Camp", level: 1 })).toBeVisible();
    await expect(a.getByRole("region", { name: "Start a run" })).toContainText("2 here");
    await startRun(a, "Co-op");
    await expect(b.getByRole("heading", { name: "Floor 1/5", level: 1 })).toBeVisible();
    await expect(b.locator("[data-cungeon]")).toHaveAttribute("data-run", "on");
    await expect
      .poll(async () => (await b.evaluate(() => (window as unknown as HookWindow).__cungeon.enemies())).length)
      .toBeGreaterThan(3);
    await expect(b.getByRole("region", { name: "Start a run" })).toHaveCount(0);
  });

  test("walking up to the merchant opens the shop, and buying puts a potion in your bag", async ({ phones }) => {
    const player = await createPlayer("Shlok");
    const page = await phones.open({ player, push: "on" });
    await intoCave(page);
    await startRun(page, "Co-op");
    await patch(player.userId, { gold: 200 });
    await expect(page.locator("[data-cungeon]")).toHaveAttribute("data-gold", "200");
    const merchant = await page.evaluate(() => (window as unknown as HookWindow).__cungeon.merchant());
    await moveTo(page, merchant.x, merchant.y);
    const shop = page.getByRole("dialog", { name: "Merchant" });
    await expect(shop).toBeVisible();
    await shop.locator('[data-ware="potion"]').getByRole("button").click();
    await expect(page.locator("[data-cungeon]")).not.toHaveAttribute("data-gold", "200");
    await page.keyboard.press("Escape");
    await expect(shop).toHaveCount(0);
    await patch(player.userId, { hp: 3 });
    await expect(page.locator("[data-cungeon]")).toHaveAttribute("data-hp", "3");
    await page.getByRole("button", { name: /Red potion/ }).click();
    await expect(page.locator("[data-cungeon]")).toHaveAttribute("data-hp", "9");
  });

  test("a chest's items: pick one and it's in your kit", async ({ phones }) => {
    const player = await createPlayer("Shlok");
    const page = await phones.open({ player, push: "on" });
    await intoCave(page);
    await startRun(page, "Co-op");
    await patch(player.userId, { offer: ["edge", "fang", "potion"] });
    const pick = page.getByRole("region", { name: "Pick an item" });
    await expect(pick).toBeVisible();
    await pick.getByRole("button", { name: /Vampire fang/ }).click();
    await expect(pick).toHaveCount(0);
    await page.getByRole("button", { name: "Menu" }).click();
    await expect(page.getByRole("region", { name: "Your kit" })).toContainText("Vampire fang");
  });

  test("a teammate who goes down is picked up by walking over to them", async ({ phones }) => {
    const [shlok, chris] = await Promise.all([createPlayer("Shlok"), createPlayer("Chris")]);
    const [a, b] = await Promise.all([phones.open({ player: shlok, push: "on" }), phones.open({ player: chris, push: "on" })]);
    await intoCave(a);
    await intoCave(b);
    await startRun(a, "Co-op");
    const f = await floorOn(a);
    const spot = campSpots(f)[5];
    await patch(chris.userId, { down: true, hp: 0, x: spot.x, y: spot.y });
    await expect(a.locator(`[data-player="${chris.userId}"]`)).toHaveAttribute("data-at", `${spot.x},${spot.y}`);
    await expect(b.getByRole("region", { name: "You're down" })).toBeVisible();
    await expect(a.locator(`[data-player="${chris.userId}"]`)).toHaveAttribute("data-player-down", "yes");
    await moveTo(a, spot.x, spot.y);
    await expect(b.getByRole("region", { name: "You're down" })).toHaveCount(0);
    await expect(b.locator("[data-cungeon]")).toHaveAttribute("data-down", "no");
    const at = {
      x: Number(await a.locator("[data-cungeon]").getAttribute("data-x")),
      y: Number(await a.locator("[data-cungeon]").getAttribute("data-y")),
    };
    expect(adjacent(at, spot)).toBe(true);
  });

  test("the stairs are sealed until the guardian falls, then taking them goes to floor 2", async ({ phones }) => {
    const player = await createPlayer("Shlok");
    const page = await phones.open({ player, push: "on" });
    await intoCave(page);
    await startRun(page, "Co-op");
    const f = await floorOn(page);
    await patch(player.userId, { x: f.stairs.x, y: f.stairs.y });
    await expect(page.locator("[data-cungeon]")).toHaveAttribute("data-x", String(f.stairs.x));
    await moveTo(page, f.stairs.x, f.stairs.y);
    await expect(page.getByText("The stairs are sealed until the cave troll falls.")).toBeVisible();
    const guard = (await page.evaluate(() => (window as unknown as HookWindow).__cungeon.enemies())).find((e) => e.guard)!;
    const near = besideOf(f, guard);
    await patch(player.userId, { x: near.x, y: near.y, dice: [20, 20, 20, 20, 20, 20], hp: 99, maxHp: 99 });
    await expect(page.locator("[data-cungeon]")).toHaveAttribute("data-x", String(near.x));
    await moveTo(page, guard.x, guard.y);
    const fight = page.getByRole("region", { name: /^Fighting a / });
    const stage = page.locator("[data-cungeon]");
    await expect(stage).toHaveAttribute("data-fighting", "yes");
    for (let round = 0; round < 20 && (await stage.getAttribute("data-fighting")) === "yes"; round++) {
      const before = await stage.getAttribute("data-last-roll");
      await fight.getByRole("button", { name: "Roll" }).click();
      await expect(stage).not.toHaveAttribute("data-last-roll", before ?? "");
    }
    await expect(stage).toHaveAttribute("data-fighting", "no");
    await moveTo(page, f.stairs.x, f.stairs.y);
    await expect(page.getByRole("heading", { name: "Floor 2/5", level: 1 })).toBeVisible();
  });

  test("ending a run shows who did what, and one tap starts the next", async ({ phones }) => {
    const page = await phones.open({ player: await createPlayer("Shlok"), push: "on" });
    await intoCave(page);
    await startRun(page, "Co-op");
    await page.getByRole("button", { name: "Menu" }).click();
    await page.getByRole("button", { name: "End the run" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "End the run" }).click();
    const results = page.getByRole("region", { name: "Run results" });
    await expect(results).toBeVisible();
    await expect(results.getByRole("heading")).toHaveText("The cave won on floor 1");
    await expect(results.locator("[data-result-player]")).toHaveCount(1);
    await results.getByRole("button", { name: "Versus" }).click();
    await expect(page.getByRole("heading", { name: "Floor 1/4", level: 1 })).toBeVisible();
  });
});
