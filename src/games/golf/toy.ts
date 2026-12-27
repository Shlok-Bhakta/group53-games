import {
  activeWind,
  BALL_R,
  CUP_R,
  CUP_SAFE_R,
  CHECK_R,
  LASER_R,
  PAD_SAFE_R,
  inPoly,
  newSim,
  poseOf,
  rng,
  sliderRect,
  type Area,
  type Course,
  type Mover,
  type Patch,
  type Prop,
  type Sim,
  type Theme,
  type Vec,
  type Zone,
} from "../../../convex/golf/engine";
import type { Missile, Storm } from "../../../convex/golf/world";
import { drifter, gustAt, WISPS, wispGap, wisps, type Wisp } from "./wind";
import {
  ARCADE_PALETTE,
  CITY_PALETTE,
  DESERT_PALETTE,
  FOREST_PALETTE,
  FX,
  ICE_PALETTE,
  ORBIT_PALETTE,
  PALETTE,
  SERVER_PALETTE,
  SWAMP_PALETTE,
  VOID_FALLBACK,
  VOLCANO_PALETTE,
  type CoursePalette,
} from "./palette";
import {
  drawDarkStone,
  drawFog,
  drawFoot,
  drawKegs,
  drawLights,
  drawOneWay,
  drawSlime,
  drawStump,
  drawSurge,
  drawTrails,
  drawWreck,
} from "./liveart";
import { boundsOf, inView, polyInView, type View } from "./brush";
import { Tiles } from "./tiles";
import {
  drawBackdrop,
  drawOutside,
  drawCannons,
  drawCanopy,
  drawHedge,
  drawLilies,
  drawItemMark,
  drawMill,
  drawPlanets,
  drawPlatforms,
  drawSigns,
  drawTexture,
  drawTides,
  drawTraffic,
  drawTree,
  drawWildZone,
} from "./wildart";

type Ctx = CanvasRenderingContext2D;

let C: CoursePalette = PALETTE;
let HOME: CoursePalette = PALETTE;
let AREAS: { poly: Vec[]; c: CoursePalette }[] = [];
let PX = 16;
const strideFor = (gap: number, px: number) => {
  let k = 1;
  while (gap * k * PX < px) k *= 2;
  return k;
};
const PALETTES: Partial<Record<Theme, CoursePalette>> = {
  ice: ICE_PALETTE,
  desert: DESERT_PALETTE,
  forest: FOREST_PALETTE,
  volcano: VOLCANO_PALETTE,
  swamp: SWAMP_PALETTE,
  city: CITY_PALETTE,
  orbit: ORBIT_PALETTE,
  arcade: ARCADE_PALETTE,
  server: SERVER_PALETTE,
};
const paletteOf = (theme: Theme) => PALETTES[theme] ?? PALETTE;
let DRESS = paletteOf;
const paint = (at: Vec) => {
  C = AREAS.find((a) => inPoly(at, a.poly))?.c ?? HOME;
};
const v0: Vec = { x: 0, y: 0 };
const SHADOW: Vec = { x: 0.1, y: 0.16 };
const BOARD_SHADOW: Vec = { x: 0.3, y: 0.45 };
export const CONFETTI = [PALETTE.flag, PALETTE.box, FX.confettiGreen, PALETTE.ramp, PALETTE.rail];

let theme: { bg: string; dot: string } | null = null;
export function refreshTheme() {
  theme = null;
}
function themeColors() {
  if (!theme) {
    const cs = typeof document !== "undefined" ? getComputedStyle(document.documentElement) : null;
    theme = {
      bg: cs?.getPropertyValue("--background").trim() || VOID_FALLBACK.bg,
      dot: cs?.getPropertyValue("--border").trim() || VOID_FALLBACK.dot,
    };
  }
  return theme;
}

function path(ctx: Ctx, pts: Vec[], closed = true) {
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  if (closed) ctx.closePath();
}
function circ(ctx: Ctx, x: number, y: number, r: number) {
  ctx.beginPath();
  ctx.arc(x, y, Math.max(0.001, r), 0, Math.PI * 2);
}
// platform: Safari renders tiny fractional font sizes under a big scale badly and snaps glyphs between hinted sizes, so text is drawn once, large, into its own canvas and scaled.
const GLYPH_PX = 96;
const glyphs = new Map<string, { img: HTMLCanvasElement; w: number; h: number; cx: number; cy: number }>();
function glyph(text: string, fill: string, stroke?: string) {
  const key = `${text}|${fill}|${stroke ?? ""}`;
  let g = glyphs.get(key);
  if (g) return g;
  const img = document.createElement("canvas");
  const g2 = img.getContext("2d")!;
  const font = `800 ${GLYPH_PX}px system-ui, sans-serif`;
  g2.font = font;
  const m = g2.measureText(text);
  const pad = stroke ? GLYPH_PX * 0.16 : 2;
  const w = Math.ceil(m.actualBoundingBoxLeft + m.actualBoundingBoxRight + pad * 2);
  const h = Math.ceil(m.actualBoundingBoxAscent + m.actualBoundingBoxDescent + pad * 2);
  img.width = w;
  img.height = h;
  const ox = pad + m.actualBoundingBoxLeft,
    oy = pad + m.actualBoundingBoxAscent;
  g2.font = font;
  g2.textBaseline = "alphabetic";
  if (stroke) {
    g2.lineJoin = "round";
    g2.lineWidth = GLYPH_PX * 0.22;
    g2.strokeStyle = stroke;
    g2.strokeText(text, ox, oy);
  }
  g2.fillStyle = fill;
  g2.fillText(text, ox, oy);
  g = { img, w, h, cx: w / 2, cy: h / 2 };
  glyphs.set(key, g);
  return g;
}

export function worldText(ctx: Ctx, text: string, x: number, y: number, size: number, fill: string, stroke?: string, scale = 1) {
  if (typeof document === "undefined" || scale <= 0) return;
  const g = glyph(text, fill, stroke);
  const k = (size * scale) / GLYPH_PX;
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(g.img, x - g.cx * k, y - g.cy * k, g.w * k, g.h * k);
  ctx.restore();
}

export const popIn = (k: number) => (k >= 1 ? 1 : k <= 0 ? 0 : 1 + 2.4 * (k - 1) ** 3 + 1.4 * (k - 1) ** 2);
export const ease = (k: number) => 1 - (1 - Math.max(0, Math.min(1, k))) ** 3;

export function drawBoard(ctx: Ctx, boards: Vec[][], cup: Vec | Vec[] | null, view: View, plain = false) {
  const cups = cup === null ? [] : Array.isArray(cup) ? cup : [cup];
  if (plain) {
    ctx.beginPath();
    for (const b of boards) {
      b.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
    }
    ctx.fillStyle = C.rough;
    ctx.fill("evenodd");
    return;
  }
  const outline = () => {
    ctx.beginPath();
    for (const b of boards) {
      b.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
    }
  };
  outline();
  ctx.fillStyle = C.grass;
  ctx.fill("evenodd");
  ctx.save();
  ctx.clip("evenodd");
  ctx.fillStyle = C.mow;
  const band = 2.4;
  const { x0, y0, x1, y1 } = view;
  ctx.beginPath();
  for (let k = Math.floor((x0 + y0) / (band * 2)) * band * 2; k < x1 + y1 + band * 2; k += band * 2) {
    ctx.moveTo(k - y1, y1);
    ctx.lineTo(k + band - y1, y1);
    ctx.lineTo(k + band - y0, y0);
    ctx.lineTo(k - y0, y0);
    ctx.closePath();
  }
  ctx.fill();
  for (const k of cups) {
    circ(ctx, k.x, k.y, 3.2);
    ctx.fillStyle = C.putting;
    ctx.fill();
  }
  ctx.restore();
}

const POND_BANDS = [
  ["water", 1, 1.7],
  ["waterLight", 0.45, 0.65],
] as const;
const SEA_BANDS = [
  ["water", 1, 5],
  ["waterLight", 0.3, 2.6],
  ["waterLight", 0.45, 1.2],
] as const;
function bands(ctx: Ctx, poly: Vec[], list: readonly (readonly ["water" | "waterLight", number, number])[]) {
  const base = ctx.globalAlpha;
  ctx.lineJoin = "round";
  for (const [color, alpha, reach] of list) {
    ctx.strokeStyle = C[color];
    ctx.globalAlpha = base * alpha;
    ctx.lineWidth = reach * 2;
    path(ctx, poly);
    ctx.stroke();
  }
  ctx.globalAlpha = base;
}

const RIPPLE_GAP = 3.2;
const RIPPLE_PX = 40;
function ripples(ctx: Ctx, t: number, view: View, open: (x: number, y: number) => boolean = () => true) {
  const base = ctx.globalAlpha;
  ctx.strokeStyle = C.waterLight;
  ctx.lineWidth = 0.16;
  ctx.lineCap = "round";
  const gap = RIPPLE_GAP;
  const k = strideFor(gap, RIPPLE_PX);
  const from = (a: number) => Math.floor((Math.floor(a / gap) - 1) / k) * k;
  for (let gx = from(view.x0); gx * gap < view.x1 + gap; gx += k)
    for (let gy = from(view.y0); gy * gap < view.y1 + gap; gy += k) {
      const r = rng(gx * 7919 + gy * 104729);
      const px = gx * gap + r() * gap,
        py = gy * gap + r() * gap,
        ph = r() * 6.28;
      if (!open(px, py)) continue;
      const k = 0.5 + 0.5 * Math.sin(t * 0.9 + ph);
      const x = px + Math.sin(t * 0.35 + ph) * 0.5;
      ctx.globalAlpha = base * (0.35 + 0.45 * k);
      ctx.beginPath();
      ctx.arc(x, py + 0.5, 0.55 + 0.15 * k, Math.PI * 1.2, Math.PI * 1.8);
      ctx.stroke();
    }
  ctx.globalAlpha = base;
}

function drawPond(ctx: Ctx, poly: Vec[], t: number, view: View) {
  const base = ctx.globalAlpha;
  path(ctx, poly);
  ctx.fillStyle = C.waterDeep;
  ctx.fill();
  ctx.save();
  ctx.clip();
  bands(ctx, poly, POND_BANDS);
  const b = boundsOf(poly);
  if (b.x1 > view.x0 && b.x0 < view.x1 && b.y1 > view.y0 && b.y0 < view.y1)
    ripples(ctx, t, { x0: Math.max(view.x0, b.x0), y0: Math.max(view.y0, b.y0), x1: Math.min(view.x1, b.x1), y1: Math.min(view.y1, b.y1) });
  ctx.restore();
  path(ctx, poly);
  ctx.lineJoin = "round";
  ctx.strokeStyle = C.foam;
  ctx.lineWidth = 0.22;
  ctx.globalAlpha = base * 0.8;
  ctx.stroke();
  ctx.globalAlpha = base;
}

function drawSea(ctx: Ctx, lands: Vec[][], t: number, view: View, still = false) {
  ctx.fillStyle = C.waterDeep;
  ctx.fillRect(view.x0, view.y0, view.x1 - view.x0, view.y1 - view.y0);
  for (const land of lands) bands(ctx, land, SEA_BANDS);
  if (!still) ripples(ctx, t, view);
  for (const land of lands) drawShore(ctx, land, t);
}
const seas = new WeakMap<Course, Map<string, boolean>>();
function openSea(c: Course) {
  let known = seas.get(c);
  if (!known) seas.set(c, (known = new Map()));
  return (x: number, y: number) => {
    const key = `${x.toFixed(2)}:${y.toFixed(2)}`;
    let open = known.get(key);
    if (open === undefined) {
      const here = { x0: x - 0.8, y0: y - 0.8, x1: x + 0.8, y1: y + 0.8 };
      const around = [
        { x, y },
        { x: here.x0, y },
        { x: here.x1, y },
        { x, y: here.y0 },
        { x, y: here.y1 },
      ];
      open = !c.greens.some((g) => polyInView(here, g.poly) && around.some((p) => inPoly(p, g.poly)));
      known.set(key, open);
    }
    return open;
  };
}

