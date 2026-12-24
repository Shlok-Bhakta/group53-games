export const GAME_NAMES = [
  "Diamond Hands",
  "Paper Hands",
  "Dead Cat Bounce",
  "Buy High, Sell Low",
  "Short Squeeze",
  "Bull Trap",
  "Bear Hug",
  "Falling Knives",
  "Margin Call",
  "Priced In",
  "To the Moon",
  "Rug Pull",
  "Stop Loss",
  "Exit Liquidity",
  "Bag Holders",
  "Buy the Dip",
  "Fat Finger",
  "Golden Parachute",
  "Infinite Runway",
  "Soft Landing",
  "Irrational Exuberance",
  "Not Financial Advice",
] as const;

export function nameFor(taken: string[], random: () => number) {
  const free = GAME_NAMES.filter((n) => !taken.includes(n));
  const from = free.length ? free : GAME_NAMES;
  return from[Math.floor(random() * from.length)];
}
