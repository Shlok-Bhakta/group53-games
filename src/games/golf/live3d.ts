import * as THREE from "three";
import { rng, type Course, type Mover, type Theme, type Vec } from "../../../convex/golf/engine";
import { cleared } from "../../../convex/golf/live";
import {
  deckOf,
  footAt,
  footWalks,
  KEG,
  roadClock,
  roadPace,
  roadUser,
  SURGE,
  surging,
  tideLevel,
  type Live,
  type Traffic,
  type Wild,
} from "../../../convex/golf/wild";
import { vec3, type Clock } from "./fluid3d";
import { box, Crowd, fuse, group, lamp, painted, part, rod, shadowed, type Strokes } from "./models3d";
import { FOG, LAST_BALL_COLOR, PLAIN, PLAIN_FOG, TOYS as T } from "./palette";
import type { Molten } from "./stir3d";
import type { Terrain } from "./terrain";
import type { Frame } from "./toy";
import {
  bigfoot,
  bigSheep,
  cannon,
  keg,
  lookOfUser,
  placeOf,
  planet,
  puff,
  raft,
  scorch,
  streetLight,
  turntable,
  wreck,
  type Beast,
} from "./toys3d";
import { wildLook } from "./wildart";

const FADE = { from: 3.6, over: 2.2, street: 1.2 };
const PUFFS = { looks: 4, spread: 1.32, clear: 4 };
const MOTES = 34;
type User = { tr: Traffic; lane: number; j: number; crowd: Crowd; i: number };
type Moving = (f: Frame, t: number, dt: number) => void;

const heading = (v: Vec) => -Math.atan2(v.y, v.x);
const whole = (m: THREE.BufferGeometry) => shadowed(new THREE.Mesh(m, painted()));

