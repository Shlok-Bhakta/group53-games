import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { setup, signedIn } from "../test.setup";
import { nextClose } from "./market";
import { assetOf, maintenance, PRACTICE, roomFor, ruledOut } from "./rules";
import { placings, timeLeft, type StonksState } from "./state";
import { buyingPower, fill, toCallIn, triggered, type Book } from "./trade";

const ET = (s: string) => new Date(`${s}-04:00`).getTime();
const EST = (s: string) => new Date(`${s}-05:00`).getTime();
const MONDAY = ET("2026-10-19T10:00:00");
const DAY = 86_400_000;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(MONDAY);
});
afterEach(() => vi.useRealTimers());

type T = ReturnType<typeof setup>;
type Settings = Record<string, number>;

const trade = (t: T, symbol: string, price: number, extra = {}) => {
  vi.setSystemTime(Date.now() + 1000);
  const time = Date.now();
  return t.mutation(internal.stonks.ingest, {
    ticks: [{ symbol, price, time, recv: time, source: "yahoo", session: "regular", ...extra }],
  });
};

async function table(names: string[], settings: Settings = {}) {
  const t = setup();
  await trade(t, "NVDA", 200);
  await trade(t, "TSLA", 400);
  const players: Awaited<ReturnType<typeof signedIn>>[] = [];
  for (const n of names) players.push(await signedIn(t, n));
  const open = async (who: typeof players, s: Settings) => {
    const game = await who[0].as.mutation(api.matches.challenge, {
      mode: "stonks:classic",
      opponents: who.slice(1).map((p) => p.userId),
      settings: s,
    });
    for (const p of who.slice(1)) await p.as.mutation(api.matches.join, { id: game });
    await who[0].as.mutation(api.matches.startGame, { id: game });
    return game;
  };
  const game = await open(players, settings);
  return { t, players, game, open };
}

const matchOf = async (t: T, id: Id<"matches">) => (await t.run((ctx) => ctx.db.get(id)))!;
const stateOf = async (t: T, id: Id<"matches">) => (await matchOf(t, id)).state as StonksState;
const pushes = async (t: T, userId: Id<"users">) =>
  (await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect()))
    .filter((f) => f.name.includes("sendToUser"))
    .map((f) => f.args[0] as { userId: string; title: string; body: string; url: string })
    .filter((p) => p.userId === userId);
const jobs = async (t: T, name: string) =>
  (await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect())).filter((f) => f.name.includes(name));

describe("a game's window and its money", () => {
  test("it runs its length, then to the next close, and everyone starts level", async () => {
    const { t, players, game } = await table(["Shlok", "Chris"], { days: 7, cash: 100_000 });
    const { name, endsAt } = await stateOf(t, game);
    expect(endsAt).toBe(ET("2026-10-26T16:00:00"));
    expect(name).toBeTruthy();
    const p = await players[0].as.query(api.stonks.portfolio, { game });
    expect(p).toMatchObject({ name, endsAt, worth: 100_000, start: 100_000, free: 100_000, trading: true });
    expect((await t.query(api.stonks.worthHistory, { game }))[0].worths.map((w) => w.w)).toEqual([100_000, 100_000]);
    expect((await pushes(t, players[1].userId)).at(-1)).toMatchObject({
      title: `${name} is open`,
      body: "$100,000 each. The highest net worth on Mon, Oct 26, 4:00 PM ET wins.",
    });
  });

  test("a close is the next one: over weekends, early closes and holidays", () => {
    expect(nextClose(ET("2026-10-23T17:00:00"))).toBe(ET("2026-10-26T16:00:00"));
    expect(nextClose(EST("2026-11-26T12:00:00"))).toBe(EST("2026-11-27T13:00:00"));
  });

  test("two games and practice keep separate books, and only a game's players can trade in it", async () => {
    const { t, players, game, open } = await table(["Shlok", "Chris", "Sam"]);
    const [shlok, chris, sam] = players;
    const other = await open([shlok, chris], { cash: 1000 });
    expect((await stateOf(t, other)).name).not.toBe((await stateOf(t, game)).name);
    await shlok.as.mutation(api.stonks.order, { game, symbol: "NVDA", side: "buy", dollars: 4000 });
    await shlok.as.mutation(api.stonks.order, { game: other, symbol: "NVDA", side: "buy", dollars: 500 });
    await shlok.as.mutation(api.stonks.order, { symbol: "NVDA", side: "buy", dollars: 1000 });
    await expect(sam.as.mutation(api.stonks.order, { game: other, symbol: "NVDA", side: "buy", dollars: 1 })).rejects.toThrow(
      "You're not playing in this game.",
    );
    await trade(t, "NVDA", 200);
    const cash = async (g?: Id<"matches">) => (await shlok.as.query(api.stonks.portfolio, { game: g }))!.cash;
    expect([await cash(game), await cash(other), await cash()]).toEqual([6000, 500, 9000]);
    expect(await sam.as.query(api.stonks.portfolio, { game: other })).toBeNull();
    expect((await sam.as.query(api.stonks.crew, { game: other })).map((c) => c.name).sort()).toEqual(["Chris", "Shlok"]);
    expect(await sam.as.query(api.stonks.trades, {})).toHaveLength(1);
    expect((await sam.as.query(api.stonks.holders, { symbol: "NVDA", game }))[0].value).toBe(4000);
    const books = await shlok.as.query(api.stonks.books, {});
    expect(books.map((b) => b.free)).toEqual([6000, 500, 9000]);
    expect(books.at(-1)?.game).toBeNull();
  });
});

