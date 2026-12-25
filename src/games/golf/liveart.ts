import { inPoly, rng, type Course, type Theme, type Vec } from "../../../convex/golf/engine";
import { cleared } from "../../../convex/golf/live";
import { footAt, footWalks, KEG, roadPace, SURGE, surging, type Live } from "../../../convex/golf/wild";
import { at, disk, faded, inView, oval, path, polyInView, slab, TAU, type View } from "./brush";
import { FOG, PLAIN_FOG, TOYS as T } from "./palette";
import { lavaPool } from "./wildart";

type Ctx = CanvasRenderingContext2D;

export function drawKegs(ctx: Ctx, c: Course, live: Live | undefined, clock: number, t: number, view: View) {
  c.wild!.kegs?.forEach((p, i) => {
    if (!inView(view, p, 1.5)) return;
    const blow = live?.kegs[i] ?? KEG.whole;
    if (blow === KEG.gone) {
      faded(ctx, 0.55, () => {
        for (let k = 0; k < 7; k++) {
          const a = (k / 7) * TAU + i;
          oval(ctx, p.x + Math.cos(a) * 0.5, p.y + Math.sin(a) * 0.4, 0.55, 0.42, T.scorch);
        }
      });
      return;
    }
    const lit = blow >= 0,
      R = KEG.r * (lit ? 1.08 + 0.08 * Math.sin(t * 40) : 1);
    disk(ctx, p.x + 0.14, p.y + 0.24, R, T.shade);
    disk(ctx, p.x, p.y, R, T.kegDark);
    disk(ctx, p.x, p.y, R * 0.84, T.kegHoop);
    disk(ctx, p.x, p.y, R * 0.72, T.keg);
    ctx.strokeStyle = T.kegDark;
    ctx.lineWidth = 0.05;
    ctx.beginPath();
    for (const y of [-0.3, 0, 0.3]) {
      const w = Math.sqrt(0.49 - y * y) * R;
      ctx.moveTo(p.x - w, p.y + y * R);
      ctx.lineTo(p.x + w, p.y + y * R);
    }
    ctx.stroke();
    disk(ctx, p.x, p.y, 0.12, T.dark);
    ctx.strokeStyle = T.woolShade;
    ctx.lineWidth = 0.08;
    ctx.lineCap = "round";
    const left = lit ? Math.max(0, Math.min(1, (blow - clock) / KEG.fuse)) : 1;
    const tip = { x: p.x + 0.55 * left, y: p.y - 0.55 * left };
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.quadraticCurveTo(p.x + 0.35 * left, p.y - 0.05, tip.x, tip.y);
    ctx.stroke();
    if (lit)
      for (let k = 0; k < 6; k++) {
        const a = k * 1.05 + t * 9;
        disk(ctx, tip.x + Math.cos(a) * 0.2, tip.y + Math.sin(a) * 0.2, 0.09, k % 2 ? T.spark : T.lavaHot);
      }
  });
}

