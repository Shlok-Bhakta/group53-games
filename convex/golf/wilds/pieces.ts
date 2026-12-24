import { BALL_R, DECEL, DT, GRAVITY, plugOf, v, type Ground, type Vec } from "../engine";
import { hyp } from "../dmath";
import type { Skin } from "../wild";
import { box, capsule, disk, Frame, type Board } from "./board";

export type Link = { reach: (b: Board) => number; build: (b: Board, fr: Frame, rA: number, gap: number, D: number) => void };
const SKINS: Record<string, Skin[]> = {
  city: ["car", "car", "bus"],
  hills: ["sheep"],
  forest: ["barrel"],
  ice: ["walker"],
  desert: ["barrel"],
  volcano: ["barrel"],
  swamp: ["barrel"],
  orbit: ["ghost"],
  arcade: ["ghost"],
  server: ["packet"],
};
const ticks = (s: number) => Math.round(s * 240) / 240;

function wood(b: Board, fr: Frame, f0: number, f1: number, hw: number) {
  b.zones.push({ kind: b.biome.plank, poly: fr.rect(f0, f1, -hw, hw) });
}
function deck(b: Board, a: Vec, c: Vec, hw: number) {
  const L = hyp(c.x - a.x, c.y - a.y) || 1,
    f = v((c.x - a.x) / L, (c.y - a.y) / L),
    l = v(f.y, -f.x);
  b.strip(a, c, hw, false, "plank");
  b.zones.push({
    kind: b.biome.plank,
    poly: [
      v(a.x - l.x * hw, a.y - l.y * hw),
      v(c.x - l.x * hw, c.y - l.y * hw),
      v(c.x + l.x * hw, c.y + l.y * hw),
      v(a.x + l.x * hw, a.y + l.y * hw),
    ],
  });
}

export function road(b: Board, fr: Frame, near: number, far: number, W: number, ways?: number[]) {
  const gap = far - near,
    f0 = near - 0.2,
    f1 = far + 0.2,
    mid = (f0 + f1) / 2;
  b.land(box(fr.at(mid, -W), fr.at(mid, W), (f1 - f0) / 2, 0, 0), false, "road");
  b.zones.push({ kind: "road", poly: fr.rect(f0, f1, -W - 0.4, W + 0.4) });
  const lanes = ways?.length ?? Math.max(2, Math.floor((gap - 1) / 2.9));
  const speed = b.rand.R(5.5, 8) + b.fierce * 1.5;
  for (let k = 0; k < lanes; k++) {
    const at = near + gap * ((k + 0.5) / lanes),
      way = ways?.[k] ?? (k < lanes / 2 ? 1 : -1);
    const skin = b.rand.pick(SKINS[b.biome.key]);
    const long = skin === "bus" ? 1.9 : skin === "car" || skin === "packet" ? 1 : 0.35;
    const len = 2 * W + 12;
    const n = Math.max(1, Math.round(len / b.rand.R(13, 18)));
    const lap = ticks(len / (speed * b.rand.R(0.85, 1.2)));
    b.wild.traffic.push({
      skin,
      a: fr.at(at, (-way * len) / 2),
      b: fr.at(at, (way * len) / 2),
      r: skin === "bus" ? 0.85 : skin === "sheep" || skin === "ghost" ? 0.7 : 0.75,
      half: long,
      bounce: 0.7,
      n,
      phase: b.rand.R(0, 1),
      run: { loop: len / lap },
    });
  }
}

export function cannonCarry(speed: number, lift: number, soft: Ground) {
  let x = 0,
    vx = speed,
    vz = lift,
    z = 0.02;
  for (let k = 0; k < 4000; k++) {
    if (z > 0) {
      vz -= GRAVITY * DT;
      vx *= 1 - 0.05 * DT;
      z += vz * DT;
      if (z <= 0) {
        const hard = -vz;
        const up = hard > 5 ? hard * 0.3 : 0;
        const plug = plugOf(soft),
          plugs = plug !== undefined;
        z = up > 0 && !plugs ? 0.001 : 0;
        vz = plugs ? 0 : up;
        if (plugs) vx *= plug;
      }
    } else {
      if (vx < 0.12) break;
      vx = Math.max(0, vx - (DECEL[soft] + vx * 0.12) * DT);
    }
    x += vx * DT;
  }
  return x;
}

