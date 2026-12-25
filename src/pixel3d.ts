import * as THREE from "three";

const ART_PIXELS_ACROSS = 160;
const MARGIN = 2;
const LIGHT_STEPS = 5;
const SPOT_STEPS = 3;

export const color = (c: string) => new THREE.Color(c);

export function toneRamp(tones: number[]) {
  const t = new THREE.DataTexture(new Uint8Array(tones), tones.length, 1, THREE.RedFormat);
  t.minFilter = THREE.NearestFilter;
  t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
}
const TONES = toneRamp([70, 150, 255]);

export const BAYER = `
float bayer4(vec2 p) {
  vec2 q = mod(floor(p), 4.0);
  int i = int(q.x) + int(q.y) * 4;
  float m[16] = float[16](0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);
  return (m[i] + 0.5) / 16.0;
}
`;

export const NOISE = `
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
`;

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
export const ditherLights = (shader: THREE.WebGLProgramParametersWithUniforms) => {
  shader.fragmentShader = shader.fragmentShader.replace("#include <lights_pars_begin>", DITHERED_LIGHTS);
};

export const toon = (c: string, extra: THREE.MeshToonMaterialParameters = {}) => {
  const m = new THREE.MeshToonMaterial({ color: color(c), gradientMap: TONES, ...extra });
  m.onBeforeCompile = ditherLights;
  return m;
};
export const unlit = (c: string, extra: THREE.MeshBasicMaterialParameters = {}) =>
  new THREE.MeshBasicMaterial({ color: color(c), ...extra });

