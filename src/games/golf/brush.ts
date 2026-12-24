import { rng, type Vec } from "../../../convex/golf/engine";

type Ctx = CanvasRenderingContext2D;
export type View = { x0: number; y0: number; x1: number; y1: number };
export const TAU = Math.PI * 2;

export function path(ctx: Ctx, pts: Vec[], closed = true) {
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  if (closed) ctx.closePath();
}
export function outline(ctx: Ctx, boards: Vec[][]) {
  ctx.beginPath();
  for (const b of boards) {
    b.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
  }
}
export const disk = (ctx: Ctx, x: number, y: number, r: number, fill: string) => {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fillStyle = fill;
  ctx.fill();
};
export const oval = (ctx: Ctx, x: number, y: number, rx: number, ry: number, fill: string) => {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, TAU);
  ctx.fillStyle = fill;
  ctx.fill();
};
export const slab = (ctx: Ctx, x: number, y: number, w: number, h: number, r: number, fill: string) => {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
};
export const at = (ctx: Ctx, p: Vec, angle: number, draw: () => void) => {
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(angle);
  draw();
  ctx.restore();
};
export const faded = (ctx: Ctx, k: number, draw: () => void) => {
  const was = ctx.globalAlpha;
  ctx.globalAlpha = was * k;
  draw();
  ctx.globalAlpha = was;
};
export function cells(view: View, gap: number, seed: number, draw: (x: number, y: number, r: () => number) => void) {
  for (let i = Math.floor(view.x0 / gap) - 1; i * gap < view.x1 + gap; i++)
    for (let j = Math.floor(view.y0 / gap) - 1; j * gap < view.y1 + gap; j++) {
      const r = rng((i + 500) * 7919 + (j + 500) * 104729 + seed);
      draw((i + r()) * gap, (j + r()) * gap, r);
    }
}

export const inView = (view: View, p: Vec, r: number) => p.x + r > view.x0 && p.x - r < view.x1 && p.y + r > view.y0 && p.y - r < view.y1;
export const boundsOf = (pts: Vec[]): View => {
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const p of pts) {
    b.x0 = Math.min(b.x0, p.x);
    b.y0 = Math.min(b.y0, p.y);
    b.x1 = Math.max(b.x1, p.x);
    b.y1 = Math.max(b.y1, p.y);
  }
  return b;
};
const boxes = new WeakMap<Vec[], View>();
export function polyInView(view: View, poly: Vec[], pad = 0) {
  let b = boxes.get(poly);
  if (!b) boxes.set(poly, (b = boundsOf(poly)));
  return b.x1 + pad > view.x0 && b.x0 - pad < view.x1 && b.y1 + pad > view.y0 && b.y0 - pad < view.y1;
}
export const grown = (view: View, by: number): View => ({ x0: view.x0 - by, y0: view.y0 - by, x1: view.x1 + by, y1: view.y1 + by });
