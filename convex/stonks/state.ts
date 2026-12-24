import type { Position } from "./trade";

export type FinalPosition = Position & { price: number; name?: string };
export type Final = { u: string; cash: number; worth: number; positions: FinalPosition[] };
export type StonksState = { name: string; endsAt: number; out: string[]; final: Final[] };

const cents = (n: number) => Math.round(n * 100);

export function placings(state: Pick<StonksState, "out" | "final">): string[][] {
  const stayed = state.final.filter((f) => !state.out.includes(f.u)).sort((a, b) => b.worth - a.worth);
  const groups: Final[][] = [];
  for (const f of stayed) {
    const last = groups.at(-1);
    if (last && cents(last[0].worth) === cents(f.worth)) last.push(f);
    else groups.push([f]);
  }
  return [...groups.map((g) => g.map((f) => f.u)), ...[...state.out].reverse().map((u) => [u])];
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
export function timeLeft(endsAt: number, now: number) {
  const left = endsAt - now;
  if (left <= 0) return "Closing";
  if (left < HOUR) return `${Math.ceil(left / MINUTE)}m left`;
  if (left < DAY) return `${Math.round(left / HOUR)}h left`;
  const days = Math.round(left / DAY);
  return `${days} ${days === 1 ? "day" : "days"} left`;
}
