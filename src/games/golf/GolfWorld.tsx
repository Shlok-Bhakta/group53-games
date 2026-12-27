import { useEffect, useEffectEvent, useMemo, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router";
import { useQuery } from "convex/react";
import { AnimatePresence, motion } from "motion/react";
import { api } from "../../../convex/_generated/api";
import { INSTANT, TARGETED, canShoot, phaseOf, preview, type Course } from "../../../convex/golf/engine";
import { worldOf } from "../../../convex/golf/holes";
import { useGoBack } from "@/components/AppHeader";
import { FullscreenStage } from "@/components/game/floating";
import { cn } from "@/lib/utils";
import * as sound from "./audio";
import type { Camera } from "./toy";
import { BESIDE_RAIL, Dock, LookButton, LookHint, RoundBar, TargetHint, TopBar, Weather, type Hud } from "./Hud";
import { HoleResult } from "./HoleResult";
import { useGolfLoop, type Aim, type Box, type History, type Target } from "./useGolfLoop";
import { useGolfNet } from "./useGolfNet";
import { golfPath, usePlayingInEither } from "./paths";
import { use3D } from "./use3D";
import { acrossGround, PITCH, spanOf, unproject } from "./view3d";
import { OVERLAY } from "./palette";

type Vec = { x: number; y: number };
type Gesture =
  | { kind: "aim"; id: number; start: Vec }
  | { kind: "target"; id: number }
  | { kind: "pan"; from: Vec; loose: boolean }
  | { kind: "pinch"; ids: [number, number]; d0: number; s0: number; mid: Vec }
  | { kind: "orbit"; ids: [number, number]; d0: number; s0: number; a0: number; from: [Vec, Vec]; mid: Vec; loose: boolean; yaw: number }
  | { kind: "turn"; from: Vec; yaw: number; pitch: number };

const OPEN_GAP = 8;
const PLAY_UNITS_ACROSS = 24;
const DEEP_UNITS_ACROSS = 17;
const DEEP_HEADROOM = 4;
const ORBIT = 0.007;
const PAN_SLOP = 8;
const TWIST_SLOP = 24;
const movedTogether = ([a, b]: [Vec, Vec], [p, q]: [Vec, Vec]) => {
  const one = { x: p.x - a.x, y: p.y - a.y },
    two = { x: q.x - b.x, y: q.y - b.y };
  return one.x * two.x + one.y * two.y > 0 ? Math.hypot(one.x + two.x, one.y + two.y) / 2 : 0;
};

export type HoleInfo = { number: number; total: number; next: string | null };
export type Round = {
  turns: boolean;
  turn: string | null;
  number: number;
  total: number;
  minTick: number;
  colorOf: (id: string) => string | undefined;
  bar: ReactNode;
  onMenu: () => void;
  onSunk: (strokes: number) => void;
  catchUp?: { from: number; onStart: () => void; onShot: (by: string) => void; onDone: () => void; onSeen: (tick: number) => void };
  banner?: ReactNode;
  onSeen?: (tick: number) => void;
};

type Props = { course: Course; deep: boolean; hole?: HoleInfo; round?: Round };

export default function GolfWorld({ course: COURSE, deep, hole, round }: Props) {
  const WORLD = worldOf(COURSE);
  const roundRef = useRef(round);
  roundRef.current = round;
  const minTick = useRef(0);
  minTick.current = round?.minTick ?? 0;
  const golfNet = useGolfNet(COURSE, minTick);
  const { meId, meRef, net, send } = golfNet;
  const goBack = useGoBack(round ? "/" : hole ? `${golfPath(deep)}/practice` : golfPath(deep));
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const playing = usePlayingInEither(pathname.replace(/^\/[^/]+/, ""));
  const scores = useQuery(api.golf.scores, hole && !round ? {} : "skip");
  const history = useRef<History | null | undefined>(undefined);
  history.current = useQuery(api.golf.history, round?.catchUp ? { key: COURSE.id } : "skip");
  const [result, setResult] = useState<{ strokes: number } | null>(null);
  const bounds = useMemo(() => {
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    for (const g of COURSE.greens)
      for (const p of g.poly) {
        x0 = Math.min(x0, p.x);
        y0 = Math.min(y0, p.y);
        x1 = Math.max(x1, p.x);
        y1 = Math.max(y1, p.y);
      }
    return { x0, y0, x1, y1 };
  }, [COURSE]);

  const wrap = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const dock = useRef<HTMLDivElement>(null);
  const gl = useRef<HTMLCanvasElement>(null);
  const { view, rigRef, sceneRef } = use3D(gl, COURSE, WORLD, deep);
  const [wantsLook, setWantsLook] = useState(false);
  const looking = wantsLook && view === "deep";
  const lookingRef = useRef(looking);
  lookingRef.current = looking;
  const cam = useRef<Camera>({ x: COURSE.tee.x, y: COURSE.tee.y, s: 16, ox: 0, oy: 0 });
  const box = useRef<Box>({ w: 0, h: 0, fit: 4, play: 16, top: 90, bottom: 120, left: 0, right: 0, panned: false, big: true });
  const [big, setBig] = useState(true);
  const [away, setAway] = useState(false);
  const [overview, setOverview] = useState(false);
  const overviewRef = useRef(overview);
  overviewRef.current = overview;
  const aim = useRef<Aim | null>(null);
  const blind = useRef<HTMLDivElement>(null);
  const [target, setTarget] = useState<Target | null>(null);
  const targetRef = useRef(target);
  targetRef.current = target;
  const targetAt = useRef<Vec | null>(null);
  const [hud, setHud] = useState<Hud>({
    ready: false,
    mode: null,
    bag: [],
    armed: null,
    shot: null,
    holes: 0,
    strokes: 0,
    status: null,
    canShoot: false,
    slow: false,
    can: [],
    endTurn: false,
    wind: null,
    era: 0,
    kit: 0,
    drop: false,
    lava: null,
  });

  useEffect(() => {
    sound.listen();
    return () => sound.stop();
  }, []);

  const showWhole = (s: number) => {
    cam.current.s = s;
    cam.current.x = (bounds.x0 + bounds.x1) / 2;
    cam.current.y = (bounds.y0 + bounds.y1) / 2;
  };
  const wholeIn3D = () => {
    const b = box.current;
    const { across, up } = spanOf(bounds, rigRef.current.toYaw, PITCH.whole);
    return Math.min((b.w - b.left - b.right) / (across + 2), (b.h - b.top - b.bottom) / (up + DEEP_HEADROOM));
  };
  const frame = (whole: boolean) => {
    const b = box.current;
    const v = rigRef.current;
    if (!v.on) {
      if (whole || !b.big) showWhole(b.fit);
      else cam.current.s = b.play;
      return;
    }
    v.toPitch = whole ? PITCH.whole : v.tilt;
    if (!whole) {
      cam.current.s = b.play * (PLAY_UNITS_ACROSS / DEEP_UNITS_ACROSS);
      return;
    }
    showWhole(wholeIn3D());
  };
  const layout = useEffectEvent(() => {
    const canvas = cv.current;
    if (!wrap.current || !canvas) return;
    const r = wrap.current.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(r.width * dpr);
    canvas.height = Math.round(r.height * dpr);
    const b = box.current;
    b.w = r.width;
    b.h = r.height;
    const bar = top.current?.getBoundingClientRect();
    const sideRail = !!bar && bar.height > bar.width;
    b.top = sideRail ? OPEN_GAP : (bar?.bottom ?? 90) - r.top + OPEN_GAP;
    b.left = sideRail ? bar.right - r.left : 0;
    b.right = 0;
    b.bottom = r.bottom - (dock.current?.getBoundingClientRect().top ?? r.bottom - 120) + OPEN_GAP;
    const openW = r.width - b.left - b.right;
    b.fit = Math.min((openW - 2 * OPEN_GAP) / (bounds.x1 - bounds.x0 + 2), (r.height - b.top - b.bottom) / (bounds.y1 - bounds.y0 + 2));
    b.play = Math.min(r.width, r.height) / PLAY_UNITS_ACROSS;
    b.big = COURSE.open === true || b.fit < b.play * 0.8;
    setBig(b.big);
    cam.current.ox = b.left + openW / 2;
    cam.current.oy = b.top + (r.height - b.top - b.bottom) / 2;
    frame(overviewRef.current);
  });
  const zoomed = (s: number) => {
    const b = box.current;
    const least = rigRef.current.on ? wholeIn3D() * 0.8 : b.fit;
    return Math.max(least, Math.min(b.play * (rigRef.current.on ? 3.5 : 2), s));
  };
  useEffect(() => {
    const ro = new ResizeObserver(() => layout());
    ro.observe(wrap.current!);
    return () => ro.disconnect();
  }, []);

  const frameOverview = useEffectEvent(frame);
  useEffect(() => frameOverview(overview), [overview, view]);

  useGolfLoop({
    course: COURSE,
    world: WORLD,
    hole,
    round: roundRef,
    net: golfNet,
    history,
    scene: { cv, cam, box, overview: overviewRef, aim, blind, target: targetRef, targetAt, rig: rigRef, deep: sceneRef },
    setHud,
    onSunk: (strokes) => {
      const r = roundRef.current;
      if (r) r.onSunk(strokes);
      else setResult({ strokes });
    },
  });
  const myTurn = !round?.turns || round.turn === meId;

  const pointers = useRef(new Map<number, Vec>());
  const gesture = useRef<Gesture | null>(null);
  const local = (e: { clientX: number; clientY: number }) => {
    const r = cv.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const toWorld = (p: Vec) => {
    const scene = sceneRef.current;
    if (scene && rigRef.current.shown) return unproject(rigRef.current, p, scene.land.at);
    return {
      x: (p.x - cam.current.ox) / cam.current.s + cam.current.x,
      y: (p.y - cam.current.oy) / cam.current.s + cam.current.y,
    };
  };
  const targeted = (p: Vec): Vec => {
    const rival = rigRef.current.shown && sceneRef.current?.rivalUnder(rigRef.current, p);
    return rival || toWorld(p);
  };
  const maxPull = () => Math.min(190, box.current.w * 0.46);
  const mine = () => net.current.state?.balls.find((b) => b.id === meRef.current);
  const startPinch = (ids: [number, number]) => {
    const [a, b] = ids.map((id) => pointers.current.get(id)!);
    aim.current = null;
    targetAt.current = null;
    const d0 = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
    const v = rigRef.current;
    if (v.on) {
      gesture.current = {
        kind: "orbit",
        ids,
        d0,
        s0: cam.current.s,
        a0: Math.atan2(b.y - a.y, b.x - a.x),
        from: [a, b],
        mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        loose: false,
        yaw: v.yaw,
      };
      return;
    }
    gesture.current = {
      kind: "pinch",
      ids,
      d0,
      s0: cam.current.s,
      mid: toWorld({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }),
    };
  };
  const orbit = (yaw: number, pitch: number) => {
    const v = rigRef.current;
    v.toYaw = yaw;
    v.toPitch = Math.max(PITCH.least, Math.min(PITCH.most, pitch));
    if (!overviewRef.current) v.tilt = v.toPitch;
  };
  const turnFrom = (p: Vec) => {
    gesture.current = { kind: "turn", from: p, yaw: rigRef.current.yaw, pitch: rigRef.current.pitch };
  };
  const roam = (from: Vec) => {
    gesture.current = { kind: "pan", from, loose: false };
  };
  const wander = (on: boolean) => {
    box.current.panned = on;
    setAway(on);
  };
  const slide = (dx: number, dy: number) => {
    const { s } = cam.current;
    const over = rigRef.current.shown ? acrossGround(rigRef.current, dx / s, dy / s) : { x: dx / s, y: dy / s };
    cam.current.x -= over.x;
    cam.current.y -= over.y;
    wander(true);
  };
  const zoomBy = useEffectEvent((by: number) => {
    cam.current.s = zoomed(cam.current.s * by);
  });
  const capture = (id: number) => {
    try {
      cv.current!.setPointerCapture(id);
    } catch {
      return;
    }
  };

  const down = (e: RPointerEvent) => {
    sound.unlock();
    if (rigRef.current.building) return;
    if (e.isPrimary) {
      pointers.current.clear();
      gesture.current = null;
      aim.current = null;
      targetAt.current = null;
    }
    capture(e.pointerId);
    const p = local(e);
    pointers.current.set(e.pointerId, p);
    if (pointers.current.size > 1) {
      const g = gesture.current;
      if (g?.kind !== "pinch" && g?.kind !== "orbit") startPinch([...pointers.current.keys()].slice(-2) as [number, number]);
      return;
    }
    const m = mine();
    if (rigRef.current.on && (e.shiftKey || e.button === 2)) return turnFrom(p);
    if (lookingRef.current && !(m?.mode === "roll" && (m.shot === "brake" || m.shot === "jump"))) return turnFrom(p);
    if (!m || !e.isPrimary) return roam(p);
    if (m.mode === "roll" && m.shot === "brake") return send("brake");
    if (m.mode === "roll" && m.shot === "jump") return send("hop");
    if (targetRef.current && (m.mode === "aim" || m.mode === "sunk")) {
      gesture.current = { kind: "target", id: e.pointerId };
      targetAt.current = targeted(p);
      return;
    }
    const turnOk = !roundRef.current?.turns || roundRef.current.turn === meRef.current;
    if (canShoot(m) && turnOk && !e.shiftKey && e.button !== 2) gesture.current = { kind: "aim", id: e.pointerId, start: p };
    else roam(p);
  };
  const move = (e: RPointerEvent) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    const p = local(e);
    pointers.current.set(e.pointerId, p);
    const g = gesture.current;
    const m = mine();
    if (!g) return;
    if (g.kind === "target" && g.id === e.pointerId) targetAt.current = targeted(p);
    else if (g.kind === "aim" && g.id === e.pointerId && m) {
      const dx = g.start.x - p.x,
        dy = g.start.y - p.y;
      const pull = Math.hypot(dx, dy);
      if (pull < 10) {
        aim.current = null;
        return;
      }
      const power = Math.min(1, pull / maxPull()) ** 1.35;
      const along = rigRef.current.shown ? acrossGround(rigRef.current, dx, dy) : { x: dx, y: dy };
      const angle = Math.atan2(along.y, along.x);
      aim.current = { angle, power, line: preview(WORLD, m, angle, power, m.armed === "ghost", m.armed === "phase"), from: g.start, to: p };
    } else if (g.kind === "turn") orbit(g.yaw + (p.x - g.from.x) * ORBIT, g.pitch + (p.y - g.from.y) * ORBIT);
    else if (g.kind === "orbit" && g.ids.includes(e.pointerId)) {
      const [a, b] = g.ids.map((id) => pointers.current.get(id)!);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const twist = Math.atan2(b.y - a.y, b.x - a.x) - g.a0;
      cam.current.s = zoomed(g.s0 * (Math.hypot(a.x - b.x, a.y - b.y) / g.d0));
      orbit(g.yaw + twist - Math.PI * 2 * Math.round(twist / (Math.PI * 2)), rigRef.current.toPitch);
      g.loose ||= movedTogether(g.from, [a, b]) > TWIST_SLOP;
      if (g.loose) slide(mid.x - g.mid.x, mid.y - g.mid.y);
      g.mid = mid;
    } else if (g.kind === "pan" && (box.current.big || rigRef.current.on)) {
      g.loose ||= Math.hypot(p.x - g.from.x, p.y - g.from.y) > PAN_SLOP;
      if (g.loose) slide(p.x - prev.x, p.y - prev.y);
    } else if (g.kind === "pinch" && g.ids.includes(e.pointerId) && box.current.big) {
      const [a, b] = g.ids.map((id) => pointers.current.get(id)!);
      cam.current.s = zoomed(g.s0 * (Math.hypot(a.x - b.x, a.y - b.y) / g.d0));
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      cam.current.x = g.mid.x - (mid.x - cam.current.ox) / cam.current.s;
      cam.current.y = g.mid.y - (mid.y - cam.current.oy) / cam.current.s;
      wander(true);
    }
  };
  const lifted = (id: number) => {
    pointers.current.delete(id);
    const g = gesture.current;
    const left = pointers.current.size;
    if (left === 0) gesture.current = null;
    else if ((g?.kind === "pinch" || g?.kind === "orbit") && g.ids.includes(id)) {
      if (left > 1) startPinch([...pointers.current.keys()].slice(-2) as [number, number]);
      else if (lookingRef.current) turnFrom([...pointers.current.values()][0]);
      else roam([...pointers.current.values()][0]);
    }
  };
  const release = (e: { pointerId: number }) => {
    const g = gesture.current;
    if (g?.kind === "aim" && g.id === e.pointerId) aim.current = null;
    if (g?.kind === "target" && g.id === e.pointerId) targetAt.current = null;
    lifted(e.pointerId);
  };
  const up = (e: RPointerEvent) => {
    const g = gesture.current;
    if (g?.kind === "aim" && g.id === e.pointerId) {
      if (aim.current && aim.current.power > 0.01) {
        send("shot", { a: aim.current.angle, p: aim.current.power });
        wander(false);
        if (overviewRef.current) setOverview(false);
      }
      aim.current = null;
    }
    if (g?.kind === "target" && g.id === e.pointerId && targetRef.current && targetAt.current) {
      if (mine()?.bag[targetRef.current.i] === targetRef.current.kind)
        send("fire", { i: targetRef.current.i, item: targetRef.current.kind, ...targetAt.current });
      if (targetRef.current.kind === "mine") sound.knock(0.5);
      targetAt.current = null;
      setTarget(null);
    }
    lifted(e.pointerId);
  };
  const offBoard = useEffectEvent((e: PointerEvent) => {
    if (e.type === "pointerdown") {
      const g = gesture.current;
      if (e.target === cv.current || (g?.kind !== "aim" && g?.kind !== "target")) return;
      aim.current = null;
      targetAt.current = null;
      roam(pointers.current.get(g.id)!);
    } else if (pointers.current.has(e.pointerId)) release(e);
  });
  useEffect(() => {
    const kinds = ["pointerdown", "pointerup", "pointercancel"] as const;
    kinds.forEach((k) => window.addEventListener(k, offBoard));
    return () => kinds.forEach((k) => window.removeEventListener(k, offBoard));
  }, []);
  useEffect(() => {
    const el = cv.current!;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      if (!box.current.big && !rigRef.current.on) return;
      zoomBy(Math.exp(-e.deltaY * 0.0015));
    };
    const menu = (e: Event) => e.preventDefault();
    el.addEventListener("wheel", wheel, { passive: false });
    el.addEventListener("contextmenu", menu);
    return () => {
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("contextmenu", menu);
    };
  }, [rigRef]);

  const aimingWith = target && hud.bag[target.i] === target.kind && hud.can[target.i] ? target : null;
  if (target && !aimingWith) setTarget(null);
  targetRef.current = aimingWith;
  const ending = useRef(false);
  ending.current = hud.endTurn;
  const endOnLeave = useEffectEvent(() => {
    if (ending.current) send("end");
  });
  useEffect(() => {
    const hidden = () => document.visibilityState === "hidden" && endOnLeave();
    document.addEventListener("visibilitychange", hidden);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      endOnLeave();
    };
  }, []);

  const tapItem = (i: number) => {
    const p = hud.bag[i];
    if (!p || !hud.can[i]) return;
    if (TARGETED.includes(p) && phaseOf(p, hud.kit) !== "before") {
      setTarget(target?.i === i ? null : { i, kind: p });
      setWantsLook(false);
      return;
    }
    if (INSTANT.includes(p)) sound.pickup();
    send("use", { i, item: p });
  };
  const others = playing.filter((p) => p._id !== meId);

  return (
    <FullscreenStage ref={wrap} data-mode={hud.mode ?? ""} className="touch-none select-none [--rail-width:13rem]">
      <canvas ref={gl} className={cn("absolute left-0 top-0 max-w-none", view !== "deep" && "invisible")} aria-hidden />
      <canvas
        ref={cv}
        className="absolute inset-0 size-full"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={release}
        aria-label={
          round
            ? `${COURSE.name}, hole ${round.number} of ${round.total}`
            : hole
              ? `${COURSE.name}, hole ${hole.number}`
              : `${COURSE.name}, an open course`
        }
        data-turn={round ? (myTurn ? "mine" : "theirs") : undefined}
      />

      {round ? (
        <RoundBar ref={top} course={COURSE} round={round} hud={hud} onBack={goBack} />
      ) : (
        <TopBar ref={top} course={COURSE} hole={hole} others={others} hud={hud} onBack={goBack} />
      )}
      <Weather wind={(hud.ready ? hud.wind : COURSE.wind) ?? null} lava={hud.lava} lowered={!!aimingWith || !!round?.banner} />
      {view === "deep" && (
        <LookButton
          lowered={!!aimingWith || !!round?.banner}
          looking={looking}
          onLook={() => {
            setTarget(null);
            setWantsLook(!looking);
          }}
        />
      )}
      {looking && !aimingWith && !round?.banner && <LookHint onDone={() => setWantsLook(false)} />}
      <TargetHint target={aimingWith} kit={hud.kit} onCancel={() => setTarget(null)} />
      {round?.banner && (
        <div className={cn("absolute inset-x-0 top-[calc(var(--safe-top)+92px)] z-20 flex justify-center", BESIDE_RAIL)}>
          {round.banner}
        </div>
      )}
      <Dock
        ref={dock}
        hud={hud}
        target={aimingWith}
        hole={!!hole}
        game={!!round}
        big={big || view !== "flat"}
        overview={overview}
        onItem={tapItem}
        onRolling={() => send(hud.shot === "jump" ? "hop" : "brake")}
        away={away && !overview}
        onOverview={() => {
          wander(false);
          setOverview((o) => !o);
        }}
        onBall={() => wander(false)}
        onReset={() => send("reset")}
        onEndTurn={() => send("end")}
        onDrop={() => send("drop")}
      />

      <div
        ref={blind}
        aria-hidden
        className="pointer-events-none absolute inset-0 z-20 opacity-0"
        style={{ backgroundColor: OVERLAY.flash }}
      />

      {(hole || round) && (
        <motion.div
          initial={{ opacity: 1 }}
          animate={{ opacity: 0 }}
          transition={{ delay: 1.1, duration: 0.5 }}
          className={cn("pointer-events-none absolute inset-x-0 top-1/3 z-10 text-center", BESIDE_RAIL)}
          style={{ color: OVERLAY.title, textShadow: OVERLAY.titleShadow }}
          aria-hidden
        >
          <p className="font-display text-callout">
            Hole {(hole ?? round)!.number}
            {round ? ` of ${round.total}` : ""}
          </p>
          <p className="font-display text-title-lg">{COURSE.name}</p>
          <p className="text-callout">Par {COURSE.par}</p>
        </motion.div>
      )}

      <AnimatePresence>
        {result && hole && !round && (
          <HoleResult
            key="result"
            strokes={result.strokes}
            par={COURSE.par}
            scores={(scores ?? []).filter((r) => r.hole === COURSE.id)}
            next={hole.next}
            onAgain={() => setResult(null)}
            onNext={() => (hole.next ? navigate(hole.next, { replace: true }) : goBack())}
          />
        )}
      </AnimatePresence>

      {!hud.ready && (
        <div className="pointer-events-none absolute inset-0 z-30 grid place-items-center">
          <span className="rounded-full bg-card/90 px-4 py-2 font-display text-callout shadow-md">Teeing up</span>
        </div>
      )}
    </FullscreenStage>
  );
}
