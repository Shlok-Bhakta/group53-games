import type { Page } from "@playwright/test";
import { anyApi } from "convex/server";
import { FRAME_COLOR } from "../convex/palette";
import { admin, createPlayer, expect, phone, readyForShot, resign, test } from "./fixtures";
import { rotate } from "./landscape";

test.skip(!process.env.SCREENS, "Set SCREENS=1 to capture review screenshots");

const AV = {
  shlok: "https://cdn.discordapp.com/avatars/719077732042014761/44639fc5bce7c79f99de5625f7fed7a8.png?size=256",
  chris: "https://cdn.discordapp.com/avatars/492431153375084547/f69aa29f75cacbf294c0d465c351d701.png?size=256",
};

async function enablePush(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Turn on notifications" }).click();
  await expect(page.getByText("Turn on notifications to play")).toHaveCount(0);
}
const shot = async (page: Page, name: string, full = false) => {
  await readyForShot(page);
  await page.screenshot({ path: `e2e/.state/screens/chess-${name}.png`, fullPage: full });
};
const countdownShot = async (page: Page, name: string) => {
  await expect(page.locator('[data-countdown="2"]')).toBeVisible();
  await page.screenshot({ path: `e2e/.state/screens/chess-${name}.png` });
};
const playing = async (...pages: Page[]) => {
  for (const page of pages) await expect(page.locator("[data-playing]")).toBeVisible();
};
const tap = async (page: Page, from: string, to: string) => {
  await page.locator(`[data-square=${from}]`).click();
  await page.locator(`[data-square=${to}]`).click();
};

