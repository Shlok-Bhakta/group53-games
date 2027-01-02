import AxeBuilder from "@axe-core/playwright";
import type { WebSocketRoute } from "@playwright/test";
import { anyApi } from "convex/server";
import { FRAME_COLOR } from "../convex/palette";
import {
  admin,
  clippedRings,
  createPlayer,
  expect,
  fillLobby,
  getMatch,
  holdsStill,
  iPhone,
  matchIdOf,
  onScreen,
  openLobby,
  ready,
  resign,
  test,
} from "./fixtures";
import { excuse } from "./rules";

const ANDROID_UA = "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36";

test.describe("install gate", () => {
  test("iPhone in Safari gets Add to Home Screen steps and no way in", async ({ phones }) => {
    const page = await phones.open({ installed: false });
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Put Group 53 on your home screen" })).toBeVisible();
    await expect(page.getByText("Add to Home Screen")).toBeVisible();
    await expect(page.getByRole("button", { name: /sign in/i })).toHaveCount(0);
  });

  test("Android in Chrome gets Chrome menu steps", async ({ phones }) => {
    const page = await phones.open({
      installed: false,
      context: { userAgent: ANDROID_UA, viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true },
    });
    await page.goto("/");
    await expect(page.getByText("Add to Home screen")).toBeVisible();
  });

  test("in-app browsers are told to open Safari", async ({ phones }) => {
    const page = await phones.open({
      installed: false,
      context: {
        userAgent:
          "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Discord/250.0",
        viewport: { width: 393, height: 852 },
        isMobile: true,
        hasTouch: true,
      },
    });
    await page.goto("/");
    await expect(page.getByText("Open in Safari")).toBeVisible();
  });
});

