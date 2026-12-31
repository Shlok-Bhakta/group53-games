import * as THREE from "three";
import { poseOf, SAIL_SHUTS, type Mover } from "../../../convex/golf/engine";
import { box, group, part, rod, shadowed } from "./models3d";
import type { CoursePalette } from "./palette";

export type Windmill = Extract<Mover, { kind: "windmill" }>;

const POST = 0.9;
const LINTEL = 1.7;
const ROOF = 4.2;
const HUB = 3.1;
const REACH = HUB - 0.15;
const SAIL = 0.95;
const FRONT = 1.05;
const GATE_WARNS = 0.3;
const GATE_UP = 0.08;

const turned = (a: number) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));

export function windmillPose(m: Windmill, t: number) {
  const pose = poseOf(m, t);
  const spin = (pose.kind === "windmill" ? pose.angle : 0) + Math.PI;
  const step = (Math.PI * 2) / m.arms;
  const lowest = Math.min(...Array.from({ length: m.arms }, (_, k) => Math.abs(turned(spin + k * step))));
  const gate = Math.min(1, Math.max(0, 1 - (lowest - SAIL_SHUTS) / GATE_WARNS));
  return { spin, lowest, gate };
}

export function windmillModel(m: Windmill, C: CoursePalette) {
  const [a, b] = m.mouth;
  const wide = Math.hypot(b.x - a.x, b.y - a.y);
  const body = new THREE.CylinderGeometry(wide * 0.36, wide * 0.72, ROOF - LINTEL, 4).rotateY(Math.PI / 4).scale(1, 1, 0.55);
  const roof = new THREE.ConeGeometry(wide * 0.5, 1.3, 4).rotateY(Math.PI / 4).scale(1, 1, 0.7);
  const model = group(
    ...[-1, 1].map((s) => part(box(POST, LINTEL, 1.3), C.railLine, s * (wide / 2 + POST / 2), LINTEL / 2, 0)),
    part(box(wide + POST * 2, 0.35, 1.5), C.woodLine, 0, LINTEL, 0),
    part(body, C.rail, 0, (LINTEL + ROOF) / 2, 0),
    part(roof, C.bumper, 0, ROOF + 0.6, 0),
  );

  const gate = group(
    part(box(wide, LINTEL, 0.4), C.bumper, 0, -LINTEL / 2, 0),
    ...[0.3, 0.75].map((up) => part(box(wide, 0.16, 0.46), C.rail, 0, up * LINTEL - LINTEL, 0)),
  );
  gate.position.y = LINTEL;

  const sails = group(part(new THREE.SphereGeometry(0.35, 8, 6), C.box));
  for (let k = 0; k < m.arms; k++) {
    const sail = group(
      part(box(0.16, REACH, 0.12), C.woodLine, 0, -REACH / 2, 0),
      part(box(SAIL, REACH * 0.74, 0.08), C.wood, 0, -REACH * 0.6, 0),
    );
    sail.rotation.z = (k * Math.PI * 2) / m.arms;
    sails.add(sail);
  }
  sails.position.set(0, HUB, FRONT);

  model.add(gate, part(rod(0.12, 0.12, FRONT), C.woodLine, 0, HUB, FRONT / 2).rotateX(Math.PI / 2), sails);
  model.rotation.y = -Math.atan2(b.y - a.y, b.x - a.x);

  const move = (t: number) => {
    const pose = windmillPose(m, t);
    sails.rotation.z = pose.spin;
    gate.scale.y = Math.max(GATE_UP, pose.gate);
  };
  return { model: shadowed(model), sails, gate, move };
}
