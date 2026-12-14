import { compile, groundAt, HAZARDS, inPoly, v, type Area, type Course, type Ground, type Mover, type Vec, type Zone } from "./engine";
import { hyp } from "./dmath";
import { Field, G, capsule, trace } from "./field";
import { framed, polySdf, problems } from "./gen";
import { withTees } from "./holes";
import { playHole, TIMING } from "./bot";

const UP = v(0, -1);
const CORRIDOR = { hw: 2.2, gap: 3, from: 1.2, step: 1, far: 60, reach: 90 };
const PROBE = 0.25;
const SPAN = 1;
const TRIP = 1;
const DOOR_CYCLE = { period: 3.6, shut: 0.45 };

const turned = (p: Vec, k: number): Vec => (k === 0 ? v(p.x, p.y) : k === 1 ? v(-p.y, p.x) : k === 2 ? v(-p.x, -p.y) : v(p.y, -p.x));

function placed(c: Course, k: number, by: Vec): Course {
  const at = (p: Vec) => {
    const q = turned(p, k);
    return v(q.x + by.x, q.y + by.y);
  };
  const poly = (ps: Vec[]) => ps.map(at);
  const zone = (z: Zone): Zone =>
    z.kind === "mound"
      ? { ...z, poly: poly(z.poly), center: at(z.center), ...(z.to ? { to: at(z.to) } : {}) }
      : "dir" in z
        ? { ...z, poly: poly(z.poly), dir: turned(z.dir, k) }
        : { ...z, poly: poly(z.poly) };
  const mover = (m: Mover): Mover =>
    m.kind === "spinner"
      ? { ...m, at: at(m.at) }
      : m.kind === "slider"
        ? { ...m, a: at(m.a), b: at(m.b), size: k % 2 ? v(m.size.y, m.size.x) : m.size }
        : m.kind === "sweeper"
          ? { ...m, at: at(m.at), dir: turned(m.dir, k) }
          : m.kind === "door"
            ? { ...m, a: at(m.a), b: at(m.b) }
            : { ...m, hub: at(m.hub), mouth: [at(m.mouth[0]), at(m.mouth[1])] };
  const area = (a: Area): Area => ({ ...a, poly: poly(a.poly), ...(a.fade ? { fade: [at(a.fade[0]), at(a.fade[1])] } : {}) });
  return {
    ...c,
    tee: at(c.tee),
    cup: at(c.cup),
    tees: [],
    ...(c.wind ? { wind: { ...c.wind, dir: turned(c.wind.dir, k) } } : {}),
    greens: c.greens.map((g) => ({ ...g, poly: poly(g.poly) })),
    zones: c.zones.map(zone),
    walls: c.walls.map((w) => ({ ...w, pts: poly(w.pts) })),
    blocks: c.blocks.map((b) => ({ ...b, poly: poly(b.poly) })),
    props: c.props.map((p) => ({ ...p, at: at(p.at) })),
    bumpers: c.bumpers.map((b) => ({ ...b, at: at(b.at) })),
    movers: c.movers.map(mover),
    portals: c.portals.map((p) => ({ a: at(p.a), b: at(p.b) })),
    wells: c.wells.map((w) => ({ ...w, at: at(w.at) })),
    lamps: poly(c.lamps),
    boxes: poly(c.boxes),
    mines: poly(c.mines ?? []),
    ...(c.checkpoints ? { checkpoints: poly(c.checkpoints) } : {}),
    ...(c.areas ? { areas: c.areas.map(area) } : {}),
  };
}

export const asPlayed = (room: Course, hole: Course) => placed(room, hole.turned ?? 0, v(0, 0));

const boardsOf = (c: Course) => c.greens.map((g) => g.poly);
const TEE_ROOM = 2.6;
const graded = (z: Zone) => z.kind === "mound" || z.kind === "slope";
const tilts = (z: Zone, at: Vec) =>
  graded(z) &&
  [v(0, 0), v(TEE_ROOM, 0), v(-TEE_ROOM, 0), v(0, TEE_ROOM), v(0, -TEE_ROOM)].some((o) => inPoly(v(at.x + o.x, at.y + o.y), z.poly));
