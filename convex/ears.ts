import { KITASAN_FLOWER, RUNNER_COLORS } from "./palette";

export type RunnerId = keyof typeof RUNNER_COLORS;
type Side = "left" | "right";
type Paint = { main: string; trim: string };
type Ornament = { ear: Side; kind: "bow" | "stripedBow" | "medalBow" | "flower" | "band" | "jewelBand" | "charm"; paint?: Paint };
type Runner = { name: string; label: string; ornaments: readonly Ornament[] };

export const RUNNERS: Record<RunnerId, Runner> = {
  spe: { name: "Special Week", label: "Spe", ornaments: [{ ear: "right", kind: "bow" }] },
  suzuka: { name: "Silence Suzuka", label: "Suzuka", ornaments: [{ ear: "right", kind: "stripedBow" }] },
  teio: { name: "Tokai Teio", label: "Teio", ornaments: [{ ear: "right", kind: "medalBow" }] },
  mcqueen: { name: "Mejiro McQueen", label: "McQueen", ornaments: [{ ear: "right", kind: "bow" }] },
  goldship: { name: "Gold Ship", label: "Gold Ship", ornaments: [{ ear: "right", kind: "bow" }] },
  oguri: { name: "Oguri Cap", label: "Oguri", ornaments: [{ ear: "right", kind: "band" }] },
  rice: { name: "Rice Shower", label: "Rice", ornaments: [{ ear: "right", kind: "flower" }] },
  urara: { name: "Haru Urara", label: "Urara", ornaments: [{ ear: "left", kind: "stripedBow" }] },
  scarlet: { name: "Daiwa Scarlet", label: "Scarlet", ornaments: [{ ear: "left", kind: "bow" }] },
  vodka: { name: "Vodka", label: "Vodka", ornaments: [{ ear: "left", kind: "jewelBand" }] },
  rudolf: { name: "Symboli Rudolf", label: "Rudolf", ornaments: [{ ear: "right", kind: "charm" }] },
  tachyon: { name: "Agnes Tachyon", label: "Tachyon", ornaments: [{ ear: "right", kind: "charm" }] },
  cafe: { name: "Manhattan Cafe", label: "Cafe", ornaments: [{ ear: "right", kind: "charm" }] },
  turbo: { name: "Twin Turbo", label: "Turbo", ornaments: [{ ear: "right", kind: "stripedBow" }] },
  kitasan: {
    name: "Kitasan Black",
    label: "Kitasan",
    ornaments: [
      { ear: "right", kind: "medalBow" },
      { ear: "left", kind: "flower", paint: KITASAN_FLOWER },
    ],
  },
};

export const RUNNER_IDS = Object.keys(RUNNERS) as RunnerId[];

const isRunner = (id: string | undefined): id is RunnerId => id !== undefined && Object.hasOwn(RUNNERS, id);

const EAR = "M-7 2C-14 -12 -11 -31 1 -45C2 -46.4 4 -46.2 4.8 -44.6C14 -31 14 -12 7 2C3 5 -3 5 -7 2Z";
const TIP = "M-9.4 -28C-7 -35 -3 -41 1 -45C2 -46.4 4 -46.2 4.8 -44.6C9 -39 11.6 -33.6 12.2 -28C6 -24.6 -3 -24.6 -9.4 -28Z";
const LINING = "M-3.6 -4C-7.6 -15 -4.8 -27 2.4 -37C8.6 -27 8.8 -15 4.2 -4C1.6 -2 -1.4 -2 -3.6 -4Z";
const LOOP = "M0 0C-5 -9 -16 -10 -16 -1C-16 8 -5 8 0 0Z";
const TAIL = "M-1 1L-9 13L-3.6 12L-1 16L2 2Z";

const flipped = (shape: string) => `<g transform="scale(-1 1)">${shape}</g>`;
const both = (shape: string) => shape + flipped(shape);
const inked = (outline: string) => `stroke="${outline}" stroke-width="1.6" stroke-linejoin="round"`;

function bow({ main, trim }: Paint, outline: string, detail: string) {
  const ribbon = `<path d="${TAIL}" fill="${main}" ${inked(outline)}/><path d="${LOOP}" fill="${main}" ${inked(outline)}/>${detail}`;
  return `<g transform="translate(0 -7)">${both(ribbon)}<circle r="4" fill="${trim}" ${inked(outline)}/></g>`;
}

