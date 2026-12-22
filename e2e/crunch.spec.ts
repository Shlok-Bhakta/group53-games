import type { Page } from "@playwright/test";
import { anyApi } from "convex/server";
import { admin, createPlayer, expect, fillLobby, getMatch, holdsStill, ready, readyForShot, resign, test, type Phones } from "./fixtures";
import { SAFE_LANDSCAPE, SAFE_PORTRAIT, expectFitsScreen, rotate, simulateSafeAreas } from "./landscape";

type Landed = { by: number; op: string; target: number; blocked?: boolean; took?: number };
type Crunch = {
  sprint: number;
  over: boolean;
  players: { score: number; done: boolean }[];
  history: { made: number[]; ops: Landed[] }[];
};
type Desk = { bank: number; shipped: number; left: number; coffee: number; perk: string | null; ops: { op: string }[]; done: boolean };

const stateOf = async (id: string) => (await getMatch(id)).state as Crunch;
const deskOf = (id: string, userId: string): Promise<Desk> => admin().query(anyApi.testing.crunchDesk, { id, userId });
const SHOTS = !!process.env.SCREENS;
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  await readyForShot(page);
  await page.screenshot({ path: `e2e/.state/screens/crunch-${name}.png` });
};

const root = (page: Page) => page.locator("[data-crunch]");
const key = (page: Page) => page.getByRole("button", { name: "Crunch", exact: true });
const sent = (page: Page) => expect(root(page)).toHaveAttribute("data-unsent", "0");
const numberOf = async (page: Page, attr: string) => Number(await root(page).getAttribute(attr));

async function startGame(phones: Phones, settings: Record<string, number> = {}, names = ["Shlok", "Chris"]) {
  const players = await Promise.all(names.map((n) => createPlayer(n)));
  const pages = await Promise.all(players.map((p) => phones.open({ player: p, push: "on" })));
  const id: string = await admin().mutation(anyApi.testing.openLobbyAs, { userId: players[0].userId, mode: "crunch:classic", settings });
  await pages[0].goto(`/crunch/${id}`);
  await expect(pages[0].getByRole("heading", { name: "Waiting for players" })).toBeVisible();
  await fillLobby(pages[0], pages.slice(1));
  for (const p of pages) await expect(key(p)).toBeVisible({ timeout: 20_000 });
  const m = await getMatch(id);
  const seatOf = (i: number) => m.players.findIndex((x: { userId: string }) => x.userId === players[i].userId);
  return { id, pages, players, seatOf };
}

async function ship(page: Page) {
  await page.locator("[data-ship]").click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Ship it" }).click();
  await expect(root(page)).toHaveAttribute("data-done", "true");
}

const bots = (id: string, userIds: string[], style = "raider") => admin().mutation(anyApi.testing.crunchBots, { id, userIds, style });

test("Crunch is retired: folded away on Games, past games only, and no rating on Crew", async ({ phones }) => {
  test.setTimeout(180_000);
  const { id, pages, players } = await startGame(phones, { sprints: 6 });
  const [pa] = pages;
  for (let sprint = 0; sprint < 6; sprint++) {
    await bots(
      id,
      players.map((p) => p.userId),
    );
    await expect.poll(async () => (await stateOf(id)).history.length).toBe(sprint + 1);
  }
  await expect(pa.getByRole("region", { name: "Result" })).toBeVisible();
  await expect(pa.getByRole("button", { name: "Rematch" })).toHaveCount(0);

  await pa.goto("/games");
  await expect(pa.getByRole("heading", { name: "Scrabble" })).toBeVisible();
  await expect(pa.getByRole("heading", { name: "Crunch" })).toHaveCount(0);
  const shelf = pa.getByRole("region", { name: "Retired games" });
  await shelf.getByRole("button", { name: "Retired" }).click();
  await expect(shelf.getByRole("heading", { name: "Crunch" })).toBeVisible();
  await shelf.getByRole("link", { name: "Past Crunch games" }).scrollIntoViewIfNeeded();
  await ready(pa);
  await shot(pa, "retired");
  await shelf.getByRole("link", { name: "Past Crunch games" }).click();
  await expect(pa).toHaveURL(/\/crunch$/);

  await pa.goto("/crunch/mode/classic");
  await expect(pa.getByRole("button", { name: "Retired" })).toBeDisabled();
  await expect(pa.getByRole("button", { name: "Open a game" })).toHaveCount(0);
  await expect(pa.getByRole("heading", { name: "Challenge" })).toHaveCount(0);
  await expect(pa.getByText(/won of 1/).first(), "the game was rated").toBeVisible();
  await ready(pa);
  await shot(pa, "mode");

  await pa.goto("/crew");
  await ready(pa);
  await expect(pa.getByRole("region", { name: "Ratings" })).toHaveCount(0);
});