test("chess screens", async ({ browser }) => {
  test.setTimeout(180_000);
  const shlok = await createPlayer("WashableBowl700", { image: AV.shlok, frame: "holo", badge: "🐐" });
  const chris = await createPlayer("chrisis14", { image: AV.chris, frame: "comet", frameColor: FRAME_COLOR.blue });
  const mk = async (p: typeof shlok, scheme: "dark" | "light" = "dark") => {
    const ctx = await browser.newContext({
      viewport: { width: 393, height: 852 },
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
      colorScheme: scheme,
    });
    return phone(ctx, { player: p, notifications: "granted" });
  };
  const a = await mk(shlok);
  const b = await mk(chris, "light");
  await enablePush(a);
  await enablePush(b);

  await a.goto("/");
  await shot(a, "home-empty");
  await a.goto("/games");
  await shot(a, "games");
  await a.goto("/chess");
  await shot(a, "hub", true);
  await a.goto("/chess/mode/classic");
  await shot(a, "mode-classic", true);
  await a.getByRole("button", { name: "Find a game" }).click();
  await a.waitForURL(/\/chess\/[a-z0-9]+$/);
  await shot(a, "lobby");
  const id = a.url().split("/chess/")[1];

  await b.goto("/chess/mode/classic");
  await shot(b, "mode-join-light", true);
  await b.getByRole("button", { name: "Join a game" }).click();
  await expect(b.getByRole("grid")).toBeVisible();
  const m = await admin().query(anyApi.testing.getMatch, { id });
  const white = m.players.find((p: { color: string }) => p.color === "w").userId === shlok.userId ? a : b;
  const black = white === a ? b : a;
  for (const [pg, f, t] of [
    [white, "e2", "e4"],
    [black, "e7", "e5"],
    [white, "g1", "f3"],
    [black, "b8", "c6"],
    [white, "f1", "c4"],
  ] as const) {
    await tap(pg, f, t);
    await pg.getByRole("button", { name: /^Confirm/ }).click();
    await expect(pg === white ? black.getByLabel("Moves") : white.getByLabel("Moves")).toContainText(
      f === "g1" ? "Nf3" : f === "b8" ? "Nc6" : f === "f1" ? "Bc4" : t,
    );
  }
  await black.locator("[data-square=g8]").click();
  await shot(black, "classic-selected");
  await shot(white, "classic-waiting");
  await white.getByRole("button", { name: "Menu" }).click();
  await expect(white.getByRole("dialog").getByRole("region", { name: "Players" })).toBeVisible();
  await shot(white, "classic-menu");
  await white.keyboard.press("Escape");
  await expect(white.getByRole("dialog")).toHaveCount(0);
  await black.locator("[data-square=f6]").click();
  await black.emulateMedia({ colorScheme: "dark" });
  await shot(black, "classic-confirm-dark");
  await black.emulateMedia({ colorScheme: "light" });
  await shot(black, "classic-confirm-light");
  await black.getByRole("button", { name: "Cancel", exact: true }).click();
  await white.getByRole("button", { name: "Previous move" }).click();
  await white.getByRole("button", { name: "Previous move" }).click();
  await expect(white.getByLabel("Moves").locator("[aria-current=step]")).toHaveText("Nf3");
  await shot(white, "classic-history");
  await white.getByRole("button", { name: "Back to the current position" }).click();
  for (const [pg, f, t, san] of [
    [black, "g8", "f6", "Nf6"],
    [white, "f3", "g5", "Ng5"],
    [black, "d7", "d5", "d5"],
    [white, "e4", "d5", "exd5"],
    [black, "f6", "d5", "Nxd5"],
    [white, "g5", "f7", "Nxf7"],
  ] as const) {
    await tap(pg, f, t);
    await pg.getByRole("button", { name: /^Confirm/ }).click();
    await expect((pg === white ? black : white).getByLabel("Moves")).toContainText(san);
  }
  await shot(white, "classic-captured");
  await white.emulateMedia({ colorScheme: "dark" });
  await shot(white, "classic-captured-dark");
  await white.emulateMedia({ colorScheme: white === a ? "dark" : "light" });
  for (const [pg, f, t, san] of [
    [black, "e8", "f7", "Kxf7"],
    [white, "d1", "g4", "Qg4"],
  ] as const) {
    await tap(pg, f, t);
    await pg.getByRole("button", { name: /^Confirm/ }).click();
    await expect((pg === white ? black : white).getByLabel("Moves")).toContainText(san);
  }
  await resign(black);
  await expect(white.getByRole("heading", { name: "You won" })).toBeVisible();
  await shot(white, "classic-result", true);
  await white.getByRole("button", { name: "Game review" }).click();
  await expect(white.locator("[data-accuracy]")).toHaveCount(2, { timeout: 60_000 });
  await shot(white, "classic-review");
  await expect(white.getByRole("region", { name: "Game review" }).locator("[data-review-line]")).toContainText("Blunder");
  await expect(white.locator("[data-best-move]")).toBeVisible();
  await shot(white, "classic-review-mistake");
  await white.getByRole("region", { name: "Game review" }).getByRole("button", { name: "Review summary" }).click();
  await expect(white.getByRole("dialog", { name: "Game review" })).toBeVisible();
  await shot(white, "classic-review-summary");
  await white.getByRole("dialog", { name: "Game review" }).getByRole("button", { name: "Close" }).click();
  await expect(white.getByRole("dialog", { name: "Game review" })).toHaveCount(0);
  await black.getByRole("button", { name: "Game review" }).click();
  await expect(black.locator("[data-accuracy]")).toHaveCount(2);
  await shot(black, "classic-review-light");
  await b.goto("/");
  await a.goto(`/chess/${id}`);
  await a.getByRole("button", { name: "Rematch" }).click();
  await expect(a.getByText(/Rematch sent to/)).toBeVisible();
  await shot(a, "rematch-sent");
  await expect(b.getByRole("region", { name: /Rematch from/ })).toBeVisible();
  await shot(b, "rematch-home");
  await b.goto(`/chess/${id}`);
  await expect(b.getByRole("button", { name: "Accept rematch" })).toBeVisible();
  await shot(b, "rematch-asked", true);
  await b.getByRole("button", { name: "Game review" }).click();
  await expect(b.getByRole("button", { name: "Rematch?" })).toBeVisible();
  await shot(b, "rematch-review");
  await b.getByRole("button", { name: "Rematch?" }).click();
  await a.goto("/");
  await expect(a.getByRole("region", { name: "Waiting" })).toBeVisible();
  await shot(a, "rematch-waiting-home");
  await a.getByRole("region", { name: "Waiting" }).getByRole("link").first().click();
  await expect(a.getByRole("heading", { name: /Rematch sent to/ })).toBeVisible();
  await shot(a, "rematch-lobby");
  await b.getByRole("button", { name: "Accept rematch" }).click();
  await expect(b.getByRole("grid", { name: "Classic chess board" })).toBeVisible();
  await a.goto(`/chess/${id}`);
  await expect(a.getByRole("link", { name: "Go to the rematch" })).toBeVisible();
  await shot(a, "rematch-on", true);

  await a.goto("/chess/mode/realtime");
  await a.getByRole("button", { name: "Find a game" }).click();
  await a.waitForURL(/\/chess\/[a-z0-9]+$/);
  const rid = a.url().split("/chess/")[1];
  await b.goto(`/chess/${rid}`);
  await b.getByRole("button", { name: "Join game" }).click();
  await countdownShot(a, "rt-countdown");
  await playing(a, b);
  const rm = await admin().query(anyApi.testing.getMatch, { id: rid });
  const rw = rm.players.find((p: { color: string }) => p.color === "w").userId === shlok.userId ? a : b;
  const rb = rw === a ? b : a;
  await tap(rw, "e2", "e4");
  await tap(rb, "d7", "d5");
  await tap(rw, "g1", "f3");
  await expect(rw.locator('[data-piece="wN"][data-status=moving]')).toHaveCount(1);
  await shot(rw, "rt-moving");
  await expect(rw.locator('[data-piece^="w"][data-status=cooldown]')).toHaveCount(2);
  await tap(rw, "e4", "e5");
  await rw.locator("[data-square=f3]").click();
  await shot(rw, "rt-cooldown");
  await resign(rw);
  await expect(rb.getByRole("heading", { name: "You won" })).toBeVisible();
  await shot(rb, "result", true);

  await white.goto(`/chess/${id}`);
  await rotate(white, "landscape");
  await shot(white, "classic-landscape");
  await white.getByRole("button", { name: "Game review" }).click();
  await shot(white, "classic-review-landscape");
});

