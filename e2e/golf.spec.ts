import type { Page } from "@playwright/test";
import { anyApi } from "convex/server";
import { SOLUTIONS } from "../convex/golf/solutions";
import {
  admin,
  clippedRings,
  createPlayer,
  expect,
  fillLobby,
  getMatch,
  holdsStill,
  matchIdOf,
  openLobby,
  refusesTheFirst,
  resign,
  test,
  type Phones,
} from "./fixtures";
import { LANDSCAPE, PORTRAIT, SAFE_LANDSCAPE, SAFE_PORTRAIT, expectFitsScreen, simulateSafeAreas } from "./landscape";

test.describe.configure({ timeout: 90_000 });

const COURSE_UP_MS = 40_000;
const ROLL_LIMIT_MS = 45_000;
const CALM_DRAWS_A_SECOND = 36;
const TICKS_A_SHOT_SHOWS_IN = 120;

type BallView = { id: string; x: number; y: number; mode: string; holes: number; strokes: number; t: number };
const balls = (page: Page) => page.evaluate(() => (window as unknown as { __golf?: { balls(): BallView[] } }).__golf?.balls() ?? []);
const shoot = (page: Page, a: number, p: number) =>
  page.evaluate(([x, y]) => (window as unknown as { __golf: { shoot(a: number, p: number): void } }).__golf.shoot(x, y), [a, p]);
const cameraOn = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { __golf: { camera(): { x: number; y: number; s: number; ox: number; oy: number } } }).__golf.camera(),
  );
async function teedUp(page: Page) {
  await expect
    .poll(
      async () => {
        const me = await meOn(page);
        return (await balls(page)).find((b) => b.id === me)?.mode;
      },
      { timeout: COURSE_UP_MS },
    )
    .toBe("aim");
}
const meOn = (page: Page) => page.evaluate(() => (window as unknown as { __golf?: { me(): string } }).__golf?.me());
async function handsOver(page: Page, id: string, moves: number) {
  const end = page.getByRole("button", { name: "End turn" });
  await expect
    .poll(
      async () => {
        if (await end.isVisible()) await end.click();
        return (await getMatch(id)).moveCount;
      },
      { timeout: ROLL_LIMIT_MS, message: "the turn moves on" },
    )
    .toBeGreaterThan(moves);
}

async function twoPhones(phones: Phones) {
  const [a, b] = await Promise.all([createPlayer("Shlok"), createPlayer("Chris")]);
  return await Promise.all([phones.open({ player: a, push: "on" }), phones.open({ player: b, push: "on" })]);
}

type Spot = { x: number; y: number };
const getHole = (matchId: string, n: number): Promise<{ tee: Spot; line: { from: Spot; to: Spot }[] }> =>
  admin().query(anyApi.testing.golfHole, { matchId, n });

const world = () => admin().query(anyApi.testing.golfWorld, { key: "sandbox" });
const fromOn = (page: Page) => page.evaluate(() => (window as unknown as { __golf: { from(): number } }).__golf.from());
async function worldAsleep(page: Page) {
  await expect.poll(async () => (await world())?.awake, { timeout: 20_000 }).toBe(false);
  await expect.poll(async () => (await fromOn(page)) === (await world())?.snapshotTick, { timeout: 10_000 }).toBe(true);
}

async function intoGolf(page: Page) {
  await page.goto("/golf/world");
  await expect(page.getByLabel("Driftwood Bay, an open course")).toBeVisible();
  await expect(page.getByText("Teeing up")).toHaveCount(0, { timeout: COURSE_UP_MS });
}

async function putt(page: Page, dx: number, dy: number) {
  const box = (await page.getByLabel("Driftwood Bay, an open course").boundingBox())!;
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(x + (dx * i) / 8, y + (dy * i) / 8);
  await page.mouse.up();
}

