import type { ModeKey, Settings } from "../../../convex/modes";
import { ASSET_NAMES, ASSETS, maintenance, rulesFrom } from "../../../convex/stonks/rules";

const dollars = (n: number) => `$${n.toLocaleString("en-US")}`;
const percent = (n: number) => `${Number((n * 100).toFixed(1))}%`;

const FILLS =
  "An order fills at the first trade after you place it, not at the price on screen. You can also set a price, and it waits until the market gets there.";
const SHORTS = "Think it'll fall? Short it: you sell first and buy it back later.";

export const PRACTICE_RULES = [
  "Everyone has $10,000 of paper money and no deadline. Nothing here counts for a game or your rating.",
  "Buy or sell anything on Yahoo Finance: stocks, funds, crypto.",
  `${FILLS} If the market's closed, it waits for the open.`,
  SHORTS,
  "There's no borrowing. Each dollar of net worth backs one dollar of positions, long or short.",
];

export function stonksRules(_mode: ModeKey, settings: Settings): string[] {
  const r = rulesFrom(settings);
  const banned = ASSETS.filter((a) => !r.assets.includes(a)).map((a) => ASSET_NAMES[a].toLowerCase());
  const length = settings.days === 1 ? "a day" : `${settings.days} days`;
  return [
    `Everyone starts with ${dollars(r.cash)} of paper money and trades the real market. The highest net worth at the closing bell wins.`,
    `A game lasts ${length}, then runs to the next 4 PM close in New York. Everything you hold is sold at that price.`,
    banned.length === 0
      ? "Buy or sell anything on Yahoo Finance: stocks, funds, crypto, futures, currencies."
      : r.assets.length === 0
        ? "Nothing's allowed, so nobody can lose."
        : `Buy or sell anything on Yahoo Finance except ${banned.join(", ")}.`,
    FILLS,
    r.extended
      ? "After hours counts: US orders also fill from 4 AM to 8 PM New York time."
      : "US stocks trade from 9:30 AM to 4 PM New York time. Orders placed outside that wait for the open.",
    r.shorts ? SHORTS : "No shorting.",
    r.leverage > 1
      ? `You can hold up to ${r.leverage}× your net worth. Fall below ${percent(maintenance(r.leverage))} of what you're holding and your broker sells your biggest position.`
      : "There's no borrowing. Each dollar of net worth backs one dollar of positions.",
    ...(r.cap === null ? [] : [`No more than ${percent(r.cap)} of your net worth can go into one thing.`]),
    ...(r.minPrice ? [`No stocks under ${dollars(r.minPrice)}.`] : []),
    ...(r.fee ? [`Every trade costs ${percent(r.fee)}, buying and selling.`] : []),
    ...(r.secret ? ["Everyone sees your net worth, but not what you hold or trade until the end."] : []),
  ];
}