describe("the closing bell", () => {
  test("settles at the close, not what's trading after it, ranks everyone and stops streaming what they held", async () => {
    const { t, players, game } = await table(["Shlok", "Chris", "Sam"], { days: 1 });
    const [shlok, chris] = players;
    await shlok.as.mutation(api.stonks.order, { game, symbol: "NVDA", side: "buy", dollars: 5000 });
    await chris.as.mutation(api.stonks.order, { game, symbol: "NVDA", side: "short", dollars: 5000 });
    await trade(t, "NVDA", 200);
    const { endsAt } = await stateOf(t, game);
    vi.setSystemTime(endsAt - 5000);
    await trade(t, "NVDA", 220);
    await shlok.as.mutation(api.stonks.order, { game, symbol: "TSLA", side: "buy", dollars: 100 });
    vi.setSystemTime(endsAt + 60_000);
    await expect(shlok.as.mutation(api.stonks.order, { game, symbol: "NVDA", side: "sell" })).rejects.toThrow("The closing bell has rung");
    await trade(t, "TSLA", 400);
    await trade(t, "NVDA", 150, { session: "post" });
    expect(await t.query(api.stonks.watchlist, {})).toContain("NVDA");
    await t.mutation(internal.stonks.closingBell, { id: game });
    const over = await matchOf(t, game);
    expect(over.status).toBe("finished");
    expect(over.result).toMatchObject({ reason: "bell", winners: [shlok.userId] });
    expect(over.result!.standings).toEqual([[shlok.userId], [players[2].userId], [chris.userId]]);
    expect((over.state as StonksState).final.map((f) => f.worth)).toEqual(
      over.players.map((p) => ({ [shlok.userId]: 10_500, [chris.userId]: 9_500 })[p.userId] ?? 10_000),
    );
    expect(await t.query(api.stonks.watchlist, {})).toEqual(["^GSPC"]);
    expect(await t.run((ctx) => ctx.db.query("stockAccounts").collect())).toEqual([]);
    const mine = await chris.as.query(api.stonks.portfolio, { game });
    expect(mine).toMatchObject({ worth: 9500, trading: false, waiting: [], positions: [{ symbol: "NVDA", price: 220, shares: -25 }] });
    expect(await chris.as.query(api.stonks.player, { userId: shlok.userId, game })).toMatchObject({ worth: 10_500, place: 1, of: 3 });
    expect((await t.query(api.stonks.worthHistory, { game })).at(-1)!.t).toBe(endsAt);
    await t.mutation(internal.stonks.closingBell, { id: game });
    expect((await matchOf(t, game)).ratingChanges).toEqual(over.ratingChanges);
  });

  test("cashing out leaves you last, and the last one standing wins", async () => {
    const { t, players, game } = await table(["Shlok", "Chris", "Sam"]);
    const [shlok, chris, sam] = players;
    await sam.as.mutation(api.stonks.order, { game, symbol: "NVDA", side: "buy", dollars: 5000 });
    await trade(t, "NVDA", 200);
    await trade(t, "NVDA", 300);
    await sam.as.mutation(api.matches.resign, { id: game });
    await expect(sam.as.mutation(api.stonks.order, { game, symbol: "TSLA", side: "buy", dollars: 10 })).rejects.toThrow("You've left");
    expect((await shlok.as.query(api.stonks.crew, { game })).at(-1)).toMatchObject({ name: "Sam", worth: 12_500, out: true });
    expect((await pushes(t, chris.userId)).at(-1)).toMatchObject({ title: "Sam cashed out" });
    await chris.as.mutation(api.matches.resign, { id: game });
    expect((await matchOf(t, game)).result).toMatchObject({
      reason: "last_player",
      standings: [[shlok.userId], [chris.userId], [sam.userId]],
    });
  });

  test("level at the bell is a shared place, and whoever left first is last", () => {
    const f = (u: string, worth: number) => ({ u, worth, cash: worth, positions: [] });
    expect(placings({ out: ["d", "c"], final: [f("d", 99), f("c", 50), f("a", 10.001), f("b", 10)] })).toEqual([["a", "b"], ["c"], ["d"]]);
  });

  test("a recap after every close but the last, and a warning an hour before", async () => {
    const { t, players, game } = await table(["Shlok", "Chris"], { days: 1 });
    const [shlok, chris] = players;
    const { name, endsAt } = await stateOf(t, game);
    expect((await jobs(t, "recap")).map((j) => j.scheduledTime)).toEqual([ET("2026-10-19T16:10:00")]);
    expect((await jobs(t, "lastCall")).map((j) => j.scheduledTime)).toEqual([endsAt - 3600_000]);
    await shlok.as.mutation(api.stonks.order, { game, symbol: "NVDA", side: "buy", dollars: 5000 });
    await trade(t, "NVDA", 200);
    await trade(t, "NVDA", 220);
    vi.setSystemTime(ET("2026-10-19T16:10:00"));
    await t.mutation(internal.stonks.recap, { id: game });
    expect((await pushes(t, shlok.userId)).at(-1)).toMatchObject({
      title: `${name}: You're leading`,
      body: "$10,500.00, up 5.0% today. Chris is $500.00 behind.",
      url: `/stonks/${game}`,
    });
    expect((await pushes(t, chris.userId)).at(-1)!.body).toBe("$10,000.00, up 0.0% today. Shlok is $500.00 ahead.");
    expect(await jobs(t, "recap"), "the last day has the result instead").toHaveLength(1);
  });
});