test("plan screens", async ({ browser }) => {
  test.setTimeout(90_000);
  const shlok = await createPlayer("WashableBowl700", { image: AV.shlok, frame: "holo", badge: "🐐" });
  const chris = await createPlayer("chrisis14", { image: AV.chris });
  const id = await admin().action(anyApi.testing.startMatch, { mode: "chess:classic", a: shlok.userId, b: chris.userId });
  const ctx = await browser.newContext({
    viewport: { width: 393, height: 852 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    colorScheme: "dark",
  });
  const a = await phone(ctx, { player: shlok, notifications: "granted" });
  await enablePush(a);
  await a.goto(`/chess/${id}`);
  await rotate(a, "portrait");
  await tap(a, "e2", "e4");
  await a.getByRole("button", { name: /^Confirm/ }).click();
  await expect(a.getByRole("button", { name: "Offer draw" })).toBeVisible();
  await shot(a, "plan-waiting");
  await a.getByRole("button", { name: "Plan ahead" }).click();
  await shot(a, "plan-empty");
  const line = async (...moves: [string, string][]) => {
    for (const [from, to] of moves) await tap(a, from, to);
  };
  await line(["e7", "e5"], ["g1", "f3"], ["b8", "c6"], ["f1", "b5"]);
  await shot(a, "plan-line");
  await a.getByRole("button", { name: /^Auto-play/ }).click();
  await a.getByRole("button", { name: "Back up" }).click();
  await a.getByRole("button", { name: "Back up" }).click();
  await line(["g8", "f6"], ["f3", "e5"]);
  await a.getByRole("button", { name: /^If Nf6/ }).click();
  await a.getByRole("button", { name: "Start" }).click();
  await line(["c7", "c5"], ["g1", "f3"]);
  await a.getByRole("button", { name: /^If c5/ }).click();
  await shot(a, "plan-armed");
  await a.getByRole("button", { name: "Draw", exact: true }).click();
  const at = async (sq: string) => {
    const b = (await a.locator(`[data-square=${sq}]`).boundingBox())!;
    return [b.x + b.width / 2, b.y + b.height / 2] as const;
  };
  for (const [pen, from, to] of [
    ["Green", "d2", "d4"],
    ["Red", "b8", "c6"],
    ["Blue", "f7", "f7"],
  ]) {
    await a.getByRole("button", { name: pen, exact: true }).click();
    await a.mouse.move(...(await at(from)));
    await a.mouse.down();
    await a.mouse.move(...(await at(to)), { steps: 4 });
    await a.mouse.up();
  }
  await expect(a.locator("[data-marks='3']")).toBeVisible();
  await shot(a, "plan-draw");
  await a.emulateMedia({ colorScheme: "light" });
  await shot(a, "plan-draw-light");
  await a.getByRole("button", { name: "Draw", exact: true }).click();
  await rotate(a, "landscape");
  await shot(a, "plan-landscape");
  await rotate(a, "portrait");
  await a.getByRole("button", { name: "Done" }).click();
  await shot(a, "plan-ready-light");
  await a.setViewportSize({ width: 375, height: 667 });
  await a.getByRole("button", { name: /^Plan, / }).click();
  await shot(a, "plan-small");
});

test("four-player screens", async ({ browser }) => {
  test.setTimeout(240_000);
  const people = await Promise.all([
    createPlayer("WashableBowl700", { image: AV.shlok, frame: "holo", badge: "🐐" }),
    createPlayer("chrisis14", { image: AV.chris, frame: "comet", frameColor: FRAME_COLOR.blue }),
    createPlayer("samwise"),
    createPlayer("alex_dev"),
  ]);
  const mk = async (p: (typeof people)[number], scheme: "dark" | "light" = "dark") => {
    const ctx = await browser.newContext({
      viewport: { width: 393, height: 852 },
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
      colorScheme: scheme,
    });
    return phone(ctx, { player: p, notifications: "granted" });
  };
  const pages = [await mk(people[0]), await mk(people[1], "light"), await mk(people[2]), await mk(people[3])];
  for (const p of pages) await enablePush(p);
  const [a, b, c] = pages;

  await admin().action(anyApi.testing.startMatch, { mode: "chess:classic", a: people[1].userId, b: people[0].userId });
  await a.goto("/chess/mode/four");
  for (const n of ["chrisis14", "samwise"]) await a.getByRole("button", { name: n, exact: true }).click();
  await shot(a, "four-challenge-sheet");
  await a.getByRole("button", { name: /Challenge 2/ }).click();
  await a.waitForURL(/\/chess\/[a-z0-9]+$/);
  await shot(a, "four-lobby");
  await b.goto("/");
  await shot(b, "home-inbox-light", true);
  await b.goto("/chess");
  await shot(b, "hub-light", true);

  const id = await admin().action(anyApi.testing.startFour, { mode: "chess:four", players: people.map((p) => p.userId) });
  for (const p of pages) await p.goto(`/chess/${id}`);
  const moves: [number, string, string][] = [
    [0, "e2", "e4"],
    [1, "b5", "d5"],
    [2, "f13", "f11"],
    [3, "m10", "k10"],
    [0, "e1", "f3"],
    [1, "a5", "c6"],
  ];
  for (const [i, f, t] of moves) {
    await tap(pages[i], f, t);
    await pages[i].getByRole("button", { name: /^Confirm/ }).click();
    await expect(pages[(i + 1) % 4].getByLabel("Moves")).toContainText(t);
  }
  await c.locator("[data-square=f11]").click();
  await shot(c, "four-yellow-selected", true);
  await shot(a, "four-red", true);
  await shot(b, "four-blue-light", true);
  await c.locator("[data-square=f10]").click();
  await shot(c, "four-confirm", true);
  await c.getByRole("button", { name: "Cancel", exact: true }).click();
  const trades: [number, string, string][] = [
    [2, "j14", "i12"],
    [3, "n9", "j13"],
    [0, "e4", "d5"],
    [1, "a6", "f1"],
    [2, "i14", "j13"],
    [3, "n5", "l4"],
    [0, "d1", "f1"],
    [1, "b4", "c4"],
    [2, "e14", "f12"],
    [3, "l4", "k2"],
    [0, "d5", "c6"],
    [1, "b7", "c6"],
  ];
  for (const [n, [i, f, t]] of trades.entries()) {
    await tap(pages[i], f, t);
    await pages[i].getByRole("button", { name: /^Confirm/ }).click();
    await expect(pages[(i + 1) % 4].getByLabel("Moves").getByRole("button")).toHaveCount(moves.length + n + 1);
  }
  await expect(a.locator('[data-seat=red] [data-captured="3"]')).toBeVisible();
  await shot(a, "four-captured", true);
  await a.getByRole("button", { name: "Menu", exact: true }).click();
  await expect(a.getByRole("dialog").getByRole("list", { name: "Scores" })).toBeVisible();
  await shot(a, "four-menu");
  await a.keyboard.press("Escape");
  await expect(a.getByRole("dialog")).toHaveCount(0);

  const rid = await admin().action(anyApi.testing.startFour, { mode: "chess:realtime4", players: people.map((p) => p.userId) });
  for (const p of pages) await p.goto(`/chess/${rid}`);
  await countdownShot(a, "four-rt-countdown");
  await playing(a, b);
  await Promise.all([tap(a, "e2", "e4"), tap(b, "b5", "d5")]);
  await expect(a.locator("[data-status=moving]").first()).toBeVisible();
  await shot(a, "four-rt-moving", true);
  await resign(pages[3]);
  await expect(a.locator('[data-piece^="dead"]')).toHaveCount(16);
  await shot(a, "four-rt-grey", true);
  await rotate(a, "landscape");
  await shot(a, "four-rt-landscape");
  await a.goto(`/chess/${id}`);
  await rotate(a, "landscape");
  await shot(a, "four-landscape");
});
