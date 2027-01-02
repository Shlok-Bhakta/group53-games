import type { Page } from "@playwright/test";
import { anyApi } from "convex/server";
import { FRAME_COLOR } from "../convex/palette";
import {
  admin,
  createPlayer,
  expect as plain,
  fillLobby,
  getMatch,
  holdsStill,
  openLobby,
  ready,
  readyForShot,
  resign,
  test,
  type Phones,
} from "./fixtures";
import { LANDSCAPE, SAFE_LANDSCAPE, expectFitsScreen, rotate, simulateSafeAreas } from "./landscape";
import { excuse } from "./rules";

const expect = plain.configure({ timeout: 25_000 });
test.describe.configure({ timeout: 180_000 });

type Sent = { fn: string; args: Record<string, unknown> };
const sentBy = new WeakMap<Page, Sent[]>();
function recordSent(page: Page) {
  const sent: Sent[] = [];
  sentBy.set(page, sent);
  page.on("websocket", (socket) =>
    socket.on("framesent", ({ payload }) => {
      const msg = JSON.parse(payload.toString()) as { type?: string; udfPath?: string; args?: Record<string, unknown>[] };
      if (msg.type === "Mutation") sent.push({ fn: msg.udfPath!.replace(".js:", ":"), args: msg.args![0] });
    }),
  );
}
const lastSent = (page: Page, fn: string) => () =>
  sentBy
    .get(page)!
    .filter((m) => m.fn === fn)
    .at(-1)?.args;

async function table(phones: Phones, names: string[], opts: { reducedMotion?: boolean; profiles?: Record<string, unknown>[] } = {}) {
  const players = await Promise.all(names.map((n, i) => createPlayer(n, opts.profiles?.[i])));
  const pages = await Promise.all(players.map((player) => phones.open({ player, push: "on", reducedMotion: opts.reducedMotion })));
  pages.forEach(recordSent);
  return { players, pages, pageOf: (userId: string) => pages[players.findIndex((p) => p.userId === userId)] };
}
function watchErrors(pages: Page[]) {
  const errors: string[] = [];
  for (const p of pages) {
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("console", (msg) => void (msg.type() === "error" && errors.push(msg.text().slice(0, 300))));
  }
  return errors;
}
const myCards = (page: Page) => page.getByRole("group", { name: "Your cards" }).locator("[data-card]");
const boardCards = (page: Page) =>
  page.getByRole("group", { name: "Poker table" }).getByRole("group", { name: "Board" }).locator("[data-card]");

async function twoPlayerGame(phones: Phones, mode = "holdem", opts: { reducedMotion?: boolean } = {}) {
  const t = await table(phones, ["Shlok", "Chris"], opts);
  const [pa, pb] = t.pages;
  const id = await openLobby(pa, "poker", mode);
  await fillLobby(pa, [pb]);
  await expect(pa.getByRole("group", { name: "Poker table" })).toBeVisible();
  await expect(pb.getByRole("group", { name: "Poker table" })).toBeVisible();
  const m = await getMatch(id);
  const [a, b] = t.players;
  const firstIsA = m.players[m.state.turn].userId === a.userId;
  const first = firstIsA ? { player: a, page: pa } : { player: b, page: pb };
  const second = firstIsA ? { player: b, page: pb } : { player: a, page: pa };
  return { id, first, second };
}

type Frame = { hand: number; board: number; banner: string; result: boolean };
function film(page: Page, ms: number) {
  return page.evaluate(
    (ms) =>
      new Promise<Frame[]>((done) => {
        const frames: Frame[] = [];
        const t0 = performance.now();
        const frame = () => {
          const table = document.querySelector("[data-table]");
          frames.push({
            hand: Number(table?.getAttribute("data-hand") ?? 0),
            board: table?.querySelectorAll('[aria-label="Board"] [data-card]').length ?? 0,
            banner: table?.querySelector("p[data-pile]")?.textContent ?? "",
            result: !!document.querySelector('section[aria-label="Result"]'),
          });
          if (frames.at(-1)!.result || performance.now() - t0 > ms) done(frames);
          else requestAnimationFrame(frame);
        };
        frame();
      }),
    ms,
  );
}
type Cards = { held?: string[][]; deck?: string[] };
const patch = (id: string, state: Record<string, unknown>, cards: Cards = {}) =>
  admin().mutation(anyApi.testing.pokerPatch, { id, state, ...cards });

