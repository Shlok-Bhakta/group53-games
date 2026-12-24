import { DT, type Course, type Vec, type World } from "../engine";
import { datan2, hyp } from "../dmath";
import { TPS, type Ball, type WorldState } from "../world";
import { carried, type Leg } from "../wild";
import { aimLeg } from "./certify";

const NEAR = 2.4;
const LEAVE_WITHIN = 14;
const far = (a: Vec, b: Vec) => hyp(a.x - b.x, a.y - b.y);
export const putt = (d: number) => Math.min(1, Math.sqrt(d * 9.5 + d * d * 0.06) / 32);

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
  return best.d < LEAVE_WITHIN ? best : null;
}

export function planShot(s: WorldState, w: World, legs: Leg[], b: Ball, first: number) {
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

export function firstLeg(c: Course, legs: Leg[], b: Ball) {
  const pad = c.checkpoints?.[b.cp ?? -1];
  if (!pad) return 0;
  return Math.max(
    0,
    legs.findIndex((g) => g.kind === "roll" && far(g.from, pad) < 1.2),
  );
}

export function caddieShot(s: WorldState, w: World, b: Ball): { tick: number; a: number; p: number } | null {
  const legs = w.course.line;
  if (!legs) return null;
  const plan = planShot(s, w, legs, b, firstLeg(w.course, legs, b));
  if (!plan) return null;
  if ("tick" in plan) return plan;
  const d = far(plan, b);
  return d > 0.4 ? { tick: s.tick, a: datan2(plan.y - b.y, plan.x - b.x), p: putt(d) } : null;
}
