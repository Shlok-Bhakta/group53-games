import type { Page } from "@playwright/test";
import { anyApi } from "convex/server";
import { matchPath } from "../convex/modes";
import { admin, createPlayer, expect, ready, test, type Phones } from "./fixtures";
import { RULES, excuse, seenOn, type RuleName } from "./rules";

const BOX = "position:absolute;margin:0;font:16px/20px sans-serif;";

async function blankPage(phones: Phones, html: string) {
  const page = await phones.open();
  await page.route("**/rules-page/*", (route) => route.fulfill({ contentType: "text/html", body: `<!doctype html><body>${html}</body>` }));
  await page.goto("/rules-page/match1");
  return page;
}

const serverSays = (page: Page, match: { status: string; turn?: string }) =>
  page.evaluate((match) => {
    const server = (window as unknown as { __server: { me: string; matches: Record<string, unknown> } }).__server;
    server.me = "me";
    server.matches.match1 = match;
    document.body.append("");
  }, match);

test("every rule catches the thing it's for", async ({ phones }) => {
  test.setTimeout(60_000);
  const broken = await blankPage(
    phones,
    `<p style="${BOX}top:0">Waiting for undefined</p>
     <p style="${BOX}top:30px">The server hiccuped</p>
     <div aria-busy="true" style="${BOX}top:60px;width:50px;height:20px"></div>
     <div role="dialog" data-state="closed" style="${BOX}top:90px;width:50px;height:20px"></div>
     <p style="${BOX}top:120px">Leaderboard</p><p style="${BOX}top:126px">Recent games</p>
     <p style="${BOX}top:160px">Chris</p><div style="${BOX}top:155px;width:90px;height:30px;background:red"></div>
     <div style="${BOX}top:200px;height:10px;overflow:hidden">Sliced in half</div>
     <ul style="${BOX}top:580px;height:30px;padding:0;overflow:hidden"><li style="height:44px">Second row</li></ul>
     <p style="${BOX}top:620px">Crew<span style="position:absolute;right:0;top:0;width:18px;height:18px;background:green">1</span></p>
     <p class="truncate" style="${BOX}top:230px;width:24px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">Christopher</p>
     <button style="${BOX}top:260px;width:90px;height:44px">Rematch</button><div style="${BOX}top:260px;width:90px;height:44px;background:red"></div>
     <div style="${BOX}top:310px;width:2000px;height:10px"></div>
     <p style="${BOX}top:330px">Your move</p>
     <button id="share" style="${BOX}top:360px;width:90px;height:44px">Share</button>
     <div role="grid" style="${BOX}top:420px;width:90px;height:90px"></div>`,
  );
  await serverSays(broken, { status: "active", turn: "them" });
  await expect(async () => {
    await broken.locator("#share").click();
    await expect.poll(() => seenOn(broken), { timeout: 3_000 }).toContain("taps-answer");
  }).toPass();
  await broken.locator("[role=grid]").evaluate((board: HTMLElement) => (board.style.top = "440px"));
  await expect.poll(() => seenOn(broken)).toContain("board-steady");
  await serverSays(broken, { status: "finished" });
  const empty = await blankPage(phones, "");

  const rules = Object.keys(RULES) as RuleName[];
  await expect.poll(() => [...new Set([...seenOn(broken), ...seenOn(empty)])].sort(), { timeout: 30_000 }).toEqual([...rules].sort());
  excuse(broken, ...rules);
  excuse(empty, ...rules);
});

test("the rules leave a healthy screen alone", async ({ phones }) => {
  test.setTimeout(45_000);
  const page = await blankPage(
    phones,
    `<p style="${BOX}top:0">Nanette undefines nothing</p>
     <p class="truncate" style="${BOX}top:30px;width:60px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">Christopher</p>
     <div style="${BOX}top:60px;height:30px;overflow-y:auto"><p style="margin:0">One</p><p style="margin:0">Scrolls into view</p></div>
     <div style="${BOX}top:100px;background:red;padding:4px">Badge</div><p style="${BOX}top:130px">Right below it</p>
     <p style="${BOX}top:160px">Your move</p>
     <button id="share" style="${BOX}top:200px;width:90px;height:44px" onclick="this.textContent = 'Copied'">Share</button>
     <div id="screen" style="${BOX}top:260px;transform:translateX(40px)"><div role="grid" style="width:90px;height:90px"></div></div>
     <button style="${BOX}top:360px;width:90px;height:44px">Behind a sheet</button>
     <div role="dialog" data-state="open" style="position:fixed;inset:350px 0 0 0;background:white">Pick a colour</div>`,
  );
  await serverSays(page, { status: "active", turn: "me" });
  await page.locator("#share").click();
  await expect(page.locator("#share")).toHaveText("Copied");
  const wait = async (ms: number) => {
    const from = Date.now();
    await expect.poll(() => Date.now() - from, { timeout: ms + 5_000 }).toBeGreaterThan(ms);
  };
  await wait(1_500);
  await page.locator("#screen").evaluate((screen) => (screen.style.transform = "none"));
  await wait(Math.max(...Object.values(RULES).map((rule) => rule.forMs)) + 1_000);
  expect(seenOn(page)).toEqual([]);
});

for (const mode of ["chess:classic", "connect:classic", "tictactoe:classic"] as const)
  test(`a real board that moves is noticed (${mode})`, async ({ phones }) => {
    const [me, chris] = [await createPlayer("Shlok"), await createPlayer("Chris")];
    const id = await admin().mutation(anyApi.testing.openLobbyAs, { userId: me.userId, mode, settings: {} });
    await admin().mutation(anyApi.testing.joinAs, { id, userId: chris.userId });
    const page = await phones.open({ player: me, push: "on" });
    await page.goto(matchPath({ _id: id, mode }));
    const board = page.locator("[role=grid], [role=group][aria-label=Board]");
    await expect(board).toBeVisible();
    await ready(page);
    await expect(async () => {
      await board.evaluate((el: HTMLElement) => (el.style.marginTop = el.style.marginTop ? "" : "40px"));
      await expect.poll(() => seenOn(page), { timeout: 2_000 }).toContain("board-steady");
    }).toPass();
    excuse(page, "board-steady");
  });
