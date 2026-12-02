import { GENS, OPS, standings, type CrunchState, type Landed, type Round } from "./engine";

const UNITS = ["", "K", "M", "B", "T", "Qa", "Qi"];

export function short(n: number): string {
  const x = Math.abs(n);
  if (x < 999.5) return Number.isInteger(n) || x >= 99.95 ? String(Math.round(n)) : n.toFixed(1);
  let unit = 0;
  let scaled = n;
  while (Math.abs(scaled) >= 999.5 && unit < UNITS.length - 1) {
    scaled /= 1000;
    unit++;
  }
  const digits = Math.abs(scaled) >= 99.95 ? 0 : Math.abs(scaled) >= 9.995 ? 1 : 2;
  return `${scaled.toFixed(digits)}${UNITS[unit]}`;
}

export const clock = (min: number) => (min >= 60 ? `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, "0")}m` : `${min}m`);

const whose = (name: string) => (name === "you" ? "your" : `${name}'s`);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function opLine(o: Landed, name: (seat: number) => string): string {
  const by = name(o.by);
  const them = name(o.target);
  if (o.blocked) return `${whose(by)} ${OPS[o.op].name} hit ${whose(them)} firewall`;
  if (o.op === "push")
    return o.took ? `${by} force-pushed ${them} for ${short(o.took)} lines` : `${whose(by)} Force Push found nothing to take from ${them}`;
  if (o.op === "conflict") return `${by} left ${them} a merge conflict`;
  if (o.op === "meeting") return `${by} booked ${o.took ?? 0} minutes of ${whose(them)} next sprint`;
  if (o.op === "poach")
    return o.took && o.gen !== undefined
      ? `${by} poached ${plural(o.took, GENS[o.gen].name)} from ${them}`
      : `${by} tried to poach from ${them}, who had nobody`;
  return `${by} put up a firewall`;
}

const cap = (t: string) => t[0].toUpperCase() + t.slice(1);
const ordinal = (n: number) => `${n}${n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th"}`;

export function placeOf(s: CrunchState, seat: number) {
  const groups = standings(s);
  let place = 1;
  for (const g of groups) {
    if (g.includes(seat)) return place;
    place += g.length;
  }
  return place;
}

export function sprintPush(s: CrunchState, seat: number, round: Round, names: string[]) {
  const name = (i: number) => (i === seat ? "you" : names[i]);
  const mine = round.ops.filter((o) => o.target === seat || o.by === seat);
  const lines = mine.map((o) => cap(opLine(o, name)));
  if (round.covered?.includes(seat)) lines.unshift("The intern covered your last sprint");
  const place = `You're ${ordinal(placeOf(s, seat))} with ${short(s.players[seat].score)} lines.`;
  const last = s.sprint >= s.rules.sprints - 1;
  return {
    title: last ? "The last sprint is up" : `Sprint ${s.sprint + 1} is up`,
    body: lines.length ? `${lines.join(". ")}. ${place}` : place,
  };
}