export const LINKS: Record<string, Link> = {
  plank: {
    reach: (b) => b.rand.R(8, 13),
    build(b, fr, rA, gap) {
      const hw = b.rand.R(0.85, 1.3) - 0.1 * b.fierce;
      b.strip(fr.at(rA - 2), fr.at(rA + gap + 2), hw, false, "plank");
      wood(b, fr, rA - 0.4, rA + gap + 0.4, hw);
    },
  },
  zigzag: {
    reach: (b) => b.rand.R(12, 17),
    build(b, fr, rA, gap, D) {
      const side = b.rand.pick([-1, 1]) * b.rand.R(3.2, 5);
      const hw = b.rand.R(0.9, 1.25);
      const A = fr.at(0),
        M = fr.at(rA + gap / 2, side),
        B = fr.at(D);
      deck(b, A, M, hw);
      deck(b, M, B, hw);
      b.land(disk(M, 1.9), false, "elbow");
      b.zones.push({ kind: b.biome.plank, poly: ring(M, 1.9) });
      b.leg(A, M, "zigzag");
      b.leg(M, B, "zigzag");
    },
  },
  windmill: {
    reach: (b) => b.rand.R(11, 15),
    build(b, fr, rA, gap) {
      const hw = b.rand.R(1, 1.3),
        m = rA + gap / 2;
      b.strip(fr.at(rA - 2), fr.at(rA + gap + 2), hw, false, "plank");
      wood(b, fr, rA - 0.4, rA + gap + 0.4, hw);
      b.land(disk(fr.at(m), 2.9), false, "mill");
      const M = 1.5;
      b.walls.push(
        { pts: [fr.at(m, M), fr.at(m, 2.7)], w: 0.6, h: 2.5, style: "stone" },
        { pts: [fr.at(m, -M), fr.at(m, -2.7)], w: 0.6, h: 2.5, style: "stone" },
      );
      const arms = b.rand.pick([3, 4]);
      b.movers.push({
        kind: "windmill",
        hub: fr.at(m),
        L: 4.2,
        arms,
        omega: (b.rand.pick([-1, 1]) * (Math.PI * 2)) / ticks(b.rand.R(4.5, 7) - b.fierce * 0.5),
        mouth: [fr.at(m, M), fr.at(m, -M)],
        height: 3,
      });
      b.take(fr.at(m), 3.4);
    },
  },
  ferry: {
    reach: (b) => b.rand.R(10, 16),
    build(b, fr, rA, gap, D) {
      const hl = 1.8,
        hw = b.rand.R(1.7, 2.1);
      const from = fr.at(rA + hl - 0.5),
        to = fr.at(rA + gap - hl + 0.5);
      b.wild.platforms.push({
        kind: "ferry",
        a: from,
        b: to,
        dir: fr.f,
        hl,
        hw,
        period: ticks(b.rand.R(8, 10.5)),
        wait: 0.27,
        phase: b.rand.R(0, 1),
      });
      const A = fr.at(0),
        B = fr.at(D);
      const step = Math.max(0, rA - 1.6);
      b.strip(fr.at(rA - 2.4), fr.at(rA + 0.2), hw, false, "dock");
      b.strip(fr.at(rA + gap - 0.2), fr.at(rA + gap + 2.4), hw, false, "dock");
      if (rA > 3) b.leg(A, fr.at(step), "ferry");
      b.leg(rA > 3 ? fr.at(step) : A, from, "ferry");
      b.leg(from, to, "ferry", "ride");
      b.leg(to, B, "ferry");
    },
  },
  traffic: {
    reach: (b) => b.rand.R(8, 13),
    build(b, fr, rA, gap) {
      const W = b.tight ? 4.4 : b.rand.R(8, 11);
      b.strip(fr.at(rA - 2), fr.at(rA + gap + 2), 1.8, false, "kerb");
      road(b, fr, rA, rA + gap, W);
    },
  },
  crossing: {
    reach: (b) => b.rand.R(8, 12),
    build(b, fr, rA, gap) {
      const hw = b.rand.R(3, 4.2);
      b.strip(fr.at(rA - 2), fr.at(rA + gap + 2), hw, false, "plaza");
      b.zones.push({ kind: "stone", poly: fr.rect(rA - 0.4, rA + gap + 0.4, -hw, hw) });
      const rows = Math.max(2, Math.round(gap / 3.4));
      for (let k = 0; k < rows; k++) {
        const at = rA + gap * ((k + 0.5) / rows);
        const skin = b.biome.key === "hills" ? "sheep" : b.biome.key === "arcade" || b.biome.key === "orbit" ? "ghost" : "walker";
        b.wild.traffic.push({
          skin,
          a: fr.at(at, -hw + 0.4),
          b: fr.at(at, hw - 0.4),
          r: 0.55,
          half: 0,
          bounce: 0.5,
          n: 1,
          phase: b.rand.R(0, 1),
          run: { shuttle: ticks(b.rand.R(4, 7)) },
        });
      }
    },
  },
  cannon: {
    reach: (b) => b.rand.R(15, 24),
    build(b, fr, rA, gap, D) {
      const r = 0.95,
        at = fr.at(rA - 1.9);
      const far = D - (rA - 1.9);
      const lift = b.rand.R(15, 19);
      let lo = 2,
        hi = 40;
      for (let k = 0; k < 40; k++) {
        const m = (lo + hi) / 2;
        if (cannonCarry(m, lift, b.biome.soft) + r < far) lo = m;
        else hi = m;
      }
      b.wild.cannons.push({ at, r, dir: fr.f, speed: (lo + hi) / 2, lift });
      b.take(at, 1.6);
      const B = fr.at(D);
      const poly = ring(B, 2.9);
      b.zones.push({ kind: b.biome.soft, poly });
      b.take(B, 2.9);
      b.leg(fr.at(0), at, "cannon");
      b.leg(at, B, "cannon", "cannon");
    },
  },
  tide: {
    reach: (b) => b.rand.R(9, 14),
    build(b, fr, rA, gap) {
      const hw = b.rand.R(2.6, 4);
      b.land(box(fr.at(rA - 2), fr.at(rA + gap + 2), hw, 0, 0, 0.8), false, "flat");
      const poly = fr.rect(rA - 0.2, rA + gap + 0.2, -hw - 0.3, hw + 0.3);
      b.zones.push({ kind: "stone", poly: fr.rect(rA - 0.5, rA + gap + 0.5, -hw - 0.3, hw + 0.3) });
      b.wild.tides.push({ poly, ground: b.biome.off, period: ticks(b.rand.R(7.5, 9.5)), high: 0.42, phase: b.rand.R(0, 1) });
    },
  },
  doors: {
    reach: (b) => b.rand.R(9, 14),
    build(b, fr, rA, gap) {
      const hw = b.rand.R(1.8, 2.3);
      b.strip(fr.at(rA - 2), fr.at(rA + gap + 2), hw, true, "hall");
      const n = Math.max(2, Math.round(gap / 4.6));
      const period = ticks(b.rand.R(3.2, 4.4));
      const p0 = b.rand.R(0, 1);
      for (let k = 0; k < n; k++) {
        const at = rA + gap * ((k + 0.5) / n);
        b.movers.push({
          kind: "door",
          a: fr.at(at, hw),
          b: fr.at(at, -hw),
          period,
          shut: 0.46,
          phase: p0 - k * b.rand.R(0.1, 0.22),
        });
      }
    },
  },
  spinner: {
    reach: (b) => b.rand.R(10, 14),
    build(b, fr, rA, gap) {
      const hw = b.rand.R(1.1, 1.5),
        m = rA + gap / 2,
        side = b.rand.pick([-1, 1]);
      b.strip(fr.at(rA - 2), fr.at(rA + gap + 2), hw, false, "plank");
      wood(b, fr, rA - 0.4, rA + gap + 0.4, hw);
      b.land(disk(fr.at(m, side * 1.2), 3.6), false, "spin");
      b.movers.push({
        kind: "spinner",
        at: fr.at(m, side * 2.2),
        L: 3.2,
        arms: 2,
        omega: (-side * Math.PI * 2) / ticks(b.rand.R(7.5, 10) - b.fierce * 0.6),
        w: 0.42,
      });
      b.take(fr.at(m, side * 1.2), 4.2);
    },
  },
  pistons: {
    reach: (b) => b.rand.R(9, 14),
    build(b, fr, rA, gap) {
      const hw = 2.5;
      b.strip(fr.at(rA - 2), fr.at(rA + gap + 2), hw, false, "hall");
      b.zones.push({ kind: "stone", poly: fr.rect(rA - 0.4, rA + gap + 0.4, -hw, hw) });
      const n = Math.max(2, Math.round(gap / 3.6));
      const period = ticks(b.rand.R(4.2, 5.6) - b.fierce * 0.3);
      for (let k = 0; k < n; k++) {
        const at = rA + gap * ((k + 0.5) / n),
          side = k % 2 ? 1 : -1;
        b.wild.traffic.push({
          skin: "piston",
          a: fr.at(at, side * (hw + 2.4)),
          b: fr.at(at, side * 1.1),
          r: 0.75,
          half: 1.3,
          bounce: 0.8,
          n: 1,
          phase: -k * 0.05,
          run: { shuttle: period },
        });
      }
    },
  },
  forest: {
    reach: (b) => b.rand.R(12, 18),
    build(b, fr, rA, gap, D) {
      const hw = b.rand.R(5.5, 7.5);
      b.land(box(fr.at(rA - 2), fr.at(rA + gap + 2), hw, 0, 0, 3), false, "wood");
      const A = fr.at(0),
        B = fr.at(D);
      const M = fr.at(rA + gap / 2, b.rand.R(-1, 1) * (hw - 3));
      b.leg(A, M, "forest");
      b.leg(M, B, "forest");
      trees(b, fr, rA - 1.5, rA + gap + 1.5, hw - 0.7, Math.round(gap * hw * 0.24));
    },
  },
  bog: {
    reach: (b) => b.rand.R(10, 15),
    build(b, fr, rA, gap, D) {
      const hw = b.tight ? 3.6 : b.rand.R(4, 5.5);
      b.land(capsule(fr.at(rA + 1), fr.at(rA + gap - 1), hw, hw), false, "bog");
      b.zones.push({ kind: "poison", poly: fr.rect(rA - 0.6, rA + gap + 0.6, -hw - 0.3, hw + 0.3) });
      const side = b.rand.R(-1, 1) * (hw - 1.6);
      const A = fr.at(0),
        M = fr.at(rA + gap / 2, side),
        B = fr.at(D);
      const w = b.rand.R(0.85, 1.15);
      deck(b, A, M, w);
      deck(b, M, B, w);
      b.zones.push({ kind: b.biome.plank, poly: ring(M, 1.6) });
      b.leg(A, M, "bog");
      b.leg(M, B, "bog");
    },
  },
  rafts: {
    reach: () => 9,
    build(b, fr, rA, gap) {
      const n = 2;
      for (let k = 0; k < n; k++) {
        const at = rA + gap * ((k + 0.5) / n),
          way = k % 2 ? 1 : -1;
        const len = 26;
        b.wild.platforms.push({
          kind: "raft",
          a: fr.at(at, (-way * len) / 2),
          b: fr.at(at, (way * len) / 2),
          dir: fr.l,
          hl: 2,
          hw: gap / n / 2 + 0.25,
          speed: len / ticks(len / b.rand.R(2.2, 3.4)),
          n: 4,
          phase: b.rand.R(0, 1),
        });
      }
    },
  },
};

