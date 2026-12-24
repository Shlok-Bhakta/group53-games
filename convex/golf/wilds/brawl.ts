import { compile, DT, POWERS, rng, TARGETED, type Course, type Power, type Vec, type World } from "../engine";
import { datan2, dcos, dlog, DTWO_PI, hyp } from "../dmath";
import { advance, applyCmd, fingerprint, KIT, newWorld, pack, quiet, TPS, unpack, type Ball, type WorldState } from "../world";
import { stranded } from "../live";
import { carried } from "../wild";
import type { Leg } from "./board";
import { aimLeg, certify } from "./certify";

export type Brawl = {
  shots: number;
  hits: number;
  finished: number;
  players: number;
  strokes: number;
  attacked: number;
  worst: number;
  drops: number;
  faults: string[];
  seen: Record<string, number>;
};
const HURTS = new Set(["pop", "shove", "robbed", "slime", "reflect", "chill", "roar", "hitch"]);
const HANDS = { angle: 0.012, power: 0.015 };
const NEAR = 2.4;
const putt = (d: number) => Math.min(1, Math.sqrt(d * 9.5 + d * d * 0.06) / 32);
const LN = (r: () => number) => Math.sqrt(-2 * dlog(1 - r() * 0.999999)) * dcos(DTWO_PI * r());
const far = (a: Vec, b: Vec) => hyp(a.x - b.x, a.y - b.y);

function stepOff(s: WorldState, w: World, legs: Leg[], rolls: number[], b: Ball) {
  const wild = w.course.wild!,
    docks = rolls.flatMap((i) =>
      legs[i - 1]?.kind === "ride" ? [legs[i].to] : legs[i + 1]?.kind === "ride" ? [legs[i].from] : [legs[i].from, legs[i].to],
    );
  let best = { d: 1e9, tick: 0, a: 0, p: 0 };
  for (let T = s.tick + 1; T < s.tick + 30 * TPS; T += TPS / 8) {
    const at = carried(wild, b.ride!, T * DT);
    for (const k of docks) {
      const d = far(at, k);
      if (d < best.d) best = { d, tick: T, a: datan2(k.y - at.y, k.x - at.x), p: putt(d) };
    }
  }
  return best.d < 14 ? best : null;
}

function planShot(s: WorldState, w: World, legs: Leg[], b: Ball, first: number) {
  const rolls = legs.flatMap((g, i) => (g.kind === "roll" && i >= first ? [i] : []));
  if (b.ride) {
    for (const i of rolls) {
      if (legs[i - 1]?.kind !== "ride") continue;
      const shot = aimLeg(s, w, legs, i, b);
      if (typeof shot !== "string") return shot;
    }
    return stepOff(s, w, legs, rolls, b);
  }
  const near = rolls.sort((i, j) => far(legs[i].from, b) - far(legs[j].from, b))[0];
  if (near === undefined || far(legs[near].from, b) > NEAR) return near === undefined ? null : legs[near].from;
  const shot = aimLeg(s, w, legs, near, b);
  return typeof shot === "string" ? legs[near].from : shot;
}

const mostly = (s: WorldState, b: Ball, at: Vec) =>
  s.balls.filter((o) => o !== b && o.mode === "aim").sort((x, y) => far(x, at) - far(y, at))[0];

