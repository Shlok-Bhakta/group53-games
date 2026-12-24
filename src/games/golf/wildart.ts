import { inPoly, rng, type Course, type Mover, type Theme, type Vec, type Wall, type Zone } from "../../../convex/golf/engine";
import {
  copies,
  deckOf,
  roadClock,
  roadUser,
  tideLevel,
  type Live,
  type Platform,
  type Traffic,
  type Wild,
} from "../../../convex/golf/wild";
import { at, boundsOf, cells, disk, faded, grown, inView, outline, oval, path, polyInView, slab, TAU, type View } from "./brush";
import { LOOK, TOYS as T, type WildLook } from "./palette";

type Ctx = CanvasRenderingContext2D;
export const wildLook = (theme: Theme): WildLook => LOOK[theme];

export function drawBackdrop(ctx: Ctx, c: Course, view: View) {
  const L = wildLook(c.theme);
  const boards = c.greens.map((g) => g.poly).filter((b) => polyInView(view, b, 17));
  const { x0, y0, x1, y1 } = view;
  ctx.fillStyle = L.off;
  ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
  if (c.theme === "volcano") lavaSea(ctx, L, view);
  else if (c.theme === "desert") canyon(ctx, L, boards);
  else if (c.theme === "orbit") space(ctx, L, view);
  else if (c.theme === "arcade") neonGrid(ctx, L, view);
  else if (c.theme === "server") circuits(ctx, L, grown(view, 16));
  else if (c.theme === "city") {
    pavement(ctx, L, view);
    streets(ctx, c);
  } else if (c.theme === "forest") cells(view, 2.6, 5, (x, y, r) => disk(ctx, x, y, 1.3 + r() * 1.1, r() < 0.5 ? L.offAlt : L.off));
  cliff(ctx, L, boards, c.theme === "arcade" ? 0.5 : c.theme === "city" ? 0.35 : 1.3);
}

function lavaSea(ctx: Ctx, L: WildLook, view: View) {
  cells(view, 9, 3, (x, y, r) => faded(ctx, 0.35, () => disk(ctx, x, y, 3 + r() * 3, L.offHot)));
  cells(view, 4.6, 7, (x, y, r) => {
    const n = 7,
      s = 1.1 + r() * 1.5,
      spin = r() * 6;
    path(
      ctx,
      Array.from({ length: n }, (_, i) => {
        const a = spin + (i / n) * TAU,
          k = s * (0.65 + r() * 0.45);
        return { x: x + Math.cos(a) * k, y: y + Math.sin(a) * k };
      }),
    );
    faded(ctx, 0.8, () => {
      ctx.fillStyle = L.offAlt;
      ctx.fill();
    });
  });
}

function canyon(ctx: Ctx, L: WildLook, boards: Vec[][]) {
  ctx.lineJoin = "round";
  for (const [w, color, k] of [
    [15, L.offAlt, 0.6],
    [10, L.offAlt, 1],
    [6, L.offHot, 0.65],
    [3, L.offHot, 1],
  ] as const) {
    outline(ctx, boards);
    ctx.save();
    ctx.translate(0, 1.4);
    ctx.strokeStyle = color;
    ctx.lineWidth = w;
    faded(ctx, k, () => ctx.stroke());
    ctx.restore();
  }
}

function space(ctx: Ctx, L: WildLook, view: View) {
  cells(view, 26, 11, (x, y, r) => {
    const R = 10 + r() * 12;
    const g = ctx.createRadialGradient(x, y, 0, x, y, R);
    const color = r() < 0.5 ? L.offHot : L.offAlt;
    g.addColorStop(0, color);
    g.addColorStop(1, `${color}00`);
    faded(ctx, 0.6, () => {
      ctx.fillStyle = g;
      ctx.fillRect(x - R, y - R, R * 2, R * 2);
    });
  });
  cells(view, 2.3, 13, (x, y, r) => {
    const s = r() ** 3;
    faded(ctx, 0.35 + 0.6 * r(), () => disk(ctx, x, y, 0.05 + s * 0.16, T.star));
  });
}

function neonGrid(ctx: Ctx, L: WildLook, view: View) {
  ctx.lineWidth = 0.07;
  ctx.strokeStyle = L.offHot;
  ctx.beginPath();
  const gap = 2.4;
  for (let x = Math.floor(view.x0 / gap) * gap; x < view.x1; x += gap) {
    ctx.moveTo(x, view.y0);
    ctx.lineTo(x, view.y1);
  }
  for (let y = Math.floor(view.y0 / gap) * gap; y < view.y1; y += gap) {
    ctx.moveTo(view.x0, y);
    ctx.lineTo(view.x1, y);
  }
  ctx.stroke();
}

function circuits(ctx: Ctx, L: WildLook, view: View) {
  ctx.lineWidth = 0.12;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  cells(view, 5, 17, (x, y, r) => {
    const a = Math.round(x),
      b = Math.round(y),
      l1 = 2 + r() * 5,
      d = 1 + r() * 2,
      s = r() < 0.5 ? 1 : -1,
      l2 = 1 + r() * 4;
    const pts = [
      { x: a, y: b },
      { x: a + l1, y: b },
      { x: a + l1 + d, y: b + d * s },
      { x: a + l1 + d + l2, y: b + d * s },
    ];
    path(ctx, pts, false);
    ctx.strokeStyle = L.offHot;
    ctx.stroke();
    disk(ctx, pts[0].x, pts[0].y, 0.2, L.offHot);
    const k = r();
    const along = k * (l1 + d + l2);
    const p =
      along < l1 ? { x: a + along, y: b } : along < l1 + d ? { x: a + along, y: b + (along - l1) * s } : { x: a + along, y: b + d * s };
    disk(ctx, p.x, p.y, 0.14, L.edge);
  });
}

function pavement(ctx: Ctx, L: WildLook, view: View) {
  ctx.lineWidth = 0.08;
  ctx.strokeStyle = L.offAlt;
  ctx.beginPath();
  for (let x = Math.floor(view.x0 / 2) * 2; x < view.x1; x += 2) {
    ctx.moveTo(x, view.y0);
    ctx.lineTo(x, view.y1);
  }
  for (let y = Math.floor(view.y0 / 2) * 2; y < view.y1; y += 2) {
    ctx.moveTo(view.x0, y);
    ctx.lineTo(view.x1, y);
  }
  ctx.stroke();
}