const PORTAL = { in: 1.2, out: 2.3 };
export function warp(b: Board, A: Vec, rA: number, C: Vec, deg: number, piece = "portal") {
  const from = new Frame(A, deg),
    to = new Frame(C, deg);
  const mouth = from.at(rA - PORTAL.in),
    exit = to.at(-PORTAL.out);
  b.portals.push({ a: mouth, b: exit, oneWay: true, hue: b.portals.length });
  b.land(capsule(A, mouth, 1.9, 1.9), false, "pad");
  b.land(capsule(exit, C, 1.9, 1.9), false, "pad");
  b.take(mouth, 1.3);
  b.take(exit, 1.3);
  b.leg(A, mouth, piece);
  b.leg(exit, C, piece, "portal");
}

export function ring(c: Vec, r: number, n = 20) {
  const out: Vec[] = [];
  for (let k = 0; k < n; k++) {
    const fr = new Frame(c, (k * 360) / n);
    out.push(fr.at(r));
  }
  return out;
}

export function trees(b: Board, fr: Frame, f0: number, f1: number, hw: number, n: number) {
  for (let k = 0, put = 0; k < n * 14 && put < n; k++) {
    const r = b.rand.R(0.55, 1.05);
    const p = fr.at(b.rand.R(f0, f1), b.rand.R(-hw, hw));
    if (!b.offLine(p, r + 0.15)) continue;
    if (b.props.some((o) => hyp(o.at.x - p.x, o.at.y - p.y) < o.r + r + 2 * BALL_R + 0.35)) continue;
    if (b.busy(p, r + 0.3) || b.on(p) < r * 0.4) continue;
    b.props.push({ kind: b.biome.tree, at: p, r, h: 5, solid: true, seed: Math.floor(b.rand.R(1, 9999)) });
    b.take(p, r + 0.2);
    put++;
  }
}