describe("the rules a game can have", () => {
  test("no shorts, a cap on one stock, no penny stocks and no crypto", async () => {
    const { t, players, game } = await table(["Shlok", "Chris"], { shorts: 0, cap: 25, minPrice: 5, kinds: 0b111011 });
    const [{ as }] = players;
    const order = (symbol: string, side: "buy" | "short", dollars: number) =>
      as.mutation(api.stonks.order, { game, symbol, side, dollars });
    await trade(t, "PNNY", 2);
    await t.mutation(internal.stonks.snapshot, {
      rows: [{ symbol: "BTC-USD", price: 80_000, time: Date.now(), type: "CRYPTOCURRENCY", currency: "USD" }],
    });
    await expect(order("NVDA", "short", 100)).rejects.toThrow("No shorting in this game.");
    await expect(order("PNNY", "buy", 100)).rejects.toThrow("Nothing under $5 in this game.");
    await expect(order("BTC-USD", "buy", 100)).rejects.toThrow("No crypto in this game.");
    await expect(order("NVDA", "buy", 2600)).rejects.toThrow("You can put $2,500.00 more in NVDA.");
    await order("NVDA", "buy", 2000);
    await expect(order("NVDA", "buy", 600)).rejects.toThrow("You can put $500.00 more in NVDA.");
    await trade(t, "NVDA", 200);
    await order("NVDA", "buy", 500);
    await trade(t, "NVDA", 200);
    expect((await as.query(api.stonks.portfolio, { game }))?.positions[0].value).toBe(2500);
  });

  test("after hours fills only where the game allows it", async () => {
    const { t, players, game, open } = await table(["Shlok", "Chris"], { extended: 1 });
    const [{ as }] = players;
    const strict = await open(players, {});
    vi.setSystemTime(ET("2026-10-19T17:00:00"));
    for (const g of [game, strict]) await as.mutation(api.stonks.order, { game: g, symbol: "NVDA", side: "buy", dollars: 1000 });
    await trade(t, "NVDA", 250, { session: "post" });
    expect((await as.query(api.stonks.portfolio, { game }))?.positions[0]).toMatchObject({ shares: 4 });
    expect((await as.query(api.stonks.portfolio, { game: strict }))?.waiting).toHaveLength(1);
  });

  test("fees come off both ways", async () => {
    const { t, players, game } = await table(["Shlok", "Chris"], { fee: 100 });
    const [{ as }] = players;
    const free = (await as.query(api.stonks.portfolio, { game }))!.free;
    expect(free).toBeCloseTo(10_000 / 1.01);
    await as.mutation(api.stonks.order, { game, symbol: "NVDA", side: "buy", dollars: free });
    await trade(t, "NVDA", 200);
    expect((await as.query(api.stonks.portfolio, { game }))!.cash).toBeCloseTo(0);
    await as.mutation(api.stonks.order, { game, symbol: "NVDA", side: "sell" });
    await trade(t, "NVDA", 200);
    expect((await as.query(api.stonks.portfolio, { game }))!.worth).toBeCloseTo((10_000 / 1.01) * 0.99);
  });

  test("a secret game shows everyone's worth and nobody's trades until it ends", async () => {
    const { t, players, game } = await table(["Shlok", "Chris"], { secret: 1 });
    const [shlok, chris] = players;
    await shlok.as.mutation(api.stonks.order, { game, symbol: "NVDA", side: "buy", dollars: 5000 });
    await trade(t, "NVDA", 200);
    await trade(t, "NVDA", 220);
    await shlok.as.mutation(api.stonks.order, { game, symbol: "TSLA", side: "buy", dollars: 100 });
    const seen = async (p: typeof chris) => ({
      trades: (await p.as.query(api.stonks.trades, { game })).length,
      holders: (await p.as.query(api.stonks.holders, { game, symbol: "NVDA" })).length,
      crew: (await p.as.query(api.stonks.crew, { game })).find((c) => c.name === "Shlok")!.positions,
    });
    expect(await seen(chris)).toEqual({ trades: 0, holders: 0, crew: null });
    expect(await seen(shlok)).toEqual({ trades: 1, holders: 1, crew: 1 });
    expect(await chris.as.query(api.stonks.player, { userId: shlok.userId, game })).toMatchObject({
      secret: true,
      worth: 10_500,
      positions: [],
      waiting: [],
      history: [],
      record: { trades: 0 },
    });
    const raw = JSON.stringify(await chris.as.query(api.matches.get, { id: game }));
    expect(raw).not.toContain("NVDA");
    vi.setSystemTime((await stateOf(t, game)).endsAt + 1000);
    await t.mutation(internal.stonks.closingBell, { id: game });
    expect(await chris.as.query(api.stonks.player, { userId: shlok.userId, game })).toMatchObject({
      secret: false,
      positions: [{ symbol: "NVDA" }],
      record: { trades: 1 },
    });
  });

  test("borrowing buys more than you have, until the broker calls it in, biggest position first", async () => {
    const { t, players, game } = await table(["Shlok", "Chris"], { leverage: 5 });
    const [{ as, userId }] = players;
    await as.mutation(api.stonks.order, { game, symbol: "NVDA", side: "buy", dollars: 30_000 });
    await as.mutation(api.stonks.order, { game, symbol: "TSLA", side: "buy", dollars: 20_000 });
    await trade(t, "NVDA", 200);
    await trade(t, "TSLA", 400);
    expect(await as.query(api.stonks.portfolio, { game })).toMatchObject({ cash: -40_000, worth: 10_000, free: 0 });
    await t.mutation(internal.stonks.callInLoans, {});
    expect((await as.query(api.stonks.portfolio, { game }))?.waiting).toEqual([]);
    await trade(t, "NVDA", 160);
    await as.mutation(api.stonks.order, { game, symbol: "TSLA", side: "sell", trigger: 900 });
    await t.mutation(internal.stonks.callInLoans, {});
    await t.mutation(internal.stonks.callInLoans, {});
    const [called, ...rest] = (await as.query(api.stonks.portfolio, { game }))!.waiting;
    expect(rest).toEqual([]);
    expect(called).toMatchObject({ symbol: "NVDA", side: "sell", forced: true });
    await expect(as.mutation(api.stonks.cancelOrder, { id: called.id })).rejects.toThrow("Your broker isn't asking.");
    expect((await pushes(t, userId)).at(-1)!.body).toBe("Your broker is selling your NVDA.");
    await trade(t, "NVDA", 160);
    expect(await as.query(api.stonks.portfolio, { game })).toMatchObject({ cash: -16_000, positions: [{ symbol: "TSLA" }] });
    await t.mutation(internal.stonks.callInLoans, {});
    expect((await as.query(api.stonks.portfolio, { game }))?.waiting, "what's left is covered").toEqual([]);
  });
});

