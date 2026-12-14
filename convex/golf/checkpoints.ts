import { CUP_SAFE_R, inPoly, standable, type Course, type Vec, type World } from "./engine";
import { dcos, dsin, DTWO_PI, hyp } from "./dmath";
import { distanceField } from "./distance";

export const CHECKPOINTS = { from: 50, every: 32, end: 14, start: 12, look: 3, ways: 12, most: 6, pad: 1.8 };
const STEP = 1;
const TILTED = new Set(["slope", "mound", "boost", "ramp", "conveyor", "wind"]);

function level(c: Course, p: Vec) {
  const pad = CHECKPOINTS.pad;
  const around = [p, v2(p.x + pad, p.y), v2(p.x - pad, p.y), v2(p.x, p.y + pad), v2(p.x, p.y - pad)];
  if (c.zones.some((z) => TILTED.has(z.kind) && around.some((q) => inPoly(q, z.poly)))) return false;
  const busy = [...c.boxes, ...(c.mines ?? []), ...c.portals.flatMap((pt) => [pt.a, pt.b]), ...c.wells.map((wl) => wl.at)];
  if (busy.some((q) => hyp(q.x - p.x, q.y - p.y) < 1.6)) return false;
  return c.movers.every((m) => {
    const at =
      m.kind === "spinner" || m.kind === "sweeper"
        ? m.at
        : m.kind === "slider" || m.kind === "door"
          ? v2((m.a.x + m.b.x) / 2, (m.a.y + m.b.y) / 2)
          : m.hub;
    const reach =
      m.kind === "spinner" || m.kind === "sweeper"
        ? m.L + 1.5
        : m.kind === "slider" || m.kind === "door"
          ? hyp(m.a.x - m.b.x, m.a.y - m.b.y) / 2 + 2.5
          : 4;
    return hyp(at.x - p.x, at.y - p.y) > reach;
  });
}
const v2 = (x: number, y: number): Vec => ({ x, y });

export function walkToCup(c: Course, field: (x: number, y: number) => number): Vec[] {
  const path: Vec[] = [c.tee];
  let p = c.tee,
    here = field(p.x, p.y);
  for (let i = 0; i < 4000 && hyp(p.x - c.cup.x, p.y - c.cup.y) > STEP * 2; i++) {
    let best: Vec | null = null,
      bestD = here;
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * DTWO_PI;
      const q = v2(p.x + dcos(a) * STEP, p.y + dsin(a) * STEP);
      const d = field(q.x, q.y);
      if (d < bestD) {
        best = q;
        bestD = d;
      }
    }
    if (!best) break;
    p = best;
    here = bestD;
    path.push(p);
  }
  return path;
}

function spotNear(c: Course, w: World, at: Vec, ok: (p: Vec) => boolean): Vec | null {
  for (let r = 0; r <= CHECKPOINTS.look; r += 0.5)
    for (let k = 0; k < (r ? CHECKPOINTS.ways : 1); k++) {
      const a = (k / CHECKPOINTS.ways) * DTWO_PI;
      const p = v2(at.x + dcos(a) * r, at.y + dsin(a) * r);
      if (ok(p) && standable(w, p) && level(c, p)) return p;
    }
  return null;
}

export function checkpointsFor(c: Course, w: World): Vec[] {
  const field = distanceField(c, w);
  const total = field(c.tee.x, c.tee.y);
  if (!Number.isFinite(total) || total < CHECKPOINTS.from) return [];
  const path = walkToCup(c, field);
  const out: Vec[] = [];
  let walked = 0,
    next = CHECKPOINTS.every;
  for (let i = 1; i < path.length && out.length < CHECKPOINTS.most; i++) {
    walked += hyp(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y);
    if (walked < next) continue;
    const left = field(path[i].x, path[i].y);
    if (left < CHECKPOINTS.end) break;
    const ok = (p: Vec) =>
      hyp(p.x - c.cup.x, p.y - c.cup.y) > CUP_SAFE_R + 2 &&
      hyp(p.x - c.tee.x, p.y - c.tee.y) > CHECKPOINTS.start &&
      field(p.x, p.y) < field(out.at(-1)?.x ?? c.tee.x, out.at(-1)?.y ?? c.tee.y) - CHECKPOINTS.every / 2;
    const spot = spotNear(c, w, path[i], ok);
    if (!spot) continue;
    out.push(spot);
    next = walked + CHECKPOINTS.every;
  }
  return out;
}
