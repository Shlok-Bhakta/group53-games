import { getAuthUserId } from "@convex-dev/auth/server";
import { isPlayer, requireUser, seated, SEAT_COLORS } from "./lib/seats";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { mutation } from "./lib/refusals";
import type { Doc, Id } from "./_generated/dataModel";
import { notify, notifyMatch } from "./notify";
import { earsOf } from "./ears";
import { card } from "./profiles";
import type { GameHooks } from "./games";
import { displayName } from "./lib/people";
import { startPushes } from "./lib/turns";
import { finishBySeats, ordinal } from "./matches";
import { gameOf, isMode, settingsOf } from "./modes";
import {
  buyingPower,
  fill,
  fxPair,
  MIN_ORDER,
  netWorth,
  opens,
  refusal,
  toCallIn,
  toUsd,
  triggered,
  type Ask,
  type Book,
  type Side,
} from "./stonks/trade";
import { contribution, downsample, liveWeight, minuteOf, withMinute, type Point } from "./stonks/board";
import { INDEX, marketOf, nextClose, RANGES, sessionDay } from "./stonks/market";
import { newsItem, statsValidator } from "./stonks/profile";
import { nameFor } from "./stonks/names";
import { maintenance, PRACTICE, roomFor, ruledOut, rulesFrom, type Rules } from "./stonks/rules";
import { placings, type Final, type FinalPosition, type StonksState } from "./stonks/state";

const BOARD_ROWS = 20;

const quoteOf = (ctx: QueryCtx, symbol: string) =>
  ctx.db
    .query("stockQuotes")
    .withIndex("by_symbol", (q) => q.eq("symbol", symbol))
    .unique();
const seriesOf = (ctx: QueryCtx, symbol: string, range: string) =>
  ctx.db
    .query("stockSeries")
    .withIndex("by_symbol_range", (q) => q.eq("symbol", symbol).eq("range", range))
    .unique();
const profileOf = (ctx: QueryCtx, symbol: string) =>
  ctx.db
    .query("stockProfiles")
    .withIndex("by_symbol", (q) => q.eq("symbol", symbol))
    .unique();
const indexDoc = (ctx: QueryCtx) =>
  ctx.db
    .query("stockIndex")
    .withIndex("by_key", (q) => q.eq("key", "spx"))
    .unique();

const STREAMED_TOP = 25;

export const watchlist = query({
  args: {},
  handler: async (ctx) => {
    const { core, seen } = await watched(ctx);
    const symbols = [...new Set([...core, ...seen])];
    const pairs: string[] = [];
    for (const s of symbols) {
      const pair = fxPair((await quoteOf(ctx, s))?.currency);
      if (pair) pairs.push(pair);
    }
    return [...new Set([...symbols, ...pairs])];
  },
});

export const deepWatch = query({
  args: {},
  handler: async (ctx) => (await watched(ctx)).deep,
});

async function watched(ctx: QueryCtx) {
  const idx = await indexDoc(ctx);
  const held = (await ctx.db.query("stockPositions").collect()).map((p) => p.symbol);
  const waiting = (
    await ctx.db
      .query("stockOrders")
      .withIndex("by_status_filled", (q) => q.eq("status", "waiting"))
      .collect()
  ).map((o) => o.symbol);
  const views = await ctx.db.query("stockViews").collect();
  const core = [INDEX, ...(idx?.holdings.slice(0, STREAMED_TOP).map((h) => h.symbol) ?? []), ...held, ...waiting];
  return {
    core,
    seen: views.map((v) => v.symbol),
    deep: [...new Set([...core, ...views.filter((v) => v.level === "open").map((v) => v.symbol)])],
  };
}

export const freshness = query({
  args: {},
  handler: async (ctx) => {
    const series = await ctx.db.query("stockSeries").collect();
    const hours = await ctx.db.query("stockDayHours").collect();
    const profiles = await ctx.db.query("stockProfiles").collect();
    return [
      ...series.filter((s) => s.range !== "1D").map((s) => ({ symbol: s.symbol, kind: s.range, at: s.at })),
      ...hours.map((h) => ({ symbol: h.symbol, kind: "1D", at: h.at })),
      ...profiles.flatMap((p) => [
        ...(p.statsAt ? [{ symbol: p.symbol, kind: "stats", at: p.statsAt }] : []),
        ...(p.newsAt ? [{ symbol: p.symbol, kind: "news", at: p.newsAt }] : []),
      ]),
    ];
  },
});

const view = (q: Doc<"stockQuotes">) => ({
  symbol: q.symbol,
  name: q.name,
  price: q.price,
  prevClose: q.prevClose,
  regularPrice: q.regularPrice,
  time: q.time,
  recv: q.recv,
  source: q.source,
  session: q.session,
  dayHigh: q.dayHigh,
  dayLow: q.dayLow,
  volume: q.volume,
  yearHigh: q.yearHigh,
  yearLow: q.yearLow,
  currency: q.currency,
  type: q.type,
  exchange: q.exchange,
  state: q.state,
  hint: q.hint,
  periodOpen: q.periodOpen,
  periodClose: q.periodClose,
});
export type QuoteView = ReturnType<typeof view>;

async function ranked(ctx: QueryCtx) {
  const idx = await indexDoc(ctx);
  const index = await quoteOf(ctx, INDEX);
  const rows = (
    await Promise.all(
      (idx?.holdings ?? []).map(async (h) => {
        const q = await quoteOf(ctx, h.symbol);
        if (!q) return null;
        const stats = (await profileOf(ctx, h.symbol))?.stats;
        const before = q.prevClose ? liveWeight(h.weight, q.prevClose, h.base, index?.prevClose, idx?.indexBase) : h.weight;
        return {
          ...view(q),
          name: q.name ?? h.name,
          weight: liveWeight(h.weight, q.price, h.base, index?.price, idx?.indexBase),
          before,
          points: contribution(h.weight, q.price, q.prevClose, h.base, index?.prevClose, idx?.indexBase),
          relVolume: q.volume && stats?.avgVolume ? q.volume / stats.avgVolume : undefined,
          earnings: stats?.earnings,
        };
      }),
    )
  ).filter((r) => r !== null);
  const baseRank = new Map([...rows].sort((a, b) => b.before - a.before).map((r, i) => [r.symbol, i + 1]));
  rows.sort((a, b) => b.weight - a.weight);
  return { idx, index, rows: rows.map((r, i) => ({ ...r, rank: i + 1, baseRank: baseRank.get(r.symbol)! })) };
}

export const board = query({
  args: {},
  handler: async (ctx) => {
    const { idx, index, rows } = await ranked(ctx);
    const shown = rows.slice(0, BOARD_ROWS);
    const feeds = await ctx.db.query("stockFeeds").collect();
    const moved = (r: (typeof rows)[number]) => (r.prevClose ? r.price - r.prevClose : 0);
    return {
      asOf: idx?.asOf ?? null,
      index: index ? view(index) : null,
      rows: shown,
      up: shown.filter((r) => moved(r) > 0).length,
      down: shown.filter((r) => moved(r) < 0).length,
      share: shown.reduce((n, r) => n + r.weight, 0),
      movers: [...rows]
        .filter((r) => r.points !== 0)
        .sort((a, b) => Math.abs(b.points) - Math.abs(a.points))
        .slice(0, 6)
        .map((r) => ({ symbol: r.symbol, points: r.points })),
      feeds: feeds.map((f) => ({ source: f.source, state: f.state, detail: f.detail, at: f.at })),
    };
  },
});