function streets(ctx: Ctx, c: Course) {
  ctx.lineCap = "butt";
  const lanes = c.wild!.traffic.filter((tr) => "loop" in tr.run);
  for (const [w, color] of [
    [3.4, T.roadEdge],
    [3, T.road],
  ] as const) {
    ctx.beginPath();
    for (const tr of lanes) {
      const L = Math.hypot(tr.b.x - tr.a.x, tr.b.y - tr.a.y),
        ux = ((tr.b.x - tr.a.x) / L) * 2,
        uy = ((tr.b.y - tr.a.y) / L) * 2;
      ctx.moveTo(tr.a.x - ux, tr.a.y - uy);
      ctx.lineTo(tr.b.x + ux, tr.b.y + uy);
    }
    ctx.lineWidth = w;
    ctx.strokeStyle = color;
    ctx.stroke();
  }
}

function cliff(ctx: Ctx, L: WildLook, boards: Vec[][], deep: number) {
  const steps = 6;
  for (let k = steps; k >= 1; k--) {
    ctx.save();
    ctx.translate(0, (deep * k) / steps);
    outline(ctx, boards);
    ctx.fillStyle = k > steps / 2 ? L.cliffLow : L.cliff;
    ctx.fill("evenodd");
    ctx.restore();
  }
}

export function drawTexture(ctx: Ctx, c: Course, view: View) {
  const L = wildLook(c.theme);
  const boards = c.greens.map((g) => g.poly).filter((b) => polyInView(view, b, 1));
  ctx.save();
  outline(ctx, boards);
  ctx.clip("evenodd");
  if (c.theme === "volcano")
    cells(view, 3.2, 21, (x, y, r) => {
      ctx.beginPath();
      ctx.moveTo(x, y);
      let px = x,
        py = y;
      for (let k = 0; k < 3; k++) ctx.lineTo((px += (r() - 0.5) * 1.8), (py += (r() - 0.5) * 1.8));
      ctx.lineWidth = 0.08;
      ctx.strokeStyle = r() < 0.35 ? L.off : L.cliffLow;
      faded(ctx, 0.7, () => ctx.stroke());
    });
  else if (c.theme === "orbit")
    cells(view, 3.4, 23, (x, y, r) => {
      const s = 0.25 + r() * 0.7;
      disk(ctx, x, y, s, T.soft);
      ctx.beginPath();
      ctx.arc(x, y, s, 0.3, 2.6);
      ctx.lineWidth = 0.09;
      ctx.strokeStyle = L.stone;
      ctx.stroke();
    });
  else if (c.theme === "forest" || c.theme === "swamp")
    cells(view, 1.5, 25, (x, y, r) => {
      const a = r() * TAU;
      faded(ctx, 0.35, () => {
        ctx.beginPath();
        ctx.ellipse(x, y, 0.2, 0.09, a, 0, TAU);
        ctx.fillStyle = r() < 0.5 ? L.cliff : L.offHot;
        ctx.fill();
      });
    });
  else if (c.theme === "arcade" || c.theme === "server") {
    const g = c.theme === "arcade" ? 1.6 : 2;
    ctx.beginPath();
    for (let i = Math.floor(view.x0 / g); i * g < view.x1; i++)
      for (let j = Math.floor(view.y0 / g); j * g < view.y1; j++)
        if (c.theme === "arcade" ? (i + j) % 2 === 0 : true) ctx.rect(i * g + 0.05, j * g + 0.05, g - 0.1, g - 0.1);
    ctx.fillStyle = L.stone;
    if (c.theme === "arcade") faded(ctx, 0.35, () => ctx.fill());
    else {
      ctx.strokeStyle = L.stoneLine;
      ctx.lineWidth = 0.05;
      faded(ctx, 0.5, () => ctx.stroke());
    }
  } else if (c.theme === "hills" || c.theme === "city")
    cells(view, 3.6, 27, (x, y, r) => {
      const color = r() < 0.5 ? T.white : T.lane;
      for (let k = 0; k < 4; k++) disk(ctx, x + Math.cos((k * TAU) / 4) * 0.09, y + Math.sin((k * TAU) / 4) * 0.09, 0.075, color);
    });
  ctx.restore();
  if (["arcade", "server", "orbit", "volcano"].includes(c.theme)) {
    outline(ctx, boards);
    ctx.lineJoin = "round";
    ctx.strokeStyle = L.edge;
    ctx.lineWidth = 0.55;
    faded(ctx, 0.32, () => ctx.stroke());
    ctx.lineWidth = 0.14;
    ctx.stroke();
  }
}

const mid = (a: Vec, b: Vec): Vec => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const lerp = (a: Vec, b: Vec, k: number): Vec => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k });

function planks(ctx: Ctx, L: WildLook, poly: Vec[]) {
  const [a, b, c, d] = poly;
  path(ctx, poly);
  ctx.fillStyle = L.deck;
  ctx.fill();
  const across = poly.length === 4;
  ctx.strokeStyle = L.deckLine;
  ctx.lineWidth = 0.09;
  if (across) {
    const n = Math.max(2, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / 0.62));
    ctx.beginPath();
    for (let k = 1; k < n; k++) {
      const p = lerp(a, b, k / n),
        q = lerp(d, c, k / n);
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(q.x, q.y);
    }
    ctx.stroke();
    ctx.strokeStyle = L.deckEdge;
    ctx.lineWidth = 0.18;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.moveTo(d.x, d.y);
    ctx.lineTo(c.x, c.y);
    ctx.stroke();
  } else {
    const m = poly.reduce((s, p) => ({ x: s.x + p.x / poly.length, y: s.y + p.y / poly.length }), { x: 0, y: 0 });
    const r = Math.hypot(a.x - m.x, a.y - m.y);
    for (const k of [0.7, 0.38]) {
      ctx.beginPath();
      ctx.arc(m.x, m.y, r * k, 0, TAU);
      ctx.stroke();
    }
    path(ctx, poly);
    ctx.strokeStyle = L.deckEdge;
    ctx.lineWidth = 0.18;
    ctx.stroke();
  }
}