test.describe("Poker", () => {
  test("the game card opens the Poker page with its four games", async ({ phones }) => {
    const me = await createPlayer("Shlok");
    const page = await phones.open({ player: me, push: "on" });
    await page.goto("/games");
    await page.getByRole("link", { name: "Play Poker" }).click();
    await expect(page).toHaveURL(/\/poker$/);
    await expect(page.getByRole("region", { name: "Async" }).getByRole("link")).toHaveText([
      /Hold'em/,
      /Omaha/,
      /Short Deck/,
      /5-Card Draw/,
    ]);
    await page.getByRole("link", { name: "Omaha" }).click();
    await expect(page.getByRole("heading", { name: "Poker Omaha", level: 1 })).toBeVisible();
    await expect(page.getByText(/exactly two of your four cards/)).toBeVisible();
    await expect(page.getByText(/Pot limit/).first()).toBeVisible();
  });

  test("the table shows everyone's card, who's online, and plays its sounds", async ({ phones }) => {
    const t = await table(phones, ["Shlok", "Chris"], {
      profiles: [
        { frame: "gold", badge: "🦀" },
        { frame: "comet", frameColor: FRAME_COLOR.pink, glow: true, badge: "🃏" },
      ],
    });
    const [pa, pb] = t.pages;
    const a = t.players[0];
    const id = await openLobby(pa, "poker", "holdem");
    await fillLobby(pa, [pb]);
    const seat = (p: Page, name: RegExp) => p.getByRole("group", { name: "Poker table" }).getByRole("group", { name });
    const chris = seat(pa, /^Chris, /);
    await expect(chris.locator('[data-frame="comet"][data-glow="true"]')).toBeVisible();
    await expect(chris.getByText("🃏")).toBeVisible();
    await expect(seat(pa, /^You, /).locator('[data-frame="gold"]')).toBeVisible();
    await expect(seat(pa, /^You, /).getByText("You", { exact: true })).toBeVisible();
    await expect(seat(pb, /^Shlok, /).locator('[data-frame="gold"]')).toBeVisible();
    await expect(chris.getByRole("img", { name: "Online" })).toBeVisible();
    await expect(seat(pa, /^You, /).getByRole("img", { name: "Online" })).toBeVisible();
    await expect(pa.getByRole("group", { name: "Your cards" }).locator("[data-card]")).toHaveCount(2);
    await expect(pb.getByRole("group", { name: "Your cards" }).locator("[data-card]")).toHaveCount(2);
    const m = await getMatch(id);
    const [first, second] = m.players[m.state.turn].userId === a.userId ? [pa, pb] : [pb, pa];
    await first.getByRole("button", { name: "Call 10" }).click();
    await second.getByRole("button", { name: "Check", exact: true }).click();
    await expect(boardCards(first)).toHaveCount(3);
    await expect
      .poll(() => first.evaluate(() => (window as unknown as { __sfx: string[] }).__sfx), "the deal, the flop and both moves are heard")
      .toEqual(expect.arrayContaining(["deal", "flip", "chips", "knock"]));
  });

  test("a hand on two phones: calls, a raise, a lined-up check, a shove and a fold", async ({ phones }) => {
    const { id, first, second } = await twoPlayerGame(phones, "holdem", { reducedMotion: true });
    await expect(first.page.getByRole("group", { name: "Your cards" }).locator("[data-card]")).toHaveCount(2);
    await expect(second.page.getByRole("group", { name: "Your cards" }).locator("[data-card]")).toHaveCount(2);
    await expect(first.page.getByText("Hand 1", { exact: true })).toBeVisible();
    await expect(first.page.getByText("Your move")).toBeVisible();
    await expect(second.page.getByRole("group", { name: "Actions" }).getByRole("button")).toHaveText(["Check/Fold", "Check"]);

    const opening = await getMatch(id);
    await first.page.getByRole("button", { name: "Call 10" }).click();
    await expect(second.page.getByText("Your move")).toBeVisible();
    expect(lastSent(first.page, "poker:move")()).toMatchObject({ kind: "call", moveCount: opening.moveCount });
    await second.page.getByRole("button", { name: "Raise", exact: true }).click();
    await expect(second.page.getByRole("heading", { name: "Raise to" })).toBeVisible();
    await second.page.getByRole("button", { name: "Min" }).click();
    await second.page.getByRole("button", { name: "Raise to 40" }).click();
    await expect(first.page.getByRole("button", { name: "Call 20" })).toBeVisible();
    await first.page.getByRole("button", { name: "Call 20" }).click();
    await expect(boardCards(first.page)).toHaveCount(3);
    await expect(boardCards(second.page)).toHaveCount(3);

    const checkFold = first.page.getByRole("button", { name: "Check/Fold" });
    const flop = await getMatch(id);
    await checkFold.click();
    await expect(checkFold).toHaveAttribute("aria-pressed", "true");
    await expect
      .poll(lastSent(first.page, "poker:plan"), "the lined-up move says how much of the hand it had seen")
      .toMatchObject({ kind: "checkfold", seen: flop.state.log.length });
    await second.page.getByRole("button", { name: "Check", exact: true }).click();
    await expect(boardCards(second.page)).toHaveCount(4);
    await expect(second.page.getByText("Your move")).toBeVisible();

    await second.page.getByRole("button", { name: "Bet", exact: true }).click();
    await second.page.getByRole("button", { name: "All in", exact: true }).click();
    await second.page.getByRole("button", { name: "All in 960" }).click();
    await expect(first.page.getByRole("button", { name: "All in 960" })).toBeVisible();
    await first.page.getByRole("button", { name: "Fold" }).click();

    await expect(first.page.getByText("Hand 2", { exact: true })).toBeVisible();
    await expect(second.page.getByText("Hand 2", { exact: true })).toBeVisible();
    const m = await getMatch(id);
    expect(m.state.last.hand).toBe(1);
    expect(m.state.stacks.reduce((x: number, y: number) => x + y, 0) + m.state.bets.reduce((x: number, y: number) => x + y, 0)).toBe(2000);
    await second.page.getByRole("button", { name: "Last hand" }).click();
    await expect(second.page.getByRole("heading", { name: "Hand 1" })).toBeVisible();
    const last = second.page.getByRole("dialog", { name: "Hand 1" });
    await expect(last.getByText("You took the pot of 1040", { exact: true })).toBeVisible();
    await expect(last.getByRole("listitem").first()).toContainText("You");
  });

  test("the menu has everyone's chips, and Resign on your own turn too", async ({ phones }) => {
    const t = await table(phones, ["Shlok", "Chris", "Wes"], { reducedMotion: true });
    const [pa] = t.pages;
    const id = await openLobby(pa, "poker", "holdem");
    await fillLobby(pa, t.pages.slice(1));
    await expect.poll(async () => (await getMatch(id)).state?.hand).toBe(1);
    const m = await getMatch(id);
    const [dealer, small, big] = [0, 1, 2].map((k) => {
      const { userId } = m.players[(m.state.turn + k) % 3];
      return { page: t.pageOf(userId), name: t.players.find((p) => p.userId === userId)!.name };
    });

    await dealer.page.getByRole("button", { name: "Fold", exact: true }).click();
    await expect(dealer.page.getByText("Folded", { exact: true })).toBeVisible();
    await expect(small.page.getByText("Your move")).toBeVisible();
    await expect(small.page.getByRole("button", { name: "Resign" })).toHaveCount(0);
    await small.page.getByRole("button", { name: "Menu" }).click();
    const menu = small.page.getByRole("dialog", { name: "Poker Hold'em" });
    const rows = menu.getByRole("list", { name: "Scores" }).getByRole("listitem");
    await expect(rows).toHaveText([new RegExp(`${dealer.name}.*Folded.*1,000`), /You.*990/, new RegExp(`${big.name}.*980`)]);
    await expect(rows.nth(1)).toHaveAttribute("aria-current", "true");
    await small.page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);

    await resign(small.page);
    await expect(small.page.getByText("You're out. Stick around to see who wins.")).toBeVisible();
    await expect.poll(async () => (await getMatch(id)).state.hand).toBe(2);
    await small.page.getByRole("button", { name: "Menu" }).click();
    await expect(rows.last()).toHaveText(/You.*Out.*0/);
    await expect(menu.getByRole("button", { name: "Share this game" })).toBeVisible();
    await expect(menu.getByRole("button", { name: "Resign" })).toHaveCount(0);
  });

  test("the menu's chips keep to what the table has shown, so an open menu never gives a hand away", async ({ phones }) => {
    const { id, first, second } = await twoPlayerGame(phones);
    const { state } = await getMatch(id);
    const winner = state.turn as number;
    const covers = (chips: number[]) => chips.map((n, seat) => (seat === winner ? n : n + 500));
    await patch(
      id,
      { stacks: covers(state.stacks), start: covers(state.start) },
      {
        held: [0, 1].map((seat) => (seat === winner ? ["As", "Ah"] : ["2c", "7d"])),
        deck: Array(5).fill(["3s", "4h", "8d", "9c", "Jd"]).flat(),
      },
    );
    await first.page.getByRole("button", { name: "Raise", exact: true }).click();
    await first.page.getByRole("button", { name: "All in", exact: true }).click();
    await first.page.getByRole("button", { name: /^All in \d/ }).click();
    const call = second.page.getByRole("button", { name: /^Call/ });
    await expect(call).toBeVisible();
    await first.page.getByRole("button", { name: "Menu" }).click();
    const rows = first.page.getByRole("dialog").getByRole("list", { name: "Scores" }).getByRole("listitem");
    await expect(rows.filter({ hasText: "You" })).toHaveText(/All in.*0/);
    const bannerWhenPaid = first.page.evaluate(
      () =>
        new Promise<string>((done) => {
          const chips = () => [...document.querySelectorAll('ol[aria-label="Scores"] li')].map((row) => row.lastElementChild?.textContent);
          let bothAllIn = false;
          const frame = () => {
            const now = chips();
            if (now.some((c) => c === "0") && now.some((c) => c === "500")) bothAllIn = true;
            else if (bothAllIn) return done(document.querySelector("p[data-pile]")?.textContent ?? "");
            requestAnimationFrame(frame);
          };
          frame();
        }),
    );
    await call.click();
    await expect.poll(async () => (await getMatch(id)).state.last?.showdown).toBe(true);
    expect(await bannerWhenPaid).toMatch(/the pot/);
    expect((await getMatch(id)).status, "the caller still has chips, so the menu stays open").toBe("active");
  });

  test("the last hand ends the game with the result on both phones", async ({ phones }) => {
    const { pages, pageOf } = await table(phones, ["Shlok", "Chris"], { reducedMotion: true });
    const [pa, pb] = pages;
    const errors = watchErrors(pages);
    const id = await openLobby(pa, "poker", "holdem", { Hands: "5" });
    await fillLobby(pa, [pb]);
    await expect(pa.getByRole("group", { name: "Poker table" })).toBeVisible();
    for (let hand = 1; hand <= 5; hand++) {
      await expect.poll(async () => (await getMatch(id)).state.hand).toBe(hand);
      const m = await getMatch(id);
      const p = pageOf(m.players[m.state.turn].userId);
      await expect(p.getByText(`Hand ${hand} of 5`)).toBeVisible();
      await p.getByRole("button", { name: "Fold" }).click();
    }
    await expect.poll(async () => (await getMatch(id)).status).toBe("finished");
    for (const p of [pa, pb]) {
      await expect(p.getByRole("region", { name: "Result" })).toBeVisible();
      await expect(p.getByRole("list", { name: "Final standings" })).toBeVisible();
      await expect(p.getByRole("group", { name: "Poker table" })).toBeVisible();
    }
    expect(errors).toEqual([]);
  });

  test("an all-in that knocks someone out ends the game with the result on both phones", async ({ phones }) => {
    const { id, first, second } = await twoPlayerGame(phones);
    const errors = watchErrors([first.page, second.page]);
    const pageOf = (userId: string) => (userId === first.player.userId ? first.page : second.page);
    for (let i = 0; i < 10; i++) {
      const m = await getMatch(id);
      if (m.status === "finished") break;
      const p = pageOf(m.players[m.state.turn].userId);
      const owe = m.state.current - m.state.bets[m.state.turn];
      if (owe >= m.state.stacks[m.state.turn]) await p.getByRole("button", { name: /^All in/ }).click();
      else {
        await p.getByRole("button", { name: /^(Raise|Bet)$/ }).click();
        await p.getByRole("button", { name: "All in", exact: true }).click();
        await p.getByRole("button", { name: /^All in \d/ }).click();
      }
      await expect.poll(async () => (await getMatch(id)).moveCount).not.toBe(m.moveCount);
    }
    expect((await getMatch(id)).status).toBe("finished");
    for (const p of [first.page, second.page]) {
      await expect(p.getByRole("region", { name: "Result" })).toBeVisible();
      await expect(p.getByRole("group", { name: "Poker table" })).toBeVisible();
    }
    for (const p of [first.page, second.page]) {
      await expect
        .poll(() => p.evaluate(() => (window as unknown as { __sfx: string[] }).__sfx.filter((n) => n === "win" || n === "lose").length))
        .toBe(1);
      const sounds = await p.evaluate(() => (window as unknown as { __sfx: string[] }).__sfx);
      expect(Math.max(sounds.lastIndexOf("win"), sounds.lastIndexOf("lose"))).toBeGreaterThan(sounds.lastIndexOf("payout"));
    }
    expect(errors).toEqual([]);
  });

  test("a bust whose next hand plays itself on the blinds plays both hands, board and all", async ({ phones }) => {
    const { id, first, second } = await twoPlayerGame(phones);
    excuse(second.page, "ending-shows");
    const errors = watchErrors([first.page, second.page]);
    const m = await getMatch(id);
    const short = m.state.turn;
    await patch(id, {
      stacks: m.state.stacks.map((x: number, i: number) => (i === short ? 5 : x)),
      start: m.state.start.map((x: number, i: number) => (i === short ? 15 : x)),
    });
    await expect(second.page.locator("[data-table][data-busy=false]")).toBeVisible();
    const filming = film(second.page, 40_000);
    await first.page.getByRole("button", { name: "Fold", exact: true }).click();
    const frames = await filming;
    const after = await getMatch(id);
    expect(after.state.hand).toBeGreaterThan(1);
    expect(frames.some((f) => f.hand === 1 && /took the pot of 30/.test(f.banner))).toBe(true);
    const two = frames.filter((f) => f.hand === 2);
    expect(two.some((f) => f.board === 3 || f.board === 4)).toBe(true);
    expect(two.some((f) => f.board === 5 && f.banner !== "")).toBe(true);
    if (after.status === "finished") expect(frames.at(-1)!.result).toBe(true);
    expect(errors).toEqual([]);
  });

  test("a game that ended while you were away waits on Home and plays its last hand when you open it", async ({ phones }) => {
    const t = await table(phones, ["Shlok", "Chris"]);
    const [pa, pb] = t.pages;
    const id = await openLobby(pa, "poker", "holdem", { Hands: "5" });
    await fillLobby(pa, [pb]);
    await expect.poll(async () => (await getMatch(id)).state?.hand).toBe(1);
    const m = await getMatch(id);
    const mover = t.pageOf(m.players[m.state.turn].userId);
    const away = mover === pa ? pb : pa;
    await patch(id, { hand: 5 });
    await away.goto("/");
    await expect(away.getByRole("heading", { name: "Home" })).toBeVisible();
    await expect(mover.getByText("Hand 5 of 5", { exact: true })).toBeVisible();
    await mover.getByRole("button", { name: "Fold", exact: true }).click();
    await expect(mover.getByRole("region", { name: "Result" })).toBeVisible();
    const row = away.getByRole("region", { name: "Game over" }).getByRole("link");
    await expect(row).toHaveCount(1);
    await expect(row).toContainText("See the end");
    await row.click();
    const frames = await film(away, 30_000);
    expect(frames[0].result).toBe(false);
    expect(frames.some((f) => f.hand === 5 && /took the pot of 30/.test(f.banner))).toBe(true);
    expect(frames.at(-1)!.result).toBe(true);
    await expect.poll(async () => (await getMatch(id)).endSeen?.length).toBe(2);
    await away.goto("/");
    await expect(away.getByRole("heading", { name: "Home" })).toBeVisible();
    await expect(away.getByRole("region", { name: "Game over" })).toHaveCount(0);
  });

  const visibleBacks = (page: Page) =>
    page.locator("[data-seat] [data-back]").evaluateAll(
      (els) =>
        els.filter((el) => {
          for (let e: Element | null = el; e; e = e.parentElement) if (getComputedStyle(e).opacity === "0") return false;
          return true;
        }).length,
    );

  test("cards leave the table: a fold mid-hand, and everyone's when the game ends", async ({ phones }) => {
    const { pages, pageOf } = await table(phones, ["Shlok", "Chris", "Wes"]);
    const [pa] = pages;
    const id = await openLobby(pa, "poker", "holdem", { Hands: "5" });
    await fillLobby(pa, pages.slice(1));
    for (let hand = 1; hand <= 5; hand++) {
      await expect.poll(async () => (await getMatch(id)).state?.hand).toBe(hand);
      const m = await getMatch(id);
      await pageOf(m.players[m.state.turn].userId).getByRole("button", { name: "Fold" }).click();
      const watcher = pageOf(m.players[(m.state.turn + 2) % 3].userId);
      await expect.poll(() => visibleBacks(watcher)).toBe(2);
      const after = await getMatch(id);
      await pageOf(after.players[after.state.turn].userId).getByRole("button", { name: "Fold" }).click();
    }
    await expect.poll(async () => (await getMatch(id)).status).toBe("finished");
    for (const p of pages) {
      await expect(p.getByRole("region", { name: "Result" })).toBeVisible();
      await expect.poll(() => visibleBacks(p)).toBe(0);
    }
    if (process.env.SCREENS) await pa.screenshot({ path: "e2e/.state/screens/dark-poker-finished.png", fullPage: true });
  });

  test("the dealer holds only this hand's cards in the next hand", async ({ phones }) => {
    const { id, first, second } = await twoPlayerGame(phones);
    await first.page.getByRole("button", { name: /^Raise$/ }).click();
    await first.page.getByRole("button", { name: "Min" }).click();
    await first.page.getByRole("button", { name: /^Raise to/ }).click();
    await second.page.getByRole("button", { name: "Fold" }).click();
    await expect(second.page.getByText("Hand 2", { exact: true })).toBeVisible();
    await expect(second.page.getByRole("group", { name: "Your cards" }).locator("[data-card]")).toHaveCount(2);
    const name = first.player.name;
    const seat = second.page.getByRole("group", { name: "Poker table" }).getByRole("group", { name: new RegExp(`^${name}, `) });
    await expect(seat.locator("[data-back]")).toHaveCount(2);
    expect((await getMatch(id)).state.hand).toBe(2);
  });

  test("someone knocked out sits at the table with no cards", async ({ phones }) => {
    const { players, pages, pageOf } = await table(phones, ["Shlok", "Chris", "Wes"]);
    const [pa] = pages;
    const id = await openLobby(pa, "poker", "holdem");
    await fillLobby(pa, pages.slice(1));
    await expect.poll(async () => (await getMatch(id)).state?.hand).toBe(1);
    const third = players[2].userId;
    for (let i = 0; i < 40; i++) {
      const m = await getMatch(id);
      if (m.state.out.length) break;
      const userId = m.players[m.state.turn].userId;
      const p = pageOf(userId);
      const owe = m.state.current - m.state.bets[m.state.turn];
      if (userId === third) await p.getByRole("button", { name: owe > 0 ? "Fold" : "Check", exact: true }).click();
      else if (owe >= m.state.stacks[m.state.turn]) await p.getByRole("button", { name: /^All in/ }).click();
      else {
        await p.getByRole("button", { name: /^(Raise|Bet)$/ }).click();
        await p.getByRole("button", { name: "All in", exact: true }).click();
        await p.getByRole("button", { name: /^All in \d/ }).click();
      }
      await expect.poll(async () => (await getMatch(id)).moveCount).not.toBe(m.moveCount);
    }
    const m = await getMatch(id);
    expect(m.state.out.length).toBe(1);
    const bust = m.state.out[0].seat;
    expect(m.state.dealt[bust]).toBe(false);
    const name = players.find((p) => p.userId === m.players[bust].userId)!.name;
    const seat = pageOf(third)
      .getByRole("group", { name: "Poker table" })
      .getByRole("group", { name: new RegExp(`^${name}, `) });
    await expect(seat).toHaveAttribute("data-out", "true");
    await expect(pageOf(third).getByText(`Hand ${m.state.hand}`, { exact: true })).toBeVisible();
    const most = await seat.evaluate(
      (el) =>
        new Promise<number>((done) => {
          let most = 0;
          const t0 = performance.now();
          const frame = () => {
            most = Math.max(most, el.querySelectorAll("[data-back]").length);
            if (performance.now() - t0 > 6000) done(most);
            else requestAnimationFrame(frame);
          };
          frame();
        }),
    );
    expect(most).toBe(0);
  });

  test("Omaha deals four cards and they all fit", async ({ phones }) => {
    const { first } = await twoPlayerGame(phones, "omaha", { reducedMotion: !process.env.SCREENS });
    const cards = first.page.getByRole("group", { name: "Your cards" }).locator("[data-card]");
    await expect(cards).toHaveCount(4);
    for (const box of await Promise.all((await cards.all()).map((c) => c.boundingBox()))) {
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(393);
    }
    if (process.env.SCREENS) await first.page.screenshot({ path: "e2e/.state/screens/dark-poker-omaha.png" });
    await first.page.getByRole("button", { name: "Menu" }).click();
    const settings = first.page.getByRole("dialog", { name: "Poker Omaha" }).getByRole("region", { name: "Game settings" });
    await settings.getByRole("button", { name: "Settings" }).click();
    await expect(settings).toContainText("Chips");
    await expect(settings).toContainText("BettingPot");
    if (process.env.SCREENS) {
      await readyForShot(first.page);
      await first.page.screenshot({ path: "e2e/.state/screens/dark-poker-menu.png" });
    }
  });

  test("five-card draw: pick cards and swap them", async ({ phones }) => {
    const { id, first, second } = await twoPlayerGame(phones, "draw", { reducedMotion: !process.env.SCREENS });
    const cardsOn = (page: Page) => myCards(page).evaluateAll((els) => els.map((el) => el.getAttribute("data-card")!));
    await expect(myCards(first.page)).toHaveCount(5);
    await expect(myCards(second.page)).toHaveCount(5);
    await first.page.getByRole("button", { name: "Call 10" }).click();
    await second.page.getByRole("button", { name: "Check", exact: true }).click();
    await expect(second.page.getByText("Pick cards to swap")).toBeVisible();
    const before = await cardsOn(second.page);
    await second.page.getByRole("button", { name: "Swap card 1" }).click();
    await second.page.getByRole("button", { name: "Swap card 2" }).click();
    if (process.env.SCREENS) await second.page.screenshot({ path: "e2e/.state/screens/dark-poker-draw.png" });
    await second.page.getByRole("button", { name: "Swap 2" }).click();
    await expect(first.page.getByText("Pick cards to swap")).toBeVisible();
    await first.page.getByRole("button", { name: "Keep all five" }).click();
    await expect(second.page.getByText("After the draw", { exact: true })).toBeVisible();
    await expect(second.page.getByText("Your move")).toBeVisible();
    await expect
      .poll(async () => {
        const now = await cardsOn(second.page);
        return { cards: now.length, kept: now.slice(2), swapped: now.slice(0, 2).filter((c) => !before.includes(c)).length };
      }, "the two picked cards change and the other three stay")
      .toEqual({ cards: 5, kept: before.slice(2), swapped: 2 });
    const m = await getMatch(id);
    expect(m.state.drew.filter((d: number | null) => d !== null).sort()).toEqual([0, 2]);
  });

  test("the Umamusume cards: picked in the menu, only on your phone, and they stick", async ({ phones }) => {
    const { first, second } = await twoPlayerGame(phones, "holdem", { reducedMotion: true });
    const { page } = first;
    await expect(myCards(page)).toHaveCount(2);
    const dealt = await myCards(page).evaluateAll((cards) => cards.map((c) => c.getAttribute("data-card")));
    const portraits = (p: Page) => myCards(p).locator("img");
    const loaded = () => portraits(page).evaluateAll((imgs) => imgs.map((img) => (img as HTMLImageElement).naturalWidth > 0));
    await expect(portraits(page)).toHaveCount(0);

    const shot = async (name: string) => {
      if (!process.env.SCREENS) return;
      for (const scheme of ["dark", "light"] as const) {
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
        await readyForShot(page);
        await page.screenshot({ path: `e2e/.state/screens/${scheme}-poker-uma-${name}.png` });
      }
    };
    await page.getByRole("button", { name: "Menu" }).click();
    const theme = page.getByRole("dialog", { name: "Poker Hold'em" }).getByRole("radiogroup", { name: "Theme" });
    await expect(theme.getByRole("radio", { name: "Classic" })).toBeChecked();
    await theme.getByRole("radio", { name: "Umamusume" }).click();
    await expect(theme.getByRole("radio", { name: "Umamusume" })).toBeChecked();
    await shot("menu");
    await page.keyboard.press("Escape");
    await expect(theme).toHaveCount(0);

    await expect(portraits(page)).toHaveCount(2);
    await expect.poll(loaded).toEqual([true, true]);
    expect(await myCards(page).evaluateAll((cards) => cards.map((c) => c.getAttribute("data-card")))).toEqual(dealt);
    await expect(myCards(page).first()).toHaveAccessibleName(/ of (Front Runners|Pace Chasers|Late Surgers|End Closers), /);
    await expect(portraits(second.page), "their cards are still theirs").toHaveCount(0);

    await page.getByRole("button", { name: "Call 10" }).click();
    await second.page.getByRole("button", { name: "Check", exact: true }).and(second.page.locator("button:not([aria-pressed])")).click();
    await expect(boardCards(page).locator("img")).toHaveCount(3);
    await shot("table");
    await simulateSafeAreas(page, SAFE_LANDSCAPE);
    await rotate(page, "landscape");
    await ready(page);
    await expectFitsScreen(page);
    await shot("landscape");
    await rotate(page, "portrait");

    await page.reload();
    await expect(portraits(page)).toHaveCount(2);
    await page.goto("/you");
    const row = page.getByRole("button", { name: /^Poker theme/ });
    await expect(row).toContainText("Umamusume");
    await row.click();
    const sheet = page.getByRole("dialog", { name: "Poker theme" });
    await holdsStill(page);
    await shot("you");
    await sheet.getByRole("radio", { name: "Classic" }).click();
    await page.keyboard.press("Escape");
    await expect(row).toContainText("Classic");
  });

  test("landscape: the table fills the height, my cards beside it, the dock on the side", async ({ phones }) => {
    const sideways = async (page: Page) => {
      await simulateSafeAreas(page, SAFE_LANDSCAPE);
      await rotate(page, "landscape");
      await ready(page);
      await expectFitsScreen(page);
      const felt = (await page.locator("[data-table] .poker-felt").boundingBox())!;
      const table = (await page.getByRole("group", { name: "Poker table" }).boundingBox())!;
      const cards = (await page.getByRole("group", { name: "Your cards" }).boundingBox())!;
      const menu = (await page.getByRole("button", { name: "Menu" }).boundingBox())!;
      expect(table.y + table.height, "the table fits the height").toBeLessThanOrEqual(LANDSCAPE.height - SAFE_LANDSCAPE.bottom);
      expect(cards.x, "my cards sit beside the felt").toBeGreaterThanOrEqual(felt.x + felt.width);
      expect(menu.x, "the menu sits beside the table").toBeGreaterThan(table.x + table.width);
      return { table, menu };
    };
    const { first, second } = await twoPlayerGame(phones, "holdem", { reducedMotion: true });
    const { table } = await sideways(first.page);
    if (process.env.SCREENS) await first.page.screenshot({ path: "e2e/.state/screens/dark-poker-landscape.png" });
    const actions = first.page.getByRole("group", { name: "Actions" });
    for (const name of ["Fold", "Call 10", "Raise"]) {
      const box = (await actions.getByRole("button", { name, exact: true }).boundingBox())!;
      expect(box.x, `${name} sits beside the table`).toBeGreaterThan(table.x + table.width);
    }
    await expect(first.page.getByText("Hand 1", { exact: true })).toBeVisible();
    await first.page.getByRole("button", { name: "Raise", exact: true }).click();
    await expect(first.page.getByRole("heading", { name: "Raise to" })).toBeVisible();
    await holdsStill(first.page);
    await expectFitsScreen(first.page);
    await first.page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
    await expect(first.page.getByRole("heading", { name: "Raise to" })).toBeHidden();

    await sideways(second.page);
    await expect(second.page.getByRole("button", { name: "Check/Fold" })).toBeVisible();
    await second.page.getByRole("button", { name: "Check/Fold" }).click();
    await expect(second.page.getByRole("button", { name: "Check/Fold" })).toHaveAttribute("aria-pressed", "true");
    await expectFitsScreen(second.page);
    if (process.env.SCREENS) await second.page.screenshot({ path: "e2e/.state/screens/dark-poker-landscape-waiting.png" });
  });

  test("landscape: five-card draw fits all five cards and the swap", async ({ phones }) => {
    const { first, second } = await twoPlayerGame(phones, "draw", { reducedMotion: true });
    await first.page.getByRole("button", { name: "Call 10" }).click();
    await second.page.getByRole("button", { name: "Check", exact: true }).click();
    await expect(second.page.getByText("Pick cards to swap")).toBeVisible();
    await simulateSafeAreas(second.page, SAFE_LANDSCAPE);
    await rotate(second.page, "landscape");
    await ready(second.page);
    await expect(second.page.getByRole("group", { name: "Your cards" }).locator("[data-card]")).toHaveCount(5);
    await second.page.getByRole("button", { name: "Swap card 1" }).click();
    await expect(second.page.getByRole("button", { name: "Swap 1" })).toBeVisible();
    await holdsStill(second.page);
    await expectFitsScreen(second.page);
    if (process.env.SCREENS) await second.page.screenshot({ path: "e2e/.state/screens/dark-poker-landscape-draw.png" });
  });
});
