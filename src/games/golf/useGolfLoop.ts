import { useEffect, useRef, type Dispatch, type RefObject, type SetStateAction } from "react";
import { toast } from "sonner";
import {
  activeWind,
  BALL_R,
  canShoot,
  dartPath,
  groundUnder,
  newSim,
  tierOf,
  usable,
  type Course,
  type Power,
} from "../../../convex/golf/engine";
import type { worldOf } from "../../../convex/golf/holes";
import { scaleOf, surgePips } from "../../../convex/golf/live";
import { surging } from "../../../convex/golf/wild";
import {
  advance,
  afterPhase,
  newWorld,
  quiet,
  TPS,
  unpack,
  withPending,
  type Ball,
  type Cmd,
  type Packed,
  type WorldState,
} from "../../../convex/golf/world";
import { SEAT_COLORS } from "@/games/seats";
import * as sound from "./audio";
import { FX, LAST_BALL_COLOR, PALETTE, RARITY_COLORS, TOYS } from "./palette";
import { itemOf } from "./items";
import { allCups, drawFrame, forgetSheets, refreshTheme, type Camera, type Frame, type Fx, type Juice, type Other } from "./toy";
import type { Hud } from "./Hud";
import type { GolfNet } from "./useGolfNet";
import type { HoleInfo, Round } from "./GolfWorld";
import { RISE } from "./terrain";
import { followBall, stepRig, wayOn, type Rig } from "./view3d";
import type { GolfScene } from "./scene3d";

const BALL_COLORS = [
  SEAT_COLORS.yellow,
  SEAT_COLORS.blue,
  SEAT_COLORS.pink,
  SEAT_COLORS.orange,
  SEAT_COLORS.purple,
  SEAT_COLORS.teal,
  SEAT_COLORS.red,
  LAST_BALL_COLOR,
];
const colorOf = (b: Ball) => BALL_COLORS[b.color % BALL_COLORS.length];
const EASE_S = 0.14;
const EASE_FAR_S = 0.28;
const FAR = 4;
const SLOW_MS = 1200;
const CALM_FRAME_MS = 1000 / 30 - 2;
const CALM_AFTER_S = 2;
const CAMERA_STILL_PX = 0.05;
export type History = { start: Packed; cmds: Cmd[] };
const ACTS = new Set<Cmd["kind"]>(["shot", "use", "fire", "hop", "brake", "reset", "end", "drop"]);
const SCALED = new Set<Power>(["laser", "freeze", "honey"]);
const LEAD = Math.round(TPS * 0.6);
type Replay = { s: WorldState; cmds: Cmd[]; acts: Cmd[]; k: number; t: number; by: string | null; endAt: number | null; trail: Vec[] };

function statusOf(b: Ball) {
  if (b.t < b.frozenUntil) return "Frozen";
  if (b.chill) return b.kit === 1 ? "Iced: 1/5 carry" : "Iced: half carry";
  if (b.slimed) return "Slimed: half carry";
  if (b.adrift) return "Drifting";
  if (b.t < b.stunUntil) return "Stunned";
  if (b.rattled) return "Rattled";
  if (b.t < b.blindUntil) return "Blinded";
  if (b.t < b.shieldUntil) return "Shielded";
  if (b.spared) return "Safe to next flag";
  if (b.t < b.coffeeUntil) return "Caffeinated";
  return null;
}
function lavaIn(s: WorldState) {
  if (!s.live?.surge) return null;
  const { lit, of } = surgePips(s);
  return surging(s.live, s.tick / TPS) ? 0 : Math.max(1, of - lit);
}
const animated = ({ movers, wild }: Course) =>
  movers.length > 0 || (!!wild && (wild.platforms.length > 0 || wild.traffic.length > 0 || wild.tides.length > 0));
type Vec = { x: number; y: number };

export type Box = {
  w: number;
  h: number;
  fit: number;
  play: number;
  top: number;
  bottom: number;
  left: number;
  right: number;
  panned: boolean;
  big: boolean;
};
export type Aim = { angle: number; power: number; line: Vec[]; from?: Vec; to?: Vec };
export type Target = { i: number; kind: Power };
type Scene = {
  cv: RefObject<HTMLCanvasElement | null>;
  cam: RefObject<Camera>;
  box: RefObject<Box>;
  overview: RefObject<boolean>;
  aim: RefObject<Aim | null>;
  blind: RefObject<HTMLDivElement | null>;
  target: RefObject<Target | null>;
  targetAt: RefObject<Vec | null>;
  rig: RefObject<Rig>;
  deep: RefObject<GolfScene | null>;
};

type LoopProps = {
  course: Course;
  world: ReturnType<typeof worldOf>;
  hole: HoleInfo | undefined;
  round: RefObject<Round | undefined>;
  net: GolfNet;
  history: RefObject<History | null | undefined>;
  scene: Scene;
  setHud: Dispatch<SetStateAction<Hud>>;
  onSunk: (strokes: number) => void;
};