function road(ctx: Ctx, poly: Vec[]) {
  const [a, b, c, d] = poly;
  path(ctx, poly);
  ctx.fillStyle = T.road;
  ctx.fill();
  const wide = Math.hypot(b.x - a.x, b.y - a.y);
  const lanes = Math.max(2, Math.floor((wide - 1) / 2.9));
  ctx.lineCap = "butt";
  for (let k = 1; k < lanes; k++) {
    const p = lerp(a, b, k / lanes),
      q = lerp(d, c, k / lanes);
    ctx.strokeStyle = k === Math.ceil(lanes / 2) ? T.lane : T.zebra;
    ctx.lineWidth = 0.13;
    ctx.setLineDash(k === Math.ceil(lanes / 2) ? [] : [0.9, 0.8]);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(q.x, q.y);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  const L = Math.hypot(d.x - a.x, d.y - a.y);
  ctx.fillStyle = T.zebra;
  for (let k = -2; k <= 2; k++) {
    const u0 = 0.5 + (k * 0.62 - 0.17) / L,
      u1 = 0.5 + (k * 0.62 + 0.17) / L;
    const [p0, p1, q0, q1] = [lerp(a, d, u0), lerp(a, d, u1), lerp(b, c, u0), lerp(b, c, u1)];
    path(ctx, [lerp(p0, q0, 0.04), lerp(p0, q0, 0.96), lerp(p1, q1, 0.96), lerp(p1, q1, 0.04)]);
    faded(ctx, 0.85, () => ctx.fill());
  }
  ctx.strokeStyle = T.roadEdge;
  ctx.lineWidth = 0.25;
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(d.x, d.y);
  ctx.moveTo(b.x, b.y);
  ctx.lineTo(c.x, c.y);
  ctx.stroke();
}

function pavers(ctx: Ctx, L: WildLook, poly: Vec[]) {
  path(ctx, poly);
  ctx.fillStyle = L.stone;
  ctx.fill();
  if (poly.length !== 4) return;
  const [a, b, c, d] = poly;
  ctx.strokeStyle = L.stoneLine;
  ctx.lineWidth = 0.07;
  ctx.beginPath();
  for (const [p, q, r, s] of [
    [a, b, d, c],
    [a, d, b, c],
  ]) {
    const n = Math.max(1, Math.round(Math.hypot(q.x - p.x, q.y - p.y) / 1.1));
    for (let k = 1; k < n; k++) {
      const u = lerp(p, q, k / n),
        w = lerp(r, s, k / n);
      ctx.moveTo(u.x, u.y);
      ctx.lineTo(w.x, w.y);
    }
  }
  ctx.stroke();
}

function goo(ctx: Ctx, poly: Vec[], t: number) {
  path(ctx, poly);
  ctx.fillStyle = T.poison;
  ctx.fill();
  ctx.save();
  ctx.clip();
  const view = boundsOf(poly);
  cells(view, 3, 31, (x, y, r) =>
    faded(ctx, 0.5, () => oval(ctx, x + Math.sin(t * 0.5 + r() * 6) * 0.3, y, 0.8 + r(), 0.4 + r() * 0.5, T.poisonDeep)),
  );
  cells(view, 1.7, 33, (x, y, r) => {
    const k = (t * (0.25 + r() * 0.3) + r()) % 1;
    const s = 0.1 + 0.26 * k;
    ctx.beginPath();
    ctx.arc(x, y, s, 0, TAU);
    faded(ctx, 1 - k * 0.8, () => {
      ctx.fillStyle = T.poisonLight;
      ctx.fill();
    });
  });
  ctx.restore();
}

function powder(ctx: Ctx, poly: Vec[]) {
  const m = poly.reduce((a, p) => ({ x: a.x + p.x / poly.length, y: a.y + p.y / poly.length }), { x: 0, y: 0 });
  const ring = (k: number, dx: number, dy: number) => poly.map((p) => ({ x: m.x + (p.x - m.x) * k + dx, y: m.y + (p.y - m.y) * k + dy }));
  for (const [k, dx, dy, fill] of [
    [1.02, 0.12, 0.26, T.shade],
    [1, 0, 0, T.powderShade],
    [0.86, -0.1, -0.14, T.powder],
  ] as const) {
    path(ctx, ring(k, dx, dy));
    ctx.fillStyle = fill;
    ctx.fill();
  }
  const r = rng(Math.round(m.x * 13 + m.y * 7));
  for (let k = 0; k < 7; k++) {
    const p = poly[Math.floor(r() * poly.length)],
      u = r() * 0.75;
    disk(ctx, m.x + (p.x - m.x) * u, m.y + (p.y - m.y) * u, 0.09, T.powderShade);
  }
}

export function lavaPool(ctx: Ctx, poly: Vec[], t: number) {
  path(ctx, poly);
  ctx.fillStyle = T.lava;
  ctx.fill();
  ctx.save();
  ctx.clip();
  const view = boundsOf(poly);
  cells(view, 2.4, 35, (x, y, r) =>
    faded(ctx, 0.75, () => oval(ctx, x + Math.sin(t * 0.7 + r() * 6) * 0.4, y, 0.5 + r() * 0.7, 0.25 + r() * 0.4, T.lavaHot)),
  );
  cells(view, 3, 37, (x, y, r) =>
    faded(ctx, 0.55, () => oval(ctx, x - Math.sin(t * 0.5 + r() * 6) * 0.4, y, 0.4 + r() * 0.6, 0.2 + r() * 0.3, T.lavaCrust)),
  );
  ctx.restore();
  path(ctx, poly);
  ctx.strokeStyle = T.lavaHot;
  ctx.lineWidth = 0.2;
  ctx.stroke();
}

export function drawWildZone(ctx: Ctx, c: Course, z: Zone, t: number): boolean {
  const L = wildLook(c.theme);
  if (z.kind === "road") road(ctx, z.poly);
  else if (z.kind === "poison") goo(ctx, z.poly, t);
  else if (z.kind === "powder") powder(ctx, z.poly);
  else if (z.kind === "lava") lavaPool(ctx, z.poly, t);
  else if (z.kind === "bridge") planks(ctx, L, z.poly);
  else if (z.kind === "stone") pavers(ctx, L, z.poly);
  else return false;
  return true;
}

export function drawTides(ctx: Ctx, c: Course, clock: number, t: number, view: View) {
  for (const td of c.wild!.tides) {
    if (!polyInView(view, td.poly)) continue;
    const k = tideLevel(td, clock);
    const reach = boundsOf(td.poly);
    ctx.save();
    outline(
      ctx,
      c.greens.map((g) => g.poly).filter((b) => polyInView(reach, b)),
    );
    ctx.clip("evenodd");
    path(ctx, td.poly);
    ctx.clip();
    path(ctx, td.poly);
    faded(ctx, 0.55, () => {
      ctx.fillStyle = T.scorch;
      ctx.fill();
    });
    if (k > 0) {
      const [a, b, q] = td.poly;
      const half = Math.max(Math.hypot(b.x - a.x, b.y - a.y), Math.hypot(q.x - b.x, q.y - b.y)) / 2;
      if (k >= 0.85) lavaPool(ctx, td.poly, t);
      else {
        path(ctx, td.poly);
        ctx.lineJoin = "round";
        ctx.strokeStyle = T.lavaHot;
        ctx.lineWidth = half * 2 * k * 0.62 + 0.5;
        ctx.stroke();
        ctx.strokeStyle = T.lava;
        ctx.lineWidth = half * 2 * k * 0.62;
        ctx.stroke();
      }
    }
    ctx.restore();
  }
}

export function drawPlatforms(ctx: Ctx, c: Course, clock: number, t: number, view: View) {
  const L = wildLook(c.theme);
  for (const p of c.wild!.platforms)
    for (let j = 0; j < copies(p); j++)
      if (p.kind === "ferry" ? !polyInView(view, runOf(p), p.hl + p.hw) : !inView(view, deckOf(p, j, clock).at, reachOf(p))) continue;
      else if (p.kind === "disc") turntable(ctx, L, p, clock);
      else if (p.kind === "sheep") bigSheep(ctx, p, clock);
      else raft(ctx, c, L, p, j, clock, t);
}

const runs = new WeakMap<object, Vec[]>();
const runOf = (p: { a: Vec; b: Vec }) => {
  const had = runs.get(p);
  if (had) return had;
  const run = [p.a, p.b];
  runs.set(p, run);
  return run;
};
const reachOf = (p: Platform) => ("r" in p ? p.r * 1.8 : p.hl + p.hw + 1);

function bigSheep(ctx: Ctx, p: Extract<Platform, { kind: "sheep" }>, clock: number) {
  const { at: q, vel } = deckOf(p, 0, clock);
  const going = Math.hypot(vel.x, vel.y) > 0.05;
  const back = Math.floor(((clock / p.period + (p.phase ?? 0)) % 1) * 2) === 1;
  const heading = Math.atan2(p.b.y - p.a.y, p.b.x - p.a.x) + (back ? Math.PI : 0);
  const trot = going ? Math.sin(clock * 12) * 0.14 : 0;
  at(ctx, q, heading, () => {
    ctx.scale(p.r / 0.9, p.r / 0.9);
    oval(ctx, 0.1, 0.35, 1.2, 0.95, T.shade);
    for (const [x, y, k] of [
      [0.55, -0.62, 1],
      [-0.55, -0.62, -1],
      [0.55, 0.62, -1],
      [-0.55, 0.62, 1],
    ])
      slab(ctx, x - 0.2 + trot * k, y - 0.13, 0.42, 0.26, 0.12, T.face);
    for (let k = 0; k < 11; k++) disk(ctx, Math.cos((k / 11) * TAU) * 0.82, Math.sin((k / 11) * TAU) * 0.6, 0.36, T.woolShade);
    for (let k = 0; k < 9; k++) disk(ctx, Math.cos((k / 9) * TAU + 0.3) * 0.58, Math.sin((k / 9) * TAU + 0.3) * 0.4, 0.38, T.wool);
    oval(ctx, 0, 0, 0.7, 0.5, T.wool);
    oval(ctx, 1.22, trot * 0.4, 0.34, 0.26, T.face);
    oval(ctx, 1.05, -0.3, 0.12, 0.19, T.face);
    oval(ctx, 1.05, 0.3, 0.12, 0.19, T.face);
    disk(ctx, 1.34, -0.1, 0.055, T.white);
    disk(ctx, 1.34, 0.1, 0.055, T.white);
  });
}

function raft(ctx: Ctx, c: Course, L: WildLook, p: Extract<Platform, { kind: "ferry" | "raft" }>, j: number, clock: number, t: number) {
  const { at: q } = deckOf(p, j, clock);
  if (p.kind === "ferry") {
    ctx.strokeStyle = L.edge;
    ctx.lineWidth = 0.09;
    ctx.setLineDash([0.35, 0.45]);
    ctx.beginPath();
    ctx.moveTo(p.a.x, p.a.y);
    ctx.lineTo(p.b.x, p.b.y);
    faded(ctx, 0.5, () => ctx.stroke());
    ctx.setLineDash([]);
  }
  const { hl, hw } = p;
  faded(ctx, 0.9, () =>
    at(ctx, { x: q.x + 0.25, y: q.y + 0.75 }, Math.atan2(p.dir.y, p.dir.x), () => slab(ctx, -hl, -hw, hl * 2, hw * 2, 0.35, T.shade)),
  );
  at(ctx, { x: q.x, y: q.y + 0.35 }, Math.atan2(p.dir.y, p.dir.x), () => slab(ctx, -hl, -hw, hl * 2, hw * 2, 0.35, L.deckEdge));
  at(ctx, q, Math.atan2(p.dir.y, p.dir.x), () => {
    slab(ctx, -hl, -hw, hl * 2, hw * 2, 0.35, L.deck);
    ctx.strokeStyle = L.deckLine;
    ctx.lineWidth = 0.1;
    ctx.beginPath();
    if (c.theme === "ice") {
      ctx.moveTo(-hl * 0.6, -hw * 0.5);
      ctx.lineTo(-hl * 0.1, -hw * 0.1);
      ctx.lineTo(hl * 0.2, hw * 0.6);
      ctx.moveTo(-hl * 0.1, -hw * 0.1);
      ctx.lineTo(hl * 0.6, -hw * 0.4);
    } else
      for (let x = -hl + 0.6; x < hl; x += 0.6) {
        ctx.moveTo(x, -hw + 0.1);
        ctx.lineTo(x, hw - 0.1);
      }
    ctx.stroke();
    ctx.strokeStyle = L.deckEdge;
    ctx.lineWidth = 0.16;
    ctx.beginPath();
    ctx.roundRect(-hl + 0.12, -hw + 0.12, hl * 2 - 0.24, hw * 2 - 0.24, 0.28);
    ctx.stroke();
    if (c.theme === "orbit" || c.theme === "server" || c.theme === "arcade")
      for (const [x, y] of [
        [-hl, -hw],
        [hl, -hw],
        [hl, hw],
        [-hl, hw],
      ])
        faded(ctx, 0.6 + 0.4 * Math.sin(t * 4), () => disk(ctx, x * 0.82, y * 0.82, 0.16, L.edge));
  });
}

function turntable(ctx: Ctx, L: WildLook, p: Extract<Platform, { kind: "disc" }>, clock: number) {
  disk(ctx, p.at.x + 0.15, p.at.y + 0.3, p.r + 0.18, T.shade);
  disk(ctx, p.at.x, p.at.y, p.r + 0.14, L.deckEdge);
  at(ctx, p.at, p.omega * clock, () => {
    const n = 8;
    for (let k = 0; k < n; k++) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, p.r, (k / n) * TAU, ((k + 1) / n) * TAU);
      ctx.closePath();
      ctx.fillStyle = T.wheel[k % 2];
      ctx.fill();
    }
    disk(ctx, 0, 0, p.r * 0.24, L.deckEdge);
    disk(ctx, 0, 0, p.r * 0.14, T.wheel[0]);
  });
}