describe("orders at a price", () => {
  test("wait for the price, either side of the market, without streaming every trade", async () => {
    const { t, players, game } = await table(["Shlok", "Chris"]);
    const [{ as }] = players;
    await as.mutation(api.stonks.order, { game, symbol: "NVDA", side: "buy", dollars: 1000, trigger: 180 });
    expect(await t.query(api.stonks.hot, {})).toEqual([]);
    expect(await t.query(api.stonks.watchlist, {})).toContain("NVDA");
    await trade(t, "NVDA", 190);
    expect((await as.query(api.stonks.portfolio, { game }))?.waiting[0]).toMatchObject({ trigger: 180, above: false });
    await trade(t, "NVDA", 175);
    expect((await as.query(api.stonks.portfolio, { game }))?.positions[0]).toMatchObject({ avg: 175 });
    await as.mutation(api.stonks.order, { game, symbol: "NVDA", side: "sell", trigger: 210 });
    await as.mutation(api.stonks.order, { game, symbol: "NVDA", side: "sell", trigger: 150 });
    await trade(t, "NVDA", 200);
    expect((await as.query(api.stonks.portfolio, { game }))?.waiting).toHaveLength(2);
    await trade(t, "NVDA", 140);
    const p = await as.query(api.stonks.portfolio, { game });
    expect(p).toMatchObject({ positions: [], waiting: [] });
    expect(p!.worth).toBeCloseTo(9000 + (1000 / 175) * 140);
    const orders = await t.run((ctx) => ctx.db.query("stockOrders").collect());
    expect(orders.map((o) => o.status).sort(), "the other side of the bracket goes quietly").toEqual(["cancelled", "filled", "filled"]);
  });
});

