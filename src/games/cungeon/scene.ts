import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { H, W, idx, isFloor, rngOf, roomAt, type EnemyKind, type Floor, type Rng, type Spot } from "../../../convex/cungeon/engine";
import { GRADIENTS, THINGS, type CaveStyle } from "./palette";

export type ScenePlayer = {
  id: string;
  x: number;
  y: number;
  path: number[];
  moves: number;
  color: string;
  me: boolean;
  down: boolean;
  below: boolean;
};
export type SceneEnemy = { id: string; kind: EnemyKind; x: number; y: number; elite: boolean };
export type SceneChest = { id: string; x: number; y: number; opened: boolean };
export type ScenePile = { id: string; x: number; y: number };
export type SceneData = { players: ScenePlayer[]; enemies: SceneEnemy[]; chests: SceneChest[]; piles: ScenePile[]; seen: number[] };
export type Burst = "hit" | "poof" | "gold" | "heal" | "down";

const YAW = -0.5;
const PITCH = 0.95;
const DIST = 40;
const TILES_ACROSS = 8;
const ART_PIXELS_ACROSS = 160;
const WALK_TPS = 7;
const TORCHES = 6;
const TORCH_POWER = 7;
const TORCH_SHARE = 4;
const SHAFT_LIGHTS = 3;
const FRAME_MS = 1000 / 30 - 2;
const IDLE_FRAME_MS = 1000 / 15 - 2;
const LIVELY_FRAMES = 60;
const AT_REST = 0.0005;
const MARGIN = 2;
const DRIPS = 40;
const ENEMY_HEIGHT: Record<EnemyKind, number> = {
  slime: 1.0,
  bat: 1.8,
  skeleton: 1.6,
  spider: 1.0,
  goblin: 1.3,
  ghost: 1.9,
  wraith: 2.0,
  golem: 2.4,
  mimic: 1.1,
  troll: 2.6,
  wyrm: 3.2,
};
const MONSTER_SCALE: Record<EnemyKind, number> = {
  slime: 1.3,
  bat: 1.3,
  skeleton: 1.3,
  spider: 1.3,
  goblin: 1.3,
  ghost: 1.3,
  wraith: 1.35,
  golem: 1.5,
  mimic: 1.3,
  troll: 1.6,
  wyrm: 1.7,
};
const ELITE_SCALE = 1.15;

const color = (c: string) => new THREE.Color(c);
const TONES = (() => {
  const t = new THREE.DataTexture(new Uint8Array([70, 150, 255]), 3, 1, THREE.RedFormat);
  t.minFilter = THREE.NearestFilter;
  t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
})();
const BAYER = `
float bayer4(vec2 p) {
  vec2 q = mod(floor(p), 4.0);
  int i = int(q.x) + int(q.y) * 4;
  float m[16] = float[16](0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);
  return (m[i] + 0.5) / 16.0;
}
`;
const LIGHT_STEPS = 5;
const SPOT_STEPS = 3;
const DITHERED_LIGHTS =
  BAYER +
  THREE.ShaderChunk.lights_pars_begin
    .replace(
      "light.color *= getDistanceAttenuation( lightDistance, pointLight.distance, pointLight.decay );",
      `float lightBand = getDistanceAttenuation( lightDistance, pointLight.distance, pointLight.decay ) * ${LIGHT_STEPS}.0;
    float lightEdge = step( 0.32 + 0.36 * bayer4( gl_FragCoord.xy ), fract( lightBand ) );
    light.color *= ( floor( lightBand ) + lightEdge ) / ${LIGHT_STEPS}.0;`,
    )
    .replace(
      "light.color = spotLight.color * spotAttenuation;",
      `float spotBand = spotAttenuation * ${SPOT_STEPS}.0;
      light.color = spotLight.color * ( floor( spotBand ) + step( 0.32 + 0.36 * bayer4( gl_FragCoord.xy ), fract( spotBand ) ) ) / ${SPOT_STEPS}.0;`,
    );
const ditherLights = (shader: THREE.WebGLProgramParametersWithUniforms) => {
  shader.fragmentShader = shader.fragmentShader.replace("#include <lights_pars_begin>", DITHERED_LIGHTS);
};
const lambert = (c: string, extra: THREE.MeshToonMaterialParameters = {}) => {
  const m = new THREE.MeshToonMaterial({ color: color(c), gradientMap: TONES, ...extra });
  m.onBeforeCompile = ditherLights;
  return m;
};
const basic = (c: string, extra: THREE.MeshBasicMaterialParameters = {}) => new THREE.MeshBasicMaterial({ color: color(c), ...extra });
const neighbors8 = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => [dx, dy] as const)).filter(([dx, dy]) => dx || dy);

function radialTexture(inner: string, outer: string) {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, inner);
  grad.addColorStop(1, outer);
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const SUN_DIR = new THREE.Vector3(0.6, 0.75, -0.28).normalize();
const BEAM_HEIGHT = 9;
const BEAM_RIBBONS = 4;
const SHAFT_SHADER = {
  uniforms: { tint: { value: new THREE.Color() }, power: { value: 0.5 }, time: { value: 0 }, seed: { value: 0 } },
  vertexShader: `
    varying vec2 vUv;
    varying float vFacing;
    void main() {
      vUv = uv;
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vFacing = abs(dot(normalize(normalMatrix * normal), vec3(0.0, 0.0, 1.0)));
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: `
    ${BAYER}
    uniform vec3 tint;
    uniform float power;
    uniform float time;
    uniform float seed;
    varying vec2 vUv;
    varying float vFacing;
    void main() {
      float across = sin(vUv.x * 3.14159);
      float along = smoothstep(0.0, 0.14, vUv.y) * (1.0 - smoothstep(0.55, 1.0, vUv.y));
      float streak = 0.5 + 0.5 * sin(vUv.x * 21.0 + seed + time * 0.35) * sin(vUv.x * 8.0 - time * 0.21 + seed * 1.7);
      float a = across * across * along * (0.35 + 0.65 * streak) * power * mix(0.3, 1.0, vFacing);
      a = floor(a * 6.0 + bayer4(gl_FragCoord.xy)) / 6.0;
      gl_FragColor = vec4(tint, a);
    }`,
};

const POST = {
  uniforms: {
    tColor: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    tFog: { value: null as THREE.Texture | null },
    invPV: { value: new THREE.Matrix4() },
    texel: { value: new THREE.Vector2(1, 1) },
    ink: { value: new THREE.Color() },
    veil: { value: new THREE.Color() },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = vec4(position.xy, 0.0, 1.0);
    }`,
  fragmentShader: `
    uniform sampler2D tColor;
    uniform sampler2D tDepth;
    uniform sampler2D tFog;
    uniform mat4 invPV;
    uniform vec2 texel;
    uniform vec3 ink;
    uniform vec3 veil;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tColor, vUv);
      float d = texture2D(tDepth, vUv).x;
      float edge = 0.0;
      edge = max(edge, texture2D(tDepth, vUv + vec2(texel.x, 0.0)).x - d);
      edge = max(edge, texture2D(tDepth, vUv - vec2(texel.x, 0.0)).x - d);
      edge = max(edge, texture2D(tDepth, vUv + vec2(0.0, texel.y)).x - d);
      edge = max(edge, texture2D(tDepth, vUv - vec2(0.0, texel.y)).x - d);
      float line = step(0.0016, edge);
      vec3 col = mix(c.rgb, ink * c.rgb * 0.5 + ink * 0.5, line * 0.85);
      vec4 world = invPV * vec4(vUv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
      float lit = d >= 1.0 ? 1.0 : texture2D(tFog, (world.xz + 0.5) / vec2(${W}.0, ${H}.0)).r;
      col = mix(veil * 0.4 + col * 0.07, col, smoothstep(0.05, 0.95, lit));
      vec3 over = max(col - 0.72, 0.0);
      col = min(col, 0.72) + over / (1.0 + over * 2.2);
      gl_FragColor = vec4(col, 1.0);
      #include <colorspace_fragment>
    }`,
};

const STIRS = 6;
const MIST = {
  vertexShader: `
    varying vec2 vWorld;
    void main() {
      vec4 w = modelMatrix * vec4(position, 1.0);
      vWorld = w.xz;
      gl_Position = projectionMatrix * viewMatrix * w;
    }`,
  fragmentShader: `
    uniform float time;
    uniform sampler2D tFog;
    uniform vec3 tint;
    uniform float density;
    uniform vec4 stirs[${STIRS}];
    varying vec2 vWorld;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
    }
    float fbm(vec2 p) {
      float v = 0.0;
      float a = 0.5;
      for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; }
      return v;
    }
    void main() {
      vec2 p = vWorld;
      float pocket = 0.0;
      for (int i = 0; i < ${STIRS}; i++) {
        vec4 s = stirs[i];
        if (s.z <= 0.0) continue;
        vec2 behind = s.xy - vec2(sin(s.w), cos(s.w)) * 0.5 * s.z;
        vec2 d = p - behind;
        float r2 = dot(d, d);
        float swirl = s.z * 2.2 * exp(-r2 * 0.6);
        float c = cos(swirl);
        float sn = sin(swirl);
        p = behind + mat2(c, -sn, sn, c) * d;
        vec2 feet = vWorld - s.xy;
        pocket += exp(-dot(feet, feet) * 3.5) * (0.25 + 0.5 * s.z);
      }
      vec2 q = vec2(fbm(p * 0.45 + vec2(time * 0.05, -time * 0.035)), fbm(p * 0.45 + vec2(-time * 0.04, time * 0.03) + 5.2));
      float n = fbm(p * 0.6 + q * 1.6 + vec2(time * 0.02, 0.0)) - pocket;
      vec2 fog = texture2D(tFog, (vWorld + 0.5) / vec2(${W}.0, ${H}.0)).rg;
      float a = smoothstep(0.42, 0.78, n) * density * fog.r * smoothstep(0.55, 0.95, fog.g);
      a = floor(a * 6.0 + 0.5) / 6.0;
      gl_FragColor = vec4(tint, a);
      #include <colorspace_fragment>
    }`,
};

const GRASS_SWAY = (shader: THREE.WebGLProgramParametersWithUniforms, time: { value: number }) => {
  shader.uniforms.time = time;
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nuniform float time;")
    .replace(
      "#include <begin_vertex>",
      [
        "#include <begin_vertex>",
        "vec4 swayAt = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);",
        "float along = dot(swayAt.xz, vec2(0.8, 0.6));",
        "float gust = smoothstep(0.55, 1.0, sin(along * 0.22 - time * 0.5) * 0.5 + 0.5);",
        "float bend = (0.3 + gust) * (0.5 + 0.5 * sin(along * 0.9 - time * 1.1)) * position.y * 0.16;",
        "transformed.xz += vec2(0.8, 0.6) * bend;",
      ].join("\n"),
    );
};

type Walker = {
  group: THREE.Group;
  body: THREE.Object3D;
  queue: THREE.Vector2[];
  pos: THREE.Vector2;
  facing: number;
  moves: number;
  walking: number;
  light: THREE.PointLight | null;
  target: { x: number; y: number };
  down: number;
  isDown: boolean;
};

type Monster = {
  group: THREE.Group;
  kind: EnemyKind;
  x: number;
  y: number;
  phase: number;
  parts: THREE.Object3D[];
  hit: number;
  size: number;
};

type Drip = { drop: THREE.Mesh; ring: THREE.Mesh; x: number; z: number; y: number; v: number; wait: number; ring_t: number };

type Spark = { points: THREE.Points; vel: Float32Array; life: number; max: number };