function drawOrnament(kind: Ornament["kind"], paint: Paint, outline: string) {
  const { main, trim } = paint;
  switch (kind) {
    case "bow":
      return bow(paint, outline, "");
    case "stripedBow":
      return bow(paint, outline, `<path d="M-7.5 -5.4V4.6M-12 -6V4.6" stroke="${trim}" stroke-width="2.4" fill="none"/>`);
    case "medalBow":
      return bow(paint, outline, "") + `<circle cy="-7" r="6" fill="${trim}" ${inked(outline)}/><circle cy="-7" r="2.4" fill="${main}"/>`;
    case "flower": {
      const petals = [0, 72, 144, 216, 288]
        .map((turn) => `<circle cy="-6.4" r="5.6" transform="rotate(${turn})" fill="${main}" ${inked(outline)}/>`)
        .join("");
      return `<g transform="translate(0 -8)">${petals}<circle r="4.2" fill="${trim}"/></g>`;
    }
    case "band":
      return `<path d="M-10.8 -17H10.8V-7H-9Z" fill="${main}" ${inked(outline)}/><path d="M-10.4 -12H10.4" stroke="${trim}" stroke-width="3"/>`;
    case "jewelBand":
      return `<path d="M-10.8 -17H10.8V-8H-9Z" fill="${main}" ${inked(outline)}/><circle cy="-12.5" r="4.4" fill="${trim}" ${inked(outline)}/>`;
    case "charm":
      return `<circle cx="10" cy="-14" r="4" fill="none" stroke="${outline}" stroke-width="4"/><circle cx="10" cy="-14" r="4" fill="none" stroke="${main}" stroke-width="2.2"/><path d="M10 -10L15 -1L10 6L5 -1Z" fill="${trim}" ${inked(outline)}/>`;
  }
}

const HEAD = 100;
const PIVOT = { x: 21, y: 15 };
const LEAN = 14;
const SCALE = { x: 0.86, y: 0.8 };
const BOX = { inner: 2, width: 42, top: -24, height: 54 };

export type EarLayer = {
  side: Side;
  svg: string;
  box: { left: number; top: number; width: number; height: number };
  pivot: { x: number; y: number };
};

function drawEar(id: RunnerId, side: Side): EarLayer {
  const { fur, tip, lining, outline, main, trim } = RUNNER_COLORS[id];
  const toward = side === "left" ? 1 : -1;
  const pivotX = HEAD / 2 + toward * PIVOT.x;
  const left = side === "left" ? HEAD / 2 + BOX.inner : HEAD / 2 - BOX.inner - BOX.width;
  const worn = RUNNERS[id].ornaments
    .filter((o) => o.ear === side)
    .map((o) => drawOrnament(o.kind, o.paint ?? { main, trim }, outline))
    .join("");
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${BOX.width * 4}" height="${BOX.height * 4}" viewBox="${left} ${BOX.top} ${BOX.width} ${BOX.height}">`,
    `<g transform="translate(${pivotX} ${PIVOT.y}) rotate(${toward * LEAN}) scale(${toward * SCALE.x} ${SCALE.y})">`,
    `<path d="${EAR}" fill="${fur}"/><path d="${TIP}" fill="${tip}"/><path d="${LINING}" fill="${lining}"/>`,
    `<path d="${EAR}" fill="none" ${inked(outline)}/>${worn}</g></svg>`,
  ].join("");
  return {
    side,
    svg,
    box: { left: left / HEAD, top: BOX.top / HEAD, width: BOX.width / HEAD, height: BOX.height / HEAD },
    pivot: { x: (pivotX - left) / BOX.width, y: (PIVOT.y - BOX.top) / BOX.height },
  };
}

const drawn = new Map<RunnerId, EarLayer[]>();

export function earLayers(id: string | undefined) {
  if (!isRunner(id)) return [];
  const known = drawn.get(id);
  if (known) return known;
  const layers = [drawEar(id, "right"), drawEar(id, "left")];
  drawn.set(id, layers);
  return layers;
}