test("two phones: a sprint stays hidden until it ships, then ops land when it closes", async ({ phones }) => {
  test.setTimeout(180_000);
  const { id, pages, players, seatOf } = await startGame(phones, { sprints: 6 });
  const [pa, pb] = pages;
  const [sa, sb] = [seatOf(0), seatOf(1)];

  await expect(root(pa)).toHaveAttribute("data-sprint", "0");
  await expect(pa.getByRole("button", { name: "Ops open in sprint 2" })).toBeDisabled();
  await pa.locator("[data-perk]").first().click();
  await expect(pa.locator("[data-perk]")).toHaveCount(0);
  await expect(pa.locator("[data-ship]"), "Ship stays quiet while there's something worth buying").not.toHaveAttribute(
    "data-ready",
    "true",
  );
  await expect(pa.getByRole("group", { name: "Hire" }).locator("[data-offer]").first()).toBeVisible();
  await expect(pa.getByRole("group", { name: "Boosts" }).locator('[data-offer="night"]')).toBeVisible();

  const before = await numberOf(pa, "data-shipped");
  for (let i = 0; i < 5; i++) await key(pa).click();
  await expect(key(pa)).toHaveAttribute("data-coffee", /^\d+$/);
  await expect.poll(() => numberOf(pa, "data-shipped")).toBeGreaterThan(before);
  await sent(pa);
  expect((await deskOf(id, players[0].userId)).shipped, "taps reach the server").toBeGreaterThan(before);

  const left = await numberOf(pa, "data-left");
  await expect
    .poll(async () => {
      await pa.locator("[data-best]").click();
      return numberOf(pa, "data-left");
    }, "buying something you can't afford yet runs the clock")
    .toBeLessThan(left);
  await pa.locator("[data-run]").click();
  await expect(root(pa)).toHaveAttribute("data-running", "true");
  const running = await numberOf(pa, "data-left");
  await expect.poll(() => numberOf(pa, "data-left")).toBeLessThan(running);
  await pa.locator(`[data-seat="${sa}"]`).click();
  await expect(root(pa), "opening a sheet stops the clock").not.toHaveAttribute("data-running", "true");
  await pa.getByRole("button", { name: "Close" }).click();
  await sent(pa);
  await shot(pa, "playing");

  await expect(pb.locator(`[data-seat="${sa}"]`), "the other phone only learns you've started").toHaveAttribute("data-status", "working");
  await expect(pb.locator("[data-watch]")).toHaveCount(0);
  const hidden = await stateOf(id);
  expect(hidden.players[sa].score, "nothing public moves mid-sprint").toBe(0);
  expect(hidden.history).toEqual([]);

  await ship(pa);
  await expect(pa.locator("[data-watch]")).toBeVisible();
  await expect(pb.locator(`[data-seat="${sa}"]`)).toHaveAttribute("data-shipped", "true");
  await expect(pa.getByText("Shipped. Waiting on Chris")).toBeVisible();

  for (let i = 0; i < 3; i++) await key(pb).click();
  await expect
    .poll(async () => Number(await pa.locator(`[data-watch-seat="${sb}"]`).getAttribute("data-made")), "watching them live")
    .toBeGreaterThan(0);
  await shot(pa, "watching");
  await ship(pb);

  for (const p of pages) await expect(root(p)).toHaveAttribute("data-sprint", "1");
  const closed = await stateOf(id);
  expect(closed.players[sa].score).toBeGreaterThan(closed.players[sb].score);

  await pb.getByRole("button", { name: "Ops", exact: true }).click();
  await expect(pb.getByRole("dialog")).toBeVisible();
  await holdsStill(pb);
  await shot(pb, "ops");
  await pb.locator('[data-op="push"]').click();
  await expect(pb.locator("[data-ops]")).toHaveAttribute("data-ops", "1");
  await expect(pb.locator('[data-op="poach"]'), "one op a sprint").toBeDisabled();
  await pb.getByRole("button", { name: "Close" }).click();
  await sent(pb);
  expect((await deskOf(id, players[1].userId)).ops.map((o) => o.op)).toEqual(["push"]);
  expect(JSON.stringify((await getMatch(id)).state), "ops stay secret").not.toContain("push");

  await bots(id, [players[0].userId], "builder");
  await ship(pb);
  for (const p of pages) await expect(root(p)).toHaveAttribute("data-sprint", "2");
  const after = await stateOf(id);
  const push = after.history[1].ops.find((o) => o.op === "push")!;
  expect(push).toMatchObject({ by: sb, target: sa });
  expect(push.took, "taken from the one who wrote more").toBeGreaterThan(0);
  await expect(pa.locator("[data-incoming]")).toContainText("Chris force-pushed you");
  await shot(pa, "incoming");
  await pa.locator("[data-incoming]").getByRole("button").click();
  await pa.locator("[data-run]").click();
  await expect(root(pa)).toHaveAttribute("data-running", "true");
  await pa.getByRole("button", { name: "Menu" }).click();
  await expect(root(pa), "so does the menu").not.toHaveAttribute("data-running", "true");
  const menu = pa.getByRole("dialog", { name: "Crunch" });
  await expect(menu.getByRole("region", { name: "Scores" }).getByRole("listitem").filter({ hasText: "You" })).toContainText("/min");
  const sprints = menu.getByRole("region", { name: "Sprints so far" }).getByRole("listitem");
  await expect(sprints.first()).toContainText("Sprint 2");
  await expect(sprints.filter({ hasText: "Chris force-pushed you" })).toHaveCount(1);
  await expect(sprints.last()).toContainText("Sprint 1");
  await holdsStill(pa);
  await shot(pa, "log");
});

