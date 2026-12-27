import type { Vec } from "../../../convex/golf/engine";
import type { Leg } from "../../../convex/golf/wild";
import type { Camera } from "./toy";

const FOLLOW = 9;
const GLIDE = 3;
const JUMP = 4;
const TAP_SLACK = 1.5;
export const PITCH = { play: 0.6, whole: 0.8, least: 0.3, most: 1.45 };

export type Shown = Camera & { h: number };
export type Rig = {
  on: boolean;
  building: boolean;
  yaw: number;
  pitch: number;
  toYaw: number;
  toPitch: number;
  tilt: number;
  follows: { id: string; at: Vec } | null;
  stray: Vec;
  shown: Shown | null;
  moving: boolean;
};
export const newRig = (): Rig => ({
  on: false,
  building: false,
  yaw: 0,
  pitch: PITCH.play,
  toYaw: 0,
  toPitch: PITCH.play,
  tilt: PITCH.play,
  follows: null,
  stray: { x: 0, y: 0 },
  shown: null,
  moving: false,
});

const wrap = (a: number) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
const apart = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y);
export const facing = (from: Vec, to: Vec) => Math.atan2(from.x - to.x, from.y - to.y);
export function wayOn(line: Leg[] | undefined, at: Vec) {
  const legs = (line ?? []).filter((l) => l.kind !== "portal");
  if (legs.length === 0) return 0;
  return facing(at, legs.reduce((a, l) => (apart(l.from, at) < apart(a.from, at) ? l : a)).to);
}

const axes = ({ yaw, pitch }: Rig) => {
  const cos = Math.cos(yaw),
    sin = Math.sin(yaw);
  return { right: { x: cos, y: -sin }, ahead: { x: -sin, y: -cos }, lean: Math.sin(pitch), rise: Math.cos(pitch) };
};

export function project(rig: Rig, p: Vec, h: number): Vec {
  const cam = rig.shown!;
  const { right, ahead, lean, rise } = axes(rig);
  const dx = p.x - cam.x,
    dy = p.y - cam.y;
  return {
    x: cam.ox + (dx * right.x + dy * right.y) * cam.s,
    y: cam.oy - ((dx * ahead.x + dy * ahead.y) * lean + (h - cam.h) * rise) * cam.s,
  };
}

export function acrossGround(rig: Rig, dx: number, dy: number): Vec {
  const { right, ahead, lean } = axes(rig);
  return { x: right.x * dx - (ahead.x * dy) / lean, y: right.y * dx - (ahead.y * dy) / lean };
}

export function unproject(rig: Rig, p: Vec, heightAt: (x: number, y: number) => number): Vec {
  const cam = rig.shown!;
  const { rise } = axes(rig);
  let h = cam.h;
  let at = { x: cam.x, y: cam.y };
  for (let i = 0; i < 6; i++) {
    const v = acrossGround(rig, (p.x - cam.ox) / cam.s, (p.y - cam.oy) / cam.s + (h - cam.h) * rise);
    at = { x: cam.x + v.x, y: cam.y + v.y };
    h += (heightAt(at.x, at.y) - h) * 0.8;
  }
  return at;
}

type Seen = Vec & { h: number; r: number };
export function ballUnder<B extends Seen>(rig: Rig, p: Vec, balls: B[]): B | undefined {
  const s = rig.shown!.s;
  const gap = (b: B) => {
    const q = project(rig, b, b.h);
    return Math.hypot(p.x - q.x, p.y - q.y);
  };
  return balls.filter((b) => gap(b) <= b.r * s * TAP_SLACK).sort((a, b) => gap(a) - gap(b))[0];
}

export function spanOf(b: { x0: number; y0: number; x1: number; y1: number }, yaw: number, pitch: number) {
  const w = b.x1 - b.x0,
    h = b.y1 - b.y0;
  const cos = Math.abs(Math.cos(yaw)),
    sin = Math.abs(Math.sin(yaw));
  return { across: w * cos + h * sin, up: (w * sin + h * cos) * Math.sin(pitch) };
}

export function followBall(rig: Rig, cam: Camera, ball: { id: string; at: Vec; vel: Vec }, dt: number) {
  const { id, at, vel } = ball;
  if (rig.follows?.id !== id || apart(rig.follows.at, at) > JUMP) rig.stray = { x: cam.x - at.x, y: cam.y - at.y };
  rig.follows = { id, at };
  const left = Math.exp(-dt * GLIDE);
  rig.stray = { x: rig.stray.x * left, y: rig.stray.y * left };
  cam.x = at.x + vel.x / FOLLOW + rig.stray.x;
  cam.y = at.y + vel.y / FOLLOW + rig.stray.y;
}

export function stepRig(rig: Rig, cam: Camera, height: number, dt: number) {
  const was = rig.shown ?? { ...cam, h: height };
  const ease = 1 - Math.exp(-dt * FOLLOW);
  const turn = wrap(rig.toYaw - rig.yaw);
  rig.yaw += turn * ease;
  rig.pitch += (rig.toPitch - rig.pitch) * ease;
  const next = { x: 0, y: 0, s: 0, ox: 0, oy: 0, h: 0 };
  const goal = { ...cam, h: height };
  let off = 0;
  for (const key of ["x", "y", "s", "ox", "oy", "h"] as const) {
    next[key] = was[key] + (goal[key] - was[key]) * ease;
    off = Math.max(off, Math.abs(goal[key] - was[key]));
  }
  rig.shown = next;
  rig.moving = Math.abs(turn) > 0.002 || Math.abs(rig.toPitch - rig.pitch) > 0.002 || off > 0.02;
}