const groundOf = (c: Course): Ground => c.surface ?? "green";

const depths = (boards: Vec[][]) =>
  boards.map((poly) => ({ poly, depth: boards.filter((o) => o !== poly && inPoly(poly[0], o)).length })).sort((x, y) => x.depth - y.depth);

function ownGround(a: Course, b: Course): Zone[] {
  if (groundOf(a) === groundOf(b)) return [];
  return depths(boardsOf(a)).map(({ poly, depth }) => ({ kind: depth % 2 ? b.off : groundOf(a), poly }));
}

function ownLook(a: Course, b: Course, fade: [Vec, Vec]): Area[] | null {
  if (a.theme === b.theme && groundOf(a) === groundOf(b)) return null;
  return depths(boardsOf(a))
    .filter(({ depth }) => depth === 0)
    .map(({ poly }) => ({ poly, theme: a.theme, ...(a.surface ? { surface: a.surface } : {}), fade }));
}

function along(polys: Vec[][]): Vec[] {
  const out: Vec[] = [];
  for (const poly of polys)
    poly.forEach((a, i) => {
      const b = poly[(i + 1) % poly.length];
      const n = Math.max(1, Math.ceil(hyp(b.x - a.x, b.y - a.y) / SPAN));
      for (let k = 0; k < n; k++) out.push(v(a.x + ((b.x - a.x) * k) / n, a.y + ((b.y - a.y) * k) / n));
    });
  return out;
}

function arrival(from: Vec, to: Vec, boards: Vec[][]): Vec {
  const L = hyp(to.x - from.x, to.y - from.y);
  for (let t = 0; t < L; t += PROBE) {
    const p = v(from.x + ((to.x - from.x) * t) / L, from.y + ((to.y - from.y) * t) / L);
    if (polySdf(boards, p.x, p.y) > 0) return p;
  }
  return v(to.x, to.y);
}

function wayOut(a: Course, d: Vec): { out: number; dry: boolean; flat: boolean } | null {
  const boards = boardsOf(a);
  const w = compile(a);
  const grades = a.zones.filter((z) => graded(z) && !tilts(z, a.cup));
  let out = -1,
    dry = true,
    flat = true;
  for (let t = PROBE; t < CORRIDOR.reach; t += PROBE) {
    const p = v(a.cup.x + d.x * t, a.cup.y + d.y * t);
    const inside = polySdf(boards, p.x, p.y) > 0;
    if (out < 0 && inside && HAZARDS.includes(groundAt(w, p))) dry = false;
    if (out < 0 && inside && grades.some((z) => inPoly(p, z.poly))) flat = false;
    if (out < 0 && !inside) out = t;
    else if (out >= 0 && inside) return null;
  }
  return out < 0 ? null : { out, dry, flat };
}