export function drawCannons(ctx: Ctx, wild: Wild, t: number, view: View) {
  for (const k of wild.cannons) {
    if (!inView(view, k.at, 7)) continue;
    disk(ctx, k.at.x + 0.15, k.at.y + 0.3, k.r + 0.25, T.shade);
    disk(ctx, k.at.x, k.at.y, k.r + 0.22, T.brass);
    disk(ctx, k.at.x, k.at.y, k.r, T.dark);
    at(ctx, k.at, Math.atan2(k.dir.y, k.dir.x), () => {
      slab(ctx, -0.55, -0.85, 2.5, 1.7, 0.4, T.cannon);
      slab(ctx, -0.3, -0.62, 2, 0.42, 0.2, T.cannonLight);
      slab(ctx, 1.7, -1, 0.5, 2, 0.2, T.brass);
      slab(ctx, 0.35, -0.9, 0.28, 1.8, 0.1, T.brass);
      ctx.strokeStyle = T.light;
      ctx.lineWidth = 0.16;
      ctx.lineCap = "round";
      for (let j = 0; j < 3; j++) {
        const u = ((t * 0.9 + j / 3) % 1) * 2.4;
        faded(ctx, Math.sin((u / 2.4) * Math.PI), () => {
          ctx.beginPath();
          ctx.moveTo(2.6 + u, -0.5);
          ctx.lineTo(3 + u, 0);
          ctx.lineTo(2.6 + u, 0.5);
          ctx.stroke();
        });
      }
    });
  }
}

