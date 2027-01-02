import type { Page } from "@playwright/test";
import { anyApi } from "convex/server";
import { adjacent, buildFloor, campSpots, isFloor, plan, type Floor, type Spot } from "../convex/cungeon/engine";
import { admin, createPlayer, expect, holdsStill, ready, refusesTheFirst, test, type Phones, type Player } from "./fixtures";
import { expectFitsScreen, LANDSCAPE, rotate } from "./landscape";
import { excuse } from "./rules";

type Hook = {
  moveTo: (x: number, y: number) => void;
  floor: () => { seed: number; n: number; depth: number; wyrm: boolean };
  enemies: () => { id: string; kind: string; x: number; y: number; guard: boolean }[];
  merchant: () => Spot;
  resting: () => boolean;
  draws: () => number;
};
type HookWindow = { __cungeon: Hook };

const BOOT_MS = 40_000;
const ROCKY_CAMP = { seed: 1520856339, spot: { x: 38, y: 5 }, rock: { x: 35, y: 2 }, fire: { x: 36, y: 2 }, lands: { x: 35, y: 3 } };
const IDLE_DRAWS_A_SECOND = 18;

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
  await expect(page.locator("[data-cungeon]")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^(Camp|Floor \d+)/);
}

async function startRun(page: Page, mode: "Co-op" | "Versus" | "Endless") {
  await page
    .getByRole("region", { name: "Start a run" })
    .getByRole("button", { name: new RegExp(`^${mode}`) })
    .click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    mode === "Co-op" ? "Floor 1/5" : mode === "Versus" ? "Floor 1/4" : "Floor 1",
  );
  await drawn(page);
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
  await expect
    .poll(() => page.evaluate(() => (window as unknown as HookWindow).__cungeon.resting()), {
      timeout: BOOT_MS,
      message: "the view comes to rest",
    })
    .toBe(true);
  return page.evaluate((sel) => document.querySelector(sel)!.getBoundingClientRect().x, label);
}

const drawsOf = (page: Page) => page.evaluate(() => (window as unknown as HookWindow).__cungeon.draws());
const drawsASecond = (page: Page) =>
  page.evaluate(async () => {
    const { draws } = (window as unknown as HookWindow).__cungeon;
    const [from, was] = [performance.now(), draws()];
    while (performance.now() - from < 1000) await new Promise(requestAnimationFrame);
    return ((draws() - was) * 1000) / (performance.now() - from);
  });

const shlokAndChris = () => Promise.all([createPlayer("Shlok"), createPlayer("Chris")]);

const loseAndRestoreGl = (page: Page) =>
  page.locator("[data-cungeon] canvas").evaluate(async (el) => {
    const canvas = el as HTMLCanvasElement;
    const gl = canvas.getContext("webgl2")!.getExtension("WEBGL_lose_context")!;
    const once = (event: string) => new Promise((then) => canvas.addEventListener(event, then, { once: true }));
    const [lost, restored] = [once("webglcontextlost"), once("webglcontextrestored")];
    gl.loseContext();
    await lost;
    setTimeout(() => gl.restoreContext());
    await restored;
  });

