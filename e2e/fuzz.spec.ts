import { mkdirSync, writeFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { anyApi } from "convex/server";
import { admin, clippedRings, createPlayer, expect, fillLobby, openLobby, startDuel, test, type Phones } from "./fixtures";
import { PORTRAIT, SAFE_LANDSCAPE, SAFE_PORTRAIT, rotate, screenProblems, simulateSafeAreas } from "./landscape";

test.skip(!process.env.FUZZ, "Set FUZZ=1 to tap around the app at random");

const STEPS = Number(process.env.FUZZ_STEPS ?? 150);
const SEED = Number(process.env.FUZZ_SEED ?? 1);
const OUT = `e2e/.state/fuzz/seed-${SEED}`;
const BLANK_FOR_MS = 6000;
const SETTLED_FOR_MS = 3000;
const NEVER = /^(Sign out|Cancel game|Leave|Call it off)$/;
const RARELY = /^(Resign|End the run|Go bankrupt)$/;

function dice(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Target = { label: string; x: number; y: number; coveredBy: string | null };

function tapSomething(page: Page, roll: number, second: number, third: number) {
  return page.evaluate(
    async ([roll, second, third, never, rarely]) => {
      const layers = [...document.querySelectorAll("[role=dialog], [role=alertdialog]")].filter((d) => d.getClientRects().length > 0);
      const root = layers.at(-1) ?? document;
      const nameOf = (el: Element) => (el.getAttribute("aria-label") ?? el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 50);
      const seen = (el: Element) => {
        const r = el.getBoundingClientRect();
        if (r.width < 2 || r.height < 2 || el.closest("[inert], [aria-hidden=true]")) return false;
        const own = getComputedStyle(el);
        if (own.visibility === "hidden" || own.pointerEvents === "none") return false;
        for (let e: Element | null = el; e; e = e.parentElement) if (Number(getComputedStyle(e).opacity) === 0) return false;
        return true;
      };
      const boards = [...root.querySelectorAll("canvas, [role=grid], [data-game-board]")].filter(seen);
      if (boards.length > 0 && roll < 0.3) {
        const r = boards[Math.floor(second * boards.length)].getBoundingClientRect();
        return { label: "the board", x: r.left + r.width * second, y: r.top + r.height * third, coveredBy: null };
      }
      const targets = [...root.querySelectorAll("button:not([disabled]), a[href], [role=radio], [role=switch]")].filter((el) => {
        const label = nameOf(el);
        if (new RegExp(never).test(label) || (new RegExp(rarely).test(label) && third > 0.05)) return false;
        const href = el.getAttribute("href");
        return seen(el) && !(href && (/^https?:/.test(href) || el.hasAttribute("download")));
      });
      if (targets.length === 0) {
        const outside = [
          { x: innerWidth / 2, y: 8 },
          { x: 8, y: innerHeight / 2 },
        ].find((p) => !root.contains(document.elementFromPoint(p.x, p.y)));
        return layers.length > 0 && outside ? { label: "outside the sheet", ...outside, coveredBy: null } : null;
      }
      const el = targets[Math.floor(second * targets.length)];
      const moves = el.closest("[data-game-board], [role=grid], .ll-sq") !== null;
      const aim = () => {
        const r = el.getBoundingClientRect();
        const middle = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        if (!el.matches("[data-card]")) return middle;
        const edges = [0.5, 0.2, 0.8].flatMap((x) => [0.5, 0.15, 0.85].map((y) => ({ x: r.left + r.width * x, y: r.top + r.height * y })));
        return edges.find((p) => el.contains(document.elementFromPoint(p.x, p.y))) ?? middle;
      };
      const covered = () => {
        if (moves) return null;
        const { x, y } = aim();
        const hit = document.elementFromPoint(x, y);
        return hit && (el.contains(hit) || hit.contains(el)) ? null : hit;
      };
      const at = el.getBoundingClientRect();
      const inView = at.top >= 0 && at.left >= 0 && at.bottom <= innerHeight && at.right <= innerWidth;
      if (!inView || covered()) el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
      for (let i = 0; i < 10 && el.isConnected && covered(); i++) await new Promise((done) => setTimeout(done, 100));
      if (!el.isConnected) return null;
      const over = covered();
      return {
        label: nameOf(el),
        ...aim(),
        coveredBy: over
          ? `<${over.tagName.toLowerCase()} class="${String(over.getAttribute("class") ?? "").slice(0, 60)}"> "${nameOf(over)}"`
          : null,
      };
    },
    [roll, second, third, NEVER.source, RARELY.source] as const,
  ) as Promise<Target | null>;
}

const calm = (page: Page) =>
  page.evaluate(async () => {
    for (let i = 0; i < 12; i++) {
      await new Promise((done) => setTimeout(done, 80));
      if (!document.getAnimations().some((a) => a.playState === "running" && a.effect?.getTiming().iterations !== Infinity)) return;
    }
  });

const wrongNow = (page: Page) =>
  page.evaluate(() => {
    const text = document.body.innerText;
    const wrong: string[] = [];
    for (const bad of ["hit a bug", "The server hiccuped", "undefined", "NaN", "[object Object]"])
      if (text.includes(bad)) wrong.push(`the screen says "${bad}"`);
    if (!document.querySelector("h1, iframe, canvas, [data-wide]")) wrong.push("the screen is blank");
    return wrong;
  });

async function lasting(page: Page, look: () => Promise<string[]>, forMs: number) {
  const url = page.url();
  let still = await look().catch((): string[] => []);
  for (const end = Date.now() + forMs; still.length > 0 && Date.now() < end;) {
    await new Promise((done) => setTimeout(done, 300));
    if (page.url() !== url) return [];
    const now = await look().catch((): string[] => []);
    still = still.filter((problem) => now.includes(problem));
  }
  return still;
}

function brokenMutation(frame: string) {
  if (!frame.includes('"MutationResponse"')) return null;
  const answer = JSON.parse(frame) as { type: string; success: boolean; result: unknown; errorData?: unknown };
  if (answer.type !== "MutationResponse" || answer.success || answer.errorData !== undefined) return null;
  return String(answer.result).replace(/\[Request ID: \w+\] /, "");
}

async function misplaced(page: Page) {
  const { width } = page.viewportSize()!;
  if ((await page.evaluate(() => window.innerWidth)) !== width) return [];
  return [...(await screenProblems(page, width === PORTRAIT.width ? SAFE_PORTRAIT : SAFE_LANDSCAPE)), ...(await clippedRings(page))];
}

async function fuzz(name: string, pages: Page[], home: string, steps = STEPS) {
  const roll = dice(SEED * 7919 + name.length);
  const found = new Map<string, string>();
  const trail = pages.map(() => [] as string[]);
  mkdirSync(OUT, { recursive: true });
  const findings = () => [...found].map(([what, after]) => ({ what, after }));
  const save = () => writeFileSync(`${OUT}/${name}.json`, JSON.stringify(findings(), null, 2));
  save();
  const report = async (page: Page, who: number, what: string) => {
    const path = new URL(page.url()).pathname.replace(/[a-z0-9]{30,}/, ":id");
    const key = `${what} on ${path}`;
    if (found.has(key)) return;
    found.set(key, trail[who].slice(-6).join(" > "));
    save();
    await page.screenshot({ path: `${OUT}/${name}-${found.size}.png` }).catch(() => {});
  };
  for (const [who, page] of pages.entries()) {
    page.on("pageerror", (e) => void report(page, who, `crash: ${e.message.split("\n")[0]}`));
    page.on("console", (m) => {
      const answered = m.text().includes("[CONVEX M(");
      if (m.type() === "error" && !answered && !/Failed to load resource|net::ERR/.test(m.text()))
        void report(page, who, `console: ${m.text().slice(0, 200)}`);
    });
    page.on("websocket", (socket) =>
      socket.on("framereceived", ({ payload }) => {
        const broke = brokenMutation(String(payload));
        if (broke) void report(page, who, `the server broke: ${broke}`);
      }),
    );
    await page.goto(home);
    await simulateSafeAreas(page, SAFE_PORTRAIT);
  }
  let taps = 0;
  for (let step = 0; step < steps; step++) {
    const who = Math.floor(roll() * pages.length);
    const page = pages[who];
    const chance = roll();
    const strayed = !new URL(page.url()).pathname.startsWith(home);
    if (chance < (strayed ? 0.25 : 0.03)) {
      trail[who].push(`goto ${home}`);
      await page.goto(home).catch((e: Error) => {
        if (!e.message.includes("interrupted by another navigation")) throw e;
      });
    } else if (chance < 0.08) {
      const to = page.viewportSize()!.width === PORTRAIT.width ? "landscape" : "portrait";
      trail[who].push(to);
      await rotate(page, to);
    } else if (chance < 0.13) {
      trail[who].push("Escape");
      await page.keyboard.press("Escape");
    }
    const target = await tapSomething(page, roll(), roll(), roll()).catch(() => null);
    const { width, height } = page.viewportSize()!;
    if (target && target.x >= 0 && target.y >= 0 && target.x < width && target.y < height) {
      if (target.coveredBy) await report(page, who, `"${target.label}" is covered by ${target.coveredBy}`);
      trail[who].push(target.label);
      await page.touchscreen.tap(target.x, target.y).then(
        () => taps++,
        () => {},
      );
    }
    await calm(page).catch(() => {});
    for (const wrong of await lasting(page, () => wrongNow(page), BLANK_FOR_MS)) await report(page, who, wrong);
    if (step % 4 === 0) for (const p of await lasting(page, () => misplaced(page), SETTLED_FOR_MS)) await report(page, who, p);
  }
  expect(findings().map((f) => `${f.what} (after ${f.after})`)).toEqual([]);
  expect(taps, "most steps tapped something").toBeGreaterThan(steps / 2);
}

const CREW = ["Shlok", "Chris", "Sam"];
async function table(phones: Phones, n: number) {
  const players = await Promise.all(CREW.slice(0, n).map((name) => createPlayer(name)));
  return {
    players,
    pages: await Promise.all(players.map((player) => phones.open({ player, push: "on", context: { permissions: ["clipboard-write"] } }))),
  };
}

test.describe.configure({ mode: "default", retries: 0 });

test.beforeEach(() => test.setTimeout(60_000 + STEPS * 3000));

for (const home of ["/", "/games", "/crew", "/you", "/stonks", "/stonks/market", "/daily", "/cungeon", "/golf/practice"]) {
  test(`fuzz ${home}`, async ({ phones }) => {
    const drawnInSoftware = home === "/cungeon";
    const { pages } = await table(phones, drawnInSoftware ? 1 : 2);
    await fuzz(`page${home.replaceAll("/", "-")}`, pages, home, drawnInSoftware ? Math.ceil(STEPS / 4) : STEPS);
  });
}

for (const [game, mode, seats] of [
  ["scrabble", "classic", 3],
  ["poker", "holdem", 3],
  ["poker", "draw", 2],
  ["golf", "turns", 2],
  ["golf", "live", 2],
  ["monopoly", "classic", 3],
  ["catan", "classic", 3],
  ["stonks", "classic", 3],
  ["uno", "classic", 3],
  ["uno", "nomercy", 3],
] as const) {
  test(`fuzz ${game} ${mode}`, async ({ phones }) => {
    const { pages } = await table(phones, seats);
    const id = await openLobby(pages[0], game, mode);
    await fillLobby(pages[0], pages.slice(1));
    await fuzz(`${game}-${mode}`, pages, `/${game}/${id}`);
  });
}

for (const [name, mode, path, settings] of [
  ["connect", "connect:classic", "/connect4", { pop: 1 }],
  ["tictactoe", "tictactoe:classic", "/tictactoe", {}],
  ["tictactoe-mega", "tictactoe:classic", "/tictactoe", { mega: 1 }],
] as const) {
  test(`fuzz ${name}`, async ({ phones }) => {
    const { first, second, home } = await startDuel(phones, { mode, path }, settings);
    await fuzz(name, [first, second], home);
  });
}

test("fuzz chess", async ({ phones }) => {
  const { players, pages } = await table(phones, 2);
  const id: string = await admin().action(anyApi.testing.startMatch, {
    mode: "chess:classic",
    a: players[0].userId,
    b: players[1].userId,
  });
  await fuzz("chess-classic", pages, `/chess/${id}`);
});
