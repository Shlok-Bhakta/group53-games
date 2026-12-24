import type { View } from "./brush";
import type { Camera } from "./toy";

type Ctx = CanvasRenderingContext2D;
export type Layer = { paint: (ctx: Ctx, view: View, res: number) => void; covers: (view: View, res: number) => boolean };
type Tile = { art: HTMLCanvasElement | null; used: number };
type Level = { res: number; tiles: Map<string, Tile> };
type Span = { i0: number; j0: number; i1: number; j1: number };

const TILE_PX = 512;
const REUSE = 1.25;
const BUDGET_MS = 6;
const SPARE = 6;

export class Tiles {
  private now: Level | null = null;
  private old: Level | null = null;
  private frame = 0;
  constructor(private layer: Layer) {}

  draw(ctx: Ctx, cam: Camera, dpr: number) {
    const res = cam.s * dpr;
    this.frame++;
    if (!this.now || Math.max(res / this.now.res, this.now.res / res) > REUSE) {
      if (this.now && (!this.old || this.now.tiles.size >= this.old.tiles.size)) {
        release(this.old);
        this.old = this.now;
      } else release(this.now);
      this.now = { res, tiles: new Map() };
    }
    const span = this.span(ctx, cam, dpr, this.now);
    const missing: [number, number][] = [];
    for (let i = span.i0; i <= span.i1; i++)
      for (let j = span.j0; j <= span.j1; j++) if (!this.now.tiles.has(`${i}:${j}`)) missing.push([i, j]);
    const until = this.old ? performance.now() + BUDGET_MS : Infinity;
    let made = 0;
    for (const [i, j] of missing) {
      if (made && performance.now() > until) break;
      this.now.tiles.set(`${i}:${j}`, { art: this.make(this.now.res, i, j), used: this.frame });
      made++;
    }
    if (made === missing.length) {
      release(this.old);
      this.old = null;
      if (!made) this.lookAhead(span);
    } else this.stamp(ctx, cam, dpr, this.old!);
    this.stamp(ctx, cam, dpr, this.now);
    this.trim(span);
  }

  private lookAhead({ i0, j0, i1, j1 }: Span) {
    const { tiles, res } = this.now!;
    for (let i = i0 - 1; i <= i1 + 1; i++)
      for (let j = j0 - 1; j <= j1 + 1; j++) {
        const had = tiles.get(`${i}:${j}`);
        if (had) had.used = this.frame;
        else {
          tiles.set(`${i}:${j}`, { art: this.make(res, i, j), used: this.frame });
          return;
        }
      }
  }

  get res() {
    return this.now?.res ?? 0;
  }

  free() {
    release(this.now);
    release(this.old);
    this.now = this.old = null;
  }

  private span(ctx: Ctx, cam: Camera, dpr: number, level: Level): Span {
    const size = TILE_PX / level.res;
    const x0 = cam.x - cam.ox / cam.s,
      y0 = cam.y - cam.oy / cam.s;
    return {
      i0: Math.floor(x0 / size),
      j0: Math.floor(y0 / size),
      i1: Math.floor((x0 + ctx.canvas.width / dpr / cam.s) / size),
      j1: Math.floor((y0 + ctx.canvas.height / dpr / cam.s) / size),
    };
  }

  private make(res: number, i: number, j: number) {
    const size = TILE_PX / res;
    const view = { x0: i * size, y0: j * size, x1: (i + 1) * size, y1: (j + 1) * size };
    if (!this.layer.covers(view, res)) return null;
    const art = document.createElement("canvas");
    art.width = art.height = TILE_PX;
    const g = art.getContext("2d")!;
    g.setTransform(res, 0, 0, res, -view.x0 * res, -view.y0 * res);
    this.layer.paint(g, view, res);
    return art;
  }

  private stamp(ctx: Ctx, cam: Camera, dpr: number, level: Level) {
    const { i0, j0, i1, j1 } = this.span(ctx, cam, dpr, level);
    const size = (TILE_PX / level.res) * cam.s * dpr;
    const ox = (cam.ox - cam.x * cam.s) * dpr,
      oy = (cam.oy - cam.y * cam.s) * dpr;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++) {
        const tile = level.tiles.get(`${i}:${j}`);
        if (!tile) continue;
        tile.used = this.frame;
        if (!tile.art) continue;
        const x = Math.round(ox + i * size),
          y = Math.round(oy + j * size);
        ctx.drawImage(tile.art, x, y, Math.round(ox + (i + 1) * size) - x, Math.round(oy + (j + 1) * size) - y);
      }
    ctx.restore();
  }

  private trim({ i0, j0, i1, j1 }: Span) {
    const most = (i1 - i0 + 3) * (j1 - j0 + 3) + SPARE;
    const { tiles } = this.now!;
    if (tiles.size <= most) return;
    const oldest = [...tiles].filter(([, k]) => k.used < this.frame).sort(([, a], [, b]) => a.used - b.used);
    for (const [key, tile] of oldest.slice(0, tiles.size - most)) {
      drop(tile);
      tiles.delete(key);
    }
  }
}

function drop(tile: Tile) {
  if (tile.art) tile.art.width = tile.art.height = 0;
}
function release(level: Level | null) {
  level?.tiles.forEach(drop);
}
