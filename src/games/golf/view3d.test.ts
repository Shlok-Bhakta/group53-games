import { describe, expect, it } from "vitest";
import { acrossGround, ballUnder, facing, newRig, PITCH, project, stepRig, unproject } from "./view3d";

const settled = (yaw: number, pitch: number) => {
  const rig = newRig();
  Object.assign(rig, { on: true, k: 1, yaw, toYaw: yaw, pitch, toPitch: pitch });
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
    const flat = () => 0;
    const rival = { x: 12, y: 14, r: 0.38, z: 0, mode: "aim" };
    for (const pitch of [PITCH.least, PITCH.play]) {
      const rig = settled(0.4, pitch);
      const tap = project(rig, rival, rival.r);
      const behind = unproject(rig, tap, flat);
      expect(Math.hypot(behind.x - rival.x, behind.y - rival.y)).toBeGreaterThan(0.5);
      expect(ballUnder(rig, tap, [rival], flat)).toBe(rival);
      expect(ballUnder(rig, { x: tap.x + 30, y: tap.y }, [rival], flat)).toBeUndefined();
      expect(ballUnder(rig, tap, [{ ...rival, mode: "sunk" }], flat)).toBeUndefined();
    }
  });

  it("starts out exactly where the flat view was", () => {
    const rig = newRig();
    stepRig(rig, { x: 10, y: 20, s: 16, ox: 195, oy: 400 }, 0, 0);
    const p = project(rig, { x: 12, y: 21 }, 5);
    expect(p.x).toBeCloseTo(195 + 32, 5);
    expect(p.y).toBeCloseTo(400 + 16, 5);
  });
});
