import { closest, groundAt, HAZARDS, nearSegs, type Course, type World } from "./engine";
import { hyp } from "./dmath";
import type { Leg } from "./wild";

const S = 1;
const TOLL = 40;

export type Field = (x: number, y: number) => number;
type Walk = { field: Field; onFoot: (x: number, y: number) => boolean };
const cache = new Map<string, Walk>();

export const distanceField = (c: Course, w: World): Field => walk(c, w).field;

function walk(c: Course, w: World): Walk {
  const key = `${c.id}|${c.w}|${c.h}|${c.cup.x}|${c.cup.y}|${c.tee.x}|${c.zones.length}|${c.greens.length}|${c.walls.length}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const W = Math.ceil(c.w / S) + 1,
    H = Math.ceil(c.h / S) + 1;
  const d = new Float64Array(W * H).fill(Infinity);
  const ok = new Uint8Array(W * H);
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) ok[j * W + i] = HAZARDS.includes(groundAt(w, { x: (i + 0.5) * S, y: (j + 0.5) * S })) ? 0 : 1;
  const blocked = (ax: number, ay: number, bx: number, by: number) => {
    const m = { x: (ax + bx) / 2, y: (ay + by) / 2 };
    for (const s of nearSegs(w, m.x, m.y)) {
      if (s.h > 50) continue;
      const q = closest(m, s.a, s.b);
      if (hyp(q.x - m.x, q.y - m.y) < s.r + 0.3) return true;
    }
    return false;
  };
  const start = Math.floor(c.cup.y / S) * W + Math.floor(c.cup.x / S);
  const heap: [number, number][] = [];
  const push = (k: number, i: number) => {
    heap.push([k, i]);
    let n = heap.length - 1;
    while (n > 0) {
      const p = (n - 1) >> 1;
      if (heap[p][0] <= heap[n][0]) break;
      [heap[p], heap[n]] = [heap[n], heap[p]];
      n = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let n = 0;
      for (;;) {
        const l = n * 2 + 1,
          r = l + 1;
        let m = n;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === n) break;
        [heap[m], heap[n]] = [heap[n], heap[m]];
        n = m;
      }
    }
    return top;
  };
  if (start >= 0 && start < d.length) {
    d[start] = 0;
    push(0, start);
  }
  const steps: [number, number, number][] = [
    [1, 0, 1],
    [-1, 0, 1],
    [0, 1, 1],
    [0, -1, 1],
    [1, 1, Math.SQRT2],
    [1, -1, Math.SQRT2],
    [-1, 1, Math.SQRT2],
    [-1, -1, Math.SQRT2],
  ];
  while (heap.length) {
    const [k, i] = pop();
    if (k > d[i]) continue;
    const x = i % W,
      y = (i - x) / W;
    for (const [dx, dy, cost] of steps) {
      const nx = x + dx,
        ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const j = ny * W + nx;
      if (!ok[j]) continue;
      if (dx && dy && (!ok[y * W + nx] || !ok[ny * W + x])) continue;
      const nd = k + cost * S;
      if (nd >= d[j]) continue;
      if (blocked((x + 0.5) * S, (y + 0.5) * S, (nx + 0.5) * S, (ny + 0.5) * S)) continue;
      d[j] = nd;
      push(nd, j);
    }
  }
  const field: Field = (x, y) => {
    const i = Math.floor(x / S),
      j = Math.floor(y / S);
    const v = i >= 0 && j >= 0 && i < W && j < H ? d[j * W + i] : Infinity;
    return v === Infinity ? hyp(x - c.cup.x, y - c.cup.y) + TOLL : v + hyp(x - (i + 0.5) * S, y - (j + 0.5) * S);
  };
  const onFoot = (x: number, y: number) => {
    const i = Math.floor(x / S),
      j = Math.floor(y / S);
    return i >= 0 && j >= 0 && i < W && j < H && d[j * W + i] !== Infinity;
  };
  const made = { field, onFoot };
  if (cache.size > 100) cache.clear();
  cache.set(key, made);
  return made;
}

export const reachable = (c: Course, w: World, x: number, y: number) => walk(c, w).onFoot(x, y) || hyp(x - c.cup.x, y - c.cup.y) < 1.5;

export function alongLine(line: Leg[]): Field {
  const rest = line.map(() => 0);
  for (let i = line.length - 2; i >= 0; i--) rest[i] = rest[i + 1] + lengthOf(line[i + 1]);
  return (x, y) => {
    let off = Infinity,
      left = 0;
    line.forEach((g, i) => {
      if (g.kind === "portal" || g.kind === "cannon") return;
      const at = closest({ x, y }, g.from, g.to),
        d = hyp(x - at.x, y - at.y);
      if (d >= off) return;
      off = d;
      left = rest[i] + hyp(g.to.x - at.x, g.to.y - at.y);
    });
    return left + off;
  };
}
const lengthOf = (g: Leg) => (g.kind === "portal" || g.kind === "cannon" ? 0 : hyp(g.to.x - g.from.x, g.to.y - g.from.y));

export const toGo = (c: Course, w: World): Field => (c.line?.length ? alongLine(c.line) : distanceField(c, w));