export const sparks = query({
  args: {},
  handler: async (ctx) => {
    const idx = await indexDoc(ctx);
    const symbols = [INDEX, ...(idx?.holdings.map((h) => h.symbol) ?? [])];
    const out: Record<string, Point[]> = {};
    for (const s of symbols) out[s] = downsample(pointsOf(await hoursOf(ctx, s)), 48);
    return out;
  },
});

export const chart = query({
  args: { symbol: v.string(), range: v.string() },
  handler: async (ctx, { symbol, range }) => {
    if (range === "1D") {
      const hours = await hoursOf(ctx, symbol);
      return { points: pointsOf(hours), at: hours.length ? Math.max(...hours.map((h) => h.at)) : null };
    }
    const s = await seriesOf(ctx, symbol, range);
    return { points: (s?.points ?? []) as Point[], at: s?.at ?? null };
  },
});

export const profile = query({
  args: { symbol: v.string() },
  handler: async (ctx, { symbol }) => {
    const p = await profileOf(ctx, symbol);
    return { stats: p?.stats ?? null, news: p?.news ?? [], at: p?.at ?? null };
  },
});

export const quote = query({
  args: { symbol: v.string() },
  handler: async (ctx, { symbol }) => {
    const q = await quoteOf(ctx, symbol);
    if (!q) return null;
    const member = (await indexDoc(ctx))?.holdings.some((h) => h.symbol === symbol);
    const row = member ? (await ranked(ctx)).rows.find((r) => r.symbol === symbol) : undefined;
    return {
      ...view(q),
      name: row?.name ?? q.name,
      weight: row?.weight,
      rank: row?.rank,
      baseRank: row?.baseRank,
      points: row?.points,
      rate: await usdRate(ctx, q.currency),
    };
  },
});

const tick = v.object({
  symbol: v.string(),
  price: v.number(),
  time: v.number(),
  recv: v.number(),
  source: v.string(),
  session: v.optional(v.string()),
  dayHigh: v.optional(v.number()),
  dayLow: v.optional(v.number()),
  volume: v.optional(v.number()),
});
const feed = v.object({ source: v.string(), state: v.string(), detail: v.optional(v.string()) });

// platform: Convex keeps the old version of every row it rewrites until retention deletes it, so a refresh that brings nothing new must write nothing.
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

async function setSeries(ctx: MutationCtx, symbol: string, range: string, points: Point[]) {
  const row = await seriesOf(ctx, symbol, range);
  if (row && same(row.points, points)) return;
  if (row) await ctx.db.patch(row._id, { points, at: Date.now() });
  else await ctx.db.insert("stockSeries", { symbol, range, points, at: Date.now() });
}

const HOUR = 3600_000;
const hoursOf = (ctx: QueryCtx, symbol: string) =>
  ctx.db
    .query("stockDayHours")
    .withIndex("by_symbol_hour", (q) => q.eq("symbol", symbol))
    .collect();
const pointsOf = (hours: Doc<"stockDayHours">[]) => hours.flatMap((h) => h.points as Point[]);

async function setDay(ctx: MutationCtx, symbol: string, points: Point[]) {
  const next = new Map<number, Point[]>();
  for (const p of points) {
    const hour = Math.floor(p[0] / HOUR) * HOUR;
    next.set(hour, [...(next.get(hour) ?? []), p]);
  }
  for (const row of await hoursOf(ctx, symbol)) {
    const pts = next.get(row.hour);
    next.delete(row.hour);
    if (!pts) await ctx.db.delete(row._id);
    else if (!same(row.points, pts)) await ctx.db.patch(row._id, { points: pts, at: Date.now() });
  }
  for (const [hour, pts] of next) await ctx.db.insert("stockDayHours", { symbol, hour, points: pts, at: Date.now() });
  const old = await seriesOf(ctx, symbol, "1D");
  if (old) await ctx.db.delete(old._id);
}

async function addMinute(ctx: MutationCtx, symbol: string, minute: number, close: number) {
  const hour = Math.floor(minute / HOUR) * HOUR;
  const row = await ctx.db
    .query("stockDayHours")
    .withIndex("by_symbol_hour", (q) => q.eq("symbol", symbol).eq("hour", hour))
    .unique();
  if (row) await ctx.db.patch(row._id, { points: withMinute(row.points as Point[], minute, close), at: Date.now() });
  else await ctx.db.insert("stockDayHours", { symbol, hour, points: [[minute, close]], at: Date.now() });
}

export const ingest = internalMutation({
  args: { ticks: v.array(tick), feeds: v.optional(v.array(feed)) },
  handler: async (ctx, { ticks, feeds }) => {
    for (const t of ticks) {
      const q = await quoteOf(ctx, t.symbol);
      const olderThanWhatWeHave = q && t.time < q.time;
      if (olderThanWhatWeHave) continue;
      const minute = minuteOf(t.time);
      const regular = t.session === undefined || t.session === "regular";
      let prevClose = q?.prevClose;
      if (q && q.minute !== undefined && q.minuteClose !== undefined && minute > q.minute) {
        const latest = await ctx.db
          .query("stockDayHours")
          .withIndex("by_symbol_hour", (x) => x.eq("symbol", t.symbol))
          .order("desc")
          .first();
        const last = latest?.points.at(-1) as Point | undefined;
        if (minute - q.minute > OVERNIGHT_GAP) {
          await setDay(ctx, t.symbol, []);
          if (q.regularPrice !== undefined) prevClose = q.regularPrice;
        } else if (!last || (q.minute >= last[0] && q.minute - last[0] < OVERNIGHT_GAP))
          await addMinute(ctx, t.symbol, q.minute, q.minuteClose);
      }
      const row = { ...t, minute, minuteClose: t.price, prevClose, ...(regular ? { regularPrice: t.price } : {}) };
      if (q) await ctx.db.patch(q._id, row);
      else await ctx.db.insert("stockQuotes", row);
      await fillWaiting(ctx, t.symbol, t.price, t.time, regular);
    }
    for (const f of feeds ?? []) {
      const row = await ctx.db
        .query("stockFeeds")
        .withIndex("by_source", (q) => q.eq("source", f.source))
        .unique();
      if (row) {
        if (row.state !== f.state || row.detail !== f.detail) await ctx.db.patch(row._id, { ...f, at: Date.now() });
      } else await ctx.db.insert("stockFeeds", { ...f, at: Date.now() });
    }
  },
});
const OVERNIGHT_GAP = 4 * 3600_000;

export const series = internalMutation({
  args: {
    symbol: v.string(),
    range: v.string(),
    points: v.array(v.array(v.number())),
    prevClose: v.optional(v.number()),
    name: v.optional(v.string()),
    dayHigh: v.optional(v.number()),
    dayLow: v.optional(v.number()),
    volume: v.optional(v.number()),
    yearHigh: v.optional(v.number()),
    yearLow: v.optional(v.number()),
    currency: v.optional(v.string()),
    type: v.optional(v.string()),
    exchange: v.optional(v.string()),
    hint: v.optional(v.number()),
    periodOpen: v.optional(v.number()),
    periodClose: v.optional(v.number()),
  },
  handler: async (ctx, { symbol, range, points, ...stats }) => {
    if (!(RANGES as readonly string[]).includes(range)) throw new Error(`unknown range ${range}`);
    if (range === "1D") await setDay(ctx, symbol, points as Point[]);
    else await setSeries(ctx, symbol, range, points as Point[]);
    const patch: Partial<Doc<"stockQuotes">> = Object.fromEntries(Object.entries(stats).filter(([, v]) => v !== undefined));
    const q = await quoteOf(ctx, symbol);
    const last = points.at(-1);
    if (range === "1D" && last && (!q || last[0] > q.time))
      Object.assign(patch, { price: last[1], time: last[0], recv: Date.now(), source: "history" });
    if (Object.keys(patch).length === 0) return;
    if (q) await ctx.db.patch(q._id, patch);
    else if (last)
      await ctx.db.insert("stockQuotes", { symbol, price: last[1], time: last[0], recv: Date.now(), source: "history", ...patch });
  },
});