export class CungeonScene {
  private renderer: THREE.WebGLRenderer;
  private target: THREE.WebGLRenderTarget;
  private post = new THREE.Scene();
  private postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private postMat: THREE.ShaderMaterial;
  private lowW = 1;
  private lowH = 1;
  private renderW = 1;
  private renderH = 1;
  private scale = 1;
  private dpr = 1;
  private shiftX = 0;
  private shiftY = 0;
  private drawnGrid = new THREE.Vector2();
  private camOff = new THREE.Vector3(Math.sin(YAW) * Math.cos(PITCH), Math.sin(PITCH), Math.cos(YAW) * Math.cos(PITCH)).multiplyScalar(
    DIST,
  );
  private snapQ = new THREE.Quaternion();
  private fogData = new Uint8Array(W * H * 2);
  private fogTex = new THREE.DataTexture(this.fogData, W, H, THREE.RGFormat);
  private tileRoom = new Int8Array(W * H);
  private swayTime = { value: 0 };
  private mist: THREE.ShaderMaterial | null = null;
  private fireflies: { points: THREE.Points; seeds: Float32Array; room: number }[] = [];
  private spores: { points: THREE.Points; seeds: Float32Array; origin: Float32Array }[] = [];
  private leaves: { mesh: THREE.Mesh; from: THREE.Vector3; t: number; wait: number; spin: number }[] = [];
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  private clock = new THREE.Clock();
  private frame = 0;
  private width = 1;
  private height = 1;
  private zoom = 1;
  private focus = new THREE.Vector3();
  private pan = new THREE.Vector3();
  private panAt = 0;
  private floor: Floor | null = null;
  private world = new THREE.Group();
  private reveal = new Float32Array(16);
  private revealTarget = new Float32Array(16);
  private roomObjects: THREE.Object3D[][] = [];
  private vines: { obj: THREE.Object3D; phase: number }[] = [];
  private dust: { points: THREE.Points; base: Float32Array; phase: number }[] = [];
  private shafts: THREE.ShaderMaterial[] = [];
  private flames: THREE.Object3D[] = [];
  private fireLight: THREE.PointLight | null = null;
  private embers: { points: THREE.Points; seeds: Float32Array } | null = null;
  private torches: THREE.PointLight[] = [];
  private warming = false;
  private drawnAt = 0;
  draws = 0;
  private lively = LIVELY_FRAMES;
  private sunSpots: THREE.SpotLight[] = [];
  private shaftSpots: THREE.Vector3[] = [];
  private walkers = new Map<string, Walker>();
  private monsters = new Map<string, Monster>();
  private chests = new Map<
    string,
    { group: THREE.Group; lid: THREE.Object3D; open: number; target: number; x: number; y: number; mimic: boolean }
  >();
  private piles = new Map<string, { group: THREE.Group; x: number; y: number }>();
  private drips: Drip[] = [];
  private sparks: Spark[] = [];
  private markers: { mesh: THREE.Mesh; t: number }[] = [];
  private seen = new Set<number>();
  private ray = new THREE.Raycaster();
  private pointer: { id: number; x: number; y: number; sx: number; sy: number; at: number; moved: boolean }[] = [];
  private pinchFrom = 0;
  private zoomFrom = 1;
  private disposed = false;
  private materials: THREE.Material[] = [];
  me: string | null = null;