async function twoCalmPhones(phones: Phones, players: Player[]) {
  const both = await Promise.all(players.map((player) => phones.open({ player, push: "on", reducedMotion: true })));
  for (const page of both) await intoCave(page);
  return both;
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
    const [shlok, chris] = await shlokAndChris();
    const [a, b] = await twoCalmPhones(phones, [shlok, chris]);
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
    const { seed, spot, rock, fire, lands } = ROCKY_CAMP;
    await admin().mutation(anyApi.testing.cungeonCamp, { seed });
    const page = await phones.open({ player: await createPlayer("Shlok"), push: "on" });
    await intoCave(page);
    const f = await floorOn(page);
    expect(f.fire, "the fire stands on one of the floor tiles beside the rock").toEqual(fire);
    expect(isFloor(f, rock.x, rock.y)).toBe(false);
    const stage = page.locator("[data-cungeon]");
    await expect(stage).toHaveAttribute("data-x", String(spot.x));
    await expect(stage).toHaveAttribute("data-y", String(spot.y));
    await moveTo(page, rock.x, rock.y);
    await expect(stage).toHaveAttribute("data-x", String(lands.x));
    await expect(stage).toHaveAttribute("data-y", String(lands.y));
    await expect(page.getByText(/hiccuped|can't get there/)).toHaveCount(0);
  });

  test("the cave draws half as often once nobody moves", async ({ phones }) => {
    const page = await phones.open({ player: await createPlayer("Shlok"), push: "on" });
    await intoCave(page);
    await restingX(page, "[data-player]");
    await expect.poll(() => drawsASecond(page), { timeout: BOOT_MS }).toBeLessThan(IDLE_DRAWS_A_SECOND);
  });

  test("with reduced motion, the cave is drawn only when something in it changes", async ({ phones }) => {
    const calm = await phones.open({ player: await createPlayer("Shlok"), push: "on", reducedMotion: true });
    await intoCave(calm);
    await expect.poll(() => drawsASecond(calm), { timeout: BOOT_MS }).toBe(0);
    const target = campSpots(await floorOn(calm))[6];
    const before = await drawsOf(calm);
    await moveTo(calm, target.x, target.y);
    await expect(calm.locator("[data-cungeon]")).toHaveAttribute("data-x", String(target.x));
    await expect.poll(() => drawsOf(calm)).toBeGreaterThan(before);

    await expect.poll(() => drawsASecond(calm), { timeout: BOOT_MS }).toBe(0);
    const beforeLoss = await drawsOf(calm);
    await loseAndRestoreGl(calm);
    await expect.poll(() => drawsOf(calm), { message: "the cave is drawn again once the phone gives it back" }).toBeGreaterThan(beforeLoss);
  });

  test("fits a phone turned sideways, menu included", async ({ phones }) => {
    const page = await phones.open({ player: await createPlayer("Shlok"), push: "on", reducedMotion: true });
    await intoCave(page);
    await rotate(page, "landscape");
    await expect
      .poll(() =>
        page.evaluate(() => {
          const sizeOf = (sel: string) => document.querySelector(sel)!.getBoundingClientRect();
          const [stage, bar] = [sizeOf("[data-cungeon]"), sizeOf("[data-floating-bar]")];
          return { width: stage.width, height: stage.height, barIsARail: bar.height > bar.width };
        }),
      )
      .toEqual({ ...LANDSCAPE, barIsARail: true });
    await holdsStill(page);
    await expectFitsScreen(page);
    await page.getByRole("button", { name: "Menu" }).click();
    await expect(page.getByRole("region", { name: "Your kit" })).toBeVisible();
    await holdsStill(page);
    await expectFitsScreen(page);
  });

  test("starting a co-op run from camp takes both phones to floor 1 with monsters to fight", async ({ phones }) => {
    const [a, b] = await twoCalmPhones(phones, await shlokAndChris());
    await expect(a.getByRole("heading", { name: "Camp", level: 1 })).toBeVisible();
    await expect(a.getByRole("region", { name: "Start a run" })).toContainText("2 here");
    await startRun(a, "Co-op");
    await expect(b.getByRole("heading", { name: "Floor 1/5", level: 1 })).toBeVisible();
    await drawn(b);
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
    const merchant = await page.evaluate(() => (window as unknown as HookWindow).__cungeon.merchant());
    await moveTo(page, merchant.x, merchant.y);
    const shop = page.getByRole("dialog", { name: "Merchant" });
    await expect(shop).toBeVisible();
    const potion = shop.locator('[data-ware="potion"]');
    await expect(potion).toContainText(/That's \d+ gold\. You have 0\./);
    await expect(potion.getByRole("button")).toBeDisabled();
    await patch(player.userId, { gold: 200, bag: ["bomb", "bomb", "bomb"] });
    await expect(potion).toContainText("Your bag is full.");
    await patch(player.userId, { gold: 200, bag: [] });
    await expect(page.locator("[data-cungeon]")).toHaveAttribute("data-gold", "200");
    await expect(potion).not.toContainText(/That's|full/);
    await potion.getByRole("button").click();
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
    const [shlok, chris] = await shlokAndChris();
    const [a, b] = await twoCalmPhones(phones, [shlok, chris]);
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

  test("only people in the cave now count as here", async ({ phones }) => {
    const [a, b] = await twoCalmPhones(phones, await shlokAndChris());
    const picker = a.getByRole("region", { name: "Start a run" });
    await expect(picker).toContainText("2 here");
    await b.goto("/games");
    await expect(picker).toContainText("1 here");
    await expect(a.locator("[data-player]")).toHaveCount(2);
  });

  test("when the cave can't be entered, the way back stays and Try again gets you in", async ({ phones }) => {
    const page = await phones.open({ player: await createPlayer("Shlok"), push: "on" });
    excuse(page, "no-crash");
    await refusesTheFirst(page, "cungeon:enter");
    await page.goto("/cungeon");
    await expect(page.getByRole("button", { name: "Back" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.getByRole("button", { name: "Try again" }).click();
    await drawn(page);
    await expect(page.getByRole("heading", { name: "Camp", level: 1 })).toBeVisible();
  });

  test("ending a run shows who did what, and one tap starts the next", async ({ phones }) => {
    const page = await phones.open({ player: await createPlayer("Shlok"), push: "on" });
    await intoCave(page);
    await startRun(page, "Co-op");
    await page.getByRole("button", { name: "Menu" }).click();
    const menu = page.getByRole("dialog", { name: "Cungeon Drawler" });
    const scores = menu.getByRole("region", { name: "Co-op · floor 1 of 5" });
    await expect(scores).toContainText("You");
    await expect(scores).not.toContainText("Shlok");
    await expect(menu.getByRole("button", { name: "Share this game" })).toBeVisible();
    await page.getByRole("button", { name: "End the run" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "End the run" }).click();
    const results = page.getByRole("region", { name: "Run results" });
    await expect(results).toBeVisible();
    await expect(results.getByRole("heading")).toHaveText("The cave won on floor 1");
    await expect(results.locator("[data-result-player]")).toHaveCount(1);
    await expect(results.locator("[data-result-player]")).toContainText("You");
    await results.getByRole("button", { name: "Versus" }).click();
    await expect(page.getByRole("heading", { name: "Floor 1/4", level: 1 })).toBeVisible();
  });
});