function joinedAlong(a: Course, b: Course, k: number, d: Vec, out: number): Course | string {
  const turnedB = placed(b, k, v(0, 0));
  const aBoards = boardsOf(a),
    aEdge = along(aBoards);
  let room: Course | null = null;
  for (let far = out + CORRIDOR.gap + 3; far <= out + CORRIDOR.far && !room; far += CORRIDOR.step) {
    const by = v(a.cup.x + d.x * far - turnedB.tee.x, a.cup.y + d.y * far - turnedB.tee.y);
    const there = boardsOf(turnedB).map((poly) => poly.map((p) => v(p.x + by.x, p.y + by.y)));
    const clear =
      along(there).every((p) => polySdf(aBoards, p.x, p.y) <= -CORRIDOR.gap) &&
      aEdge.every((p) => polySdf(there, p.x, p.y) <= -CORRIDOR.gap);
    if (clear) room = placed(b, k, by);
  }
  if (!room) return "no room for the next one";
  const bBoards = boardsOf(room);
  const from = v(a.cup.x + d.x * CORRIDOR.from, a.cup.y + d.y * CORRIDOR.from);
  const hall = capsule(from, room.tee, CORRIDOR.hw, CORRIDOR.hw);
  const all = [...aBoards, ...bBoards, [from, room.tee]].flat();
  const x0 = Math.min(...all.map((p) => p.x)) - CORRIDOR.hw - 2,
    y0 = Math.min(...all.map((p) => p.y)) - CORRIDOR.hw - 2,
    x1 = Math.max(...all.map((p) => p.x)) + CORRIDOR.hw + 2,
    y1 = Math.max(...all.map((p) => p.y)) + CORRIDOR.hw + 2;
  const F = new Field(x0, y0, Math.ceil((x1 - x0) / G) + 1, Math.ceil((y1 - y0) / G) + 1);
  for (const boards of [aBoards, bBoards]) {
    const xs = boards.flat().map((p) => p.x),
      ys = boards.flat().map((p) => p.y);
    F.apply([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], (x, y) => polySdf(boards, x, y));
  }
  F.apply(hall.bb, hall.f);
  const side = v(-d.y * CORRIDOR.hw, d.x * CORRIDOR.hw);
  const door = (t: number): [Vec, Vec] => {
    const m = v(a.cup.x + d.x * t, a.cup.y + d.y * t);
    return [v(m.x - side.x, m.y - side.y), v(m.x + side.x, m.y + side.y)];
  };
  const mid = v((a.cup.x + d.x * out + room.tee.x) / 2, (a.cup.y + d.y * out + room.tee.y) / 2);
  const gate = door(out);
  const doorway = v(a.cup.x + d.x * out, a.cup.y + d.y * out);
  const look = ownLook(a, room, [doorway, arrival(doorway, room.tee, bBoards)]);
  const joined: Course = {
    ...room,
    par: b.par + TRIP,
    tee: v(a.cup.x, a.cup.y),
    greens: trace(F).map((poly) => ({ poly })),
    zones: [...ownGround(a, room), ...a.zones.filter((z) => !tilts(z, a.cup)), ...room.zones],
    walls: [...a.walls, ...room.walls],
    blocks: [...a.blocks, ...room.blocks],
    props: [...a.props, ...room.props],
    bumpers: [...a.bumpers, ...room.bumpers],
    movers: [...a.movers, ...room.movers, { kind: "door", a: gate[0], b: gate[1], ...DOOR_CYCLE }],
    portals: [...a.portals, ...room.portals],
    wells: [...a.wells, ...room.wells],
    mines: [...(a.mines ?? []), ...(room.mines ?? [])],
    boxes: [...room.boxes, mid],
    gates: [gate],
    checkpoints: [v(room.tee.x, room.tee.y)],
    ...(look ? { areas: look } : {}),
  };
  const made = withTees(framed(joined));
  const ramps = made.zones.some((z) => z.kind === "ramp");
  const why = problems(made, ramps);
  if (why) return why;
  const strokes = playHole(made, compile(made), {
    limit: made.par + 4,
    angles: 16,
    powers: [0.14, 0.24, 0.36, 0.5, 0.66, 0.84, 1],
    timing: { start: 0, waits: TIMING.waits },
  });
  return strokes === null ? "the bot couldn't get there" : made;
}

export function joinRooms(a: Course, b: Course, debug?: (msg: string) => void): Course {
  const ways = [0, 1, 2, 3]
    .flatMap((k) => {
      const d = turned(UP, k);
      const way = wayOut(a, d);
      return way ? [{ k, d, ...way }] : [];
    })
    .sort((x, y) => Number(y.dry) - Number(x.dry) || Number(y.flat) - Number(x.flat) || x.out - y.out || x.k - y.k);
  for (const { k, d, out } of ways) {
    const made = joinedAlong(a, b, k, d, out);
    if (typeof made !== "string") return { ...made, id: b.id, turned: k };
    debug?.(`${b.name}, way ${k}: ${made}`);
  }
  return b;
}
