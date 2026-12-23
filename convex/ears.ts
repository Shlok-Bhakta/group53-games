import { EAR_COLORS, GOLD_SHIP_BOW } from "./palette";

export type EarId = keyof typeof EAR_COLORS;
type Side = "left" | "right";
type ShapeId = "horse" | "cat" | "fox" | "bunny" | "pup" | "round" | "big";
type Shape = { outer: string; lining?: string; tip?: string; front?: string; out: number; lean: number };
type Pair = { name: string; label: string; shape: ShapeId; bow?: Side };

const SHAPES: Record<ShapeId, Shape> = {
  horse: {
    outer: "M-7 2C-14 -12 -11 -31 1 -45C2 -46.4 4 -46.2 4.8 -44.6C14 -31 14 -12 7 2C3 5 -3 5 -7 2Z",
    tip: "M-9.4 -28C-7 -35 -3 -41 1 -45C2 -46.4 4 -46.2 4.8 -44.6C9 -39 11.6 -33.6 12.2 -28C6 -24.6 -3 -24.6 -9.4 -28Z",
    lining: "M-3.6 -4C-7.6 -15 -4.8 -27 2.4 -37C8.6 -27 8.8 -15 4.2 -4C1.6 -2 -1.4 -2 -3.6 -4Z",
    out: 21,
    lean: 14,
  },
  cat: {
    outer: "M-18 4C-17.5 -10 -11 -27 -2 -37.6C-0.6 -39.2 1.6 -39.2 3 -37.6C12 -27 17.5 -10 18 4Z",
    lining: "M-10.5 2C-10 -8 -5.6 -19.4 0.5 -27.4C6.6 -19.4 10 -8 10.5 2Z",
    out: 23,
    lean: 16,
  },
  fox: {
    outer: "M-17 4C-18 -12 -12 -32 -1.6 -45C-0.6 -46.4 1.6 -46.4 2.6 -45C13 -32 18 -12 17 4Z",
    tip: "M-14.4 -21C-11.6 -30.4 -7 -38.6 -1.6 -45C-0.6 -46.4 1.6 -46.4 2.6 -45C8 -38.6 12.4 -30.4 14.8 -21C10 -25.4 6.4 -21.6 0.4 -25.6C-5.4 -21.6 -9.6 -25.4 -14.4 -21Z",
    lining: "M-9 2C-9.6 -5 -8 -12 -5.4 -18L-2.4 -14.6L0.5 -21.6L3.4 -14.6L6.4 -18C9 -12 10.6 -5 10 2Z",
    out: 23,
    lean: 14,
  },
  bunny: {
    outer: "M-7 4C-10.6 -10 -11.6 -30 -5.4 -42.6C-3 -47.4 4 -47.4 6.2 -42.6C11.8 -30 10.6 -10 7 4Z",
    lining: "M-3.6 0C-6 -11 -6.4 -27 -2.6 -36.6C-1 -40 2 -40 3.4 -36.6C6.8 -27 6 -11 3.6 0Z",
    out: 17,
    lean: 7,
  },
  pup: {
    outer: "M-14 4C-15 -11 -11 -27 -1 -31C7 -34 13 -28 13.6 -20C14 -12 13 -4 13 4Z",
    front:
      "M-6.6 -28.6C2 -36.4 15 -33.6 20.4 -23.4C23.4 -17.4 22.6 -9.6 18.6 -7.4C15 -5.4 11.4 -8.6 8.4 -13C4.4 -19 -1.4 -22.4 -6.6 -28.6Z",
    out: 21,
    lean: 6,
  },
  round: {
    outer: "M-16 -13C-16 -22 -9 -29.4 0 -29.4C9 -29.4 16 -22 16 -13C16 -4 9 4 0 4C-9 4 -16 -4 -16 -13Z",
    lining: "M-9 -12.4C-9 -17.6 -5 -21.6 0 -21.6C5 -21.6 9 -17.6 9 -12.4C9 -6 5 -1 0 -1C-5 -1 -9 -6 -9 -12.4Z",
    out: 27,
    lean: 14,
  },
  big: {
    outer: "M-21 -18C-21 -30 -11.6 -39.6 0 -39.6C11.6 -39.6 21 -30 21 -18C21 -6 11.6 4 0 4C-11.6 4 -21 -6 -21 -18Z",
    lining: "M-13.4 -17.6C-13.4 -25.4 -7.4 -31.6 0 -31.6C7.4 -31.6 13.4 -25.4 13.4 -17.6C13.4 -9 7.4 -2 0 -2C-7.4 -2 -13.4 -9 -13.4 -17.6Z",
    out: 24,
    lean: 10,
  },
};