function pull(planets: Wild["planets"], land: Terrain, time: Clock) {
  const g = new THREE.InstancedBufferGeometry();
  const disc = new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2);
  g.index = disc.index;
  g.setAttribute("position", disc.getAttribute("position"));
  g.instanceCount = planets.length;
  g.setAttribute(
    "at",
    new THREE.InstancedBufferAttribute(new Float32Array(planets.flatMap((k) => [k.at.x, land.at(k.at.x, k.at.y) + 0.07, k.at.y, k.r])), 4),
  );
  g.setAttribute("core", new THREE.InstancedBufferAttribute(new Float32Array(planets.map((k) => k.core / k.r)), 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { time },
    vertexShader: `
      attribute vec4 at;
      attribute float core;
      varying vec2 vAt;
      varying float vCore;
      varying float vR;
      void main() {
        vAt = position.xz;
        vCore = core;
        vR = at.w;
        gl_Position = projectionMatrix * viewMatrix * vec4(position.xyz * vec3(at.w, 1.0, at.w) + at.xyz, 1.0);
      }`,
    fragmentShader: `
      uniform float time;
      varying vec2 vAt;
      varying float vCore;
      varying float vR;
      void main() {
        float d = length(vAt);
        float dash = step(0.45, fract(atan(vAt.y, vAt.x) * vR * 0.5 + time * 0.2));
        float rim = step(abs(d - 0.96), 0.09 / vR) * dash;
        float u = fract((d - vCore) / (1.0 - vCore) * 3.0 + time * 0.66);
        float ring = step(u, 0.3 / vR * 3.0) * step(vCore, d);
        if (max(rim, ring) < 0.5) discard;
        gl_FragColor = vec4(1.0, 1.0, 1.0, rim > 0.5 ? 0.75 : 0.42 * d);
      }`,
    transparent: true,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false;
  return mesh;
}

function beacon(tint: string, time: Clock) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { time },
    vertexShader: "varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `
      uniform float time;
      varying vec2 vUv;
      void main() {
        float a = (1.0 - vUv.y) * (0.2 + 0.4 * step(0.6, fract(vUv.y * 2.4 - time * 0.7 + vUv.x * 2.0)));
        gl_FragColor = vec4(${vec3(tint)}, floor(a * 6.0 + 0.5) / 6.0);
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  return new THREE.Mesh(new THREE.CylinderGeometry(0.98, 0.98, 1.9, 18, 1, true).translate(0, 0.95, 0), mat);
}

export class WildLife {
  private readonly acts: Moving[] = [];
  private readonly wrecks = new Map<number, THREE.Object3D>();
  private readonly w: Wild;

  constructor(
    private readonly c: Course,
    private readonly land: Terrain,
    private readonly sea: number | null,
    private readonly scene: THREE.Scene,
    private readonly strokes: Strokes,
    private readonly time: Clock,
    private readonly motion: number,
    private readonly molten: Molten | null,
  ) {
    this.w = c.wild!;
    this.rafts();
    this.traffic();
    this.cannons();
    this.planets();
    this.kegs();
    this.foot();
    this.lights();
    this.fog();
    this.portals();
    this.motes();
    if (molten) this.acts.push(({ sim }, t) => this.melt(sim.live, sim.t, t));
    if (this.w.trace) this.acts.push(({ sim }, t) => this.trails(sim.live, t));
  }

  private h = (p: Vec) => this.land.at(p.x, p.y);

  private add<O extends THREE.Object3D>(o: O): O {
    this.scene.add(o);
    return o;
  }

  deck(i: number, t: number) {
    const p = this.w.platforms[i];
    if (p.kind === "disc") return this.h(p.at);
    const { at } = deckOf(p, t);
    const k = Math.hypot(at.x - p.a.x, at.y - p.a.y) / (Math.hypot(p.b.x - p.a.x, p.b.y - p.a.y) || 1);
    return this.h(p.a) + (this.h(p.b) - this.h(p.a)) * k;
  }

  private rafts() {
    const { c } = this;
    const L = wildLook(c.theme);
    const route = group();
    this.w.platforms.forEach((p, i) => {
      if (p.kind === "disc") {
        const m = this.add(whole(turntable(c.theme, p.r)));
        m.position.set(p.at.x, this.h(p.at) + 0.02, p.at.y);
        this.acts.push(({ sim }) => (m.rotation.y = -p.omega * sim.t));
        return;
      }
      const m = this.add(whole(p.kind === "ferry" ? raft(c.theme, p.hl, p.hw) : bigSheep(p)));
      if (p.kind === "ferry") {
        m.rotation.y = heading(p.dir);
        const n = Math.max(2, Math.round(Math.hypot(p.b.x - p.a.x, p.b.y - p.a.y) / 1));
        for (let k = 0; k <= n; k++) {
          const at = placeOf(p.a, p.b, k / n);
          const dash = lamp(box(0.5, 0.06, 0.12), L.edge, at.x, this.sea === null ? -0.75 : this.sea + 0.06, at.y);
          dash.rotation.y = heading({ x: p.b.x - p.a.x, y: p.b.y - p.a.y });
          route.add(dash);
        }
        this.acts.push(({ sim }) => {
          const { at } = deckOf(p, sim.t);
          m.position.set(at.x, this.deck(i, sim.t) + 0.02, at.y);
        });
        return;
      }
      const ahead = { x: p.b.x - p.a.x, y: p.b.y - p.a.y };
      this.acts.push(({ sim }) => {
        const { at, vel } = deckOf(p, sim.t);
        const back = Math.floor((sim.t / p.period + (p.phase ?? 0) - Math.floor(sim.t / p.period + (p.phase ?? 0))) * 2) === 1;
        const trot = Math.hypot(vel.x, vel.y) > 0.05 ? sim.t * 12 : 0;
        m.position.set(at.x, this.h(at) + Math.abs(Math.sin(trot)) * 0.22, at.y);
        m.rotation.set(0, heading(ahead) + (back ? Math.PI : 0), Math.sin(trot) * 0.08, "YXZ");
      });
    });
    if (route.children.length) this.add(new THREE.Mesh(fuse(route), painted()));
  }

  private traffic() {
    const { c } = this;
    const looks = new Map<string, { make: () => THREE.BufferGeometry; users: Omit<User, "crowd">[] }>();
    this.w.traffic.forEach((tr, lane) => {
      for (let j = 0; j < tr.n; j++) {
        const look = lookOfUser(tr, c.theme, lane * 5 + j * 3);
        const had = looks.get(look.key) ?? { make: look.make, users: [] };
        had.users.push({ tr, lane, j, i: had.users.length });
        looks.set(look.key, had);
      }
    });
    for (const { make, users } of looks.values()) {
      const crowd = new Crowd(make(), users.length);
      this.add(crowd.mesh);
      for (const u of users) this.acts.push((f, t) => this.drive({ ...u, crowd }, f, t));
    }
  }

  private drive({ tr, lane, j, crowd, i }: User, { sim }: Frame, t: number) {
    const { live } = sim;
    if (live?.wrecked[lane]) return crowd.hide(i);
    const { at, vel, speed } = roadUser(tr, j, roadClock(live, sim.t));
    const L = Math.hypot(tr.b.x - tr.a.x, tr.b.y - tr.a.y),
      gone = Math.hypot(at.x - tr.a.x, at.y - tr.a.y);
    const edge = Math.min(gone, L - gone);
    const seen = !("loop" in tr.run)
      ? 1
      : Math.max(0, Math.min(1, this.c.theme === "city" ? edge / FADE.street : (edge - FADE.from) / FADE.over));
    if (seen <= 0) return crowd.hide(i);
    const y = this.h(at),
      stride = sim.t * 9 + lane * 7 + j * 3,
      yaw = tr.skin === "piston" ? heading({ x: tr.b.x - tr.a.x, y: tr.b.y - tr.a.y }) : heading(vel);
    if (tr.skin === "barrel") crowd.put(i, at.x, y + tr.r, at.y, seen, yaw, (-sim.t * speed) / tr.r);
    else if (tr.skin === "ghost") crowd.put(i, at.x, y + 0.12 + Math.sin(t * 4 + i) * 0.1 * this.motion, at.y, seen * (tr.r / 0.7), yaw);
    else if (tr.skin === "walker")
      crowd.put(i, at.x, y + Math.abs(Math.sin(stride)) * 0.1, at.y, seen * 1.15, yaw, 0, seen * 1.15, Math.sin(stride) * 0.14);
    else if (tr.skin === "sheep") crowd.put(i, at.x, y + Math.abs(Math.sin(stride)) * 0.16, at.y, seen, yaw, Math.sin(stride) * 0.08);
    else crowd.put(i, at.x, y, at.y, seen, yaw);
    if (tr.skin !== "packet" || seen < 1) return;
    const back = { x: vel.x / speed, y: vel.y / speed },
      l = tr.half + tr.r;
    for (let k = 1; k <= 3; k++)
      this.strokes.air.add(
        at.x - back.x * (l + k * 0.8),
        y + 0.55,
        at.y - back.y * (l + k * 0.8),
        0.45,
        0.5 - k * 0.12,
        tr.r * (1.6 - k * 0.35),
        T.packet,
        yaw,
      );
  }

  private cannons() {
    for (const k of this.w.cannons) {
      const m = this.add(whole(cannon(k.r)));
      m.position.set(k.at.x, this.h(k.at), k.at.y);
      m.rotation.y = heading(k.dir);
      const ahead = { x: k.at.x + k.dir.x * 4.2, y: k.at.y + k.dir.y * 4.2 };
      this.acts.push((_, t) => this.strokes.chevrons(ahead, k.dir, 2.4, t, 1.4, T.light));
    }
  }

  private planets() {
    const { planets } = this.w;
    if (!planets.length) return;
    this.add(pull(planets, this.land, this.time));
    const looks = new Map<string, number[]>();
    planets.forEach((_, i) => {
      const key = `${i % T.planets.length}:${i % 2 === 0}`;
      looks.set(key, [...(looks.get(key) ?? []), i]);
    });
    for (const [key, list] of looks) {
      const [look, ringed] = key.split(":");
      const crowd = new Crowd(planet(Number(look), ringed === "true"), list.length);
      this.add(crowd.mesh);
      this.acts.push((_, t) =>
        list.forEach((i, k) => {
          const { at, core } = planets[i];
          crowd.put(
            k,
            at.x,
            this.h(at) + core * 0.62 + Math.sin(t * 0.8 + i) * 0.08 * this.motion,
            at.y,
            core,
            t * 0.3 * this.motion + i,
            0.2,
          );
        }),
      );
    }
  }

  private kegs() {
    const kegs = this.w.kegs ?? [];
    if (!kegs.length) return;
    const whole = new Crowd(keg(), kegs.length),
      burnt = new Crowd(scorch(), kegs.length, undefined, false);
    this.add(whole.mesh);
    this.add(burnt.mesh);
    this.acts.push(({ sim }, t) =>
      kegs.forEach((p, i) => {
        const blow = sim.live?.kegs[i] ?? KEG.whole,
          y = this.h(p);
        if (blow === KEG.gone) {
          whole.hide(i);
          burnt.put(i, p.x, y, p.y, 1, i);
          return;
        }
        burnt.hide(i);
        const lit = blow >= 0;
        whole.put(i, p.x, y, p.y, lit ? 1.08 + 0.08 * Math.sin(t * 40) : 1, i);
        if (!lit) return;
        const left = Math.max(0, Math.min(1, (blow - sim.t) / KEG.fuse));
        for (let k = 0; k < 9; k++) {
          const a = k * 0.7 + t * 11,
            d = 0.12 + ((k * 0.37 + t * 3) % 1) * 0.4;
          this.strokes.glow.add(
            p.x + Math.cos(a) * d,
            y + 1.1 + left * 0.35 + d * 0.6,
            p.y + Math.sin(a) * d,
            0.13,
            0.13,
            0.13,
            k % 2 ? T.spark : T.lavaHot,
            a,
          );
        }
      }),
    );
  }

  private foot() {
    if (!this.w.foot) return;
    const beast: Beast = bigfoot(whole);
    this.add(beast.body);
    this.acts.push(({ sim }, t) => {
      const { live } = sim;
      const p = (live && footAt(live, sim.t)) ?? this.w.foot!;
      const walks = !!live && footWalks(live, sim.t),
        k = live?.foot;
      const yaw = k && (k.a.x !== k.b.x || k.a.y !== k.b.y) ? heading({ x: k.b.x - k.a.x, y: k.b.y - k.a.y }) : -Math.PI / 2;
      const swing = walks ? Math.sin(sim.t * 7) * 0.85 : Math.sin(t * 1.4) * 0.08 * this.motion;
      beast.body.position.set(p.x, this.h(p) + (walks ? Math.abs(Math.cos(sim.t * 7)) * 0.16 : 0), p.y);
      beast.body.rotation.y = yaw;
      beast.limbs.forEach((limb, i) => (limb.rotation.z = swing * (i % 2 ? 1 : -1) * (i > 1 ? -1.1 : 0.8)));
    });
  }

  private lights() {
    if (!this.w.light) return;
    const posts: Vec[] = [];
    for (const z of this.c.zones) {
      if (z.kind !== "road" || z.poly.length !== 4) continue;
      for (const [i, j] of [
        [0, 2],
        [2, 0],
      ]) {
        const p = z.poly[i],
          q = z.poly[j],
          d = Math.hypot(q.x - p.x, q.y - p.y) || 1;
        posts.push({ x: p.x - ((q.x - p.x) / d) * 0.6, y: p.y - ((q.y - p.y) / d) * 0.6 });
      }
    }
    if (!posts.length) return;
    const crowd = new Crowd(streetLight(), posts.length);
    this.add(crowd.mesh);
    posts.forEach((p, i) => crowd.put(i, p.x, this.h(p), p.y, 1));
    const { lamps } = T;
    this.acts.push(({ sim }) => {
      const on = sim.live?.light && sim.live.light.flip >= 0 ? 1 : roadPace(sim.live, sim.t) < 1 ? 0 : 2;
      for (const p of posts)
        [lamps.stop, lamps.wait, lamps.go].forEach((tint, k) => {
          const size = k === on ? 0.36 : 0.26;
          this.strokes.glow.add(p.x, this.h(p) + 3.14 - k * 0.44, p.y, 0.54, size, 0.54 * (size / 0.36), k === on ? tint : lamps.off);
        });
    });
  }

  private fog() {
    const puffs = (this.w.fog ?? []).flatMap((bank, i) => bank.map((p, k) => ({ ...p, i, k, seen: -1 })));
    if (!puffs.length) return;
    const [low, high] = FOG[this.c.theme] ?? PLAIN_FOG;
    for (let look = 0; look < PUFFS.looks; look++) {
      const mine = puffs.filter((p) => p.k % PUFFS.looks === look);
      const crowd = new Crowd(puff(low, high, look), mine.length);
      crowd.mesh.castShadow = false;
      this.add(crowd.mesh);
      this.acts.push(({ sim }, t, dt) =>
        mine.forEach((p, n) => {
          const want = sim.live && cleared(sim.live, p.i, p.k) ? 0 : 1;
          if (p.seen < 0) p.seen = want;
          p.seen += Math.sign(want - p.seen) * Math.min(Math.abs(want - p.seen), dt * PUFFS.clear);
          if (p.seen <= 0) return crowd.hide(n);
          const drift = t * this.motion;
          const x = p.x + Math.sin(drift * 0.35 + p.k * 1.7) * 0.28,
            y = p.y + Math.cos(drift * 0.3 + p.k * 2.3) * 0.2;
          const size = p.r * PUFFS.spread * p.seen;
          crowd.put(
            n,
            x,
            this.h(p) + 0.1 + (1 - p.seen) * 1.4 + Math.sin(drift * 0.5 + p.k) * 0.1,
            y,
            size,
            p.k * 1.3 + drift * 0.03,
            0,
            size * 0.92,
          );
        }),
      );
    }
  }

  private portals() {
    for (const p of this.c.portals) {
      if (!p.oneWay) continue;
      const tint = T.portals[(p.hue ?? 0) % T.portals.length];
      const mouth = group(
        lamp(new THREE.TorusGeometry(1.02, 0.13, 6, 24).rotateX(Math.PI / 2), tint, 0, 0.08, 0),
        lamp(rod(0.92, 0.92, 0.04, 20), T.portalDeep, 0, 0.05, 0),
      );
      const exit = group(part(rod(0.95, 0.95, 0.04, 20), tint, 0, 0.03, 0));
      for (const [g, at] of [
        [mouth, p.a],
        [exit, p.b],
      ] as const) {
        const m = this.add(new THREE.Mesh(fuse(g), painted()));
        m.position.set(at.x, this.h(at), at.y);
        const beam = this.add(beacon(tint, this.time));
        beam.position.copy(m.position);
        beam.scale.y = g === mouth ? 1 : 0.5;
      }
      const y = this.h(p.a) + 0.12;
      this.acts.push((_, t) => {
        for (let k = 0; k < 4; k++)
          for (let j = 0; j < 5; j++) {
            const u = j / 5,
              a = t * 2.6 + (k * Math.PI) / 2 + u * 2.4,
              d = 0.8 * (1 - u * 0.85);
            this.strokes.glow.add(p.a.x + Math.cos(a) * d, y, p.a.y + Math.sin(a) * d, 0.17, 0.05, 0.17, tint, -a);
          }
        const out = (t * 0.8) % 1;
        this.strokes.circle(p.b, 0.3 + out * 0.75, PLAIN.white, 0.13 * (1 - out));
      });
    }
  }

  private trails(live: Live | undefined, t: number) {
    for (const k of live?.trails ?? []) {
      for (let i = 1; i < k.pts.length; i++) {
        const a = k.pts[i - 1],
          b = k.pts[i];
        this.strokes.breeze.add(
          (a.x + b.x) / 2,
          this.h(b) + 0.05,
          (a.y + b.y) / 2,
          Math.hypot(b.x - a.x, b.y - a.y) + 0.3,
          0.04,
          1.5,
          T.packet,
          heading({ x: b.x - a.x, y: b.y - a.y }),
        );
      }
      this.strokes.dots(k.pts, 1.4, 0.16, T.packet, t * 3.5 * this.motion);
    }
  }

  private melt(live: Live | undefined, clock: number, t: number) {
    const m = this.molten!;
    this.w.tides.forEach((td, i) => (m.levels[i] = tideLevel(td, clock)));
    m.up.value = surging(live, clock) ? 1 : 0;
    const warm = live?.surge && live.surge.at >= 0 ? Math.max(0, Math.min(1, (clock - live.surge.at) / SURGE.glow)) : 0;
    const spent = !!live?.surge && live.surge.at >= 0 && clock > live.surge.at + SURGE.glow + SURGE.up;
    m.glow.value = Math.min(1, 0.4 + 0.15 * Math.sin(t * 2) * this.motion + (spent ? 0 : warm) * 0.6);
  }

  private motes() {
    const kinds: Partial<Record<Theme, { tint: string; rise: number; blow: number; size: number; high: number }>> = {
      volcano: { tint: T.lavaHot, rise: 0.9, blow: 0.5, size: 0.12, high: 7 },
      ice: { tint: PLAIN.white, rise: -0.9, blow: 0.6, size: 0.13, high: 9 },
      swamp: { tint: T.poisonLight, rise: 0.12, blow: 0.35, size: 0.12, high: 2.6 },
      forest: { tint: T.spark, rise: 0.1, blow: 0.3, size: 0.11, high: 3 },
      server: { tint: T.packet, rise: 1.3, blow: 0, size: 0.1, high: 6 },
    };
    const kind = kinds[this.c.theme];
    if (!kind || !this.motion) return;
    const r = rng(this.c.w * 17 + 5);
    const seeds = Array.from({ length: MOTES }, () => ({ x: r(), y: r(), h: r(), a: r() * 6 }));
    const span = 34;
    const near = (v: number, mid: number) => mid - span / 2 + ((((v - mid + span / 2) % span) + span) % span);
    this.acts.push((f, t) => {
      for (const s of seeds) {
        const x = near(s.x * span + t * kind.blow + Math.sin(t * 0.7 + s.a) * 0.8, f.cam.x),
          y = near(s.y * span + Math.cos(t * 0.5 + s.a) * 0.8, f.cam.y);
        const h = (((s.h * kind.high + t * kind.rise) % kind.high) + kind.high) % kind.high;
        const blink = kind.rise > 0 && kind.high < 4 ? Math.max(0, Math.sin(t * 1.3 + s.a * 4)) : Math.sin((h / kind.high) * Math.PI);
        const size = kind.size * Math.min(1, blink * 1.6);
        this.strokes.glow.add(x, this.land.at(x, y) + 0.4 + h, y, size, size, size, kind.tint, s.a, t + s.a);
      }
    });
  }

  smash(m: Mover, i: number) {
    if (this.wrecks.has(i)) return;
    const at = "hub" in m ? m.hub : "at" in m ? m.at : placeOf(m.a, m.b, 0.5);
    const heap = this.add(whole(wreck(i + 3, 1.4)));
    heap.position.set(at.x, this.h(at), at.y);
    this.wrecks.set(i, heap);
  }

  owner(f: Frame, i: number, at: Vec, r: number) {
    const id = f.sim.live?.own[i];
    if (!id) return;
    const tint = id === f.sim.id ? f.myColor : f.others?.find((o) => o.sim.id === id)?.color;
    this.strokes.circle(at, r + 0.22, tint ?? LAST_BALL_COLOR, 0.2);
  }

  update(f: Frame, t: number, dt: number) {
    for (const act of this.acts) act(f, t, dt);
  }
}
