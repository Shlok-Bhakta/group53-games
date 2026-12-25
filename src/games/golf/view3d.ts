import type { Vec } from "../../../convex/golf/engine";
import { RISE } from "./terrain";
import type { Camera } from "./toy";

const ENTER_S = 0.7;
const FOLLOW = 9;
const TURN = 3.2;
const TAP_SLACK = 1.5;
export const PITCH = { play: 0.6, whole: 0.8, least: 0.3, most: 1.45 };
const FLAT = Math.PI / 2;

export type Shown = Camera & { h: number };
export type Rig = {
  on: boolean;
  k: number;
  yaw: number;
  pitch: number;
  toYaw: number;
  toPitch: number;
  held: boolean;
  shown: Shown | null;
  moving: boolean;
};
export const newRig = (): Rig => ({
  on: false,
  k: 0,
  yaw: 0,
  pitch: PITCH.play,
  toYaw: 0,
  toPitch: PITCH.play,
  held: false,
  shown: null,
  moving: false,
});

const smooth = (k: number) => k * k * (3 - 2 * k);
const wrap = (a: number) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
export const facing = (from: Vec, to: Vec) => Math.atan2(from.x - to.x, from.y - to.y);
export const tiltOf = (rig: Rig) => {
  const k = smooth(rig.k);
  return { yaw: wrap(rig.yaw) * k, pitch: FLAT + (rig.pitch - FLAT) * k };
};

const axes = (rig: Rig) => {
  const { yaw, pitch } = tiltOf(rig);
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

type Tappable = Vec & { r: number; z: number; mode: string };
export function ballUnder<B extends Tappable>(rig: Rig, p: Vec, balls: B[], heightAt: (x: number, y: number) => number): B | undefined {
  const s = rig.shown!.s;
  const gap = (b: B) => {
    const q = project(rig, b, heightAt(b.x, b.y) + b.z * RISE + b.r);
    return Math.hypot(p.x - q.x, p.y - q.y);
  };
  const near = balls.filter((b) => b.mode !== "sunk" && b.mode !== "out" && gap(b) <= b.r * s * TAP_SLACK);
  return near.sort((a, b) => gap(a) - gap(b))[0];
}

export function spanOf(b: { x0: number; y0: number; x1: number; y1: number }, yaw: number, pitch: number) {
  const w = b.x1 - b.x0,
    h = b.y1 - b.y0;
  const cos = Math.abs(Math.cos(yaw)),
    sin = Math.abs(Math.sin(yaw));
  return { across: w * cos + h * sin, up: (w * sin + h * cos) * Math.sin(pitch) };
}

export function stepRig(rig: Rig, cam: Camera, height: number, dt: number) {
  const was = rig.shown ?? { ...cam, h: height };
  const k = rig.k + (dt / ENTER_S) * (rig.on ? 1 : -1);
  const entering = k > 0 && k < 1;
  rig.k = Math.max(0, Math.min(1, k));
  const ease = 1 - Math.exp(-dt * FOLLOW);
  const turn = wrap(rig.toYaw - rig.yaw);
  const pace = rig.held ? ease : 1 - Math.exp(-dt * TURN);
  rig.yaw += turn * pace;
  rig.pitch += (rig.toPitch - rig.pitch) * pace;
  const next = { x: 0, y: 0, s: 0, ox: 0, oy: 0, h: 0 };
  const goal = { ...cam, h: height };
  let off = 0;
  for (const key of ["x", "y", "s", "ox", "oy", "h"] as const) {
    next[key] = was[key] + (goal[key] - was[key]) * ease;
    off = Math.max(off, Math.abs(goal[key] - was[key]));
  }
  rig.shown = next;
  rig.moving = entering || Math.abs(turn) > 0.002 || Math.abs(rig.toPitch - rig.pitch) > 0.002 || off > 0.02;
}