test.describe("link check", () => {
  test("opens outside the installed app, remembers its visits and starts Discord sign-in", async ({ phones }) => {
    const page = await phones.open({ installed: false });
    await page.goto("/link-check");
    await expect(page.getByRole("region", { name: "Visits" }).getByText("Browser", { exact: true })).toHaveCount(1);
    await page.reload();
    await expect(page.getByRole("region", { name: "Visits" }).getByText("Browser", { exact: true })).toHaveCount(2);
    const button = page.getByRole("button", { name: "Sign in with Discord" });
    const [request] = await Promise.all([page.waitForRequest((r) => r.url().includes("/api/auth/signin/discord")), button.click()]);
    expect(new URL(request.url()).searchParams.get("redirectTo")).toContain("/link-check");
  });

  test("shows who's signed in", async ({ phones }) => {
    const me = await createPlayer("Shlok");
    const page = await phones.open({ installed: false, player: me });
    await page.goto("/link-check");
    await expect(page.getByRole("region", { name: "This browser" }).getByText("Shlok", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign in with Discord" })).toHaveCount(0);
  });
});

test.describe("signed out", () => {
  test("installed app shows Discord sign-in, which starts the OAuth flow", async ({ phones }) => {
    const page = await phones.open();
    await page.goto("/");
    const button = page.getByRole("button", { name: "Sign in with Discord" });
    await expect(button).toBeVisible();
    const [request] = await Promise.all([page.waitForRequest((r) => r.url().includes("/api/auth/signin/discord")), button.click()]);
    expect(request.url()).toContain("redirectTo=");
    await expect(page.getByRole("button", { name: "Ada", exact: true })).toHaveCount(0);
  });
});

test.describe("updates", () => {
  test("a new build covers the app with Updating, reloads, and says so when it's back", async ({ phones }) => {
    const me = await createPlayer("Shlok");
    const page = await phones.open({ player: me });
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
    const real = (await (await page.request.get("/version.json")).json()).id as string;
    await page.evaluate(() =>
      new MutationObserver(() => {
        if (document.querySelector('[role=status][aria-label="Updating"]')) sessionStorage.setItem("e2e-covered", "yes");
      }).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-label"] }),
    );
    const reloaded = page.waitForEvent("load");
    await page.route("**/version.json*", (r) => r.fulfill({ json: { id: "newer-build" } }));
    await page.getByRole("link", { name: "Games" }).click();
    await reloaded;
    expect(await page.evaluate(() => sessionStorage.getItem("e2e-covered")), "Updating covered the app before it reloaded").toBe("yes");
    await expect(page.getByText("A new version is ready")).toBeVisible();
    await page.unroute("**/version.json*");
    await page.evaluate((id) => sessionStorage.setItem("updating-to", id), real);
    await page.reload();
    await expect(page.getByText("You're up to date")).toBeVisible();
    await expect(page.getByText("You're up to date")).toHaveCount(0, { timeout: 6000 });
  });

  test("a reopened app paints its saved dark theme from the service worker, before the network answers", async ({ browser, baseURL }) => {
    const context = await browser.newContext({ ...iPhone, baseURL, colorScheme: "dark" });
    const page = await context.newPage();
    await page.goto("/");
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    await page.reload();
    await page.waitForFunction(async () => (await (await caches.open("group53-shell")).match("/")) !== undefined);
    await context.setOffline(true);
    await page.reload({ waitUntil: "domcontentloaded" });
    const early = await page.evaluate(() => ({
      dark: document.documentElement.classList.contains("dark"),
      scheme: getComputedStyle(document.documentElement).colorScheme,
    }));
    expect(early).toEqual({ dark: true, scheme: "dark" });
    await context.close();
  });

  test("an update reloads onto the new page, not the service worker's saved copy", async ({ browser, baseURL }) => {
    const context = await browser.newContext({ ...iPhone, baseURL });
    const page = await context.newPage();
    await page.goto("/");
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    await page.reload();
    await page.waitForFunction(async () => (await (await caches.open("group53-shell")).match("/")) !== undefined);
    await page.evaluate(async () => {
      const cache = await caches.open("group53-shell");
      const html = (await (await cache.match("/"))!.text()).replace("<head>", '<head><meta name="e2e-stale">');
      await cache.put(
        "/",
        new Response(html, { headers: { "content-type": "text/html", "x-saved-at": String(Date.now()), date: new Date().toUTCString() } }),
      );
    });
    await context.route("**/version.json*", (r) => r.fulfill({ json: { id: "newer-build" } }));
    const reloaded = page.waitForEvent("load");
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await reloaded;
    await expect(page.locator('meta[name="e2e-stale"]')).toHaveCount(0);
    await context.close();
  });

  test("a page whose app never starts drops the saved copy and loads again by itself", async ({ browser, baseURL }) => {
    const context = await browser.newContext({ ...iPhone, baseURL });
    const page = await context.newPage();
    await page.goto("/");
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    await page.reload();
    await page.waitForFunction(async () => (await (await caches.open("group53-shell")).match("/")) !== undefined);
    await page.evaluate(async () => {
      const cache = await caches.open("group53-shell");
      const html = (await (await cache.match("/"))!.text()).replace(/src="\/assets\/[^"]+\.js"/, 'src="/assets/gone.js"');
      await cache.put("/", new Response(html, { headers: { "content-type": "text/html", "x-saved-at": String(Date.now()) } }));
    });
    await page.reload();
    const state = () =>
      page
        .evaluate(() => `${document.documentElement.dataset.booted ? "booted" : "blank"} ${sessionStorage.getItem("boot-retried") ?? ""}`)
        .catch(() => "");
    await expect.poll(state).toBe("booted 1");
    await context.close();
  });

  test("a lost connection tints the app gray and counts the seconds until it's back", async ({ phones }) => {
    const me = await createPlayer("Shlok");
    const page = await phones.open({ player: me });
    let down = false;
    const live = new Set<WebSocketRoute>();
    await page.routeWebSocket(/.*/, (ws) => {
      if (down) return void ws.close();
      ws.connectToServer();
      live.add(ws);
    });
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
    await expect(page.getByRole("status", { name: "Reconnecting" })).toHaveCount(0);
    down = true;
    for (const ws of live) await ws.close();
    live.clear();
    const tint = page.getByRole("status", { name: "Reconnecting" });
    await expect(tint).toBeVisible();
    await expect(tint).toContainText(/Reconnecting\s*\d+s/);
    down = false;
    await expect(tint).toHaveCount(0, { timeout: 20_000 });
  });

  test("a game screen whose read failed once puts itself back", async ({ phones }) => {
    test.setTimeout(60_000);
    const [host, guest] = await Promise.all(
      ["Shlok", "Chris"].map(async (name) => phones.open({ player: await createPlayer(name), push: "on" })),
    );
    excuse(host, "no-crash");
    const reads = new Set<number>();
    let failures = 0;
    await host.routeWebSocket(/.*/, (ws) => {
      const server = ws.connectToServer();
      ws.onMessage((m) => {
        const sent = JSON.parse(String(m)) as { modifications?: { type: string; queryId: number; udfPath?: string }[] };
        for (const q of sent.modifications ?? []) if (q.type === "Add" && q.udfPath === "uno:hand") reads.add(q.queryId);
        server.send(m);
      });
      server.onMessage((m) => {
        const got = JSON.parse(String(m)) as { modifications?: { type: string; queryId: number }[] };
        const read = got.modifications?.find((q) => q.type === "QueryUpdated" && reads.has(q.queryId));
        if (!read || failures > 0) return ws.send(m);
        failures++;
        const failed = { type: "QueryFailed", queryId: read.queryId, errorMessage: "Server Error", logLines: [], journal: null };
        ws.send(JSON.stringify({ ...got, modifications: got.modifications?.map((q) => (q === read ? failed : q)) }));
      });
    });
    await openLobby(host, "uno", "classic");
    await fillLobby(host, [guest]);
    await expect(host.getByRole("alert").getByText("This screen hit a bug")).toBeVisible();
    await expect(host.getByRole("group", { name: "Your hand" })).toBeVisible();
    await expect(host.getByText("hit a bug")).toHaveCount(0);
    expect(failures).toBe(1);
  });

  test("a notification tap on a socket that went quiet in the background shows the screen's frame, never a blank page", async ({
    phones,
  }) => {
    const [me, chris] = await Promise.all([createPlayer("Shlok"), createPlayer("Chris")]);
    const page = await phones.open({ player: me, push: "on" });
    let quiet = false;
    const live = new Set<WebSocketRoute>();
    await page.routeWebSocket(/.*/, (ws) => {
      const server = ws.connectToServer();
      ws.onMessage((m) => void (quiet || server.send(m)));
      server.onMessage((m) => void (quiet || ws.send(m)));
      live.add(ws);
    });
    const id = await admin().action(anyApi.testing.startMatch, { mode: "chess:classic", a: me.userId, b: chris.userId });
    await page.goto("/crew");
    await expect(onScreen(page).getByRole("heading", { name: "Crew", level: 1 })).toBeVisible();
    quiet = true;
    await page.evaluate(
      (url) => navigator.serviceWorker.dispatchEvent(new MessageEvent("message", { data: { type: "navigate", url } })),
      `${new URL(page.url()).origin}/chess/${id}`,
    );
    await expect(page).toHaveURL(new RegExp(`/chess/${id}$`));
    await expect(onScreen(page).getByRole("button", { name: "Back" })).toBeVisible();
    quiet = false;
    for (const ws of live) await ws.close();
    await expect(page.getByRole("grid", { name: "Classic chess board" })).toBeVisible({ timeout: 20_000 });
  });

  for (const { when, silentMs, slept } of [
    { when: "after a long sleep", silentMs: 30_000, slept: true },
    { when: "seconds after it went silent", silentMs: 5_000, slept: false },
  ])
    test(`a notification tap on a dead socket ${when} reconnects and opens the game, not a blank screen`, async ({ phones }) => {
      const [me, chris] = await Promise.all([createPlayer("Shlok"), createPlayer("Chris")]);
      const page = await phones.open({ player: me, push: "on" });
      excuse(page, "loading-ends");
      const sockets: WebSocketRoute[] = [];
      const dead = new Set<WebSocketRoute>();
      await page.routeWebSocket(/.*/, (ws) => {
        sockets.push(ws);
        const server = ws.connectToServer();
        ws.onMessage((m) => void (dead.has(ws) || server.send(m)));
        server.onMessage((m) => void (dead.has(ws) || ws.send(m)));
      });
      const id = await admin().action(anyApi.testing.startMatch, { mode: "chess:classic", a: me.userId, b: chris.userId });
      await page.goto("/crew");
      await ready(page);
      const opened = sockets.length;
      const shown = (visible: boolean) =>
        page.evaluate((visible) => {
          Object.defineProperty(document, "hidden", { configurable: true, get: () => !visible });
          Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (visible ? "visible" : "hidden") });
          document.dispatchEvent(new Event("visibilitychange"));
        }, visible);
      if (slept) await shown(false);
      for (const ws of sockets) dead.add(ws);
      await page.evaluate((ms) => {
        const real = Date.now.bind(Date);
        Date.now = () => real() + ms;
      }, silentMs);
      if (slept) await shown(true);
      await page.evaluate(
        (url) => navigator.serviceWorker.dispatchEvent(new MessageEvent("message", { data: { type: "navigate", url } })),
        `${new URL(page.url()).origin}/chess/${id}`,
      );
      await expect(page).toHaveURL(new RegExp(`/chess/${id}$`));
      await expect(page.getByRole("grid", { name: "Classic chess board" })).toBeVisible({ timeout: 25_000 });
      expect(sockets.length).toBeGreaterThan(opened);
    });
});