export function brawl(
  c: Course,
  legs: Leg[],
  seed: number,
  opts: { players?: number; turns?: number; items?: Power[]; attack?: number } = {},
): Brawl {
  const w = compile(c),
    r = rng(seed * 7919 + 13),
    n = opts.players ?? 4,
    items = opts.items ?? POWERS,
    attack = opts.attack ?? 0.6;
  const s = newWorld(c, { seed, rules: { ...KIT } });
  const ids = Array.from({ length: n }, (_, i) => `p${i}`);
  const seq = new Map(ids.map((id) => [id, 1]));
  const send = (by: string, x: Partial<Parameters<typeof applyCmd>[2]> & { kind: "shot" | "use" | "fire" | "drop" | "join" }) => {
    seq.set(by, seq.get(by)! + 1);
    applyCmd(s, c, { tick: s.tick, by, seq: seq.get(by)!, ...x }, w);
  };
  for (const id of ids) send(id, { kind: "join" });
  const line = legs.filter((g) => g.kind === "roll").length;
  const out: Brawl = { shots: 0, hits: 0, finished: 0, players: n, strokes: 0, attacked: 0, worst: 0, drops: 0, faults: [], seen: {} };
  const stuck = new Map<string, number>(),
    hurt = new Map<string, number>();
  const tally = () => {
    for (const e of s.events) {
      out.seen[e.ev.type] = (out.seen[e.ev.type] ?? 0) + 1;
      if (HURTS.has(e.ev.type) && e.id) {
        out.hits++;
        if (e.ev.type === "pop" || e.ev.type === "shove") hurt.set(e.id, (hurt.get(e.id) ?? 0) + 1);
      }
    }
    s.events.length = 0;
  };
  const rest = () => {
    for (let k = 0; k < 60 * 6; k++) {
      advance(s, w, s.tick + TPS / 6, []);
      tally();
      if (s.balls.every((b) => b.mode === "aim") && quiet(s, c)) return;
      if (k > 90 && s.balls.every((b) => b.mode === "aim")) return;
    }
    out.faults.push(
      `a ball never stopped: ${s.balls
        .filter((b) => b.mode !== "aim")
        .map((b) => `${b.id} ${b.mode}`)
        .join()}`,
    );
  };
  const most = opts.turns ?? line * n * 3;
  for (let turn = 0; turn < most && s.balls.length; turn++) {
    const who = ids[turn % n];
    let b = s.balls.find((o) => o.id === who);
    if (!b || b.mode !== "aim") continue;
    if (b.bag.length < 2 && r() < 0.7) b.bag.push(items[Math.floor(r() * items.length)]);
    const pad = c.checkpoints?.[b.cp ?? -1];
    const first = pad
      ? Math.max(
          0,
          legs.findIndex((g) => g.kind === "roll" && far(g.from, pad) < 1.2),
        )
      : 0;
    if (b.bag.length && r() < attack) {
      const i = Math.floor(r() * b.bag.length),
        item = b.bag[i];
      const prey = mostly(s, b, b);
      const near = prey ?? { x: b.x + 5, y: b.y };
      if (!TARGETED.includes(item) || item === "teleport") send(who, { kind: "use", i });
      else send(who, { kind: "fire", i, x: near.x + (r() - 0.5) * 2, y: near.y + (r() - 0.5) * 2 });
      if (item === "laser") rest();
      b = s.balls.find((o) => o.id === who);
      if (!b || b.mode !== "aim") continue;
    }
    const plan = planShot(s, w, legs, b, first);
    const go = plan && "tick" in plan ? plan : null;
    if (go) {
      advance(s, w, go.tick, []);
      if (b.mode !== "aim") {
        rest();
        continue;
      }
    }
    if (go) {
      send(who, { kind: "shot", a: go.a + LN(r) * HANDS.angle, p: Math.min(1, go.p * (1 + LN(r) * HANDS.power)) });
      stuck.set(who, 0);
    } else if ((!plan || (stuck.get(who) ?? 0) >= 1) && far(b, b.home!) > 0.5) {
      send(who, { kind: "drop" });
      out.drops++;
      stuck.set(who, 0);
    } else if (plan && !("tick" in plan) && far(plan, b) > 0.4) {
      const d = far(plan, b);
      send(who, { kind: "shot", a: datan2(plan.y - b.y, plan.x - b.x), p: putt(d) });
      stuck.set(who, (stuck.get(who) ?? 0) + 1);
    } else {
      advance(s, w, s.tick + TPS, []);
      stuck.set(who, (stuck.get(who) ?? 0) + 1);
      tally();
      continue;
    }
    out.shots++;
    if (r() < 0.25) {
      const twin = unpack(JSON.parse(JSON.stringify(pack(s))));
      const to = s.tick + 700;
      advance(s, w, to, []);
      while (twin.tick < to) advance(twin, w, Math.min(to, twin.tick + 53), []);
      if (fingerprint(twin) !== fingerprint(s)) out.faults.push(`desync at ${s.tick}, turn ${turn}`);
      tally();
    }
    rest();
    for (const o of s.balls) {
      if (![o.x, o.y, o.vx, o.vy, o.z].every(Number.isFinite)) out.faults.push(`${o.id} is nowhere`);
      if (o.mode === "aim" && stranded(w, o)) out.faults.push(`${o.id} sits on nothing at ${o.x.toFixed(1)},${o.y.toFixed(1)}`);
    }
  }
  for (const d of s.done ?? []) {
    out.finished++;
    out.strokes += d.strokes;
    const over = d.strokes - line - 4;
    out.worst = Math.max(out.worst, over);
  }
  out.attacked = [...hurt.values()].reduce((a, k) => a + k, 0);
  return out;
}

export function winnableAfter(c: Course, legs: Leg[], broken: "bumpers" | "props" | "movers" | "traffic"): boolean {
  const lighter: Course = {
    ...c,
    bumpers: broken === "bumpers" ? [] : c.bumpers,
    props: broken === "props" ? [] : c.props,
    movers: broken === "movers" ? [] : c.movers,
    wild: c.wild && { ...c.wild, traffic: broken === "traffic" ? [] : c.wild.traffic },
  };
  return typeof certify(lighter, legs) !== "string";
}