export const snapshot = internalMutation({
  args: {
    rows: v.array(
      v.object({
        symbol: v.string(),
        price: v.number(),
        time: v.number(),
        name: v.optional(v.string()),
        prevClose: v.optional(v.number()),
        dayHigh: v.optional(v.number()),
        dayLow: v.optional(v.number()),
        volume: v.optional(v.number()),
        yearHigh: v.optional(v.number()),
        yearLow: v.optional(v.number()),
        currency: v.optional(v.string()),
        type: v.optional(v.string()),
        exchange: v.optional(v.string()),
        state: v.optional(v.string()),
        hint: v.optional(v.number()),
      }),
    ),
  },
  handler: async (ctx, { rows }) => {
    for (const { symbol, price, time, ...meta } of rows) {
      const q = await quoteOf(ctx, symbol);
      const newer = !q || time > q.time;
      const patch = Object.fromEntries(Object.entries(meta).filter(([, x]) => x !== undefined));
      if (q) await ctx.db.patch(q._id, { ...patch, ...(newer ? { price, time, recv: Date.now(), source: "snapshot" } : {}) });
      else await ctx.db.insert("stockQuotes", { symbol, price, time, recv: Date.now(), source: "snapshot", ...patch });
      await fillWaiting(ctx, symbol, price, time, true);
    }
  },
});

const searchText = (symbol: string, name: string) => `${symbol} ${symbol.replace(/[-.=^]/g, " ")} ${name}`;
const symbolRow = v.object({ symbol: v.string(), name: v.string(), type: v.optional(v.string()), exchange: v.optional(v.string()) });

async function upsertSymbols(ctx: MutationCtx, rows: { symbol: string; name: string; type?: string; exchange?: string }[]) {
  for (const r of rows) {
    const row = await ctx.db
      .query("stockSymbols")
      .withIndex("by_symbol", (q) => q.eq("symbol", r.symbol))
      .unique();
    const doc = { ...r, search: searchText(r.symbol, r.name) };
    if (!row) await ctx.db.insert("stockSymbols", doc);
    else if (row.name !== r.name || row.type !== r.type || row.exchange !== r.exchange) await ctx.db.patch(row._id, doc);
  }
}

export const addSymbols = internalMutation({
  args: { rows: v.array(symbolRow) },
  handler: (ctx, { rows }) => upsertSymbols(ctx, rows),
});

const LOOKUP_DAYS = 7;
const normal = (q: string) => q.trim().toLowerCase().slice(0, 40);

export const lookup = mutation({
  args: { q: v.string() },
  handler: async (ctx, { q }) => {
    if ((await getAuthUserId(ctx)) === null) return;
    const text = normal(q);
    if (!text) return;
    const row = await ctx.db
      .query("stockLookups")
      .withIndex("by_q", (x) => x.eq("q", text))
      .unique();
    if (row && (!row.done || Date.now() - row.at < LOOKUP_DAYS * 86_400_000)) return;
    if (row) await ctx.db.patch(row._id, { done: false, at: Date.now() });
    else await ctx.db.insert("stockLookups", { q: text, done: false, at: Date.now() });
  },
});

export const pendingLookups = query({
  args: {},
  handler: async (ctx) =>
    (
      await ctx.db
        .query("stockLookups")
        .withIndex("by_done", (q) => q.eq("done", false))
        .take(20)
    ).map((l) => l.q),
});

export const lookedUp = internalMutation({
  args: { q: v.string(), rows: v.array(symbolRow) },
  handler: async (ctx, { q, rows }) => {
    await upsertSymbols(ctx, rows);
    const row = await ctx.db
      .query("stockLookups")
      .withIndex("by_q", (x) => x.eq("q", q))
      .unique();
    if (row) await ctx.db.patch(row._id, { done: true, at: Date.now(), symbols: rows.map((r) => r.symbol) });
  },
});

export const search = query({
  args: { q: v.string() },
  handler: async (ctx, { q }) => {
    const text = normal(q);
    if (!text) return [];
    const upper = text.toUpperCase();
    const ticker = upper.replace(/\./g, "-");
    const yahoo = await ctx.db
      .query("stockLookups")
      .withIndex("by_q", (x) => x.eq("q", text))
      .unique();
    const prefix = await ctx.db
      .query("stockSymbols")
      .withIndex("by_symbol", (x) => x.gte("symbol", ticker).lt("symbol", `${ticker}\uffff`))
      .take(8);
    const named = await ctx.db
      .query("stockSymbols")
      .withSearchIndex("search_text", (x) => x.search("search", text))
      .take(15);
    const order = [
      ...(prefix[0]?.symbol === ticker ? [ticker] : []),
      ...(yahoo?.symbols ?? []),
      ...prefix.map((p) => p.symbol),
      ...named.map((n) => n.symbol),
    ];
    const rows = [];
    for (const symbol of [...new Set(order)].slice(0, 20)) {
      const s =
        prefix.find((p) => p.symbol === symbol) ??
        named.find((n) => n.symbol === symbol) ??
        (await ctx.db
          .query("stockSymbols")
          .withIndex("by_symbol", (x) => x.eq("symbol", symbol))
          .unique());
      if (!s) continue;
      const quote = await quoteOf(ctx, symbol);
      rows.push({
        symbol,
        name: quote?.name ?? s.name,
        type: quote?.type ?? s.type,
        exchange: s.exchange,
        price: quote?.price,
        prevClose: quote?.prevClose,
        currency: quote?.currency,
      });
    }
    return rows;
  },
});

export const answered = query({
  args: { q: v.string() },
  handler: async (ctx, { q }) => {
    const asked = await ctx.db
      .query("stockLookups")
      .withIndex("by_q", (x) => x.eq("q", normal(q)))
      .unique();
    return !!asked?.done;
  },
});

const KEEP_SERIES_MS = 14 * 86_400_000;
export const sweepSeries = internalMutation({
  args: {},
  handler: async (ctx) => {
    const old = await ctx.db
      .query("stockSeries")
      .withIndex("by_at", (q) => q.lt("at", Date.now() - KEEP_SERIES_MS))
      .take(200);
    for (const s of old) await ctx.db.delete(s._id);
    const oldHours = await ctx.db
      .query("stockDayHours")
      .withIndex("by_at", (q) => q.lt("at", Date.now() - KEEP_SERIES_MS))
      .take(500);
    for (const h of oldHours) await ctx.db.delete(h._id);
  },
});