test.describe("signed in", () => {
  test("a link that can't be copied says so, without covering a button", async ({ phones }) => {
    const page = await phones.open({ player: await createPlayer("Shlok"), push: "on" });
    await page.goto("/chess");
    await ready(page);
    await page.getByRole("button", { name: "Share Chess" }).click();
    const said = page.locator("[data-sonner-toast]");
    await expect(said).toHaveText("Couldn't copy the link");
    await holdsStill(page);
    const covered = await said.evaluate((message) => {
      const m = message.getBoundingClientRect();
      return [...document.querySelectorAll("main button, main a[href]")]
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return r.left < m.right && r.right > m.left && r.top < m.bottom && r.bottom > m.top;
        })
        .map((el) => el.getAttribute("aria-label") ?? el.textContent);
    });
    expect(covered).toEqual([]);
  });

  test("games stay locked until notifications are on, then unlock in one tap", async ({ phones }) => {
    const me = await createPlayer("Shlok");
    const page = await phones.open({ player: me });
    await page.goto("/games");
    await expect(page.getByRole("heading", { name: "Games", level: 1 })).toBeVisible();
    const cards = page.getByRole("article");
    await expect(cards.first()).toBeVisible();
    const playable = await cards.count();
    expect(playable).toBeGreaterThanOrEqual(5);
    await expect(cards.getByRole("img", { name: "Locked" })).toHaveCount(playable);
    await expect(cards.getByRole("link")).toHaveCount(0);
    await expect(cards.getByRole("button", { name: "Share Journey Across Mereddia" }), "a link can be shared before then").toBeVisible();
    await page.getByRole("button", { name: "Turn on notifications" }).click();
    await expect(page.getByRole("link", { name: /^Play / })).toHaveCount(playable);
    for (const name of ["Chess", "Scrabble", "Poker", "Golf", "Golf 3D", "Stonks"])
      await expect(page.getByRole("link", { name: `Play ${name}`, exact: true })).toBeVisible();
    await expect(page.getByText("Turn on notifications to play")).toHaveCount(0);
    const wip = page.getByRole("region", { name: "Work in progress" });
    await expect(wip.getByRole("link")).toHaveCount(2);
    for (const name of ["Cungeon Drawler", "Journey Across Mereddia"])
      await expect(wip.getByRole("link", { name: `Play ${name}` })).toBeVisible();
    await page.getByRole("button", { name: "Retired" }).click();
    for (const name of ["Crunch", "PvP Wordle"]) await expect(page.getByRole("link", { name: `Past ${name} games` })).toBeVisible();
  });

  test("game cards play their art only once you scroll to them", async ({ phones }) => {
    const me = await createPlayer("Shlok");
    const page = await phones.open({ player: me, push: "on" });
    await page.goto("/games");
    const arts = page.locator("[data-art]");
    await expect(arts.first()).toHaveAttribute("data-art", "played");
    const last = arts.last();
    await expect(last).toHaveAttribute("data-art", "waiting");
    await last.scrollIntoViewIfNeeded();
    await expect(last).toHaveAttribute("data-art", "played");
    const offCenter = () =>
      arts.evaluateAll((els) =>
        els
          .map((el) => {
            const box = el.getBoundingClientRect();
            const art = (el.firstElementChild!.firstElementChild as HTMLElement).getBoundingClientRect();
            return Math.round(art.left + art.width / 2 - (box.left + box.width / 2));
          })
          .filter((off) => Math.abs(off) > 2),
      );
    await expect.poll(offCenter).toEqual([]);
    if (process.env.SCREENS) await page.screenshot({ path: "e2e/.state/screens/games-bottom.png" });
  });

  test("the tab bar reaches every tab and sits at native height", async ({ phones }) => {
    const me = await createPlayer("Shlok");
    const page = await phones.open({ player: me });
    await page.goto("/");
    const nav = page.getByRole("navigation", { name: "Main" });
    for (const [tab, heading] of [
      ["Games", "Games"],
      ["Crew", "Crew"],
      ["You", "You"],
      ["Home", "Home"],
    ] as const) {
      await nav.getByRole("link", { name: tab }).click();
      await expect(page.getByRole("heading", { name: heading, level: 1 })).toBeVisible();
      // platform: iOS misplaces fixed bottom bars on pages shorter than the screen, so every tab fills it.
      const pageHeight = await page.evaluate(() => document.documentElement.scrollHeight);
      expect(pageHeight, `${tab} page height`).toBeGreaterThanOrEqual(page.viewportSize()!.height);
    }
    const box = await nav.boundingBox();
    expect(box!.height).toBeLessThanOrEqual(84);
    expect(box!.y + box!.height).toBeCloseTo(page.viewportSize()!.height, 0);
  });

  test("every control on the main tabs is at least 44px tall", async ({ phones }) => {
    const me = await createPlayer("Shlok");
    await createPlayer("Chris");
    const page = await phones.open({ player: me, notifications: "granted" });
    for (const path of ["/", "/games", "/crew", "/you"]) {
      await page.goto(path);
      await ready(page);
      const small = await page.$$eval("button, a[href], [role=switch], [role=radio]", (els) =>
        els
          .filter((el) => {
            const r = el.getBoundingClientRect();
            const style = getComputedStyle(el);
            return (
              r.width > 0 &&
              style.visibility !== "hidden" &&
              !el.closest("[aria-hidden=true]") &&
              r.height < 44 &&
              el.getAttribute("role") !== "switch"
            );
          })
          .map(
            (el) =>
              `${el.tagName} "${(el.textContent ?? el.getAttribute("aria-label") ?? "").trim().slice(0, 30)}" ${Math.round(el.getBoundingClientRect().height)}px`,
          ),
      );
      expect(small, `small targets on ${path}`).toEqual([]);
    }
  });

  test("crew shows everyone, with live online dots", async ({ phones }) => {
    const me = await createPlayer("Shlok");
    const chris = await createPlayer("Chris", { tagline: "Certified word guesser", badge: "🐐" });
    const page = await phones.open({ player: me });
    await page.goto("/crew");
    const chrisCard = page.getByRole("button", { name: /Certified word guesser/ });
    await expect(chrisCard).toBeVisible();
    await expect(page.getByRole("img", { name: "Online" })).toHaveCount(1);
    await expect(chrisCard.getByRole("img", { name: "Online" })).toHaveCount(0);

    const chrisPage = await phones.open({ player: chris });
    await chrisPage.goto("/");
    await expect(chrisCard.getByRole("img", { name: "Online" })).toBeVisible();
  });

  test("someone opening the app bumps the Crew badge and drops an arrival pill", async ({ phones }) => {
    const me = await createPlayer("Shlok");
    const chris = await createPlayer("Chris");
    const page = await phones.open({ player: me });
    await page.goto("/");
    const crewTab = page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Crew" });
    await expect(crewTab).toBeVisible();
    await expect(page.getByLabel("1 online")).toHaveCount(0);

    const chrisPage = await phones.open({ player: chris });
    await chrisPage.goto("/");
    await expect(page.getByLabel("1 online")).toBeVisible();
    await expect(page.getByText("hopped on")).toBeVisible();
  });

  test("a game shows when the other player has it open right now", async ({ phones }) => {
    const me = await createPlayer("Shlok");
    const chris = await createPlayer("Chris");
    const id = await admin().action(anyApi.testing.startMatch, { mode: "chess:classic", a: me.userId, b: chris.userId });
    const page = await phones.open({ player: me, push: "on" });
    await page.goto(`/chess/${id}`);
    await expect(page.getByText("Black", { exact: true })).toBeVisible();
    const chrisPage = await phones.open({ player: chris, push: "on" });
    await chrisPage.goto("/");
    await expect(page.getByRole("img", { name: "Online" })).toHaveCount(2);
    await expect(page.getByText("Black, here now")).toHaveCount(0);
    await chrisPage.goto(`/chess/${id}`);
    await expect(page.getByText("Black, here now")).toBeVisible();
  });

  test("the game card only counts people who are in the game", async ({ phones }) => {
    const me = await createPlayer("Shlok");
    const chris = await createPlayer("Chris");
    const page = await phones.open({ player: me });
    await page.goto("/games");
    const chrisPage = await phones.open({ player: chris, push: "on" });
    await chrisPage.goto("/");
    await expect(page.getByLabel("1 online")).toBeVisible();
    await expect(page.getByRole("img", { name: "Chris playing now" })).toHaveCount(0);
    await chrisPage.goto("/chess");
    await expect(page.getByRole("img", { name: "Chris playing now" })).toBeVisible();
  });

  test("a bigger table's rematch: whoever's in can leave and come back, and the host can start without the rest", async ({ phones }) => {
    test.setTimeout(60_000);
    const [host, chris, sam] = await Promise.all(
      ["Shlok", "Chris", "Sam"].map(async (name) => phones.open({ player: await createPlayer(name), push: "on" })),
    );
    await openLobby(host, "uno", "classic");
    await fillLobby(host, [chris, sam]);
    const played = matchIdOf(host);
    for (const p of [chris, sam]) {
      await expect(p.getByRole("group", { name: "Your hand" })).toBeVisible();
      await resign(p);
    }

    await host.getByRole("button", { name: "Rematch" }).click();
    await expect(host.getByText(/Rematch sent to (Chris and Sam|Sam and Chris)/)).toBeVisible();
    await chris.getByRole("button", { name: "Accept rematch" }).click();
    await expect(host.getByText("You're in. Waiting for Sam")).toBeVisible();
    await chris.getByRole("button", { name: "Leave" }).click();
    await expect(host.getByText("Rematch sent to Sam")).toBeVisible();
    await expect(host.getByText("Chris passed on a rematch.")).toBeVisible();
    await chris.getByRole("button", { name: "Rematch", exact: true }).click();
    await expect(chris.getByText("You're in. Waiting for Sam")).toBeVisible();

    await host.getByRole("button", { name: "Cancel" }).click();
    await host.getByRole("alertdialog", { name: "Cancel the rematch?" }).getByRole("button", { name: "Keep it" }).click();

    await host.goto("/");
    const row = host.getByRole("region", { name: "Waiting" }).getByRole("link", { name: /Chris/ });
    await expect(row).toContainText("Waiting");
    await row.click();
    await expect(host.getByRole("heading", { name: "2 in" })).toBeVisible();
    await expect(host.getByRole("list", { name: "Seats" }), "no seat is offered to someone who can't take it").not.toContainText("Open");
    await expect(host.getByRole("button", { name: "Share invite link" })).toHaveCount(0);

    await host.goto(`/uno/${played}`);
    await host.getByRole("button", { name: "Start with 2" }).click();
    for (const p of [host, chris]) await expect.poll(() => matchIdOf(p)).not.toBe(played);
    expect(matchIdOf(host)).toBe(matchIdOf(chris));
    await expect(sam.getByRole("link", { name: "Watch the rematch" })).toBeVisible();
    expect(matchIdOf(sam), "nobody's pulled into a game they're not in").toBe(played);
  });

  test("old links land on the right mode page", async ({ phones }) => {
    const me = await createPlayer("Shlok");
    const page = await phones.open({ player: me, push: "on" });
    await page.goto("/?new=four");
    await expect(page).toHaveURL(/\/chess\/mode\/four$/);
    await expect(page.getByRole("heading", { name: "Chess 4-Player", level: 1 })).toBeVisible();
    await page.goto("/chess?mode=chess:realtime");
    await expect(page).toHaveURL(/\/chess\/mode\/realtime$/);
    await expect(page.getByRole("heading", { name: "Chess Real-time", level: 1 })).toBeVisible();
  });

  test("a mistyped or cut-off game link says the game doesn't exist", async ({ phones }) => {
    const me = await createPlayer("Shlok");
    const page = await phones.open({ player: me, push: "on" });
    for (const path of ["/chess/abc", `/catan/${me.userId}`]) {
      await page.goto(path);
      await expect(page.getByText("This game doesn't exist.")).toBeVisible();
      await expect(page.getByText("hit a bug")).toHaveCount(0);
    }
  });

  test("a swipe from the left edge goes back", async ({ phones }) => {
    const me = await createPlayer("Shlok");
    const chris = await createPlayer("Chris");
    const id = await admin().action(anyApi.testing.startMatch, { mode: "chess:classic", a: me.userId, b: chris.userId });
    const page = await phones.open({ player: me, push: "on" });
    await page.goto("/");
    await page.getByRole("link", { name: /Chris/ }).click();
    await expect(page).toHaveURL(new RegExp(`/chess/${id}$`));
    await expect(page.getByRole("grid")).toBeVisible();
    const offset = () => onScreen(page).evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m41);
    const swipe = (to: number) =>
      page.evaluate(async (to) => {
        const touch = (x: number) => new Touch({ identifier: 1, target: document.body, clientX: x, clientY: 400 });
        const wait = () => new Promise((r) => setTimeout(r, 40));
        document.body.dispatchEvent(new TouchEvent("touchstart", { touches: [touch(4)], bubbles: true }));
        for (let x = 20; x <= to; x += 20) {
          await wait();
          document.body.dispatchEvent(new TouchEvent("touchmove", { touches: [touch(x)], bubbles: true, cancelable: true }));
        }
        for (let i = 0; i < 5; i++) {
          await wait();
          document.body.dispatchEvent(new TouchEvent("touchmove", { touches: [touch(to)], bubbles: true, cancelable: true }));
        }
        document.body.dispatchEvent(new TouchEvent("touchend", { touches: [], bubbles: true }));
      }, to);
    await expect(page.locator("[data-screen]")).toHaveCount(1);
    await expect.poll(offset).toBe(0);
    await swipe(70);
    await expect.poll(offset).toBe(0);
    await expect(page).toHaveURL(new RegExp(`/chess/${id}$`));
    await page.getByRole("button", { name: "Plan ahead" }).click();
    await expect(page.getByRole("grid", { name: "Plan board" })).toBeVisible();
    await swipe(260);
    await expect(
      page.getByRole("grid", { name: "Classic chess board" }),
      "the plan is a step of its own on the game's screen",
    ).toBeVisible();
    await expect.poll(offset).toBe(0);
    await swipe(260);
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("heading", { name: "Home", level: 1 })).toBeVisible();
  });

  test("the app icon badge counts games waiting on me", async ({ phones, context }) => {
    const me = await createPlayer("Shlok");
    const chris = await createPlayer("Chris");
    await context.addInitScript(() => {
      (window as unknown as { badges: number[] }).badges = [];
      const nav = navigator as Navigator & { setAppBadge: (n?: number) => Promise<void>; clearAppBadge: () => Promise<void> };
      nav.setAppBadge = async (n?: number) => void (window as unknown as { badges: number[] }).badges.push(n ?? 0);
      nav.clearAppBadge = async () => void (window as unknown as { badges: number[] }).badges.push(0);
    });
    const page = await phones.open({ player: me, notifications: "granted" });
    await page.goto("/");
    await expect.poll(() => page.evaluate(() => (window as unknown as { badges: number[] }).badges.at(-1))).toBe(0);
    await admin().action(anyApi.testing.startMatch, { mode: "chess:classic", a: me.userId, b: chris.userId });
    await expect.poll(() => page.evaluate(() => (window as unknown as { badges: number[] }).badges.at(-1))).toBe(1);
  });

  test("taps show up live on other players' screens", async ({ phones }) => {
    const me = await createPlayer("Shlok");
    const chris = await createPlayer("Chris", { frame: "solid", frameColor: FRAME_COLOR.blue });
    const page = await phones.open({ player: me });
    await page.goto("/crew");
    await expect(page.getByRole("heading", { name: "Crew" })).toBeVisible();

    const chrisPage = await phones.open({ player: chris });
    await chrisPage.goto("/crew");
    await expect(chrisPage.getByRole("heading", { name: "Crew" })).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Chris/ }).getByRole("img", { name: "Online" }),
      "Shlok's phone has seen Chris arrive, since a tap from someone it's never seen is old news",
    ).toBeVisible();
    await chrisPage.mouse.click(200, 400);
    await expect(page.locator("[data-tap=Chris]").getByText("Chris")).toBeVisible();
  });

  test("tapping someone's card opens it in a sheet", async ({ phones }) => {
    const me = await createPlayer("Shlok");
    await createPlayer("Chris", { tagline: "Never lost a duel" });
    const page = await phones.open({ player: me });
    await page.goto("/crew");
    await page.getByRole("button", { name: /Never lost a duel/ }).click();
    await expect(page.getByRole("dialog").getByText("Hasn't opened the app yet")).toBeVisible();
  });

  test("card edits save, show live, and survive a reload", async ({ phones }) => {
    const me = await createPlayer("Shlok");
    const page = await phones.open({ player: me });
    await page.goto("/you");
    await page.getByRole("button", { name: "Edit card" }).click();
    const sheet = page.getByRole("dialog");
    await sheet.getByRole("button", { name: "Holo" }).click();
    await sheet.getByRole("button", { name: "👑" }).click();
    await sheet.getByRole("radio", { name: "Foil" }).click();
    const tagline = sheet.locator("textarea");
    await tagline.fill("Typing fast, guessing faster");
    await tagline.press("Enter");
    await expect(sheet.locator("[data-player-card][data-frame=holo]")).toBeVisible();
    await expect
      .poll(
        async () => {
          const p = await admin().query(anyApi.testing.profileOf, { userId: me.userId });
          return [p?.frame, p?.badge, p?.effect, p?.tagline];
        },
        { message: "saved on the server, not just drawn in the sheet" },
      )
      .toEqual(["holo", "👑", "foil", "Typing fast, guessing faster"]);
    await page.reload();
    const card = page.locator("[data-player-card]").first();
    await expect(card).toHaveAttribute("data-frame", "holo");
    await expect(card.getByText("Typing fast, guessing faster")).toBeVisible();
    await expect(card.locator("[data-effect]")).toHaveAttribute("data-effect", "foil");
  });

  test("ears go on the card and the avatars, and droop on someone who's offline", async ({ phones }) => {
    const me = await createPlayer("Shlok");
    await createPlayer("Chris", { ears: "bunny", tagline: "Never lost a duel" });
    const page = await phones.open({ player: me });
    await page.goto("/you");
    await page.getByRole("button", { name: "Edit card" }).click();
    const sheet = page.getByRole("dialog");
    await sheet.getByRole("button", { name: "Gopher" }).click();
    await expect(sheet.getByRole("button", { name: "Gopher" })).toHaveAttribute("aria-pressed", "true");
    await expect
      .poll(async () => (await admin().query(anyApi.testing.profileOf, { userId: me.userId }))?.ears, { message: "saved on the server" })
      .toBe("gopher");
    await page.goto("/crew");
    const card = (name: string | RegExp) => page.getByRole("listitem").filter({ hasText: name });
    await expect(card("Shlok").locator("[data-ear][data-drooped=false]")).toHaveCount(2);
    await expect(card(/Never lost a duel/).locator("[data-ear][data-drooped=true]")).toHaveCount(2);
  });

  test("a card with ears is the same size as the rest, in line with them, and its ears stay clear of the row above", async ({ phones }) => {
    const me = await createPlayer("Shlok");
    await createPlayer("Chris", { ears: "goldship" });
    await createPlayer("Boiler");
    await createPlayer("Wes", { ears: "goldship", tagline: "Never lost a duel" });
    await createPlayer("Kai", { ears: "fox" });
    const page = await phones.open({ player: me, reducedMotion: true });
    await page.goto("/crew");
    const list = page.getByRole("region", { name: "Cards" }).getByRole("listitem");
    await expect(list.locator("[data-ear]").first()).toBeVisible();
    await holdsStill(page);
    const cards = await list.evaluateAll((items) =>
      items.map((li) => {
        const { x, y, width, height, bottom } = li.querySelector("[data-player-card]")!.getBoundingClientRect();
        const ears = [...li.querySelectorAll<SVGPathElement>("[data-ear] path:first-of-type")].map((ear) => {
          const screen = ear.getScreenCTM()!;
          const length = ear.getTotalLength();
          return Math.min(...Array.from({ length: 60 }, (_, k) => ear.getPointAtLength((length * k) / 60).matrixTransform(screen).y));
        });
        return { x, y, width, height, bottom, ears: ears.length ? Math.min(...ears) : null };
      }),
    );
    expect(cards.filter((c) => c.ears !== null).length, "the ears are there").toBeGreaterThanOrEqual(3);
    for (const [i, c] of cards.entries()) {
      expect(c.height, `card ${i} is as tall as the first`).toBeCloseTo(cards[0].height, 0);
      expect(c.width, `card ${i} is as wide as the first`).toBeCloseTo(cards[0].width, 0);
      if (i % 2) expect(c.y, `card ${i} lines up with the one beside it`).toBeCloseTo(cards[i - 1].y, 0);
      const title = (await page.getByRole("heading", { name: "Crew", level: 1 }).boundingBox())!;
      const above = i < 2 ? title.y + title.height : cards[i - 2].bottom;
      if (c.ears !== null) expect(c.ears, `card ${i}'s ears stay clear of what's above`).toBeGreaterThanOrEqual(above);
    }
  });

  test("custom frame colors show the color picker", async ({ phones }) => {
    const me = await createPlayer("Shlok");
    const page = await phones.open({ player: me });
    await page.goto("/you");
    await page.getByRole("button", { name: "Edit card" }).click();
    const sheet = page.getByRole("dialog");
    await expect(sheet.getByRole("button", { name: "Comet" })).toBeVisible();
    await expect(sheet.getByText("Frame color")).toHaveCount(0);
    await sheet.getByRole("button", { name: "Comet" }).click();
    await expect(sheet.getByText("Frame color")).toBeVisible();
    await sheet.getByRole("button", { name: `Color ${FRAME_COLOR.pink}` }).click();
    await expect(sheet.locator("[data-player-card]")).toHaveAttribute("style", new RegExp(FRAME_COLOR.pink));
  });

  test("the tagline field doesn't look like a login field", async ({ phones }) => {
    const me = await createPlayer("Shlok");
    const page = await phones.open({ player: me });
    await page.goto("/you");
    await page.getByRole("button", { name: "Edit card" }).click();
    const field = page.getByRole("dialog").locator("textarea");
    await expect(field).toHaveAttribute("autocomplete", "off");
    await expect(page.getByRole("dialog").locator("input[type=text], input:not([type])")).toHaveCount(0);
  });

  test("themes and fonts apply instantly and stick", async ({ phones }) => {
    const me = await createPlayer("Shlok");
    const page = await phones.open({ player: me });
    await page.goto("/you");
    await expect(page.locator("html")).toHaveAttribute("data-font", "oxanium");
    await page.getByRole("button", { name: /Theme/ }).click();
    await page.getByRole("dialog").getByRole("button", { name: /Nord/ }).click();
    await expect(page.locator("html")).toHaveAttribute("data-palette", "nord");
    await page.keyboard.press("Escape");
    await page.getByRole("radio", { name: "Dark" }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-palette", "nord");
    await expect(page.locator("html")).toHaveClass(/dark/);
    const pixelOf = (element: "body" | "html") =>
      page.evaluate((element) => {
        const ctx = document.createElement("canvas").getContext("2d")!;
        ctx.fillStyle = getComputedStyle(element === "body" ? document.body : document.documentElement).backgroundColor;
        ctx.fillRect(0, 0, 1, 1);
        return [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)];
      }, element);
    const nordDark = await pixelOf("body");
    const onlyIndexHtmlScript = /\.(css|js|tsx?)(\?|$)/;
    await page.route(onlyIndexHtmlScript, (r) => r.abort());
    await page.reload({ waitUntil: "domcontentloaded" });
    const scheme = await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme);
    expect({ bg: await pixelOf("html"), scheme }, "reopened from cold, it's Nord's dark before the stylesheet arrives").toEqual({
      bg: nordDark,
      scheme: "dark",
    });
  });

  test("signing out asks first", async ({ phones }) => {
    const me = await createPlayer("Shlok");
    const page = await phones.open({ player: me });
    await page.goto("/you");
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.getByRole("button", { name: "Stay signed in" }).click();
    await expect(page.getByRole("heading", { name: "You" })).toBeVisible();
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Sign out" }).click();
    await expect(page.getByRole("button", { name: "Sign in with Discord" })).toBeVisible();
  });

  test("a new deploy reloads the app, but only offers an update inside a game", async ({ phones }) => {
    const me = await createPlayer("Shlok");
    const page = await phones.open({ player: me });
    await page.route("**/version.json*", (route) => route.fulfill({ json: { id: "a-newer-build" } }));
    let loads = 0;
    page.on("load", () => loads++);
    await page.goto("/");
    await expect.poll(() => loads, { timeout: 8000 }).toBeGreaterThan(1);
    await expect(page.getByText("A new version is ready")).toBeVisible({ timeout: 8000 });
    expect(loads).toBe(2);
    await page.goto("/chess/k000000000000000000000000000000");
    await expect(page.getByText("A new version is ready")).toBeVisible({ timeout: 8000 });
  });

  test("a new deploy waits while a game is open, then lands once you leave it", async ({ phones }) => {
    const me = await createPlayer("Shlok");
    const chris = await createPlayer("Chris");
    const id = await admin().action(anyApi.testing.startMatch, { mode: "chess:classic", a: me.userId, b: chris.userId });
    const page = await phones.open({ player: me, push: "on" });
    await page.goto(`/chess/${id}`);
    await ready(page);
    let checks = 0;
    await page.route("**/version.json*", (route) => {
      checks++;
      return route.fulfill({ json: { id: "a-newer-build" } });
    });
    let loads = 0;
    page.on("load", () => loads++);
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect.poll(() => checks, { timeout: 8000 }).toBeGreaterThan(0);
    await expect(page.getByRole("status", { name: "Updating" })).toHaveCount(0);
    expect(loads).toBe(0);
    await resign(page);
    await expect.poll(async () => (await getMatch(id)).status).toBe("finished");
    const checksBefore = checks;
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect.poll(() => checks, { timeout: 8000 }).toBeGreaterThan(checksBefore);
    await expect(page.getByRole("status", { name: "Updating" })).toHaveCount(0);
    expect(loads).toBe(0);
    await onScreen(page).getByRole("button", { name: "Back" }).first().click();
    await expect(page.getByRole("status", { name: "Updating" })).toBeVisible({ timeout: 8000 });
    await expect.poll(() => loads, { timeout: 8000 }).toBe(1);
  });

  for (const path of ["/", "/games", "/crew", "/you"]) {
    test(`no serious accessibility issues on ${path}`, async ({ phones }) => {
      const me = await createPlayer("Shlok");
      await createPlayer("Chris");
      const page = await phones.open({ player: me, notifications: "granted" });
      await page.goto(path);
      await ready(page);
      const results = await new AxeBuilder({ page }).exclude(".pointer-events-none").analyze();
      const serious = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      expect(
        serious.map(
          (v) =>
            `${v.id}: ${v.nodes
              .map((n) => n.target.join(" "))
              .slice(0, 3)
              .join(", ")}`,
        ),
      ).toEqual([]);
    });
  }
});