function drawShore(ctx: Ctx, poly: Vec[], t: number) {
  const base = ctx.globalAlpha;
  path(ctx, poly);
  ctx.lineJoin = "round";
  ctx.strokeStyle = C.foam;
  ctx.globalAlpha = base * (0.35 + 0.15 * Math.sin(t * 1.2));
  ctx.lineWidth = 1.5 + 0.25 * Math.sin(t * 1.2);
  ctx.stroke();
  ctx.globalAlpha = base;
  ctx.strokeStyle = C.sand;
  ctx.lineWidth = 0.9;
  ctx.stroke();
}

function drawBridge(ctx: Ctx, poly: Vec[]) {
  path(ctx, poly);
  ctx.fillStyle = C.wood;
  ctx.fill();
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const p of poly) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  ctx.save();
  path(ctx, poly);
  ctx.clip();
  ctx.strokeStyle = C.woodLine;
  ctx.lineWidth = 0.08;
  const across = x1 - x0 > y1 - y0;
  ctx.beginPath();
  for (let k = across ? x0 : y0; k < (across ? x1 : y1); k += 0.7) {
    if (across) {
      ctx.moveTo(k, y0);
      ctx.lineTo(k, y1);
    } else {
      ctx.moveTo(x0, k);
      ctx.lineTo(x1, k);
    }
  }
  ctx.stroke();
  ctx.restore();
}

function drawIce(ctx: Ctx, poly: Vec[], seed = 1) {
  path(ctx, poly);
  ctx.fillStyle = C.ice;
  ctx.fill();
  ctx.save();
  ctx.clip();
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const p of poly) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  const r = rng(seed);
  ctx.strokeStyle = C.iceLine;
  ctx.lineWidth = 0.07;
  ctx.lineCap = "round";
  const n = Math.max(3, Math.round(((x1 - x0) * (y1 - y0)) / 9));
  for (let k = 0; k < n; k++) {
    const cx = x0 + r() * (x1 - x0),
      cy = y0 + r() * (y1 - y0),
      rad = 1 + r() * 2.5,
      a = r() * 6.28;
    ctx.beginPath();
    ctx.arc(cx, cy, rad, a, a + 0.6 + r() * 0.8);
    ctx.stroke();
  }
  ctx.restore();
  path(ctx, poly);
  ctx.strokeStyle = C.iceLine;
  ctx.lineWidth = 0.18;
  ctx.stroke();
}

const BREEZE = { faint: 0.22, perStrength: 0.05 };
const drift = drifter();
function drawWind(ctx: Ctx, poly: Vec[], dir: Vec, strength: number, t: number, clock: number, everywhere = 0) {
  const { phase, level } = drift(dir, t, gustAt(dir, clock));
  const turn = Math.atan2(dir.y, dir.x);
  const ux = Math.cos(turn),
    uy = Math.sin(turn);
  const m = everywhere ? v0 : poly.reduce((a, p) => ({ x: a.x + p.x / poly.length, y: a.y + p.y / poly.length }), v0);
  const us = poly.map((p) => (p.x - m.x) * ux + (p.y - m.y) * uy);
  const vs = poly.map((p) => -(p.x - m.x) * uy + (p.y - m.y) * ux);
  const R = Math.max(...poly.map((p) => Math.hypot(p.x - m.x, p.y - m.y)));
  const at = everywhere
    ? { u0: Math.min(...us), u1: Math.max(...us), v0: Math.min(...vs), v1: Math.max(...vs) }
    : { u0: -R, u1: R, v0: -R, v1: R };
  ctx.save();
  path(ctx, poly);
  ctx.clip();
  ctx.translate(m.x, m.y);
  ctx.rotate(turn);
  ctx.fillStyle = C.ink;
  const base = ctx.globalAlpha * (everywhere || 1);
  for (const w of wisps(at, strength, phase, level, everywhere ? 0 : R, everywhere ? strideFor(wispGap(strength, false), WISP_PX) : 1)) {
    ctx.globalAlpha = base * w.alpha;
    drawWisp(ctx, w);
  }
  ctx.restore();
}

const WISP_STEPS = 8;
const WISP_PX = 20;
function drawWisp(ctx: Ctx, w: Wisp) {
  const top: Vec[] = [],
    bottom: Vec[] = [];
  for (let i = 0; i <= WISP_STEPS; i++) {
    const s = i / WISP_STEPS;
    const x = w.head - w.len * (1 - s);
    const y = w.y + WISPS.wave * (1 - s * 0.6) * Math.sin(w.wave + s * 3.2);
    const half = WISPS.width * Math.sin(Math.PI * (0.06 + 0.88 * s)) * (0.35 + 0.65 * s);
    top.push({ x, y: y - half });
    bottom.push({ x, y: y + half });
  }
  path(ctx, [...top, ...bottom.reverse()]);
  ctx.fill();
}

const moverAt = (m: Mover): Vec =>
  m.kind === "spinner" || m.kind === "sweeper" ? m.at : m.kind === "windmill" ? m.hub : { x: (m.a.x + m.b.x) / 2, y: (m.a.y + m.b.y) / 2 };

function drawMover(ctx: Ctx, m: Mover, t: number) {
  const pose = poseOf(m, t);
  if (pose.kind === "spinner" && m.kind === "spinner") {
    ctx.lineCap = "round";
    for (let k = 0; k < m.arms; k++) {
      const a = pose.angle + (k * Math.PI * 2) / m.arms;
      const tip = { x: m.at.x + Math.cos(a) * m.L, y: m.at.y + Math.sin(a) * m.L };
      drawRail(ctx, [m.at, tip], false, m.w);
    }
    circ(ctx, m.at.x, m.at.y, m.w * 0.9);
    ctx.fillStyle = C.wood;
    ctx.fill();
  } else if (pose.kind === "sweeper" && m.kind === "sweeper") {
    ctx.lineCap = "round";
    drawRail(ctx, [m.at, { x: m.at.x + Math.cos(pose.angle) * m.L, y: m.at.y + Math.sin(pose.angle) * m.L }], false, m.w);
    circ(ctx, m.at.x, m.at.y, m.w * 1.1);
    ctx.fillStyle = C.wood;
    ctx.fill();
    ctx.strokeStyle = C.woodLine;
    ctx.lineWidth = 0.1;
    ctx.stroke();
  } else if (pose.kind === "windmill" && m.kind === "windmill") {
    drawSails(ctx, m, pose.angle);
  } else if (pose.kind === "door" && m.kind === "door") {
    const mid = { x: (m.a.x + m.b.x) / 2, y: (m.a.y + m.b.y) / 2 };
    if (pose.k > 0)
      for (const post of [m.a, m.b])
        drawRail(ctx, [post, { x: post.x + (mid.x - post.x) * pose.k, y: post.y + (mid.y - post.y) * pose.k }], false, 0.6);
  } else if (pose.kind === "slider" && m.kind === "slider") {
    const r = sliderRect(pose.at, m.size);
    path(ctx, r);
    ctx.fillStyle = C.wood;
    ctx.fill();
    ctx.strokeStyle = C.woodLine;
    ctx.lineWidth = 0.14;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(r[0].x, r[0].y);
    ctx.lineTo(r[2].x, r[2].y);
    ctx.moveTo(r[1].x, r[1].y);
    ctx.lineTo(r[3].x, r[3].y);
    ctx.stroke();
  }
}

const SAIL = { root: 0.35, width: 0.5 };
function drawSails(ctx: Ctx, m: Extract<Mover, { kind: "windmill" }>, angle: number) {
  const across = Math.atan2(m.mouth[1].x - m.mouth[0].x, -(m.mouth[1].y - m.mouth[0].y));
  ctx.lineJoin = "round";
  for (let k = 0; k < m.arms; k++) {
    const a = angle + (k * Math.PI * 2) / m.arms + across - Math.PI;
    const ux = Math.cos(a),
      uy = Math.sin(a);
    const nx = -uy * SAIL.width,
      ny = ux * SAIL.width;
    const r0 = SAIL.root,
      r1 = m.L;
    path(ctx, [
      { x: m.hub.x + ux * r0, y: m.hub.y + uy * r0 },
      { x: m.hub.x + ux * r1, y: m.hub.y + uy * r1 },
      { x: m.hub.x + ux * r1 + nx, y: m.hub.y + uy * r1 + ny },
      { x: m.hub.x + ux * r0 + nx * 0.6, y: m.hub.y + uy * r0 + ny * 0.6 },
    ]);
    ctx.fillStyle = C.wood;
    ctx.fill();
    ctx.strokeStyle = C.woodLine;
    ctx.lineWidth = 0.08;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(m.hub.x, m.hub.y);
    ctx.lineTo(m.hub.x + ux * r1, m.hub.y + uy * r1);
    ctx.strokeStyle = C.woodLine;
    ctx.lineWidth = 0.18;
    ctx.stroke();
  }
  circ(ctx, m.hub.x, m.hub.y, 0.5);
  ctx.fillStyle = C.bumper;
  ctx.fill();
  ctx.strokeStyle = C.woodLine;
  ctx.lineWidth = 0.1;
  ctx.stroke();
}

const FADE = { bands: 14, wide: 3.2, behind: 0.6, most: 2048 };
type FadeArt = { res: number; look: typeof paletteOf; art: HTMLCanvasElement; at: View };
const fades = new WeakMap<Area, FadeArt>();
function drawAreas(ctx: Ctx, c: Course, view: View, res: number) {
  const boards = c.greens.map((g) => g.poly);
  const base = ctx.globalAlpha;
  for (const a of c.areas ?? []) {
    C = DRESS(a.theme);
    const plain = a.surface === "rough" || a.surface === "snow";
    drawBoard(ctx, [a.poly], null, view, plain);
    const fade = fadeArt(a, boards, plain, res);
    if (fade) {
      ctx.globalAlpha = base;
      ctx.drawImage(fade.art, fade.at.x0, fade.at.y0, fade.at.x1 - fade.at.x0, fade.at.y1 - fade.at.y0);
    }
  }
  ctx.globalAlpha = base;
  C = HOME;
}

const fadeFrame = (a: Area) => {
  if (!a.fade) return null;
  const [p, q] = a.fade;
  const L = Math.hypot(q.x - p.x, q.y - p.y) || 1;
  const ux = (q.x - p.x) / L,
    uy = (q.y - p.y) / L;
  return { p, L, ux, uy, nx: -uy * FADE.wide, ny: ux * FADE.wide };
};

function fadeArt(a: Area, boards: Vec[][], plain: boolean, res: number): FadeArt | null {
  const f = fadeFrame(a);
  if (!f || typeof document === "undefined") return null;
  const want = Math.SQRT2 ** Math.ceil(Math.log(Math.max(1, res)) / Math.log(Math.SQRT2));
  const kept = fades.get(a);
  if (kept && kept.res === want && kept.look === DRESS) return kept;
  const { p, L, ux, uy, nx, ny } = f;
  const ends = [-FADE.behind, L].flatMap((s) => [
    { x: p.x + ux * s + nx, y: p.y + uy * s + ny },
    { x: p.x + ux * s - nx, y: p.y + uy * s - ny },
  ]);
  const b = boundsOf(ends);
  const at = { x0: b.x0 - 0.1, y0: b.y0 - 0.1, x1: b.x1 + 0.1, y1: b.y1 + 0.1 };
  const scale = Math.min(want, FADE.most / Math.max(at.x1 - at.x0, at.y1 - at.y0));
  const art = document.createElement("canvas");
  art.width = Math.ceil((at.x1 - at.x0) * scale);
  art.height = Math.ceil((at.y1 - at.y0) * scale);
  at.x1 = at.x0 + art.width / scale;
  at.y1 = at.y0 + art.height / scale;
  const g = art.getContext("2d");
  if (!g) return null;
  g.setTransform(scale, 0, 0, scale, -at.x0 * scale, -at.y0 * scale);
  drawFade(g, f, boards, at, plain);
  const made = { res: want, look: DRESS, art, at };
  fades.set(a, made);
  return made;
}