type Vein = Vec[];
const veins = new WeakMap<Vec[], Vein[]>();
export function veinsOf(poly: Vec[], i: number) {
  const had = veins.get(poly);
  if (had) return had;
  const m = poly.reduce((a, p) => ({ x: a.x + p.x / poly.length, y: a.y + p.y / poly.length }), { x: 0, y: 0 });
  const r = rng(i * 31 + 5);
  const made = Array.from({ length: 6 }, (_, k) => {
    let a = (k / 6) * TAU + r();
    const vein = [m];
    for (let j = 0; j < 4; j++) {
      a += (r() - 0.5) * 1.3;
      const p = { x: vein[j].x + Math.cos(a) * 0.75, y: vein[j].y + Math.sin(a) * 0.75 };
      if (!inPoly(p, poly)) break;
      vein.push(p);
    }
    return vein;
  });
  veins.set(poly, made);
  return made;
}
function cracks(ctx: Ctx, poly: Vec[], i: number) {
  ctx.lineCap = "round";
  ctx.beginPath();
  for (const vein of veinsOf(poly, i)) vein.forEach((p, k) => (k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.stroke();
}

export function drawDarkStone(ctx: Ctx, c: Course, view: View) {
  c.wild!.surge?.forEach((poly, i) => {
    if (!polyInView(view, poly)) return;
    path(ctx, poly);
    ctx.fillStyle = T.darkStone;
    ctx.fill();
    ctx.strokeStyle = T.darkStoneCrack;
    ctx.lineWidth = 0.13;
    cracks(ctx, poly, i);
  });
}
export function drawSurge(ctx: Ctx, c: Course, live: Live | undefined, clock: number, t: number, view: View) {
  const up = surging(live, clock);
  const glow = live?.surge && live.surge.at >= 0 ? Math.min(1, (clock - live.surge.at) / SURGE.glow) : 0;
  c.wild!.surge?.forEach((poly, i) => {
    if (!polyInView(view, poly)) return;
    if (up) return lavaPool(ctx, poly, t);
    faded(ctx, Math.min(1, 0.35 + 0.15 * Math.sin(t * 2 + i) + glow * 0.6), () => {
      ctx.strokeStyle = glow > 0.5 ? T.lavaHot : T.lava;
      ctx.lineWidth = 0.09 + glow * 0.16;
      cracks(ctx, poly, i);
    });
  });
}

export function drawFoot(ctx: Ctx, live: Live | undefined, wild: { foot?: Vec }, clock: number, t: number) {
  const p = (live && footAt(live, clock)) ?? wild.foot;
  if (!p) return;
  const walks = !!live && footWalks(live, clock),
    k = live?.foot;
  const heading = k && (k.a.x !== k.b.x || k.a.y !== k.b.y) ? Math.atan2(k.b.y - k.a.y, k.b.x - k.a.x) : Math.PI / 2;
  const swing = walks ? Math.sin(t * 7) : Math.sin(t * 1.4) * 0.12;
  disk(ctx, p.x + 0.25, p.y + 0.5, 1.5, T.shade);
  at(ctx, p, heading, () => {
    for (const s of [-1, 1]) {
      oval(ctx, 0.35 + swing * s * 0.75, s * 0.5, 0.62, 0.34, T.dark);
      oval(ctx, 0.3 - swing * s * 0.8, s * 1.35, 0.72, 0.36, T.fur);
      disk(ctx, 0.95 - swing * s * 0.8, s * 1.3, 0.27, T.furFace);
    }
    const n = 22;
    path(
      ctx,
      Array.from({ length: n * 2 }, (_, i) => {
        const a = (i / (n * 2)) * TAU,
          d = i % 2 ? 1 : 1.14;
        return { x: Math.cos(a) * 0.86 * d, y: Math.sin(a) * 1.3 * d };
      }),
    );
    ctx.fillStyle = T.fur;
    ctx.fill();
    oval(ctx, -0.1, 0, 0.55, 0.9, T.furLight);
    disk(ctx, 0.42, 0, 0.62, T.fur);
    oval(ctx, 0.66, 0, 0.34, 0.42, T.furFace);
    for (const s of [-1, 1]) disk(ctx, 0.78, s * 0.17, 0.085, T.dark);
  });
}

export function drawTrails(ctx: Ctx, live: Live | undefined, t: number) {
  for (const k of live?.trails ?? []) {
    if (k.pts.length < 2) continue;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    path(ctx, k.pts, false);
    faded(ctx, 0.28, () => {
      ctx.strokeStyle = T.packet;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    });
    ctx.lineWidth = 0.16;
    ctx.setLineDash([0.5, 0.9]);
    ctx.lineDashOffset = -t * 5;
    faded(ctx, 0.95, () => ctx.stroke());
    ctx.setLineDash([]);
    ctx.lineDashOffset = 0;
  }
}

export function drawLights(ctx: Ctx, c: Course, live: Live | undefined, clock: number) {
  const slow = roadPace(live, clock) < 1,
    wait = !!live?.light && live.light.flip >= 0;
  for (const z of c.zones) {
    if (z.kind !== "road" || z.poly.length !== 4) continue;
    for (const [i, j] of [
      [0, 2],
      [2, 0],
    ]) {
      const p = z.poly[i],
        q = z.poly[j],
        d = Math.hypot(q.x - p.x, q.y - p.y) || 1;
      const x = p.x - ((q.x - p.x) / d) * 0.6,
        y = p.y - ((q.y - p.y) / d) * 0.6;
      slab(ctx, x - 0.42 + 0.14, y - 1.05 + 0.26, 0.84, 2.1, 0.28, T.shade);
      slab(ctx, x - 0.42, y - 1.05, 0.84, 2.1, 0.28, T.pole);
      const on = wait ? 1 : slow ? 0 : 2;
      [T.lamps.stop, T.lamps.wait, T.lamps.go].forEach((color, k) => {
        if (k === on) faded(ctx, 0.35, () => disk(ctx, x, y + (k - 1) * 0.62, 0.5, color));
        disk(ctx, x, y + (k - 1) * 0.62, 0.25, k === on ? color : T.lamps.off);
      });
    }
  }
}

export function drawStump(ctx: Ctx, p: Vec, r: number) {
  const s = Math.min(0.55, r * 0.55);
  disk(ctx, p.x + 0.1, p.y + 0.16, s, T.shade);
  disk(ctx, p.x, p.y, s, T.stumpRing);
  disk(ctx, p.x, p.y, s * 0.82, T.stump);
  ctx.strokeStyle = T.stumpRing;
  ctx.lineWidth = 0.05;
  for (const k of [0.28, 0.55]) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, s * k, 0, TAU);
    ctx.stroke();
  }
}

export function drawWreck(ctx: Ctx, p: Vec, seed: number, size = 1) {
  const r = rng(seed);
  faded(ctx, 0.7, () => {
    for (let k = 0; k < 6; k++)
      disk(ctx, p.x + (r() - 0.5) * 1.6 * size, p.y + (r() - 0.5) * 1.6 * size, (0.35 + r() * 0.4) * size, T.scorch);
  });
  for (let k = 0; k < 7; k++)
    at(ctx, { x: p.x + (r() - 0.5) * 2.4 * size, y: p.y + (r() - 0.5) * 2.4 * size }, r() * TAU, () =>
      slab(ctx, -0.35, -0.1, 0.4 + r() * 0.5, 0.2, 0.05, k % 2 ? T.steelDark : T.log),
    );
}