export const EAR_PAIRS: Record<EarId, Pair> = {
  goldship: { name: "Gold Ship", label: "Gold Ship", shape: "horse", bow: "right" },
  cat: { name: "Cat", label: "Cat", shape: "cat" },
  catppuccin: { name: "Catppuccin", label: "Catppuccin", shape: "cat" },
  fox: { name: "Fox", label: "Fox", shape: "fox" },
  wolf: { name: "Wolf", label: "Wolf", shape: "fox" },
  bunny: { name: "Bunny", label: "Bunny", shape: "bunny" },
  pup: { name: "Pup", label: "Pup", shape: "pup" },
  bear: { name: "Bear", label: "Bear", shape: "round" },
  panda: { name: "Panda", label: "Panda", shape: "round" },
  mouse: { name: "Mouse", label: "Mouse", shape: "big" },
  gopher: { name: "Gopher", label: "Gopher", shape: "round" },
};

export const EAR_IDS = Object.keys(EAR_PAIRS) as EarId[];

const RETIRED: readonly string[] = [
  "spe",
  "suzuka",
  "teio",
  "mcqueen",
  "oguri",
  "rice",
  "urara",
  "scarlet",
  "vodka",
  "rudolf",
  "tachyon",
  "cafe",
  "turbo",
  "kitasan",
];
export const earsOf = (saved: string = "none") => (RETIRED.includes(saved) ? "goldship" : saved);

const isEar = (id: string | undefined): id is EarId => id !== undefined && Object.hasOwn(EAR_PAIRS, id);

const LOOP = "M0 0C-5 -9 -16 -10 -16 -1C-16 8 -5 8 0 0Z";
const TAIL = "M-1 1L-9 13L-3.6 12L-1 16L2 2Z";
const inked = (outline: string) => `stroke="${outline}" stroke-width="1.6" stroke-linejoin="round"`;

function drawBow({ main, trim }: { main: string; trim: string }, outline: string) {
  const half = `<path d="${TAIL}" fill="${main}" ${inked(outline)}/><path d="${LOOP}" fill="${main}" ${inked(outline)}/>`;
  return `<g transform="translate(0 -20)">${half}<g transform="scale(-1 1)">${half}</g><circle r="4" fill="${trim}" ${inked(outline)}/></g>`;
}

const HEAD = 100;
const PIVOT_Y = 15;
const SCALE = { x: 0.86, y: 0.8 };
const BOX = { inner: 2, width: 48, top: -25, height: 54 };

export type EarLayer = {
  side: Side;
  svg: string;
  box: { left: number; top: number; width: number; height: number };
  pivot: { x: number; y: number };
};

function drawEar(id: EarId, side: Side): EarLayer {
  const { fur, tip, lining, outline } = EAR_COLORS[id];
  const { shape, bow } = EAR_PAIRS[id];
  const { outer, lining: inside, tip: end, front, out, lean } = SHAPES[shape];
  const toward = side === "left" ? 1 : -1;
  const pivotX = HEAD / 2 + toward * out;
  const left = side === "left" ? HEAD / 2 + BOX.inner : HEAD / 2 - BOX.inner - BOX.width;
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${BOX.width * 4}" height="${BOX.height * 4}" viewBox="${left} ${BOX.top} ${BOX.width} ${BOX.height}">`,
    `<g transform="translate(${pivotX} ${PIVOT_Y}) rotate(${toward * lean}) scale(${toward * SCALE.x} ${SCALE.y})">`,
    `<path d="${outer}" fill="${fur}"/>`,
    end ? `<path d="${end}" fill="${tip}"/>` : "",
    inside ? `<path d="${inside}" fill="${lining}"/>` : "",
    `<path d="${outer}" fill="none" ${inked(outline)}/>`,
    front ? `<path d="${front}" fill="${tip}" ${inked(outline)}/>` : "",
    bow === side ? drawBow(GOLD_SHIP_BOW, outline) : "",
    "</g></svg>",
  ].join("");
  return {
    side,
    svg,
    box: { left: left / HEAD, top: BOX.top / HEAD, width: BOX.width / HEAD, height: BOX.height / HEAD },
    pivot: { x: (pivotX - left) / BOX.width, y: (PIVOT_Y - BOX.top) / BOX.height },
  };
}

const drawn = new Map<EarId, EarLayer[]>();

export function earLayers(id: string | undefined) {
  if (!isEar(id)) return [];
  const known = drawn.get(id);
  if (known) return known;
  const layers = [drawEar(id, "right"), drawEar(id, "left")];
  drawn.set(id, layers);
  return layers;
}