function drawFade(ctx: Ctx, f: NonNullable<ReturnType<typeof fadeFrame>>, boards: Vec[][], view: View, plain: boolean) {
  const { p, L, ux, uy, nx, ny } = f;
  for (let k = 0; k < FADE.bands; k++) {
    const s0 = k ? (L * k) / FADE.bands : -FADE.behind,
      s1 = (L * (k + 1)) / FADE.bands;
    ctx.save();
    path(ctx, [
      { x: p.x + ux * s0 + nx, y: p.y + uy * s0 + ny },
      { x: p.x + ux * s1 + nx, y: p.y + uy * s1 + ny },
      { x: p.x + ux * s1 - nx, y: p.y + uy * s1 - ny },
      { x: p.x + ux * s0 - nx, y: p.y + uy * s0 - ny },
    ]);
    ctx.clip();
    ctx.globalAlpha = 1 - (k + 0.5) / FADE.bands;
    drawBoard(ctx, boards, null, view, plain);
    ctx.restore();
  }
}

function drawPatch(ctx: Ctx, p: Patch, now: number, t: number) {
  const left = p.until - now;
  if (left <= 0 || p.kind === "wind") return;
  const base = ctx.globalAlpha;
  ctx.globalAlpha = base * Math.min(1, left / 2);
  if (p.kind === "pad" && p.dir) {
    const { x: dx, y: dy } = p.dir,
      r = p.r;
    const corner = (a: number, b: number) => ({ x: p.x + dx * a - dy * b, y: p.y + dy * a + dx * b });
    drawPad(ctx, [corner(-r, -r * 0.8), corner(r, -r * 0.8), corner(r, r * 0.8), corner(-r, r * 0.8)], p.dir, "boost", t);
    drawUses(ctx, p, t);
  } else if (p.kind === "bumper") {
    drawBumper(ctx, { x: p.x, y: p.y }, p.r);
    drawUses(ctx, p, t);
  } else if (p.kind === "ice") {
    const pts = Array.from({ length: 20 }, (_, i) => {
      const a = (i / 20) * Math.PI * 2;
      const w = 1 + Math.sin(a * 5 + p.x) * 0.06;
      return { x: p.x + Math.cos(a) * p.r * w, y: p.y + Math.sin(a) * p.r * w };
    });
    ctx.globalAlpha *= 0.92;
    drawIce(ctx, pts, Math.round(p.x * 7 + p.y));
  } else {
    const r = rng(Math.round(p.x * 13 + p.y * 7));
    ctx.fillStyle = C.honey;
    for (let k = 0; k < 4; k++) {
      const a = r() * 6.28,
        d = k === 0 ? 0 : p.r * 0.45;
      circ(ctx, p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, p.r * (k === 0 ? 0.8 : 0.55));
      ctx.fill();
    }
    ctx.fillStyle = C.honeyLight;
    circ(ctx, p.x - p.r * 0.3, p.y - p.r * 0.3, p.r * 0.22);
    ctx.fill();
  }
  ctx.globalAlpha = base;
}

function drawUses(ctx: Ctx, p: Patch, t: number) {
  const n = p.uses ?? 0;
  ctx.fillStyle = C.ink;
  for (let k = 0; k < n; k++) {
    const a = -Math.PI / 2 + (k - (n - 1) / 2) * 0.5 + Math.sin(t * 2) * 0.02;
    circ(ctx, p.x + Math.cos(a) * (p.r + 0.35), p.y + Math.sin(a) * (p.r + 0.35), 0.13);
    ctx.fill();
  }
}

function drawMissile(ctx: Ctx, m: { x: number; y: number; vx: number; vy: number }) {
  const a = Math.atan2(m.vy, m.vx);
  ctx.save();
  ctx.translate(m.x, m.y);
  ctx.rotate(a);
  const g = ctx.createLinearGradient(-3, 0, 0, 0);
  g.addColorStop(0, FX.smokeFrom);
  g.addColorStop(1, FX.smokeTo);
  ctx.strokeStyle = g;
  ctx.lineWidth = 0.3;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(-3, 0);
  ctx.lineTo(-0.4, 0);
  ctx.stroke();
  ctx.beginPath();
  ctx.roundRect(-0.45, -0.17, 0.9, 0.34, 0.17);
  ctx.fillStyle = C.ball;
  ctx.fill();
  circ(ctx, 0.36, 0, 0.17);
  ctx.fillStyle = C.flag;
  ctx.fill();
  ctx.restore();
}

function drawStorm(ctx: Ctx, st: { x: number; y: number; r: number; until: number }, now: number, t: number) {
  const left = st.until - now;
  if (left <= 0) return;
  const base = ctx.globalAlpha;
  const k = Math.min(1, left / 0.8) * Math.min(1, (7 - left) / 0.5 + 0.2);
  ctx.globalAlpha = base * 0.3 * k;
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = 0.06;
  const r = rng(Math.round(st.x * 31 + st.y));
  for (let i = 0; i < 26; i++) {
    const a = r() * 6.28,
      d = Math.sqrt(r()) * st.r,
      ph = r();
    const fall = ((t * 1.6 + ph) % 1) * 1.4;
    const x = st.x + Math.cos(a) * d,
      y = st.y + Math.sin(a) * d - 0.7 + fall;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - 0.12, y + 0.5);
    ctx.stroke();
  }
  ctx.fillStyle = C.cloud;
  ctx.globalAlpha = base * 0.5 * k;
  const r2 = rng(Math.round(st.x * 7 + st.y * 3));
  for (let i = 0; i < 7; i++) {
    const a = r2() * 6.28,
      d = r2() * st.r * 0.6;
    circ(ctx, st.x + Math.cos(a) * d + Math.sin(t * 0.7 + i) * 0.2, st.y - 1 + Math.sin(a) * d, st.r * (0.35 + r2() * 0.2));
    ctx.fill();
  }
  ctx.globalAlpha = base;
}

function drawFlame(ctx: Ctx, x: number, y: number, r: number, dir: number, t: number, k: number) {
  if (k <= 0.02) return;
  const flick = 1 + 0.16 * Math.sin(t * 41) + 0.1 * Math.sin(t * 67 + 1);
  const L = r * (1.4 + 3.6 * k) * flick;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(dir + Math.PI);
  const layers = FX.flameLayers;
  for (const [color, len, wide] of layers) {
    const l = L * len,
      w = r * wide;
    ctx.beginPath();
    ctx.moveTo(r * 0.2, -w);
    ctx.quadraticCurveTo(l * 0.55, -w * 0.9 + Math.sin(t * 31) * 0.05, l + r * 0.2, Math.sin(t * 23) * 0.08);
    ctx.quadraticCurveTo(l * 0.55, w * 0.9 + Math.sin(t * 29) * 0.05, r * 0.2, w);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }
  ctx.restore();
}
export const flameK = (b: Sim) => (b.shot === "rocket" && b.mode === "roll" ? Math.min(1, Math.hypot(b.vx, b.vy) / 16) : 0);

