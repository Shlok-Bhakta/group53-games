import * as THREE from "three";
import {
  activeWind,
  BALL_R,
  CUP_R,
  CUP_SAFE_R,
  LASER_R,
  PAD_SAFE_R,
  poseOf,
  rng,
  type Course,
  type Mover,
  type Patch,
  type Sim,
  type Vec,
  type World,
} from "../../../convex/golf/engine";
import { aimSunSpots, color, godRay, PixelView, stepGodRay, SUN_DIR, sunSpots, toon, unlit, type GodRay } from "@/pixel3d";
import { landscape, lookOf, RAIL_H, type Prop3d } from "./land3d";
import { WildLife } from "./live3d";
import { forgetMaterials, freeModel, fuse, painted, part, shadowed, Strokes } from "./models3d";
import { FX, PALETTE, PLAIN, TOYS, type CoursePalette, type Look } from "./palette";
import { drawItemMark } from "./wildart";
import { rampLift, RISE, terrainOf, type Terrain } from "./terrain";
import { allCups, CONFETTI, drawPull, ease, flameK, holeArrow, nearestCup, popIn, worldText, type Frame, type Fx } from "./toy";
import { ballUnder, project, tiltOf, type Rig } from "./view3d";
import { drifter, gustAt, wispGap, wisps, WISPS } from "./wind";

const ART_ACROSS = 230;
const DIST = 160;
const FAR = 420;
const SPARE = 40;
const SPOTS = 3;
const BEAMS = { least: 1, most: 5, area: 1400, apart: 16, clear: 5, pool: 0.3 };
const SHADE_SPAN = 26;
const OFF_RAMP = 7;
const POLE = 3.1;
const STEEPEST = Math.PI / 2 - 0.003;

type BallModel = {
  group: THREE.Group;
  skin: THREE.Mesh;
  ghost: THREE.Mesh;
  shade: THREE.Mesh;
  bubble: THREE.Mesh;
  last: Vec | null;
  lift: number;
  ring: string;
  sim: Sim;
};
type Moving = (t: number) => void;
type Flag = { group: THREE.Group; cloth: THREE.Mesh; up: number };
type Placed = { group: THREE.Group; seen: number };

function ballSkin(ring: string) {
  const el = document.createElement("canvas");
  el.width = 64;
  el.height = 32;
  const g = el.getContext("2d")!;
  g.fillStyle = PLAIN.white;
  g.fillRect(0, 0, 64, 32);
  g.fillStyle = ring;
  g.fillRect(0, 12, 64, 8);
  g.fillRect(6, 0, 7, 32);
  const t = new THREE.CanvasTexture(el);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = t.minFilter = THREE.NearestFilter;
  return t;
}

function boxSkin(C: CoursePalette, holds?: string) {
  const el = document.createElement("canvas");
  el.width = el.height = 32;
  const g = el.getContext("2d")!;
  g.fillStyle = C.boxInk;
  g.fillRect(0, 0, 32, 32);
  g.fillStyle = C.box;
  g.fillRect(3, 3, 26, 26);
  g.fillStyle = PLAIN.white;
  if (holds) drawItemMark(g, holds, 16, 16, 18, C.box);
  for (const [x, y, w, h] of holds
    ? []
    : [
        [10, 7, 12, 4],
        [19, 9, 4, 7],
        [14, 14, 7, 4],
        [14, 16, 4, 4],
        [14, 22, 4, 4],
      ])
    g.fillRect(x, y, w, h);
  const t = new THREE.CanvasTexture(el);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter;
  return t;
}