export function drawPlanets(ctx: Ctx, wild: Wild, t: number, view: View) {
  wild.planets.forEach((k, i) => {
    if (!inView(view, k.at, Math.max(k.r, k.core * 1.7))) return;
    const { x, y } = k.at;
    ctx.strokeStyle = T.pull;
    ctx.lineWidth = 0.1;
    for (let j = 0; j < 3; j++) {
      const u = 1 - ((t * 0.22 + j / 3) % 1);
      faded(ctx, Math.sin(u * Math.PI) * 0.9, () => {
        ctx.beginPath();
        ctx.arc(x, y, k.core + (k.r - k.core) * u, 0, TAU);
        ctx.stroke();
      });
    }
    ctx.setLineDash([0.3, 0.35]);
    ctx.beginPath();
    ctx.arc(x, y, k.r, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    const [a, b] = T.planets[i % T.planets.length];
    disk(ctx, x + 0.25, y + 0.45, k.core, T.shade);
    const g = ctx.createRadialGradient(x - k.core * 0.4, y - k.core * 0.4, 0, x, y, k.core * 1.1);
    g.addColorStop(0, a);
    g.addColorStop(1, b);
    ctx.beginPath();
    ctx.arc(x, y, k.core, 0, TAU);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.strokeStyle = b;
    ctx.lineWidth = k.core * 0.16;
    faded(ctx, 0.5, () => {
      for (const u of [-0.45, 0.05, 0.5]) {
        ctx.beginPath();
        ctx.ellipse(x, y + k.core * u, k.core * 1.1, k.core * 0.22, 0.2, 0, Math.PI);
        ctx.stroke();
      }
    });
    ctx.restore();
    if (i % 2 === 0) {
      ctx.strokeStyle = a;
      ctx.lineWidth = 0.18;
      ctx.beginPath();
      ctx.ellipse(x, y, k.core * 1.55, k.core * 0.42, -0.4, -0.25, Math.PI + 0.25);
      ctx.stroke();
    }
  });
}

export function drawItemMark(ctx: Ctx, item: string, x: number, y: number, k: number, color: string) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(k, k);
  ctx.strokeStyle = T.signInk;
  ctx.fillStyle = T.signInk;
  ctx.lineWidth = 0.14;
  ctx.lineCap = "round";
  if (item === "freeze") {
    ctx.beginPath();
    for (let j = 0; j < 3; j++) {
      const a = (j * Math.PI) / 3 + 0.5;
      ctx.moveTo(-Math.cos(a) * 0.5, -Math.sin(a) * 0.5);
      ctx.lineTo(Math.cos(a) * 0.5, Math.sin(a) * 0.5);
    }
    ctx.stroke();
  } else if (item === "jumbo") {
    disk(ctx, 0, 0, 0.5, T.signInk);
    disk(ctx, -0.12, -0.12, 0.17, color);
  } else if (item === "jump") {
    ctx.beginPath();
    ctx.arc(0, 0.2, 0.42, Math.PI, TAU);
    ctx.stroke();
    disk(ctx, 0, -0.38, 0.17, T.signInk);
  } else {
    ctx.beginPath();
    ctx.moveTo(0, -0.5);
    ctx.quadraticCurveTo(0.45, 0, 0.22, 0.36);
    ctx.lineTo(-0.22, 0.36);
    ctx.quadraticCurveTo(-0.45, 0, 0, -0.5);
    ctx.fill();
  }
  ctx.restore();
}

export function drawSigns(ctx: Ctx, wild: Wild, view: View) {
  for (const s of wild.signs ?? []) {
    if (!inView(view, s.spot, 2)) continue;
    const color = T.signs[s.item] ?? T.white;
    const { x, y } = s.spot;
    disk(ctx, x, y, 0.95, T.signInk);
    disk(ctx, x, y, 0.8, color);
    at(ctx, s.spot, Math.atan2(s.dir.y, s.dir.x), () => {
      ctx.beginPath();
      ctx.moveTo(1.15, -0.42);
      ctx.lineTo(1.75, 0);
      ctx.lineTo(1.15, 0.42);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
    });
    drawItemMark(ctx, s.item, x, y, 1, color);
  }
}

function vehicle(ctx: Ctx, tr: Traffic, color: string) {
  const l = tr.half + tr.r,
    w = tr.r;
  slab(ctx, -l + 0.12, -w + 0.3, l * 2, w * 2, 0.35, T.shade);
  for (const [x, y] of [
    [-l * 0.6, -w],
    [l * 0.5, -w],
    [-l * 0.6, w - 0.22],
    [l * 0.5, w - 0.22],
  ])
    slab(ctx, x - 0.25, y - 0.04, 0.55, 0.3, 0.1, T.tyre);
  slab(ctx, -l, -w + 0.08, l * 2, w * 2 - 0.16, 0.42, color);
  if (tr.skin === "bus") {
    slab(ctx, l - 0.75, -w + 0.22, 0.45, w * 2 - 0.44, 0.12, T.glass);
    for (let x = -l + 0.5; x < l - 1; x += 0.8) {
      slab(ctx, x, -w + 0.1, 0.55, 0.16, 0.05, T.glass);
      slab(ctx, x, w - 0.26, 0.55, 0.16, 0.05, T.glass);
    }
    slab(ctx, -l + 0.6, -0.35, l * 1.2, 0.7, 0.15, T.soft);
  } else {
    slab(ctx, -l * 0.55, -w + 0.2, l * 1.02, w * 2 - 0.4, 0.3, T.glass);
    slab(ctx, -l * 0.36, -w + 0.26, l * 0.58, w * 2 - 0.52, 0.22, color);
  }
  for (const y of [-w + 0.3, w - 0.3]) {
    disk(ctx, l - 0.12, y, 0.13, T.light);
    slab(ctx, -l + 0.02, y - 0.12, 0.12, 0.24, 0.05, T.brake);
  }
}

