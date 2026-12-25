import { closest, edges, grade, GRAVITY, inPoly, type Course, type Vec } from "../../../convex/golf/engine";
import { boundsOf } from "./brush";

const STEP = 0.5;
const EDGE = 3;
const ROUNDS = 1200;
const CLOSE_ENOUGH = 1e-4;
export const RISE = 2.4;
const RAMP_LIP = 0.7;

export type Terrain = {
  step: number;
  cols: number;
  rows: number;
  x0: number;
  y0: number;
  land: Uint8Array;
  heights: Float32Array;
  at: (x: number, y: number) => number;
  low: number;
  high: number;
};

function boardsOf(c: Course) {
  const boards = c.greens.map((g) => ({ poly: g.poly, at: boundsOf(g.poly) }));
  return (p: Vec) => {
    let inside = false;
    for (const { poly, at } of boards)
      if (p.x >= at.x0 && p.x <= at.x1 && p.y >= at.y0 && p.y <= at.y1 && inPoly(p, poly)) inside = !inside;
    return inside;
  };
}

function solve(n: number, links: Int32Array, drops: Float32Array) {
  const x = new Float32Array(n);
  const r = new Float32Array(n);
  const degree = new Float32Array(n);
  for (let k = 0; k < drops.length; k++) {
    const a = links[k * 2],
      b = links[k * 2 + 1];
    r[b] += drops[k];
    r[a] -= drops[k];
    degree[a]++;
    degree[b]++;
  }
  const goal = r.reduce((s, q) => s + q * q, 0) * CLOSE_ENOUGH * CLOSE_ENOUGH;
  if (goal === 0) return x;
  const z = r.map((q, i) => q / (degree[i] || 1));
  const d = z.slice();
  const Ad = new Float32Array(n);
  let rz = r.reduce((s, q, i) => s + q * z[i], 0);
  for (let round = 0; round < ROUNDS; round++) {
    for (let i = 0; i < n; i++) Ad[i] = degree[i] * d[i];
    for (let k = 0; k < drops.length; k++) {
      const a = links[k * 2],
        b = links[k * 2 + 1];
      Ad[a] -= d[b];
      Ad[b] -= d[a];
    }
    let dAd = 0;
    for (let i = 0; i < n; i++) dAd += d[i] * Ad[i];
    if (dAd <= 0) break;
    const alpha = rz / dAd;
    let left = 0,
      next = 0;
    for (let i = 0; i < n; i++) {
      x[i] += alpha * d[i];
      r[i] -= alpha * Ad[i];
      left += r[i] * r[i];
      z[i] = r[i] / (degree[i] || 1);
      next += r[i] * z[i];
    }
    if (left < goal) break;
    const beta = next / rz;
    rz = next;
    for (let i = 0; i < n; i++) d[i] = z[i] + beta * d[i];
  }
  return x;
}

function islands(n: number, links: Int32Array) {
  const root = Int32Array.from({ length: n }, (_, i) => i);
  const find = (i: number) => {
    while (root[i] !== i) i = root[i] = root[root[i]];
    return i;
  };
  for (let k = 0; k < links.length; k += 2) root[find(links[k])] = find(links[k + 1]);
  const groups = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const g = find(i);
    const list = groups.get(g);
    if (list) list.push(i);
    else groups.set(g, [i]);
  }
  return [...groups.values()];
}

export function terrainOf(c: Course): Terrain {
  const x0 = -EDGE,
    y0 = -EDGE;
  const cols = Math.ceil((c.w + EDGE * 2) / STEP) + 1;
  const rows = Math.ceil((c.h + EDGE * 2) / STEP) + 1;
  const spot = (i: number) => ({ x: x0 + (i % cols) * STEP, y: y0 + Math.floor(i / cols) * STEP });
  const onBoard = boardsOf(c);
  const land = new Uint8Array(cols * rows);
  const cell = new Int32Array(cols * rows).fill(-1);
  const cells: number[] = [];
  for (let i = 0; i < land.length; i++) {
    if (!onBoard(spot(i))) continue;
    land[i] = 1;
    cell[i] = cells.length;
    cells.push(i);
  }
  const heights = new Float32Array(cols * rows);
  if (c.zones.some((z) => z.kind === "slope" || z.kind === "mound")) {
    const links: number[] = [];
    const drops: number[] = [];
    for (const i of cells) {
      const p = spot(i);
      for (const [j, dx, dy] of [
        [i + 1, 1, 0],
        [i + cols, 0, 1],
      ]) {
        if (cell[j] < 0) continue;
        let pull = 0;
        for (const k of [0.25, 0.75]) {
          const g = grade(c, { x: p.x + dx * STEP * k, y: p.y + dy * STEP * k });
          pull += (g.x * dx + g.y * dy) / 2;
        }
        links.push(cell[i], cell[j]);
        drops.push((-pull / GRAVITY) * STEP * RISE);
      }
    }
    const linked = Int32Array.from(links);
    const solved = solve(cells.length, linked, Float32Array.from(drops));
    for (const group of islands(cells.length, linked)) {
      const level = group.map((k) => solved[k]).sort((a, b) => a - b)[group.length >> 1];
      for (const k of group) heights[cells[k]] = solved[k] - level;
    }
  }
  let low = 0,
    high = 0;
  for (const h of heights) {
    low = Math.min(low, h);
    high = Math.max(high, h);
  }
  spread(heights, land.slice(), cols, rows);
  const at = (x: number, y: number) => {
    const gx = Math.max(0, Math.min(cols - 1.001, (x - x0) / STEP)),
      gy = Math.max(0, Math.min(rows - 1.001, (y - y0) / STEP));
    const i = Math.floor(gx),
      j = Math.floor(gy);
    const fx = gx - i,
      fy = gy - j,
      k = j * cols + i;
    const top = heights[k] + (heights[k + 1] - heights[k]) * fx;
    const bottom = heights[k + cols] + (heights[k + cols + 1] - heights[k + cols]) * fx;
    return top + (bottom - top) * fy;
  };
  return { step: STEP, cols, rows, x0, y0, land, heights, at, low, high };
}

function spread(heights: Float32Array, known: Uint8Array, cols: number, rows: number) {
  for (let pass = 0; pass < EDGE / STEP; pass++) {
    const found: [number, number][] = [];
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        const k = j * cols + i;
        if (known[k]) continue;
        let sum = 0,
          n = 0;
        for (const [di, dj] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const a = i + di,
            b = j + dj;
          if (a < 0 || b < 0 || a >= cols || b >= rows || !known[b * cols + a]) continue;
          sum += heights[b * cols + a];
          n++;
        }
        if (n) found.push([k, sum / n]);
      }
    for (const [k, h] of found) {
      heights[k] = h;
      known[k] = 1;
    }
  }
}

export function rampLift(c: Course, p: Vec) {
  for (const z of c.zones) {
    if (z.kind !== "ramp" || !inPoly(p, z.poly)) continue;
    const along = z.poly.map((q) => q.x * z.dir.x + q.y * z.dir.y);
    const from = Math.min(...along),
      to = Math.max(...along);
    return ((p.x * z.dir.x + p.y * z.dir.y - from) / (to - from || 1)) * RAMP_LIP;
  }
  return 0;
}

export const gapTo = (p: Vec, poly: Vec[]) =>
  Math.min(
    ...edges(poly).map(([a, b]) => {
      const q = closest(p, a, b);
      return Math.hypot(p.x - q.x, p.y - q.y);
    }),
  );
