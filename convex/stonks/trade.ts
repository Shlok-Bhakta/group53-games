export const START_CASH = 10_000;
export const MIN_ORDER = 1;
const DUST = 1e-6;

export type Side = "buy" | "sell" | "short" | "cover";
export type Position = { symbol: string; shares: number; avg: number };
export type Book = { cash: number; positions: Position[] };
export type Ask = { side: Side; symbol: string; dollars?: number; shares?: number };
export type Fill = { cash: number; position: Position | null; shares: number; amount: number; realized: number; fee: number };

export const opens = (side: Side) => side === "buy" || side === "short";

export const netWorth = (book: Book, price: Prices) =>
  book.positions.reduce((n, p) => n + p.shares * (price(p.symbol) ?? p.avg), book.cash);

type Prices = (symbol: string) => number | undefined;
const exposureOf = (book: Book, price: Prices) => book.positions.reduce((n, p) => n + Math.abs(p.shares) * (price(p.symbol) ?? p.avg), 0);

export const buyingPower = (book: Book, price: Prices, leverage = 1, fee = 0) =>
  (netWorth(book, price) * leverage - exposureOf(book, price)) / (1 + fee * leverage);

export function toCallIn(book: Book, price: Prices, maintenance: number): Position | null {
  const exposure = exposureOf(book, price);
  if (exposure === 0 || netWorth(book, price) >= exposure * maintenance) return null;
  const size = (p: Position) => Math.abs(p.shares) * (price(p.symbol) ?? p.avg);
  return book.positions.reduce((big, p) => (size(p) > size(big) ? p : big));
}

export type Trigger = { trigger?: number; above?: boolean };
export const triggered = (o: Trigger, price: number) => o.trigger === undefined || (o.above ? price >= o.trigger : price <= o.trigger);

export function refusal(book: Book, ask: Ask): string | null {
  const held = book.positions.find((p) => p.symbol === ask.symbol)?.shares ?? 0;
  if (ask.side === "buy" && held < 0) return "Cover your short first.";
  if (ask.side === "short" && held > 0) return "Sell your shares first.";
  if (ask.side === "sell" && held <= 0) return "You don't own any.";
  if (ask.side === "cover" && held >= 0) return "You aren't short.";
  return null;
}

type Terms = { fee?: number; room?: number };

export function fill(
  book: Book,
  ask: Ask,
  price: number,
  power: number,
  { fee = 0, room = Infinity }: Terms = {},
): Fill | { refused: string } {
  const why = refusal(book, ask);
  if (why) return { refused: why };
  const pos = book.positions.find((p) => p.symbol === ask.symbol);
  const held = pos?.shares ?? 0;
  if (opens(ask.side)) {
    const amount = Math.min(ask.dollars ?? 0, power, room);
    if (room < MIN_ORDER) return { refused: "That's as much of it as this game allows." };
    if (amount < MIN_ORDER) return { refused: "Not enough to invest." };
    const shares = amount / price;
    const total = Math.abs(held) + shares;
    const avg = (Math.abs(held) * (pos?.avg ?? 0) + amount) / total;
    const long = ask.side === "buy";
    const charged = amount * fee;
    return {
      cash: book.cash + (long ? -amount : amount) - charged,
      position: { symbol: ask.symbol, shares: long ? total : -total, avg },
      shares,
      amount,
      realized: 0,
      fee: charged,
    };
  }
  const shares = Math.min(ask.shares ?? Math.abs(held), Math.abs(held));
  if (shares <= 0) return { refused: "Nothing to close." };
  const amount = shares * price;
  const long = ask.side === "sell";
  const left = Math.abs(held) - shares;
  const charged = amount * fee;
  const realized = (long ? shares * (price - pos!.avg) : shares * (pos!.avg - price)) - charged;
  return {
    cash: book.cash + (long ? amount : -amount) - charged,
    position: left < DUST ? null : { symbol: ask.symbol, shares: long ? left : -left, avg: pos!.avg },
    shares,
    amount,
    realized,
    fee: charged,
  };
}

// platform: Yahoo quotes a few markets in cents of their currency: London's GBp is a hundredth of a pound.
const MINOR: Record<string, [string, number]> = {
  GBp: ["GBP", 100],
  GBX: ["GBP", 100],
  ILA: ["ILS", 100],
  ZAc: ["ZAR", 100],
  ZAC: ["ZAR", 100],
};

export function fxPair(currency: string | undefined): string | null {
  if (!currency || currency === "USD") return null;
  const major = MINOR[currency]?.[0] ?? currency.toUpperCase();
  return major === "USD" ? null : `${major}USD=X`;
}

export function toUsd(currency: string | undefined, pairPrice: number | undefined): number | undefined {
  if (!fxPair(currency)) return 1;
  if (!pairPrice) return undefined;
  return pairPrice / (MINOR[currency!]?.[1] ?? 1);
}