export const sway = (shader: THREE.WebGLProgramParametersWithUniforms, time: { value: number }) => {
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

export const SUN_DIR = new THREE.Vector3(0.6, 0.75, -0.28).normalize();
const BEAM_HEIGHT = 9;
const BEAM_RIBBONS = 4;
const MOTES = 46;
const RAY = {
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

export type GodRay = {
  group: THREE.Group;
  rays: THREE.ShaderMaterial[];
  dust: { points: THREE.Points; base: Float32Array; phase: number };
};

export function godRay(look: { shaft: string; shaftPower: number; dust: string }, rng: () => number, size = 1): GodRay {
  const group = new THREE.Group();
  const up = new THREE.Vector3(0, 1, 0);
  const length = (BEAM_HEIGHT * size) / SUN_DIR.y;
  const width = (2.2 + rng() * 0.8) * size;
  const rays: THREE.ShaderMaterial[] = [];
  for (let k = 0; k < BEAM_RIBBONS; k++) {
    const mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(RAY.uniforms),
      vertexShader: RAY.vertexShader,
      fragmentShader: RAY.fragmentShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    mat.uniforms.tint.value = color(look.shaft);
    mat.uniforms.power.value = look.shaftPower * 0.9;
    mat.uniforms.seed.value = rng() * 20;
    rays.push(mat);
    const ribbon = new THREE.Mesh(new THREE.PlaneGeometry(width * (0.55 + 0.45 * rng()), length), mat);
    ribbon.quaternion.setFromUnitVectors(up, SUN_DIR);
    ribbon.rotateY((k / BEAM_RIBBONS) * Math.PI + rng() * 0.3);
    ribbon.position.copy(SUN_DIR).multiplyScalar(length / 2);
    group.add(ribbon);
  }
  const base = new Float32Array(MOTES * 3);
  for (let i = 0; i < MOTES; i++) {
    const a = rng() * Math.PI * 2;
    const r = Math.sqrt(rng()) * 1.2 * size;
    const h = (0.2 + rng() * 3.2) * size;
    base[i * 3] = Math.cos(a) * r + (SUN_DIR.x / SUN_DIR.y) * h;
    base[i * 3 + 1] = h;
    base[i * 3 + 2] = Math.sin(a) * r + (SUN_DIR.z / SUN_DIR.y) * h;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(base.slice(), 3));
  const points = new THREE.Points(
    geo,
    new THREE.PointsMaterial({
      color: color(look.dust),
      size: 1,
      sizeAttenuation: false,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  group.add(points);
  return { group, rays, dust: { points, base, phase: rng() * 10 } };
}

export function stepGodRay(ray: GodRay, t: number, motion: number) {
  for (const r of ray.rays) r.uniforms.time.value = t * motion;
  const { points, base, phase } = ray.dust;
  const attr = points.geometry.getAttribute("position") as THREE.BufferAttribute;
  const arr = attr.array as Float32Array;
  for (let i = 0; i < arr.length; i += 3) {
    arr[i] = base[i] + Math.sin(t * 0.3 + i + phase) * 0.12 * motion;
    arr[i + 1] = base[i + 1] + Math.sin(t * 0.2 + i * 0.7 + phase) * 0.25 * motion;
    arr[i + 2] = base[i + 2] + Math.cos(t * 0.25 + i * 1.3) * 0.12 * motion;
  }
  attr.needsUpdate = true;
}

export function sunSpots(count: number, tint: string) {
  return Array.from({ length: count }, () => new THREE.SpotLight(color(tint), 0, 0, 0.17, 0.5, 0));
}
export function aimSunSpots(lights: THREE.SpotLight[], at: THREE.Vector3[], around: THREE.Vector3, power: number) {
  const away = (p: THREE.Vector3) => Math.abs(p.x - around.x) + Math.abs(p.z - around.z);
  const nearest = [...at].sort((a, b) => away(a) - away(b));
  const reach = (BEAM_HEIGHT / SUN_DIR.y) * 1.4;
  lights.forEach((light, i) => {
    const spot = nearest[i];
    light.intensity = spot ? power * 2.4 : 0;
    if (!spot) return;
    light.target.position.copy(spot);
    light.position.copy(SUN_DIR).multiplyScalar(reach).add(spot);
  });
}

const EDGE = 0.0016;
const POST_VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }`;
const POST_FRAGMENT = `
  uniform sampler2D tColor;
  uniform sampler2D tDepth;
  uniform vec2 texel;
  uniform vec3 ink;
  uniform float edgeAt;
  #ifdef FOG
  uniform sampler2D tFog;
  uniform mat4 invPV;
  uniform vec3 veil;
  #endif
  varying vec2 vUv;
  void main() {
    vec4 c = texture2D(tColor, vUv);
    float d = texture2D(tDepth, vUv).x;
    float edge = 0.0;
    edge = max(edge, texture2D(tDepth, vUv + vec2(texel.x, 0.0)).x - d);
    edge = max(edge, texture2D(tDepth, vUv - vec2(texel.x, 0.0)).x - d);
    edge = max(edge, texture2D(tDepth, vUv + vec2(0.0, texel.y)).x - d);
    edge = max(edge, texture2D(tDepth, vUv - vec2(0.0, texel.y)).x - d);
    float line = step(edgeAt, edge);
    vec3 col = mix(c.rgb, ink * c.rgb * 0.5 + ink * 0.5, line * 0.85);
    #ifdef FOG
    vec4 world = invPV * vec4(vUv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
    float lit = d >= 1.0 ? 1.0 : texture2D(tFog, (world.xz + 0.5) / vec2(FOG)).r;
    col = mix(veil * 0.4 + col * 0.07, col, smoothstep(0.05, 0.95, lit));
    #endif
    vec3 over = max(col - 0.72, 0.0);
    col = min(col, 0.72) + over / (1.0 + over * 2.2);
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }`;

export type Fog = { map: THREE.Texture; width: number; height: number; veil: string };

export class PixelView {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  readonly shift = new THREE.Vector2();
  aspect = 1;
  private readonly target: THREE.WebGLRenderTarget;
  private readonly post = new THREE.Scene();
  private readonly postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly postMat: THREE.ShaderMaterial;
  private readonly offset = new THREE.Vector3();
  private readonly toCamera = new THREE.Quaternion();
  private readonly drawn = new THREE.Vector2();
  private lowW = 1;
  private lowH = 1;
  private scale = 1;
  private dpr = 1;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly look: { ink: string; fog?: Fog; across?: number },
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(1);
    this.renderer.toneMapping = THREE.NoToneMapping;
    canvas.style.imageRendering = "pixelated";
    this.target = new THREE.WebGLRenderTarget(1, 1, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      type: THREE.HalfFloatType,
      depthTexture: new THREE.DepthTexture(1, 1),
    });
    const { fog, ink } = look;
    this.postMat = new THREE.ShaderMaterial({
      defines: fog ? { FOG: `${fog.width}.0, ${fog.height}.0` } : {},
      uniforms: {
        tColor: { value: this.target.texture },
        tDepth: { value: this.target.depthTexture },
        texel: { value: new THREE.Vector2(1, 1) },
        ink: { value: color(ink) },
        edgeAt: { value: EDGE },
        ...(fog && { tFog: { value: fog.map }, veil: { value: color(fog.veil) }, invPV: { value: new THREE.Matrix4() } }),
      },
      vertexShader: POST_VERTEX,
      fragmentShader: POST_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });
    this.post.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.postMat));
  }

  look3d(offset: THREE.Vector3) {
    this.offset.copy(offset);
    this.camera.position.copy(offset);
    this.camera.lookAt(0, 0, 0);
    this.toCamera.copy(this.camera.quaternion).invert();
  }

  resize(width: number, height: number) {
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    this.dpr = window.devicePixelRatio || 1;
    this.scale = Math.max(1, Math.round((Math.min(w, h * 0.75) * this.dpr) / (this.look.across ?? ART_PIXELS_ACROSS)));
    this.lowW = Math.max(1, Math.ceil((w * this.dpr) / this.scale));
    this.lowH = Math.max(1, Math.ceil((h * this.dpr) / this.scale));
    this.aspect = this.lowW / this.lowH;
    const renderW = this.lowW + MARGIN * 2;
    const renderH = this.lowH + MARGIN * 2;
    this.renderer.setSize(renderW, renderH, false);
    this.canvas.style.width = `${(renderW * this.scale) / this.dpr}px`;
    this.canvas.style.height = `${(renderH * this.scale) / this.dpr}px`;
    this.target.setSize(renderW, renderH);
    this.postMat.uniforms.texel.value.set(1 / renderW, 1 / renderH);
  }

  get artPixel() {
    return this.scale / this.dpr;
  }

  span(unit: number) {
    const halfW = (unit * (this.lowW + MARGIN * 2)) / 2;
    const halfH = (unit * (this.lowH + MARGIN * 2)) / 2;
    this.camera.left = -halfW;
    this.camera.right = halfW;
    this.camera.top = halfH;
    this.camera.bottom = -halfH;
    this.camera.updateProjectionMatrix();
  }

  spanAcross(halfW: number) {
    this.span((halfW * 2) / this.lowW);
  }

  get unit() {
    return (this.camera.right - this.camera.left) / (this.lowW + MARGIN * 2);
  }

  set edge(depth: number) {
    this.postMat.uniforms.edgeAt.value = depth / (this.camera.far - this.camera.near);
  }

  onGrid(target: THREE.Vector3) {
    const local = target.clone().applyQuaternion(this.toCamera);
    return new THREE.Vector2(local.x / this.unit, local.y / this.unit);
  }

  offGrid(at: THREE.Vector2) {
    return Math.max(Math.abs(at.x - this.drawn.x), Math.abs(at.y - this.drawn.y)) > MARGIN - 0.5;
  }

  snap(at: THREE.Vector2, target: THREE.Vector3) {
    this.drawn.set(Math.round(at.x), Math.round(at.y));
    const depth = target.clone().applyQuaternion(this.toCamera).z;
    const snapped = new THREE.Vector3(this.drawn.x * this.unit, this.drawn.y * this.unit, depth).applyQuaternion(this.camera.quaternion);
    this.camera.position.copy(snapped).add(this.offset);
    this.camera.updateMatrixWorld();
  }

  slide(at: THREE.Vector2) {
    const px = Math.round((-MARGIN - (at.x - this.drawn.x)) * this.scale) / this.dpr;
    const py = Math.round((-MARGIN + (at.y - this.drawn.y)) * this.scale) / this.dpr;
    if (px === this.shift.x && py === this.shift.y) return;
    this.shift.set(px, py);
    this.canvas.style.transform = `translate3d(${px}px, ${py}px, 0)`;
  }

  compile(scene: THREE.Scene) {
    this.renderer.setRenderTarget(this.target);
    const world = this.renderer.compileAsync(scene, this.camera);
    this.renderer.setRenderTarget(null);
    const post = this.renderer.compileAsync(this.post, this.postCam);
    return Promise.all([world, post]);
  }

  render(scene: THREE.Scene) {
    this.postMat.uniforms.invPV?.value.multiplyMatrices(this.camera.matrixWorld, this.camera.projectionMatrixInverse);
    this.renderer.setRenderTarget(this.target);
    this.renderer.render(scene, this.camera);
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.post, this.postCam);
  }

  dispose() {
    this.target.dispose();
    this.postMat.dispose();
    this.renderer.dispose();
  }
}
