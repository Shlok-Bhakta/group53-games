import type { Vec } from "../engine";
import { hyp } from "../dmath";
import { box, type Board } from "./board";
import { road, type Link } from "./pieces";

const CELL = 3.1;
type Cell = [number, number];
const WAYS: Cell[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

function carveMaze(b: Board, rows: number, cols: number) {
  const open = new Set<string>();
  const from = new Map<string, Cell | null>();
  const key = (r: number, c: number) => `${r},${c}`;
  const edge = (a: Cell, z: Cell) => (key(...a) < key(...z) ? `${key(...a)}|${key(...z)}` : `${key(...z)}|${key(...a)}`);
  const start: Cell = [0, (cols - 1) / 2],
    end: Cell = [rows - 1, (cols - 1) / 2];
  const stack: Cell[] = [start];
  from.set(key(...start), null);
  while (stack.length) {
    const at = stack[stack.length - 1];
    const next = WAYS.map(([r, c]): Cell => [at[0] + r, at[1] + c]).filter(
      ([r, c]) => r >= 0 && c >= 0 && r < rows && c < cols && !from.has(key(r, c)),
    );
    if (!next.length) {
      stack.pop();
      continue;
    }
    const to = b.rand.pick(next);
    from.set(key(...to), at);
    open.add(edge(at, to));
    stack.push(to);
  }
  const way: Cell[] = [];
  for (let at: Cell | null = end; at; at = from.get(key(...at)) ?? null) way.unshift(at);
  const doors = (cell: Cell) => WAYS.filter(([r, c]) => open.has(edge(cell, [cell[0] + r, cell[1] + c]))).length;
  return { way, isOpen: (a: Cell, z: Cell) => open.has(edge(a, z)), doors, start, end };
}

const straighten = (pts: Vec[]) =>
  pts.filter((p, i) => {
    if (!i || i === pts.length - 1) return true;
    const a = pts[i - 1],
      c = pts[i + 1];
    return Math.abs((p.x - a.x) * (c.y - p.y) - (p.y - a.y) * (c.x - p.x)) > 0.01;
  });

function wall(b: Board, a: Vec, c: Vec, h = 1.2) {
  const leafy = b.biome.key === "forest" || b.biome.key === "hills" || b.biome.key === "swamp";
  b.walls.push({ pts: [a, c], w: leafy ? 0.6 : 0.5, h, style: leafy ? "hedge" : "stone" });
}

const maze: Link = {
  reach: (b) => CELL * b.rand.pick([3, 4, 4, 5]),
  build(b, fr, rA, gap, D) {
    const rows = Math.round(gap / CELL),
      cols = b.rand.pick([3, 5, 5]),
      hw = (cols * CELL) / 2;
    let m = carveMaze(b, rows, cols),
      line: Vec[] = [];
    const spot = ([r, c]: Cell) => fr.at(rA + (r + 0.5) * CELL, (c - (cols - 1) / 2) * CELL);
    for (let k = 0; k < 60; k++) {
      line = straighten([fr.at(0), ...m.way.map(spot), fr.at(D)]);
      if (line.length >= 5 && line.length <= 7) break;
      m = carveMaze(b, rows, cols);
    }
    b.land(box(fr.at(rA - 0.4), fr.at(rA + gap + 0.4), hw + 0.4, 0, 0, 0.5), false, "maze");
    b.strip(fr.at(rA - 2), fr.at(rA + gap + 2), 1.5, false, "gate");
    const side = (r: number, l: number) => fr.at(rA + r * CELL, (l - cols / 2) * CELL);
    for (const r of [0, rows]) {
      wall(b, side(r, 0), side(r, (cols - 1) / 2));
      wall(b, side(r, (cols + 1) / 2), side(r, cols));
    }
    wall(b, side(0, 0), side(rows, 0));
    wall(b, side(0, cols), side(rows, cols));
    for (let r = 1; r < rows; r++)
      for (let c = 0, from = -1; c <= cols; c++) {
        const shut = c < cols && !m.isOpen([r - 1, c], [r, c]);
        if (shut && from < 0) from = c;
        if (!shut && from >= 0) {
          wall(b, side(r, from), side(r, c));
          from = -1;
        }
      }
    for (let c = 1; c < cols; c++)
      for (let r = 0, from = -1; r <= rows; r++) {
        const shut = r < rows && !m.isOpen([r, c - 1], [r, c]);
        if (shut && from < 0) from = r;
        if (!shut && from >= 0) {
          wall(b, side(from, c), side(r, c));
          from = -1;
        }
      }
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) if (m.doors([r, c]) === 1 && !m.way.some((w) => w[0] === r && w[1] === c)) b.boxes.push(spot([r, c]));
    for (let i = 1; i < line.length; i++) b.leg(line[i - 1], line[i], "maze");
    b.take(fr.at(rA + gap / 2), hyp(gap / 2, hw) + 0.3);
  },
};