function drawStatus(ctx: Ctx, b: Sim, at: Vec, t: number) {
  const now = b.t,
    r = b.r;
  if (now < b.frozenUntil) {
    ctx.beginPath();
    ctx.roundRect(at.x - r * 1.7, at.y - r * 1.7, r * 3.4, r * 3.4, r * 0.5);
    ctx.fillStyle = FX.iceCube;
    ctx.fill();
    ctx.strokeStyle = FX.iceCubeEdge;
    ctx.lineWidth = 0.08;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(at.x - r * 1.1, at.y - r * 0.6);
    ctx.lineTo(at.x - r * 0.6, at.y - r * 1.1);
    ctx.strokeStyle = FX.iceGlint;
    ctx.stroke();
  }
  if (b.chill) {
    circ(ctx, at.x, at.y, r * 1.45);
    ctx.strokeStyle = FX.iceCubeEdge;
    ctx.lineWidth = 0.1;
    ctx.setLineDash([0.18, 0.14]);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (b.slimed) drawSlime(ctx, at, r, t);
  if (now < b.stunUntil) {
    ctx.fillStyle = C.stun;
    for (let k = 0; k < 3; k++) {
      const a = t * 5 + (k * Math.PI * 2) / 3;
      const x = at.x + Math.cos(a) * r * 1.9,
        y = at.y - r * 1.4 + Math.sin(a) * r * 0.7;
      ctx.beginPath();
      for (let j = 0; j < 8; j++) {
        const rr = j % 2 ? 0.07 : 0.17,
          aa = (j * Math.PI) / 4 + t * 3;
        ctx.lineTo(x + Math.cos(aa) * rr, y + Math.sin(aa) * rr);
      }
      ctx.closePath();
      ctx.fill();
    }
  }
  if (now < b.shieldUntil) {
    const left = b.shieldUntil - now;
    const on = left > 1.2 || Math.sin(t * 30) > 0;
    if (on) {
      const base = ctx.globalAlpha;
      ctx.globalAlpha = base * (0.55 + 0.2 * Math.sin(t * 5));
      circ(ctx, at.x, at.y, r * 2.1);
      ctx.fillStyle = FX.shieldBubble;
      ctx.fill();
      ctx.strokeStyle = C.shield;
      ctx.lineWidth = 0.1;
      ctx.stroke();
      ctx.globalAlpha = base;
    }
  }
  if (b.spared && b.mode !== "out" && now >= b.shieldUntil) {
    circ(ctx, at.x, at.y, r * 1.7);
    ctx.strokeStyle = C.shield;
    ctx.lineWidth = 0.1;
    ctx.stroke();
  }
  if (now < b.coffeeUntil) {
    const base = ctx.globalAlpha;
    ctx.strokeStyle = C.steam;
    ctx.lineWidth = 0.07;
    ctx.lineCap = "round";
    for (let k = 0; k < 2; k++) {
      const ph = (t * 0.9 + k * 0.5) % 1;
      ctx.globalAlpha = base * 0.7 * Math.sin(ph * Math.PI);
      const x = at.x + (k ? 0.18 : -0.18),
        y = at.y - r - 0.15 - ph * 0.9;
      ctx.beginPath();
      ctx.moveTo(x, y + 0.4);
      ctx.quadraticCurveTo(x + 0.2, y + 0.2, x, y);
      ctx.quadraticCurveTo(x - 0.2, y - 0.2, x, y - 0.35);
      ctx.stroke();
    }
    ctx.globalAlpha = base;
  }
  if (b.armed === "rocket") {
    const base = ctx.globalAlpha;
    ctx.globalAlpha = base * (0.65 + 0.2 * Math.sin(t * 13));
    ctx.strokeStyle = FX.rocket;
    ctx.lineWidth = 0.1;
    circ(ctx, at.x, at.y, r * 1.55 + 0.03 * Math.sin(t * 19));
    ctx.stroke();
    ctx.globalAlpha = base;
    for (let k = 0; k < 5; k++) {
      const ph = (t * 1.4 + k * 0.21) % 1,
        a = k * 1.257 + 0.4;
      ctx.globalAlpha = base * (1 - ph);
      ctx.fillStyle = k % 2 ? FX.rocket : FX.ember;
      circ(ctx, at.x + Math.cos(a) * r * (1.3 + ph), at.y + Math.sin(a) * r * (1.3 + ph) - ph * 0.3, 0.07 * (1 - ph * 0.6));
      ctx.fill();
    }
    ctx.globalAlpha = base;
  }
  if (b.rattled) {
    ctx.strokeStyle = C.ink;
    ctx.lineWidth = 0.07;
    ctx.lineCap = "round";
    const w = Math.sin(t * 14) * 0.05;
    for (const side of [-1, 1])
      for (let k = 1; k <= 2; k++) {
        ctx.beginPath();
        ctx.arc(at.x + side * w, at.y, r + 0.18 * k, side > 0 ? -0.6 : Math.PI - 0.6, side > 0 ? 0.6 : Math.PI + 0.6);
        ctx.stroke();
      }
  }
}

function drawPortal(ctx: Ctx, at: Vec, t: number) {
  circ(ctx, at.x, at.y, 0.95);
  ctx.fillStyle = FX.portalInside;
  ctx.fill();
  ctx.strokeStyle = C.portal;
  ctx.lineWidth = 0.22;
  circ(ctx, at.x, at.y, 0.95);
  ctx.stroke();
  ctx.lineWidth = 0.12;
  ctx.lineCap = "round";
  for (let k = 0; k < 3; k++) {
    const a = t * 2.2 + (k * Math.PI * 2) / 3;
    ctx.beginPath();
    ctx.arc(at.x, at.y, 0.55, a, a + 1.4);
    ctx.stroke();
  }
}

function drawRail(ctx: Ctx, pts: Vec[], closed: boolean, w: number) {
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  path(ctx, pts, closed);
  ctx.strokeStyle = C.rail;
  ctx.lineWidth = w;
  ctx.stroke();
  path(ctx, pts, closed);
  ctx.strokeStyle = C.railLine;
  ctx.lineWidth = w * 0.18;
  ctx.stroke();
}

export function drawBumper(ctx: Ctx, at: Vec, r: number, pop = 1) {
  const swell = pop < 1 ? (1 - pop) ** 2 * Math.sin(Math.min(1, pop) * Math.PI * 3) : 0;
  const R = r * (1 + swell * 0.24);
  circ(ctx, at.x, at.y, R);
  ctx.fillStyle = C.bumper;
  ctx.fill();
  const flash = pop < 1 ? Math.max(0, 1 - pop * 3) ** 2 : 0;
  if (flash > 0) {
    const base = ctx.globalAlpha;
    ctx.globalAlpha = base * flash * 0.85;
    ctx.fillStyle = C.rail;
    ctx.fill();
    ctx.globalAlpha = base;
  }
  ctx.lineWidth = R * 0.2;
  ctx.strokeStyle = C.bumperRing;
  circ(ctx, at.x, at.y, R * 0.6);
  ctx.stroke();
  if (pop < 1) {
    const base = ctx.globalAlpha;
    ctx.globalAlpha = base * (1 - pop) ** 2;
    ctx.strokeStyle = C.bumper;
    ctx.lineWidth = 0.14 * (1 - pop);
    circ(ctx, at.x, at.y, r + ease(pop) * 1.4);
    ctx.stroke();
    ctx.globalAlpha = base;
  }
}

export function drawCup(ctx: Ctx, at: Vec, r: number) {
  circ(ctx, at.x, at.y, r + 0.12);
  ctx.fillStyle = C.rail;
  ctx.fill();
  circ(ctx, at.x, at.y, r);
  ctx.fillStyle = C.cup;
  ctx.fill();
}

export function drawFlag(ctx: Ctx, at: Vec, t: number, alpha = 1, out = 0) {
  if (alpha <= 0 || out >= 1) return;
  const base0 = ctx.globalAlpha;
  ctx.globalAlpha = base0 * alpha * (1 - out);
  const lift = ease(out) * 2.5;
  const base = { x: at.x, y: at.y - lift };
  ctx.strokeStyle = C.rail;
  ctx.lineWidth = 0.13;
  ctx.beginPath();
  ctx.moveTo(base.x, base.y);
  ctx.lineTo(base.x, base.y - 2.6);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(base.x, base.y - 2.6);
  for (let k = 1; k <= 6; k++) {
    const u = k / 6;
    ctx.lineTo(base.x + u * 1.4, base.y - 2.6 + u * 0.45 + Math.sin(t * 5 - u * 3) * 0.06 * u);
  }
  for (let k = 6; k >= 0; k--) {
    const u = k / 6;
    ctx.lineTo(base.x + u * 1.4, base.y - 1.7 - u * 0.45 + Math.sin(t * 5 - u * 3) * 0.06 * u);
  }
  ctx.closePath();
  ctx.fillStyle = C.flag;
  ctx.fill();
  ctx.globalAlpha = base0;
}

export function drawBall(
  ctx: Ctx,
  x: number,
  y: number,
  r: number,
  o: { dir?: number; stretch?: number; squash?: number; n?: number; scale?: number; alpha?: number; ring?: string } = {},
) {
  const s = o.scale ?? 1;
  if (s <= 0.01) return;
  ctx.save();
  ctx.globalAlpha *= o.alpha ?? 1;
  ctx.translate(x, y);
  const sq = Math.max(-0.5, Math.min(1, o.squash ?? 0));
  const st = Math.max(1, o.stretch ?? 1);
  const dir = o.dir ?? 0,
    n = o.n ?? dir;
  ctx.scale(s, s);
  ctx.rotate(dir);
  ctx.scale(st, 1 / Math.sqrt(st));
  ctx.rotate(n - dir);
  ctx.scale(1 - sq * 0.3, 1 + sq * 0.22);
  ctx.rotate(-n);
  circ(ctx, 0, 0, r);
  ctx.fillStyle = C.ball;
  ctx.fill();
  ctx.save();
  circ(ctx, 0, 0, r);
  ctx.clip();
  circ(ctx, r * 0.35, r * 0.4, r * 0.95);
  ctx.globalAlpha *= 0.55;
  ctx.fillStyle = C.ballShade;
  ctx.fill();
  ctx.restore();
  if (o.ring) {
    circ(ctx, 0, 0, r * 0.84);
    ctx.strokeStyle = o.ring;
    ctx.lineWidth = r * 0.32;
    ctx.stroke();
  }
  ctx.restore();
}

function drawOther(ctx: Ctx, c: Course, o: Other, t: number) {
  const b = o.sim;
  let x = o.at.x,
    y = o.at.y,
    scale = 1,
    alpha = 1;
  if (b.mode === "sunk") {
    const cup = nearestCup(c, b);
    const k = Math.min(1, b.modeT / 0.45);
    const a = Math.atan2(b.y - cup.y, b.x - cup.x) + ease(k) * Math.PI * 1.5;
    const rr = Math.hypot(b.x - cup.x, b.y - cup.y) * (1 - ease(k));
    x = cup.x + Math.cos(a) * rr;
    y = cup.y + Math.sin(a) * rr;
    scale = 1 - ease(k) * 0.55;
    alpha = 1 - Math.max(0, k - 0.6) / 0.4;
  } else if (b.mode === "out") {
    const k = Math.min(1, b.modeT / 0.5);
    scale = 1 - ease(k);
    alpha = 1 - k;
  }
  if (alpha <= 0 || scale <= 0.01) return;
  const lift = b.z * 0.5;
  if (b.z > 0) {
    circ(ctx, x + 0.12 + b.z * 0.3, y + 0.22 + b.z * 0.5, b.r);
    ctx.fillStyle = FX.airShadow;
    ctx.fill();
  }
  const speed = Math.hypot(b.vx, b.vy);
  drawFlame(ctx, x, y - lift, b.r, Math.atan2(b.vy, b.vx), t, flameK(b));
  drawBall(ctx, x, y - lift, b.r * (1 + b.z * 0.18), {
    dir: Math.atan2(b.vy, b.vx),
    stretch: b.mode === "roll" ? 1 + Math.min(0.35, speed / 70) : 1,
    scale,
    alpha,
    ring: o.color,
  });
  const base = ctx.globalAlpha;
  ctx.globalAlpha = base * alpha;
  if (b.mode === "aim" || b.mode === "roll") drawStatus(ctx, b, { x, y: y - lift }, t);
  const name = o.name.length > 10 ? `${o.name.slice(0, 9)}…` : o.name;
  worldText(ctx, name, x, o.below ? y - lift + b.r + 1.15 : y - lift - b.r - 0.75, 0.62, o.color, C.cup);
  ctx.globalAlpha = base;
}

export function drawBox(ctx: Ctx, at: Vec, t: number, i = 0, inkLabel = true) {
  const sz = 1.15 * (1 + Math.sin(t * 3 + i * 1.7) * 0.04);
  ctx.fillStyle = C.box;
  ctx.beginPath();
  ctx.roundRect(at.x - sz / 2, at.y - sz / 2, sz, sz, 0.18);
  ctx.fill();
  if (inkLabel) worldText(ctx, "?", at.x, at.y, sz * 0.72, C.boxInk);
}

function drawPad(ctx: Ctx, poly: Vec[], dir: Vec, kind: "boost" | "ramp", t: number) {
  path(ctx, poly);
  ctx.fillStyle = kind === "boost" ? C.pad : C.ramp;
  ctx.fill();
  const m = poly.reduce((a, p) => ({ x: a.x + p.x / poly.length, y: a.y + p.y / poly.length }), { x: 0, y: 0 });
  ctx.save();
  ctx.translate(m.x, m.y);
  ctx.rotate(Math.atan2(dir.y, dir.x));
  ctx.strokeStyle = C.rail;
  ctx.lineWidth = 0.22;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (kind === "boost") {
    const gap = 0.75,
      half = 1.05,
      speed = 1.4;
    const shift = (t * speed) % gap;
    const base = ctx.globalAlpha;
    for (let o = -half - gap + shift; o <= half + gap; o += gap) {
      const edge = Math.max(0, 1 - Math.abs(o) / half);
      if (edge <= 0) continue;
      ctx.globalAlpha = base * Math.min(1, edge * 1.8);
      ctx.beginPath();
      ctx.moveTo(o - 0.28, -0.48);
      ctx.lineTo(o + 0.2, 0);
      ctx.lineTo(o - 0.28, 0.48);
      ctx.stroke();
    }
    ctx.globalAlpha = base;
  } else {
    ctx.beginPath();
    ctx.moveTo(-0.35, -0.5);
    ctx.lineTo(0.2, 0);
    ctx.lineTo(-0.35, 0.5);
    ctx.stroke();
  }
  if (kind === "ramp") {
    ctx.lineWidth = 0.12;
    ctx.beginPath();
    ctx.moveTo(0.9, -0.9);
    ctx.lineTo(0.9, 0.9);
    ctx.stroke();
  }
  ctx.restore();
}

function chevron(ctx: Ctx, x: number, y: number, angle: number) {
  const cs = Math.cos(angle),
    sn = Math.sin(angle);
  const at = (u: number, w: number) => [x + u * cs - w * sn, y + u * sn + w * cs] as const;
  ctx.moveTo(...at(-0.2, -0.36));
  ctx.lineTo(...at(0.2, 0));
  ctx.lineTo(...at(-0.2, 0.36));
}

const fallLines = (ctx: Ctx) => {
  ctx.strokeStyle = FX.fallLine;
  ctx.lineWidth = 0.15;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
};
const chevronGap = (strength: number) => Math.max(1.2, Math.min(2.2, 2.6 - Math.abs(strength) * 0.16));

function drawSlope(ctx: Ctx, poly: Vec[], dir: Vec, strength: number) {
  const l = Math.hypot(dir.x, dir.y) || 1;
  const dx = dir.x / l,
    dy = dir.y / l;
  let u0 = Infinity,
    u1 = -Infinity,
    w0 = Infinity,
    w1 = -Infinity;
  for (const p of poly) {
    const u = p.x * dx + p.y * dy,
      w = -p.x * dy + p.y * dx;
    u0 = Math.min(u0, u);
    u1 = Math.max(u1, u);
    w0 = Math.min(w0, w);
    w1 = Math.max(w1, w);
  }
  const wm = (w0 + w1) / 2;
  const shade = ctx.createLinearGradient(u0 * dx - wm * dy, u0 * dy + wm * dx, u1 * dx - wm * dy, u1 * dy + wm * dx);
  shade.addColorStop(0, FX.uphill);
  shade.addColorStop(0.5, FX.uphillFade);
  shade.addColorStop(0.5, FX.downhillFade);
  shade.addColorStop(1, FX.downhill);
  ctx.save();
  path(ctx, poly);
  ctx.fillStyle = shade;
  ctx.fill();
  ctx.clip();
  fallLines(ctx);
  const gap = chevronGap(strength);
  const angle = Math.atan2(dy, dx);
  let row = 0;
  ctx.beginPath();
  for (let u = u0 + gap / 2; u < u1; u += gap, row++)
    for (let w = w0 + (row % 2 ? gap : gap / 2); w < w1; w += gap) chevron(ctx, u * dx - w * dy, u * dy + w * dx, angle);
  ctx.stroke();
  ctx.restore();
}

function moundShade(g: CanvasGradient, hill: boolean, from: number, to: number) {
  const stops: [number, string][] = [
    [0, hill ? FX.uphill : FX.downhill],
    [0.55, hill ? FX.uphillFade : FX.downhillFade],
    [0.55, hill ? FX.downhillFade : FX.uphillFade],
    [0.85, hill ? FX.downhill : FX.uphill],
    [1, hill ? FX.downhillFade : FX.uphillFade],
  ];
  for (const [k, color] of to < from ? stops.reverse() : stops) g.addColorStop(from + (to - from) * k, color);
}

function drawMound(ctx: Ctx, center: Vec, to: Vec | undefined, radius: number, strength: number) {
  const hill = strength > 0;
  const end = to ?? center;
  const along = Math.hypot(end.x - center.x, end.y - center.y);
  const turn = along > 0 ? Math.atan2(end.y - center.y, end.x - center.x) : 0;
  ctx.save();
  ctx.translate(center.x, center.y);
  ctx.rotate(turn);
  for (const [x, a0, a1] of [
    [0, Math.PI / 2, Math.PI * 1.5],
    [along, -Math.PI / 2, Math.PI / 2],
  ]) {
    const cap = ctx.createRadialGradient(x, 0, 0, x, 0, radius);
    moundShade(cap, hill, 0, 1);
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.arc(x, 0, radius, a0, a1);
    ctx.closePath();
    ctx.fillStyle = cap;
    ctx.fill();
  }
  if (along > 0) {
    const side = ctx.createLinearGradient(0, -radius, 0, radius);
    moundShade(side, hill, 0.5, 0);
    moundShade(side, hill, 0.5, 1);
    ctx.fillStyle = side;
    ctx.fillRect(0, -radius, along, radius * 2);
  }
  fallLines(ctx);
  const gap = chevronGap(strength);
  ctx.beginPath();
  for (let ring = radius * 0.55; ring > 0.6; ring -= gap) {
    const n = Math.max(4, Math.round((Math.PI * 2 * ring) / gap));
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + ring;
      const x = Math.cos(a) * ring;
      chevron(ctx, x < 0 ? x : x + along, Math.sin(a) * ring, hill ? a : a + Math.PI);
    }
    for (let x = gap / 2; x < along; x += gap)
      for (const side of [-1, 1]) chevron(ctx, x, side * ring, (side * Math.PI) / 2 + (hill ? 0 : Math.PI));
  }
  ctx.stroke();
  ctx.restore();
}