export function drawOneWay(ctx: Ctx, a: Vec, b: Vec, hue: number, t: number) {
  const color = T.portals[hue % T.portals.length];
  disk(ctx, a.x, a.y, 1.12, color);
  disk(ctx, a.x, a.y, 0.92, T.portalDeep);
  ctx.strokeStyle = color;
  ctx.lineCap = "round";
  ctx.lineWidth = 0.13;
  for (let k = 0; k < 4; k++) {
    const s = t * 2.6 + (k * TAU) / 4;
    ctx.beginPath();
    for (let j = 0; j <= 8; j++) {
      const u = j / 8,
        d = 0.85 * (1 - u * 0.85);
      ctx.lineTo(a.x + Math.cos(s + u * 2.4) * d, a.y + Math.sin(s + u * 2.4) * d);
    }
    ctx.stroke();
  }
  faded(ctx, 0.3, () => disk(ctx, b.x, b.y, 0.95, color));
  ctx.lineWidth = 0.17;
  ctx.setLineDash([0.45, 0.32]);
  ctx.lineDashOffset = -t * 1.2;
  ctx.beginPath();
  ctx.arc(b.x, b.y, 0.95, 0, TAU);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.lineDashOffset = 0;
  const out = (t * 0.8) % 1;
  faded(ctx, 1 - out, () => {
    ctx.lineWidth = 0.1;
    ctx.beginPath();
    ctx.arc(b.x, b.y, 0.3 + out * 0.6, 0, TAU);
    ctx.stroke();
  });
}

export function drawSlime(ctx: Ctx, p: Vec, r: number, t: number) {
  faded(ctx, 0.92, () => {
    ctx.beginPath();
    ctx.arc(p.x, p.y, r * 1.12, Math.PI * 0.96, TAU + 0.12);
    for (let k = 0; k < 4; k++) {
      const x = p.x + r * (0.95 - k * 0.62),
        d = r * (0.42 + 0.28 * Math.sin(k * 2.1 + t * 1.8));
      ctx.quadraticCurveTo(x, p.y + d + r * 0.3, x - r * 0.31, p.y + r * 0.08);
    }
    ctx.closePath();
    ctx.fillStyle = T.slime;
    ctx.fill();
  });
  disk(ctx, p.x - r * 0.35, p.y - r * 0.45, r * 0.2, T.poisonLight);
}

const PUFF_PX = 160;
const sprites = new Map<string, HTMLCanvasElement>();
function puff(theme: Theme, k: number) {
  const key = `${theme}${k}`;
  const had = sprites.get(key);
  if (had) return had;
  const cv = document.createElement("canvas");
  cv.width = cv.height = PUFF_PX;
  const g = cv.getContext("2d")!;
  const [low, high] = FOG[theme] ?? PLAIN_FOG;
  const r = rng(k * 77 + 3);
  g.translate(PUFF_PX / 2, PUFF_PX / 2);
  g.scale(PUFF_PX / 2, PUFF_PX / 2);
  const soft = (x: number, y: number, r: number, color: string) => {
    const shade = g.createRadialGradient(x, y, r * 0.6, x, y, r * 1.12);
    shade.addColorStop(0, color);
    shade.addColorStop(1, `${color}00`);
    g.beginPath();
    g.arc(x, y, r * 1.12, 0, TAU);
    g.fillStyle = shade;
    g.fill();
  };
  for (let j = 0; j < 9; j++) {
    const a = (j / 9) * TAU + r();
    soft(Math.cos(a) * 0.44, Math.sin(a) * 0.4, 0.34 + r() * 0.12, low);
  }
  soft(0, 0, 0.62, low);
  for (let j = 0; j < 6; j++) {
    const a = (j / 6) * TAU + r() * 2;
    g.globalAlpha = 0.6;
    soft(Math.cos(a) * 0.3 - 0.08, Math.sin(a) * 0.26 - 0.12, 0.22 + r() * 0.12, high);
  }
  sprites.set(key, cv);
  return cv;
}

export function drawFog(ctx: Ctx, c: Course, live: Live | undefined, t: number, view: View) {
  c.wild!.fog?.forEach((bank, i) =>
    bank.forEach((p, k) => {
      if (live && cleared(live, i, k)) return;
      const R = p.r * 1.65;
      if (p.x + R < view.x0 || p.x - R > view.x1 || p.y + R < view.y0 || p.y - R > view.y1) return;
      const x = p.x + Math.sin(t * 0.35 + k * 1.7) * 0.28,
        y = p.y + Math.cos(t * 0.3 + k * 2.3) * 0.2;
      faded(ctx, 0.97, () => ctx.drawImage(puff(c.theme, k % 4), x - R, y - R, R * 2, R * 2));
    }),
  );
}
