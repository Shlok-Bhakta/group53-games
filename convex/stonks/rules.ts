import { opens, START_CASH, type Side } from "./trade";

export const ASSETS = ["stocks", "funds", "crypto", "futures", "currencies", "abroad"] as const;
export type Asset = (typeof ASSETS)[number];
export const ASSET_NAMES: Record<Asset, string> = {
  stocks: "Stocks",
  funds: "Funds",
  crypto: "Crypto",
  futures: "Futures",
  currencies: "Currencies",
  abroad: "Stocks abroad",
};

export type Rules = {
  cash: number;
  shorts: boolean;
  extended: boolean;
  leverage: number;
  assets: Asset[];
  cap: number | null;
  fee: number;
  minPrice: number;
  secret: boolean;
};

export const PRACTICE: Rules = {
  cash: START_CASH,
  shorts: true,
  extended: false,
  leverage: 1,
  assets: [...ASSETS],
  cap: null,
  fee: 0,
  minPrice: 0,
  secret: false,
};

const BASIS_POINTS = 10_000;

export const rulesFrom = (s: Record<string, number>): Rules => ({
  cash: s.cash,
  shorts: s.shorts === 1,
  extended: s.extended === 1,
  leverage: s.leverage,
  assets: ASSETS.filter((_, i) => (Math.floor(s.kinds / 2 ** i) & 1) === 1),
  cap: s.cap >= 100 ? null : s.cap / 100,
  fee: s.fee / BASIS_POINTS,
  minPrice: s.minPrice,
  secret: s.secret === 1,
});

type Listed = { symbol: string; type?: string; currency?: string; price?: number };

export function assetOf({ symbol, type, currency }: Listed): Asset {
  if (type === "CRYPTOCURRENCY" || (!type && /-USD$/.test(symbol))) return "crypto";
  if (type === "FUTURE" || symbol.endsWith("=F")) return "futures";
  if (type === "CURRENCY" || symbol.endsWith("=X")) return "currencies";
  if (type === "ETF" || type === "MUTUALFUND" || type === "INDEX" || symbol.startsWith("^")) return "funds";
  return currency && currency !== "USD" ? "abroad" : "stocks";
}

export function ruledOut(rules: Rules, side: Side, q: Listed): string | null {
  if (!opens(side)) return null;
  if (side === "short" && !rules.shorts) return "No shorting in this game.";
  const asset = assetOf(q);
  if (!rules.assets.includes(asset)) return `No ${ASSET_NAMES[asset].toLowerCase()} in this game.`;
  if (rules.minPrice && asset === "stocks" && q.price !== undefined && q.price < rules.minPrice)
    return `Nothing under $${rules.minPrice} in this game.`;
  return null;
}

export const roomFor = (rules: Rules, worth: number, inIt: number) =>
  rules.cap === null ? Infinity : Math.max(0, rules.cap * worth - Math.abs(inIt));

const MOST_MAINTENANCE = 0.25;
export const maintenance = (leverage: number) => Math.min(MOST_MAINTENANCE, 0.5 / leverage);