function drawPit(ctx: Ctx, poly: Vec[]) {
  path(ctx, poly);
  ctx.fillStyle = C.pit;
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.lineJoin = "round";
  ctx.strokeStyle = C.pitEdge;
  ctx.lineWidth = 1.1;
  ctx.translate(-SHADOW.x * 2, -SHADOW.y * 2);
  path(ctx, poly);
  ctx.stroke();
  ctx.restore();
}

function drawProp(ctx: Ctx, pr: Prop) {
  const { x, y } = pr.at,
    r = pr.r;
  circ(ctx, x + SHADOW.x * 1.6, y + SHADOW.y * 1.6, r);
  ctx.fillStyle = FX.shadow;
  ctx.fill();
  const rand = rng(pr.seed ?? 1);
  if (pr.kind === "rock") {
    const n = 8;
    const stone = Array.from({ length: n }, (_, i) => {
      const a = (i / n) * Math.PI * 2,
        k = 0.84 + rand() * 0.16;
      return { x: x + Math.cos(a) * r * k, y: y + Math.sin(a) * r * k };
    });
    path(ctx, stone);
    ctx.fillStyle = C.rock;
    ctx.fill();
    path(
      ctx,
      stone.map((p) => ({ x: x - r * 0.14 + (p.x - x) * 0.58, y: y - r * 0.18 + (p.y - y) * 0.58 })),
    );
    ctx.fillStyle = C.rockLight;
    ctx.fill();
    return;
  }
  circ(ctx, x, y, r);
  ctx.fillStyle = C.bush;
  ctx.fill();
  ctx.fillStyle = C.bushLight;
  ctx.strokeStyle = C.bushLight;
  if (pr.kind === "cactus") {
    ctx.lineWidth = r * 0.12;
    ctx.lineCap = "round";
    ctx.beginPath();
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2 + rand();
      ctx.moveTo(x + Math.cos(a) * r * 0.25, y + Math.sin(a) * r * 0.25);
      ctx.lineTo(x + Math.cos(a) * r * 0.82, y + Math.sin(a) * r * 0.82);
    }
    ctx.stroke();
    circ(ctx, x, y, r * 0.2);
    ctx.fillStyle = C.sand;
    ctx.fill();
  } else if (pr.kind === "snowman") {
    circ(ctx, x - r * 0.08, y - r * 0.1, r * 0.58);
    ctx.lineWidth = r * 0.1;
    ctx.stroke();
    circ(ctx, x - r * 0.08, y - r * 0.1, r * 0.13);
    ctx.fillStyle = C.pad;
    ctx.fill();
  } else
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + rand() * 1.5;
      circ(ctx, x + Math.cos(a) * r * 0.4 - r * 0.08, y + Math.sin(a) * r * 0.4 - r * 0.1, r * 0.3);
      ctx.fill();
    }
}

const GATE = { waits: 0.5, opens: 0.9, post: 0.42 };
function drawGate(ctx: Ctx, a: Vec, b: Vec, k: number) {
  const shut = 1 - ease(k);
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  if (shut > 0)
    for (const post of [a, b])
      drawRail(ctx, [post, { x: post.x + (mid.x - post.x) * shut, y: post.y + (mid.y - post.y) * shut }], false, 0.6);
  for (const post of [a, b]) {
    circ(ctx, post.x + SHADOW.x, post.y + SHADOW.y, GATE.post);
    ctx.fillStyle = FX.shadow;
    ctx.fill();
    circ(ctx, post.x, post.y, GATE.post);
    ctx.fillStyle = C.rail;
    ctx.fill();
    circ(ctx, post.x, post.y, GATE.post * 0.5);
    ctx.fillStyle = C.railLine;
    ctx.fill();
  }
}

const CHECKPOINT = { r: 1.25, flag: 0.9 };
function drawCheckpoint(ctx: Ctx, at: Vec, lit: boolean, t: number) {
  if (!lit) {
    circ(ctx, at.x, at.y, CHECK_R);
    ctx.fillStyle = FX.checkpointArea;
    ctx.fill();
  }
  circ(ctx, at.x, at.y, CHECKPOINT.r);
  ctx.fillStyle = FX.checkpointPad;
  ctx.fill();
  ctx.lineWidth = 0.14;
  ctx.setLineDash(lit ? [] : [0.35, 0.25]);
  ctx.strokeStyle = lit ? FX.checkpointLit : FX.checkpoint;
  ctx.stroke();
  ctx.setLineDash([]);
  const wave = Math.sin(t * 3 + at.x) * 0.08;
  ctx.beginPath();
  ctx.moveTo(at.x, at.y);
  ctx.lineTo(at.x, at.y - CHECKPOINT.flag * 1.4);
  ctx.lineWidth = 0.1;
  ctx.strokeStyle = FX.checkpointPole;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(at.x, at.y - CHECKPOINT.flag * 1.4);
  ctx.lineTo(at.x + CHECKPOINT.flag, at.y - CHECKPOINT.flag * (1.15 + wave));
  ctx.lineTo(at.x, at.y - CHECKPOINT.flag * 0.9);
  ctx.closePath();
  ctx.fillStyle = lit ? FX.checkpointLit : FX.checkpoint;
  ctx.fill();
}

function drawSafeRing(ctx: Ctx, at: Vec, r = CUP_SAFE_R) {
  circ(ctx, at.x, at.y, r);
  ctx.lineWidth = 0.08;
  ctx.setLineDash([0.3, 0.3]);
  ctx.strokeStyle = FX.safeRing;
  ctx.stroke();
  ctx.setLineDash([]);
}

function drawMine(ctx: Ctx, at: Vec, t: number) {
  circ(ctx, at.x, at.y, 0.55);
  ctx.fillStyle = C.mine;
  ctx.fill();
  circ(ctx, at.x, at.y, 0.18);
  ctx.fillStyle = FX.mineCore;
  ctx.fill();
  const base = ctx.globalAlpha;
  ctx.globalAlpha = base * (0.5 + 0.5 * Math.sin(t * 5 + at.x));
  ctx.fillStyle = C.mineLight;
  ctx.fill();
  ctx.globalAlpha = base;
}

export type Camera = { x: number; y: number; s: number; ox: number; oy: number };
export type Fx =
  | {
      kind: "ring" | "splash" | "puff" | "spark" | "confetti" | "boom";
      x: number;
      y: number;
      t: number;
      color?: string;
      seed: number;
      big?: number;
    }
  | {
      kind: "rail" | "tracer" | "bolt";
      x: number;
      y: number;
      x2: number;
      y2: number;
      t: number;
      color?: string;
      seed: number;
      big?: number;
    }
  | { kind: "horn" | "flash" | "frost"; x: number; y: number; t: number; color?: string; seed: number; big?: number }
  | { kind: "label"; x: number; y: number; t: number; text: string; color?: string; seed: number }
  | { kind: "boxpop"; x: number; y: number; t: number; color?: string; seed: number };
export type Juice = {
  start: number;
  spawn: number;
  impact: { t: number; n: number; power: number } | null;
  outV?: Vec;
  flag?: { a: number; t: number };
  flags?: { a: number; t: number }[];
};
export type Frame = {
  c: Course;
  sim: Sim;
  cam: Camera;
  dpr: number;
  t: number;
  trail: Vec[];
  fx: Fx[];
  hits: Map<number, number>;
  juice?: Juice;
  ball?: Vec;
  trailAlpha?: number;
  aim: { angle: number; power: number; line: Vec[]; from?: Vec; to?: Vec } | null;
  target?: { kind: "line" | "area" | "dart"; at: Vec | null; range?: number; r?: number; path?: Vec[] } | null;
  inset?: { top: number; bottom: number; left: number; right: number };
  others?: Other[];
  myColor?: string;
  air?: { missiles: readonly Missile[]; storms: readonly Storm[] };
  flagOut?: Map<number, number>;
  still?: boolean;
};
export type Other = { sim: Sim; at: Vec; color: string; name: string; below?: boolean };
export const allCups = (c: Course) => [c.cup, ...(c.cups ?? [])];
export const nearestCup = (c: Course, p: Vec) =>
  allCups(c).reduce((a, k) => (Math.hypot(k.x - p.x, k.y - p.y) < Math.hypot(a.x - p.x, a.y - p.y) ? k : a));

export function drawFrame(ctx: Ctx, f: Frame) {
  HOME = paletteOf(f.c.theme);
  AREAS = (f.c.areas ?? []).map((a) => ({ poly: a.poly, c: paletteOf(a.theme) }));
  C = HOME;
  drawScene(ctx, f);
  C = HOME = PALETTE;
  AREAS = [];
}

const MOVER_REACH = 14;
const CANOPY_RES = 14;
const STILL_T = 5;

function shapeOf(ctx: Ctx, polys: Vec[][]) {
  ctx.beginPath();
  for (const poly of polys) {
    poly.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
  }
}

function paintLand(ctx: Ctx, c: Course, t: number, view: View, res: number) {
  const base = ctx.globalAlpha;
  if (c.off === "water") {
    drawSea(
      ctx,
      c.greens.filter((g) => g.rim === false).map((g) => g.poly),
      t,
      view,
    );
    ctx.globalAlpha = base;
  } else if (!c.open) {
    ctx.save();
    ctx.translate(BOARD_SHADOW.x, BOARD_SHADOW.y);
    shapeOf(
      ctx,
      c.greens.map((g) => g.poly),
    );
    ctx.fillStyle = FX.shadow;
    ctx.fill("evenodd");
    ctx.restore();
  }
  const rough = c.surface === "rough" || c.surface === "snow";
  drawBoard(
    ctx,
    c.greens.map((g) => g.poly),
    allCups(c),
    view,
    rough,
  );
  drawAreas(ctx, c, view, res);
  if (!c.open) {
    ctx.save();
    shapeOf(
      ctx,
      c.greens.map((g) => g.poly),
    );
    ctx.clip("evenodd");
  }
  for (const z of c.zones) paintZone(ctx, c, z, t, view);
  C = HOME;
  if (!c.open) ctx.restore();
}