export const ROOMS: Record<string, (b: Board, pad: { c: Vec; r: number }) => boolean> = {
  bumpers(b, { c, r }) {
    let n = 0;
    for (let k = 0; k < 24 && n < 4; k++) {
      const fr = new Frame(c, b.rand.R(0, 360));
      const p = fr.at(b.rand.R(0, r * 0.85)),
        s = b.rand.R(0.55, 0.95);
      if (!b.fits(p, s, 0.35) || b.bumpers.some((o) => hyp(o.at.x - p.x, o.at.y - p.y) < o.r + s + 1.1)) continue;
      b.bumpers.push({ at: p, r: s, kick: 5 + b.fierce });
      b.take(p, s + 0.2);
      n++;
    }
    return n > 0;
  },
  hill: (b, pad) => mound(b, pad, 1),
  dip: (b, pad) => mound(b, pad, -1),
  sand(b, { c, r }) {
    return patch(b, c, r, b.rand.R(1.2, 2.1), b.biome.soft);
  },
  puddle(b, { c, r }) {
    return patch(b, c, r, b.rand.R(1, 1.8), b.biome.off === "oob" ? "water" : b.biome.key === "server" ? "coolant" : b.biome.off);
  },
  goo(b, { c, r }) {
    return patch(b, c, r, b.rand.R(1.2, 2.2), "poison");
  },
  trees(b, { c, r }) {
    const n = b.props.length;
    trees(b, new Frame(c, 0), -r, r, r, 3);
    return b.props.length > n;
  },
  mines(b, { c, r }) {
    let n = 0;
    for (let k = 0; k < 20 && n < 3; k++) {
      const p = new Frame(c, b.rand.R(0, 360)).at(b.rand.R(1, r));
      if (!b.fits(p, 0.8)) continue;
      b.mines.push(p);
      b.take(p, 0.9);
      n++;
    }
    return n > 0;
  },
  planet(b, { c, r }) {
    for (let k = 0; k < 30; k++) {
      const p = new Frame(c, b.rand.R(0, 360)).at(r * b.rand.R(0.5, 1.6)),
        core = b.rand.R(0.9, 1.6),
        pull = core * 2.6;
      if (!b.offLine(p, pull) || b.busy(p, pull)) continue;
      b.wild.planets.push({ at: p, r: pull, core, pull: 15 });
      b.props.push({ kind: "asteroid", at: p, r: core, h: 5, solid: true, seed: Math.floor(b.rand.R(1, 9999)) });
      b.take(p, pull);
      return true;
    }
    return false;
  },
  disc(b, { c, r }) {
    for (let k = 0; k < 24; k++) {
      const p = new Frame(c, b.rand.R(0, 360)).at(b.rand.R(0, r * 0.7)),
        s = b.rand.R(1.5, 2.3);
      if (!b.fits(p, s, 0.5)) continue;
      b.cuts.push(disk(p, s));
      b.wild.platforms.push({ kind: "disc", at: p, r: s + 0.1, omega: (b.rand.pick([-1, 1]) * Math.PI * 2) / ticks(b.rand.R(2.5, 5)) });
      b.take(p, s + 0.3);
      return true;
    }
    return false;
  },
  boost(b, { c, r }) {
    for (let k = 0; k < 20; k++) {
      const p = new Frame(c, b.rand.R(0, 360)).at(b.rand.R(0.5, r * 0.8));
      if (!b.fits(p, 1.1)) continue;
      const fr = new Frame(p, Math.round(b.rand.R(0, 360) / 45) * 45);
      b.zones.push({ kind: "boost", poly: fr.rect(-0.9, 0.9, -0.9, 0.9), dir: fr.f, strength: 60 });
      b.take(p, 1.3);
      return true;
    }
    return false;
  },
};

