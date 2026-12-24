import { compile, v, type Course, type Power, type Vec } from "../engine";
import { datan2, dcos, dsin, hyp } from "../dmath";
import { advance, applyCmd, KIT, newWorld } from "../world";
import type { Leg } from "./board";

export type Skip = { item: Power | "portal"; from: Vec; to: Vec; rA: number; rB: number; leaves: number; lands: number; mouth?: Vec };
export type Proven = Skip & { a: number; p: number; saved: number; share: number };

const ME = "me";
const FAN = [0, 1.2, -1.2, 2.6, -2.6].map((d) => (d * Math.PI) / 180);
const POWERS = Array.from({ length: 20 }, (_, i) => 0.14 + i * 0.045);

function works(c: Course, w: ReturnType<typeof compile>, s: Skip, a: number, p: number) {
  const here = { ...c, tee: s.from, tees: [], checkpoints: [] };
  const world = newWorld(here, { rules: { ...KIT } });
  applyCmd(world, here, { tick: 0, by: ME, seq: 0, kind: "join", bag: s.item === "portal" ? [] : [s.item] }, w);
  const L = hyp(s.to.x - s.from.x, s.to.y - s.from.y);
  const f = v(dcos(a), dsin(a));
  if (s.item === "freeze") {
    const mid = s.rA + (L - s.rA - s.rB) / 2;
    applyCmd(world, here, { tick: 0, by: ME, seq: 1, kind: "fire", i: 0, x: s.from.x + f.x * mid, y: s.from.y + f.y * mid }, w);
  } else if (s.item !== "jump" && s.item !== "portal") applyCmd(world, here, { tick: 0, by: ME, seq: 1, kind: "use", i: 0 }, w);
  applyCmd(world, here, { tick: 0, by: ME, seq: 2, kind: "shot", a, p }, w);
  let hop = s.item !== "jump";
  for (let k = 0; k < 900; k++) {
    advance(world, w, world.tick + (hop ? 24 : 3), []);
    const b = world.balls[0];
    if (!b || b.mode === "sunk") return true;
    if (b.strokes !== 1 || b.mode === "out") return false;
    if (!hop && hyp(b.x - s.from.x, b.y - s.from.y) > s.rA - 0.7) {
      applyCmd(world, here, { tick: world.tick, by: ME, seq: 3, kind: "use", i: 0 }, w);
      hop = true;
    }
    if (b.mode === "aim") return hyp(b.x - s.to.x, b.y - s.to.y) < s.rB;
  }
  return false;
}

export function proveSkips(c: Course, legs: Leg[], skips: Skip[], w = compile(c)): Proven[] {
  const run = (from: number, to: number) => legs.slice(from, to).reduce((a, g) => a + hyp(g.to.x - g.from.x, g.to.y - g.from.y), 0);
  const all = run(0, legs.length);
  return skips.flatMap((s) => {
    const aim = s.mouth ?? s.to;
    const straight = datan2(aim.y - s.from.y, aim.x - s.from.x);
    for (const d of FAN)
      for (const p of POWERS)
        if (works(c, w, s, straight + d, p)) {
          const saved = legs.slice(s.leaves, s.lands).filter((g) => g.kind === "roll").length - 1;
          return saved > 0 ? [{ ...s, a: straight + d, p, saved, share: run(s.leaves, s.lands) / all }] : [];
        }
    return [];
  });
}