function paintZone(ctx: Ctx, c: Course, z: Zone, t: number, view: View) {
  paint(z.poly[0]);
  if (c.wild && drawWildZone(ctx, c, z, t)) return;
  const rough = c.surface === "rough" || c.surface === "snow";
  if (rough && (z.kind === "green" || z.kind === "packed" || z.kind === "fringe")) {
    ctx.save();
    drawBoard(
      ctx,
      [z.poly],
      allCups(c).filter((k) => inPoly(k, z.poly)),
      view,
    );
    ctx.restore();
  } else if (z.kind === "sand" || z.kind === "snow") {
    path(ctx, z.poly);
    ctx.fillStyle = C.sand;
    ctx.fill();
  } else if (z.kind === "water" || z.kind === "coolant") drawPond(ctx, z.poly, t, view);
  else if (z.kind === "void" || z.kind === "lava") drawPit(ctx, z.poly);
  else if (z.kind === "bridge") drawBridge(ctx, z.poly);
  else if (z.kind === "ice") drawIce(ctx, z.poly, Math.round(z.poly[0].x * 7));
  else if (z.kind === "boost" || z.kind === "ramp") drawPad(ctx, z.poly, z.dir, z.kind, t);
  else if (z.kind === "slope") drawSlope(ctx, z.poly, z.dir, z.strength);
  else if (z.kind === "mound") drawMound(ctx, z.center, z.to, z.radius, z.strength);
}

const STIRS = new Set<Zone["kind"]>(["lava", "poison", "water", "coolant", "boost"]);
type LiveZone = { z: Zone; spills: boolean };
const liveZones = new WeakMap<Course, LiveZone[]>();
function liveZonesOf(c: Course) {
  const had = liveZones.get(c);
  if (had) return had;
  const over = (a: Vec[], b: Vec[]) => polyInView(boundsOf(a), b);
  const live: LiveZone[] = [];
  for (const z of c.zones) {
    if (!STIRS.has(z.kind) && !live.some((k) => over(k.z.poly, z.poly))) continue;
    const edge = z.poly.flatMap((p, i) => {
      const q = z.poly[(i + 1) % z.poly.length];
      return [p, { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }];
    });
    const m = { x: edge.reduce((a, p) => a + p.x, 0) / edge.length, y: edge.reduce((a, p) => a + p.y, 0) / edge.length };
    const spills = edge.some((p) => {
      const inner = { x: p.x + (m.x - p.x) * 0.04, y: p.y + (m.y - p.y) * 0.04 };
      return c.greens.filter((g) => inPoly(inner, g.poly)).length % 2 === 0;
    });
    live.push({ z, spills });
  }
  liveZones.set(c, live);
  return live;
}

function paintWildLand(ctx: Ctx, c: Course, view: View, res: number) {
  const near = c.greens.filter((g) => polyInView(view, g.poly, SEA_BANDS[0][2] + 1));
  const boards = near.map((g) => g.poly);
  if (c.off === "water") {
    const base = ctx.globalAlpha;
    drawSea(ctx, boards, STILL_T, view, true);
    ctx.globalAlpha = base;
  } else drawBackdrop(ctx, c, view);
  drawLilies(ctx, c, view);
  drawBoard(ctx, boards, allCups(c), view, c.surface === "rough" || c.surface === "snow");
  drawTexture(ctx, c, view);
  drawAreas(ctx, { ...c, areas: c.areas?.filter((a) => polyInView(view, a.poly, 12)) }, view, res);
  for (const a of c.areas ?? []) if (polyInView(view, a.poly)) drawTexture(ctx, { ...c, theme: a.theme, greens: [{ poly: a.poly }] }, view);
  const live = new Set(liveZonesOf(c).map((k) => k.z));
  ctx.save();
  shapeOf(ctx, boards);
  ctx.clip("evenodd");
  for (const z of c.zones) if (!live.has(z) && polyInView(view, z.poly)) paintZone(ctx, c, z, STILL_T, view);
  C = HOME;
  ctx.restore();
  drawDarkStone(ctx, c, view);
  drawSigns(ctx, c.wild!, view);
}

function paintLiveLand(ctx: Ctx, c: Course, t: number, view: View) {
  if (c.off === "water") ripples(ctx, t, view, openSea(c));
  for (const { z, spills } of liveZonesOf(c)) {
    if (!polyInView(view, z.poly)) continue;
    if (spills) {
      ctx.save();
      shapeOf(
        ctx,
        c.greens.map((g) => g.poly).filter((b) => polyInView(boundsOf(z.poly), b)),
      );
      ctx.clip("evenodd");
    }
    paintZone(ctx, c, z, t, view);
    if (spills) ctx.restore();
  }
  C = HOME;
}

function paintRails(ctx: Ctx, c: Course, view: View) {
  const shown = (pts: Vec[]) => !c.wild || polyInView(view, pts, 1.5);
  ctx.save();
  ctx.translate(SHADOW.x, SHADOW.y);
  ctx.strokeStyle = FX.shadow;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const g of c.greens) {
    if (g.rim === false || !shown(g.poly)) continue;
    path(ctx, g.poly);
    ctx.lineWidth = 0.6;
    ctx.stroke();
  }
  for (const w of c.walls) {
    if (!shown(w.pts)) continue;
    path(ctx, w.pts, !!w.closed);
    ctx.lineWidth = Math.max(0.5, w.w);
    ctx.stroke();
  }
  ctx.restore();
  for (const g of c.greens) if (g.rim !== false && shown(g.poly)) drawRail(ctx, g.poly, true, 0.6);
  for (const w of c.walls) {
    if (!shown(w.pts)) continue;
    paint(w.pts[0]);
    if (w.style === "hedge" && c.wild) drawHedge(ctx, w, C.bush, C.bushLight);
    else drawRail(ctx, w.pts, !!w.closed, Math.max(0.5, w.w));
  }
  C = HOME;
}

type Sheets = { of: Course; land: Tiles; rails: Tiles };
let kept: Sheets | null = null;
export function forgetSheets(c: Course) {
  if (kept?.of !== c) return;
  kept.land.free();
  kept.rails.free();
  kept = null;
}
function sheetsOf(c: Course): Sheets {
  if (kept?.of === c) return kept;
  kept?.land.free();
  kept?.rails.free();
  const nearEdge = (view: View, pts: Vec[], closed: boolean) =>
    pts.some((p, i) => {
      const q = pts[i + 1] ?? (closed ? pts[0] : p);
      return (
        Math.max(p.x, q.x) + 1.5 > view.x0 &&
        Math.min(p.x, q.x) - 1.5 < view.x1 &&
        Math.max(p.y, q.y) + 1.5 > view.y0 &&
        Math.min(p.y, q.y) - 1.5 < view.y1
      );
    });
  kept = {
    of: c,
    land: new Tiles({ paint: (g, view, res) => paintWildLand(g, c, view, res), covers: () => true }),
    rails: new Tiles({
      paint: (g, view, res) => {
        paintRails(g, c, view);
        if (res < CANOPY_RES) drawCanopy(g, c, view, null);
      },
      covers: (view, res) =>
        res < CANOPY_RES ||
        c.greens.some((g) => g.rim !== false && nearEdge(view, g.poly, true)) ||
        c.walls.some((w) => nearEdge(view, w.pts, !!w.closed)),
    }),
  };
  return kept;
}

function drawTees(ctx: Ctx, c: Course) {
  ctx.fillStyle = FX.teeMark;
  const teeSpots = [c.tee, ...(c.tees ?? [])];
  if (c.open) {
    for (const tee of teeSpots) {
      ctx.beginPath();
      ctx.roundRect(tee.x - 1.1, tee.y - 1.1, 2.2, 2.2, 0.35);
      ctx.fill();
    }
  } else {
    const x0 = Math.min(...teeSpots.map((p) => p.x)) - 1.1,
      x1 = Math.max(...teeSpots.map((p) => p.x)) + 1.1;
    const y0 = Math.min(...teeSpots.map((p) => p.y)) - 1.1,
      y1 = Math.max(...teeSpots.map((p) => p.y)) + 1.1;
    ctx.beginPath();
    ctx.roundRect(x0, y0, x1 - x0, y1 - y0, 0.5);
    ctx.fill();
  }
}

const SUNK = new Set<Zone["kind"]>(["water", "coolant", "void", "lava"]);
type Art = { canvas: HTMLCanvasElement; view: View };
function artFor(c: Course, res: number, pad: number, look: typeof paletteOf, draw: (ctx: Ctx, view: View) => void): Art {
  const view = { x0: -pad, y0: -pad, x1: c.w + pad, y1: c.h + pad };
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil((view.x1 - view.x0) * res);
  canvas.height = Math.ceil((view.y1 - view.y0) * res);
  view.x1 = view.x0 + canvas.width / res;
  view.y1 = view.y0 + canvas.height / res;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.setTransform(res, 0, 0, res, -view.x0 * res, -view.y0 * res);
  DRESS = look;
  C = HOME = look(c.theme);
  AREAS = (c.areas ?? []).map((a) => ({ poly: a.poly, c: look(a.theme) }));
  PX = res;
  draw(ctx, view);
  DRESS = paletteOf;
  C = HOME = PALETTE;
  AREAS = [];
  return { canvas, view };
}

export const groundArt = (c: Course, res: number, look: typeof paletteOf) =>
  artFor(c, res, 1, look, (ctx, view) => {
    const boards = c.greens.map((g) => g.poly);
    const rough = c.surface === "rough" || c.surface === "snow";
    drawBoard(ctx, boards, allCups(c), view, rough);
    drawAreas(ctx, c, view, res);
    if (c.wild) {
      drawTexture(ctx, c, view);
      for (const a of c.areas ?? []) drawTexture(ctx, { ...c, theme: a.theme, greens: [{ poly: a.poly }] }, view);
    }
    const cut = (poly: Vec[]) => {
      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = C.cup;
      path(ctx, poly);
      ctx.fill();
      ctx.globalCompositeOperation = "source-over";
    };
    for (const z of c.zones)
      if (SUNK.has(z.kind)) cut(z.poly);
      else paintZone(ctx, c, z, 0, view);
    C = HOME;
    if (c.wild) {
      drawDarkStone(ctx, c, view);
      drawSigns(ctx, c.wild, view);
    }
    drawTees(ctx, c);
    ctx.fillStyle = C.cup;
    ctx.globalCompositeOperation = "destination-in";
    ctx.beginPath();
    for (const b of boards) {
      b.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
    }
    ctx.fill("evenodd");
    ctx.globalCompositeOperation = "destination-out";
    for (const k of allCups(c)) {
      circ(ctx, k.x, k.y, CUP_R);
      ctx.fill();
    }
  });

export const outsideArt = (c: Course, res: number, pad: number) => artFor(c, res, pad, paletteOf, (ctx, view) => drawOutside(ctx, c, view));

export const waterArt = (c: Course, res: number, look: typeof paletteOf) =>
  artFor(c, res, 9, look, (ctx, view) => {
    ctx.fillStyle = C.waterDeep;
    ctx.fillRect(view.x0, view.y0, view.x1 - view.x0, view.y1 - view.y0);
    if (c.off === "water") {
      const lands = c.greens.filter((g) => g.rim === false).map((g) => g.poly);
      for (const land of lands) bands(ctx, land, SEA_BANDS);
    }
    for (const z of c.zones) {
      if (z.kind !== "water" && z.kind !== "coolant") continue;
      ctx.save();
      path(ctx, z.poly);
      ctx.fillStyle = C.waterDeep;
      ctx.fill();
      ctx.clip();
      bands(ctx, z.poly, POND_BANDS);
      path(ctx, z.poly);
      ctx.strokeStyle = C.foam;
      ctx.lineWidth = 0.5;
      ctx.stroke();
      ctx.restore();
    }
  });