test("the clipped-ring check catches a ring its scrolling or hidden parent cuts off, and passes one with room", async ({ phones }) => {
  const page = await phones.open({ player: await createPlayer("Shlok"), push: "on" });
  await page.goto("/");
  await ready(page);
  await page.evaluate(() => {
    const strip = (pad: string, label: string, before = 0) => {
      const el = document.createElement("div");
      el.style.cssText = `display:flex;overflow-x:auto;padding:${pad};width:200px`;
      const pill = document.createElement("span");
      pill.setAttribute("aria-label", label);
      pill.style.cssText = `display:block;width:80px;height:44px;flex-shrink:0;margin-left:${before}px;box-shadow:0 0 0 2px red`;
      el.append(pill);
      document.body.append(el);
      return el;
    };
    strip("0 12px", "Cut pill");
    strip("4px 12px", "Roomy pill");
    strip("0 12px", "Pill to scroll to", 400);
    const wrapped = document.createElement("div");
    wrapped.style.cssText = "overflow:hidden;width:224px";
    document.body.append(wrapped);
    wrapped.append(strip("4px 12px", "Pill half scrolled away", 170));
    const box = document.createElement("div");
    box.style.cssText = "overflow:hidden;width:60px;padding:4px";
    const wide = document.createElement("span");
    wide.setAttribute("aria-label", "Hidden pill");
    wide.style.cssText = "display:block;width:120px;height:44px;box-shadow:0 0 0 2px red";
    box.append(wide);
    document.body.append(box);

    const zoomed = document.createElement("div");
    zoomed.style.cssText = "width:200px;height:100px;overflow:hidden;padding:4px;transform:scale(2);transform-origin:0 0";
    zoomed.innerHTML = '<button style="display:block;width:180px;height:40px;box-shadow:0 0 0 2px red">Zoomed pill</button>';
    const camera = document.createElement("div");
    camera.style.cssText = "width:200px;height:100px;overflow:hidden";
    camera.innerHTML =
      '<div style="transform:translateX(-90px)"><button style="display:block;width:120px;height:44px;margin:4px;box-shadow:0 0 0 2px red">Panned half away</button></div>';
    document.body.append(zoomed, camera);
  });
  const found = await clippedRings(page);
  expect(found).toHaveLength(3);
  expect(found[0]).toContain('"Cut pill" loses its top and bottom edge');
  expect(found[1]).toContain('"Pill to scroll to" loses its top and bottom edge');
  expect(found[2]).toContain('"Hidden pill" loses its right edge');
});