function person(ctx: Ctx, seed: number, t: number) {
  const step = Math.sin(t * 9 + seed) * 0.2;
  disk(ctx, 0.12, 0.2, 0.46, T.shade);
  slab(ctx, -0.12 + step, -0.3, 0.34, 0.2, 0.09, T.dark);
  slab(ctx, -0.12 - step, 0.1, 0.34, 0.2, 0.09, T.dark);
  oval(ctx, 0, 0, 0.27, 0.5, T.shirts[seed % T.shirts.length]);
  disk(ctx, 0.04, 0, 0.25, T.skins[seed % T.skins.length]);
  ctx.beginPath();
  ctx.arc(-0.02, 0, 0.26, Math.PI * 0.55, Math.PI * 1.45);
  ctx.fillStyle = T.face;
  ctx.fill();
}

function critter(ctx: Ctx, tr: Traffic, theme: Theme, seed: number, t: number, heading: number) {
  if (tr.skin === "sheep") {
    disk(ctx, 0.1, 0.25, tr.r + 0.1, T.shade);
    for (let k = 0; k < 8; k++) disk(ctx, Math.cos((k / 8) * TAU) * 0.5, Math.sin((k / 8) * TAU) * 0.4, 0.33, T.woolShade);
    for (let k = 0; k < 7; k++) disk(ctx, Math.cos((k / 7) * TAU) * 0.36, Math.sin((k / 7) * TAU) * 0.28, 0.32, T.wool);
    disk(ctx, 0, 0, 0.4, T.wool);
    oval(ctx, 0.78, Math.sin(t * 6 + seed) * 0.05, 0.27, 0.2, T.face);
    oval(ctx, 0.66, -0.22, 0.09, 0.14, T.face);
    oval(ctx, 0.66, 0.22, 0.09, 0.14, T.face);
  } else if (tr.skin === "ghost") {
    const color = T.ghosts[seed % T.ghosts.length];
    ctx.rotate(-heading);
    ctx.scale(tr.r / 0.7, tr.r / 0.7);
    oval(ctx, 0.12, 0.72, 0.62, 0.22, T.shade);
    ctx.beginPath();
    ctx.arc(0, -0.08, 0.68, Math.PI, TAU);
    ctx.lineTo(0.68, 0.62);
    for (let k = 1; k <= 4; k++) ctx.lineTo(0.68 - k * 0.34, 0.62 - (k % 2 ? 0.22 : 0) + Math.sin(t * 8) * 0.04);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    const lx = Math.cos(heading) * 0.09,
      ly = Math.sin(heading) * 0.09;
    for (const x of [-0.26, 0.26]) {
      oval(ctx, x, -0.12, 0.18, 0.23, T.white);
      disk(ctx, x + lx, -0.12 + ly, 0.1, T.glass);
    }
  } else if (theme === "ice") {
    ctx.rotate(Math.sin(t * 8 + seed) * 0.16);
    disk(ctx, 0.1, 0.22, 0.48, T.shade);
    oval(ctx, 0, 0, 0.42, 0.48, T.penguin);
    oval(ctx, 0.1, 0, 0.26, 0.32, T.white);
    disk(ctx, 0.16, 0, 0.27, T.penguin);
    path(ctx, [
      { x: 0.36, y: -0.12 },
      { x: 0.64, y: 0 },
      { x: 0.36, y: 0.12 },
    ]);
    ctx.fillStyle = T.beak;
    ctx.fill();
  } else person(ctx, seed, t);
}

export function drawHedge(ctx: Ctx, w: Wall, low: string, high: string) {
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  path(ctx, w.pts, false);
  ctx.strokeStyle = low;
  ctx.lineWidth = w.w + 0.5;
  ctx.stroke();
  for (let i = 1; i < w.pts.length; i++) {
    const a = w.pts[i - 1],
      b = w.pts[i];
    const n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / 0.62));
    for (let k = 0; k <= n; k++) {
      const p = lerp(a, b, k / n),
        r = rng(Math.round(p.x * 31 + p.y * 97) + 7);
      disk(ctx, p.x + (r() - 0.5) * 0.3, p.y + (r() - 0.5) * 0.3 - 0.08, 0.3 + r() * 0.16, high);
    }
  }
}

