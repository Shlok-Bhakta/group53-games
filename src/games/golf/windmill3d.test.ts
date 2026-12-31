import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { poseOf } from "../../../convex/golf/engine";
import { PALETTE } from "./palette";
import { windmillModel, windmillPose, type Windmill } from "./windmill3d";

const mill = (arms: number, turn = 0): Windmill => ({
  kind: "windmill",
  hub: { x: 10, y: 20 },
  L: 4.2,
  arms,
  omega: 1.1,
  mouth: [-1.5, 1.5].map((s) => ({ x: 10 + s * Math.cos(turn), y: 20 + s * Math.sin(turn) })) as Windmill["mouth"],
  height: 3,
});
const closed = (m: Windmill, t: number) => {
  const pose = poseOf(m, t);
  return pose.kind === "windmill" && pose.closed;
};
const times = Array.from({ length: 1200 }, (_, i) => i * 0.01);

describe("a windmill in 3D", () => {
  it.each([3, 4])("with %i sails has the gate right down whenever a ball bounces, and a sail in the doorway", (arms) => {
    const m = mill(arms);
    const { sails, gate, move } = windmillModel(m, PALETTE);
    const tips = sails.children.filter((o) => o instanceof THREE.Group);
    let shut = 0;
    for (const t of times) {
      if (!closed(m, t)) continue;
      shut++;
      move(t);
      expect(gate.scale.y).toBe(1);
      const lowest = Math.min(...tips.map((s) => -Math.cos(s.rotation.z + sails.rotation.z)));
      expect(lowest).toBeLessThan(-0.93);
    }
    expect(shut).toBeGreaterThan(100);
  });

  it.each([3, 4])("with %i sails lifts the gate clear between sails", (arms) => {
    const m = mill(arms);
    const open = times.filter((t) => windmillPose(m, t).gate === 0);
    expect(open.length).toBeGreaterThan(100);
    for (const t of open) expect(closed(m, t)).toBe(false);
  });

  it.each([0, 1, 2.5, -2])("turned by %d, faces its sails to the side the ball comes from", (turn) => {
    const { model, sails } = windmillModel(mill(3, turn), PALETTE);
    model.updateMatrixWorld(true);
    const at = sails.getWorldPosition(new THREE.Vector3());
    expect(at.x * -Math.sin(turn) + at.z * Math.cos(turn)).toBeGreaterThan(1);
  });
});
