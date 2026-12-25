import { compile, v, type Course } from "../engine";
import { hyp } from "../dmath";
import type { Leg } from "../wild";
import { certify, checkLine, openShare, type Proof } from "./certify";
import { draft, type Plan } from "./compose";
import { craze, type Craze } from "./craze";
import { leaks } from "./leaks";
import type { Proven } from "./skips";

export type Wildest = {
  course: Course;
  legs: Leg[];
  proof: Proof;
  craze: Craze;
  skips: Proven[];
  pieces: string[];
  tried: number;
  refused: string[];
  worstLoss: number;
};
const MOST_OUT = 0.45;

export function fromCheckpoints(c: Course, legs: Leg[]): { why: string } | { worstLoss: number } {
  const w = compile(c);
  const strokes = (a: number, b: number) => legs.slice(a, b).filter((g) => g.kind === "roll").length;
  let last = 0,
    worstLoss = 0;
  for (const k of c.checkpoints ?? []) {
    const at = legs.findIndex((g, i) => i > 0 && g.kind === "roll" && hyp(g.from.x - k.x, g.from.y - k.y) < 1e-6);
    if (at < 0) return { why: "a checkpoint off the line" };
    const p = certify(c, legs, at, w, v(0, 0), 997);
    if (typeof p === "string") return { why: `from a checkpoint: ${p}` };
    const crawl = c.wild?.light ? certify(c, legs, at, w, v(0, 0), 997, true) : p;
    if (typeof crawl === "string") return { why: `on a slow light: ${crawl}` };
    worstLoss = Math.max(worstLoss, strokes(last, at));
    last = at;
  }
  return { worstLoss: Math.max(worstLoss, strokes(last, legs.length)) };
}

export function makeWild(seed: number, biome: string, plan: Plan, tries: number, enough = tries): Wildest | null {
  let kept: Wildest[] = [];
  const refused: string[] = [];
  const bestWithoutLeaks = () => {
    const found = [...kept].sort((a, b) => b.craze.score - a.craze.score).find((h) => !leaks(h.course, h.legs));
    if (!found) refused.push(...kept.map(() => "one shot skips most of it"));
    kept = [];
    return found && { ...found, tried: tries };
  };
  for (let k = 0; k < tries; k++) {
    const d = draft(seed * 1000 + k, biome, plan, 1);
    if (!d) {
      refused.push("no route");
      continue;
    }
    const { course, legs, skips, pieces } = d;
    const why = checkLine(course, legs);
    const proof = why ?? certify(course, legs);
    if (typeof proof === "string") {
      refused.push(proof);
      continue;
    }
    const back = fromCheckpoints(course, legs);
    if ("why" in back) {
      refused.push(back.why);
      continue;
    }
    const w = compile(course);
    const rolls = legs.flatMap((g, i) => (g.kind === "roll" ? [{ g, riding: legs[i - 1]?.kind === "ride" }] : []));
    const stations = proof.shots
      .map((s, i) => ({ at: i ? proof.rests[i - 1] : course.tee, a: s.a, p: s.p, tick: s.tick }))
      .filter((_, i) => !rolls[i].riding);
    const k2 = craze(
      course,
      stations,
      rolls.map(({ g }) => openShare(w, g.from, g.to)),
      skips,
      w,
    );
    if (k2.out > MOST_OUT) {
      refused.push("too cruel");
      continue;
    }
    kept.push({ course, legs, proof, craze: k2, skips, pieces, tried: 0, refused, worstLoss: back.worstLoss });
    if (kept.length < enough) continue;
    const found = bestWithoutLeaks();
    if (found) return found;
  }
  return bestWithoutLeaks() ?? null;
}