export function patch(b: Board, c: Vec, r: number, size: number, kind: Ground) {
  const s = size * b.scale;
  for (let k = 0; k < 24; k++) {
    const p = new Frame(c, b.rand.R(0, 360)).at(b.rand.R(0, r));
    if (!b.fits(p, s, kind === "sand" || kind === "powder" ? 0.1 : 0.6)) continue;
    const seed = b.rand.R(0, 9);
    b.zones.push({
      kind,
      poly: ring(p, s, 22).map((q, i) => {
        const k2 = 0.86 + 0.14 * Math.abs(((i * 0.37 + seed) % 2) - 1);
        return v(p.x + (q.x - p.x) * k2, p.y + (q.y - p.y) * k2);
      }),
    });
    b.take(p, s);
    return true;
  }
  return false;
}
function mound(b: Board, { c, r }: { c: Vec; r: number }, up: number) {
  for (let k = 0; k < 24; k++) {
    const p = new Frame(c, b.rand.R(0, 360)).at(b.rand.R(0, r * 0.7)),
      s = b.rand.R(1.6, 2.8) * b.scale;
    if (!b.fits(p, s, 0.3)) continue;
    b.zones.push({ kind: "mound", center: p, radius: s, strength: up * b.rand.R(5, 9), poly: ring(p, s, 24) });
    b.take(p, s);
    return true;
  }
  return false;
}