const VIEW_MS = 90_000;
const YAHOO_TICKER = /^[\^A-Z0-9.=-]{1,20}$/;
export const watching = mutation({
  args: { symbols: v.array(v.string()), level: v.union(v.literal("seen"), v.literal("open")) },
  handler: async (ctx, { symbols, level }) => {
    if ((await getAuthUserId(ctx)) === null) return;
    const until = Date.now() + VIEW_MS;
    for (const symbol of symbols.slice(0, 40)) {
      if (!YAHOO_TICKER.test(symbol)) continue;
      const row = await ctx.db
        .query("stockViews")
        .withIndex("by_symbol", (x) => x.eq("symbol", symbol))
        .unique();
      if (!row) await ctx.db.insert("stockViews", { symbol, level, until });
      else await ctx.db.patch(row._id, { until, level: row.level === "open" && row.until > Date.now() ? "open" : level });
    }
  },
});

export const hot = query({
  args: {},
  handler: async (ctx) => {
    if (await ctx.db.query("stockViews").first()) return ["*"];
    const waiting = await ctx.db
      .query("stockOrders")
      .withIndex("by_status_filled", (q) => q.eq("status", "waiting"))
      .collect();
    return [...new Set(waiting.filter((o) => o.trigger === undefined).map((o) => o.symbol))];
  },
});

export const sweepViews = internalMutation({
  args: {},
  handler: async (ctx) => {
    for (const v of await ctx.db.query("stockViews").collect()) if (v.until < Date.now()) await ctx.db.delete(v._id);
  },
});

type GameId = Id<"matches"> | undefined;
type Ledger = { game: GameId; match: Doc<"matches"> | null; state: StonksState | null; rules: Rules };
const PRACTICE_LEDGER: Ledger = { game: undefined, match: null, state: null, rules: PRACTICE };
const gameArg = v.optional(v.id("matches"));

const rulesOf = (match: Doc<"matches">) => rulesFrom(settingsOf(match.mode, match.settings));
const ledgerFor = (match: Doc<"matches">): Ledger => ({
  game: match._id,
  match,
  state: match.state as StonksState | null,
  rules: rulesOf(match),
});

async function ledgerOf(ctx: QueryCtx, game: GameId): Promise<Ledger | null> {
  if (!game) return PRACTICE_LEDGER;
  const match = await ctx.db.get(game);
  return match && isMode(match.mode) && gameOf(match.mode) === "stonks" ? ledgerFor(match) : null;
}

const activeGames = async (ctx: QueryCtx) =>
  (await ctx.db
    .query("matches")
    .withIndex("by_mode_status", (q) => q.eq("mode", "stonks:classic").eq("status", "active"))
    .collect()) as Doc<"matches">[];

const isIn = ({ match, state }: Ledger, userId: Id<"users">) => !match || (isPlayer(match, userId) && !state?.out.includes(userId));
const isTrading = (l: Ledger, userId: Id<"users">) => isIn(l, userId) && (!l.match || l.match.status === "active");
const hides = ({ rules, match }: Ledger, whose: Id<"users">, me: Id<"users">) => rules.secret && match?.status === "active" && whose !== me;

const accountRow = (ctx: QueryCtx, userId: Id<"users">, game: GameId) =>
  ctx.db
    .query("stockAccounts")
    .withIndex("by_game_user", (q) => q.eq("game", game).eq("userId", userId))
    .unique();
const waitingOf = (ctx: QueryCtx, userId: Id<"users">, game: GameId) =>
  ctx.db
    .query("stockOrders")
    .withIndex("by_game_user_status", (q) => q.eq("game", game).eq("userId", userId).eq("status", "waiting"))
    .collect();

async function bookOf(ctx: QueryCtx, userId: Id<"users">, { game, rules }: Ledger) {
  const account = await accountRow(ctx, userId, game);
  const positions = await ctx.db
    .query("stockPositions")
    .withIndex("by_game_user", (q) => q.eq("game", game).eq("userId", userId))
    .collect();
  return { cash: account?.cash ?? rules.cash, positions };
}

const pricesOf = async (ctx: QueryCtx, symbols: string[]) => {
  const out = new Map<string, Doc<"stockQuotes">>();
  for (const s of new Set(symbols)) {
    const q = await quoteOf(ctx, s);
    if (q) out.set(s, q);
  }
  return out;
};

async function usdRate(ctx: QueryCtx, currency: string | undefined) {
  const pair = fxPair(currency);
  return toUsd(currency, pair ? (await quoteOf(ctx, pair))?.price : undefined);
}

async function usdPrices(ctx: QueryCtx, symbols: string[]) {
  const quotes = await pricesOf(ctx, symbols);
  const out = new Map<string, number>();
  for (const [s, q] of quotes) {
    const rate = await usdRate(ctx, q.currency);
    if (rate !== undefined) out.set(s, q.price * rate);
  }
  return { quotes, usd: out };
}

type Holdings = { book: Book; names: Map<string, string | undefined>; usd: Map<string, number> };

const settled = (f: Final): Holdings => ({
  book: f,
  names: new Map(f.positions.map((p) => [p.symbol, p.name])),
  usd: new Map(f.positions.map((p) => [p.symbol, p.price])),
});

async function holdingsOf(ctx: QueryCtx, userId: Id<"users">, ledger: Ledger): Promise<Holdings> {
  const final = ledger.state?.final.find((f) => f.u === userId);
  if (final) return settled(final);
  const book = await bookOf(ctx, userId, ledger);
  const { quotes, usd } = await usdPrices(
    ctx,
    book.positions.map((p) => p.symbol),
  );
  return { book, usd, names: new Map([...quotes].map(([s, q]) => [s, q.name])) };
}

const positionRows = ({ book, names, usd }: Holdings) =>
  book.positions
    .map((p) => {
      const now = usd.get(p.symbol) ?? p.avg;
      return {
        symbol: p.symbol,
        name: names.get(p.symbol),
        shares: p.shares,
        avg: p.avg,
        price: now,
        value: p.shares * now,
        gain: p.shares * (now - p.avg),
        gainPct: (Math.sign(p.shares) * (now - p.avg)) / p.avg,
      };
    })
    .sort((a, b) => Math.abs(b.value) - Math.abs(a.value));

const waitingRows = (ctx: QueryCtx, orders: Doc<"stockOrders">[]) =>
  Promise.all(
    orders.map(async (o) => {
      const q = await quoteOf(ctx, o.symbol);
      return {
        id: o._id,
        symbol: o.symbol,
        side: o.side,
        dollars: o.dollars,
        shares: o.shares,
        at: o.at,
        trigger: o.trigger,
        above: o.above,
        forced: o.forced,
        quote: q && {
          type: q.type,
          exchange: q.exchange,
          currency: q.currency,
          state: q.state,
          time: q.time,
          recv: q.recv,
          periodOpen: q.periodOpen,
          periodClose: q.periodClose,
        },
      };
    }),
  );