test("resigning is in the menu, and once you're out you watch", async ({ phones }) => {
  test.setTimeout(120_000);
  const { id, pages } = await startGame(phones, {}, ["Shlok", "Chris", "Sam"]);
  const [pa] = pages;
  await resign(pa);
  await expect(pa.getByText("You\u2019re out. Stick around to see who wins.")).toBeVisible();
  expect((await getMatch(id)).status).toBe("active");
});

test("a whole game: bots play it out and everyone sees the result", async ({ phones }) => {
  test.setTimeout(180_000);
  const { id, pages, players } = await startGame(phones, { sprints: 6 }, ["Shlok", "Chris", "Sam"]);
  for (let sprint = 0; sprint < 6; sprint++) {
    await bots(
      id,
      players.map((p) => p.userId),
    );
    await expect.poll(async () => (await stateOf(id)).history.length).toBe(sprint + 1);
  }
  await expect.poll(async () => (await getMatch(id)).status).toBe("finished");
  for (const p of pages) await expect(p.getByRole("region", { name: "Result" })).toBeVisible();
  await expect(pages[0].getByText("6 sprints shipped")).toBeVisible();
  await ready(pages[0]);
  await shot(pages[0], "result");
});

test("on its side: the key on the left, the shop in the side column, all on screen", async ({ phones }) => {
  test.setTimeout(120_000);
  const { pages } = await startGame(phones);
  const [pa] = pages;
  await simulateSafeAreas(pa, SAFE_LANDSCAPE);
  await rotate(pa, "landscape");
  await expect(key(pa)).toBeVisible();
  await holdsStill(pa);
  await expectFitsScreen(pa);
  await shot(pa, "landscape-perks");
  await pa.locator("[data-perk]").first().click();
  await holdsStill(pa);
  await expectFitsScreen(pa);
  const cap = (await key(pa).boundingBox())!;
  const best = (await pa.locator("[data-best]").boundingBox())!;
  expect(best.x, "the shop sits right of the key").toBeGreaterThan(cap.x);
  await shot(pa, "landscape");
  await pa.locator("[data-best]").click();
  await ship(pa);
  await holdsStill(pa);
  await expectFitsScreen(pa);
  await rotate(pa, "portrait");
  await holdsStill(pa);
  await expectFitsScreen(pa, SAFE_PORTRAIT);
});

test("crunch-screens", async ({ phones }) => {
  test.skip(!SHOTS, "Screenshots only");
  test.setTimeout(180_000);
  const { id, pages, players } = await startGame(phones, {}, ["Shlok", "Chris", "Sam", "Alex"]);
  const [pa] = pages;
  const everyone = players.map((p) => p.userId);
  for (let sprint = 0; sprint < 3; sprint++) {
    await bots(id, everyone);
    await expect.poll(async () => (await stateOf(id)).history.length).toBe(sprint + 1);
  }
  await expect(root(pa)).toHaveAttribute("data-sprint", "3");
  await bots(id, everyone.slice(2));
  await shot(pa, "four-perks");
  await pa.locator("[data-perk]").first().click();
  await holdsStill(pa);
  await shot(pa, "four-playing");
  await pa.emulateMedia({ colorScheme: "dark" });
  await shot(pa, "four-playing-dark");
  await pa.getByRole("button", { name: /^Ops/ }).click();
  await holdsStill(pa);
  await shot(pa, "four-ops-dark");
});