  constructor(
    private canvas: HTMLCanvasElement,
    private overlay: HTMLElement | null,
    private style: CaveStyle,
    private opts: { reduced: boolean; onTap: (x: number, y: number) => Spot | null; onReady?: () => void },
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(1);
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.camera.position.copy(this.camOff);
    this.camera.lookAt(0, 0, 0);
    this.snapQ.copy(this.camera.quaternion).invert();
    canvas.style.imageRendering = "pixelated";
    this.target = new THREE.WebGLRenderTarget(1, 1, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      type: THREE.HalfFloatType,
      depthTexture: new THREE.DepthTexture(1, 1),
    });
    this.postMat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(POST.uniforms),
      vertexShader: POST.vertexShader,
      fragmentShader: POST.fragmentShader,
      depthTest: false,
      depthWrite: false,
    });
    this.postMat.uniforms.tColor.value = this.target.texture;
    this.postMat.uniforms.tDepth.value = this.target.depthTexture;
    this.postMat.uniforms.ink.value = color(style.ink);
    this.postMat.uniforms.veil.value = color(style.veil);
    this.fogTex.minFilter = THREE.LinearFilter;
    this.fogTex.magFilter = THREE.LinearFilter;
    this.postMat.uniforms.tFog.value = this.fogTex;
    this.post.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.postMat));
    this.scene.background = color(style.void);
    this.scene.add(this.world);

    this.scene.add(new THREE.AmbientLight(color(style.ambient), style.ambientPower));
    const sun = new THREE.DirectionalLight(color(style.skyLight), style.sunPower);
    sun.position.copy(SUN_DIR).multiplyScalar(12);
    this.scene.add(sun);
    for (let i = 0; i < SHAFT_LIGHTS; i++) {
      const spot = new THREE.SpotLight(color(style.skyLight), 0, 0, 0.17, 0.5, 0);
      this.sunSpots.push(spot);
      this.scene.add(spot, spot.target);
    }
    for (let i = 0; i < TORCHES; i++) {
      const light = new THREE.PointLight(color(style.torch), 0, 6, 1);
      this.torches.push(light);
      this.scene.add(light);
    }

    canvas.addEventListener("pointerdown", this.onDown);
    window.addEventListener("pointermove", this.onMove);
    window.addEventListener("pointerup", this.onUp);
    window.addEventListener("pointercancel", this.onUp);
    canvas.addEventListener("wheel", this.onWheel, { passive: false });
    canvas.addEventListener("webglcontextrestored", this.stir);
    document.addEventListener("visibilitychange", this.onVisible);
  }

  private track<T extends THREE.Material>(m: T) {
    this.materials.push(m);
    return m;
  }

  resize(width: number, height: number) {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    const dpr = window.devicePixelRatio || 1;
    const scale = Math.max(1, Math.round((Math.min(this.width, this.height * 0.75) * dpr) / ART_PIXELS_ACROSS));
    this.dpr = dpr;
    this.scale = scale;
    this.lowW = Math.max(1, Math.ceil((this.width * dpr) / scale));
    this.lowH = Math.max(1, Math.ceil((this.height * dpr) / scale));
    this.renderW = this.lowW + MARGIN * 2;
    this.renderH = this.lowH + MARGIN * 2;
    this.renderer.setSize(this.renderW, this.renderH, false);
    this.canvas.style.width = `${(this.renderW * scale) / dpr}px`;
    this.canvas.style.height = `${(this.renderH * scale) / dpr}px`;
    this.target.setSize(this.renderW, this.renderH);
    this.postMat.uniforms.texel.value.set(1 / this.renderW, 1 / this.renderH);
    this.frameCamera();
  }

  private stir = () => {
    this.lively = LIVELY_FRAMES;
  };

  private frameCamera() {
    this.stir();
    const aspect = this.lowW / this.lowH;
    const across = TILES_ACROSS / this.zoom;
    const halfW = aspect < 1 ? across / 2 : (across / 2) * Math.min(aspect, 1.8);
    const halfH = halfW / aspect;
    const edge = (MARGIN * 2 * halfW) / this.lowW;
    this.camera.left = -halfW - edge;
    this.camera.right = halfW + edge;
    this.camera.top = halfH + edge;
    this.camera.bottom = -halfH - edge;
    this.camera.updateProjectionMatrix();
  }

  setFloor(f: Floor) {
    if (this.floor?.seed === f.seed) return;
    this.floor = f;
    this.world.clear();
    for (const m of this.materials) m.dispose();
    this.materials = [];
    this.roomObjects = Array.from({ length: 16 }, () => []);
    this.vines = [];
    this.dust = [];
    this.shafts = [];
    this.shaftSpots = [];
    this.flames = [];
    this.drips = [];
    this.walkers.clear();
    this.monsters.clear();
    this.chests.clear();
    this.piles.clear();
    this.reveal.fill(0);
    this.revealTarget.fill(0);
    this.seen = new Set();
    this.fireflies = [];
    this.spores = [];
    this.leaves = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) this.tileRoom[idx(x, y)] = this.nearestRoom(f, x, y);
    this.applyReveal(true);
    const rng = rngOf(f.seed ^ 0x5bd1e995);
    this.buildGround(f, rng);
    this.buildRocks(f, rng);
    this.buildDecor(f, rng);
    this.buildCamp(f);
    this.buildStairs(f);
    this.buildShafts(f, rng);
    this.buildGrowth(f, rng);
    this.buildMist();
    this.buildLife(f, rng);
    if (!this.opts.reduced) this.buildDrips();
    const camp = f.rooms[f.start];
    this.focus.set(camp.x, 0, camp.y);
    this.warm();
  }

  private warm() {
    cancelAnimationFrame(this.frame);
    this.warming = true;
    const start = () => {
      if (this.disposed) return;
      this.warming = false;
      this.clock.getDelta();
      if (!document.hidden) this.loop();
      this.opts.onReady?.();
    };
    this.renderer.setRenderTarget(this.target);
    const world = this.renderer.compileAsync(this.scene, this.camera);
    this.renderer.setRenderTarget(null);
    const post = this.renderer.compileAsync(this.post, this.postCam);
    Promise.all([world, post]).then(start, start);
  }

  private buildGround(f: Floor, rng: Rng) {
    const tiles: number[] = [];
    for (let i = 0; i < W * H; i++) if (f.tiles[i] === 1 && !(i % W === f.stairs.x && Math.floor(i / W) === f.stairs.y)) tiles.push(i);
    const geo = new THREE.BoxGeometry(0.96, 0.4, 0.96);
    const mat = this.track(lambert(THINGS.white));
    const mesh = new THREE.InstancedMesh(geo, mat, tiles.length);
    const m = new THREE.Matrix4();
    const base = color(this.style.floor);
    const alt = color(this.style.floorAlt);
    const moss = color(this.style.floorMoss);
    tiles.forEach((t, i) => {
      const x = t % W;
      const y = Math.floor(t / W);
      const nearWall = neighbors8.some(([dx, dy]) => !isFloor(f, x + dx, y + dy));
      m.makeTranslation(x, -0.2 - rng() * 0.05 + (nearWall ? 0.02 : 0), y);
      mesh.setMatrixAt(i, m);
      const c = base.clone().lerp(alt, rng() * 0.6);
      if (nearWall ? rng() < 0.45 : rng() < 0.08) c.lerp(moss, 0.35 + rng() * 0.3);
      mesh.setColorAt(i, c);
    });
    mesh.instanceMatrix.needsUpdate = true;
    this.world.add(mesh);

    const puddleMat = this.track(basic(this.style.puddle, { transparent: true, opacity: 0.6, depthWrite: false }));
    for (const t of tiles) {
      if (rng() > 0.035) continue;
      const x = t % W;
      const y = Math.floor(t / W);
      const puddle = new THREE.Mesh(new THREE.CircleGeometry(0.3 + rng() * 0.35, 18), puddleMat);
      puddle.rotation.x = -Math.PI / 2;
      puddle.scale.set(1, 0.6 + rng() * 0.4, 1);
      puddle.position.set(x + (rng() - 0.5) * 0.3, 0.012, y + (rng() - 0.5) * 0.3);
      this.addToRoom(roomAt(x, y), puddle);
    }
  }

  private buildRocks(f: Floor, rng: Rng) {
    const spots: { x: number; y: number; ring: number }[] = [];
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        if (f.tiles[idx(x, y)] === 1) continue;
        let ring = 0;
        for (let r = 1; r <= 2 && !ring; r++)
          for (let dy = -r; dy <= r && !ring; dy++) for (let dx = -r; dx <= r && !ring; dx++) if (isFloor(f, x + dx, y + dy)) ring = r;
        if (ring) spots.push({ x, y, ring });
      }
    const geo = new THREE.IcosahedronGeometry(0.62, 0);
    const mat = this.track(lambert(THINGS.white));
    const count = spots.length * 2;
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    const base = color(this.style.rock);
    const alt = color(this.style.rockAlt);
    const top = color(this.style.rockTop);
    const mossTop = color(this.style.leaf);
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const s = new THREE.Vector3();
    const p = new THREE.Vector3();
    const m = new THREE.Matrix4();
    let i = 0;
    for (const spot of spots) {
      const front = isFloor(f, spot.x, spot.y - 1) || isFloor(f, spot.x + 1, spot.y - 1) || isFloor(f, spot.x, spot.y - 2);
      const tall = spot.ring === 1 ? (front ? 0.32 + rng() * 0.18 : 1.0 + rng() * 0.6) : front ? 0.45 : 0.8 + rng() * 0.5;
      for (let k = 0; k < 2; k++) {
        const h = k === 0 ? tall : tall * (0.45 + rng() * 0.35);
        e.set(rng() * Math.PI, rng() * Math.PI, rng() * Math.PI);
        q.setFromEuler(e);
        s.set(0.7 + rng() * 0.25, h, 0.7 + rng() * 0.25);
        p.set(spot.x + (rng() - 0.5) * 0.25, k === 0 ? h * 0.45 - 0.1 : tall * 0.75 + h * 0.2, spot.y + (rng() - 0.5) * 0.25);
        m.compose(p, q, s);
        mesh.setMatrixAt(i, m);
        const c = base.clone().lerp(alt, rng());
        if (k === 1) c.lerp(rng() < this.style.vines * 1.4 ? mossTop : top, 0.6);
        mesh.setColorAt(i, c);
        i++;
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    this.world.add(mesh);

    const leafMat = this.track(lambert(this.style.leaf, { side: THREE.DoubleSide }));
    const leafAlt = this.track(lambert(this.style.leafAlt, { side: THREE.DoubleSide }));
    const strandMat = this.track(lambert(this.style.vine));
    for (const spot of spots) {
      if (spot.ring > 2 || rng() > this.style.vines * (spot.ring === 1 ? 1 : 0.35)) continue;
      const toward = (
        [
          [0, 1],
          [0, -1],
          [1, 0],
          [-1, 0],
        ] as const
      ).find(([dx, dy]) => isFloor(this.floor!, spot.x + dx, spot.y + dy));
      if (!toward) continue;
      const len = 0.7 + rng() * 1.1;
      const parts: THREE.BufferGeometry[] = [];
      const strand = new THREE.CylinderGeometry(0.045, 0.035, len, 4);
      strand.translate(0, -len / 2, 0);
      parts.push(strand);
      const leaves: THREE.BufferGeometry[] = [];
      for (let l = 0.12; l < len; l += 0.16) {
        const leaf = new THREE.PlaneGeometry(0.22, 0.13);
        leaf.rotateY(rng() * Math.PI);
        leaf.rotateZ((rng() - 0.5) * 0.8);
        leaf.translate((rng() - 0.5) * 0.08, -l, (rng() - 0.5) * 0.08);
        leaves.push(leaf);
      }
      const pivot = new THREE.Group();
      pivot.add(new THREE.Mesh(mergeGeometries(parts), strandMat));
      pivot.add(new THREE.Mesh(mergeGeometries(leaves), rng() < 0.5 ? leafMat : leafAlt));
      pivot.position.set(spot.x + toward[0] * 0.48, 1.25 + rng() * 0.3, spot.y + toward[1] * 0.48);
      this.vines.push({ obj: pivot, phase: rng() * Math.PI * 2 });
      if (rng() < 0.5)
        this.leaves.push({
          mesh: this.leafMesh(rng() < 0.5 ? leafMat : leafAlt),
          from: pivot.position.clone(),
          t: -1,
          wait: rng() * 8,
          spin: rng() * 6,
        });
      this.addToRoom(this.nearestRoom(f, spot.x, spot.y), pivot);
    }

    const crystalGeo = new THREE.OctahedronGeometry(0.12, 0);
    crystalGeo.scale(1, 2.6, 1);
    const crystalMats = [this.track(basic(this.style.crystal)), this.track(basic(this.style.crystalAlt))];
    for (const spot of spots) {
      if (spot.ring !== 1) continue;
      const room = f.rooms[this.nearestRoom(f, spot.x, spot.y)];
      const chance = room.kind === "quiet" || room.kind === "stairs" ? 0.22 : 0.035;
      if (rng() > chance) continue;
      const cluster = new THREE.Group();
      const mat = crystalMats[rng() < 0.6 ? 0 : 1];
      for (let k = 0; k < 2 + Math.floor(rng() * 3); k++) {
        const c = new THREE.Mesh(crystalGeo, mat);
        c.position.set((rng() - 0.5) * 0.3, 0.15, (rng() - 0.5) * 0.3);
        c.rotation.set((rng() - 0.5) * 0.9, rng() * 3, (rng() - 0.5) * 0.9);
        c.scale.setScalar(0.7 + rng() * 0.7);
        cluster.add(c);
      }
      const toward = (
        [
          [0, 1],
          [0, -1],
          [1, 0],
          [-1, 0],
        ] as const
      ).find(([dx, dy]) => isFloor(f, spot.x + dx, spot.y + dy)) ?? [0, 0];
      cluster.position.set(spot.x + toward[0] * 0.45, 0, spot.y + toward[1] * 0.45);
      this.addToRoom(room.id, cluster);
    }
  }

  private leafMesh(mat: THREE.Material) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.1), mat);
    mesh.visible = false;
    this.world.add(mesh);
    return mesh;
  }

  private buildGrowth(f: Floor, rng: Rng) {
    const blade = new THREE.ConeGeometry(0.035, 0.32, 3);
    blade.translate(0, 0.16, 0);
    const tuft = mergeGeometries(
      [0, 1, 2, 3, 4].map((k) => {
        const g = blade.clone();
        g.scale(1, 0.6 + ((k * 37) % 10) / 14, 1);
        g.rotateZ((k - 2) * 0.28);
        g.rotateY(k * 1.3);
        g.translate((k - 2) * 0.05, 0, ((k * 3) % 5) * 0.03 - 0.06);
        return g;
      }),
    );
    const grassMat = this.track(lambert(this.style.leaf));
    grassMat.onBeforeCompile = (shader) => {
      ditherLights(shader);
      GRASS_SWAY(shader, this.swayTime);
    };
    const fernMat = this.track(lambert(this.style.leafAlt, { side: THREE.DoubleSide }));
    fernMat.onBeforeCompile = (shader) => {
      ditherLights(shader);
      GRASS_SWAY(shader, this.swayTime);
    };
    const frond = new THREE.PlaneGeometry(0.12, 0.42);
    frond.translate(0, 0.21, 0);
    const fern = mergeGeometries(
      [0, 1, 2, 3, 4, 5].map((k) => {
        const g = frond.clone();
        g.rotateX(0.7);
        g.rotateY((k / 6) * Math.PI * 2);
        return g;
      }),
    );
    const blocked = new Set([...f.enemies, ...f.chests, f.fire, f.merchant, f.stairs].map((sp) => idx(sp.x, sp.y)));
    const tufts: THREE.Matrix4[] = [];
    const ferns: THREE.Matrix4[] = [];
    const flowers: { m: THREE.Matrix4; c: THREE.Color }[] = [];
    const petal = [color(this.style.glowAlt), color(this.style.glow), color(THINGS.white), color(this.style.crystal)];
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        if (!isFloor(f, x, y) || blocked.has(idx(x, y))) continue;
        const walls = neighbors8.filter(([dx, dy]) => !isFloor(f, x + dx, y + dy)).length;
        const lush = this.style.vines * (walls > 0 ? 3.2 : 0.9);
        const n = Math.floor(lush * 3 + rng() * 1.5);
        for (let k = 0; k < n; k++) {
          q.setFromAxisAngle(up, rng() * Math.PI * 2);
          const sc = 0.7 + rng() * 0.8;
          tufts.push(
            new THREE.Matrix4().compose(
              new THREE.Vector3(x + (rng() - 0.5) * 0.9, 0, y + (rng() - 0.5) * 0.9),
              q,
              new THREE.Vector3(sc, sc, sc),
            ),
          );
        }
        if (walls > 0 && rng() < lush * 0.35) {
          q.setFromAxisAngle(up, rng() * Math.PI * 2);
          const sc = 0.8 + rng() * 0.7;
          ferns.push(
            new THREE.Matrix4().compose(
              new THREE.Vector3(x + (rng() - 0.5) * 0.6, 0, y + (rng() - 0.5) * 0.6),
              q,
              new THREE.Vector3(sc, sc, sc),
            ),
          );
        }
        if (rng() < lush * 0.18) {
          flowers.push({
            m: new THREE.Matrix4().makeTranslation(x + (rng() - 0.5) * 0.8, 0.05, y + (rng() - 0.5) * 0.8),
            c: petal[Math.floor(rng() * petal.length)],
          });
        }
      }
    const tuftMesh = new THREE.InstancedMesh(tuft, grassMat, Math.max(1, tufts.length));
    tufts.forEach((m, i) => tuftMesh.setMatrixAt(i, m));
    tuftMesh.count = tufts.length;
    const fernMesh = new THREE.InstancedMesh(fern, fernMat, Math.max(1, ferns.length));
    ferns.forEach((m, i) => fernMesh.setMatrixAt(i, m));
    fernMesh.count = ferns.length;
    const flowerMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.07, 0.07, 0.07),
      this.track(basic(THINGS.white)),
      Math.max(1, flowers.length),
    );
    flowers.forEach((fl, i) => {
      flowerMesh.setMatrixAt(i, fl.m);
      flowerMesh.setColorAt(i, fl.c);
    });
    flowerMesh.count = flowers.length;
    this.world.add(tuftMesh, fernMesh, flowerMesh);
  }

  private buildMist() {
    const mat = this.track(
      new THREE.ShaderMaterial({
        uniforms: {
          time: { value: 0 },
          tFog: { value: this.fogTex },
          tint: { value: color(this.style.mist) },
          density: { value: this.style.mistDensity },
          stirs: { value: Array.from({ length: STIRS }, () => new THREE.Vector4()) },
        },
        vertexShader: MIST.vertexShader,
        fragmentShader: MIST.fragmentShader,
        transparent: true,
        depthWrite: false,
      }),
    );
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(W, H), mat);
    plane.rotation.x = -Math.PI / 2;
    plane.position.set(W / 2 - 0.5, 0.14, H / 2 - 0.5);
    plane.renderOrder = 2;
    this.world.add(plane);
    this.mist = mat;
  }

  private buildLife(f: Floor, rng: Rng) {
    for (const room of f.rooms) {
      const n = 5 + Math.floor(rng() * 6);
      const seeds = new Float32Array(n * 4);
      for (let i = 0; i < n * 4; i++) seeds[i] = rng();
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
      geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
      const points = new THREE.Points(
        geo,
        this.track(
          new THREE.PointsMaterial({
            size: 2,
            sizeAttenuation: false,
            vertexColors: true,
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
          }),
        ),
      );
      points.position.set(room.x, 0, room.y);
      points.visible = false;
      points.frustumCulled = false;
      this.world.add(points);
      this.fireflies.push({ points, seeds, room: room.id });
    }
    const glowSpots: number[] = [];
    this.world.traverse((o) => {
      if (
        o instanceof THREE.Mesh &&
        o.geometry instanceof THREE.SphereGeometry &&
        o.geometry.parameters.thetaLength === Math.PI / 2 &&
        rng() < 0.5
      ) {
        const w = new THREE.Vector3();
        o.getWorldPosition(w);
        glowSpots.push(w.x, w.y, w.z);
      }
    });
    if (glowSpots.length) {
      const n = Math.min(160, glowSpots.length / 3);
      const origin = new Float32Array(glowSpots.slice(0, n * 3));
      const seeds = new Float32Array(n);
      for (let i = 0; i < n; i++) seeds[i] = rng();
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
      const points = new THREE.Points(
        geo,
        this.track(
          new THREE.PointsMaterial({
            color: color(this.style.glow),
            size: 1,
            sizeAttenuation: false,
            transparent: true,
            opacity: 0.9,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
          }),
        ),
      );
      points.frustumCulled = false;
      this.world.add(points);
      this.spores.push({ points, seeds, origin });
    }
  }

  private stepLife(dt: number, t: number, motion: number) {
    this.swayTime.value = t * motion;
    if (this.mist) {
      this.mist.uniforms.time.value = t * motion;
      const stirs = this.mist.uniforms.stirs.value as THREE.Vector4[];
      let i = 0;
      for (const w of this.walkers.values()) if (i < STIRS) stirs[i++].set(w.pos.x, w.pos.y, Math.max(0.15, w.walking * motion), w.facing);
      for (; i < STIRS; i++) stirs[i].set(0, 0, 0, 0);
    }
    const glow = color(this.style.glow);
    const warm = color(this.style.crystalAlt);
    for (const fl of this.fireflies) {
      if (!fl.points.visible) continue;
      const pos = fl.points.geometry.getAttribute("position") as THREE.BufferAttribute;
      const col = fl.points.geometry.getAttribute("color") as THREE.BufferAttribute;
      const n = pos.count;
      for (let i = 0; i < n; i++) {
        const a = fl.seeds[i * 4];
        const b = fl.seeds[i * 4 + 1];
        const c = fl.seeds[i * 4 + 2];
        const tt = t * motion * (0.25 + c * 0.3);
        pos.setXYZ(
          i,
          Math.sin(tt + a * 20) * 3.2 * (0.4 + b),
          0.5 + c * 1.6 + Math.sin(tt * 1.7 + b * 9) * 0.35,
          Math.cos(tt * 0.8 + b * 17) * 3.2 * (0.4 + a),
        );
        const blink = Math.max(0, Math.sin(t * (1.5 + a * 2) + c * 30));
        const tint = fl.seeds[i * 4 + 3] < 0.7 ? glow : warm;
        col.setXYZ(i, tint.r * blink, tint.g * blink, tint.b * blink);
      }
      pos.needsUpdate = true;
      col.needsUpdate = true;
    }
    for (const sp of this.spores) {
      const pos = sp.points.geometry.getAttribute("position") as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const life = (t * 0.18 * motion + sp.seeds[i]) % 1;
        const room = roomAt(Math.round(sp.origin[i * 3]), Math.round(sp.origin[i * 3 + 2]));
        const show = this.seen.has(room) ? 1 : 0;
        pos.setXYZ(
          i,
          sp.origin[i * 3] + Math.sin(life * 6 + sp.seeds[i] * 40) * 0.25,
          show ? sp.origin[i * 3 + 1] + life * 2.2 : -5,
          sp.origin[i * 3 + 2] + Math.cos(life * 5 + sp.seeds[i] * 30) * 0.25,
        );
      }
      pos.needsUpdate = true;
    }
    for (const lf of this.leaves) {
      if (lf.t < 0) {
        lf.wait -= dt * motion;
        if (lf.wait > 0 || !this.seen.has(roomAt(Math.round(lf.from.x), Math.round(lf.from.z)))) continue;
        lf.t = 0;
        lf.mesh.visible = true;
      }
      lf.t += dt;
      const fall = lf.t * 0.55;
      lf.mesh.position.set(lf.from.x + Math.sin(lf.t * 2.4 + lf.spin) * 0.35, lf.from.y - fall, lf.from.z + Math.cos(lf.t * 1.8) * 0.2);
      lf.mesh.rotation.set(lf.t * 3 + lf.spin, lf.t * 2, 0);
      if (lf.mesh.position.y <= 0.03) {
        lf.t = -1;
        lf.wait = 4 + Math.random() * 10;
        lf.mesh.visible = false;
      }
    }
  }

  private nearestRoom(f: Floor, x: number, y: number) {
    const own = roomAt(Math.min(W - 1, Math.max(0, x)), Math.min(H - 1, Math.max(0, y)));
    for (const [dx, dy] of [[0, 0], ...neighbors8]) if (isFloor(f, x + dx, y + dy)) return roomAt(x + dx, y + dy);
    return own;
  }

  private buildDecor(f: Floor, rng: Rng) {
    const capGeo = new THREE.SphereGeometry(0.13, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2);
    const stemGeo = new THREE.CylinderGeometry(0.035, 0.045, 0.14, 5);
    const capMats = [this.track(basic(this.style.glow)), this.track(basic(this.style.glowAlt))];
    const stemMat = this.track(lambert(THINGS.stem));
    const blocked = new Set([...f.enemies, ...f.chests, f.fire, f.merchant, f.stairs].map((s) => idx(s.x, s.y)));
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        if (!isFloor(f, x, y) || blocked.has(idx(x, y))) continue;
        const room = f.rooms[roomAt(x, y)];
        if (Math.abs(x - room.x) < 1 || Math.abs(y - room.y) < 1) continue;
        const nearWall = neighbors8.some(([dx, dy]) => !isFloor(f, x + dx, y + dy));
        if (!nearWall || rng() > this.style.glows) continue;
        const cluster = new THREE.Group();
        const mat = capMats[rng() < 0.65 ? 0 : 1];
        for (let k = 0; k < 1 + Math.floor(rng() * 4); k++) {
          const s = 0.6 + rng() * 0.9;
          const stem = new THREE.Mesh(stemGeo, stemMat);
          const cap = new THREE.Mesh(capGeo, mat);
          const ox = (rng() - 0.5) * 0.6;
          const oz = (rng() - 0.5) * 0.6;
          stem.position.set(ox, 0.06 * s, oz);
          stem.scale.setScalar(s);
          cap.position.set(ox, 0.12 * s, oz);
          cap.scale.setScalar(s);
          cluster.add(stem, cap);
        }
        cluster.position.set(x, 0, y);
        this.addToRoom(room.id, cluster);
      }
  }

  private buildCamp(f: Floor) {
    const camp = new THREE.Group();
    const stoneMat = this.track(lambert(THINGS.stone));
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      const stone = new THREE.Mesh(new THREE.DodecahedronGeometry(0.1, 0), stoneMat);
      stone.position.set(Math.cos(a) * 0.36, 0.05, Math.sin(a) * 0.36);
      stone.scale.set(1, 0.7, 1);
      camp.add(stone);
    }
    const logMat = this.track(lambert(THINGS.log));
    for (let i = 0; i < 3; i++) {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.55, 6), logMat);
      log.rotation.set(Math.PI / 2 - 0.25, (i / 3) * Math.PI, 0);
      log.position.y = 0.08;
      camp.add(log);
    }
    const flameMat = this.track(
      basic(THINGS.fire, { transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    const coreMat = this.track(
      basic(THINGS.fireCore, { transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    for (let i = 0; i < 4; i++) {
      const flame = new THREE.Mesh(new THREE.ConeGeometry(i === 0 ? 0.13 : 0.09, i === 0 ? 0.55 : 0.4, 7), i === 0 ? coreMat : flameMat);
      const a = (i / 4) * Math.PI * 2;
      flame.position.set(i === 0 ? 0 : Math.cos(a) * 0.1, 0.3, i === 0 ? 0 : Math.sin(a) * 0.1);
      this.flames.push(flame);
      camp.add(flame);
    }
    const light = new THREE.PointLight(color(THINGS.fire), 14, 9, 1);
    light.position.y = 0.7;
    camp.add(light);
    this.fireLight = light;
    const count = 26;
    const seeds = new Float32Array(count);
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) seeds[i] = Math.random();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const embers = new THREE.Points(
      geo,
      this.track(
        new THREE.PointsMaterial({
          color: color(THINGS.ember),
          size: 2,
          sizeAttenuation: false,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      ),
    );
    camp.add(embers);
    this.embers = { points: embers, seeds };
    camp.position.set(f.fire.x, 0, f.fire.y);
    this.addToRoom(f.start, camp);
    this.buildMerchant(f);
  }

  private buildMerchant(f: Floor) {
    const g = new THREE.Group();
    const cloak = this.track(lambert(THINGS.cloak));
    const rugMat = this.track(lambert(THINGS.rug));
    const trim = this.track(lambert(THINGS.rugTrim));
    const rug = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.03, 0.7), rugMat);
    rug.position.y = 0.015;
    const edge = new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.02, 0.74), trim);
    edge.position.y = 0.005;
    const robe = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.6, 8), cloak);
    robe.position.set(-0.12, 0.33, -0.1);
    const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.12, 1), this.track(lambert(THINGS.skin)));
    head.position.set(-0.12, 0.68, -0.08);
    const hat = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.34, 8), cloak);
    hat.position.set(-0.12, 0.88, -0.1);
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.02, 12), trim);
    brim.position.set(-0.12, 0.74, -0.1);
    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.34, 0.2), this.track(lambert(THINGS.log)));
    pack.position.set(-0.12, 0.36, -0.32);
    const wares = [THINGS.slime, THINGS.eye, THINGS.trim].map((c, i) => {
      const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.16, 6), this.track(basic(c)));
      bottle.position.set(0.12 + i * 0.12, 0.11, 0.16);
      return bottle;
    });
    const lamp = new THREE.Mesh(new THREE.OctahedronGeometry(0.07, 0), this.track(basic(THINGS.fireCore)));
    lamp.position.set(0.18, 0.62, -0.12);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.62, 4), this.track(lambert(THINGS.log)));
    pole.position.set(0.18, 0.31, -0.12);
    g.add(edge, rug, robe, head, hat, brim, pack, pole, lamp, ...wares);
    g.position.set(f.merchant.x, 0, f.merchant.y);
    g.rotation.y = Math.atan2(f.rooms[f.start].x - f.merchant.x, f.rooms[f.start].y - f.merchant.y);
    g.userData.tile = { x: f.merchant.x, y: f.merchant.y };
    this.addToRoom(f.start, g);
  }

  private buildStairs(f: Floor) {
    const g = new THREE.Group();
    const dark = this.track(lambert(THINGS.stairs));
    const stepMat = this.track(lambert(this.style.floorAlt));
    const pit = new THREE.Mesh(new THREE.BoxGeometry(1, 0.1, 1), dark);
    pit.position.y = -0.9;
    g.add(pit);
    for (let i = 0; i < 4; i++) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.22, 0.24), stepMat);
      step.position.set(0, -0.12 - i * 0.2, -0.36 + i * 0.24);
      g.add(step);
    }
    const glow = new THREE.Mesh(
      new THREE.CircleGeometry(0.75, 24),
      this.track(
        new THREE.MeshBasicMaterial({
          map: radialTexture(GRADIENTS.stairsIn, GRADIENTS.stairsOut),
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      ),
    );
    glow.rotation.x = -Math.PI / 2;
    glow.position.y = 0.02;
    g.add(glow);
    const light = new THREE.PointLight(color(THINGS.stairsGlow), 12, 6, 1);
    light.position.y = -0.2;
    g.add(light);
    g.position.set(f.stairs.x, 0, f.stairs.y);
    this.addToRoom(roomAt(f.stairs.x, f.stairs.y), g);
  }

  private buildShafts(f: Floor, rng: Rng) {
    const length = BEAM_HEIGHT / SUN_DIR.y;
    const up = new THREE.Vector3(0, 1, 0);
    for (const id of f.shafts) {
      const room = f.rooms[id];
      const g = new THREE.Group();
      const width = 2.2 + rng() * 0.8;
      for (let k = 0; k < BEAM_RIBBONS; k++) {
        const mat = this.track(
          new THREE.ShaderMaterial({
            uniforms: THREE.UniformsUtils.clone(SHAFT_SHADER.uniforms),
            vertexShader: SHAFT_SHADER.vertexShader,
            fragmentShader: SHAFT_SHADER.fragmentShader,
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            side: THREE.DoubleSide,
          }),
        );
        mat.uniforms.tint.value = color(this.style.shaft);
        mat.uniforms.power.value = this.style.shaftPower * 0.9;
        mat.uniforms.seed.value = rng() * 20;
        this.shafts.push(mat);
        const ribbon = new THREE.Mesh(new THREE.PlaneGeometry(width * (0.55 + 0.45 * rng()), length), mat);
        ribbon.quaternion.setFromUnitVectors(up, SUN_DIR);
        ribbon.rotateY((k / BEAM_RIBBONS) * Math.PI + rng() * 0.3);
        ribbon.position.copy(SUN_DIR).multiplyScalar(length / 2);
        g.add(ribbon);
      }
      const n = 46;
      const base = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const a = rng() * Math.PI * 2;
        const r = Math.sqrt(rng()) * 1.2;
        const h = 0.2 + rng() * 3.2;
        base[i * 3] = Math.cos(a) * r + (SUN_DIR.x / SUN_DIR.y) * h;
        base[i * 3 + 1] = h;
        base[i * 3 + 2] = Math.sin(a) * r + (SUN_DIR.z / SUN_DIR.y) * h;
      }
      const dustGeo = new THREE.BufferGeometry();
      dustGeo.setAttribute("position", new THREE.BufferAttribute(base.slice(), 3));
      const motes = new THREE.Points(
        dustGeo,
        this.track(
          new THREE.PointsMaterial({
            color: color(this.style.dust),
            size: 1,
            sizeAttenuation: false,
            transparent: true,
            opacity: 0.9,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
          }),
        ),
      );
      g.add(motes);
      this.dust.push({ points: motes, base, phase: rng() * 10 });
      g.position.set(room.x + (rng() - 0.5) * 1.5, 0, room.y + (rng() - 0.5) * 1.5);
      this.addToRoom(id, g);
      this.shaftSpots.push(g.position.clone());
    }
  }

  private aimSunSpots(around: THREE.Vector3) {
    const away = (p: THREE.Vector3) => Math.abs(p.x - around.x) + Math.abs(p.z - around.z);
    const nearest = [...this.shaftSpots].sort((a, b) => away(a) - away(b));
    const reach = (BEAM_HEIGHT / SUN_DIR.y) * 1.4;
    this.sunSpots.forEach((light, i) => {
      const at = nearest[i];
      light.intensity = at ? this.style.sunPower * 2.4 : 0;
      if (!at) return;
      light.target.position.copy(at);
      light.position.copy(SUN_DIR).multiplyScalar(reach).add(at);
    });
  }

  private buildDrips() {
    const dropMat = this.track(basic(this.style.drip, { transparent: true, opacity: 0.85 }));
    const ringMat = this.track(basic(this.style.drip, { transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide }));
    const dropGeo = new THREE.BoxGeometry(0.06, 0.06, 0.06);
    dropGeo.scale(1, 3, 1);
    const ringGeo = new THREE.RingGeometry(0.1, 0.17, 12);
    ringGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < DRIPS; i++) {
      const drop = new THREE.Mesh(dropGeo, dropMat);
      const ring = new THREE.Mesh(ringGeo, ringMat.clone());
      this.materials.push(ring.material as THREE.Material);
      drop.visible = false;
      ring.visible = false;
      this.world.add(drop, ring);
      this.drips.push({ drop, ring, x: 0, z: 0, y: -1, v: 0, wait: Math.random() * 3, ring_t: -1 });
    }
  }

  private addToRoom(room: number, obj: THREE.Object3D) {
    obj.visible = this.seen.has(room);
    this.roomObjects[room]?.push(obj);
    this.world.add(obj);
  }

  private applyReveal(force = false) {
    let changed = force;
    for (let r = 0; r < 16; r++) {
      const target = this.revealTarget[r];
      const now = this.reveal[r];
      if (now === target && !force) continue;
      this.reveal[r] = this.opts.reduced ? target : now + Math.sign(target - now) * Math.min(Math.abs(target - now), 0.03);
      changed = true;
    }
    if (!changed) return;
    for (let i = 0; i < W * H; i++) {
      this.fogData[i * 2] = Math.round(this.reveal[this.tileRoom[i]] * 255);
      this.fogData[i * 2 + 1] = this.floor?.tiles[i] ? 255 : 0;
    }
    this.fogTex.needsUpdate = true;
  }

  sync(data: SceneData) {
    const f = this.floor;
    if (!f) return;
    this.stir();
    const seen = new Set(data.seen);
    for (let r = 0; r < 16; r++) {
      const was = this.seen.has(r);
      const is = seen.has(r);
      this.revealTarget[r] = is ? 1 : 0;
      if (was !== is) for (const o of this.roomObjects[r] ?? []) o.visible = is;
    }
    const first = this.seen.size === 0;
    this.seen = seen;
    if (first) {
      for (let r = 0; r < 16; r++) this.reveal[r] = this.revealTarget[r];
      this.applyReveal(true);
    }
    for (const fl of this.fireflies) fl.points.visible = seen.has(fl.room);

    const live = new Set<string>();
    data.players.forEach((p, i) => {
      live.add(p.id);
      let w = this.walkers.get(p.id);
      if (!w) {
        w = this.makeWalker(p);
        this.walkers.set(p.id, w);
      }
      if (p.me) this.me = p.id;
      if (w.moves !== p.moves) {
        w.moves = p.moves;
        for (let k = 2; k + 1 < p.path.length; k += 2) w.queue.push(new THREE.Vector2(p.path[k], p.path[k + 1]));
        if (p.path.length <= 2) w.queue.push(new THREE.Vector2(p.x, p.y));
      }
      w.target = { x: p.x, y: p.y };
      w.isDown = p.down;
      w.group.visible = !p.below;
      w.light = p.below ? null : (this.torches[i] ?? null);
    });
    for (const [id, w] of this.walkers)
      if (!live.has(id)) {
        this.world.remove(w.group);
        this.walkers.delete(id);
      }

    const foes = new Set(data.enemies.map((e) => e.id));
    for (const [id, m] of this.monsters)
      if (!foes.has(id)) {
        this.burst("poof", m.x, m.y);
        this.world.remove(m.group);
        this.monsters.delete(id);
      }
    for (const e of data.enemies)
      if (!this.monsters.has(e.id)) {
        const m = this.makeMonster(e.kind, e.x, e.y, e.elite);
        this.monsters.set(e.id, m);
      }
    for (const m of this.monsters.values()) m.group.visible = this.seen.has(roomAt(m.x, m.y));

    const boxes = new Set(data.chests.map((c) => c.id));
    for (const [id, c] of this.chests)
      if (!boxes.has(id)) {
        this.world.remove(c.group);
        this.chests.delete(id);
      }
    for (const c of data.chests) {
      let chest = this.chests.get(c.id);
      if (!chest) {
        chest = this.makeChest(
          c.x,
          c.y,
          c.opened,
          f.chests.some((m) => m.mimic && m.x === c.x && m.y === c.y),
        );
        this.chests.set(c.id, chest);
      }
      chest.target = c.opened ? 1 : 0;
      chest.group.visible = this.seen.has(roomAt(c.x, c.y));
    }
    const piles = new Set(data.piles.map((g) => g.id));
    for (const [id, g] of this.piles)
      if (!piles.has(id)) {
        this.world.remove(g.group);
        this.piles.delete(id);
      }
    for (const g of data.piles) {
      if (!this.piles.has(g.id)) this.piles.set(g.id, { group: this.makePile(g.x, g.y), x: g.x, y: g.y });
      this.piles.get(g.id)!.group.visible = this.seen.has(roomAt(g.x, g.y));
    }
  }

  private makeWalker(p: ScenePlayer): Walker {
    const g = new THREE.Group();
    const body = new THREE.Group();
    const cloth = this.track(lambert(p.color));
    const dark = this.track(lambert(THINGS.log));
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.21, 0.42, 7), cloth);
    torso.position.y = 0.3;
    const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.13, 1), this.track(lambert(THINGS.skin)));
    head.position.set(0, 0.64, 0.02);
    const hood = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.3, 7), cloth);
    hood.position.set(0, 0.76, -0.03);
    hood.rotation.x = -0.25;
    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.24, 0.12), dark);
    pack.position.set(0, 0.36, -0.16);
    const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.26, 6), this.track(lambert(THINGS.stem)));
    roll.rotation.z = Math.PI / 2;
    roll.position.set(0, 0.5, -0.16);
    const feet = [-1, 1].map((sd) => {
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.07, 0.12), dark);
      foot.position.set(sd * 0.07, 0.035, 0.02);
      return foot;
    });
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.4, 5), dark);
    stick.position.set(0.21, 0.38, 0.08);
    stick.rotation.z = -0.25;
    const flame = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.06, 0),
      this.track(basic(THINGS.fireCore, { transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending })),
    );
    flame.position.set(0.26, 0.62, 0.08);
    body.add(pack, roll, ...feet);
    body.add(torso, head, hood, stick, flame);
    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.3, 18),
      this.track(basic(THINGS.shadow, { transparent: true, opacity: 0.45, depthWrite: false })),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.01;
    g.add(body, shadow);
    if (p.me) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.34, 0.4, 28),
        this.track(basic(p.color, { transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending })),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.015;
      g.add(ring);
    }
    g.position.set(p.x, 0, p.y);
    g.scale.setScalar(1.35);
    this.world.add(g);
    return {
      group: g,
      body,
      queue: [],
      pos: new THREE.Vector2(p.x, p.y),
      facing: 0,
      moves: p.moves,
      walking: 0,
      light: null,
      target: { x: p.x, y: p.y },
      down: p.down ? 1 : 0,
      isDown: p.down,
    };
  }

  private makeMonster(kind: EnemyKind, x: number, y: number, elite: boolean): Monster {
    const g = new THREE.Group();
    const parts: THREE.Object3D[] = [];
    const eyeMat = this.track(basic(THINGS.eye));
    const darkEye = this.track(basic(THINGS.eyeDark));
    const eyes = (mat: THREE.Material, y0: number, z: number, spread: number, r = 0.035) => {
      for (const s of [-1, 1]) {
        const e = new THREE.Mesh(new THREE.SphereGeometry(r, 6, 5), mat);
        e.position.set(s * spread, y0, z);
        g.add(e);
      }
    };
    if (kind === "slime") {
      const blob = new THREE.Mesh(
        new THREE.SphereGeometry(0.32, 18, 12),
        this.track(new THREE.MeshPhongMaterial({ color: color(THINGS.slime), shininess: 90, transparent: true, opacity: 0.82 })),
      );
      blob.position.y = 0.24;
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), this.track(basic(THINGS.slimeCore)));
      core.position.y = 0.2;
      g.add(core, blob);
      parts.push(blob);
      eyes(darkEye, 0.34, 0.24, 0.1, 0.045);
    }
    if (kind === "bat") {
      const body = new THREE.Group();
      const torso = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), this.track(lambert(THINGS.bat)));
      body.add(torso);
      const wingShape = new THREE.Shape();
      wingShape.moveTo(0, 0);
      wingShape.lineTo(0.42, 0.12);
      wingShape.lineTo(0.36, -0.06);
      wingShape.lineTo(0.22, -0.02);
      wingShape.lineTo(0.12, -0.1);
      wingShape.lineTo(0, 0);
      const wingMat = this.track(lambert(THINGS.batWing, { side: THREE.DoubleSide }));
      for (const s of [-1, 1]) {
        const wing = new THREE.Mesh(new THREE.ShapeGeometry(wingShape), wingMat);
        wing.scale.x = s;
        wing.rotation.x = -Math.PI / 2;
        body.add(wing);
        parts.push(wing);
      }
      body.position.y = 0.95;
      g.add(body);
      parts.unshift(body);
      const e1 = new THREE.Mesh(new THREE.SphereGeometry(0.03, 6, 5), eyeMat);
      const e2 = e1.clone();
      e1.position.set(-0.05, 0.03, 0.12);
      e2.position.set(0.05, 0.03, 0.12);
      body.add(e1, e2);
    }
    if (kind === "skeleton") {
      const bone = this.track(lambert(THINGS.bone));
      const ribs = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.24, 4, 8), bone);
      ribs.position.y = 0.42;
      const skull = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 10), bone);
      skull.position.y = 0.8;
      for (const s of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.3, 5), bone);
        leg.position.set(s * 0.07, 0.15, 0);
        const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.34, 5), bone);
        arm.position.set(s * 0.2, 0.45, 0);
        arm.rotation.z = s * 0.3;
        g.add(leg, arm);
      }
      g.add(ribs, skull);
      parts.push(skull);
      eyes(eyeMat, 0.82, 0.12, 0.055, 0.03);
    }
    if (kind === "spider") {
      const dark = this.track(lambert(THINGS.spider));
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), dark);
      body.position.set(0, 0.24, 0.08);
      const abdomen = new THREE.Mesh(new THREE.SphereGeometry(0.23, 12, 10), dark);
      abdomen.position.set(0, 0.3, -0.22);
      g.add(body, abdomen);
      for (let i = 0; i < 8; i++) {
        const side = i < 4 ? -1 : 1;
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.012, 0.5, 4), dark);
        const k = i % 4;
        leg.position.set(side * 0.24, 0.2, 0.18 - k * 0.12);
        leg.rotation.set(0, 0, side * 1.0);
        leg.rotation.y = (k - 1.5) * 0.35 * side;
        g.add(leg);
        parts.push(leg);
      }
      eyes(eyeMat, 0.3, 0.22, 0.05, 0.028);
      eyes(eyeMat, 0.34, 0.2, 0.025, 0.02);
    }
    if (kind === "troll") {
      const skin = this.track(lambert(THINGS.troll));
      const darker = this.track(lambert(THINGS.trollDark));
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.34, 0.42, 4, 12), skin);
      body.position.y = 0.62;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 10), skin);
      head.position.set(0, 1.22, 0.06);
      const belly = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 10), darker);
      belly.position.set(0, 0.55, 0.14);
      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.42, 4, 8), skin);
      arm.position.set(-0.46, 0.66, 0);
      arm.rotation.z = 0.35;
      const club = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.05, 0.85, 7), this.track(lambert(THINGS.club)));
      club.position.set(0.5, 0.7, 0.12);
      club.rotation.set(0.4, 0, -0.5);
      g.add(body, belly, head, arm, club);
      parts.push(body, club);
      eyes(eyeMat, 1.26, 0.25, 0.08, 0.035);
    }
    if (kind === "goblin") {
      const skin = this.track(lambert(THINGS.goblin));
      const dark = this.track(lambert(THINGS.goblinDark));
      const body = new THREE.Group();
      const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.16, 4, 8), dark);
      torso.position.y = 0.3;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), skin);
      head.position.set(0, 0.58, 0.02);
      for (const sd of [-1, 1]) {
        const ear = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.22, 5), skin);
        ear.position.set(sd * 0.17, 0.62, 0);
        ear.rotation.z = -sd * 1.2;
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.16, 5), skin);
        leg.position.set(sd * 0.06, 0.08, 0);
        body.add(ear, leg);
      }
      const arm = new THREE.Group();
      arm.position.set(0.16, 0.36, 0.04);
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.26, 0.06), this.track(lambert(THINGS.blade)));
      blade.position.set(0.02, 0.1, 0.06);
      arm.add(blade);
      body.add(torso, head, arm);
      g.add(body);
      parts.push(body, arm);
      const e1 = new THREE.Mesh(new THREE.SphereGeometry(0.03, 6, 5), eyeMat);
      const e2 = e1.clone();
      e1.position.set(-0.06, 0.6, 0.15);
      e2.position.set(0.06, 0.6, 0.15);
      body.add(e1, e2);
    }
    if (kind === "ghost" || kind === "wraith") {
      const wraith = kind === "wraith";
      const sheet = this.track(lambert(wraith ? THINGS.wraith : THINGS.ghost, { transparent: true, opacity: wraith ? 0.9 : 0.72 }));
      const body = new THREE.Group();
      const hood = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), sheet);
      hood.position.y = 0.72;
      const robe = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.62, 10, 1, true), sheet);
      robe.position.y = 0.42;
      body.add(hood, robe);
      if (wraith)
        for (const sd of [-1, 1]) {
          const claw = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.3, 5), sheet);
          claw.position.set(sd * 0.26, 0.5, 0.06);
          claw.rotation.z = sd * 2.4;
          body.add(claw);
        }
      const glow = this.track(basic(wraith ? THINGS.wraithEye : THINGS.eyeDark));
      for (const sd of [-1, 1]) {
        const e = new THREE.Mesh(new THREE.SphereGeometry(0.035, 6, 5), glow);
        e.position.set(sd * 0.07, 0.74, 0.17);
        body.add(e);
      }
      body.position.y = 0.15;
      g.add(body);
      parts.push(body);
    }
    if (kind === "golem") {
      const stone = this.track(lambert(THINGS.golem));
      const dark = this.track(lambert(THINGS.golemDark));
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.5, 0.4), stone);
      body.position.y = 0.62;
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.24, 0.26), dark);
      head.position.set(0, 1.0, 0.04);
      const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.09, 0), this.track(basic(THINGS.golemGlow)));
      core.position.set(0, 0.66, 0.21);
      for (const sd of [-1, 1]) {
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.5, 0.2), dark);
        arm.position.set(sd * 0.4, 0.52, 0);
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.36, 0.2), dark);
        leg.position.set(sd * 0.15, 0.18, 0);
        g.add(arm, leg);
      }
      g.add(body, head, core);
      parts.push(core);
      const glow = this.track(basic(THINGS.golemGlow));
      for (const sd of [-1, 1]) {
        const e = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.03, 0.02), glow);
        e.position.set(sd * 0.07, 1.02, 0.18);
        g.add(e);
      }
    }
    if (kind === "mimic") {
      const wood = this.track(lambert(THINGS.chest));
      const trim = this.track(lambert(THINGS.trim));
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.32, 0.42), wood);
      base.position.y = 0.16;
      const jaw = new THREE.Group();
      jaw.position.set(0, 0.32, -0.21);
      const lid = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.16, 0.42), wood);
      lid.position.set(0, 0.08, 0.21);
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.04, 0.44), trim);
      band.position.set(0, 0.02, 0.21);
      jaw.add(lid, band);
      const toothMat = this.track(lambert(THINGS.teeth));
      for (let i = 0; i < 6; i++) {
        const t = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.09, 4), toothMat);
        t.position.set(-0.25 + i * 0.1, 0.36, 0.19);
        t.rotation.x = Math.PI;
        g.add(t);
        const u = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.09, 4), toothMat);
        u.position.set(-0.25 + i * 0.1, -0.03, 0.4);
        jaw.add(u);
      }
      const tongue = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.03, 0.3), this.track(lambert(THINGS.tongue)));
      tongue.position.set(0, 0.33, 0.24);
      tongue.rotation.x = 0.4;
      g.add(base, jaw, tongue);
      parts.push(jaw);
      eyes(eyeMat, 0.5, 0.05, 0.12, 0.04);
    }
    if (kind === "wyrm") {
      const scale = this.track(lambert(THINGS.wyrm));
      const belly = this.track(lambert(THINGS.wyrmBelly));
      const hornMat = this.track(lambert(THINGS.horn));
      const coil = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.13, 8, 18), scale);
      coil.rotation.x = Math.PI / 2;
      coil.position.y = 0.18;
      g.add(coil);
      const neck = new THREE.Group();
      neck.position.set(0, 0.25, 0.3);
      let at = neck as THREE.Object3D;
      for (let i = 0; i < 4; i++) {
        const seg = new THREE.Group();
        seg.position.set(0, i === 0 ? 0 : 0.24, i === 0 ? 0 : 0.04);
        const ball = new THREE.Mesh(new THREE.SphereGeometry(0.16 - i * 0.015, 10, 8), i % 2 ? belly : scale);
        seg.add(ball);
        at.add(seg);
        parts.push(seg);
        at = seg;
      }
      const head = new THREE.Group();
      head.position.set(0, 0.2, 0.08);
      const skull = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.2, 0.38), scale);
      const snout = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, 0.2), belly);
      snout.position.set(0, -0.04, 0.24);
      head.add(skull, snout);
      for (const sd of [-1, 1]) {
        const horn = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.26, 5), hornMat);
        horn.position.set(sd * 0.11, 0.16, -0.12);
        horn.rotation.x = -0.6;
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.035, 6, 5), this.track(basic(THINGS.fireCore)));
        eye.position.set(sd * 0.1, 0.05, 0.16);
        head.add(horn, eye);
      }
      at.add(head);
      for (const sd of [-1, 1]) {
        const wing = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.5, 3), this.track(lambert(THINGS.wyrm, { side: THREE.DoubleSide })));
        wing.position.set(sd * 0.4, 0.5, 0.1);
        wing.rotation.set(0.3, 0, sd * 1.1);
        wing.scale.z = 0.15;
        g.add(wing);
      }
    }
    if (elite) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.34, 0.42, 24),
        this.track(basic(THINGS.elite, { transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending })),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.02;
      g.add(ring);
    }
    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(kind === "troll" || kind === "golem" || kind === "wyrm" ? 0.42 : 0.28, 18),
      this.track(basic(THINGS.shadow, { transparent: true, opacity: 0.45, depthWrite: false })),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.01;
    g.add(shadow);
    g.position.set(x, 0, y);
    g.rotation.y = Math.random() * Math.PI * 2;
    g.userData.tile = { x, y };
    const size = MONSTER_SCALE[kind] * (elite ? ELITE_SCALE : 1);
    g.scale.setScalar(size);
    this.world.add(g);
    return { group: g, kind, x, y, phase: Math.random() * 10, parts, hit: 0, size };
  }

  private makeChest(x: number, y: number, opened: boolean, mimic: boolean) {
    const g = new THREE.Group();
    const wood = this.track(lambert(THINGS.chest));
    const trim = this.track(lambert(THINGS.trim, { emissive: color(THINGS.trim), emissiveIntensity: 0.25 }));
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.34, 0.42), wood);
    base.position.y = 0.17;
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.05, 0.44), trim);
    band.position.y = 0.3;
    const lidPivot = new THREE.Group();
    lidPivot.position.set(0, 0.34, -0.21);
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.62, 12, 1, false, 0, Math.PI), wood);
    lid.rotation.z = Math.PI / 2;
    lid.rotation.y = Math.PI / 2;
    lid.position.set(0, 0, 0.21);
    const lock = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, 0.03), trim);
    lock.position.set(0, 0.06, 0.43);
    lidPivot.add(lid, lock);
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.32), this.track(basic(THINGS.goldGlow)));
    glow.rotation.x = -Math.PI / 2;
    glow.position.y = 0.3;
    g.add(base, band, lidPivot, glow);
    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.4, 18),
      this.track(basic(THINGS.shadow, { transparent: true, opacity: 0.4, depthWrite: false })),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.01;
    g.add(shadow);
    g.position.set(x, 0, y);
    g.rotation.y = (Math.round(Math.random() * 4) * Math.PI) / 2 + 0.3;
    g.userData.tile = { x, y };
    if (opened) lidPivot.rotation.x = -1.9;
    this.world.add(g);
    return { group: g, lid: lidPivot, open: opened ? 1 : 0, target: opened ? 1 : 0, x, y, mimic };
  }

  private makePile(x: number, y: number) {
    const g = new THREE.Group();
    const gold = this.track(lambert(THINGS.gold, { emissive: color(THINGS.goldGlow), emissiveIntensity: 0.45 }));
    const coin = new THREE.CylinderGeometry(0.07, 0.07, 0.025, 12);
    for (let i = 0; i < 9; i++) {
      const c = new THREE.Mesh(coin, gold);
      c.position.set((Math.random() - 0.5) * 0.3, 0.015 + Math.floor(i / 4) * 0.026, (Math.random() - 0.5) * 0.3);
      c.rotation.set((Math.random() - 0.5) * 0.4, 0, (Math.random() - 0.5) * 0.4);
      g.add(c);
    }
    g.position.set(x, 0, y);
    this.world.add(g);
    return g;
  }

  burst(kind: Burst, x: number, y: number) {
    this.stir();
    const tint = { hit: THINGS.eye, poof: THINGS.poof, gold: THINGS.gold, heal: this.style.glow, down: THINGS.eye }[kind];
    const n = kind === "gold" ? 24 : 18;
    const pos = new Float32Array(n * 3);
    const vel = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = x;
      pos[i * 3 + 1] = 0.5;
      pos[i * 3 + 2] = y;
      const a = Math.random() * Math.PI * 2;
      const s = 0.8 + Math.random() * 1.6;
      vel[i * 3] = Math.cos(a) * s;
      vel[i * 3 + 1] = 1.5 + Math.random() * 2.5;
      vel[i * 3 + 2] = Math.sin(a) * s;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const points = new THREE.Points(
      geo,
      new THREE.PointsMaterial({
        color: color(tint),
        size: 3,
        sizeAttenuation: false,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.world.add(points);
    this.sparks.push({ points, vel, life: 0, max: 0.9 });
    for (const m of this.monsters.values()) if (m.x === x && m.y === y && kind === "hit") m.hit = 1;
  }

  private marker(x: number, y: number) {
    this.stir();
    const mesh = new THREE.Mesh(
      new THREE.RingGeometry(0.28, 0.36, 28),
      new THREE.MeshBasicMaterial({
        color: color(THINGS.white),
        transparent: true,
        opacity: 0.8,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, 0.02, y);
    this.world.add(mesh);
    this.markers.push({ mesh, t: 0 });
  }

  private tileAt(clientX: number, clientY: number) {
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.ray.setFromCamera(ndc, this.camera);
    const things = [...this.monsters.values()]
      .map((m) => m.group)
      .concat([...this.chests.values()].map((c) => c.group))
      .filter((g) => g.visible);
    const hit = this.ray.intersectObjects(things, true)[0];
    if (hit) {
      let o: THREE.Object3D | null = hit.object;
      while (o && !o.userData.tile) o = o.parent;
      if (o) return o.userData.tile as { x: number; y: number };
    }
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const at = new THREE.Vector3();
    if (!this.ray.ray.intersectPlane(plane, at)) return null;
    return { x: Math.round(at.x), y: Math.round(at.z) };
  }

  private onDown = (e: PointerEvent) => {
    this.pointer.push({ id: e.pointerId, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, at: performance.now(), moved: false });
    if (this.pointer.length === 2) {
      this.pinchFrom = Math.hypot(this.pointer[0].x - this.pointer[1].x, this.pointer[0].y - this.pointer[1].y);
      this.zoomFrom = this.zoom;
    }
  };

  private onMove = (e: PointerEvent) => {
    const p = this.pointer.find((q) => q.id === e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (Math.hypot(p.x - p.sx, p.y - p.sy) > 10) p.moved = true;
    if (this.pointer.length === 2) {
      const d = Math.hypot(this.pointer[0].x - this.pointer[1].x, this.pointer[0].y - this.pointer[1].y);
      this.zoom = Math.min(1.8, Math.max(0.55, this.zoomFrom * (d / Math.max(1, this.pinchFrom))));
      this.frameCamera();
      return;
    }
    if (!p.moved) return;
    const perPx = (this.camera.right - this.camera.left) / this.canvas.clientWidth;
    const right = new THREE.Vector3(Math.cos(YAW), 0, -Math.sin(YAW));
    const forward = new THREE.Vector3(Math.sin(YAW), 0, Math.cos(YAW));
    this.pan.addScaledVector(right, -dx * perPx).addScaledVector(forward, (-dy * perPx) / Math.cos(PITCH - 0.35));
    this.panAt = performance.now();
  };

  private onUp = (e: PointerEvent) => {
    const p = this.pointer.find((q) => q.id === e.pointerId);
    this.pointer = this.pointer.filter((q) => q.id !== e.pointerId);
    if (!p || p.moved || this.pointer.length > 0 || performance.now() - p.at > 600) return;
    const tile = this.tileAt(e.clientX, e.clientY);
    if (!tile) return;
    const aim = this.opts.onTap(tile.x, tile.y);
    if (aim) this.marker(aim.x, aim.y);
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    this.zoom = Math.min(1.8, Math.max(0.55, this.zoom * (e.deltaY > 0 ? 0.9 : 1.1)));
    this.frameCamera();
  };

  private onVisible = () => {
    if (document.hidden) cancelAnimationFrame(this.frame);
    else if (!this.warming) {
      this.stir();
      this.clock.getDelta();
      this.loop();
    }
  };

  recenter() {
    this.pan.set(0, 0, 0);
  }

  get resting() {
    const mine = this.me ? this.walkers.get(this.me) : null;
    if (!mine || this.warming) return false;
    for (const w of this.walkers.values()) if (w.queue.length) return false;
    return this.focus.equals(this.goalFor(mine));
  }

  get panned() {
    return this.pan.lengthSq() > 4;
  }

  positionOf(id: string) {
    const w = this.walkers.get(id);
    return w ? { x: w.pos.x, y: w.pos.y } : null;
  }

  private loop = () => {
    if (this.disposed) return;
    this.frame = requestAnimationFrame(this.loop);
    const now = performance.now();
    const real = Math.min(0.5, this.clock.getDelta());
    this.followMe(real);
    const target = this.viewTarget();
    const at = this.toView(target);
    const idle = this.lively === 0 && this.resting;
    const every = !idle ? FRAME_MS : this.opts.reduced ? Infinity : IDLE_FRAME_MS;
    if (now - this.drawnAt >= every || this.offGrid(at)) {
      this.lively = Math.max(0, this.lively - 1);
      const since = Math.min(0.5, (now - this.drawnAt) / 1000);
      this.drawnAt = now;
      this.draws++;
      this.step(Math.min(0.05, since), this.clock.elapsedTime, since);
      this.aimSunSpots(target);
      this.snapCamera(at, target);
      this.postMat.uniforms.invPV.value.multiplyMatrices(this.camera.matrixWorld, this.camera.projectionMatrixInverse);
      this.renderer.setRenderTarget(this.target);
      this.renderer.render(this.scene, this.camera);
      this.renderer.setRenderTarget(null);
      this.renderer.render(this.post, this.postCam);
    } else if (idle) return;
    this.slide(at);
    this.placeLabels();
  };

  private goalFor(mine: Walker) {
    return new THREE.Vector3(mine.pos.x, 0, mine.pos.y).add(this.pan);
  }

  private followMe(real: number) {
    const mine = this.me ? this.walkers.get(this.me) : null;
    if (!mine) return;
    if (mine.queue.length && performance.now() - this.panAt > 300) this.pan.multiplyScalar(Math.max(0, 1 - real * 4));
    const goal = this.goalFor(mine);
    if (this.focus.distanceTo(goal) < AT_REST) this.focus.copy(goal);
    else this.focus.lerp(goal, 1 - Math.exp(-real * 6));
  }

  private viewTarget() {
    const mine = this.me ? this.walkers.get(this.me) : null;
    return mine ? this.focus.clone() : this.focus.clone().add(this.pan);
  }

  private get unit() {
    return (this.camera.right - this.camera.left) / this.renderW;
  }

  private toView(target: THREE.Vector3) {
    const local = target.clone().applyQuaternion(this.snapQ);
    return new THREE.Vector2(local.x / this.unit, local.y / this.unit);
  }

  private snapCamera(at: THREE.Vector2, target: THREE.Vector3) {
    this.drawnGrid.set(Math.round(at.x), Math.round(at.y));
    const depth = target.clone().applyQuaternion(this.snapQ).z;
    const snapped = new THREE.Vector3(this.drawnGrid.x * this.unit, this.drawnGrid.y * this.unit, depth).applyQuaternion(
      this.camera.quaternion,
    );
    this.camera.position.copy(snapped).add(this.camOff);
    this.camera.updateMatrixWorld();
  }

  private offGrid(at: THREE.Vector2) {
    return Math.max(Math.abs(at.x - this.drawnGrid.x), Math.abs(at.y - this.drawnGrid.y)) > MARGIN - 0.5;
  }

  private slide(at: THREE.Vector2) {
    const px = Math.round((-MARGIN - (at.x - this.drawnGrid.x)) * this.scale);
    const py = Math.round((-MARGIN + (at.y - this.drawnGrid.y)) * this.scale);
    if (px / this.dpr === this.shiftX && py / this.dpr === this.shiftY) return;
    this.shiftX = px / this.dpr;
    this.shiftY = py / this.dpr;
    this.canvas.style.transform = `translate3d(${this.shiftX}px, ${this.shiftY}px, 0)`;
  }

  private step(dt: number, t: number, real: number) {
    this.applyReveal();
    const motion = this.opts.reduced ? 0 : 1;
    for (const w of this.walkers.values()) {
      if (w.queue.length) {
        let left = WALK_TPS * real * (w.queue.length > 6 ? 1.6 : 1);
        while (w.queue.length && (left > 0 || this.opts.reduced)) {
          const next = w.queue[0];
          const d = next.clone().sub(w.pos);
          const len = d.length();
          if (len > 0.001) w.facing = Math.atan2(d.x, d.y);
          if (len <= left || this.opts.reduced) {
            w.pos.copy(next);
            w.queue.shift();
            left -= len;
          } else {
            w.pos.addScaledVector(d, left / len);
            left = 0;
          }
        }
        w.walking = Math.min(1, w.walking + dt * 8);
      } else {
        w.walking = Math.max(0, w.walking - dt * 6);
        if (Math.abs(w.pos.x - w.target.x) + Math.abs(w.pos.y - w.target.y) > 0.01) {
          this.burst("poof", w.pos.x, w.pos.y);
          w.pos.set(w.target.x, w.target.y);
          this.burst("heal", w.target.x, w.target.y);
        }
      }
      w.group.position.set(w.pos.x, 0, w.pos.y);
      w.body.position.y = Math.abs(Math.sin(t * 14)) * 0.07 * w.walking * motion;
      w.body.rotation.y += (((w.facing - w.body.rotation.y + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * Math.min(1, dt * 12);
      w.down += ((w.isDown ? 1 : 0) - w.down) * Math.min(1, dt * 8);
      w.body.rotation.z = w.down * (Math.PI / 2);
      w.body.position.x = w.down * 0.25;
      if (w.light) {
        w.light.position.set(w.pos.x + 0.2, 2.4, w.pos.y + 0.1);
        let near = 0;
        for (const o of this.walkers.values()) if (Math.abs(o.pos.x - w.pos.x) + Math.abs(o.pos.y - w.pos.y) < TORCH_SHARE) near++;
        w.light.intensity = (TORCH_POWER + (Math.sin(t * 9.1 + w.pos.x) * 0.8 + Math.sin(t * 23.7) * 0.5) * motion) / Math.sqrt(near);
      }
    }
    for (let i = 0; i < this.torches.length; i++)
      if (![...this.walkers.values()].some((w) => w.light === this.torches[i])) this.torches[i].intensity = 0;

    for (const m of this.monsters.values()) {
      const p = t + m.phase;
      m.hit = Math.max(0, m.hit - dt * 4);
      const pop = 1 + m.hit * 0.2;
      m.group.scale.setScalar(m.size * pop);
      if (m.kind === "slime") {
        const sq = Math.sin(p * 3) * 0.07 * motion;
        m.parts[0].scale.set(1 + sq, 0.78 - sq, 1 + sq);
      } else if (m.kind === "bat") {
        m.parts[0].position.y = 0.95 + Math.sin(p * 2.2) * 0.12 * motion;
        const flap = Math.sin(p * 16) * 0.7 * motion;
        m.parts[1].rotation.y = flap;
        m.parts[2].rotation.y = -flap;
      } else if (m.kind === "troll") {
        m.parts[0].scale.set(1, 1 + Math.sin(p * 1.4) * 0.03 * motion, 1);
      } else if (m.kind === "skeleton") {
        m.parts[0].rotation.z = Math.sin(p * 1.2) * 0.12 * motion;
      } else if (m.kind === "spider") {
        m.parts.forEach((leg, i) => (leg.rotation.x = Math.sin(p * 6 + i) * 0.12 * motion));
      } else if (m.kind === "goblin") {
        m.parts[0].position.y = Math.abs(Math.sin(p * 4)) * 0.05 * motion;
        m.parts[1].rotation.x = Math.sin(p * 3) * 0.5 * motion;
      } else if (m.kind === "ghost" || m.kind === "wraith") {
        m.parts[0].position.y = 0.15 + Math.sin(p * 1.8) * 0.08 * motion;
        m.parts[0].rotation.z = Math.sin(p * 1.1) * 0.08 * motion;
      } else if (m.kind === "golem") {
        m.parts[0].scale.setScalar(1 + Math.sin(p * 2) * 0.2 * motion);
      } else if (m.kind === "mimic") {
        m.parts[0].rotation.x = -(0.35 + Math.sin(p * 5) * 0.3 * motion);
      } else if (m.kind === "wyrm") {
        m.parts.forEach((seg, i) => (seg.rotation.x = Math.sin(p * 1.3 + i * 0.7) * 0.12 * motion - (i === 0 ? 0.2 : 0)));
      }
      const near = this.nearestWalker(m.x, m.y);
      if (near) {
        const want = Math.atan2(near.pos.x - m.x, near.pos.y - m.y);
        m.group.rotation.y += (((want - m.group.rotation.y + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * Math.min(1, dt * 3);
      }
    }

    for (const c of this.chests.values()) {
      c.open += (c.target - c.open) * Math.min(1, dt * 6);
      const shudder = c.mimic && c.target === 0 ? Math.max(0, Math.sin(t * 1.7 + c.x) - 0.9) * 3 * motion : 0;
      c.lid.rotation.x = -1.9 * c.open - shudder;
    }

    for (const v of this.vines) {
      v.obj.rotation.z = Math.sin(t * 0.9 + v.phase) * 0.07 * motion;
      v.obj.rotation.x = Math.sin(t * 0.7 + v.phase * 1.3) * 0.05 * motion;
    }
    for (const s of this.shafts) s.uniforms.time.value = t * motion;
    for (const d of this.dust) {
      const attr = d.points.geometry.getAttribute("position") as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      for (let i = 0; i < arr.length; i += 3) {
        arr[i] = d.base[i] + Math.sin(t * 0.3 + i + d.phase) * 0.12 * motion;
        arr[i + 1] = d.base[i + 1] + Math.sin(t * 0.2 + i * 0.7 + d.phase) * 0.25 * motion;
        arr[i + 2] = d.base[i + 2] + Math.cos(t * 0.25 + i * 1.3) * 0.12 * motion;
      }
      attr.needsUpdate = true;
    }
    this.flames.forEach((f, i) => {
      f.scale.set(1, 0.85 + Math.sin(t * (11 + i * 3) + i) * 0.18 * motion + 0.1 * motion * Math.sin(t * 27 + i), 1);
    });
    if (this.fireLight) this.fireLight.intensity = 14 + (Math.sin(t * 8.3) * 2.2 + Math.sin(t * 19.1) * 1.3) * motion;
    if (this.embers) {
      const attr = this.embers.points.geometry.getAttribute("position") as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      this.embers.seeds.forEach((s, i) => {
        const life = (t * 0.35 + s) % 1;
        arr[i * 3] = Math.sin(s * 40 + t) * 0.15 * life;
        arr[i * 3 + 1] = 0.25 + life * 1.6 * motion;
        arr[i * 3 + 2] = Math.cos(s * 31 + t) * 0.15 * life;
      });
      attr.needsUpdate = true;
    }

    this.stepDrips(dt);
    this.stepLife(dt, t, motion);

    for (const s of this.sparks) {
      s.life += dt;
      const attr = s.points.geometry.getAttribute("position") as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      for (let i = 0; i < arr.length; i += 3) {
        s.vel[i + 1] -= 7 * dt;
        arr[i] += s.vel[i] * dt;
        arr[i + 1] = Math.max(0.03, arr[i + 1] + s.vel[i + 1] * dt);
        arr[i + 2] += s.vel[i + 2] * dt;
      }
      attr.needsUpdate = true;
      (s.points.material as THREE.PointsMaterial).opacity = 1 - s.life / s.max;
    }
    for (const s of this.sparks.filter((q) => q.life >= q.max)) {
      this.world.remove(s.points);
      s.points.geometry.dispose();
      (s.points.material as THREE.Material).dispose();
    }
    this.sparks = this.sparks.filter((q) => q.life < q.max);

    for (const mk of this.markers) {
      mk.t += dt;
      mk.mesh.scale.setScalar(1 + mk.t * 0.8);
      (mk.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.8 - mk.t * 1.4);
    }
    for (const mk of this.markers.filter((q) => q.t > 0.6)) {
      this.world.remove(mk.mesh);
      mk.mesh.geometry.dispose();
      (mk.mesh.material as THREE.Material).dispose();
    }
    this.markers = this.markers.filter((q) => q.t <= 0.6);
  }

  private stepDrips(dt: number) {
    const f = this.floor;
    if (!f || this.drips.length === 0) return;
    const rooms = [...this.seen];
    for (const d of this.drips) {
      if (d.ring_t >= 0) {
        d.ring_t += dt;
        d.ring.scale.setScalar(1 + d.ring_t * 5);
        (d.ring.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.6 - d.ring_t * 0.9);
        if (d.ring_t > 0.7) {
          d.ring_t = -1;
          d.ring.visible = false;
        }
      }
      if (d.y < 0) {
        d.wait -= dt;
        if (d.wait > 0 || rooms.length === 0) continue;
        const room = f.rooms[rooms[Math.floor(Math.random() * rooms.length)]];
        const x = room.x + Math.round((Math.random() - 0.5) * room.rx * 2);
        const y = room.y + Math.round((Math.random() - 0.5) * room.ry * 2);
        if (!isFloor(f, x, y)) {
          d.wait = 0.2;
          continue;
        }
        d.x = x + (Math.random() - 0.5) * 0.6;
        d.z = y + (Math.random() - 0.5) * 0.6;
        d.y = 4.5;
        d.v = 0;
        d.drop.visible = true;
        continue;
      }
      d.v += 14 * dt;
      d.y -= d.v * dt;
      d.drop.position.set(d.x, d.y, d.z);
      if (d.y <= 0.03) {
        d.y = -1;
        d.drop.visible = false;
        d.wait = 0.5 + Math.random() * 3.5;
        d.ring.position.set(d.x, 0.02, d.z);
        d.ring.visible = true;
        d.ring_t = 0;
      }
    }
  }

  private nearestWalker(x: number, y: number) {
    let best: Walker | null = null;
    let bestD = 9;
    for (const w of this.walkers.values()) {
      const d = Math.abs(w.pos.x - x) + Math.abs(w.pos.y - y);
      if (d < bestD) {
        bestD = d;
        best = w;
      }
    }
    return best;
  }

  private placeLabels() {
    if (!this.overlay) return;
    const v = new THREE.Vector3();
    for (const el of Array.from(this.overlay.children) as HTMLElement[]) {
      const follow = el.dataset.follow;
      let x = Number(el.dataset.wx);
      let y = Number(el.dataset.wy);
      let h = Number(el.dataset.wh ?? 1);
      if (follow?.startsWith("p:")) {
        const w = this.walkers.get(follow.slice(2));
        if (!w) continue;
        x = w.pos.x;
        y = w.pos.y;
        h = 1.6;
      } else if (follow?.startsWith("e:")) {
        const m = this.monsters.get(follow.slice(2));
        if (!m) continue;
        x = m.x;
        y = m.y;
        h = ENEMY_HEIGHT[m.kind];
      }
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      const shown = this.seen.has(roomAt(Math.round(x), Math.round(y))) || follow?.startsWith("p:");
      v.set(x, h, y).project(this.camera);
      const sx = ((v.x + 1) / 2) * this.canvas.clientWidth + this.shiftX;
      const sy = ((1 - v.y) / 2) * this.canvas.clientHeight + this.shiftY;
      el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
      el.style.visibility = shown && v.z < 1 ? "visible" : "hidden";
    }
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.canvas.removeEventListener("pointerdown", this.onDown);
    window.removeEventListener("pointermove", this.onMove);
    window.removeEventListener("pointerup", this.onUp);
    window.removeEventListener("pointercancel", this.onUp);
    this.canvas.removeEventListener("wheel", this.onWheel);
    this.canvas.removeEventListener("webglcontextrestored", this.stir);
    document.removeEventListener("visibilitychange", this.onVisible);
    this.scene.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Points) o.geometry.dispose();
    });
    for (const m of this.materials) m.dispose();
    this.target.dispose();
    this.postMat.dispose();
    this.renderer.dispose();
  }
}
