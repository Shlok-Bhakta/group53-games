import { v, type Vec } from "../engine";
import { hyp } from "../dmath";
import { KEG, type Puff } from "../wild";
import { disk, Frame, seg, segGap, type Board } from "./board";
import type { Plan } from "./compose";
import { patch, ring } from "./pieces";

type Pad = { c: Vec; r: number };
const far = (a: Vec, b: Vec) => hyp(a.x - b.x, a.y - b.y);
const places = (b: Board): Pad[] => [
  ...b.pads,
  ...b.spares,
  ...b.legs.filter((g) => g.kind === "roll").map((g) => ({ c: v((g.from.x + g.to.x) / 2, (g.from.y + g.to.y) / 2), r: 5 })),
];

function yards(b: Board, want: number, size: [number, number]): Pad[] {
  const out: Pad[] = [];
  for (let k = 0; k < 160 && out.length < want; k++) {
    const pad = b.rand.pick(b.pads.slice(1)),
      r = b.rand.R(...size);
    const c = new Frame(pad.c, b.rand.R(0, 360)).at(pad.r + r * 0.55);
    if (b.feet.some((f) => f.a !== pad.c && f.b !== pad.c && segGap(c, c, f.a, f.b) < f.r + r + 1.4)) continue;
    if (b.legs.some((g) => seg(c, g.from, g.to) < r * 0.55) || b.busy(c, r * 0.6) || out.some((o) => far(o.c, c) < o.r + r + 1)) continue;
    b.land(disk(c, r), false, "yard");
    b.foot(c, c, r);
    out.push({ c, r });
  }
  return out;
}

function sheep(b: Board, want: number) {
  const r = 0.9;
  const spots = [...yards(b, want, [3, 3.8]), ...places(b)];
  for (let k = 0, put = 0; k < 400 && put < want; k++) {
    const pad = k < spots.length * 3 ? spots[k % spots.length] : b.rand.pick(spots);
    const fr = new Frame(pad.c, b.rand.R(0, 360)),
      l = b.rand.R(-pad.r, pad.r),
      L = b.rand.R(2, 4.2) * Math.min(1.5, b.scale);
    const a = fr.at(-L / 2, l),
      c = fr.at(L / 2, l);
    const steps = [0, 0.25, 0.5, 0.75, 1].map((u) => v(a.x + (c.x - a.x) * u, a.y + (c.y - a.y) * u));
    if (!steps.every((p) => b.on(p) > r + 0.25 && b.offLine(p, r + 0.05) && !b.busy(p, r))) continue;
    b.wild.platforms.push({ kind: "sheep", a, b: c, r, period: Math.round(b.rand.R(9, 14)), wait: 0.2, phase: b.rand.R(0, 1) });
    for (const p of steps) b.take(p, r + 0.2);
    put++;
  }
}

function scatter(b: Board, want: number, size: [number, number], kind: "powder" | "poison") {
  const lobes = yards(b, Math.ceil(want / 3), [2.8, 3.6]),
    spots = places(b);
  let put = 0;
  for (let k = 0; k < want * 6 && put < want; k++) {
    const pad = k < lobes.length * 2 ? lobes[k % lobes.length] : b.rand.pick(spots);
    if (patch(b, pad.c, pad.r, b.rand.R(...size) / Math.min(1.4, b.scale), kind)) put++;
  }
}

function kegs(b: Board, want: number) {
  const spots = places(b);
  b.wild.kegs = [];
  for (let k = 0; k < 900 && b.wild.kegs.length < want; k++) {
    const pad = b.rand.pick(spots);
    const p = new Frame(pad.c, b.rand.R(0, 360)).at(b.rand.R(0, pad.r * 1.4));
    if (!b.fits(p, KEG.r, 0.35) || b.legs.some((g) => far(g.from, p) < KEG.blast + 0.5 || far(g.to, p) < KEG.blast + 0.5)) continue;
    b.wild.kegs.push(p);
    b.take(p, KEG.r + 0.4);
  }
}

