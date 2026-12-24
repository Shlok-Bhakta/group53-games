import { ConvexHttpClient } from "convex/browser";
import { anyApi } from "convex/server";
import { admin, backend, createPlayer, expect, readyForShot, test } from "./fixtures";

test.skip(!process.env.SCREENS, "Set SCREENS=1 to capture review screenshots");

const STOCKS: Record<string, number> = { NVDA: 200, AAPL: 270, TSLA: 400 };

test("stonks game screens", async ({ phones }) => {
  test.setTimeout(180_000);
  const a = admin();
  await a.mutation(anyApi.stonks.holdings, {
    asOf: "2026-10-29",
    holdings: Object.entries(STOCKS).map(([symbol, base], i) => ({ symbol, name: symbol, weight: 8 - i, base })),
    indexBase: 6000,
  });
  const prices: Record<string, number> = { ...STOCKS, "^GSPC": 6000 };
  const tick = () => {
    const time = Date.now() + 1000;
    const ticks = Object.entries(prices).map(([symbol, price]) => ({
      symbol,
      price: +price.toFixed(2),
      time,
      recv: time,
      source: "yahoo",
      session: "regular",
    }));
    return a.mutation(anyApi.stonks.ingest, { ticks });
  };
  await tick();
  const crew = await Promise.all(["Shlok", "Chris", "Sam", "Alex"].map((name) => createPlayer(name)));
  const clients = crew.map((p) => {
    const c = new ConvexHttpClient(backend().url);
    c.setAuth(p.token);
    return c;
  });
  const id: string = await clients[0].mutation(anyApi.matches.challenge, {
    mode: "stonks:classic",
    opponents: crew.slice(1).map((p) => p.userId),
    settings: { leverage: 2, cap: 50, fee: 10, shorts: 0 },
  });
  const page = await phones.open({ player: crew[0], push: "on" });
  const shot = async (name: string, fullPage = false) => {
    for (const scheme of ["dark", "light"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await readyForShot(page);
      await page.screenshot({ path: `e2e/.state/screens/${scheme}-stonks-game-${name}.png`, fullPage, animations: "allow" });
    }
  };
  await page.goto("/stonks?settings");
  await shot("page", true);
  await clients[1].mutation(anyApi.matches.join, { id });
  await page.goto(`/stonks/${id}`);
  await expect(page.getByRole("button", { name: /^Start/ })).toBeVisible();
  await shot("lobby", true);
  for (const c of clients.slice(2)) await c.mutation(anyApi.matches.join, { id });
  await clients[0].mutation(anyApi.matches.startGame, { id });
  for (const [i, symbol, dollars] of [
    [0, "NVDA", 5000],
    [0, "TSLA", 3000],
    [1, "TSLA", 5000],
    [2, "AAPL", 4000],
  ] as const)
    await clients[i].mutation(anyApi.stonks.order, { game: id, symbol, side: "buy", dollars });
  await tick();
  for (let i = 0; i < 20; i++) {
    prices.NVDA *= 1.01 + 0.02 * Math.sin(i);
    prices.TSLA *= 0.995 + 0.02 * Math.sin(i / 2);
    prices.AAPL *= 1 + 0.01 * Math.cos(i);
    await tick();
    await a.mutation(anyApi.stonks.recordWorth, {});
  }
  await clients[0].mutation(anyApi.stonks.order, { game: id, symbol: "TSLA", side: "sell", trigger: +(prices.TSLA * 0.9).toFixed(2) });
  await expect(page.getByRole("region", { name: "Your positions" })).toBeVisible();
  await shot("board");
  await page.getByRole("button", { name: "Menu" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await shot("menu");
  await page.goto(`/stonks/${id}/AAPL`);
  await expect(page.getByRole("button", { name: "Buy", exact: true })).toBeVisible();
  await shot("stock");
  await page.getByRole("button", { name: /^Trading in/ }).click();
  await expect(page.getByRole("dialog", { name: "Trade in" })).toBeVisible();
  await shot("switch");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Buy", exact: true }).click();
  await page.getByRole("dialog").getByRole("radio", { name: "At a price" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "−5%" }).click();
  await shot("sheet");
  await page.goto("/");
  await expect(page.getByRole("region", { name: "Running" })).toBeVisible();
  await shot("home");
  await a.mutation(anyApi.stonks.closingBell, { id });
  await page.goto(`/stonks/${id}`);
  await expect(page.getByRole("region", { name: "Result" })).toBeVisible();
  await shot("over", true);
});