export function drawTraffic(ctx: Ctx, c: Course, clock: number, t: number, live: Live | undefined, view: View) {
  c.wild!.traffic.forEach((tr, i) => {
    if (live?.wrecked[i] || !polyInView(view, runOf(tr), tr.half + 8)) return;
    for (let j = 0; j < tr.n; j++) {
      const u = roadUser(tr, j, roadClock(live, clock));
      if (!inView(view, u.at, tr.half + 8)) continue;
      const heading = Math.atan2(u.vel.y, u.vel.x);
      const seed = i * 7 + j * 3;
      if (tr.skin === "piston") {
        const along = Math.atan2(tr.b.y - tr.a.y, tr.b.x - tr.a.x);
        at(ctx, u.at, along, () => {
          const l = tr.half + tr.r;
          slab(ctx, -l - 6, -0.28, 6.4, 0.56, 0.1, T.steelDark);
          slab(ctx, -l + 0.15, -tr.r + 0.35, l * 2, tr.r * 2, 0.25, T.shade);
          slab(ctx, -l, -tr.r, l * 2, tr.r * 2, 0.25, T.steel);
          ctx.save();
          ctx.beginPath();
          ctx.roundRect(l - 0.85, -tr.r, 0.85, tr.r * 2, 0.2);
          ctx.clip();
          for (let k = -3; k < 6; k++) {
            path(ctx, [
              { x: l - 1, y: -tr.r + k * 0.6 },
              { x: l, y: -tr.r + k * 0.6 - 0.7 },
              { x: l, y: -tr.r + k * 0.6 - 0.4 },
              { x: l - 1, y: -tr.r + k * 0.6 + 0.3 },
            ]);
            ctx.fillStyle = T.hazardStripe;
            ctx.fill();
          }
          ctx.restore();
        });
        continue;
      }
      const L = Math.hypot(tr.b.x - tr.a.x, tr.b.y - tr.a.y);
      const edge = Math.min(Math.hypot(u.at.x - tr.a.x, u.at.y - tr.a.y), L - Math.hypot(u.at.x - tr.a.x, u.at.y - tr.a.y));
      const seen = "loop" in tr.run && c.theme !== "city" ? Math.max(0, Math.min(1, (edge - 3.6) / 2.2)) : 1;
      const was = ctx.globalAlpha;
      ctx.globalAlpha = was * seen;
      at(ctx, u.at, heading, () => {
        if (tr.skin === "car" || tr.skin === "bus") vehicle(ctx, tr, tr.skin === "bus" ? T.bus : T.cars[seed % T.cars.length]);
        else if (tr.skin === "packet") {
          const l = tr.half + tr.r;
          slab(ctx, -l + 0.12, -tr.r + 0.3, l * 2, tr.r * 2, 0.15, T.shade);
          for (let k = 1; k <= 3; k++)
            faded(ctx, 0.28 - k * 0.07, () => slab(ctx, -l - k * 0.9, -tr.r * 0.7, 1.2, tr.r * 1.4, 0.15, T.packet));
          slab(ctx, -l, -tr.r, l * 2, tr.r * 2, 0.18, T.packet);
          ctx.strokeStyle = T.signInk;
          ctx.lineWidth = 0.13;
          ctx.beginPath();
          ctx.moveTo(-l + 0.15, -tr.r + 0.15);
          ctx.lineTo(0, 0.12);
          ctx.lineTo(l - 0.15, -tr.r + 0.15);
          ctx.stroke();
        } else if (tr.skin === "barrel") {
          const l = tr.r;
          slab(ctx, -l + 0.12, -1.05 + 0.3, l * 2, 2.1, 0.3, T.shade);
          slab(ctx, -l, -1.05, l * 2, 2.1, 0.3, T.log);
          ctx.strokeStyle = T.logEnd;
          ctx.lineWidth = 0.1;
          ctx.beginPath();
          for (let k = 0; k < 4; k++) {
            const x = -l + (((clock * u.speed) / 2.2 + k * 0.4) % 1.6) * (l / 0.8);
            if (Math.abs(x) < l) {
              ctx.moveTo(x, -0.9);
              ctx.lineTo(x, 0.9);
            }
          }
          ctx.stroke();
          for (const y of [-0.8, 0.62]) slab(ctx, -l, y, l * 2, 0.18, 0.05, T.steelDark);
        } else critter(ctx, tr, c.theme, seed, t, heading);
      });
      ctx.globalAlpha = was;
    }
  });
}

export function drawMill(ctx: Ctx, m: Extract<Mover, { kind: "windmill" }>, angle: number, ball: Vec | null) {
  const across = Math.atan2(m.mouth[1].y - m.mouth[0].y, m.mouth[1].x - m.mouth[0].x);
  const near = ball && Math.hypot(ball.x - m.hub.x, ball.y - m.hub.y) < 3.2;
  at(ctx, m.hub, across, () => {
    slab(ctx, -2.8, -1 + 0.6, 5.6, 2, 0.4, T.shade);
    faded(ctx, near ? 0.35 : 1, () => {
      slab(ctx, -2.8, -1.05, 5.6, 2.1, 0.35, T.plasterShade);
      slab(ctx, -2.8, -1.05, 5.6, 1.7, 0.35, T.plaster);
      slab(ctx, -2.5, -0.85, 5, 1.5, 0.5, T.roof);
      slab(ctx, -2.5, -0.1, 5, 0.75, 0.35, T.roofDark);
      ctx.strokeStyle = T.roofDark;
      ctx.lineWidth = 0.07;
      ctx.beginPath();
      for (let x = -2.1; x < 2.4; x += 0.6) {
        ctx.moveTo(x, -0.8);
        ctx.lineTo(x, 0.6);
      }
      ctx.stroke();
    });
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(0, s * 1.05, 1.15, s > 0 ? Math.PI : 0, s > 0 ? TAU : Math.PI);
      ctx.fillStyle = T.dark;
      faded(ctx, near ? 0.25 : 0.85, () => ctx.fill());
    }
  });
  const spin = angle + across + Math.PI / 2;
  for (const pass of [0, 1])
    for (let k = 0; k < m.arms; k++)
      at(ctx, pass ? m.hub : { x: m.hub.x + 0.35, y: m.hub.y + 0.9 }, spin + (k * TAU) / m.arms, () => {
        if (!pass) {
          slab(ctx, 0.3, -0.1, m.L - 0.3, 1, 0.1, T.shade);
          return;
        }
        slab(ctx, 0.9, 0.05, m.L - 0.9, 0.95, 0.08, T.sail);
        ctx.strokeStyle = T.sailLine;
        ctx.lineWidth = 0.07;
        ctx.beginPath();
        for (let x = 0.9; x <= m.L + 0.01; x += (m.L - 0.9) / 5) {
          ctx.moveTo(x, 0);
          ctx.lineTo(x, 1);
        }
        ctx.moveTo(0.9, 0.52);
        ctx.lineTo(m.L, 0.52);
        ctx.stroke();
        slab(ctx, 0, -0.12, m.L, 0.22, 0.08, T.sailLine);
      });
  disk(ctx, m.hub.x, m.hub.y, 0.55, T.sailLine);
  disk(ctx, m.hub.x, m.hub.y, 0.36, T.brass);
}

export type Lean = { x: number; y: number };
const leaning = (p: Vec, eye: Lean, h: number): Vec => {
  const k = h * 0.022;
  const cap = (d: number) => Math.max(-14, Math.min(14, d));
  return { x: p.x + cap(p.x - eye.x) * k, y: p.y + cap(p.y - eye.y) * k };
};

const CROWN = { layers: 4, looks: 6, px: 96, reach: 1.05 };
const crowns = new Map<string, HTMLCanvasElement>();
function crown(look: number, layer: number, fill: string) {
  const key = `${look}${layer}${fill}`;
  const had = crowns.get(key);
  if (had) return had;
  const cv = document.createElement("canvas");
  cv.width = cv.height = CROWN.px;
  const g = cv.getContext("2d")!;
  g.translate(CROWN.px / 2, CROWN.px / 2);
  g.scale(CROWN.px / 2 / CROWN.reach, CROWN.px / 2 / CROWN.reach);
  const n = 8,
    spin = (look / CROWN.looks) * TAU + layer * 0.4;
  path(
    g,
    Array.from({ length: n * 2 }, (_, i) => {
      const a = spin + (i / (n * 2)) * TAU,
        d = i % 2 ? 0.78 : 1.05;
      return { x: Math.cos(a) * d, y: Math.sin(a) * d };
    }),
  );
  g.fillStyle = fill;
  g.fill();
  crowns.set(key, cv);
  return cv;
}