export function useGolfLoop(props: LoopProps) {
  const latest = useRef(props);
  latest.current = props;
  const { clock } = props.net;
  const fx = useRef<Fx[]>([]);
  const hits = useRef(new Map<number, number>());
  const juice = useRef<Juice>({ start: 0, spawn: 0.3, impact: null });
  const shake = useRef({ t: -9, power: 0, a: 0 });
  const trail = useRef<Vec[]>([]);
  const flagOut = useRef(new Map<number, number>());
  const lastDrawn = useRef<Vec | null>(null);

  useEffect(() => {
    const { course: COURSE, world: WORLD, hole, round, net: g, scene, history, setHud, onSunk } = latest.current;
    const { net, meRef, namesRef, worldIdRef, joinRef, fromRef, sendRef } = g;
    const { cv, cam, box, overview: overviewRef, aim, blind, target: targetRef, targetAt, rig, deep } = scene;
    const ctx = cv.current!.getContext("2d")!;
    refreshTheme();
    let raf = 0;
    let last = performance.now();
    let t = 0;
    let lastHud = "";
    let lastKnock = 0;
    let stoppedAt = -9;
    let wasRolling = false;
    let lastJoin = performance.now();
    let rp: Replay | null = null;
    let rpFor = "";
    let resumedAt = performance.now();
    let lastSeen = 0;
    let busyAt = 0;
    let drawnAt = 0;
    let draws = 0;
    let shown = { x: 0, y: 0, s: 0, ox: 0, oy: 0, w: 0, h: 0 };
    const smoked = new Map<string, number>();
    const n = net.current;

    const positions = (s: WorldState) => new Map(s.balls.map((b) => [b.id, { x: b.x, y: b.y }]));
    const myBall = (s: WorldState) => s.balls.find((b) => b.id === meRef.current);
    const ballColor = (b: Ball) => round.current?.colorOf(b.id) ?? colorOf(b);
    const focusOf = (s: WorldState, mine: Ball | undefined) => {
      const r = round.current;
      if (r?.turns && r.turn) return s.balls.find((b) => b.id === r.turn) ?? mine ?? s.balls[0];
      return mine ?? s.balls.find((b) => b.mode === "roll") ?? s.balls[0];
    };
    let placeholder: Ball | null = null;
    const watching = (s: WorldState): Ball => {
      if (!placeholder)
        placeholder = Object.assign(newSim(COURSE), {
          id: "",
          holes: 0,
          color: 0,
          startBag: [],
          carry: null,
          mode: "sunk" as const,
          modeT: 99,
        }) as Ball;
      Object.assign(placeholder, {
        boxes: s.boxes,
        gone: s.gone,
        mines: s.mines,
        strikes: s.strikes,
        patches: s.patches,
        live: s.live,
        t: s.tick / TPS,
        x: COURSE.cup.x,
        y: COURSE.cup.y,
        modeT: 99,
      });
      return placeholder;
    };

    const targetShape = (kind: Power, me: Ball, at: Vec | null) => {
      const shape = itemOf(kind, me.kit ?? 0).aim!;
      const far = me.kit ? scaleOf(COURSE) : 1;
      const aimAt = {
        ...shape,
        ...(shape.range ? { range: shape.range * far } : {}),
        ...(shape.r ? { r: SCALED.has(kind) ? shape.r * far : shape.r } : {}),
      };
      if (aimAt.kind !== "dart" || !at) return { ...aimAt, at };
      const d = Math.hypot(at.x - me.x, at.y - me.y) || 1;
      return { ...aimAt, at, path: dartPath(WORLD, me, { x: (at.x - me.x) / d, y: (at.y - me.y) / d }, aimAt.range ?? 14) };
    };

    const play = (s: WorldState, how: "fresh" | "rebuilt" | "arrived") => {
      const fresh = how === "fresh";
      const mine = myBall(s);
      for (const { tick, id, ev, strokes } of s.events) {
        const key = `${tick}:${id}:${ev.type}:${Math.round(ev.x * 10)}:${Math.round(ev.y * 10)}`;
        if (n.seen.has(key)) continue;
        n.seen.set(key, tick);
        const isMe = id === meRef.current;
        if (how === "arrived" || (!fresh && tick < s.tick - TPS / 2 && !(isMe && ev.type === "sink"))) continue;
        const near = Math.hypot(ev.x - cam.current.x, ev.y - cam.current.y) < 30;
        const seed = (tick * 31 + ev.x * 7) | 0;
        const now = performance.now();
        switch (ev.type) {
          case "hit": {
            if (isMe) trail.current = [];
            if (s.balls.find((b) => b.id === id)?.shot === "rocket") {
              if (near) sound.rocket();
              fx.current.push(
                { kind: "boom", x: ev.x, y: ev.y, t, seed },
                { kind: "ring", x: ev.x, y: ev.y, t, seed, big: 1.4, color: FX.rocket },
                { kind: "spark", x: ev.x, y: ev.y, t, seed, color: FX.rocket },
              );
              if (isMe) shake.current = { t, power: 0.22, a: seed };
            } else if (near) sound.putt(ev.power);
            fx.current.push({ kind: "puff", x: ev.x, y: ev.y, t, seed });
            break;
          }
          case "bounce":
          case "clack":
            if (near && now - lastKnock > 60) sound.knock(ev.type === "clack" ? Math.max(0.5, ev.power) : ev.power);
            lastKnock = now;
            if (isMe && mine) juice.current.impact = { t, n: Math.atan2(mine.vy, mine.vx), power: ev.power };
            if (ev.power > 0.15 || ev.type === "clack") fx.current.push({ kind: "ring", x: ev.x, y: ev.y, t, seed });
            break;
          case "bump": {
            if (near && now - lastKnock > 50) sound.bump();
            lastKnock = now;
            const i = COURSE.bumpers.findIndex((b) => Math.hypot(b.at.x - ev.x, b.at.y - ev.y) < 0.01);
            if (i >= 0) hits.current.set(i, t);
            if (isMe && mine) {
              juice.current.impact = { t, n: Math.atan2(mine.vy, mine.vx), power: 0.5 };
              shake.current = { t, power: 0.12, a: Math.atan2(mine.vy, mine.vx) };
            }
            break;
          }
          case "splash":
            if (near) sound.drop();
            if (isMe && mine) juice.current.outV = { x: mine.vx, y: mine.vy };
            fx.current.push({ kind: "ring", x: ev.x, y: ev.y, t, seed, color: PALETTE.foam });
            break;
          case "sink": {
            if (near) sound.plunk();
            fx.current.push(
              { kind: "ring", x: ev.x, y: ev.y, t, seed },
              { kind: "ring", x: ev.x, y: ev.y, t: t + 0.12, seed },
              { kind: "confetti", x: ev.x, y: ev.y - 1, t: t + 0.15, seed },
            );
            const ci = allCups(COURSE).findIndex((k) => Math.hypot(k.x - ev.x, k.y - ev.y) < 0.01);
            if (ci >= 0 && !isMe) flagOut.current.set(ci, t);
            if (!isMe)
              toast(`${namesRef.current.get(id) ?? "Someone"} sank one${strokes !== undefined && round.current ? `, ${strokes}` : ""}`);
            else if ((hole || round.current) && strokes !== undefined) setTimeout(() => onSunk(strokes), 1100);
            break;
          }
          case "spawn":
            if (isMe) {
              juice.current.spawn = t;
              juice.current.flag = undefined;
              juice.current.flags = undefined;
            }
            break;
          case "box": {
            const tier = tierOf(ev.item, mine?.kit);
            const color = mine?.era === 2 ? RARITY_COLORS[tier] : undefined;
            if (isMe) sound.pickup();
            if (isMe && color && tier === 3) sound.legendary();
            fx.current.push({ kind: "boxpop", x: ev.x, y: ev.y, t, seed, color }, { kind: "spark", x: ev.x, y: ev.y, t, seed, color });
            if (color && tier >= 2) fx.current.push({ kind: "ring", x: ev.x, y: ev.y, t, seed, big: tier === 3 ? 2.6 : 1.6, color });
            if (isMe) fx.current.push({ kind: "label", x: ev.x, y: ev.y, t, seed, text: itemOf(ev.item, mine?.kit ?? 0).name, color });
            break;
          }
          case "reflect":
            if (near) sound.shieldUp();
            fx.current.push({ kind: "ring", x: ev.x, y: ev.y, t, seed, big: 1.4, color: PALETTE.shield });
            if (isMe) fx.current.push({ kind: "label", x: ev.x, y: ev.y, t, seed, text: "Bounced it back" });
            break;
          case "gust":
            if (near) sound.whoosh();
            break;
          case "place":
            if (near) sound.knock(0.5);
            fx.current.push({ kind: "puff", x: ev.x, y: ev.y, t, seed });
            break;
          case "shove":
            if (near) sound.knock(0.8);
            fx.current.push({ kind: "ring", x: ev.x, y: ev.y, t, seed });
            break;
          case "chill":
            if (near) sound.freeze();
            if (isMe) fx.current.push({ kind: "label", x: ev.x, y: ev.y, t, seed, text: "Iced" });
            break;
          case "steal":
            if (isMe) sound.pickup();
            fx.current.push({ kind: "spark", x: ev.x, y: ev.y, t, seed });
            if (isMe) fx.current.push({ kind: "label", x: ev.x, y: ev.y, t, seed, text: `Stole ${itemOf(ev.item, mine?.kit ?? 0).name}` });
            break;
          case "refund":
            if (isMe) fx.current.push({ kind: "label", x: ev.x, y: ev.y - 1.4, t, seed, text: "1 stroke back" });
            break;
          case "robbed":
            if (isMe) fx.current.push({ kind: "label", x: ev.x, y: ev.y, t, seed, text: `Lost ${itemOf(ev.item, mine?.kit ?? 0).name}` });
            break;
          case "launch":
            if (near) sound.whoosh();
            break;
          case "land":
            if (near) sound.land(ev.power);
            break;
          case "lip":
            if (near) sound.lip();
            break;
          case "boom":
            if (near) sound.blast(1);
            fx.current.push(
              { kind: "boom", x: ev.x, y: ev.y, t, seed, color: "big" },
              { kind: "ring", x: ev.x, y: ev.y, t, seed, big: 2.2 },
              { kind: "spark", x: ev.x, y: ev.y, t, seed },
            );
            if (near) shake.current = { t, power: 0.55, a: seed };
            break;
          case "mine":
          case "smash":
            if (near) sound.blast(ev.type === "mine" ? 0.8 : 0.5);
            fx.current.push(
              { kind: "boom", x: ev.x, y: ev.y, t, seed },
              { kind: "ring", x: ev.x, y: ev.y, t, seed, big: 1.3 },
              { kind: "spark", x: ev.x, y: ev.y, t: t + 0.02, seed },
            );
            if (near) shake.current = { t, power: ev.type === "mine" ? 0.4 : 0.2, a: seed };
            break;
          case "rail":
            if (near) sound.whoosh();
            fx.current.push({ kind: "rail", x: ev.x, y: ev.y, x2: ev.x2, y2: ev.y2, t, seed });
            break;
          case "stop":
            if (isMe) sound.brake();
            break;
          case "missile":
            if (near) sound.whoosh();
            break;
          case "horn":
            if (near) sound.horn();
            fx.current.push({ kind: "horn", x: ev.x, y: ev.y, t, seed, big: 5 });
            break;
          case "flash":
            if (near) sound.camera();
            fx.current.push({ kind: "flash", x: ev.x, y: ev.y, t, seed, big: 9 });
            break;
          case "freeze":
            if (near) sound.freeze();
            fx.current.push(
              { kind: "frost", x: ev.x, y: ev.y, t, seed, big: 3.6 },
              { kind: "spark", x: ev.x, y: ev.y, t, seed, color: FX.freezeSpark },
            );
            break;
          case "honey":
            if (near) sound.honey();
            fx.current.push({ kind: "puff", x: ev.x, y: ev.y, t, seed, color: PALETTE.honey });
            break;
          case "shield":
            if (near) sound.shieldUp();
            fx.current.push({ kind: "ring", x: ev.x, y: ev.y, t, seed, color: PALETTE.shield });
            break;
          case "coffee":
            if (isMe) sound.coffee();
            break;
          case "bolt":
            if (near) {
              sound.thunder();
              shake.current = { t, power: 0.3, a: seed };
            }
            fx.current.push(
              { kind: "bolt", x: ev.x, y: ev.y, x2: ev.x + 0.6, y2: ev.y - 9, t, seed },
              { kind: "ring", x: ev.x, y: ev.y, t, seed, big: 1.2 },
            );
            break;
          case "tracer":
            if (near) sound.gun(ev.power > 0.7);
            fx.current.push({ kind: "tracer", x: ev.x, y: ev.y, x2: ev.x2, y2: ev.y2, t, seed, big: ev.power > 0.7 ? 1.6 : 1 });
            if (isMe && mine && ev.power > 0.7) shake.current = { t, power: 0.25, a: Math.atan2(ev.y - ev.y2, ev.x - ev.x2) };
            break;
          case "stun":
            fx.current.push({ kind: "spark", x: ev.x, y: ev.y, t, seed, color: PALETTE.stun });
            break;
          case "fizzle":
            if (near) sound.fizzle();
            fx.current.push({ kind: "puff", x: ev.x, y: ev.y, t, seed });
            break;
          case "warp":
            if (near) sound.warp();
            fx.current.push(
              { kind: "ring", x: ev.x, y: ev.y, t, seed, big: 1.6, color: TOYS.portals[0] },
              { kind: "spark", x: ev.x, y: ev.y, t, seed, color: TOYS.portals[0] },
            );
            break;
          case "slime":
            if (near) sound.honey();
            fx.current.push({ kind: "puff", x: ev.x, y: ev.y, t, seed, color: TOYS.slime });
            if (isMe) fx.current.push({ kind: "label", x: ev.x, y: ev.y, t, seed, text: "Slimed" });
            break;
          case "float":
            if (near) sound.whoosh();
            if (isMe) fx.current.push({ kind: "label", x: ev.x, y: ev.y, t, seed, text: "Drifting" });
            break;
          case "burst":
            if (near) sound.land(1);
            fx.current.push(
              { kind: "puff", x: ev.x, y: ev.y, t, seed, color: TOYS.powder },
              { kind: "ring", x: ev.x, y: ev.y, t, seed, big: 1.8, color: TOYS.powder },
              { kind: "spark", x: ev.x, y: ev.y, t, seed, color: TOYS.powder },
            );
            break;
          case "roar":
            if (near) sound.roar();
            fx.current.push({ kind: "horn", x: ev.x, y: ev.y, t, seed, big: 3 });
            break;
          case "light":
            sound.crossing();
            break;
          case "surge":
            sound.rumble();
            shake.current = { t, power: 0.35, a: seed };
            break;
          case "fuse":
            if (near) sound.fuse();
            fx.current.push({ kind: "spark", x: ev.x, y: ev.y, t, seed, color: TOYS.spark });
            break;
          case "hitch":
            if (near) sound.baa();
            if (isMe) fx.current.push({ kind: "label", x: ev.x, y: ev.y, t, seed, text: "Hitched a ride" });
            break;
          case "drop":
            if (isMe) fx.current.push({ kind: "label", x: ev.x, y: ev.y, t, seed, text: "Dropped" });
            break;
          case "pop":
            if (s.events.some((o) => o.id === id && o.tick === tick && o.ev.type === "drop")) {
              fx.current.push({ kind: "puff", x: ev.x, y: ev.y, t, seed });
              break;
            }
            if (near) sound.blast(1);
            fx.current.push(
              { kind: "boom", x: ev.x, y: ev.y, t, seed, color: "big" },
              { kind: "ring", x: ev.x, y: ev.y, t, seed, big: 1.8, color: FX.pop },
              { kind: "spark", x: ev.x, y: ev.y, t, seed, color: FX.pop },
            );
            if (near || isMe) shake.current = { t, power: isMe ? 0.6 : 0.4, a: seed };
            if (isMe) fx.current.push({ kind: "label", x: ev.x, y: ev.y, t, seed, text: "Blown up" });
            break;
          case "checkpoint":
            if (!isMe) break;
            sound.checkpoint();
            fx.current.push(
              { kind: "ring", x: ev.x, y: ev.y, t, seed, big: 2.4, color: FX.checkpointLit },
              { kind: "ring", x: ev.x, y: ev.y, t: t + 0.15, seed, big: 1.4, color: FX.checkpointLit },
              { kind: "spark", x: ev.x, y: ev.y - 1, t, seed, color: FX.checkpointLit },
              { kind: "confetti", x: ev.x, y: ev.y - 1, t: t + 0.1, seed },
              { kind: "label", x: ev.x, y: ev.y, t, seed, text: "Checkpoint" },
            );
            break;
        }
      }
      s.events.length = 0;
      for (const [k, tick] of n.seen) if (tick < s.tick - TPS * 3) n.seen.delete(k);
    };

    const endReplay = () => {
      rp = null;
      trail.current = [];
      n.state = null;
      if (n.base) n.dirty = true;
      round.current?.catchUp?.onDone();
    };

    const frame = (nowMs: number) => {
      raf = requestAnimationFrame(frame);
      if (nowMs - last > 1000) resumedAt = nowMs;
      const dt = Math.min(0.1, (nowMs - last) / 1000);
      last = nowMs;
      if (rig.current.building) return;
      t += dt;
      if (!clock.ready || n.startAt === 0) return;
      const tf = ((clock.now() - n.startAt) * TPS) / 1000;
      const cu = round.current?.catchUp;
      const cuKey = cu ? `${round.current!.number}:${cu.from}` : "";
      if (cu && rpFor !== cuKey) {
        const h = history.current;
        if (h === undefined) return;
        rpFor = cuKey;
        const acts = h ? h.cmds.filter((c) => c.tick >= cu.from && ACTS.has(c.kind)) : [];
        if (!h || acts.length === 0) {
          endReplay();
          return;
        }
        const s = unpack(h.start);
        advance(s, WORLD, Math.max(0, cu.from), h.cmds);
        s.events.length = 0;
        rp = { s, cmds: h.cmds, acts, k: 0, t: s.tick, by: null, endAt: null, trail: [] };
        n.prev = positions(s);
        cu.onStart();
      }
      if (!cu) rpFor = "";
      const latest = history.current;
      if (cu && rp && latest && latest.cmds !== rp.cmds) {
        const r = rp;
        r.cmds = latest.cmds;
        r.acts = r.cmds.filter((c) => c.tick >= cu.from && ACTS.has(c.kind));
        r.k = r.acts.findIndex((c) => c.tick >= r.s.tick);
        if (r.k < 0) r.k = r.acts.length;
        r.endAt = null;
      }
      if (!cu && rp) {
        rp = null;
        trail.current = [];
        n.state = null;
        if (n.base) n.dirty = true;
      }
      if (!rp && !n.dirty && !n.state) return;
      let s: WorldState;
      let frac: number;
      if (rp) {
        const r = rp;
        const live = Math.floor(tf);
        if (quiet(r.s, COURSE)) {
          const next = r.acts[r.k];
          if (!next || next.tick >= live) {
            r.endAt ??= nowMs;
            if (nowMs - r.endAt > 900) return endReplay();
          } else if (next.tick - LEAD > r.s.tick) {
            advance(r.s, WORLD, next.tick - LEAD, r.cmds);
            r.s.events.length = 0;
            r.t = r.s.tick;
            n.prev = positions(r.s);
          }
        } else if (r.s.tick >= live) return endReplay();
        r.t += dt * TPS;
        const to = Math.floor(r.t);
        if (to > r.s.tick) {
          if (to - 1 > r.s.tick) advance(r.s, WORLD, to - 1, r.cmds);
          n.prev = positions(r.s);
          advance(r.s, WORLD, to, r.cmds);
          play(r.s, "fresh");
        }
        while (r.k < r.acts.length && r.acts[r.k].tick < r.s.tick) {
          const c = r.acts[r.k++];
          if (c.kind === "shot") {
            r.by = c.by;
            r.trail = [];
            cu?.onShot(c.by);
          }
        }
        s = r.s;
        frac = r.t - Math.floor(r.t);
        if (cu && quiet(r.s, COURSE) && nowMs - lastSeen > 1000 && document.visibilityState === "visible") {
          lastSeen = nowMs;
          cu.onSeen(r.s.tick);
        }
      } else {
        const target = Math.max(0, Math.floor(tf));
        frac = Math.max(0, Math.min(1, tf - target));

        if (n.dirty) {
          n.dirty = false;
          const before = n.state ? positions(n.state) : null;
          const sunkBefore = new Map(n.state?.balls.map((b) => [b.id, b.holes]));
          const s = n.base ? unpack(n.base) : newWorld(COURSE, { collide: n.collide });
          const merged = withPending(n.server, n.pending, s.tick);
          n.pending = merged.pending;
          n.cmds = merged.cmds;
          advance(s, WORLD, Math.max(s.tick, target), n.cmds);
          if (before)
            for (const b of s.balls) {
              const was = before.get(b.id);
              if (!was) continue;
              const o = n.off.get(b.id) ?? { x: 0, y: 0, tau: EASE_S };
              const dx = was.x + o.x - b.x,
                dy = was.y + o.y - b.y;
              if (sunkBefore.get(b.id) !== b.holes) n.off.delete(b.id);
              else n.off.set(b.id, { x: dx, y: dy, tau: Math.hypot(dx, dy) > FAR ? EASE_FAR_S : EASE_S });
            }
          n.state = s;
          n.prev = positions(s);
          play(s, before ? "rebuilt" : "arrived");
        }
        s = n.state!;
        if (target > s.tick) {
          if (target - 1 > s.tick) advance(s, WORLD, target - 1, n.cmds);
          n.prev = positions(s);
          advance(s, WORLD, target, n.cmds);
          play(s, "fresh");
        }
        const onSeen = round.current?.onSeen;
        if (onSeen && quiet(s, COURSE) && nowMs - resumedAt > 2000 && nowMs - lastSeen > 1000 && document.visibilityState === "visible") {
          lastSeen = nowMs;
          onSeen(s.tick);
        }
      }
      for (const [id, o] of n.off) {
        const k = 1 - Math.exp(-dt / o.tau);
        o.x -= o.x * k;
        o.y -= o.y * k;
        if (Math.abs(o.x) + Math.abs(o.y) < 1e-3) n.off.delete(id);
      }
      const drawn = (b: Ball): Vec => {
        const p = n.prev.get(b.id) ?? b;
        const o = n.off.get(b.id) ?? { x: 0, y: 0 };
        const jumped = Math.hypot(b.x - p.x, b.y - p.y) > 1.5;
        return jumped ? { x: b.x + o.x, y: b.y + o.y } : { x: p.x + (b.x - p.x) * frac + o.x, y: p.y + (b.y - p.y) * frac + o.y };
      };

      const mine = myBall(s);
      if (!mine && !round.current) {
        if (worldIdRef.current && nowMs - lastJoin > 3000) {
          lastJoin = nowMs;
          joinRef.current();
        }
        return;
      }
      const shooter = rp?.by ? s.balls.find((b) => b.id === rp!.by) : undefined;
      const focus = shooter ?? focusOf(s, mine);
      const lead = rp ? shooter : mine;
      const me: Ball = lead ?? watching(s);
      const at = lead ? drawn(lead) : { x: me.x, y: me.y };
      const focusAt = focus ? drawn(focus) : at;
      if (mine && !rp) lastDrawn.current = at;
      if (rp) {
        trail.current = rp.trail;
        const lp = rp.trail[rp.trail.length - 1];
        if (shooter?.mode === "roll" && (!lp || Math.hypot(lp.x - at.x, lp.y - at.y) > 0.25) && rp.trail.length < 1200)
          rp.trail.push({ ...at });
      } else if (me.mode === "roll") {
        wasRolling = true;
        const tr = trail.current;
        const lp = tr[tr.length - 1];
        if (!lp || Math.hypot(lp.x - at.x, lp.y - at.y) > 0.25) tr.push({ ...at });
        if (tr.length > 24) tr.shift();
      } else if (wasRolling) {
        wasRolling = false;
        stoppedAt = t;
      }
      sound.rolling(me.mode === "roll" && me.z <= 0 ? Math.hypot(me.vx, me.vy) : 0, me.mode === "roll" ? groundUnder(WORLD, me) : null);

      const c = cam.current,
        bx = box.current;
      const v = rig.current;
      const followed = overviewRef.current || bx.panned ? undefined : focus;
      if (v.on) {
        if (!v.shown) {
          Object.assign(c, focusAt);
          v.yaw = v.toYaw = wayOn(COURSE.line, focusAt);
        }
        const rolling = focus?.mode === "roll";
        if (!followed) v.follows = null;
        else followBall(v, c, { id: followed.id, at: focusAt, vel: { x: rolling ? followed.vx : 0, y: rolling ? followed.vy : 0 } }, dt);
      } else if (bx.big && followed) {
        const cup = allCups(COURSE).reduce((a, q) =>
          Math.hypot(q.x - focusAt.x, q.y - focusAt.y) < Math.hypot(a.x - focusAt.x, a.y - focusAt.y) ? q : a,
        );
        const dx = cup.x - focusAt.x,
          dy = cup.y - focusAt.y,
          d = Math.hypot(dx, dy) || 1;
        const lean =
          followed.mode === "roll"
            ? { x: followed.vx * 0.35, y: followed.vy * 0.35 }
            : { x: (dx / d) * Math.min(5, d * 0.3), y: (dy / d) * Math.min(5, d * 0.3) };
        const kc = 1 - Math.exp(-dt * 3);
        c.x += (focusAt.x + lean.x - c.x) * kc;
        c.y += (focusAt.y + lean.y - c.y) * kc;
      }
      const model = deep.current;
      const inDeep = !!model && v.on;
      if (inDeep) {
        const height = followed ? model.land.at(focusAt.x, focusAt.y) + Math.min(6, followed.z) * RISE : model.land.at(c.x, c.y);
        stepRig(v, c, height, dt);
      }
      cv.current?.parentElement?.style.setProperty("--view-yaw", `${inDeep ? v.yaw : 0}rad`);
      const sa = t - shake.current.t;
      const sk = sa < 0.45 ? shake.current.power * Math.exp(-sa * 9) * Math.sin(sa * 52) : 0;
      const shook = sk !== 0 ? { ...c, x: c.x + Math.cos(shake.current.a) * sk, y: c.y + Math.sin(shake.current.a) * sk } : c;

      fx.current = fx.current.filter((f) => t - f.t < 2);
      for (const b of s.balls)
        if (b.shot === "rocket" && b.mode === "roll" && Math.hypot(b.vx, b.vy) > 6 && t - (smoked.get(b.id) ?? -9) > 0.06) {
          smoked.set(b.id, t);
          fx.current.push({ kind: "puff", x: b.x, y: b.y - b.z * 0.5, t, seed: (t * 977) | 0, color: FX.rocketSmoke });
        }
      const others: Other[] = s.balls
        .filter((b) => b !== lead)
        .map((b) => ({ sim: b, at: drawn(b), color: ballColor(b), name: namesRef.current.get(b.id) ?? "" }));
      others.forEach((o, i) => {
        const near = [...(lead ? [at] : []), ...others.slice(0, i).map((x) => x.at)].filter(
          (p) => Math.abs(p.x - o.at.x) < 4 && Math.abs(p.y - o.at.y) < 1.5,
        ).length;
        o.below = near % 2 === 1;
      });
      const tg = targetRef.current;
      const { width: w, height: h } = ctx.canvas;
      const now = { ...shook, w, h };
      const reframed =
        w !== shown.w ||
        h !== shown.h ||
        Math.max(Math.abs(now.x - shown.x), Math.abs(now.y - shown.y), Math.abs(now.s - shown.s)) * now.s > CAMERA_STILL_PX ||
        Math.max(Math.abs(now.ox - shown.ox), Math.abs(now.oy - shown.oy)) > CAMERA_STILL_PX;
      const moving = !quiet(s, COURSE) || n.off.size > 0 || fx.current.length > 0 || animated(COURSE);
      if (rp || moving || reframed || (inDeep && v.moving) || aim.current || tg) busyAt = t;
      if (t - busyAt < CALM_AFTER_S || nowMs - drawnAt >= CALM_FRAME_MS) {
        const since = Math.min(0.1, (nowMs - drawnAt) / 1000);
        drawnAt = nowMs;
        shown = now;
        draws++;
        const picture: Frame = {
          c: COURSE,
          sim: me,
          cam: shook,
          juice: juice.current,
          dpr: w / Math.max(1, bx.w),
          t,
          trail: trail.current,
          ball: at,
          trailAlpha: rp ? 1 : me.mode === "roll" ? 1 : Math.max(0, 1 - (t - stoppedAt) / 0.4),
          fx: fx.current,
          hits: hits.current,
          aim: rp ? null : aim.current && me.t < me.blindUntil ? { ...aim.current, line: [] } : aim.current,
          air: { missiles: s.missiles, storms: s.storms },
          target: tg && itemOf(tg.kind, me.kit ?? 0).aim ? targetShape(tg.kind, me, targetAt.current) : null,
          inset: { top: bx.top, bottom: bx.bottom, left: bx.left, right: bx.right },
          others,
          myColor: lead ? ballColor(lead) : undefined,
          flagOut: flagOut.current,
        };
        if (inDeep) {
          const cam3 = v.shown!;
          const jolt = { ...v, shown: { ...cam3, x: cam3.x + shook.x - c.x, y: cam3.y + shook.y - c.y } };
          model.draw(picture, jolt, { w: bx.w, h: bx.h }, since);
          model.overlay(ctx, picture, jolt);
        } else drawFrame(ctx, picture);
      }

      if (blind.current)
        blind.current.style.opacity = String(Math.max(0, Math.min(1, (me.blindUntil - me.t) / 1.2)) * (me.blindUntil > 1e8 ? 0.35 : 0.92));
      const r = round.current;
      const status = mine ? statusOf(mine) : null;
      const onTurn = !r?.turns || r.turn === mine?.id;
      const shootable = !rp && !!mine && canShoot(mine) && onTurn;
      const era = mine?.era ?? 0;
      const can = (mine?.bag ?? []).map(
        (p) => !rp && !!mine && (era === 2 ? usable(mine, p, !!r?.turns, onTurn) : mine.mode === "aim" && onTurn),
      );
      const endTurn = !rp && !!mine && afterPhase(s, mine);
      const kit = mine?.kit ?? 0;
      const drop =
        shootable &&
        !!mine &&
        kit > 0 &&
        mine.mode === "aim" &&
        !!mine.home &&
        Math.hypot(mine.x - mine.home.x, mine.y - mine.home.y) > BALL_R;
      const lava = lavaIn(s);
      const wind = mine ? activeWind(mine, COURSE) : (COURSE.wind ?? null);
      const slow = n.pending.some((p) => !p.acked && nowMs - (p.at ?? nowMs) > SLOW_MS);
      const mode = mine ? mine.mode : null;
      const hudNow = `${mode}|${mine?.bag.join()}|${mine?.armed}|${mine?.shot}|${mine?.holes}|${mine?.strokes}|${status}|${shootable}|${slow}|${focus?.id}|${can.join()}|${endTurn}|${wind?.dir.x},${wind?.dir.y},${wind?.strength}|${era}|${kit}|${drop}|${lava}`;
      if (hudNow !== lastHud) {
        lastHud = hudNow;
        setHud({
          ready: true,
          mode,
          bag: mine ? [...mine.bag] : [],
          armed: mine?.armed ?? null,
          shot: mine?.shot ?? null,
          holes: mine?.holes ?? 0,
          strokes: mine?.strokes ?? 0,
          status,
          canShoot: shootable,
          slow,
          can,
          endTurn,
          wind,
          era,
          kit,
          drop,
          lava,
        });
      }
    };
    raf = requestAnimationFrame(frame);
    (window as unknown as { __golf?: unknown }).__golf = {
      balls: () =>
        n.state?.balls.map((b) => ({ id: b.id, x: b.x, y: b.y, mode: b.mode, holes: b.holes, strokes: b.strokes, t: b.t })) ?? [],
      tick: () => n.state?.tick ?? -1,
      replaying: () => rp !== null,
      shownFor: () => t,
      draws: () => draws,
      camera: () => ({ ...cam.current }),
      deep: () => {
        const { on, yaw, pitch, shown } = rig.current;
        return { on, yaw, pitch, x: shown?.x ?? 0, y: shown?.y ?? 0 };
      },
      me: () => meRef.current,
      from: () => fromRef.current,
      drawn: () => lastDrawn.current,
      shoot: (angle: number, power: number) => sendRef.current("shot", { a: angle, p: power }),
    };
    return () => {
      cancelAnimationFrame(raf);
      forgetSheets(COURSE);
      sound.rolling(0, null);
    };
  }, [clock]);
}