const setAside = (orders: Doc<"stockOrders">[]) => orders.reduce((n, o) => n + (o.dollars ?? 0), 0);
const askOf = (o: Doc<"stockOrders">): Ask => ({ side: o.side, symbol: o.symbol, dollars: o.dollars, shares: o.shares });
const money = (n: number) =>
  `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const DID: Record<Side, string> = { buy: "Bought", sell: "Sold", short: "Shorted", cover: "Covered" };
const stockPath = (symbol: string, game: GameId) => `/stonks/${game ? `${game}/` : ""}${encodeURIComponent(symbol)}`;
const stockTag = (symbol: string, game: GameId) => `stonks-${game ? `${game}-` : ""}${symbol}`;
const inGame = ({ state }: Ledger) => (state ? ` in ${state.name}` : "");

const WATCHED_FILL_MS = 30_000;

async function fillWaiting(ctx: MutationCtx, symbol: string, price: number, time: number, regular: boolean) {
  const orders = await ctx.db
    .query("stockOrders")
    .withIndex("by_symbol_status", (q) => q.eq("symbol", symbol).eq("status", "waiting"))
    .collect();
  const reached = orders.filter((o) => o.at < time && triggered(o, price));
  if (reached.length === 0) return;
  const currency = (await quoteOf(ctx, symbol))?.currency;
  const rate = await usdRate(ctx, currency);
  if (rate === undefined) return;
  const usdPrice = price * rate;
  const ledgers = new Map<GameId, Ledger | null>();
  const filledIn = new Set<Ledger>();
  for (const order of reached) {
    if (!ledgers.has(order.game)) ledgers.set(order.game, await ledgerOf(ctx, order.game));
    const ledger = ledgers.get(order.game);
    if (!ledger || !isTrading(ledger, order.userId)) continue;
    if (!regular && !ledger.rules.extended) continue;
    if (ledger.state && time > ledger.state.endsAt) continue;
    const stillWaiting = (await ctx.db.get(order._id))?.status === "waiting";
    if (stillWaiting && (await fillOne(ctx, ledger, order, { price, usdPrice, time, currency }))) filledIn.add(ledger);
  }
  for (const ledger of filledIn) {
    if (ledger.match) await ctx.db.patch(ledger.match._id, { moveCount: ledger.match.moveCount + 1, lastActivityAt: Date.now() });
    await writeWorth(ctx, ledger);
  }
}

type Trade = { price: number; usdPrice: number; time: number; currency?: string };

async function fillOne(ctx: MutationCtx, ledger: Ledger, order: Doc<"stockOrders">, { price, usdPrice, time, currency }: Trade) {
  const { symbol, userId } = order;
  const { game, rules } = ledger;
  const { usd, book } = await holdingsOf(ctx, userId, ledger);
  const priceOf = (s: string) => (s === symbol ? usdPrice : usd.get(s));
  const row = book.positions.find((p) => p.symbol === symbol) as Doc<"stockPositions"> | undefined;
  const done = fill(book, askOf(order), usdPrice, buyingPower(book, priceOf, rules.leverage, rules.fee), {
    fee: rules.fee,
    room: roomFor(rules, netWorth(book, priceOf), (row?.shares ?? 0) * usdPrice),
  });
  const tell = (title: string, body: string) =>
    notify(ctx, userId, { title, body, url: stockPath(symbol, game), tag: stockTag(symbol, game) });
  if ("refused" in done) {
    await ctx.db.patch(order._id, { status: "refused", reason: done.refused, filledAt: time });
    await tell(`${symbol} order refused`, done.refused);
    return false;
  }
  const account = await accountRow(ctx, userId, game);
  if (account) await ctx.db.patch(account._id, { cash: done.cash });
  else await ctx.db.insert("stockAccounts", { game, userId, cash: done.cash });
  if (done.position && row) await ctx.db.patch(row._id, { shares: done.position.shares, avg: done.position.avg });
  else if (done.position) await ctx.db.insert("stockPositions", { game, userId, ...done.position });
  else if (row) {
    await ctx.db.delete(row._id);
    await dropLeftoverTriggers(ctx, order);
  }
  await ctx.db.patch(order._id, {
    status: "filled",
    filledAt: time,
    price,
    currency,
    filledShares: done.shares,
    amount: done.amount,
    realized: done.realized,
    ...(done.fee ? { fee: done.fee } : {}),
  });
  if (time - order.at > WATCHED_FILL_MS)
    await tell(`${DID[order.side]} ${symbol}`, `${money(done.amount)} at ${money(usdPrice)}${inGame(ledger)}`);
  if (!rules.secret) await tellTheOtherSide(ctx, order, ledger);
  return true;
}

async function dropLeftoverTriggers(ctx: MutationCtx, { _id, userId, game, symbol }: Doc<"stockOrders">) {
  for (const o of await waitingOf(ctx, userId, game))
    if (o._id !== _id && o.symbol === symbol && o.trigger !== undefined && !opens(o.side))
      await ctx.db.patch(o._id, { status: "cancelled" });
}

async function writeWorth(ctx: MutationCtx, ledger: Ledger, t = Date.now()) {
  const { game } = ledger;
  const worths = (await standings(ctx, ledger))
    .filter((c) => c.traded || game)
    .map((c) => ({ u: c.userId, w: Math.round(c.worth * 100) / 100 }));
  if (worths.length === 0) return;
  const last = await ctx.db
    .query("stockWorth")
    .withIndex("by_game_t", (q) => q.eq("game", game))
    .order("desc")
    .first();
  const same = last && last.worths.length === worths.length && last.worths.every((x) => worths.find((y) => y.u === x.u)?.w === x.w);
  if (!same) await ctx.db.insert("stockWorth", { game, t, worths });
}

export const recordWorth = internalMutation({
  args: {},
  handler: async (ctx) => {
    await writeWorth(ctx, PRACTICE_LEDGER);
    for (const match of await activeGames(ctx)) await writeWorth(ctx, ledgerFor(match));
  },
});

const HOURLY_AFTER = 3 * 86_400_000;
const DAILY_AFTER = 14 * 86_400_000;
export const thinWorth = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const old = await ctx.db
      .query("stockWorth")
      .withIndex("by_t", (q) => q.lt("t", now - HOURLY_AFTER))
      .collect();
    const latest = new Map<GameId, number>();
    for (const row of old) {
      const size = now - row.t > DAILY_AFTER ? 86_400_000 : 3_600_000;
      const bucket = Math.floor(row.t / size);
      if (latest.get(row.game) === bucket) await ctx.db.delete(row._id);
      latest.set(row.game, bucket);
    }
  },
});

export const worthHistory = query({
  args: { game: gameArg },
  handler: async (ctx, { game }) => {
    const rows = await ctx.db
      .query("stockWorth")
      .withIndex("by_game_t", (q) => q.eq("game", game))
      .collect();
    return rows.map((r) => ({ t: r.t, worths: r.worths }));
  },
});

async function tellTheOtherSide(ctx: MutationCtx, order: Doc<"stockOrders">, ledger: Ledger) {
  const { symbol, game } = order;
  const me = await ctx.db.get(order.userId);
  if (!me || me.isTest) return;
  const holders = await ctx.db
    .query("stockPositions")
    .withIndex("by_symbol", (q) => q.eq("symbol", symbol))
    .collect();
  for (const h of holders) {
    if (h.userId === order.userId || h.game !== game) continue;
    const against = order.side === "short" || order.side === "sell" ? h.shares > 0 : order.side === "buy" && h.shares < 0;
    if (!against) continue;
    await notify(ctx, h.userId, {
      title: `${me.name ?? "Someone"} ${DID[order.side].toLowerCase()} ${symbol}${inGame(ledger)}`,
      body: h.shares > 0 ? "And you own it." : "And you're short it.",
      url: stockPath(symbol, game),
      tag: stockTag(symbol, game),
    });
  }
}

const DOUBLE_TAP_MS = 3000;
const SIDE = v.union(v.literal("buy"), v.literal("sell"), v.literal("short"), v.literal("cover"));

async function tradingLedger(ctx: MutationCtx, userId: Id<"users">, game: GameId): Promise<Ledger> {
  if (!game) return PRACTICE_LEDGER;
  const ledger = ledgerFor((await seated(ctx, game, { game: "stonks", as: userId })).match);
  if (!isIn(ledger, userId)) throw new Error("You've left this game.");
  if (ledger.state && Date.now() >= ledger.state.endsAt) throw new Error("The closing bell has rung on this game.");
  return ledger;
}

export const order = mutation({
  args: {
    game: gameArg,
    symbol: v.string(),
    side: SIDE,
    dollars: v.optional(v.number()),
    shares: v.optional(v.number()),
    trigger: v.optional(v.number()),
    submission: v.optional(v.string()),
  },
  handler: async (ctx, { game, symbol, side, dollars, shares, trigger, submission }) => {
    const userId = await requireUser(ctx);
    const sent =
      submission !== undefined &&
      (await ctx.db
        .query("stockOrders")
        .withIndex("by_user_submission", (q) => q.eq("userId", userId).eq("submission", submission))
        .first());
    if (sent) return sent._id;
    const ledger = await tradingLedger(ctx, userId, game);
    const { rules } = ledger;
    const listed = await quoteOf(ctx, symbol);
    if (!listed) throw new Error("You can't trade that.");
    if (trigger !== undefined && !(trigger > 0 && Number.isFinite(trigger))) throw new Error("Pick a price.");
    const ask: Ask = { side, symbol, dollars, shares };
    const { book, usd } = await holdingsOf(ctx, userId, ledger);
    const why = refusal(book, ask) ?? ruledOut(rules, side, listed);
    if (why) throw new Error(why);
    const waiting = await waitingOf(ctx, userId, game);
    const now = Date.now();
    const twin = waiting.find(
      (o) =>
        submission === undefined &&
        o.symbol === symbol &&
        o.side === side &&
        o.dollars === dollars &&
        o.shares === shares &&
        o.trigger === trigger &&
        now - o.at < DOUBLE_TAP_MS,
    );
    if (twin) return twin._id;
    if (opens(side)) {
      if (dollars === undefined || !(dollars >= MIN_ORDER)) throw new Error(`The smallest order is ${money(MIN_ORDER)}.`);
      const priceOf = (s: string) => usd.get(s);
      const free = buyingPower(book, priceOf, rules.leverage, rules.fee) - setAside(waiting);
      if (dollars > free + 0.005) throw new Error(`You have ${money(Math.max(0, free))} to invest.`);
      const held = positionRows({ book, usd, names: new Map() }).find((p) => p.symbol === symbol)?.value ?? 0;
      const room = roomFor(rules, netWorth(book, priceOf), held) - setAside(waiting.filter((o) => o.symbol === symbol));
      if (dollars > room + 0.005) throw new Error(`You can put ${money(Math.max(0, room))} more in ${symbol}.`);
    } else if (shares !== undefined && !(shares > 0)) throw new Error("Pick how many.");
    const atAPrice = trigger !== undefined && trigger !== listed.price ? { trigger, above: trigger > listed.price } : {};
    return ctx.db.insert("stockOrders", {
      game,
      userId,
      symbol,
      side,
      dollars,
      shares,
      submission,
      status: "waiting",
      at: now,
      ...atAPrice,
    });
  },
});

export const cancelOrder = mutation({
  args: { id: v.id("stockOrders") },
  handler: async (ctx, { id }) => {
    const userId = await getAuthUserId(ctx);
    const o = await ctx.db.get(id);
    if (!o || o.userId !== userId) throw new Error("That isn't your order.");
    if (o.forced) throw new Error("Your broker isn't asking.");
    if (o.status === "waiting") await ctx.db.patch(id, { status: "cancelled" });
  },
});

export const portfolio = query({
  args: { game: gameArg },
  handler: async (ctx, { game }) => {
    const userId = await getAuthUserId(ctx);
    const ledger = await ledgerOf(ctx, game);
    if (userId === null || !ledger || (ledger.match && !isPlayer(ledger.match, userId))) return null;
    const { rules, state } = ledger;
    const held = await holdingsOf(ctx, userId, ledger);
    const { book, usd } = held;
    const price = (s: string) => usd.get(s);
    const waiting = await waitingOf(ctx, userId, game);
    const filled = await ctx.db
      .query("stockOrders")
      .withIndex("by_game_user_status", (q) => q.eq("game", game).eq("userId", userId).eq("status", "filled"))
      .order("desc")
      .first();
    const worth = netWorth(book, price);
    return {
      name: state?.name ?? null,
      endsAt: state?.endsAt ?? null,
      trading: isTrading(ledger, userId),
      rules,
      cash: book.cash,
      worth,
      gain: worth - rules.cash,
      start: rules.cash,
      free: buyingPower(book, price, rules.leverage, rules.fee) - setAside(waiting),
      positions: positionRows(held),
      waiting: await waitingRows(ctx, waiting),
      lastFill: filled && {
        id: filled._id,
        side: filled.side,
        symbol: filled.symbol,
        amount: filled.amount ?? 0,
        price: filled.price ?? 0,
        currency: filled.currency,
      },
    };
  },
});

export const books = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) return [];
    const mine = (await activeGames(ctx)).map(ledgerFor).filter((l) => isTrading(l, userId));
    return Promise.all(
      [...mine, PRACTICE_LEDGER].map(async (ledger) => {
        const { book, usd } = await holdingsOf(ctx, userId, ledger);
        const price = (s: string) => usd.get(s);
        const waiting = await waitingOf(ctx, userId, ledger.game);
        return {
          game: ledger.game ?? null,
          name: ledger.state?.name ?? null,
          endsAt: ledger.state?.endsAt ?? null,
          worth: netWorth(book, price),
          free: Math.max(0, buyingPower(book, price, ledger.rules.leverage, ledger.rules.fee) - setAside(waiting)),
        };
      }),
    );
  },
});

async function standings(ctx: QueryCtx, { game, match, state, rules }: Ledger) {
  const users = match
    ? (await Promise.all(match.players.map((p) => ctx.db.get(p.userId)))).filter((u) => u !== null)
    : await ctx.db.query("users").collect();
  const positions = await ctx.db
    .query("stockPositions")
    .withIndex("by_game_user", (q) => q.eq("game", game))
    .collect();
  const accountRows = await ctx.db
    .query("stockAccounts")
    .withIndex("by_game_user", (q) => q.eq("game", game))
    .collect();
  const accounts = new Map(accountRows.map((a) => [a.userId, a.cash]));
  const profiles = new Map((await ctx.db.query("profiles").collect()).map((p) => [p.userId, p]));
  const { usd } = await usdPrices(
    ctx,
    positions.map((p) => p.symbol),
  );
  return users
    .map((u) => {
      const final = state?.final.find((f) => f.u === u._id);
      const book = final ?? { cash: accounts.get(u._id) ?? rules.cash, positions: positions.filter((p) => p.userId === u._id) };
      const worth = final?.worth ?? netWorth(book, (s) => usd.get(s));
      const f = profiles.get(u._id);
      return {
        userId: u._id,
        name: u.name ?? "Someone",
        image: u.image,
        joinedAt: u._creationTime,
        frame: f?.frame,
        frameColor: f?.frameColor,
        glow: f?.glow,
        badge: f?.badge,
        ears: earsOf(f?.ears),
        worth,
        gain: worth - rules.cash,
        positions: book.positions.length,
        traded: accounts.has(u._id),
        out: state?.out.includes(u._id) ?? false,
      };
    })
    .sort((a, b) => Number(a.out) - Number(b.out) || b.worth - a.worth || a.name.localeCompare(b.name));
}

export const crew = query({
  args: { game: gameArg },
  handler: async (ctx, { game }) => {
    const me = await getAuthUserId(ctx);
    const ledger = await ledgerOf(ctx, game);
    if (me === null || !ledger) return [];
    return (await standings(ctx, ledger)).map((c) => ({
      ...c,
      positions: hides(ledger, c.userId, me) ? null : c.positions,
      me: c.userId === me,
    }));
  },
});

export const player = query({
  args: { userId: v.id("users"), game: gameArg },
  handler: async (ctx, { userId, game }) => {
    const me = await getAuthUserId(ctx);
    const ledger = await ledgerOf(ctx, game);
    if (me === null || !ledger) return null;
    const user = await ctx.db.get(userId);
    if (!user || (ledger.match && !isPlayer(ledger.match, userId))) return null;
    const profile = await ctx.db
      .query("profiles")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .unique();
    const held = await holdingsOf(ctx, userId, ledger);
    const worth = netWorth(held.book, (s) => held.usd.get(s));
    const ranks = await standings(ctx, ledger);
    const secret = hides(ledger, userId, me);
    const positions = secret ? [] : positionRows(held);
    const waiting = secret ? [] : await waitingOf(ctx, userId, game);
    const fills = secret
      ? []
      : await ctx.db
          .query("stockOrders")
          .withIndex("by_game_user_status", (q) => q.eq("game", game).eq("userId", userId).eq("status", "filled"))
          .order("desc")
          .collect();
    const closes = fills.filter((o) => o.realized !== undefined && o.realized !== 0);
    const best = closes.reduce<(typeof closes)[number] | null>((m, o) => (!m || o.realized! > m.realized! ? o : m), null);
    const worst = closes.reduce<(typeof closes)[number] | null>((m, o) => (!m || o.realized! < m.realized! ? o : m), null);
    return {
      card: card(user, profile),
      me: userId === me,
      secret,
      worth,
      gain: worth - ledger.rules.cash,
      start: ledger.rules.cash,
      extended: ledger.rules.extended,
      over: ledger.match?.status === "finished",
      idle: secret ? 0 : Math.max(0, worth - positions.reduce((n, p) => n + Math.abs(p.value), 0)),
      place: ranks.findIndex((r) => r.userId === userId) + 1,
      of: ranks.length,
      positions,
      waiting: await waitingRows(ctx, waiting),
      record: {
        trades: fills.length,
        wins: closes.filter((o) => o.realized! > 0).length,
        losses: closes.filter((o) => o.realized! < 0).length,
        realized: closes.reduce((n, o) => n + o.realized!, 0),
        best: best && { symbol: best.symbol, realized: best.realized! },
        worst: worst && { symbol: worst.symbol, realized: worst.realized! },
      },
      history: fills.slice(0, 50).map((o) => ({
        id: o._id,
        side: o.side,
        symbol: o.symbol,
        amount: o.amount ?? 0,
        price: o.price ?? 0,
        currency: o.currency,
        at: o.filledAt ?? o.at,
        realized: o.realized,
      })),
    };
  },
});

export const trades = query({
  args: { symbol: v.optional(v.string()), game: gameArg },
  handler: async (ctx, { symbol, game }) => {
    const me = await getAuthUserId(ctx);
    const ledger = await ledgerOf(ctx, game);
    if (me === null || !ledger) return [];
    const recent = await ctx.db
      .query("stockOrders")
      .withIndex("by_game_status_filled", (q) => q.eq("game", game).eq("status", "filled"))
      .order("desc")
      .take(symbol || ledger.rules.secret ? 200 : 12);
    const rows = recent.filter((o) => (!symbol || o.symbol === symbol) && !hides(ledger, o.userId, me)).slice(0, 12);
    return Promise.all(
      rows.map(async (o) => {
        const u = await ctx.db.get(o.userId);
        return {
          id: o._id,
          userId: o.userId,
          me: o.userId === me,
          name: u?.name ?? "Someone",
          image: u?.image,
          side: o.side,
          symbol: o.symbol,
          amount: o.amount ?? 0,
          price: o.price ?? 0,
          currency: o.currency,
          at: o.filledAt ?? o.at,
          realized: o.realized,
        };
      }),
    );
  },
});

export const holders = query({
  args: { symbol: v.string(), game: gameArg },
  handler: async (ctx, { symbol, game }) => {
    const me = await getAuthUserId(ctx);
    const ledger = await ledgerOf(ctx, game);
    if (me === null || !ledger) return [];
    const { usd } = await usdPrices(ctx, [symbol]);
    const price = usd.get(symbol);
    const rows = await ctx.db
      .query("stockPositions")
      .withIndex("by_symbol", (q) => q.eq("symbol", symbol))
      .collect();
    return Promise.all(
      rows
        .filter((p) => p.game === game && !hides(ledger, p.userId, me))
        .map(async (p) => {
          const u = await ctx.db.get(p.userId);
          const now = price ?? p.avg;
          return {
            userId: p.userId,
            me: p.userId === me,
            name: u?.name ?? "Someone",
            image: u?.image,
            shares: p.shares,
            value: p.shares * now,
            gainPct: (Math.sign(p.shares) * (now - p.avg)) / p.avg,
          };
        }),
    );
  },
});

const HOUR_MS = 3600_000;
const DAY_MS = 24 * HOUR_MS;
const SETTLE_MS = 3 * 60_000;
const RECAP_MS = 10 * 60_000;

async function closingPrice(ctx: QueryCtx, symbol: string, rules: Rules) {
  const q = await quoteOf(ctx, symbol);
  const rate = q && (await usdRate(ctx, q.currency));
  if (!q || rate === undefined || rate === null) return { name: q?.name };
  const atTheBell = !rules.extended && q.regularPrice !== undefined && marketOf(q, Date.now()).kind === "newYork";
  return { name: q.name, price: (atTheBell ? q.regularPrice! : q.price) * rate };
}

async function cashOut(ctx: MutationCtx, ledger: Ledger, userId: Id<"users">): Promise<Final> {
  const { cash, positions } = await bookOf(ctx, userId, ledger);
  const final: FinalPosition[] = [];
  for (const { _id, symbol, shares, avg } of positions) {
    const { name, price = avg } = await closingPrice(ctx, symbol, ledger.rules);
    final.push({ symbol, shares, avg, price, name });
    await ctx.db.delete(_id);
  }
  const account = await accountRow(ctx, userId, ledger.game);
  if (account) await ctx.db.delete(account._id);
  for (const o of await waitingOf(ctx, userId, ledger.game)) await ctx.db.patch(o._id, { status: "cancelled" });
  return { u: userId, cash, positions: final, worth: final.reduce((n, p) => n + p.shares * p.price, cash) };
}

async function save(ctx: MutationCtx, match: Doc<"matches">, state: StonksState) {
  const patch = { state, moveCount: match.moveCount + 1, lastActivityAt: Date.now() };
  await ctx.db.patch(match._id, patch);
  return { ...match, ...patch };
}

async function ringTheBell(ctx: MutationCtx, match: Doc<"matches">, reason: string) {
  const ledger = ledgerFor(match);
  const state = ledger.state!;
  const stayed = match.players.filter((p) => isIn(ledger, p.userId));
  const final = [...state.final];
  for (const p of stayed) final.push(await cashOut(ctx, ledger, p.userId));
  const after = await save(ctx, match, { ...state, final });
  await writeWorth(ctx, ledgerFor(after), Math.min(Date.now(), state.endsAt));
  const seat = (u: string) => match.players.findIndex((p) => p.userId === u);
  await finishBySeats(
    ctx,
    after,
    placings({ out: state.out, final }).map((group) => group.map(seat)),
    reason,
  );
}

export const closingBell = internalMutation({
  args: { id: v.id("matches") },
  handler: async (ctx, { id }) => {
    const match = await ctx.db.get(id);
    if (match?.status === "active") await ringTheBell(ctx, match, "bell");
  },
});

const placeOf = (n: number, of: number) => (n === 1 ? "You're leading" : n === of ? "You're last" : `You're ${ordinal(n)}`);