test("Golf has a card on Games, and Play opens the courses and the open world", async ({ phones }) => {
  const player = await createPlayer("Shlok");
  const page = await phones.open({ player, push: "on" });
  await page.goto("/games");
  await expect(page.getByRole("heading", { name: "Golf", exact: true })).toBeVisible();
  await page.getByRole("heading", { name: "Golf", exact: true }).scrollIntoViewIfNeeded();
  await expect(page.getByRole("img", { name: "A putt rolling into the cup" })).toBeVisible();
  await page.getByRole("link", { name: "Play Golf", exact: true }).click();
  await expect(page).toHaveURL(/\/golf$/);
  await expect(page.getByRole("region", { name: "Async" }).getByRole("link")).toHaveText([/Turn-based/, /Marathon/]);
  await expect(page.getByRole("region", { name: "Real-time" }).getByRole("link")).toHaveText([/Live/]);
  await page.getByRole("link", { name: /Practice holes/ }).click();
  await expect(page).toHaveURL(/\/golf\/practice$/);
  await expect(page.getByRole("heading", { name: "Bumper Plains" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Cold Start" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Hole \d, par \d/ })).toHaveCount(18);
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page).toHaveURL(/\/golf$/);
  await page.getByRole("link", { name: /Driftwood Bay/ }).click();
  await expect(page).toHaveURL(/\/golf\/world$/);
  await expect(page.getByLabel("Driftwood Bay, an open course")).toBeVisible();
  await expect(page.getByText("Teeing up")).toHaveCount(0, { timeout: COURSE_UP_MS });
  await expect.poll(() => meOn(page)).toBeTruthy();
  const me = await meOn(page);
  await expect.poll(async () => (await balls(page)).map((b) => b.id)).toContain(me);
  await expect(page.getByRole("button", { name: "Back to a tee" })).toBeVisible();
  await expect(page.getByRole("button", { name: "See the whole map" })).toBeVisible();
});

test("a shot on one phone lands in exactly the same spot on the other", async ({ phones }) => {
  const [pa, pb] = await twoPhones(phones);
  await intoGolf(pa);
  await intoGolf(pb);
  const idA = (await meOn(pa))!;
  await expect.poll(async () => (await balls(pa)).length).toBe(2);
  await expect.poll(async () => (await balls(pb)).length).toBe(2);
  const start = (await balls(pb)).find((x) => x.id === idA)!;

  await putt(pa, -70, 0);
  await expect.poll(async () => (await balls(pa)).find((x) => x.id === idA)?.mode, { timeout: 5000 }).toBe("roll");
  await expect
    .poll(
      async () => {
        const seen = (await balls(pb)).find((x) => x.id === idA)!;
        return Math.hypot(seen.x - start.x, seen.y - start.y) > 2 && seen.mode === "aim";
      },
      { timeout: 15_000 },
    )
    .toBe(true);
  await expect.poll(async () => (await balls(pa)).find((x) => x.id === idA)?.mode, { timeout: 15_000 }).toBe("aim");

  const settled = async (page: Page) => (await balls(page)).map(({ t: _t, ...b }) => b).sort((p, q) => p.id.localeCompare(q.id));
  const onA = await settled(pa);
  const onB = await settled(pb);
  expect(onB).toEqual(onA);
});

test("a phone the server turns away gets onto the course by itself a moment later", async ({ phones }) => {
  const page = await phones.open({ player: await createPlayer("Shlok"), push: "on" });
  await refusesTheFirst(page, "golf:join");
  await page.goto("/golf/world");
  await expect(page.getByText("Couldn't get onto the course. Trying again.")).toBeVisible({ timeout: COURSE_UP_MS });
  await expect(page.getByText("Teeing up")).toHaveCount(0, { timeout: COURSE_UP_MS });
  await expect.poll(async () => (await balls(page)).map((b) => b.id)).toContain(await meOn(page));
});

test("players see each other's names over their balls and who's here", async ({ phones }) => {
  const [pa, pb] = await twoPhones(phones);
  await intoGolf(pa);
  await intoGolf(pb);
  await expect(pa.getByText("Chris is here")).toBeVisible({ timeout: 15_000 });
  await expect(pb.getByText("Shlok is here")).toBeVisible({ timeout: 15_000 });
});

test("a shot costs the other phone a few kilobytes, not a stream of positions", async ({ phones }) => {
  const [pa, pb] = await twoPhones(phones);
  await intoGolf(pa);
  await intoGolf(pb);
  const idA = (await meOn(pa))!;
  await expect.poll(async () => (await balls(pb)).length).toBe(2);
  await worldAsleep(pb);
  let bytes = 0,
    frames = 0;
  const cdp = await pb.context().newCDPSession(pb);
  await cdp.send("Network.enable");
  cdp.on("Network.webSocketFrameReceived", (e: { response: { payloadData: string } }) => {
    bytes += e.response.payloadData.length;
    frames++;
  });
  const start = (await balls(pb)).find((x) => x.id === idA)!;
  await putt(pa, -70, 0);
  await expect
    .poll(
      async () => {
        const seen = (await balls(pb)).find((x) => x.id === idA)!;
        return Math.hypot(seen.x - start.x, seen.y - start.y) > 2 && seen.mode === "aim";
      },
      { timeout: 15_000 },
    )
    .toBe(true);
  await worldAsleep(pb);
  expect(frames).toBeGreaterThan(0);
  console.log(`A shot cost the other phone ${bytes} bytes in ${frames} messages`);
  expect(bytes).toBeLessThan(30_000);
});

test("a hole: sink it, see the score on both phones, go on to the next, and it's on the course page", async ({ phones }) => {
  const [pa, pb] = await twoPhones(phones);
  await pa.goto("/golf/practice");
  await pa.getByRole("link", { name: "Hello, Hole 1, par 2" }).click();
  await expect(pa.getByLabel("Hello, hole 1", { exact: true })).toBeVisible();
  await expect(pa.getByText("Teeing up")).toHaveCount(0, { timeout: COURSE_UP_MS });
  await expect(pa.getByText("Hole 1, par 2").last()).toBeVisible();
  await pb.goto("/golf/plains/1");
  await expect(pb.getByText("Teeing up")).toHaveCount(0, { timeout: COURSE_UP_MS });
  await expect.poll(async () => (await balls(pa)).length).toBe(2);
  await expect(pa.getByRole("button", { name: "See the whole map" })).toHaveCount(0);

  await expect.poll(async () => (await balls(pa)).every((x) => x.mode === "aim")).toBe(true);
  await shoot(pa, -2.78, 0.84);
  const sheet = pa.getByRole("dialog", { name: "Hole finished" });
  await Promise.all([
    (async () => {
      await expect(sheet).toBeVisible({ timeout: 15_000 });
      await expect(sheet.getByRole("heading", { name: "Hole in one" })).toBeVisible();
      await expect(sheet.getByText("Shlok")).toBeVisible({ timeout: 15_000 });
    })(),
    expect(pb.getByText("Shlok sank one"), "the toast on the other phone, caught before it fades").toBeVisible({ timeout: 20_000 }),
  ]);

  await sheet.getByRole("button", { name: "Next hole" }).click();
  await expect(pa).toHaveURL(/\/golf\/plains\/2$/);
  await expect(pa.getByLabel("Elbow, hole 2", { exact: true })).toBeVisible();
  await expect(pa.getByText("Teeing up")).toHaveCount(0, { timeout: COURSE_UP_MS });
  await expect.poll(async () => (await balls(pb)).map((x) => x.id), { timeout: 15_000 }).toEqual([await meOn(pb)]);

  await pa.getByRole("button", { name: "Back" }).click();
  await expect(pa).toHaveURL(/\/golf\/practice$/);
  await expect(pa.getByRole("link", { name: "Play Bumper Plains" })).toContainText("Play from hole 2");
});

type Deep = { on: boolean; yaw: number; pitch: number; x: number; y: number };
const deepOn = (page: Page) =>
  page.evaluate(() => (window as unknown as { __golf?: { deep(): Deep } }).__golf?.deep() ?? { on: false, yaw: 0, pitch: 0, x: 0, y: 0 });
const in3D = (page: Page) => expect.poll(async () => (await deepOn(page)).on, { timeout: COURSE_UP_MS }).toBe(true);

test("Golf 3D is its own game: its card, its three modes, and a practice hole in 3D that a drag shoots on", async ({ phones }) => {
  const page = await phones.open({ player: await createPlayer("Shlok"), push: "on" });
  await page.goto("/golf/plains/1");
  await teedUp(page);
  expect((await deepOn(page)).on).toBe(false);

  await page.goto("/games");
  await page.getByRole("heading", { name: "Golf 3D" }).scrollIntoViewIfNeeded();
  await expect(page.getByRole("img", { name: "A ball beside the cup in 3D" })).toBeVisible();
  await page.getByRole("link", { name: "Play Golf 3D" }).click();
  await expect(page).toHaveURL(/\/golf3d$/);
  await expect(page.getByRole("region", { name: "Async" }).getByRole("link")).toHaveText([/Turn-based/, /Marathon/]);
  await expect(page.getByRole("region", { name: "Real-time" }).getByRole("link")).toHaveText([/Live/]);
  await page.getByRole("link", { name: /Practice holes/ }).click();
  await page.getByRole("link", { name: "Play Bumper Plains" }).click();
  await expect(page).toHaveURL(/\/golf3d\/plains\/1$/);
  await expect(page.getByText("Teeing up")).toHaveCount(0, { timeout: COURSE_UP_MS });
  await teedUp(page);
  await in3D(page);
  await expect(page.getByRole("button", { name: "3D view" }), "there's no way to flatten it").toHaveCount(0);

  const canvas = (await page.getByLabel(/hole 1$/).boundingBox())!;
  const at = { x: canvas.width / 2, y: canvas.height / 2 };
  const drag = async (dx: number, dy: number) => {
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + dx, at.y + dy, { steps: 4 });
    await page.mouse.up();
  };
  const me = await meOn(page);
  const look = page.getByRole("button", { name: "Look around" });
  await look.click();
  await expect(look).toHaveAttribute("aria-pressed", "true");
  const before = await deepOn(page);
  await drag(90, 40);
  await expect.poll(async () => (await deepOn(page)).yaw - before.yaw, "a drag turns the view").toBeGreaterThan(0.4);
  await expect.poll(async () => (await deepOn(page)).pitch - before.pitch, "and tilts it").toBeGreaterThan(0.15);
  expect((await balls(page)).find((b) => b.id === me)?.strokes, "looking around never shoots").toBe(0);
  await page.getByRole("button", { name: "Putt" }).click();
  await expect(look).toHaveAttribute("aria-pressed", "false");
  await look.click();
  await look.click();
  await expect(look, "the binoculars turn it off too").toHaveAttribute("aria-pressed", "false");
  const { yaw } = await deepOn(page);
  const mine = async () => (await balls(page)).find((b) => b.id === me)!;
  await drag(0, 60);
  await expect.poll(async () => (await mine()).strokes).toBe(1);
  await expect.poll(async () => (await mine()).mode, { timeout: ROLL_LIMIT_MS }).toBe("aim");
  const offCenter = async () => {
    const [d, b] = [await deepOn(page), await mine()];
    return Math.hypot(d.x - b.x, d.y - b.y);
  };
  await expect.poll(offCenter, "the ball sits in the middle, not leaning toward the flag").toBeLessThan(0.2);
  expect((await deepOn(page)).yaw, "and the view only turns when you turn it").toBeCloseTo(yaw, 1);
});

for (const [game, name] of [
  ["golf", "Golf"],
  ["golf3d", "Golf 3D"],
] as const)
  test(`${name}: the view stays where you drag it until you tap the ball button`, async ({ phones }) => {
    const page = await phones.open({ player: await createPlayer("Shlok"), push: "on" });
    await page.goto(`/${game}/world`);
    await expect(page.getByText("Teeing up")).toHaveCount(0, { timeout: COURSE_UP_MS });
    await teedUp(page);
    const me = await meOn(page);
    const back = page.getByRole("button", { name: "Back to the ball" });
    await expect(back).toHaveCount(0);
    const { x, y, width, height } = (await page.getByLabel("Driftwood Bay, an open course").boundingBox())!;
    const cx = x + width / 2,
      cy = y + height / 2;
    const fromBall = async () => {
      const [c, all] = [await cameraOn(page), await balls(page)];
      const b = all.find((o) => o.id === me)!;
      return Math.hypot(c.x - b.x, c.y - b.y);
    };
    const t = await fingers(page);
    if (game === "golf3d") {
      await t.down({ id: 3, x: cx - 40, y: cy });
      await t.down({ id: 4, x: cx + 40, y: cy });
      await t.drag({ 3: { x: cx - 120, y: cy }, 4: { x: cx + 120, y: cy } });
      await t.up(3);
      await t.up(4);
      await expect(back, "zooming keeps the ball in the middle").toHaveCount(0);
    }
    await t.down({ id: 1, x: cx - 50, y: cy + 60 });
    await t.down({ id: 2, x: cx + 50, y: cy + 60 });
    await t.drag({ 1: { x: cx - 50, y: cy - 200 }, 2: { x: cx + 50, y: cy - 200 } });
    await t.up(1);
    await t.up(2);
    await expect(back).toBeVisible();
    const left = await cameraOn(page);
    expect(await fromBall()).toBeGreaterThan(8);
    const shownFor = () => page.evaluate(() => (window as unknown as { __golf: { shownFor(): number } }).__golf.shownFor());
    const then = await shownFor();
    await expect.poll(shownFor, { timeout: 20_000 }).toBeGreaterThan(then + 3);
    const still = await cameraOn(page);
    expect([still.x, still.y], "seconds later it hasn't been pulled back").toEqual([left.x, left.y]);
    expect((await balls(page)).find((b) => b.id === me)?.strokes, "moving the view never shoots").toBe(0);
    await back.click();
    await expect.poll(fromBall).toBeLessThan(6);
    await expect(back).toHaveCount(0);
  });

test("a live Golf 3D game: a generated hole comes up in 3D on both phones, and a shot on one lands on the other", async ({ phones }) => {
  test.setTimeout(180_000);
  const [pa, pb] = await twoPhones(phones);
  const errors: string[] = [];
  for (const p of [pa, pb]) p.on("pageerror", (e) => errors.push(String(e)));
  const id = await openLobby(pa, "golf3d", "live", { Holes: "3", Biome: "Volcano", Seed: "10" });
  await fillLobby(pa, [pb]);
  for (const p of [pa, pb]) {
    await expect(p.getByLabel(/hole 1 of 3/)).toBeVisible({ timeout: 60_000 });
    await expect(p.getByText("Teeing up")).toHaveCount(0, { timeout: COURSE_UP_MS });
    await in3D(p);
  }
  await expect(pa).toHaveURL(new RegExp(`/golf3d/${id}$`));
  await expect(pa.getByRole("img", { name: /^Lava / })).toBeVisible();
  const me = (await meOn(pa))!;
  const { from, to } = (await getHole(id, 0)).line[0];
  await teedUp(pa);
  await shoot(pa, Math.atan2(to.y - from.y, to.x - from.x), 0.12);
  const mine = async (page: Page) => (await balls(page)).find((b) => b.id === me)!;
  await expect.poll(async () => (await mine(pb)).strokes, { timeout: 20_000 }).toBe(1);
  await expect
    .poll(
      async () => {
        const [a, b] = await Promise.all([mine(pa), mine(pb)]);
        return a.mode !== "roll" && a.x === b.x && a.y === b.y;
      },
      { timeout: ROLL_LIMIT_MS, message: "both phones have the ball in the same spot" },
    )
    .toBe(true);
  expect(errors).toEqual([]);
});

test("an ice hole plays, and the putt goes further than you'd think", async ({ phones }) => {
  const player = await createPlayer("Shlok");
  const page = await phones.open({ player, push: "on" });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto("/golf/cold/1");
  await expect(page.getByLabel("Thin Ice, hole 1", { exact: true })).toBeVisible();
  await expect(page.getByText("Teeing up")).toHaveCount(0, { timeout: COURSE_UP_MS });
  const me = await balls(page);
  await shoot(page, -Math.PI / 2, 0.12);
  await expect.poll(async () => (await balls(page))[0].strokes).toBe(1);
  await expect.poll(async () => (await balls(page))[0].mode, { timeout: 15_000 }).toBe("aim");
  expect(me[0].y - (await balls(page))[0].y).toBeGreaterThan(2);
  expect(errors).toEqual([]);
});

const SLOW_LINK_MS = 1500;

async function slowConnection(page: Page, ms: number) {
  await page.addInitScript((delay) => {
    const Real = window.WebSocket;
    class Slow extends Real {
      private handler: ((e: MessageEvent) => void) | null = null;
      constructor(url: string | URL, protocols?: string | string[]) {
        super(url, protocols);
        super.addEventListener("message", (e) => setTimeout(() => this.handler?.call(this, e), delay));
      }
      set onmessage(f: ((e: MessageEvent) => void) | null) {
        this.handler = f;
      }
      get onmessage() {
        return this.handler;
      }
      send(data: string | ArrayBufferLike | Blob | ArrayBufferView) {
        setTimeout(() => {
          if (this.readyState === Real.OPEN) super.send(data);
        }, delay);
      }
    }
    window.WebSocket = Slow as unknown as typeof WebSocket;
  }, ms);
}

test("on a slow connection a putt plays at once and the ball never jumps, even as the snapshot changes", async ({ phones }) => {
  test.setTimeout(120_000);
  const player = await createPlayer("Shlok");
  const page = await phones.open({ player, push: "on" });
  await slowConnection(page, SLOW_LINK_MS);
  await page.goto("/golf/plains/3");
  await expect(page.getByLabel("Tilt, hole 3", { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Teeing up")).toHaveCount(0, { timeout: COURSE_UP_MS });

  const from = () => page.evaluate(() => (window as unknown as { __golf: { from(): number } }).__golf.from());
  let was = -1;
  for (let i = 0; i < 3; i++) {
    if (i > 0) await expect.poll(from, { timeout: 20_000, intervals: [5] }).not.toBe(was);
    was = await from();
    const result = await page.evaluate(
      ([angle]) =>
        new Promise<{ movedAfter: number | null; biggest: number }>((done) => {
          const g = (window as unknown as { __golf: { drawn(): { x: number; y: number }; shoot(a: number, p: number): void } }).__golf;
          const start = g.drawn();
          g.shoot(angle, 0.14);
          const t0 = performance.now();
          let movedAfter: number | null = null,
            biggest = 0,
            last = start,
            lastAt = t0;
          const frame = () => {
            const at = g.drawn();
            const now = performance.now();
            biggest = Math.max(biggest, (Math.hypot(at.x - last.x, at.y - last.y) * (1000 / 60)) / Math.max(1000 / 60, now - lastAt));
            last = at;
            lastAt = now;
            if (movedAfter === null && Math.hypot(at.x - start.x, at.y - start.y) > 0.05) movedAfter = performance.now() - t0;
            if (performance.now() - t0 > 2500) done({ movedAfter, biggest });
            else requestAnimationFrame(frame);
          };
          requestAnimationFrame(frame);
        }),
      [i % 2 ? 0 : Math.PI],
    );
    console.log(`putt ${i + 1}: moved after ${result.movedAfter}ms, biggest step ${result.biggest.toFixed(2)}`);
    expect(result.movedAfter).not.toBeNull();
    expect(result.movedAfter!, "the putt starts before the server could have answered").toBeLessThan(SLOW_LINK_MS * 0.8);
    expect(result.biggest).toBeLessThan(1.5);
  }
});

test("on a slow connection, sinking one still shows the score", async ({ phones }) => {
  test.setTimeout(90_000);
  const player = await createPlayer("Shlok");
  const page = await phones.open({ player, push: "on" });
  await slowConnection(page, 600);
  await page.goto("/golf/plains/1");
  await expect(page.getByLabel("Hello, hole 1", { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Teeing up")).toHaveCount(0, { timeout: COURSE_UP_MS });
  const [angle, power] = SOLUTIONS["plains-1"][0];
  await shoot(page, angle, power);
  await expect(page.getByRole("dialog", { name: "Hole finished" }).getByRole("heading", { name: "Hole in one" })).toBeVisible({
    timeout: 15_000,
  });
  await expect.poll(async () => (await balls(page))[0].holes, { timeout: 15_000 }).toBe(1);
});

type Vec2 = { x: number; y: number };
type Finger = { id: number; x: number; y: number };
async function fingers(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  const on = new Map<number, Finger>();
  const send = (type: "touchStart" | "touchMove" | "touchEnd") =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: [...on.values()].map((f) => ({ id: f.id, x: f.x, y: f.y })) });
  return {
    async down(f: Finger) {
      on.set(f.id, f);
      await send("touchStart");
    },
    async drag(to: Record<number, Vec2>, steps = 4) {
      const from = new Map([...on].map(([id, f]) => [id, { ...f }]));
      for (let i = 1; i <= steps; i++) {
        for (const [id, p] of Object.entries(to)) {
          const a = from.get(Number(id))!;
          on.set(Number(id), { id: Number(id), x: a.x + ((p.x - a.x) * i) / steps, y: a.y + ((p.y - a.y) * i) / steps });
        }
        await send("touchMove");
      }
    },
    async up(id: number) {
      on.delete(id);
      await send(on.size ? "touchMove" : "touchEnd");
    },
  };
}
const myBall = async (page: Page) => {
  const me = await meOn(page);
  return (await balls(page)).find((b) => b.id === me)!;
};

async function staysPut(page: Page) {
  const tick = () => page.evaluate(() => (window as unknown as { __golf: { tick(): number } }).__golf.tick());
  const lifted = await tick();
  await expect.poll(tick, { message: "the world has moved past any shot" }).toBeGreaterThan(lifted + TICKS_A_SHOT_SHOWS_IN);
  expect(await myBall(page)).toMatchObject({ mode: "aim", strokes: 0 });
}

test("pinching zooms out and back in as often as you like, and a pinch never shoots", async ({ phones }) => {
  const player = await createPlayer("Shlok");
  const page = await phones.open({ player, push: "on" });
  await intoGolf(page);
  await teedUp(page);
  const box = (await page.getByLabel("Driftwood Bay, an open course").boundingBox())!;
  const cx = box.x + box.width / 2,
    cy = box.y + box.height / 2;
  const t = await fingers(page);
  const scale = async () => (await cameraOn(page)).s;
  const closest = (await scale()) * 2;
  for (let round = 0; round < 3; round++) {
    const before = await scale();
    await t.down({ id: 1, x: cx - 120, y: cy });
    await t.down({ id: 2, x: cx + 120, y: cy });
    await t.drag({ 1: { x: cx - 40, y: cy }, 2: { x: cx + 40, y: cy } });
    await t.up(1);
    await t.up(2);
    const out = before / 3;
    await expect.poll(scale, { message: "fingers a third as far apart zoom out three times" }).toBeCloseTo(out, 1);
    await t.down({ id: 3, x: cx - 30, y: cy + 40 });
    await t.down({ id: 4, x: cx + 30, y: cy + 40 });
    await t.drag({ 3: { x: cx - 130, y: cy + 40 }, 4: { x: cx + 130, y: cy + 40 } });
    await t.up(4);
    await t.up(3);
    await expect.poll(scale, { message: "and back in, up to the closest it goes" }).toBeCloseTo(Math.min(closest, (out * 260) / 60), 1);
  }
  await t.down({ id: 5, x: cx, y: cy });
  await t.down({ id: 6, x: cx + 60, y: cy });
  await t.down({ id: 7, x: cx - 60, y: cy - 60 });
  await t.drag({ 5: { x: cx - 150, y: cy + 200 }, 6: { x: cx + 150, y: cy + 200 }, 7: { x: cx - 150, y: cy + 250 } });
  await t.up(5);
  await t.drag({ 7: { x: cx - 160, y: cy + 300 } });
  await t.up(7);
  await t.up(6);
  await staysPut(page);

  await t.down({ id: 8, x: cx, y: cy });
  await t.drag({ 8: { x: cx, y: cy + 200 } });
  const slot = (await page.getByRole("button", { name: "Empty slot" }).first().boundingBox())!;
  await t.down({ id: 9, x: slot.x + slot.width / 2, y: slot.y + slot.height / 2 });
  await t.up(9);
  await t.drag({ 8: { x: cx + 20, y: cy + 220 } });
  await t.up(8);
  await staysPut(page);

  await t.down({ id: 11, x: slot.x + slot.width / 2, y: slot.y + slot.height / 2 });
  await t.down({ id: 12, x: cx, y: cy });
  await t.drag({ 12: { x: cx + 10, y: cy + 220 } });
  await t.up(12);
  await t.up(11);
  await staysPut(page);

  await page.getByLabel("Driftwood Bay, an open course").evaluate(
    (cv, [x, y]) => {
      const at = (type: string, dy: number) =>
        cv.dispatchEvent(
          new PointerEvent(type, { pointerId: 99, isPrimary: true, pointerType: "touch", clientX: x, clientY: y + dy, bubbles: true }),
        );
      at("pointerdown", 0);
      for (let i = 1; i <= 8; i++) at("pointermove", i * 30);
    },
    [cx, cy],
  );
  await t.down({ id: 13, x: cx, y: cy });
  await t.up(13);
  await staysPut(page);

  await t.down({ id: 10, x: cx, y: cy });
  await t.drag({ 10: { x: cx, y: cy + 60 } });
  await t.up(10);
  await expect.poll(async () => (await myBall(page)).mode).toBe("roll");
});

test("a hole where nothing moves is drawn half as often", async ({ phones }) => {
  const page = await phones.open({ player: await createPlayer("Shlok"), push: "on" });
  await page.goto("/golf/plains/1");
  await expect(page.getByText("Teeing up")).toHaveCount(0, { timeout: COURSE_UP_MS });
  await teedUp(page);
  const drawsASecond = () =>
    page.evaluate(async () => {
      const { draws } = (window as unknown as { __golf: { draws(): number } }).__golf;
      const [from, was] = [performance.now(), draws()];
      while (performance.now() - from < 1000) await new Promise(requestAnimationFrame);
      return ((draws() - was) * 1000) / (performance.now() - from);
    });
  await expect.poll(drawsASecond, { timeout: COURSE_UP_MS }).toBeLessThan(CALM_DRAWS_A_SECOND);
  expect(await drawsASecond(), "the flag and the wind still move").toBeGreaterThan(0);
});

test("moving obstacles keep moving while your ball sits still", async ({ phones }) => {
  const player = await createPlayer("Shlok");
  const page = await phones.open({ player, push: "on" });
  await page.goto("/golf/cold/7");
  await expect(page.getByLabel("Avalanche, hole 7", { exact: true })).toBeVisible();
  await expect(page.getByText("Teeing up")).toHaveCount(0, { timeout: COURSE_UP_MS });
  const first = (await balls(page))[0];
  expect(first.mode).toBe("aim");
  await expect.poll(async () => (await balls(page))[0].t - first.t).toBeGreaterThan(1);
  expect((await balls(page))[0].mode).toBe("aim");
});

test("a turn-based game: the lobby, then one shot at a time, and the card", async ({ phones }) => {
  test.setTimeout(120_000);
  const [pa, pb] = await twoPhones(phones);
  const id = await openLobby(pa, "golf", "turns", { Course: "Bumper Plains", Holes: "3" });
  await fillLobby(pa, [pb]);
  for (const p of [pa, pb]) {
    await expect(p.getByLabel(/hole 1 of 3/)).toBeVisible({ timeout: 20_000 });
    await expect(p.getByText("Teeing up")).toHaveCount(0, { timeout: COURSE_UP_MS });
  }
  const m = await getMatch(id);
  const turnId = m.turn as string;
  const [mine, theirs] = (await meOn(pa)) === turnId ? [pa, pb] : [pb, pa];
  await expect(mine.getByLabel(/hole 1 of 3/)).toHaveAttribute("data-turn", "mine");
  await expect(theirs.getByLabel(/hole 1 of 3/)).toHaveAttribute("data-turn", "theirs");
  await expect(mine.getByText("Your shot")).toBeVisible();
  const ring = theirs.getByRole("button", { name: "Scorecard" }).locator(".pa[data-seat]");
  await expect(ring).toHaveCount(1);
  expect(await ring.evaluate((el) => el.parentElement?.getAttribute("aria-label"))).toBe("Scorecard");
  const first = (await getMatch(id)).moveCount;
  await shoot(mine, -Math.PI / 2, 0.2);
  await handsOver(mine, id, first);
  await expect(theirs.getByLabel(/hole 1 of 3/)).toHaveAttribute("data-turn", "mine", { timeout: 20_000 });
  const strip = (b: BallView[]) => b.map(({ t: _t, ...x }) => x).sort((p, q) => p.id.localeCompare(q.id));
  await expect
    .poll(async () => JSON.stringify(strip(await balls(theirs))) === JSON.stringify(strip(await balls(mine))), { timeout: 10_000 })
    .toBe(true);
  await mine.getByRole("button", { name: "Menu" }).click();
  const card = mine.getByRole("dialog", { name: "Golf Turn-based" }).getByRole("region", { name: "Scorecard" });
  await expect(card).toBeVisible();
  await expect(card).toContainText("Hello");
  await expect(card).toContainText("Elbow");
});

test("items in a turn: hold one to read it, the Electromagnet off your turn, and End turn", async ({ phones }) => {
  test.setTimeout(120_000);
  const [pa, pb] = await twoPhones(phones);
  const id = await openLobby(pa, "golf", "turns", { Course: "Bumper Plains", Holes: "3" });
  await fillLobby(pa, [pb]);
  for (const p of [pa, pb]) {
    await expect(p.getByLabel(/hole 1 of 3/)).toBeVisible({ timeout: 30_000 });
    await expect(p.getByText("Teeing up")).toHaveCount(0, { timeout: COURSE_UP_MS });
  }
  const m = await getMatch(id);
  const [mine, theirs] = (await meOn(pa)) === (m.turn as string) ? [pa, pb] : [pb, pa];
  const give = async (page: Page, bag: string[]) =>
    admin().mutation(anyApi.testing.golfGive, { matchId: id, userId: await meOn(page), bag });
  await give(mine, ["honey", "rocket"]);
  await give(theirs, ["shield"]);
  const shield = theirs.getByRole("button", { name: "Use Electromagnet" });
  await expect(shield).toBeVisible({ timeout: 20_000 });
  await shield.click({ delay: 700 });
  const info = theirs.getByRole("dialog", { name: "Electromagnet" });
  await expect(info).toContainText("Anything aimed at you bounces back");
  await expect(info).toContainText("Any time, even on someone else's turn");
  await expect(shield).toBeVisible();
  await info.click();
  await shield.click();
  await expect(theirs.getByRole("button", { name: "Empty slot" })).toHaveCount(3, { timeout: 15_000 });
  const rocket = mine.getByRole("button", { name: "Use Rocket Driver" });
  await expect(rocket).toHaveAttribute("aria-disabled", "false");
  await shoot(mine, -Math.PI / 2, 0.2);
  await expect(mine.getByRole("button", { name: "End turn" })).toBeVisible({ timeout: 20_000 });
  await expect(rocket).toHaveAttribute("aria-disabled", "true");
  const faded = (await rocket.boundingBox())!;
  await mine.mouse.click(faded.x + faded.width / 2, faded.y + faded.height / 2);
  const why = mine.getByRole("dialog", { name: "Rocket Driver" });
  await expect(why, "a faded item tells you what it is and when it works").toContainText("Before your shot");
  await why.click();
  await expect(why).toHaveCount(0);
  await expect(mine.getByLabel(/hole 1 of 3/)).toHaveAttribute("data-turn", "mine");
  const honey = mine.getByRole("button", { name: "Use Honey" });
  await honey.click();
  await expect(mine.getByRole("button", { name: "Cancel" })).toBeVisible();
  await mine.getByRole("button", { name: "End turn" }).click();
  await expect(mine.getByRole("button", { name: "Cancel" })).toHaveCount(0);
  await expect(theirs.getByLabel(/hole 1 of 3/)).toHaveAttribute("data-turn", "mine", { timeout: 20_000 });
  const me = await meOn(mine);
  await expect
    .poll(
      async () => {
        const turn = (await getMatch(id)).turn as string;
        const end = theirs.getByRole("button", { name: "End turn" });
        if (turn === me) return turn;
        if (await end.isVisible()) await end.click();
        else if ((await theirs.getByLabel(/hole 1 of 3/).getAttribute("data-turn")) === "mine") await shoot(theirs, -Math.PI / 2, 0.5);
        return turn;
      },
      { timeout: 60_000, intervals: [2000], message: "the turn comes back" },
    )
    .toBe(me);
  await expect(honey).toHaveAttribute("aria-disabled", "false", { timeout: 20_000 });
  await expect(mine.getByRole("button", { name: "Cancel" })).toHaveCount(0);
});

test("opening a turn-based game again plays back the shots you missed, then goes live", async ({ phones }) => {
  test.setTimeout(150_000);
  const [pa, pb] = await twoPhones(phones);
  const id = await openLobby(pa, "golf", "turns", { Course: "Bumper Plains", Holes: "3" });
  await fillLobby(pa, [pb]);
  for (const p of [pa, pb]) {
    await expect(p.getByLabel(/hole 1 of 3/)).toBeVisible({ timeout: 30_000 });
    await expect(p.getByText("Teeing up")).toHaveCount(0, { timeout: COURSE_UP_MS });
  }
  const m = await getMatch(id);
  const [mine, theirs] = (await meOn(pa)) === (m.turn as string) ? [pa, pb] : [pb, pa];
  await expect(mine.getByLabel(/hole 1 of 3/)).toHaveAttribute("data-turn", "mine");
  const name = mine === pa ? "Shlok" : "Chris";
  await expect.poll(() => theirs.evaluate((k) => localStorage.getItem(k), `golf-seen:${id}`), { timeout: 15_000 }).not.toBeNull();
  const url = theirs.url();
  await theirs.goto("/");
  const opening = (await getMatch(id)).moveCount;
  await shoot(mine, -Math.PI / 2, 0.35);
  await handsOver(mine, id, opening);
  await expect.poll(async () => (await getMatch(id)).turn, { timeout: 30_000 }).not.toBe(m.turn);
  await theirs.goto(url);
  await expect(theirs.getByRole("status").filter({ hasText: "Catching up" })).toBeVisible({ timeout: 20_000 });
  await expect(theirs.getByRole("button", { name: "Scorecard" })).toContainText(`${name}'s shot`);
  await expect(theirs.getByRole("status").filter({ hasText: "Catching up" })).toHaveCount(0, { timeout: 30_000 });
  await expect(theirs.getByLabel(/hole 1 of 3/)).toHaveAttribute("data-turn", "mine");
  const strip = (b: BallView[]) => b.map(({ t: _t, ...x }) => x).sort((p, q) => p.id.localeCompare(q.id));
  await expect
    .poll(async () => JSON.stringify(strip(await balls(theirs))) === JSON.stringify(strip(await balls(mine))), { timeout: 10_000 })
    .toBe(true);
  await theirs.goto("/");
  await theirs.goto(url);
  await expect(theirs.getByLabel(/hole 1 of 3/)).toHaveAttribute("data-turn", "mine", { timeout: 20_000 });
  await expect(theirs.getByText("Teeing up")).toHaveCount(0, { timeout: COURSE_UP_MS });
  await expect(theirs.getByRole("status").filter({ hasText: "Catching up" })).toHaveCount(0);
  const theirMove = (await getMatch(id)).moveCount;
  await shoot(theirs, -Math.PI / 2, 0.35);
  await handsOver(theirs, id, theirMove);
  const seenNow = () => theirs.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? "null")?.tick ?? -1, `golf-seen:${id}`);
  const { turnTick } = (await getMatch(id)).state as { turnTick: number };
  await expect
    .poll(seenNow, { timeout: COURSE_UP_MS, message: "the phone has seen its own shot through to the next turn" })
    .toBeGreaterThanOrEqual(turnTick);
  await theirs.goto("/");
  await expect(mine.getByLabel(/hole 1 of 3/)).toHaveAttribute("data-turn", "mine", { timeout: 30_000 });
  const moves = (await getMatch(id)).moveCount;
  await shoot(mine, -Math.PI / 2, 0.2);
  await handsOver(mine, id, moves);
  await resign(mine);
  await expect.poll(async () => (await getMatch(id)).status, { timeout: 15_000 }).toBe("finished");
  await theirs.goto(url);
  await expect(theirs.getByRole("status").filter({ hasText: "Catching up" })).toBeVisible({ timeout: 20_000 });
  await expect(theirs.getByRole("button", { name: "Scorecard" })).toContainText(`${name}'s shot`);
  await expect(theirs.getByRole("region", { name: "Result" })).toBeVisible({ timeout: 30_000 });
  await theirs.getByRole("button", { name: "Menu" }).click();
  await expect(theirs.getByRole("dialog", { name: "Golf Turn-based" }).getByRole("region", { name: "Scorecard" })).toBeVisible();
});

test("a generated hole: its weather, an armed Teleporter, and Drop back to the checkpoint for a stroke", async ({ phones }) => {
  test.setTimeout(180_000);
  const [pa, pb] = await twoPhones(phones);
  const id = await openLobby(pa, "golf", "turns", { Holes: "3", Biome: "Volcano", Seed: "10" });
  await fillLobby(pa, [pb]);
  for (const p of [pa, pb]) {
    await expect(p.getByLabel(/hole 1 of 3/)).toBeVisible({ timeout: 60_000 });
    await expect(p.getByText("Teeing up")).toHaveCount(0, { timeout: COURSE_UP_MS });
  }
  const up = async () => ((await meOn(pa)) === ((await getMatch(id)).turn as string) ? pa : pb);
  const mine = await up();
  const theirs = mine === pa ? pb : pa;
  const me = (await meOn(mine))!;
  await expect(mine.getByRole("img", { name: /^Lava in \d shots?$/ })).toBeVisible();
  await expect(mine.getByRole("button", { name: "Drop at your checkpoint" })).toHaveCount(0);
  await admin().mutation(anyApi.testing.golfGive, { matchId: id, userId: me, bag: ["teleport"] });
  await mine.getByRole("button", { name: "Use Teleporter" }).click({ timeout: 20_000 });
  await expect(mine.getByText("Teleporter next shot")).toBeVisible();
  await expect(mine.getByRole("button", { name: "Cancel" })).toHaveCount(0);
  const course = await getHole(id, 0);
  const first = course.line[0];
  const along = Math.atan2(first.to.y - first.from.y, first.to.x - first.from.x);
  const putt = async (page: Page) => {
    await teedUp(page);
    const moves = (await getMatch(id)).moveCount;
    await shoot(page, along, 0.12);
    await handsOver(page, id, moves);
  };
  await putt(mine);
  await expect(theirs.getByLabel(/hole 1 of 3/)).toHaveAttribute("data-turn", "mine", { timeout: 20_000 });
  for (let k = 0; k < 4 && (await up()) !== mine; k++) await putt(theirs);
  await expect(mine.getByLabel(/hole 1 of 3/)).toHaveAttribute("data-turn", "mine", { timeout: 20_000 });
  const ball = async () => (await balls(mine)).find((b) => b.id === me)!;
  const before = await ball();
  const moves = (await getMatch(id)).moveCount;
  await mine.getByRole("button", { name: "Drop at your checkpoint" }).click();
  await mine.getByRole("alertdialog").getByRole("button", { name: "Drop", exact: true }).click();
  await expect.poll(async () => (await ball()).strokes, { timeout: 15_000 }).toBe(before.strokes + 1);
  await expect
    .poll(async () => Math.hypot((await ball()).x - course.tee.x, (await ball()).y - course.tee.y), { timeout: 15_000 })
    .toBeLessThan(4);
  await handsOver(mine, id, moves);
});

test("a generated course shows its seed, and the same seed plays the same holes", async ({ phones }) => {
  test.setTimeout(120_000);
  const [pa, pb] = await twoPhones(phones);
  await pa.goto("/golf/mode/turns");
  await pa.getByRole("button", { name: "Settings" }).click();
  await expect(pa.getByRole("group", { name: "Items" }).getByRole("button", { name: "Magnet", exact: true })).toBeVisible();
  await expect.poll(() => clippedRings(pa), { message: "the item chips' rings have room inside the settings" }).toEqual([]);
  await pa.getByRole("radiogroup", { name: "Holes" }).getByRole("radio", { name: "3", exact: true }).click();
  await pa.getByRole("textbox", { name: "Seed" }).fill("4242");
  await pa.getByRole("textbox", { name: "Seed" }).press("Enter");
  await pa.getByRole("button", { name: "Open a game" }).click();
  await expect(pa.getByRole("heading", { name: "Waiting for players" })).toBeVisible();
  await expect(pa.getByRole("list", { name: "The holes" }).getByRole("button", { name: /^Hole 1, / })).toBeVisible({ timeout: 60_000 });
  await pb.goto(`/golf/${matchIdOf(pa)}?accept=1`);
  await expect(pb.getByRole("list", { name: "The holes" }).getByRole("button", { name: /^Hole 1, / })).toBeVisible({ timeout: 60_000 });
  await expect(pb.getByText("Seed 4242").first()).toBeVisible();
  await pa.getByRole("button", { name: "Start with 2" }).click();
  await expect(pa.getByLabel(/hole 1 of 3/)).toBeVisible({ timeout: 60_000 });
  await pa.getByRole("button", { name: "Menu" }).click();
  await expect(pa.getByRole("button", { name: "Copy seed 4242" })).toBeVisible();
});

test("a marathon has its own page and settings, and plays in turns", async ({ phones }) => {
  test.setTimeout(180_000);
  const [pa, pb] = await twoPhones(phones);
  await pa.goto("/golf/mode/marathon");
  await pa.getByRole("button", { name: "Settings" }).click();
  await expect(pa.getByRole("radiogroup", { name: "Course" })).toHaveCount(0);
  await expect(pa.getByRole("radiogroup", { name: "Biome" }).getByRole("radio", { name: "Mixed" })).toBeChecked();
  await pa.getByRole("radiogroup", { name: "Rooms" }).getByRole("radio", { name: "6", exact: true }).click();
  await pa.getByRole("textbox", { name: "Seed" }).fill("3");
  await pa.getByRole("textbox", { name: "Seed" }).press("Enter");
  await pa.getByRole("button", { name: "Open a game" }).click();
  await expect(pa.getByRole("heading", { name: "Waiting for players" })).toBeVisible();
  await expect(pa.getByRole("list", { name: "The holes" }).getByRole("button", { name: /^Hole 1, / })).toBeVisible({ timeout: 60_000 });
  await pb.goto(`/golf/${matchIdOf(pa)}?accept=1`);
  await expect(pb.getByText("6 rooms").first()).toBeVisible();
  await pa.getByRole("button", { name: "Start with 2" }).click();
  const course = pa.getByLabel(/hole 1 of 6/);
  await expect(course).toBeVisible({ timeout: 90_000 });
  await expect(course).toHaveAttribute("data-turn", /mine|theirs/);
});

test("the mode page shows the holes the next game will be played on, each drawn once", async ({ phones }) => {
  test.setTimeout(150_000);
  const pa = await phones.open({ player: await createPlayer("Shlok"), push: "on" });
  await pa.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.toDataURL;
    const seen = window as unknown as { __stills: number };
    seen.__stills = 0;
    HTMLCanvasElement.prototype.toDataURL = function (...args) {
      seen.__stills++;
      return real.apply(this, args);
    };
  });
  await pa.goto("/golf/mode/turns");
  const holes = pa.getByRole("list", { name: "The holes" });
  await expect(pa.getByRole("button", { name: /^Seed \d+, roll another$/ })).toBeVisible();
  await expect(holes.getByRole("button", { name: /^Hole 1, / })).toBeVisible({ timeout: 60_000 });
  await expect(holes.getByRole("button", { name: /^Hole \d+, / })).toHaveCount(3, { timeout: 90_000 });
  expect(await pa.evaluate(() => (window as unknown as { __stills: number }).__stills)).toBe(3);
  await pa.getByRole("button", { name: "Settings" }).click();
  await pa.getByRole("radiogroup", { name: "Course" }).getByRole("radio", { name: "Bumper Plains" }).click();
  await expect(holes.getByRole("button", { name: "Hole 1, Hello, par 2" })).toBeVisible();
  await holes.getByRole("button", { name: "Hole 2, Elbow, par 4" }).click();
  await expect(pa.getByRole("dialog", { name: "2. Elbow" })).toBeVisible();
});

test.describe("landscape", () => {
  async function inLandscape(page: Page, path: string) {
    await page.setViewportSize(LANDSCAPE);
    await page.goto("/");
    await simulateSafeAreas(page, SAFE_LANDSCAPE);
    await page.goto(path);
    await expect(page.getByText("Teeing up")).toHaveCount(0, { timeout: COURSE_UP_MS });
    await holdsStill(page);
  }
  async function turnTo(page: Page, to: "portrait" | "landscape") {
    await simulateSafeAreas(page, to === "landscape" ? SAFE_LANDSCAPE : SAFE_PORTRAIT);
    await page.setViewportSize(to === "landscape" ? LANDSCAPE : PORTRAIT);
  }
  async function besideTheRail(page: Page) {
    const back = (await page.getByRole("button", { name: "Back", exact: true }).boundingBox())!;
    const rail = (await page.locator("[data-floating-bar]").boundingBox())!;
    expect(rail.height, "the top bar is a rail down the left").toBeGreaterThan(rail.width);
    expect(back.x).toBeLessThan(LANDSCAPE.width / 4);
    const middle = (rail.x + rail.width + LANDSCAPE.width) / 2;
    await expect
      .poll(async () => Math.abs((await cameraOn(page)).ox - middle), {
        message: "the hole is framed in the middle of the open part, right of the rail",
      })
      .toBeLessThan(2);
    return rail;
  }

  test("a practice hole and its result fit, with the hole framed beside the rail", async ({ phones }) => {
    const player = await createPlayer("Shlok");
    const page = await phones.open({ player, push: "on" });
    await inLandscape(page, "/golf/plains/1");
    await expect(page.getByLabel("Hello, hole 1", { exact: true })).toBeVisible();
    await expectFitsScreen(page);
    const rail = await besideTheRail(page);
    const reset = (await page.getByRole("button", { name: "Start the hole again" }).boundingBox())!;
    expect(reset.x, "the dock sits beside the rail").toBeGreaterThan(rail.x + rail.width);
    const [angle, power] = SOLUTIONS["plains-1"][0];
    await teedUp(page);
    await shoot(page, angle, power);
    const sheet = page.getByRole("dialog", { name: "Hole finished" });
    await expect(sheet.getByRole("heading", { name: "Hole in one" })).toBeVisible({ timeout: 15_000 });
    await holdsStill(page);
    await expectFitsScreen(page);
    const box = (await sheet.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(LANDSCAPE.height);
  });

  test("the open world: items, the whole map, and turning the phone", async ({ phones }) => {
    const player = await createPlayer("Shlok");
    const page = await phones.open({ player, push: "on" });
    await inLandscape(page, "/golf/world");
    await expectFitsScreen(page);
    await besideTheRail(page);
    await page.getByRole("button", { name: "See the whole map" }).click();
    await holdsStill(page);
    await expectFitsScreen(page);
    await page.getByRole("button", { name: "Follow my ball" }).click();
    await turnTo(page, "portrait");
    await expect
      .poll(async () => (await cameraOn(page)).ox, { message: "back to the middle of the screen" })
      .toBeCloseTo(PORTRAIT.width / 2, 0);
    await turnTo(page, "landscape");
    await holdsStill(page);
    await besideTheRail(page);
  });

  test("a generated hole keeps its weather and Drop clear of the rail and the dock", async ({ phones }) => {
    test.setTimeout(150_000);
    const [pa, pb] = await twoPhones(phones);
    const id = await openLobby(pa, "golf", "turns", { Holes: "3", Biome: "Volcano", Seed: "10" });
    await fillLobby(pa, [pb]);
    for (const p of [pa, pb]) await expect(p.getByLabel(/hole 1 of 3/)).toBeVisible({ timeout: 60_000 });
    for (const p of [pa, pb]) await expect(p.getByText("Teeing up")).toHaveCount(0, { timeout: COURSE_UP_MS });
    const mine = (await meOn(pa)) === ((await getMatch(id)).turn as string) ? pa : pb;
    await turnTo(mine, "landscape");
    await holdsStill(mine);
    await expectFitsScreen(mine);
    const rail = (await mine.locator("[data-floating-bar]").boundingBox())!;
    const lava = (await mine.getByRole("img", { name: /^Lava in/ }).boundingBox())!;
    expect(lava.x).toBeGreaterThan(rail.x + rail.width);
  });

  test("a game: the turn in the rail, the menu, and the card", async ({ phones }) => {
    test.setTimeout(120_000);
    const [pa, pb] = await twoPhones(phones);
    await openLobby(pa, "golf", "turns", { Course: "Bumper Plains", Holes: "3" });
    await fillLobby(pa, [pb]);
    await expect(pa.getByLabel(/hole 1 of 3/)).toBeVisible({ timeout: 20_000 });
    await turnTo(pa, "landscape");
    await expect(pa.getByText("Teeing up")).toHaveCount(0, { timeout: COURSE_UP_MS });
    await holdsStill(pa);
    await expectFitsScreen(pa);
    const rail = await besideTheRail(pa);
    const menu = (await pa.getByRole("button", { name: "Menu" }).boundingBox())!;
    expect(menu.y + menu.height, "the menu at the foot of the rail").toBeGreaterThan(rail.y + rail.height - 60);
    await pa.getByRole("button", { name: "Menu" }).click();
    await expect(pa.getByRole("region", { name: "Scorecard" })).toBeVisible();
    await holdsStill(pa);
    await expectFitsScreen(pa);
  });
});