function darkStone(b: Board, want: number) {
  const spots = [...yards(b, Math.ceil(want / 3), [2.8, 3.8]), ...places(b)];
  b.wild.surge = [];
  for (let k = 0; k < 700 && b.wild.surge.length < want; k++) {
    const pad = k < spots.length * 2 ? spots[k % spots.length] : b.rand.pick(spots),
      s = b.rand.R(1.1, 2.6) * Math.min(1.5, b.scale);
    const p = new Frame(pad.c, b.rand.R(0, 360)).at(b.rand.R(0, pad.r));
    if (b.on(p) < s * 0.45 || !b.offLine(p, s) || b.busy(p, s * 0.7)) continue;
    b.wild.surge.push(ring(p, s, 18));
    b.take(p, s * 0.7);
  }
}

const FOGGY: Record<string, number> = { swamp: 0.9, forest: 0.9, orbit: 0.7, hills: 0.45, volcano: 0.3, city: 0.3 };
const TIMED = new Set(["ferry", "traffic", "crossing", "tide", "doors", "spinner", "pistons", "windmill", "gatehouse", "highway", "rafts"]);
const PUFF = { r: 2.4, gap: 3, wide: 13 };
function fog(b: Board, most: number) {
  const banks: Puff[][] = [];
  const legs = b.legs.filter((g, i) => i > 0 && i < b.legs.length - 1 && g.kind === "roll" && !TIMED.has(g.piece ?? ""));
  for (let k = 0; k < 12 && banks.length < most && legs.length; k++) {
    const g = b.rand.pick(legs);
    const L = far(g.from, g.to);
    const long = Math.min(16, L - 6);
    if (long < 5 || !b.rand.chance(FOGGY[b.biome.key] ?? 0.15)) continue;
    const m = v((g.from.x + g.to.x) / 2, (g.from.y + g.to.y) / 2);
    if (banks.some((bank) => bank.some((q) => far(q, m) < 14))) continue;
    const f = v((g.to.x - g.from.x) / L, (g.to.y - g.from.y) / L);
    const bank: Puff[] = [];
    const rows = Math.max(2, Math.round(long / PUFF.gap)),
      cols = Math.min(5, Math.floor(30 / rows));
    for (let i = 0; i < rows; i++)
      for (let j = 0; j < cols; j++) {
        const d = (i - (rows - 1) / 2) * PUFF.gap + b.rand.R(-0.5, 0.5),
          o = (j - (cols - 1) / 2) * PUFF.gap + (i % 2 ? 0.7 : -0.7);
        const p = { x: m.x + f.x * d - f.y * o, y: m.y + f.y * d + f.x * o, r: PUFF.r };
        const ends = [b.legs[0].from, b.legs[b.legs.length - 1].to];
        const clocks = [
          ...b.movers.map((q) => ("at" in q ? q.at : q.kind === "windmill" ? q.hub : q.a)),
          ...b.wild.traffic.map((q) => v((q.a.x + q.b.x) / 2, (q.a.y + q.b.y) / 2)),
          ...b.wild.platforms.flatMap((q) => (q.kind === "ferry" ? [q.a, q.b] : [])),
        ];
        if (ends.some((q) => far(q, p) < 7) || clocks.some((q) => far(q, p) < 6)) continue;
        bank.push(p);
      }
    if (bank.length > 5) banks.push(bank);
  }
  if (banks.length) b.wild.fog = banks;
}

export function twist(b: Board, plan: Plan) {
  const mega = plan === "mega",
    spiral = plan === "spiral";
  const n = (trail: number, thin: number, big: number) => (mega ? big : spiral ? thin : trail);
  switch (b.biome.key) {
    case "hills":
      sheep(b, n(3, 2, 9));
      break;
    case "forest": {
      const mid = b.pads[Math.floor(b.pads.length / 2)].c;
      b.wild.foot = new Frame(mid, b.rand.R(0, 360)).at(n(9, 7, 14));
      break;
    }
    case "ice":
      scatter(b, n(7, 5, 22), [1.3, 2.4], "powder");
      break;
    case "desert":
      kegs(b, n(10, 5, 24));
      break;
    case "volcano":
      darkStone(b, n(8, 5, 26));
      break;
    case "swamp":
      scatter(b, n(5, 3, 14), [1.6, 2.6], "poison");
      break;
    case "city":
      b.wild.light = true;
      break;
    case "orbit":
      b.wild.float = 0.7;
      break;
    case "arcade":
      b.wild.table = true;
      break;
    case "server":
      b.wild.trace = true;
      break;
  }
}
export const clouds = (b: Board, plan: Plan) => fog(b, plan === "mega" ? 3 : plan === "islands" ? 2 : 1);
