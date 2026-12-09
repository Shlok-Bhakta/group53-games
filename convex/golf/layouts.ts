import { v, type Bumper, type Vec, type Wall, type Zone } from "./engine";
import { datan2, dcos, dsin } from "./dmath";
import { blob, circle, rect, rrect } from "./shapes";
import { along, box, capsule, curve, disk, type Layout, type Rand } from "./field";

export const LAYOUTS = {
  straight: ({ R, chance }: Rand, len: number): Layout => {
    const w = R(3.5, 5),
      Lh = 18 + len * 16;
    const bulge = chance(0.5) ? R(1.5, 4) : 0;
    const legs = [{ a: v(0, 0), b: v(0, -Lh), hw: w }];
    return {
      kind: "straight",
      path: along([
        { x: 0, y: 0, hw: w },
        { x: 0, y: -Lh, hw: w },
      ]),
      legs,
      rooms: bulge ? [{ c: v(0, -Lh / 2), r: w + bulge - 1.5 }] : [],
      draw: (F) => {
        const b = box(v(0, 0), v(0, -Lh), w, 2.8, 2.8, R(0.5, 1.5));
        F.apply(b.bb, b.f);
        if (bulge) {
          const d = chance(0.5) ? disk(v(0, -Lh / 2), w + bulge) : box(v(0, -Lh / 2 + 4), v(0, -Lh / 2 - 4), w + bulge, 0, 0, 1.5);
          F.apply(d.bb, d.f);
        }
      },
    };
  },
  dogleg: ({ R, pick }: Rand, len: number): Layout => {
    const w1 = R(3.5, 4.8),
      w2 = R(3.5, 4.8),
      side = pick([-1, 1]);
    const L1 = 14 + len * 12,
      L2 = 10 + len * 8;
    const j = v(0, -L1),
      end = v(side * L2, -L1);
    const round = R(0.3, 1.2);
    return {
      kind: "dogleg",
      path: along([
        { x: 0, y: 0, hw: w1 },
        { ...j, hw: w1 },
        { ...end, hw: w2 },
      ]),
      legs: [
        { a: v(0, 0), b: j, hw: w1 },
        { a: j, b: end, hw: w2 },
      ],
      rooms: [{ c: j, r: Math.min(w1, w2) }],
      draw: (F) => {
        for (const b of [box(v(0, 0), j, w1, 2.8, w2, round), box(j, end, w2, w1, 2.8, round)]) F.apply(b.bb, b.f);
      },
    };
  },
  zbend: ({ R, pick }: Rand, len: number): Layout => {
    const w = R(3.4, 4.5),
      side = pick([-1, 1]);
    const L1 = 9 + len * 6,
      L2 = 9 + len * 6,
      L3 = 9 + len * 6;
    const a = v(0, 0),
      b = v(0, -L1),
      c = v(side * L2, -L1),
      d = v(side * L2, -L1 - L3);
    const round = R(0.3, 1);
    return {
      kind: "zbend",
      path: along([
        { ...a, hw: w },
        { ...b, hw: w },
        { ...c, hw: w },
        { ...d, hw: w },
      ]),
      legs: [
        { a, b, hw: w },
        { a: b, b: c, hw: w },
        { a: c, b: d, hw: w },
      ],
      rooms: [],
      draw: (F) => {
        for (const x of [box(a, b, w, 2.8, w, round), box(b, c, w, w, w, round), box(c, d, w, w, 2.8, round)]) F.apply(x.bb, x.f);
      },
    };
  },
  hairpin: ({ R, pick }: Rand, len: number): Layout => {
    const w = R(3.2, 4.2),
      gap = R(1.5, 4),
      side = pick([-1, 1]);
    const Lh = 16 + len * 12,
      D = (2 * w + gap) * side,
      top = -Lh;
    const a = v(0, 0),
      b = v(0, top),
      c = v(D, top),
      d = v(D, -2);
    return {
      kind: "hairpin",
      path: along([
        { ...a, hw: w },
        { ...b, hw: w },
        { ...c, hw: w },
        { ...d, hw: w },
      ]),
      legs: [
        { a, b, hw: w },
        { a: c, b: d, hw: w },
      ],
      rooms: [{ c: v(D / 2, top), r: w }],
      draw: (F) => {
        const r = R(0.5, 2.5);
        for (const x of [box(a, b, w, 2.8, w, r), box(b, c, w, w, w, r), box(c, d, w, w, 2.8, r)]) F.apply(x.bb, x.f);
      },
    };
  },
  snake: ({ R, pick }: Rand, len: number): Layout => {
    const w = R(3.2, 4.2),
      side = pick([-1, 1]),
      Lh = 22 + len * 14,
      sway = R(4, 8);
    const ctl = [
      { x: 0, y: 0, hw: w },
      { x: side * sway, y: -Lh * 0.33, hw: w },
      { x: -side * sway, y: -Lh * 0.66, hw: w },
      { x: side * R(0, 3), y: -Lh, hw: w + R(0, 1.5) },
    ];
    const pts = curve(ctl);
    return {
      kind: "snake",
      path: along(pts),
      legs: [],
      rooms: [],
      draw: (F) => {
        for (let i = 1; i < pts.length; i++) {
          const x = capsule(pts[i - 1], pts[i], pts[i - 1].hw, pts[i].hw);
          F.apply(x.bb, x.f);
        }
        const t = box(v(0, 2.5), v(0, -2), w, 0.5, 0.5, 1);
        F.apply(t.bb, t.f);
      },
    };
  },
  crown: ({ R, r }: Rand, len: number): Layout => {
    const stem = R(2.8, 3.5),
      Lh = 12 + len * 10,
      rad = R(7.5, 9.5),
      c = v(0, -Lh - rad + 1.5);
    const ring = rad * R(0.38, 0.52),
      n = [6, 7, 8, 9][Math.floor(r() * 4)],
      gapAt = Math.PI / 2 + (r() - 0.5) * 1.6,
      gap = R(0.45, 0.9);
    const half = r() < 0.25,
      br = R(0.65, 0.9);
    const bumpers: Bumper[] = [];
    for (let k = 0; k < n; k++) {
      const a = -Math.PI / 2 + (k * Math.PI * 2) / n + (half ? 0 : R(-0.08, 0.08));
      const da = Math.abs(((a - -gapAt + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
      if (da < gap || (half && da > Math.PI * 0.62)) continue;
      bumpers.push({ at: v(c.x + dcos(a) * ring, c.y + dsin(a) * ring), r: br, kick: 5 });
    }
    if (r() < 0.4)
      for (const side of [-1, 1]) {
        const a = Math.PI / 2 + side * R(0.5, 0.9);
        bumpers.push({ at: v(c.x + dcos(a) * (rad - 2.4), c.y + dsin(a) * (rad - 2.4)), r: 0.75, kick: 5 });
      }
    return {
      kind: "crown",
      path: along([
        { x: 0, y: 0, hw: stem },
        { x: 0, y: -Lh, hw: stem },
        { ...c, hw: 3 },
      ]),
      legs: [{ a: v(0, 0), b: v(0, -Lh + 2), hw: stem }],
      rooms: [],
      bumpers,
      draw: (F) => {
        const s = box(v(0, 0), v(0, -Lh), stem, 2.8, 2, 0.8);
        F.apply(s.bb, s.f);
        const d = disk(c, rad);
        F.apply(d.bb, d.f);
      },
    };
  },
  table: ({ R }: Rand, len: number): Layout => {
    const hw = R(6.5, 9),
      Lh = 20 + len * 10;
    return {
      kind: "table",
      path: along([
        { x: 0, y: 0, hw: 3.5 },
        { x: 0, y: -Lh, hw: 3.5 },
      ]),
      legs: [],
      rooms: [
        { c: v(0, -Lh * 0.5), r: hw - 2 },
        { c: v(0, -Lh * 0.25), r: hw - 2.5 },
        { c: v(0, -Lh * 0.75), r: hw - 2.5 },
      ],
      draw: (F) => {
        const b = box(v(0, 0), v(0, -Lh), hw, 3, 3, R(2, 4));
        F.apply(b.bb, b.f);
      },
    };
  },
  islands: ({ R, pick }: Rand, len: number): Layout => {
    const n = len > 0.5 ? 3 : 2;
    const pts: (Vec & { hw: number })[] = [];
    const isl: { a: Vec; b: Vec; hw: number }[] = [];
    let y = 0,
      x = 0;
    const zones: Zone[] = [];
    for (let k = 0; k < n; k++) {
      const hw = R(3.8, 5),
        Lk = k === n - 1 ? R(9, 12) : R(10, 13);
      const a = v(x, y),
        b = v(x, y - Lk);
      isl.push({ a, b, hw });
      pts.push({ ...a, hw }, { ...b, hw });
      if (k < n - 1) {
        zones.push(
          { kind: "boost", poly: rect(x - 1.3, b.y + 4.4, 2.6, 2.6), dir: v(0, -1), strength: 45 },
          { kind: "ramp", poly: rect(x - 1.5, b.y - RAMP_TO_RIM, 3, 3), dir: v(0, -1), lift: 0.6 },
        );
        y = b.y - R(4, 6) - 2.8 * 2;
        x += pick([-1, 0, 1]) * R(0, 2.5);
      }
    }
    return {
      kind: "islands",
      path: along(pts),
      legs: [],
      rooms: [],
      zones,
      ramps: true,
      draw: (F) => {
        for (const s of isl) {
          const b = box(s.a, s.b, s.hw, 2.8, 2.8, R(0.5, 2));
          F.apply(b.bb, b.f);
        }
      },
    };
  },
  zigzag: ({ R, pick }: Rand, len: number): Layout => {
    const w = R(3.3, 4.2),
      side = pick([-1, 1]),
      step = 8 + len * 5,
      legs = len > 0.5 ? 3 : 2;
    const pts: (Vec & { hw: number })[] = [
      { x: 0, y: 0, hw: w },
      { x: 0, y: -4, hw: w },
    ];
    let x = 0,
      y = -4;
    for (let k = 0; k < legs; k++) {
      x += (k % 2 ? -side : side) * step;
      y -= step;
      pts.push({ x, y, hw: w });
    }
    pts.push({ x, y: y - 4, hw: w });
    return {
      kind: "zigzag",
      path: along(pts),
      legs: pts
        .slice(1, -1)
        .map((p, i) => ({ a: p, b: pts[i + 2], hw: w }))
        .slice(0, legs),
      rooms: [],
      draw: (F) => {
        for (let i = 1; i < pts.length; i++) {
          const b = box(pts[i - 1], pts[i], w, i === 1 ? 2.8 : 0, i === pts.length - 1 ? 2.8 : 0, 0);
          F.apply(b.bb, b.f);
        }
        for (const p of pts.slice(1, -1)) {
          const d = disk(p, w);
          F.apply(d.bb, d.f);
        }
      },
    };
  },
  plinko: ({ R, pick, chance }: Rand, len: number): Layout => {
    const hw = R(6.5, 8),
      rows = len > 0.5 ? 6 : 5;
    const shelf = 5.5,
      fall = rows * PEG_ROWS + 1.5,
      Lh = shelf + fall + 4;
    const reach = hw - 1.9,
      cols = Math.floor((reach * 2) / PEG_COLS);
    const bumpers: Bumper[] = [];
    for (let k = 0; k < rows; k++)
      for (let i = 0; i <= cols; i++) {
        const x = (i - cols / 2 + (k % 2 ? 0.5 : 0)) * PEG_COLS;
        if (Math.abs(x) <= reach) bumpers.push({ at: v(x, -(shelf + 1.6 + k * PEG_ROWS)), r: 0.5, kick: 2 });
      }
    const cup = v(pick([-1, 0, 1]) * R(1.5, hw - 3.2), -Lh);
    const zones: Zone[] = [
      { kind: "slope", poly: rect(-hw - 1, -(shelf + fall), hw * 2 + 2, fall), dir: v(0, -1), strength: R(6, 8) },
      { kind: "mound", poly: circle(cup.x, cup.y, 3, 20), center: cup, radius: 3, strength: -R(3.5, 5) },
    ];
    if (chance(0.6))
      for (const side of [-1, 1]) {
        const at = v(side * (hw - 1.8), -Lh - 0.6);
        if (Math.abs(at.x - cup.x) > 4.6) zones.push({ kind: "sand", poly: blob(at.x, at.y, 1.5, 1.3, Math.floor(R(1, 99)), 0.12, 18) });
      }
    return {
      kind: "plinko",
      path: along([
        { x: 0, y: 0, hw },
        { x: 0, y: -Lh * 0.5, hw },
        { ...cup, hw },
      ]),
      legs: [],
      rooms: [],
      bumpers,
      zones,
      noObstacles: true,
      draw: (F) => {
        const b = box(v(0, 0), v(0, -Lh), hw, 2.8, 2.8, R(1, 2.5));
        F.apply(b.bb, b.f);
      },
    };
  },
  arena: ({ R, pick, chance }: Rand, len: number): Layout => {
    const hw = R(9, 12),
      Lh = 20 + len * 10,
      side = pick([-1, 1]);
    const cup = v(side * R(1, hw - 3.6), -Lh + R(0, 2.5));
    const mid = v(-side * R(1, hw * 0.45), -Lh * R(0.45, 0.58));
    const across = hw * R(0.42, 0.6);
    const what = pick(["bar", "chevron", "corner", "bar"]);
    const wall = (pts: Vec[]): Wall => ({ pts, w: 0.5, h: 0.6, style: "wood" });
    const bx = side * R(0, hw * 0.25),
      by = -Lh * R(0.42, 0.55);
    const walls: Wall[] =
      what === "bar"
        ? [wall([v(bx - across, by + R(-1.5, 1.5)), v(bx + across, by + R(-1.5, 1.5))])]
        : what === "chevron"
          ? [wall([v(bx - across, by - across * 0.55), v(bx, by + across * 0.25), v(bx + across, by - across * 0.55)])]
          : [wall([v(cup.x - side * 3.4, cup.y + 4.6), v(cup.x + side * 2.6, cup.y + 4.6), v(cup.x + side * 2.6, cup.y - 0.5)])];
    const bulge = chance(0.6) ? { c: v(-side * hw * 0.7, -Lh * R(0.3, 0.7)), r: R(4.5, 6.5) } : null;
    return {
      kind: "arena",
      path: along([
        { x: 0, y: 0, hw: hw * 0.55 },
        { ...mid, hw: hw * 0.55 },
        { ...cup, hw: hw * 0.4 },
      ]),
      legs: [],
      rooms: [
        { c: v(-hw * 0.5, -Lh * 0.28), r: hw * 0.36 },
        { c: v(hw * 0.5, -Lh * 0.3), r: hw * 0.36 },
        { c: v(-side * hw * 0.45, -Lh * 0.75), r: hw * 0.36 },
      ],
      walls,
      keep: walls.flatMap((w) =>
        w.pts.slice(1).flatMap((to, i) => {
          const from = w.pts[i];
          const n = Math.max(1, Math.ceil(Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y)) / WALL_ROOM));
          return Array.from({ length: n + 1 }, (_, k) => ({
            c: v(from.x + ((to.x - from.x) * k) / n, from.y + ((to.y - from.y) * k) / n),
            r: 1.5,
          }));
        }),
      ),
      menu: [
        "bumper",
        "bumper",
        "cluster",
        "cluster",
        "posts",
        "posts",
        "deflector",
        "pond",
        "sand",
        "mound",
        "mines",
        "spinner",
        "pad",
        "pit",
      ],
      extra: 3,
      draw: (F) => {
        const b = box(v(0, 0), v(0, -Lh), hw, 3, 3, R(2, 5));
        F.apply(b.bb, b.f);
        if (bulge) {
          const d = disk(bulge.c, bulge.r);
          F.apply(d.bb, d.f);
        }
      },
    };
  },
  horseshoe: ({ R, pick }: Rand, len: number): Layout => {
    const lane = R(3.4, 4.4),
      gap = R(2.2, 3.4),
      side = pick([-1, 1]);
    const Lh = 15 + len * 10,
      D = side * (lane + gap) * 2;
    const a = v(0, 0),
      b = v(0, -Lh),
      c = v(D, -Lh),
      d = v(D, -1);
    const lake = pill(v(D / 2, 9), v(D / 2, -Lh + lane + gap), gap, 8);
    return {
      kind: "horseshoe",
      path: along([
        { ...a, hw: lane },
        { ...b, hw: lane },
        { ...c, hw: lane },
        { ...d, hw: lane },
      ]),
      legs: [
        { a, b, hw: lane },
        { a: c, b: d, hw: lane },
      ],
      rooms: [{ c: v(D / 2, -Lh - lane * 0.2), r: lane }],
      zones: [{ kind: "water", poly: lake }],
      keep: [{ c: v(D / 2, -Lh / 2), r: gap + 0.5 }],
      menu: ["bumper", "bumper", "baffle", "sand", "posts", "slope", "rise", "mound", "crate", "pad", "deflector"],
      draw: (F) => {
        const x = box(v(D / 2, 0), v(D / 2, -Lh), Math.abs(D) / 2 + lane, 2.8, lane * 1.6, R(1.5, 3.5));
        F.apply(x.bb, x.f);
      },
    };
  },
  roulette: ({ R, r }: Rand, len: number): Layout => {
    const stem = R(2.8, 3.5),
      Lh = 9 + len * 8,
      rad = R(8, 10),
      c = v(0, -Lh - rad + 1.5);
    const n = [5, 6, 7][Math.floor(r() * 3)],
      ring = rad * R(0.5, 0.62),
      a0 = R(0, Math.PI * 2);
    const bumpers: Bumper[] = Array.from({ length: n }, (_, k) => {
      const a = a0 + (k * Math.PI * 2) / n;
      return { at: v(c.x + dcos(a) * ring, c.y + dsin(a) * ring), r: 0.6, kick: 3 };
    });
    return {
      kind: "roulette",
      path: along([
        { x: 0, y: 0, hw: stem },
        { x: 0, y: -Lh, hw: stem },
        { ...c, hw: 3 },
      ]),
      legs: [{ a: v(0, 0), b: v(0, -Lh + 2), hw: stem }],
      rooms: [],
      bumpers,
      zones: [{ kind: "mound", poly: circle(c.x, c.y, rad - 0.8, 28), center: c, radius: rad - 0.8, strength: -R(4, 6) }],
      noObstacles: true,
      draw: (F) => {
        const s = box(v(0, 0), v(0, -Lh), stem, 2.8, 2, 0.8);
        F.apply(s.bb, s.f);
        const d = disk(c, rad);
        F.apply(d.bb, d.f);
      },
    };
  },
  steps: ({ R }: Rand, len: number): Layout => {
    const hw = R(4.5, 6),
      n = len > 0.5 ? 3 : 2;
    const flat = R(5.5, 7),
      rise = R(3, 4),
      Lh = 5 + n * (rise + flat);
    const zones: Zone[] = Array.from({ length: n }, (_, k) => ({
      kind: "slope" as const,
      poly: rect(-hw - 1, -(5 + k * (rise + flat) + rise), hw * 2 + 2, rise),
      dir: v(0, 1),
      strength: R(7, 9),
    }));
    return {
      kind: "steps",
      path: along([
        { x: 0, y: 0, hw },
        { x: 0, y: -Lh, hw },
      ]),
      legs: [],
      rooms: [],
      zones,
      menu: ["bumper", "bumper", "sand", "posts", "deflector", "pond", "mines", "pit"],
      draw: (F) => {
        const b = box(v(0, 0), v(0, -Lh), hw, 2.8, 2.8, R(0.5, 2));
        F.apply(b.bb, b.f);
      },
    };
  },
  split: ({ R, pick, chance }: Rand, len: number): Layout => {
    const hw = R(8, 10),
      Lh = 20 + len * 8,
      side = pick([-1, 1]);
    const ihw = R(2.6, 3.8),
      cx = side * R(0.8, 1.8),
      y0 = -Lh * 0.3,
      y1 = -Lh * 0.72;
    const wet = chance(0.5);
    const wide = (-side * (hw - Math.abs(cx) + ihw)) / 2;
    const lane = (hw + Math.abs(cx) - ihw) / 2;
    const island = box(v(cx, y0), v(cx, y1), ihw, 0, 0, 1.2);
    return {
      kind: "split",
      path: along([
        { x: 0, y: 0, hw: 4 },
        { x: wide, y: y0, hw: lane },
        { x: wide, y: y1, hw: lane },
        { x: 0, y: -Lh, hw: 4 },
      ]),
      legs: [{ a: v(wide, y0), b: v(wide, y1), hw: lane }],
      rooms: [
        { c: v(0, y0 / 2), r: 3.6 },
        { c: v(0, (y1 - Lh) / 2), r: 3.6 },
      ],
      zones: wet ? [{ kind: "water", poly: rrect(cx - ihw, y1, ihw * 2, y0 - y1, 1.6) }] : [],
      keep: [{ c: v(cx, (y0 + y1) / 2), r: ihw + 1 }],
      menu: ["bumper", "bumper", "posts", "sand", "mines", "pad", "mound", "slope", "deflector", "crate", "cluster"],
      draw: (F) => {
        const b = box(v(0, 0), v(0, -Lh), hw, 3, 3, R(2, 4.5));
        F.apply(b.bb, b.f);
        if (!wet) F.apply(island.bb, island.f, true);
      },
    };
  },
};
const RAMP_TO_RIM = 0.2;
const WALL_ROOM = 1.2;
const PEG_ROWS = 3.3;
const PEG_COLS = 3.4;
export function pill(a: Vec, b: Vec, r: number, n = 10): Vec[] {
  const ang = datan2(b.y - a.y, b.x - a.x);
  const arc = (c: Vec, from: number) =>
    Array.from({ length: n + 1 }, (_, k) => v(c.x + dcos(from + (k * Math.PI) / n) * r, c.y + dsin(from + (k * Math.PI) / n) * r));
  return [...arc(b, ang - Math.PI / 2), ...arc(a, ang + Math.PI / 2)];
}

export const MINI = [
  "straight",
  "dogleg",
  "zbend",
  "hairpin",
  "snake",
  "crown",
  "table",
  "islands",
  "zigzag",
  "plinko",
  "arena",
  "horseshoe",
  "roulette",
  "steps",
  "split",
] as const;
