import { BALL_R, compile, inPoly, standable, v, type Course, type Vec } from "../engine";
import { hyp } from "../dmath";
import { lane } from "../wild";
import { Frame, seg, segGap, shifted, type Leg } from "./board";
import { certify, checkLine } from "./certify";

const GREEN = { r: 5.4, putt: 3, exits: [2.3, 1.7, 1.2], gap: 3.2, far: 26 };
const far = (a: Vec, b: Vec) => hyp(a.x - b.x, a.y - b.y);
const disc = (c: Vec, r: number, n = 40) => Array.from({ length: n }, (_, k) => new Frame(c, (k * 360) / n).at(r));
const edges = (poly: Vec[]): [Vec, Vec][] => poly.map((p, i) => [p, poly[(i + 1) % poly.length]]);

function clear(c: Course, at: Vec, r: number) {
  if (c.greens.some((g) => inPoly(at, g.poly) || edges(g.poly).some(([p, q]) => seg(at, p, q) < r))) return false;
  const w = c.wild;
  if (w?.traffic.some((t) => seg(at, ...lane(t)) < r)) return false;
  if (w?.platforms.some((p) => (p.kind === "disc" ? far(at, p.at) < r + p.r : seg(at, p.a, p.b) < r + ("hl" in p ? p.hl + p.hw : p.r))))
    return false;
  return !w?.planets?.some((p) => far(at, p.at) < r + p.r + 2) && !w?.tides.some((t) => edges(t.poly).some(([p, q]) => seg(at, p, q) < r));
}

function furniture(before: Course, cup: Vec, start: Vec) {
  const kept = <T extends { at: Vec; r: number }>(list: T[]) =>
    list.filter(
      (o) =>
        far(o.at, before.cup) < GREEN.r - o.r &&
        seg(o.at, before.cup, back(before, start, cup)) > o.r + 1.5 &&
        far(o.at, before.cup) > o.r + 1.6,
    );
  const by = v(cup.x - before.cup.x, cup.y - before.cup.y);
  const moved = <T extends { at: Vec }>(o: T): T => ({ ...o, at: v(o.at.x + by.x, o.at.y + by.y) });
  return { bumpers: kept(before.bumpers).map(moved), props: kept(before.props).map(moved) };
}
const back = (before: Course, start: Vec, cup: Vec) => v(before.cup.x + start.x - cup.x, before.cup.y + start.y - cup.y);

export type Joined = { course: Course; legs: Leg[]; green: { at: Vec; r: number } };

export function joinWild(before: Course, room: { course: Course; legs: Leg[] }): Joined | null {
  const w = compile(room.course);
  for (let dist = GREEN.r + GREEN.gap + 4; dist < GREEN.far; dist += 2)
    for (let deg = 90; deg < 450; deg += 15) {
      const cup = new Frame(room.course.tee, deg).at(dist);
      if (!clear(room.course, cup, GREEN.r + GREEN.gap)) continue;
      for (let turn = 0; turn < 360; turn += 30) {
        const aim = new Frame(room.course.tee, turn);
        const start = new Frame(cup, turn).at(-GREEN.putt);
        for (const out of GREEN.exits) {
          if (![0, 0.5, 1].every((u) => standable(w, aim.at(-out * u)))) continue;
          const exit = aim.at(-out);
          const made = joinAt(before, room, cup, start, exit, true) ?? joinAt(before, room, cup, start, exit, false);
          if (made) return made;
        }
      }
    }
  return null;
}

function joinAt(before: Course, room: { course: Course; legs: Leg[] }, cup: Vec, start: Vec, exit: Vec, dressed: boolean): Joined | null {
  const { course: c } = room;
  const legs: Leg[] = [
    { kind: "roll", from: start, to: cup, piece: "last green" },
    { kind: "portal", from: exit, to: c.tee, piece: "last green" },
    ...room.legs.map((g) => ({ ...g })),
  ];
  if (legs.slice(2).some((g) => g.kind !== "ride" && segGap(g.from, g.to, cup, start) < GREEN.r + 1)) return null;
  const poly = disc(cup, GREEN.r);
  const ground = before.surface ?? "green";
  const old = dressed ? furniture(before, cup, start) : { bumpers: [], props: [] };
  const out = <T extends { at: Vec; r: number }>(o: T) => seg(o.at, exit, c.tee) > o.r + 1.5;
  const next: Course = structuredClone({
    ...c,
    id: `${before.id}+${c.id}`,
    par: c.par + 1,
    tee: start,
    greens: [...c.greens, { poly, rim: false }],
    areas: [{ poly, theme: before.theme, surface: ground }],
    zones: ground === (c.surface ?? "green") ? c.zones : [...c.zones, { kind: ground, poly }],
    bumpers: [...c.bumpers.filter(out), ...old.bumpers],
    props: [...c.props.filter(out), ...old.props],
    portals: [...c.portals, { a: cup, b: exit, oneWay: true, hue: c.portals.length }],
    checkpoints: [c.tee, ...(c.checkpoints ?? [])],
  } as Course);
  const x0 = Math.min(0, cup.x - GREEN.r - 7),
    y0 = Math.min(0, cup.y - GREEN.r - 7);
  const w = Math.max(c.w, cup.x + GREEN.r + 7) - x0,
    h = Math.max(c.h, cup.y + GREEN.r + 7) - y0;
  const green = { at: v(cup.x - x0, cup.y - y0), r: GREEN.r - BALL_R };
  shifted(next, legs, -x0, -y0);
  next.w = w;
  next.h = h;
  if (checkLine(next, legs) || typeof certify(next, legs) === "string") return null;
  return { course: next, legs, green };
}