async function tellStandings(ctx: MutationCtx, match: Doc<"matches">, lead: string, today: boolean) {
  const ledger = ledgerFor(match);
  const ranks = (await standings(ctx, ledger)).filter((c) => !c.out);
  const opened = sessionDay(Date.now()).open;
  const before =
    today &&
    (await ctx.db
      .query("stockWorth")
      .withIndex("by_game_t", (q) => q.eq("game", match._id).lt("t", opened))
      .order("desc")
      .first());
  for (const [i, c] of ranks.entries()) {
    const was = (before && before.worths.find((w) => w.u === c.userId)?.w) || ledger.rules.cash;
    const move = ((c.worth - was) / Math.abs(was)) * 100;
    const day = today ? `, ${move < 0 ? "down" : "up"} ${Math.abs(move).toFixed(1)}% today` : "";
    const rival = ranks[i === 0 ? 1 : 0];
    const gap = money(Math.abs(rival.worth - c.worth));
    const chase = i === 0 ? `${rival.name} is ${gap} behind.` : `${rival.name} is ${gap} ahead.`;
    await notifyMatch(ctx, c.userId, match, {
      title: `${lead} ${placeOf(i + 1, ranks.length)}`,
      body: `${money(c.worth)}${day}. ${chase}`,
    });
  }
}

