import { describe, expect, it } from "vitest";
import { acrossGround, ballUnder, facing, followBall, newRig, PITCH, project, stepRig, unproject, wayOn } from "./view3d";

const settled = (yaw: number, pitch: number) => {
  const rig = newRig();
  Object.assign(rig, { on: true, yaw, toYaw: yaw, pitch, toPitch: pitch });
  stepRig(rig, { x: 10, y: 20, s: 16, ox: 195, oy: 400 }, 0, 0.016);
  return rig;
};

describe("the 3D camera", () => {
  it("finds the spot on a hill under a finger", () => {
    const hill = (x: number, y: number) => 0.2 * (x - 10) + 0.1 * (y - 20);
    for (const yaw of [0, 1.1, -2.6]) {
      const rig = settled(yaw, 0.7);
      const p = { x: 13, y: 16.5 };
      const back = unproject(rig, project(rig, p, hill(p.x, p.y)), hill);
      expect(back.x).toBeCloseTo(p.x, 2);
      expect(back.y).toBeCloseTo(p.y, 2);
    }
  });

  it("shows what it faces straight up the screen, and pulling down shoots at it", () => {
    const ball = { x: 10, y: 20 },
      cup = { x: 17, y: 3 };
    const rig = settled(facing(ball, cup), 0.7);
    const at = project(rig, cup, 0);
    expect(at.x).toBeCloseTo(195, 5);
    expect(at.y).toBeLessThan(400);
    const shot = acrossGround(rig, 0, -100);
    expect(Math.atan2(shot.y, shot.x)).toBeCloseTo(Math.atan2(cup.y - ball.y, cup.x - ball.x), 5);
  });

  it("aims at the ball you tap, not the ground behind it", () => {
    const rival = { x: 12, y: 14, h: 0.38, r: 0.38 };
    const upARamp = { x: 6, y: 15, h: 2.4, r: 0.38 };
    for (const pitch of [PITCH.least, PITCH.play])
      for (const ball of [rival, upARamp]) {
        const rig = settled(0.4, pitch);
        const tap = project(rig, ball, ball.h);
        const behind = unproject(rig, tap, () => 0);
        expect(Math.hypot(behind.x - ball.x, behind.y - ball.y)).toBeGreaterThan(0.5);
        expect(ballUnder(rig, tap, [rival, upARamp])).toBe(ball);
        expect(ballUnder(rig, { x: tap.x + 30, y: tap.y }, [rival, upARamp])).toBeUndefined();
      }
  });

  it("keeps the ball in the middle at full speed, through a bounce and after a portal, without ever turning", () => {
    const rig = settled(0.9, PITCH.play);
    const cam = { x: 10, y: 20, s: 16, ox: 195, oy: 400 };
    const at = { x: 10, y: 20 },
      vel = { x: 30, y: -12 };
    const off = () => Math.hypot(rig.shown!.x - at.x, rig.shown!.y - at.y);
    const roll = (frames: number) => {
      let worst = 0;
      for (let i = 0; i < frames; i++) {
        at.x += vel.x / 60;
        at.y += vel.y / 60;
        followBall(rig, cam, { id: "me", at: { ...at }, vel }, 1 / 60);
        stepRig(rig, cam, 0, 1 / 60);
        worst = Math.max(worst, off());
      }
      return worst;
    };
    expect(roll(60)).toBeLessThan(0.5);
    vel.x = -26;
    expect(roll(30)).toBeLessThan(1);
    at.x += 60;
    expect(roll(1), "a portal glides rather than cuts").toBeGreaterThan(40);
    vel.x = vel.y = 0;
    roll(150);
    expect(off()).toBeLessThan(0.1);
    expect(rig.yaw).toBeCloseTo(0.9, 5);
  });

  it("opens facing the next stretch to play, never across a portal or straight at the cup", () => {
    const line = [
      { kind: "roll" as const, from: { x: 0, y: 0 }, to: { x: 0, y: -20 } },
      { kind: "portal" as const, from: { x: 0, y: -20 }, to: { x: 60, y: 40 } },
      { kind: "roll" as const, from: { x: 60, y: 40 }, to: { x: 90, y: 40 } },
    ];
    expect(wayOn(line, { x: 0, y: 0 })).toBeCloseTo(0, 5);
    expect(wayOn(line, { x: 60, y: 40 })).toBeCloseTo(-Math.PI / 2, 5);
    expect(wayOn(undefined, { x: 3, y: 4 })).toBe(0);
  });
});
