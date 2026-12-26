import { POWERS, compile, groundAt, HAZARDS, inPoly, rng, type Course, type Power, type Vec } from "./engine";
import { hyp } from "./dmath";
import { COURSES, worldOf } from "./holes";
import { checkpointsFor } from "./checkpoints";
import { MIXED } from "./biomes";
import { joinWild } from "./wilds/join";
import { FINALE, wildRoom } from "./wilds/room";
import { maskOn, type Settings } from "../modes";

export const holeKey = (matchId: string, n: number) => `m:${matchId}:${n}`;

export const holeCount = (s: Settings) => s.holes ?? 9;

function handmade(s: Settings, n: number): Course {
  const first = s.course === 2 ? COURSES[1] : COURSES[0];
  const all = s.holes === 18 ? [...first.holes, ...COURSES.find((c) => c !== first)!.holes] : first.holes;
  return all[n % all.length];
}

export function powersOf(s: Settings): Power[] | undefined {
  const mask = s.items ?? (1 << POWERS.length) - 1;
  const on = POWERS.filter((_, i) => maskOn(mask, i));
  return on.length === POWERS.length || on.length === 0 ? undefined : on;
}

function boxesFor(c: Course, level: number, seed: number): Vec[] {
  if (level === 0) return [];
  if (level === 1) return c.boxes.filter((_, i) => i % 2 === 0);
  if (level === 2) return c.boxes;
  const w = worldOf(c);
  const r = rng(seed);
  const extra: Vec[] = [];
  const want = Math.max(2, c.boxes.length);
  const busy = [c.tee, c.cup, ...c.boxes, ...(c.mines ?? []), ...c.bumpers.map((b) => b.at), ...c.props.map((p) => p.at)];
  for (let i = 0; i < 400 && extra.length < want; i++) {
    const p = { x: r() * c.w, y: r() * c.h };
    const g = groundAt(w, p);
    if (HAZARDS.includes(g) || g === "sand" || g === "rough") continue;
    if (!c.greens.some((gr) => inPoly(p, gr.poly))) continue;
    if (c.zones.some((z) => (z.kind === "boost" || z.kind === "ramp") && inPoly(p, z.poly))) continue;
    if ([...busy, ...extra].some((q) => hyp(q.x - p.x, q.y - p.y) < 3)) continue;
    if (
      w.segs.some((sg) => {
        const dx = sg.b.x - sg.a.x,
          dy = sg.b.y - sg.a.y,
          l2 = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, ((p.x - sg.a.x) * dx + (p.y - sg.a.y) * dy) / l2));
        return hyp(p.x - sg.a.x - dx * t, p.y - sg.a.y - dy * t) < sg.r + 1.2;
      })
    )
      continue;
    extra.push(p);
  }
  return [...c.boxes, ...extra];
}

const GENERATOR = 6;
export const genKey = (s: Settings) => `g${GENERATOR}:${s.seed ?? 1}:${s.biome ?? MIXED}:${s.mega ?? 1}`;

export const slotOf = (s: Settings, n: number) => (s.mega !== 0 && n > 0 && n === holeCount(s) - 1 ? FINALE : n);
export const roomOf = (s: Settings, n: number) => wildRoom({ seed: s.seed ?? 1, biome: s.biome ?? MIXED, slot: slotOf(s, n) });
const chained = (s: Settings, n: number) => s.chain === 1 && s.course === 0 && n > 0;

function stocked(c: Course, level: number, seed: number, powers: Power[] | undefined): Course {
  const wild = c.wild;
  if (!wild) return { ...c, boxes: boxesFor(c, level, seed) };
  const stock = wild.stock ?? {};
  const allowed = (p: Power) => level > 0 && (!powers || powers.includes(p));
  const kept = c.boxes.flatMap((at, i) => (level > 1 || (level === 1 && (stock[i] ? allowed(stock[i]) : i % 2 === 0)) ? [{ at, i }] : []));
  const extra = level === 3 ? boxesFor(c, 3, seed).slice(c.boxes.length) : [];
  return {
    ...c,
    boxes: [...kept.map((k) => k.at), ...extra],
    wild: {
      ...wild,
      stock: Object.fromEntries(kept.flatMap(({ i }, at) => (stock[i] && allowed(stock[i]) ? [[at, stock[i]]] : []))),
      signs: wild.signs?.filter((k) => allowed(k.item)),
    },
  };
}

export function buildHole(s: Settings, n: number, key: string, made?: Course, before?: Course | null): Course {
  const seed = s.seed ?? 1;
  const room = s.course === 0 ? (made ?? roomOf(s, n)) : handmade(s, n);
  const from = chained(s, n) ? (before ?? roomOf(s, n - 1)) : null;
  const base = (from && joinWild(from, room)) ?? room;
  const powers = powersOf(s);
  const out: Course = { ...stocked(base, s.boxes ?? 2, seed * 31 + n, powers), id: key, ...(powers ? { powers } : {}) };
  return { ...out, checkpoints: base.checkpoints ?? checkpointsFor(out, compile(out)) };
}