async function scheduleRecap(ctx: MutationCtx, id: Id<"matches">, endsAt: number) {
  const close = nextClose(Date.now());
  if (close < endsAt) await ctx.scheduler.runAt(close + RECAP_MS, internal.stonks.recap, { id });
}

export const recap = internalMutation({
  args: { id: v.id("matches") },
  handler: async (ctx, { id }) => {
    const match = await ctx.db.get(id);
    if (match?.status !== "active") return;
    const { name, endsAt } = match.state as StonksState;
    await tellStandings(ctx, match, `${name}:`, true);
    await scheduleRecap(ctx, id, endsAt);
  },
});

export const lastCall = internalMutation({
  args: { id: v.id("matches") },
  handler: async (ctx, { id }) => {
    const match = await ctx.db.get(id);
    if (match?.status === "active") await tellStandings(ctx, match, "One hour left.", false);
  },
});

export const callInLoans = internalMutation({
  args: {},
  handler: async (ctx) => {
    for (const match of await activeGames(ctx)) {
      const ledger = ledgerFor(match);
      const { rules, state } = ledger;
      if (!state || Date.now() >= state.endsAt || (rules.leverage === 1 && !rules.shorts)) continue;
      for (const { userId } of match.players) {
        if (!isIn(ledger, userId)) continue;
        const waiting = await waitingOf(ctx, userId, match._id);
        if (waiting.some((o) => o.forced)) continue;
        const { book, usd } = await holdingsOf(ctx, userId, ledger);
        const position = toCallIn(book, (s) => usd.get(s), maintenance(rules.leverage));
        if (!position) continue;
        for (const o of waiting) await ctx.db.patch(o._id, { status: "cancelled" });
        const side = position.shares > 0 ? "sell" : "cover";
        await ctx.db.insert("stockOrders", {
          game: match._id,
          userId,
          symbol: position.symbol,
          side,
          status: "waiting",
          at: Date.now(),
          forced: true,
        });
        await notifyMatch(ctx, userId, match, {
          title: `Margin call in ${state.name}`,
          body: `Your broker is ${side === "sell" ? "selling" : "covering"} your ${position.symbol}.`,
        });
      }
    }
  },
});