const pinball: Link = {
  reach: (b) => b.rand.R(15, 21),
  build(b, fr, rA, gap, D) {
    const hw = b.rand.R(6.5, 8.5);
    b.land(box(fr.at(rA - 2), fr.at(rA + gap + 2), hw, 0, 0, 3.5), true, "table");
    const M = fr.at(rA + gap / 2, b.rand.R(-0.6, 0.6) * hw);
    b.leg(fr.at(0), M, "pinball");
    b.leg(M, fr.at(D), "pinball");
    for (let k = 0, put = 0; k < 40 && put < 2; k++) {
      const p = fr.at(rA + b.rand.R(3, gap - 3), b.rand.R(-1, 1) * (hw - 3)),
        L = b.rand.R(1.7, 2.3);
      if (!b.offLine(p, L + 0.4) || b.busy(p, L + 1) || b.on(p) < L + 1.3) continue;
      b.movers.push({
        kind: "spinner",
        at: p,
        L,
        arms: b.rand.pick([2, 3]),
        omega: (b.rand.pick([-1, 1]) * Math.PI * 2) / b.rand.pick([2, 2.5, 3]),
        w: 0.4,
      });
      b.take(p, L + 0.9);
      put++;
    }
    for (let k = 0, put = 0; k < 260 && put < 16; k++) {
      const p = fr.at(rA + b.rand.R(0, gap), b.rand.R(-1, 1) * hw),
        r = b.rand.R(0.55, 1.15);
      if (!b.fits(p, r, 1.1) || b.bumpers.some((o) => hyp(o.at.x - p.x, o.at.y - p.y) < o.r + r + 1.1)) continue;
      b.bumpers.push({ at: p, r, kick: 6 + b.fierce });
      b.take(p, r + 0.2);
      put++;
    }
  },
};

const highway: Link = {
  reach: (b) => b.rand.R(23, 29),
  build(b, fr, rA, gap, D) {
    const W = b.rand.R(9, 12),
      island = 4.6,
      lane = (gap - island) / 2;
    b.strip(fr.at(rA - 2), fr.at(rA + gap + 2), 1.8, false, "kerb");
    road(b, fr, rA, rA + lane, W, [1, 1, -1]);
    road(b, fr, rA + lane + island, rA + gap, W, [-1, 1, 1]);
    const M = fr.at(rA + gap / 2);
    b.land(box(fr.at(rA + gap / 2, -5), fr.at(rA + gap / 2, 5), island / 2 + 0.2, 0, 0, 1), false, "median");
    b.leg(fr.at(0), M, "highway");
    b.leg(M, fr.at(D), "highway");
    for (const l of [-3.4, 3.4]) {
      b.props.push({ kind: b.biome.tree, at: fr.at(rA + gap / 2, l), r: 0.9, h: 4, solid: true, seed: 7 });
    }
    b.take(M, 5);
  },
};

const gatehouse: Link = {
  reach: (b) => b.rand.R(15, 19),
  build(b, fr, rA, gap, D) {
    const hw = b.rand.R(5.5, 7);
    b.land(box(fr.at(rA - 1.5), fr.at(rA + gap + 1.5), hw, 0, 0, 1), true, "keep");
    b.zones.push({ kind: "stone", poly: fr.rect(rA - 1.4, rA + gap + 1.4, -hw - 1, hw + 1) });
    const m = rA + gap / 2,
      off = b.rand.pick([-1, 1]) * b.rand.R(2, hw - 2);
    const M = fr.at(m, off);
    b.leg(fr.at(0), M, "gatehouse");
    b.leg(M, fr.at(D), "gatehouse");
    const period = b.rand.pick([3.5, 4, 4.5]);
    for (const f of [rA + gap * 0.24, rA + gap * 0.76]) {
      const l = f < m ? (off * f) / m : (off * (D - f)) / (D - m);
      wall(b, fr.at(f, -hw), fr.at(f, l - 1.7), 2);
      wall(b, fr.at(f, l + 1.7), fr.at(f, hw), 2);
      b.movers.push({ kind: "door", a: fr.at(f, l + 1.7), b: fr.at(f, l - 1.7), period, shut: 0.45, phase: b.rand.R(0, 1) });
    }
    for (const s of [-1, 1]) {
      const p = fr.at(m, s * (hw - 1.4));
      if (b.offLine(p, 0.9)) {
        b.bumpers.push({ at: p, r: 0.85, kick: 6 });
        b.take(p, 1);
      }
    }
    b.take(fr.at(rA + gap * 0.24), 1);
    b.take(fr.at(rA + gap * 0.76), 1);
  },
};

export const SET_PIECES: Record<string, Link> = { maze, pinball, highway, gatehouse };