export function drawTree(ctx: Ctx, p: Vec, r: number, h: number, seed: number, eye: Lean, low: string, high: string, alpha = 1) {
  oval(ctx, p.x + 0.35, p.y + 0.6, r * 1.15, r * 1.02, T.shade);
  const was = ctx.globalAlpha;
  ctx.globalAlpha = was * alpha;
  for (let k = 0; k < CROWN.layers; k++) {
    const u = k / (CROWN.layers - 1);
    const q = leaning(p, eye, h * (0.35 + 0.65 * u));
    const s = r * (1.22 - u * 0.82) * CROWN.reach;
    ctx.drawImage(crown(seed % CROWN.looks, k, k % 2 ? high : low), q.x - s, q.y - s, s * 2, s * 2);
  }
  ctx.globalAlpha = was;
}

type Growth = { p: Vec; w: number; h: number; tall: number; seed: number };
const PLANTING: Partial<Record<Theme, { gap: number; seed: number; grow: (p: Vec, r: () => number) => Growth & { room: number } }>> = {
  forest: {
    gap: 2.5,
    seed: 41,
    grow: (p, r) => {
      const w = 1.1 + r() * 0.8;
      return { p, w, h: w, tall: 5, seed: Math.floor(r() * 9999), room: w + 0.15 };
    },
  },
  city: {
    gap: 7.5,
    seed: 43,
    grow: (p, r) => {
      const w = 2 + r() * 1.6,
        h = 2 + r() * 1.6;
      return { p, w, h, tall: 4 + r() * 9, seed: Math.floor(r() * 99), room: Math.hypot(w, h) + 0.4 };
    },
  },
};
const plots = new WeakMap<Course, Map<string, Growth | null>>();

export function drawCanopy(ctx: Ctx, c: Course, view: View, eye: Lean | null) {
  const planting = PLANTING[c.theme];
  if (!planting) return;
  const L = wildLook(c.theme);
  let grown = plots.get(c);
  if (!grown) plots.set(c, (grown = new Map()));
  cells(view, planting.gap, planting.seed, (x, y, r) => {
    const key = `${x.toFixed(3)}:${y.toFixed(3)}`;
    let g = grown.get(key);
    if (g === undefined) {
      const made = planting.grow({ x, y }, r);
      grown.set(key, (g = offLand(c, x, y, made.room) ? made : null));
    }
    if (!g) return;
    if (c.theme === "city") building(ctx, g.p, g.w, g.h, g.tall, g.seed, eye ?? g.p);
    else drawTree(ctx, g.p, g.w, g.tall, g.seed, eye ?? g.p, L.offAlt, L.offHot);
  });
}
function offLand(c: Course, x: number, y: number, r: number) {
  const near = c.greens.map((g) => g.poly).filter((b) => polyInView({ x0: x, y0: y, x1: x, y1: y }, b, r));
  const land = (p: Vec) => near.filter((b) => inPoly(p, b)).length % 2 === 1;
  if (near.length && land({ x, y })) return false;
  for (let k = 0; near.length && k < 12; k++)
    if (land({ x: x + Math.cos((k / 12) * TAU) * r, y: y + Math.sin((k / 12) * TAU) * r })) return false;
  return !c.wild!.traffic.some((tr) => "loop" in tr.run && besideLane(tr, x, y, r + 1));
}

export function drawLilies(ctx: Ctx, c: Course, view: View) {
  if (c.theme !== "swamp" && c.theme !== "hills") return;
  cells(view, 5.5, 45, (x, y, r) => {
    if (!offLand(c, x, y, 1.6)) return;
    const s = 0.35 + r() * 0.35,
      a = r() * TAU;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.arc(x, y, s, a, a + 5.5);
    ctx.closePath();
    ctx.fillStyle = T.lilyPad;
    ctx.fill();
    if (r() < 0.4) disk(ctx, x, y, s * 0.35, T.lilyFlower);
  });
}
function besideLane(tr: Traffic, x: number, y: number, r: number) {
  const dx = tr.b.x - tr.a.x,
    dy = tr.b.y - tr.a.y,
    l2 = dx * dx + dy * dy || 1;
  const k = Math.max(0, Math.min(1, ((x - tr.a.x) * dx + (y - tr.a.y) * dy) / l2));
  return Math.hypot(tr.a.x + dx * k - x, tr.a.y + dy * k - y) < r + tr.r;
}

function building(ctx: Ctx, p: Vec, w: number, h: number, tall: number, seed: number, eye: Lean) {
  const base = [
    { x: p.x - w, y: p.y - h },
    { x: p.x + w, y: p.y - h },
    { x: p.x + w, y: p.y + h },
    { x: p.x - w, y: p.y + h },
  ];
  const top = base.map((q) => leaning(q, eye, tall));
  slab(ctx, p.x - w + 0.5, p.y - h + 0.9, w * 2, h * 2, 0.1, T.shade);
  const roof = T.roofs[seed % T.roofs.length];
  for (let k = 0; k < 4; k++) {
    const a = base[k],
      b = base[(k + 1) % 4],
      c2 = top[(k + 1) % 4],
      d = top[k];
    const front = (b.x - a.x) * (d.y - a.y) - (b.y - a.y) * (d.x - a.x);
    if (front > 0) continue;
    path(ctx, [a, b, c2, d]);
    ctx.fillStyle = roof;
    ctx.fill();
    faded(ctx, 1, () => {
      ctx.fillStyle = T.shade;
      ctx.fill();
    });
    const cols = Math.max(2, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / 0.9));
    ctx.fillStyle = T.window;
    ctx.beginPath();
    for (let i = 0; i < cols; i++)
      for (const [v0, v1] of [
        [0.2, 0.42],
        [0.58, 0.8],
      ]) {
        if (rng(seed * 31 + i * 7 + k * 13 + v0 * 100)() < 0.45) continue;
        const u0 = (i + 0.25) / cols,
          u1 = (i + 0.75) / cols;
        const P = (u: number, s: number) => lerp(lerp(a, b, u), lerp(d, c2, u), s);
        [P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1)].forEach((q, n) => (n ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
        ctx.closePath();
      }
    faded(ctx, 0.8, () => ctx.fill());
  }
  path(ctx, top);
  ctx.fillStyle = roof;
  ctx.fill();
  ctx.strokeStyle = T.soft;
  ctx.lineWidth = 0.25;
  ctx.stroke();
  const m = mid(top[0], top[2]);
  slab(ctx, m.x - w * 0.45, m.y - h * 0.4, w * 0.6, h * 0.5, 0.08, T.steel);
  slab(ctx, m.x + w * 0.2, m.y + h * 0.1, w * 0.35, h * 0.35, 0.08, T.steelDark);
}