export const stonksHooks: GameHooks = {
  seats: (_mode, n) => SEAT_COLORS.slice(0, n),
  start: async (ctx, match) => {
    const now = Date.now();
    const taken = (await activeGames(ctx)).flatMap((m) => (m.state as StonksState | null)?.name ?? []);
    const { days, cash } = settingsOf(match.mode, match.settings);
    const endsAt = nextClose(now + days * DAY_MS);
    const state: StonksState = { name: nameFor(taken, Math.random), endsAt, out: [], final: [] };
    await ctx.db.patch(match._id, { state });
    const started = { ...match, state };
    await writeWorth(ctx, ledgerFor(started));
    await ctx.scheduler.runAt(endsAt + SETTLE_MS, internal.stonks.closingBell, { id: match._id });
    await ctx.scheduler.runAt(endsAt - HOUR_MS, internal.stonks.lastCall, { id: match._id });
    await scheduleRecap(ctx, match._id, endsAt);
    await startPushes(ctx, started, () => ({
      title: `${state.name} is open`,
      body: `$${cash.toLocaleString("en-US")} each. The highest net worth on ${BELL.format(endsAt)} ET wins.`,
    }));
  },
  resign: async (ctx, match, userId) => {
    const ledger = ledgerFor(match);
    if (!ledger.state || !isIn(ledger, userId)) return;
    const final = await cashOut(ctx, ledger, userId);
    const state = { ...ledger.state, out: [...ledger.state.out, userId], final: [...ledger.state.final, final] };
    const after = await save(ctx, match, state);
    const left = match.players.filter((p) => !state.out.includes(p.userId));
    if (left.length < 2) return ringTheBell(ctx, after, match.players.length === 2 ? "resign" : "last_player");
    const name = await displayName(ctx, userId);
    for (const p of left)
      await notifyMatch(ctx, p.userId, match, { title: `${name} cashed out`, body: `${left.length} left in ${state.name}.` });
  },
  timeout: async () => {},
  timeoutWarning: "",
};

const BELL = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  weekday: "short",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

export const setProfile = internalMutation({
  args: { symbol: v.string(), stats: v.optional(statsValidator), news: v.optional(v.array(newsItem)) },
  handler: async (ctx, { symbol, stats, news }) => {
    const row = await profileOf(ctx, symbol);
    const now = Date.now();
    const fresh = (stats && !same(row?.stats, stats)) || (news && !same(row?.news, news));
    if (row && !fresh) return;
    const patch = { ...(stats && { stats, statsAt: now }), ...(news && { news, newsAt: now }), at: now };
    if (row) await ctx.db.patch(row._id, patch);
    else await ctx.db.insert("stockProfiles", { symbol, ...patch });
  },
});

export const holdings = internalMutation({
  args: {
    asOf: v.string(),
    holdings: v.array(v.object({ symbol: v.string(), name: v.string(), weight: v.number(), base: v.optional(v.number()) })),
    indexBase: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const row = await indexDoc(ctx);
    if (row) await ctx.db.patch(row._id, { ...args, at: Date.now() });
    else await ctx.db.insert("stockIndex", { key: "spx", ...args, at: Date.now() });
  },
});