const DOT_GAP = 1.6;
const DOT_PX = 20;
function drawScene(ctx: Ctx, f: Frame) {
  const { c, sim, cam, dpr, t } = f;
  PX = cam.s;
  const J = f.juice ?? { start: -9, spawn: -9, impact: null };
  const W = ctx.canvas.width,
    H = ctx.canvas.height;
  const T = () => ctx.setTransform(cam.s * dpr, 0, 0, cam.s * dpr, (cam.ox - cam.x * cam.s) * dpr, (cam.oy - cam.y * cam.s) * dpr);
  const vx0 = cam.x - cam.ox / cam.s,
    vy0 = cam.y - cam.oy / cam.s;
  const view = { x0: vx0, y0: vy0, x1: vx0 + W / dpr / cam.s, y1: vy0 + H / dpr / cam.s };

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  const th = themeColors();
  ctx.fillStyle = th.bg;
  ctx.fillRect(0, 0, W, H);
  T();
  const intro = ease((t - J.start) / 0.4);
  const sheets = c.wild && !f.still ? sheetsOf(c) : null;
  if (!c.wild) {
    ctx.fillStyle = th.dot;
    const gap = DOT_GAP * strideFor(DOT_GAP, DOT_PX);
    ctx.beginPath();
    for (let x = Math.floor(view.x0 / gap) * gap; x < view.x1; x += gap)
      for (let y = Math.floor(view.y0 / gap) * gap; y < view.y1; y += gap) ctx.rect(x - 0.06, y - 0.06, 0.12, 0.12);
    ctx.fill();
    ctx.globalAlpha = intro;
    paintLand(ctx, c, t, view, cam.s * dpr);
  } else {
    ctx.globalAlpha = intro;
    if (sheets) sheets.land.draw(ctx, cam, dpr);
    else paintWildLand(ctx, c, view, cam.s * dpr);
    paintLiveLand(ctx, c, t, view);
  }
  ctx.globalAlpha = intro;
  if (c.wild) {
    drawSurge(ctx, c, sim.live, sim.t, t, view);
    drawTides(ctx, c, sim.t, t, view);
    drawTrails(ctx, sim.live, t);
    drawPlatforms(ctx, c, sim.t, t, view);
    drawCannons(ctx, c.wild, t, view);
  }
  for (const p of c.portals) {
    if (p.oneWay) {
      drawOneWay(ctx, p.a, p.b, p.hue ?? 0, t);
      continue;
    }
    drawPortal(ctx, p.a, t);
    drawPortal(ctx, p.b, t);
  }
  for (const p of sim.patches ?? []) drawPatch(ctx, p, sim.t, t);
  for (const m of sim.mines) if (m.live) drawMine(ctx, m, t);
  drawTees(ctx, c);
  (c.checkpoints ?? []).forEach((k, i) => drawCheckpoint(ctx, k, i <= (sim.cp ?? -1), t));
  if (sim.home) for (const k of allCups(c)) drawSafeRing(ctx, k);
  if (sim.era === 2 && sim.home) drawSafeRing(ctx, sim.home, PAD_SAFE_R);
  for (const k of allCups(c)) drawCup(ctx, k, CUP_R * (k === nearestCup(c, sim) ? sim.cupScale : 1));
  drawFx(ctx, f.fx, t, true);
  if (sheets) sheets.rails.draw(ctx, cam, dpr);
  else paintRails(ctx, c, view);
  const timedDoor = c.movers.some((m) => m.kind === "door");
  for (const [a, b] of c.gates ?? []) drawGate(ctx, a, b, timedDoor ? 1 : (t - J.start - GATE.waits) / GATE.opens);
  if (c.wild) drawPlanets(ctx, c.wild, t, view);
  c.props.forEach((pr, i) => {
    if (c.wild && !inView(view, pr.at, pr.r + 1)) return;
    if (sim.live?.felled[i]) return drawStump(ctx, pr.at, pr.r);
    if (!pr.solid || (c.wild && (pr.kind === "asteroid" || pr.kind === "pine"))) return;
    paint(pr.at);
    drawProp(ctx, pr);
  });
  c.movers.forEach((m, i) => {
    if (c.wild && !inView(view, moverAt(m), MOVER_REACH)) return;
    if (sim.live?.broken[i]) return drawWreck(ctx, moverAt(m), i + 3, 1.4);
    if (c.wild && m.kind === "windmill") return;
    paint(moverAt(m));
    drawMover(ctx, m, sim.t);
  });
  C = HOME;
  if (c.wild) drawKegs(ctx, c, sim.live, sim.t, t, view);
  for (const z of c.zones) if (z.kind === "wind") drawWind(ctx, z.poly, z.dir, z.strength, t, sim.t);
  const wind = activeWind(sim, c);
  if (wind) {
    const { x0, y0, x1, y1 } = view;
    drawWind(
      ctx,
      [
        { x: x0, y: y0 },
        { x: x1, y: y0 },
        { x: x1, y: y1 },
        { x: x0, y: y1 },
      ],
      wind.dir,
      wind.strength,
      t,
      sim.t,
      BREEZE.faint + wind.strength * BREEZE.perStrength,
    );
  }
  ctx.globalAlpha = 1;

  const bx = f.ball?.x ?? sim.x,
    by = f.ball?.y ?? sim.y;
  const ta = f.trailAlpha ?? (sim.mode === "roll" ? 1 : 0);
  if (f.trail.length > 1 && ta > 0)
    for (let i = 1; i < f.trail.length; i++) {
      const k = i / f.trail.length;
      ctx.strokeStyle = sim.shot === "rocket" ? FX.rocketTrail(0.55 * k * ta) : FX.ballTrail(0.4 * k * ta);
      ctx.lineWidth = BALL_R * 1.5 * k;
      ctx.lineCap = "butt";
      ctx.beginPath();
      ctx.moveTo(f.trail[i - 1].x, f.trail[i - 1].y);
      ctx.lineTo(
        i === f.trail.length - 1 && sim.mode === "roll" ? bx : f.trail[i].x,
        i === f.trail.length - 1 && sim.mode === "roll" ? by : f.trail[i].y,
      );
      ctx.stroke();
    }

  const speed = Math.hypot(sim.vx, sim.vy);
  for (const o of f.others ?? []) drawOther(ctx, c, o, t);
  if (sim.mode === "sunk") {
    const cup = nearestCup(c, sim);
    const k = Math.min(1, sim.modeT / 0.45);
    const ox = sim.x - cup.x,
      oy = sim.y - cup.y;
    const a = Math.atan2(oy, ox) + ease(k) * Math.PI * 1.5;
    const rr = Math.hypot(ox, oy) * (1 - ease(k));
    drawBall(ctx, cup.x + Math.cos(a) * rr, cup.y + Math.sin(a) * rr, sim.r, {
      scale: 1 - ease(k) * 0.55,
      alpha: 1 - Math.max(0, k - 0.6) / 0.4,
      ring: f.myColor,
    });
  } else if (sim.mode === "out") {
    const k = Math.min(1, sim.modeT / 0.5);
    const d = J.outV ? ease(k) * 0.12 : 0;
    drawBall(ctx, bx + (J.outV?.x ?? 0) * d, by + (J.outV?.y ?? 0) * d, sim.r, { scale: 1 - ease(k), alpha: 1 - k, ring: f.myColor });
  } else {
    const since = t - (J.impact?.t ?? -9);
    const squash = J.impact && since < 0.3 ? Math.exp(-since * 16) * Math.cos(since * 48) * Math.min(1, J.impact.power * 3) : 0;
    const lift = sim.z * 0.5;
    if (sim.z > 0) {
      circ(ctx, bx + 0.12 + sim.z * 0.3, by + 0.22 + sim.z * 0.5, sim.r);
      ctx.fillStyle = FX.airShadow;
      ctx.fill();
    }
    drawFlame(ctx, bx, by - lift, sim.r, Math.atan2(sim.vy, sim.vx), t, flameK(sim));
    drawBall(ctx, bx, by - lift, sim.r * (1 + sim.z * 0.18), {
      dir: Math.atan2(sim.vy, sim.vx),
      stretch: 1 + Math.min(0.35, speed / 70),
      squash,
      n: J.impact?.n,
      scale: popIn((t - J.spawn) / 0.35),
      ring: f.myColor,
    });
    drawStatus(ctx, sim, { x: bx, y: by - lift }, t);
  }

  const grow = (i: number) => popIn((t - J.start - 0.2 - i * 0.05) / 0.35);
  c.bumpers.forEach((b, i) => {
    if (sim.gone[i] || !inView(view, b.at, b.r * 2)) return;
    const g = grow(i);
    if (g <= 0) return;
    circ(ctx, b.at.x + SHADOW.x, b.at.y + SHADOW.y, b.r * g);
    ctx.fillStyle = FX.shadow;
    ctx.fill();
    paint(b.at);
    drawBumper(ctx, b.at, b.r * g, Math.min(1, (t - (f.hits.get(i) ?? -9)) / 0.45));
    const owner = sim.live?.own[i];
    if (owner) {
      circ(ctx, b.at.x, b.at.y, b.r * g + 0.16);
      ctx.strokeStyle = (owner === sim.id ? f.myColor : f.others?.find((o) => o.sim.id === owner)?.color) ?? C.bumperRing;
      ctx.lineWidth = 0.2;
      ctx.stroke();
    }
    C = HOME;
  });
  c.boxes.forEach((b, i) => {
    if (sim.boxes[i] || !inView(view, b, 1.5)) return;
    const g = grow(c.bumpers.length + i);
    if (g <= 0) return;
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.scale(g, g);
    ctx.fillStyle = FX.shadow;
    ctx.beginPath();
    ctx.roundRect(SHADOW.x - 0.575, SHADOW.y - 0.575, 1.15, 1.15, 0.18);
    ctx.fill();
    const holds = c.wild?.stock?.[i];
    drawBox(ctx, v0, t, i, !holds);
    if (holds) drawItemMark(ctx, holds, 0, 0, 0.8, C.box);
    ctx.restore();
  });

  const balls = [sim, ...(f.others ?? []).map((o) => o.sim)];
  allCups(c).forEach((cup, i) => {
    const near = Math.min(...balls.filter((b) => b.mode !== "sunk").map((b) => Math.hypot(b.x - cup.x, b.y - cup.y)), 99);
    const mine = sim.mode === "sunk" && nearestCup(c, sim) === cup;
    const pulled = f.flagOut?.get(i);
    const sunk = mine || (pulled !== undefined && t - pulled < 0.6);
    const want = sunk ? 1 : Math.max(0, Math.min(1, (near - 1.5) / 1.5));
    let fa = want;
    if (f.juice) {
      const list = (f.juice.flags ??= []);
      const fl = i === 0 ? (f.juice.flag ??= { a: want, t }) : (list[i] ??= { a: want, t });
      fl.a += (want - fl.a) * (1 - Math.exp(-Math.max(0, t - fl.t) * (sunk ? 14 : 8)));
      fl.t = t;
      fa = fl.a;
    }
    let out = mine ? Math.min(1, sim.modeT / 0.6) : 0;
    let back = 1;
    if (!mine && pulled !== undefined) {
      const age = t - pulled;
      if (age < 0.6) out = age / 0.6;
      else if (age < 2) out = 1;
      else back = popIn((age - 2) / 0.4);
    }
    if (back < 1) {
      ctx.save();
      ctx.translate(cup.x, cup.y);
      ctx.scale(back, back);
      ctx.translate(-cup.x, -cup.y);
      drawFlag(ctx, cup, t, fa * intro, 0);
      ctx.restore();
    } else drawFlag(ctx, cup, t, fa * intro, out);
  });

  if (c.wild) {
    drawTraffic(ctx, c, sim.t, t, sim.live, view);
    if (c.wild.light) drawLights(ctx, c, sim.live, sim.t);
    const eye = { x: (view.x0 + view.x1) / 2, y: (view.y0 + view.y1) / 2 };
    drawFoot(ctx, sim.live, c.wild, sim.t, t);
    c.props.forEach((pr, i) => {
      if (pr.kind !== "pine" || sim.live?.felled[i] || !inView(view, pr.at, pr.r * 2 + 2)) return;
      const near = Math.hypot(pr.at.x - bx, pr.at.y - by) < pr.r + 1.6;
      drawTree(ctx, pr.at, pr.r * 1.25, pr.h, pr.seed ?? 1, eye, C.bush, C.bushLight, near ? 0.5 : 1);
    });
    if (!sheets || sheets.rails.res >= CANOPY_RES) drawCanopy(ctx, c, view, eye);
    c.movers.forEach((m, i) => {
      if (sim.live?.broken[i] || !inView(view, moverAt(m), MOVER_REACH)) return;
      const pose = poseOf(m, sim.t);
      if (m.kind === "windmill" && pose.kind === "windmill") drawMill(ctx, m, pose.angle, { x: bx, y: by });
    });
    drawFog(ctx, c, sim.live, t, view);
  }
  for (const m of f.air?.missiles ?? []) drawMissile(ctx, m);
  drawFx(ctx, f.fx, t, false);
  for (const st of f.air?.storms ?? []) drawStorm(ctx, st, sim.t, t);

  if (f.aim) {
    const { power, line } = f.aim;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawPull(ctx, f.aim);
    T();
    ctx.strokeStyle = sim.armed === "rocket" ? FX.rocket : C.ink;
    ctx.lineCap = "round";
    ctx.lineWidth = 0.2;
    ctx.setLineDash([0.02, 0.45]);
    path(ctx, line, false);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineWidth = 0.15;
    ctx.beginPath();
    ctx.arc(sim.x, sim.y, BALL_R + 0.4, -Math.PI / 2, -Math.PI / 2 + power * Math.PI * 2);
    ctx.stroke();
  }

  T();
  for (const st of sim.strikes) {
    const k = Math.max(0, Math.min(1, (st.t - sim.t) / 0.9));
    ctx.strokeStyle = C.mineLight;
    ctx.lineWidth = 0.15;
    circ(ctx, st.x, st.y, LASER_R * (0.4 + k * 0.6));
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(st.x - 0.6, st.y);
    ctx.lineTo(st.x + 0.6, st.y);
    ctx.moveTo(st.x, st.y - 0.6);
    ctx.lineTo(st.x, st.y + 0.6);
    ctx.stroke();
  }
  if (f.target?.at) {
    const { kind, at } = f.target;
    ctx.strokeStyle = C.ink;
    ctx.lineWidth = 0.14;
    ctx.setLineDash([0.4, 0.3]);
    if (kind === "dart" && f.target.path) {
      path(ctx, f.target.path, false);
      ctx.stroke();
    } else if (kind === "line") {
      const dx = at.x - sim.x,
        dy = at.y - sim.y,
        d = Math.hypot(dx, dy) || 1;
      const L = f.target.range ?? 80;
      ctx.beginPath();
      ctx.moveTo(sim.x, sim.y);
      ctx.lineTo(sim.x + (dx / d) * L, sim.y + (dy / d) * L);
      ctx.stroke();
    } else {
      circ(ctx, at.x, at.y, f.target.r ?? 0.6);
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (!f.inset || sim.mode === "sunk") return;
  const cup = nearestCup(c, sim);
  holeArrow(ctx, f, { x: (cup.x - cam.x) * cam.s + cam.ox, y: (cup.y - cam.y) * cam.s + cam.oy });
}

export function drawPull(ctx: Ctx, aim: NonNullable<Frame["aim"]>) {
  if (!aim.from || !aim.to) return;
  ctx.strokeStyle = FX.aimGuide;
  ctx.lineWidth = 2;
  ctx.setLineDash([4, 6]);
  ctx.beginPath();
  ctx.moveTo(aim.from.x, aim.from.y);
  ctx.lineTo(aim.to.x, aim.to.y);
  ctx.stroke();
  ctx.setLineDash([]);
  circ(ctx, aim.from.x, aim.from.y, 6);
  ctx.fillStyle = FX.aimGuide;
  ctx.fill();
}

export function holeArrow(ctx: Ctx, f: Pick<Frame, "dpr" | "inset">, { x: sx, y: sy }: Vec) {
  const { dpr } = f;
  const sw = ctx.canvas.width / dpr,
    sh = ctx.canvas.height / dpr;
  const pad = 30;
  const box = { x0: f.inset!.left + pad, y0: f.inset!.top + pad, x1: sw - f.inset!.right - pad, y1: sh - f.inset!.bottom - pad };
  if (sx > box.x0 && sx < box.x1 && sy > box.y0 && sy < box.y1) return;
  const cx = (box.x0 + box.x1) / 2,
    cy = (box.y0 + box.y1) / 2;
  const dx = sx - cx,
    dy = sy - cy;
  const k = Math.min(
    Math.abs((dx > 0 ? box.x1 - cx : box.x0 - cx) / (dx || 1e-9)),
    Math.abs((dy > 0 ? box.y1 - cy : box.y0 - cy) / (dy || 1e-9)),
  );
  const x = cx + dx * k,
    y = cy + dy * k;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  circ(ctx, x, y, 17);
  ctx.fillStyle = C.flag;
  ctx.fill();
  ctx.strokeStyle = C.rail;
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(Math.atan2(dy, dx));
  ctx.beginPath();
  ctx.moveTo(-8, 0);
  ctx.lineTo(8, 0);
  ctx.moveTo(2, -6);
  ctx.lineTo(8, 0);
  ctx.lineTo(2, 6);
  ctx.lineWidth = 3;
  ctx.lineCap = ctx.lineJoin = "round";
  ctx.stroke();
  ctx.restore();
}

function drawFx(ctx: Ctx, fx: Fx[], t: number, ground: boolean) {
  const base = ctx.globalAlpha;
  for (const e of fx) {
    const age = t - e.t;
    if (age < 0) continue;
    const r = rng(e.seed);
    if (e.kind === "label") {
      const life = 1.2;
      if (age > life || ground) continue;
      const k = age / life;
      ctx.globalAlpha = base * (1 - Math.max(0, k - 0.6) / 0.4);
      worldText(ctx, e.text, e.x, e.y - 1 - ease(k) * 1.5, 0.9, e.color ?? C.box, C.cup, popIn(Math.min(1, age / 0.25)));
      ctx.globalAlpha = base;
      continue;
    }
    if (e.kind === "boxpop") {
      const life = 0.28;
      if (age > life || ground) continue;
      const k = age / life;
      ctx.globalAlpha = base * (1 - k);
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.scale(1 + ease(k) * 0.7, 1 + ease(k) * 0.7);
      drawBox(ctx, v0, 0, 0, false);
      ctx.restore();
      ctx.globalAlpha = base;
      continue;
    }
    if (e.kind === "boom") {
      const life = 0.6;
      if (age > life || !ground) continue;
      const k = age / life;
      const R = (e.color === "big" ? LASER_R : 1.4) * (0.45 + ease(k) * 0.65);
      ctx.globalAlpha = base * (1 - k) ** 1.5;
      circ(ctx, e.x, e.y, R);
      ctx.fillStyle = C.pad;
      ctx.fill();
      ctx.globalAlpha = base * Math.max(0, 1 - k * 2.5) ** 2;
      ctx.fillStyle = FX.blast;
      ctx.fill();
      ctx.globalAlpha = base;
      continue;
    }
    if (e.kind === "tracer") {
      const life = 0.25;
      if (age > life || ground) continue;
      const k = age / life;
      ctx.globalAlpha = base * (1 - k) ** 2;
      ctx.strokeStyle = FX.blast;
      ctx.lineWidth = (e.big ?? 1) * 0.22 * (1 - k * 0.5);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(e.x + (e.x2 - e.x) * ease(k) * 0.6, e.y + (e.y2 - e.y) * ease(k) * 0.6);
      ctx.lineTo(e.x2, e.y2);
      ctx.stroke();
      ctx.globalAlpha = base;
      continue;
    }
    if (e.kind === "bolt") {
      const life = 0.35;
      if (age > life || ground) continue;
      const k = age / life;
      const on = k < 0.25 || (k > 0.45 && k < 0.6);
      if (!on) continue;
      ctx.globalAlpha = base * (1 - k);
      ctx.strokeStyle = FX.lightning;
      ctx.lineWidth = 0.22;
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(e.x2, e.y2);
      for (let i = 1; i <= 6; i++) {
        const u = i / 6;
        const jx = i === 6 ? 0 : (r() - 0.5) * 1.2;
        ctx.lineTo(e.x2 + (e.x - e.x2) * u + jx, e.y2 + (e.y - e.y2) * u);
      }
      ctx.stroke();
      circ(ctx, e.x, e.y, 0.9 * (1 - k));
      ctx.fillStyle = FX.lightning;
      ctx.fill();
      ctx.globalAlpha = base;
      continue;
    }
    if (e.kind === "horn" || e.kind === "flash" || e.kind === "frost") {
      const life = e.kind === "flash" ? 0.5 : 0.8;
      if (age > life || ground) continue;
      const k = age / life;
      const R = (e.big ?? 1) * (0.6 + ease(k));
      if (e.kind === "flash") {
        circ(ctx, e.x, e.y, R);
        ctx.globalAlpha = base * (1 - k) ** 2 * 0.7;
        ctx.fillStyle = FX.flash;
        ctx.fill();
      } else {
        ctx.strokeStyle = e.kind === "horn" ? C.ink : FX.chill;
        ctx.lineWidth = 0.16 * (1 - k * 0.6);
        for (let w = 0; w < (e.kind === "horn" ? 3 : 1); w++) {
          const kk = Math.max(0, k - w * 0.12);
          ctx.globalAlpha = base * (1 - kk) ** 2;
          circ(ctx, e.x, e.y, (e.big ?? 1) * (0.6 + ease(kk)));
          ctx.stroke();
        }
      }
      ctx.globalAlpha = base;
      continue;
    }
    if (e.kind === "rail") {
      const life = 0.5;
      if (age > life || ground) continue;
      const k = age / life;
      ctx.globalAlpha = base * (1 - k) ** 2;
      ctx.strokeStyle = FX.frost;
      ctx.lineWidth = 0.5 * (1 - k) + 0.1;
      ctx.beginPath();
      ctx.moveTo(e.x, e.y);
      ctx.lineTo(e.x2, e.y2);
      ctx.stroke();
      ctx.globalAlpha = base;
      continue;
    }
    const onGround = e.kind === "ring" || e.kind === "splash" || e.kind === "puff";
    if (onGround !== ground) continue;
    if (e.kind === "ring" || e.kind === "splash") {
      const life = 0.45;
      if (age > life) continue;
      const k = age / life;
      ctx.strokeStyle = e.color ?? C.rail;
      ctx.globalAlpha = base * (1 - k) ** 2 * 0.9;
      const big = e.big ?? 1;
      ctx.lineWidth = 0.14 * Math.sqrt(big) * (1 - k * 0.5);
      circ(ctx, e.x, e.y, (0.5 + ease(k) * 1.6) * big);
      ctx.stroke();
    } else if (e.kind === "puff") {
      const life = 0.45;
      if (age > life) continue;
      const k = age / life;
      ctx.globalAlpha = base * (1 - k) * 0.8;
      ctx.fillStyle = e.color ?? C.rail;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + r();
        circ(ctx, e.x + Math.cos(a) * ease(k) * 0.9, e.y + Math.sin(a) * ease(k) * 0.9, 0.16 * (1 - k));
        ctx.fill();
      }
    } else {
      const life = e.kind === "confetti" ? 1.6 : 0.6;
      if (age > life) continue;
      const k = age / life;
      const conf = e.kind === "confetti";
      ctx.globalAlpha = base * (conf ? 1 - Math.max(0, k - 0.55) / 0.45 : (1 - k) ** 1.5);
      const n = conf ? 34 : 12;
      for (let i = 0; i < n; i++) {
        const a = r() * Math.PI * 2,
          sp = 1.5 + r() * 2.5;
        const spin = (r() - 0.5) * 16,
          ph = r() * 6;
        const flutter = conf ? Math.sin(age * 7 + ph) * 0.25 * k : 0;
        ctx.save();
        ctx.translate(e.x + Math.cos(a) * sp * ease(k) + flutter, e.y + Math.sin(a) * sp * ease(k) + (conf ? k * k * 2.5 : 0));
        ctx.rotate(spin * age);
        if (conf) ctx.scale(Math.cos(age * 9 + ph), 1);
        ctx.fillStyle = e.kind === "confetti" ? CONFETTI[i % CONFETTI.length] : (e.color ?? C.box);
        ctx.fillRect(-0.1, -0.06, 0.2, e.kind === "confetti" ? 0.12 : 0.2);
        ctx.restore();
      }
    }
    ctx.globalAlpha = base;
  }
}

export function still(c: Course, width: number): HTMLCanvasElement {
  const el = document.createElement("canvas");
  const s = width / c.w;
  el.width = Math.round(width);
  el.height = Math.round(c.h * s);
  drawFrame(el.getContext("2d")!, {
    c,
    sim: newSim(c),
    cam: { x: c.w / 2, y: c.h / 2, s, ox: el.width / 2, oy: el.height / 2 },
    dpr: 1,
    t: 5,
    trail: [],
    fx: [],
    hits: new Map(),
    aim: null,
    still: true,
  });
  return el;
}