export class GolfScene {
  readonly land: Terrain;
  private readonly view: PixelView;
  private readonly scene = new THREE.Scene();
  private readonly look: Look;
  private readonly time = { value: 0 };
  private readonly rays: GodRay[] = [];
  private readonly rayAt: THREE.Vector3[] = [];
  private readonly spots: THREE.SpotLight[];
  private readonly sun: THREE.DirectionalLight;
  private readonly flash: THREE.PointLight;
  private readonly movers: Moving[] = [];
  private readonly bumpers: THREE.Group[] = [];
  private readonly boxes: THREE.Mesh[] = [];
  private readonly flags: Flag[] = [];
  private readonly mines: THREE.Group[] = [];
  private readonly balls = new Map<string, BallModel>();
  private readonly placed = new Map<string, Placed>();
  private readonly bobbing: THREE.Object3D[];
  private readonly strokes: Strokes;
  private readonly props: (Prop3d | null)[];
  private readonly wild: WildLife | null;
  private readonly machines: THREE.Group[] = [];
  private stage: THREE.Object3D;
  private readonly drift = drifter();
  private readonly pennants: THREE.Mesh[] = [];
  private frames = 0;
  private sized = "";
  readonly ready: Promise<void>;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly course: Course,
    world: World,
    private readonly motion: number,
  ) {
    this.stage = this.scene;
    const look = (this.look = lookOf(course.theme));
    const C = look.course;
    this.land = terrainOf(course);
    this.view = new PixelView(canvas, { ink: look.ink, across: ART_ACROSS });
    this.view.camera.far = FAR;
    this.view.renderer.shadowMap.enabled = true;
    this.view.renderer.shadowMap.type = THREE.BasicShadowMap;
    this.scene.background = color(look.void);
    this.scene.add(new THREE.AmbientLight(color(look.ambient), look.ambientPower));
    const sun = (this.sun = new THREE.DirectionalLight(color(look.sun), look.sunPower));
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.bias = -0.004;
    sun.shadow.normalBias = 0.05;
    this.scene.add(sun, sun.target);
    this.spots = sunSpots(SPOTS, look.sun);
    for (const s of this.spots) this.scene.add(s, s.target);
    this.flash = new THREE.PointLight(color(C.pad), 0, 14, 1);
    this.scene.add(this.flash);

    const { group, sea, props, molten } = landscape(course, world, this.land, this.time);
    this.props = props;
    this.scene.add(group);
    this.bobbing = group.children.filter((o) => o.userData.bob !== undefined);
    for (const o of this.bobbing) o.userData.y = o.position.y;

    const r = rng(Math.round(course.tee.x * 37 + course.cup.y * 11));
    const tries = Array.from({ length: 60 }, () => ({ x: r() * course.w, y: r() * course.h }));
    const inPlay = [course.tee, course.cup];
    for (const p of tries) {
      if (!look.shaftPower || this.rays.length >= Math.min(BEAMS.most, BEAMS.least + Math.round((course.w * course.h) / BEAMS.area))) break;
      if (inPlay.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < BEAMS.clear)) continue;
      const i = Math.round((p.y - this.land.y0) / this.land.step) * this.land.cols + Math.round((p.x - this.land.x0) / this.land.step);
      if (!this.land.land[i] || this.rayAt.some((q) => Math.hypot(q.x - p.x, q.z - p.y) < BEAMS.apart)) continue;
      const ray = godRay(look, r, 1.3);
      ray.group.position.set(p.x, this.ground(p), p.y);
      this.rays.push(ray);
      this.rayAt.push(ray.group.position);
      this.scene.add(ray.group);
    }

    this.strokes = new Strokes(this.land, motion);
    this.scene.add(...this.strokes.meshes);
    this.wild = course.wild ? new WildLife(course, this.land, sea, this.scene, this.strokes, this.time, motion, molten) : null;

    for (const b of course.bumpers) this.bumpers.push(this.stand(this.bumper(b.r), b.at));
    const skins = new Map<string, THREE.Material>();
    const skinFor = (holds?: string) => {
      const had = skins.get(holds ?? "");
      if (had) return had;
      const skin = toon(PLAIN.white, { map: boxSkin(C, holds) });
      skins.set(holds ?? "", skin);
      return skin;
    };
    for (const [i, b] of course.boxes.entries()) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(1.05, 1.05, 1.05), skinFor(course.wild?.stock?.[i]));
      m.castShadow = true;
      this.boxes.push(m);
      this.stand(m, b);
    }
    for (const k of allCups(course)) this.flags.push(this.flag(k));
    for (const m of course.movers) {
      const machine = new THREE.Group();
      this.scene.add(machine);
      this.machines.push(machine);
      this.stage = machine;
      this.movers.push(this.mover(m));
    }
    this.stage = this.scene;
    for (const [a, b] of course.gates ?? [])
      for (const p of [a, b])
        this.stand(shadowed(part(new THREE.CylinderGeometry(0.42, 0.48, RAIL_H * 1.7, 10), C.rail, 0, RAIL_H * 0.85, 0)), p, true);
    for (const pair of course.portals)
      for (const p of pair.oneWay ? [] : [pair.a, pair.b]) {
        const disc = new THREE.Mesh(new THREE.CircleGeometry(0.95, 20).rotateX(-Math.PI / 2), unlit(C.portal));
        disc.position.y = 0.05;
        this.stand(disc, p, true);
      }
    for (const k of course.checkpoints ?? []) {
      const g = new THREE.Group();
      const pennant = new THREE.Mesh(new THREE.ConeGeometry(0.4, 1.1, 3).rotateZ(-Math.PI / 2), toon(C.rail));
      pennant.position.set(0.6, 2, 0);
      pennant.scale.z = 0.25;
      g.add(part(new THREE.CylinderGeometry(0.08, 0.08, 2.4, 6), FX.checkpointPole, 0, 1.2, 0), pennant);
      this.pennants.push(pennant);
      this.stand(shadowed(g), k);
    }
    this.strokes.end();
    this.ready = this.warm();
  }

  private async warm() {
    this.view.look3d(new THREE.Vector3(0, 0.7, 0.7).multiplyScalar(DIST));
    await this.view.compile(this.scene).catch(() => undefined);
  }

  ground = (p: Vec) => this.land.at(p.x, p.y);
  private floor = (b: Sim, p: Vec) => (b.ride && this.wild ? this.wild.deck(b.ride.i, b.t) : this.ground(p));

  private stand<T extends THREE.Object3D>(o: T, at: Vec, keepY = false): T {
    if (keepY) o.position.set(at.x, o.position.y + this.ground(at), at.y);
    else o.position.set(at.x, this.ground(at), at.y);
    this.stage.add(o);
    return o;
  }

  private bumper(r: number) {
    const C = this.look.course;
    const g = new THREE.Group();
    g.add(
      part(new THREE.CylinderGeometry(r * 0.86, r, 0.75, 18), C.bumper, 0, 0.37, 0),
      part(new THREE.CylinderGeometry(r * 1.04, r * 1.04, 0.24, 18), C.bumperRing, 0, 0.58, 0),
      part(new THREE.SphereGeometry(r * 0.72, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.55, 1), C.bumper, 0, 0.72, 0),
    );
    const whole = new THREE.Group();
    whole.add(shadowed(new THREE.Mesh(fuse(g), painted())));
    return whole;
  }

  private flag(at: Vec): Flag {
    const C = this.look.course;
    const g = new THREE.Group();
    const cloth = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.95, 8, 1).translate(0.75, 0, 0), toon(C.flag, { side: THREE.DoubleSide }));
    cloth.position.y = POLE - 0.5;
    cloth.castShadow = true;
    g.add(
      part(new THREE.CylinderGeometry(0.075, 0.075, POLE, 6), C.rail, 0, POLE / 2, 0),
      part(new THREE.SphereGeometry(0.15, 8, 6), C.box, 0, POLE, 0),
      cloth,
    );
    this.stand(shadowed(g), at);
    return { group: g, cloth, up: 0 };
  }

  private mover(m: Mover): Moving {
    const C = this.look.course;
    const bar = (L: number, w: number) => {
      const g = new THREE.Group();
      g.add(part(new THREE.BoxGeometry(L, 0.34, w), C.rail, L / 2, 0.5, 0));
      for (let x = 0.8; x < L; x += 1.4) g.add(part(new THREE.BoxGeometry(0.4, 0.38, w * 1.06), C.bumper, x, 0.5, 0));
      return g;
    };
    if (m.kind === "spinner") {
      const g = new THREE.Group();
      g.add(
        part(new THREE.CylinderGeometry(m.w * 0.9, m.w * 1.1, 1.1, 10), C.wood, 0, 0.5, 0),
        part(new THREE.SphereGeometry(m.w * 0.7, 8, 6), C.box, 0, 1.1, 0),
      );
      for (let k = 0; k < m.arms; k++) {
        const arm = bar(m.L, m.w);
        arm.rotation.y = (-k * Math.PI * 2) / m.arms;
        g.add(arm);
      }
      this.stand(shadowed(g), m.at);
      return (t) => {
        const pose = poseOf(m, t);
        if (pose.kind === "spinner") g.rotation.y = -pose.angle;
      };
    }
    if (m.kind === "sweeper") {
      const g = bar(m.L, m.w);
      g.add(part(new THREE.CylinderGeometry(m.w * 1.1, m.w * 1.3, 1.1, 10), C.wood, 0, 0.5, 0));
      this.stand(shadowed(g), m.at);
      return (t) => {
        const pose = poseOf(m, t);
        if (pose.kind === "sweeper") g.rotation.y = -pose.angle;
      };
    }
    if (m.kind === "slider") {
      const { x, y } = m.size,
        tall = 1.15;
      const g = new THREE.Group();
      g.add(part(new THREE.BoxGeometry(x, tall, y), C.wood, 0, tall / 2, 0));
      for (const sx of [-1, 1])
        for (const sz of [-1, 1])
          g.add(part(new THREE.BoxGeometry(0.22, tall + 0.08, 0.22), C.woodLine, (sx * (x - 0.16)) / 2, tall / 2, (sz * (y - 0.16)) / 2));
      g.add(
        part(new THREE.BoxGeometry(x * 0.94, 0.1, 0.2), C.woodLine, 0, tall, 0),
        part(new THREE.BoxGeometry(0.2, 0.1, y * 0.94), C.woodLine, 0, tall, 0),
      );
      this.stand(shadowed(g), m.a);
      return (t) => {
        const pose = poseOf(m, t);
        if (pose.kind === "slider") g.position.set(pose.at.x, this.ground(pose.at), pose.at.y);
      };
    }
    if (m.kind === "door") {
      const slabs = [m.a, m.b].map(() => shadowed(part(new THREE.BoxGeometry(1, RAIL_H * 1.3, 0.6), C.bumper)));
      const mid = { x: (m.a.x + m.b.x) / 2, y: (m.a.y + m.b.y) / 2 };
      for (const s of slabs) this.stage.add(s);
      return (t) => {
        const pose = poseOf(m, t);
        if (pose.kind !== "door") return;
        [m.a, m.b].forEach((post, i) => {
          const s = slabs[i];
          const dx = (mid.x - post.x) * pose.k,
            dy = (mid.y - post.y) * pose.k;
          s.visible = pose.k > 0.02;
          s.scale.x = Math.max(0.01, Math.hypot(dx, dy));
          s.rotation.y = -Math.atan2(dy, dx);
          s.position.set(post.x + dx / 2, this.ground(mid) + RAIL_H * 0.65, post.y + dy / 2);
        });
      };
    }
    return this.windmill(m);
  }

  private windmill(m: Extract<Mover, { kind: "windmill" }>): Moving {
    const C = this.look.course;
    const [a, b] = m.mouth;
    const wide = Math.hypot(b.x - a.x, b.y - a.y);
    const g = new THREE.Group();
    const post = 0.9,
      lintel = 1.7,
      top = 4.2;
    for (const s of [-1, 1]) g.add(part(new THREE.BoxGeometry(post, lintel, 1.3), C.railLine, s * (wide / 2 + post / 2), lintel / 2, 0));
    const body = new THREE.CylinderGeometry(wide * 0.36, wide * 0.72, top - lintel, 4).rotateY(Math.PI / 4).scale(1, 1, 0.55);
    g.add(
      part(new THREE.BoxGeometry(wide + post * 2, 0.35, 1.5), C.woodLine, 0, lintel, 0),
      part(body, C.rail, 0, (lintel + top) / 2, 0),
      part(new THREE.ConeGeometry(wide * 0.5, 1.3, 4).rotateY(Math.PI / 4).scale(1, 1, 0.7), C.bumper, 0, top + 0.6, 0),
    );
    const hub = new THREE.Group();
    const high = 3.1,
      reach = high - 0.15;
    for (let k = 0; k < m.arms; k++) {
      const sail = new THREE.Group();
      sail.add(
        part(new THREE.BoxGeometry(0.16, reach, 0.12), C.woodLine, 0, -reach / 2, 0),
        part(new THREE.BoxGeometry(0.95, reach * 0.74, 0.08), C.wood, 0.4, -reach * 0.6, 0),
      );
      sail.rotation.z = (k * Math.PI * 2) / m.arms;
      hub.add(sail);
    }
    hub.add(part(new THREE.SphereGeometry(0.35, 8, 6), C.box));
    const across = Math.atan2(b.y - a.y, b.x - a.x);
    const toTee = -(this.course.tee.x - m.hub.x) * Math.sin(across) + (this.course.tee.y - m.hub.y) * Math.cos(across);
    const front = toTee > 0 ? 1 : -1;
    hub.position.set(0, high, front * 1.05);
    g.add(hub);
    g.rotation.y = -across;
    this.stand(shadowed(g), m.hub);
    return (t) => {
      const pose = poseOf(m, t);
      if (pose.kind === "windmill") hub.rotation.z = pose.angle;
    };
  }

  private ball(key: string, ring: string, sim: Sim): BallModel {
    const had = this.balls.get(key);
    if (had && had.ring === ring) return had;
    if (had) this.dropBall(had);
    const geo = new THREE.SphereGeometry(1, 18, 12);
    const map = ballSkin(ring);
    const skin = new THREE.Mesh(geo, toon(PLAIN.white, { map, emissive: color(PLAIN.white), emissiveMap: map, emissiveIntensity: 0.22 }));
    const ghost = new THREE.Mesh(geo, unlit(ring, { depthFunc: THREE.GreaterDepth, depthWrite: false }));
    ghost.renderOrder = 1;
    skin.renderOrder = 2;
    const bubble = new THREE.Mesh(geo, unlit(this.look.course.shield, { transparent: true, opacity: 0.35, depthWrite: false }));
    const shade = new THREE.Mesh(
      new THREE.CircleGeometry(1, 16).rotateX(-Math.PI / 2),
      unlit(PLAIN.black, { transparent: true, opacity: 0.34, depthWrite: false }),
    );
    const group = new THREE.Group();
    group.add(skin, ghost, bubble);
    this.scene.add(group, shade);
    const made: BallModel = { group, skin, ghost, shade, bubble, last: null, lift: 0, ring, sim };
    this.balls.set(key, made);
    return made;
  }

  private dropBall(b: BallModel) {
    this.scene.remove(b.group, b.shade);
    freeModel(b.group);
    freeModel(b.shade);
    const skin = b.skin.material as THREE.MeshToonMaterial;
    skin.map?.dispose();
    for (const m of [skin, b.ghost.material, b.bubble.material, b.shade.material] as THREE.Material[]) m.dispose();
  }

  private drawBall(key: string, b: Sim, at: Vec, ring: string, t: number, dt: number, outV: Vec | undefined, spawn: number) {
    const m = this.ball(key, ring, b);
    m.sim = b;
    const { course: c, look } = this;
    m.group.visible = m.shade.visible = true;
    const p = { ...at };
    const r = b.r;
    let size = r * spawn;
    const ramp = rampLift(c, at);
    m.lift = ramp > 0 && b.z <= 0 ? ramp : m.lift * Math.exp(-dt * OFF_RAMP);
    const floor = this.floor(b, p);
    let y = floor + b.z * RISE + m.lift + r;
    let buried = false;
    if (b.mode === "sunk") {
      const cup = nearestCup(c, b);
      const k = Math.min(1, b.modeT / 0.5);
      const ox = b.x - cup.x,
        oy = b.y - cup.y;
      const a = Math.atan2(oy, ox) + ease(k) * Math.PI * 2.5,
        rr = Math.hypot(ox, oy) * (1 - ease(k) * 0.8);
      p.x = cup.x + Math.cos(a) * rr;
      p.y = cup.y + Math.sin(a) * rr;
      y = this.ground(cup) + r - k * k * 1.5;
      buried = true;
      if (k >= 1) m.group.visible = false;
    } else if (b.mode === "out") {
      const k = b.modeT;
      const blown = b.outGround === null;
      p.x += (outV?.x ?? 0) * k * 0.7;
      p.y += (outV?.y ?? 0) * k * 0.7;
      y += 1.5 * k - 13 * k * k;
      buried = true;
      if (blown || k > 0.95) m.group.visible = false;
      size *= 1 - Math.max(0, k - 0.6) * 1.6;
    }
    if (size <= 0.01) m.group.visible = false;
    m.group.position.set(p.x, y, p.y);
    if (m.last) {
      const dx = p.x - m.last.x,
        dy = p.y - m.last.y,
        d = Math.hypot(dx, dy);
      if (d > 1e-4 && d < 3)
        m.skin.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(dy / d, 0, -dx / d), d / r));
    }
    m.last = p;
    m.skin.scale.setScalar(size);
    m.ghost.scale.setScalar(size * 0.96);
    m.ghost.visible = !buried;
    const seeThrough = b.shot === "phase" || b.armed === "phase";
    const mat = m.skin.material as THREE.MeshToonMaterial;
    if (mat.transparent !== seeThrough) {
      mat.transparent = seeThrough;
      mat.opacity = seeThrough ? 0.5 : 1;
      mat.needsUpdate = true;
    }
    const shield = b.t < b.shieldUntil && (b.shieldUntil - b.t > 1.2 || Math.sin(t * 30) > 0);
    const frozen = b.t < b.frozenUntil;
    const slimed = !!b.slimed && !shield && !frozen;
    m.bubble.visible = shield || frozen || slimed;
    m.bubble.scale.setScalar(size * (frozen ? 1.9 : slimed ? 1.28 + Math.sin(t * 6) * 0.05 : 2.1 + Math.sin(t * 5) * 0.08));
    const skinned = m.bubble.material as THREE.MeshBasicMaterial;
    skinned.color.set(slimed ? TOYS.slime : look.course.shield);
    skinned.opacity = slimed ? 0.75 : 0.35;
    m.shade.visible = !buried && m.group.visible;
    m.shade.position.set(p.x, floor + 0.07, p.y);
    m.shade.scale.setScalar(size * (1.15 + b.z * 0.12));
    if (buried) return;
    if (b.z > 0.35) this.strokes.air.add(p.x, floor + (b.z * RISE) / 2, p.y, 0.07, b.z * RISE, 0.07, PLAIN.white);
    if (b.spared) this.strokes.circle(p, size * 1.6, look.course.shield, 0.12, 0.9);
    if (b.chill) this.strokes.circle(p, size * 1.7, FX.iceCubeEdge, 0.12, 0.5);
    if (b.t < b.stunUntil)
      for (let k = 0; k < 3; k++) {
        const a = t * 5 + (k * Math.PI * 2) / 3;
        this.strokes.glow.add(
          p.x + Math.cos(a) * r * 1.9,
          y + r * 1.6,
          p.y + Math.sin(a) * r * 1.9,
          0.2,
          0.2,
          0.2,
          look.course.stun,
          t * 4,
          t * 3,
        );
      }
    if (b.armed && b.armed !== "phase") {
      const tint = b.armed === "rocket" ? FX.rocket : look.course.box;
      for (let k = 0; k < 7; k++) {
        const ph = (t * 1.1 + k * 0.143) % 1,
          a = k * 0.9 + t * 1.5;
        this.strokes.glow.add(
          p.x + Math.cos(a) * r * 1.8,
          y - r + ph * 1.4,
          p.y + Math.sin(a) * r * 1.8,
          0.13 * (1 - ph),
          0.13 * (1 - ph),
          0.13 * (1 - ph),
          tint,
          a,
        );
      }
    }
    const flame = flameK(b);
    if (flame > 0.02) {
      const speed = Math.hypot(b.vx, b.vy) || 1;
      for (let k = 0; k < 12; k++) {
        const back = (k / 12) * (1 + 3 * flame) + 0.3,
          s = (1 - k / 12) * 0.5 * flame;
        const wag = Math.sin(t * 40 + k * 1.9) * 0.14;
        this.strokes.glow.add(
          p.x - (b.vx / speed) * back + wag,
          y + wag,
          p.y - (b.vy / speed) * back - wag,
          s,
          s,
          s,
          FX.flameLayers[Math.min(2, Math.floor((12 - k) / 4))][0],
          k,
          t * 9 + k,
        );
      }
    }
  }

  private effects(fx: Fx[], t: number) {
    const C = this.look.course;
    let flash = 0;
    for (const e of fx) {
      const age = t - e.t;
      if (age < 0) continue;
      const base = this.land.at(e.x, e.y);
      const r = rng(e.seed);
      const burst = (n: number, life: number, speed: number, up: number, size: number, tint: (i: number) => string, fall = 12) => {
        const k = age / life;
        if (k > 1) return;
        for (let i = 0; i < n; i++) {
          const a = r() * Math.PI * 2,
            v = speed * (0.4 + r() * 0.6),
            lift = up * (0.5 + r() * 0.7),
            s = size * (0.6 + r() * 0.8) * (1 - k * k);
          const y = Math.max(0.08, 0.3 + lift * age - (fall * age * age) / 2);
          this.strokes.glow.add(e.x + Math.cos(a) * v * age, base + y, e.y + Math.sin(a) * v * age, s, s, s, tint(i), a, age * 8 + i);
        }
      };
      switch (e.kind) {
        case "ring":
        case "splash": {
          const k = age / 0.5,
            big = e.big ?? 1;
          if (k < 1) this.strokes.circle(e, (0.5 + ease(k) * 1.7) * big, e.color ?? C.rail, 0.2 * (1 - k) * Math.sqrt(big));
          if (e.color === PALETTE.foam) burst(12, 0.7, 2.4, 6, 0.2, () => C.foam, 16);
          break;
        }
        case "puff":
          burst(6, 0.45, 2, 1.4, 0.24, () => e.color ?? C.rail, 2);
          break;
        case "spark":
          burst(16, 0.8, 5, 6, 0.2, () => e.color ?? C.box);
          break;
        case "confetti":
          burst(44, 1.9, 3.6, 8.5, 0.2, (i) => CONFETTI[i % CONFETTI.length], 9);
          break;
        case "boxpop":
          burst(14, 0.6, 4, 5, 0.34, (i) => (i % 3 ? C.box : PLAIN.white));
          break;
        case "boom": {
          const big = e.color === "big" ? 1.7 : 1;
          const k = age / 0.65;
          if (k > 1) break;
          flash = Math.max(flash, (1 - k) * 30 * big);
          this.flash.position.set(e.x, base + 1.8, e.y);
          for (let i = 0; i < 26; i++) {
            const a = r() * Math.PI * 2,
              tilt = r() * 1.4,
              d = ease(k) * LASER_R * 0.62 * big * (0.35 + r() * 0.7);
            const s = (0.55 + r() * 0.7) * big * (1 - k) ** 0.8;
            const hot = k + r() * 0.35;
            const tint = hot < 0.25 ? FX.blast : hot < 0.55 ? C.pad : hot < 0.85 ? FX.pop : C.mine;
            this.strokes.glow.add(
              e.x + Math.cos(a) * Math.cos(tilt) * d,
              base + 0.3 + Math.sin(tilt) * d,
              e.y + Math.sin(a) * Math.cos(tilt) * d,
              s,
              s,
              s,
              tint,
              a,
              tilt * 3,
            );
          }
          if (e.color === "big" && k < 0.3) this.strokes.glow.add(e.x, base + 14, e.y, 1.1 * (1 - k * 3), 28, 1.1 * (1 - k * 3), FX.blast);
          break;
        }
        case "tracer":
        case "rail": {
          const k = age / (e.kind === "rail" ? 0.5 : 0.25);
          if (k > 1) break;
          const d = Math.hypot(e.x2 - e.x, e.y2 - e.y);
          this.strokes.glow.add(
            (e.x + e.x2) / 2,
            base + 0.5,
            (e.y + e.y2) / 2,
            d,
            0.22 * (1 - k),
            0.22 * (1 - k),
            e.kind === "rail" ? FX.frost : FX.blast,
            -Math.atan2(e.y2 - e.y, e.x2 - e.x),
          );
          break;
        }
        case "bolt": {
          const k = age / 0.35;
          if (k > 1 || (k > 0.25 && k < 0.45)) break;
          flash = Math.max(flash, 26 * (1 - k));
          this.flash.position.set(e.x, base + 2, e.y);
          for (let i = 0; i < 9; i++)
            this.strokes.glow.add(
              e.x + (i ? (r() - 0.5) * 0.9 : 0),
              base + 0.6 + i * 1.15,
              e.y + (i ? (r() - 0.5) * 0.9 : 0),
              0.24,
              1.3,
              0.24,
              FX.lightning,
            );
          break;
        }
        case "horn":
        case "flash":
        case "frost": {
          const k = age / 0.8;
          if (k < 1)
            this.strokes.circle(e, (e.big ?? 1) * (0.4 + ease(k) * 0.8), e.kind === "frost" ? FX.chill : PLAIN.white, 0.3 * (1 - k));
          if (e.kind === "frost") burst(20, 0.9, 5, 4, 0.26, () => FX.frost, 7);
          break;
        }
        case "label":
          break;
      }
    }
    this.flash.intensity = flash;
  }

  private patches(list: Patch[], now: number, t: number) {
    const C = this.look.course;
    for (const p of list) {
      if (p.until <= now || p.kind === "wind") continue;
      const spot = p.on ? `on${p.on.i}:${p.on.x.toFixed(2)}:${p.on.y.toFixed(2)}` : `${p.x.toFixed(2)}:${p.y.toFixed(2)}`;
      const key = `${p.kind}:${spot}`;
      let had = this.placed.get(key);
      if (!had) {
        const g = new THREE.Group();
        if (p.kind === "bumper") g.add(this.bumper(1));
        else if (p.kind === "pad") {
          g.add(part(new THREE.BoxGeometry(2, 0.14, 1.7), C.pad, 0, 0.07, 0));
          if (p.dir) g.rotation.y = -Math.atan2(p.dir.y, p.dir.x);
        } else {
          const r = rng(Math.round(p.x * 13 + p.y * 7));
          const ice = p.kind === "ice";
          const blob = (x: number, y: number, size: number, tint: string, h: number) =>
            g.add(part(new THREE.CylinderGeometry(size, size * 1.03, 0.14, 18), tint, x, h, y));
          blob(0, 0, 0.8, ice ? C.ice : C.honey, 0.02);
          for (let k = 0; k < 5; k++) {
            const a = (k / 5) * 6.28 + r();
            blob(Math.cos(a) * 0.45, Math.sin(a) * 0.45, 0.5, ice ? C.ice : C.honey, 0.01);
          }
          blob(-0.3, -0.25, 0.2, ice ? PLAIN.white : C.honeyLight, 0.04);
        }
        this.stand(shadowed(g), p);
        this.placed.set(key, (had = { group: g, seen: 0 }));
      }
      had.seen = this.frames;
      if (p.on) had.group.position.set(p.x, this.ground(p) + 0.04, p.y);
      if (p.kind !== "pad") had.group.scale.set(p.r, 1, p.r);
      if (p.kind === "pad" && p.dir) this.strokes.chevrons(p, p.dir, 1.8, t, 0.18);
      for (let k = 0; k < (p.uses ?? 0); k++) {
        const a = -Math.PI / 2 + (k - ((p.uses ?? 0) - 1) / 2) * 0.5;
        const x = p.x + Math.cos(a) * (p.r + 0.4),
          y = p.y + Math.sin(a) * (p.r + 0.4);
        this.strokes.glow.add(x, this.land.at(x, y) + 0.2, y, 0.2, 0.2, 0.2, PLAIN.white);
      }
    }
    for (const [key, had] of this.placed)
      if (had.seen !== this.frames) {
        this.scene.remove(had.group);
        freeModel(had.group);
        this.placed.delete(key);
      }
  }

  private weather(f: Frame, t: number, around: Vec, reach: number) {
    const wind = activeWind(f.sim, this.course);
    if (!wind || !this.motion) return;
    const { phase, level } = this.drift(wind.dir, t, gustAt(wind.dir, f.sim.t));
    const { x: ux, y: uy } = wind.dir;
    const u = around.x * ux + around.y * uy,
      v = -around.x * uy + around.y * ux;
    const every = Math.max(1, Math.round(reach / 14));
    const spots = { u0: u - reach, u1: u + reach, v0: v - reach, v1: v + reach };
    const yaw = -Math.atan2(uy, ux);
    if (wispGap(wind.strength, false) <= 0) return;
    for (const w of wisps(spots, wind.strength, phase, level, 0, every)) {
      const thin = 0.11 * w.alpha * Math.min(1, 0.6 + wind.strength * 0.12);
      if (thin < 0.02) continue;
      for (let i = 0; i < 5; i++) {
        const s = i / 4;
        const a = w.head - w.len * (1 - s),
          b = w.y + WISPS.wave * Math.sin(w.wave + s * 3.2);
        const x = a * ux - b * uy,
          y = a * uy + b * ux;
        this.strokes.breeze.add(
          x,
          this.land.at(x, y) + 1.5 + Math.sin(w.wave + s * 2) * 0.2,
          y,
          w.len / 4.2,
          thin * (0.4 + s),
          thin * (0.4 + s),
          PLAIN.white,
          yaw,
        );
      }
    }
  }

  rivalUnder(rig: Rig, p: Vec): Vec | undefined {
    const seen = [...this.balls]
      .filter(([key, m]) => key !== "me" && m.group.visible && m.sim.mode !== "sunk" && m.sim.mode !== "out")
      .map(([, { group, sim }]) => ({
        x: group.position.x,
        y: group.position.z,
        h: group.position.y,
        r: sim.r,
        at: { x: sim.x, y: sim.y },
      }));
    return ballUnder(rig, p, seen)?.at;
  }

  draw(f: Frame, rig: Rig, size: { w: number; h: number }, dt: number) {
    const { course: c } = this;
    const { t, sim } = f;
    const cam = rig.shown!;
    this.frames++;
    this.time.value = t * this.motion;
    const key = `${size.w}x${size.h}`;
    if (key !== this.sized) {
      this.sized = key;
      this.view.resize(size.w, size.h);
    }
    const tilt = tiltOf(rig);
    const { yaw } = tilt;
    const pitch = Math.min(STEEPEST, tilt.pitch);
    const deep = size.h / cam.s / 2 / Math.tan(pitch) + SPARE;
    const away = Math.max(DIST, deep);
    this.view.camera.far = Math.max(FAR, away + deep);
    this.view.look3d(
      new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(away),
    );
    const unit = this.view.artPixel / cam.s;
    this.view.span(unit);
    this.view.edge = Math.max(0.34, (unit * 1.7) / Math.tan(pitch) + 0.12);
    const middle = new THREE.Vector3(cam.x, cam.h, cam.y);
    const target = middle
      .clone()
      .addScaledVector(new THREE.Vector3(1, 0, 0).applyQuaternion(this.view.camera.quaternion), (size.w / 2 - cam.ox) / cam.s)
      .addScaledVector(new THREE.Vector3(0, 1, 0).applyQuaternion(this.view.camera.quaternion), (cam.oy - size.h / 2) / cam.s);

    this.strokes.start();
    const reach = Math.hypot(size.w, size.h / Math.max(0.5, Math.sin(pitch))) / cam.s / 2;
    const span = Math.min(90, Math.max(SHADE_SPAN, reach + 4));
    const shade = this.sun.shadow.camera;
    if (Math.abs(shade.right - span) > 2) {
      shade.left = shade.bottom = -span;
      shade.right = shade.top = span;
      shade.near = 1;
      shade.far = 220;
      shade.updateProjectionMatrix();
    }
    const texel = (span * 2) / 1024;
    const about = new THREE.Vector3(Math.round(cam.x / texel) * texel, 0, Math.round(cam.y / texel) * texel);
    this.sun.target.position.copy(about);
    this.sun.position.copy(SUN_DIR).multiplyScalar(100).add(about);
    aimSunSpots(this.spots, this.rayAt, middle, this.look.sunPower * BEAMS.pool);
    for (const ray of this.rays) stepGodRay(ray, t, this.motion);
    for (const o of this.bobbing)
      o.position.y = (o.userData.y as number) + Math.sin(t * 0.5 + (o.userData.bob as number)) * 0.35 * this.motion;
    this.movers.forEach((move, i) => {
      const broken = !!sim.live?.broken[i];
      this.machines[i].visible = !broken;
      if (broken) this.wild?.smash(c.movers[i], i);
      else move(sim.t);
    });
    this.props.forEach((p, i) => p?.fell(!!sim.live?.felled[i]));
    this.wild?.update(f, t, dt);

    c.bumpers.forEach((b, i) => {
      const g = this.bumpers[i];
      g.visible = !sim.gone[i];
      const age = t - (f.hits.get(i) ?? -9);
      const k = age < 0.45 ? Math.exp(-age * 9) * Math.cos(age * 30) : 0;
      g.scale.set(1 + k * 0.28, 1 - k * 0.3, 1 + k * 0.28);
      if (g.visible) this.wild?.owner(f, i, b.at, b.r);
    });
    c.boxes.forEach((b, i) => {
      const m = this.boxes[i];
      m.visible = !sim.boxes[i];
      m.position.y = this.ground(b) + 0.85 + Math.sin(t * 2 + i) * 0.13 * this.motion;
      m.rotation.y = t * 0.9 * this.motion + i;
    });
    sim.mines.forEach((m, i) => {
      const g = (this.mines[i] ??= this.mine());
      g.visible = m.live;
      g.position.set(m.x, this.ground(m), m.y);
      if (m.live && Math.sin(t * 5 + m.x) > 0)
        this.strokes.glow.add(m.x, this.ground(m) + 0.5, m.y, 0.26, 0.26, 0.26, this.look.course.mineLight);
    });
    for (let i = sim.mines.length; i < this.mines.length; i++) this.mines[i].visible = false;
    for (const z of c.zones) {
      if (z.kind !== "boost") continue;
      const n = z.poly.length;
      const mid = z.poly.reduce((a, p) => ({ x: a.x + p.x / n, y: a.y + p.y / n }), { x: 0, y: 0 });
      this.strokes.chevrons(mid, z.dir, 2.6, t, 0.12);
    }
    this.patches(sim.patches, sim.t, t);
    (c.checkpoints ?? []).forEach((k, i) => {
      const lit = i <= (sim.cp ?? -1);
      (this.pennants[i].material as THREE.MeshToonMaterial).color.set(lit ? FX.checkpointLit : PLAIN.white);
      this.strokes.circle(k, 1.25, lit ? FX.checkpointLit : PLAIN.white, 0.13, lit ? 1 : 0.55);
    });
    if (sim.home) for (const k of allCups(c)) this.strokes.circle(k, CUP_SAFE_R, PLAIN.white, 0.07, 0.45);
    if (sim.era === 2 && sim.home) this.strokes.circle(sim.home, PAD_SAFE_R, PLAIN.white, 0.07, 0.45);

    const own = f.ball ?? sim;
    const seen = new Set<string>(["me"]);
    if (f.myColor) this.drawBall("me", sim, own, f.myColor, t, dt, f.juice?.outV, popIn((t - (f.juice?.spawn ?? -9)) / 0.35));
    else seen.delete("me");
    (f.others ?? []).forEach((o, i) => {
      const id = `o${i}`;
      seen.add(id);
      this.drawBall(id, o.sim, o.at, o.color, t, dt, { x: o.sim.vx, y: o.sim.vy }, 1);
    });
    for (const [id, m] of this.balls) if (!seen.has(id)) m.group.visible = m.shade.visible = false;

    const alpha = f.trailAlpha ?? 0;
    if (alpha > 0 && f.trail.length > 1)
      for (let i = 1; i < f.trail.length; i++) {
        const a = f.trail[i - 1],
          b = f.trail[i];
        const d = Math.hypot(b.x - a.x, b.y - a.y);
        const k = (i / f.trail.length) * alpha;
        if (d < 3)
          this.strokes.air.add(
            (a.x + b.x) / 2,
            this.land.at(b.x, b.y) + 0.06,
            (a.y + b.y) / 2,
            d,
            0.04,
            BALL_R * 1.3 * k,
            sim.shot === "rocket" ? FX.rocket : (f.myColor ?? PLAIN.white),
            -Math.atan2(b.y - a.y, b.x - a.x),
          );
      }
    this.flagsAt(f, dt);
    this.effects(f.fx, t);
    this.weather(f, t, cam, Math.min(40, reach));
    this.flying(f, t);
    this.aiming(f, t);
    this.strokes.end();

    const at = this.view.onGrid(target);
    this.view.snap(at, target);
    this.view.render(this.scene);
    this.view.slide(at);
  }

  private mine() {
    const C = this.look.course;
    const g = new THREE.Group();
    g.add(part(new THREE.SphereGeometry(0.55, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.75, 1), C.mine));
    for (let k = 0; k < 5; k++)
      g.add(part(new THREE.BoxGeometry(0.16, 0.16, 0.16), C.railLine, Math.cos(k * 1.257) * 0.48, 0.16, Math.sin(k * 1.257) * 0.48));
    this.scene.add(shadowed(g));
    return g;
  }

  private flagsAt(f: Frame, dt: number) {
    const { course: c } = this;
    const { t, sim } = f;
    const balls = [sim, ...(f.others ?? []).map((o) => o.sim)];
    allCups(c).forEach((cup, i) => {
      const flag = this.flags[i];
      const near = Math.min(99, ...balls.filter((b) => b.mode !== "sunk").map((b) => Math.hypot(b.x - cup.x, b.y - cup.y)));
      const pulled = f.flagOut?.get(i);
      const mine = sim.mode === "sunk" && nearestCup(c, sim) === cup;
      const sunk = mine || (pulled !== undefined && t - pulled < 1.4);
      const want = sunk ? 1.6 : near < 2.6 ? 0.55 : 0;
      flag.up += (want - flag.up) * (1 - Math.exp(-dt * 7));
      flag.group.position.y = this.ground(cup) + flag.up * 2.2 - 0.3;
      const wind = activeWind(sim, c);
      flag.group.rotation.y = wind ? -Math.atan2(wind.dir.y, wind.dir.x) : 0.5;
      const pos = flag.cloth.geometry.getAttribute("position");
      const force = 0.12 + (wind?.strength ?? 1) * 0.03;
      for (let k = 0; k < pos.count; k++) {
        const x = pos.getX(k);
        pos.setZ(k, Math.sin(x * 3.4 - t * (4 + (wind?.strength ?? 0)) * this.motion) * force * x);
      }
      pos.needsUpdate = true;
      if (sim.cupScale > 1 && nearestCup(c, sim) === cup) this.strokes.circle(cup, CUP_R * sim.cupScale, this.look.course.box, 0.12);
    });
  }

  private flying(f: Frame, t: number) {
    for (const m of f.air?.missiles ?? []) {
      const yaw = -Math.atan2(m.vy, m.vx),
        d = Math.hypot(m.vx, m.vy) || 1;
      const y = this.ground(m) + 0.9;
      this.strokes.solid.add(m.x, y, m.y, 0.9, 0.3, 0.3, PLAIN.white, yaw);
      for (let k = 1; k < 8; k++)
        this.strokes.glow.add(
          m.x - (m.vx / d) * k * 0.4,
          y,
          m.y - (m.vy / d) * k * 0.4,
          0.3 - k * 0.03,
          0.3 - k * 0.03,
          0.3 - k * 0.03,
          k < 3 ? FX.rocket : FX.rocketSmoke,
          t * 5 + k,
        );
    }
    for (const st of f.air?.storms ?? []) {
      const r = rng(Math.round(st.x * 31 + st.y));
      const y = this.ground(st);
      for (let i = 0; i < 16; i++) {
        const a = r() * 6.28,
          d = Math.sqrt(r()) * st.r;
        this.strokes.solid.add(
          st.x + Math.cos(a) * d,
          y + 7 + r(),
          st.y + Math.sin(a) * d,
          2 + r() * 1.5,
          1.1,
          2 + r() * 1.5,
          this.look.course.cloud,
          a,
        );
      }
      for (let i = 0; i < 40; i++) {
        const a = r() * 6.28,
          d = Math.sqrt(r()) * st.r;
        this.strokes.glow.add(
          st.x + Math.cos(a) * d,
          y + 6.5 - ((t * 9 + r() * 6.5) % 6.5),
          st.y + Math.sin(a) * d,
          0.05,
          0.6,
          0.05,
          this.look.course.waterLight,
        );
      }
    }
  }

  private aiming(f: Frame, t: number) {
    const { sim } = f;
    const own = f.ball ?? sim;
    if (f.aim) {
      const tint = sim.armed === "rocket" ? FX.rocket : PLAIN.white;
      this.strokes.dots(f.aim.line, 0.55, 0.19, tint);
      this.strokes.circle(own, BALL_R + 0.45, tint, 0.16, 1, -Math.PI / 2, f.aim.power * Math.PI * 2);
    }
    for (const st of sim.strikes) {
      const k = Math.max(0, Math.min(1, (st.t - sim.t) / 0.9));
      this.strokes.circle(st, LASER_R * (0.4 + k * 0.6), this.look.course.mineLight, 0.16);
      this.strokes.glow.add(st.x, this.ground(st) + 12, st.y, 0.1 + (1 - k) * 0.2, 24, 0.1 + (1 - k) * 0.2, this.look.course.mineLight);
    }
    if (!f.target?.at) return;
    const { kind, at } = f.target;
    if (kind === "dart" && f.target.path) this.strokes.dots(f.target.path, 0.6, 0.18, PLAIN.white, t * 1.5);
    else if (kind === "line") {
      const d = Math.hypot(at.x - sim.x, at.y - sim.y) || 1,
        L = f.target.range ?? 80;
      this.strokes.dots(
        [sim, { x: sim.x + ((at.x - sim.x) / d) * L, y: sim.y + ((at.y - sim.y) / d) * L }],
        0.6,
        0.18,
        PLAIN.white,
        t * 1.5,
      );
    } else this.strokes.circle(at, f.target.r ?? 0.6, PLAIN.white, 0.14, 0.6);
  }

  overlay(ctx: CanvasRenderingContext2D, f: Frame, rig: Rig) {
    const { dpr, t } = f;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.globalAlpha = 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const { ink } = this.look.course;
    const dark = this.look.course.cup;
    for (const o of f.others ?? []) {
      if (o.sim.mode === "sunk" || o.sim.mode === "out") continue;
      const p = project(rig, o.at, this.ground(o.at) + o.sim.z * RISE + (o.below ? 0 : 1.3));
      worldText(ctx, o.name, p.x, p.y + (o.below ? 16 : -4), 13, ink, dark);
    }
    for (const e of f.fx) {
      if (e.kind !== "label" || t < e.t || t - e.t > 1.2) continue;
      const k = (t - e.t) / 1.2;
      const p = project(rig, e, this.ground(e) + 1.4 + ease(k) * 2);
      ctx.globalAlpha = 1 - Math.max(0, k - 0.6) / 0.4;
      worldText(ctx, e.text, p.x, p.y, 20, e.color ?? this.look.course.box, dark, popIn(Math.min(1, (t - e.t) / 0.25)));
      ctx.globalAlpha = 1;
    }
    if (f.aim) drawPull(ctx, f.aim);
    const cup = nearestCup(this.course, f.sim);
    if (f.inset && f.sim.mode !== "sunk") holeArrow(ctx, f, project(rig, cup, this.ground(cup) + 1));
  }

  dispose() {
    freeModel(this.scene);
    forgetMaterials();
    this.view.dispose();
    this.view.renderer.forceContextLoss();
    this.canvas.style.transform = "";
  }
}