describe("the pure rules", () => {
  test("what something is, by Yahoo's type or its symbol", () => {
    expect(assetOf({ symbol: "NVDA" })).toBe("stocks");
    expect(assetOf({ symbol: "BTC-USD" })).toBe("crypto");
    expect(assetOf({ symbol: "ES=F" })).toBe("futures");
    expect(assetOf({ symbol: "EURUSD=X" })).toBe("currencies");
    expect(assetOf({ symbol: "^GSPC" })).toBe("funds");
    expect(assetOf({ symbol: "7203.T", type: "EQUITY", currency: "JPY" })).toBe("abroad");
  });
  test("closing is always allowed, whatever the rules", () => {
    const none = { ...PRACTICE, assets: [], shorts: false, minPrice: 10 };
    expect(ruledOut(none, "sell", { symbol: "NVDA", price: 1 })).toBeNull();
    expect(ruledOut(none, "cover", { symbol: "NVDA", price: 1 })).toBeNull();
    expect(ruledOut(none, "buy", { symbol: "NVDA" })).toBe("No stocks in this game.");
  });
  test("leverage, room and maintenance", () => {
    const at = (p: number) => () => p;
    const book: Book = { cash: -10_000, positions: [{ symbol: "A", shares: 100, avg: 200 }] };
    expect(buyingPower(book, at(200), 2)).toBe(0);
    expect(buyingPower(book, at(300), 2)).toBe(10_000);
    expect(roomFor({ ...PRACTICE, cap: 0.5 }, 10_000, -2000)).toBe(3000);
    expect(roomFor(PRACTICE, 10_000, 5000)).toBe(Infinity);
    expect([1, 2, 5, 10].map(maintenance)).toEqual([0.25, 0.25, 0.1, 0.05]);
    expect(toCallIn(book, at(134), maintenance(2))).toBeNull();
    expect(toCallIn(book, at(133), maintenance(2))?.symbol).toBe("A");
    expect(toCallIn({ cash: 0, positions: [{ symbol: "A", shares: 1, avg: 100 }] }, at(1), 0.25), "no loan, no call").toBeNull();
    expect(fill(book, { side: "buy", symbol: "A", dollars: 50 }, 200, 100, { room: 0 })).toEqual({
      refused: "That's as much of it as this game allows.",
    });
    expect([triggered({}, 5), triggered({ trigger: 4, above: true }, 5), triggered({ trigger: 4, above: false }, 5)]).toEqual([
      true,
      true,
      false,
    ]);
  });
  test("time left", () => {
    expect(timeLeft(MONDAY + 3 * DAY, MONDAY)).toBe("3 days left");
    expect(timeLeft(MONDAY + DAY, MONDAY)).toBe("1 day left");
    expect(timeLeft(MONDAY + 5 * 3600_000, MONDAY)).toBe("5h left");
    expect(timeLeft(MONDAY + 90_000, MONDAY)).toBe("2m left");
    expect(timeLeft(MONDAY, MONDAY)).toBe("Closing");
  });
});
