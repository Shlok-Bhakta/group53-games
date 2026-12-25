import { everyOptionOn, type GameDef, type ModeDef, type Setting } from "../modeKit";
import { POWERS } from "./engine";
import { POWER_NAMES } from "./names";
import { BIOMES, MIXED } from "./biomes";

export const GOLF_GAME = {
  name: "Golf",
  path: "/golf",
  reasons: { holes: { label: "Last hole played", push: "the last hole", won: "with the fewest strokes" } },
} as const satisfies GameDef;

export const GOLF3D_GAME = { ...GOLF_GAME, name: "Golf 3D", path: "/golf3d" } as const satisfies GameDef;

const GENERATED_COURSE = { key: "course", is: [0] } as const;

const golf = (holes: number): Setting[] => [
  {
    key: "course",
    label: "Course",
    short: "{}",
    options: [
      { value: 0, label: "Generated" },
      { value: 1, label: "Bumper Plains" },
      { value: 2, label: "Cold Start" },
    ],
    default: 0,
  },
  {
    key: "holes",
    label: "Holes",
    short: "{} holes",
    options: [
      { value: 3, label: "3" },
      { value: 6, label: "6" },
      { value: 9, label: "9" },
      { value: 18, label: "18" },
    ],
    default: holes,
  },
  {
    key: "biome",
    label: "Biome",
    short: "{}",
    options: [{ value: MIXED, label: "Mixed" }, ...BIOMES.map((b, i) => ({ value: i + 1, label: b.name }))],
    default: MIXED,
    when: GENERATED_COURSE,
  },
  {
    key: "mega",
    label: "Mega finale",
    short: "Mega finale: {}",
    options: [
      { value: 1, label: "On" },
      { value: 0, label: "Off" },
    ],
    default: 1,
    when: GENERATED_COURSE,
  },
  { key: "seed", label: "Seed", short: "Seed {}", options: [], default: 0, kind: "seed", when: GENERATED_COURSE },
  {
    key: "boxes",
    label: "Item boxes",
    short: "{} boxes",
    options: [
      { value: 0, label: "None" },
      { value: 1, label: "Few" },
      { value: 2, label: "Normal" },
      { value: 3, label: "Lots" },
    ],
    default: 2,
  },
  {
    key: "items",
    label: "Items",
    short: "{} items",
    options: POWERS.map((p, i) => ({ value: i, label: POWER_NAMES[p] })),
    default: everyOptionOn(POWERS.length),
    kind: "mask",
    when: { key: "boxes", is: [1, 2, 3] },
  },
  {
    key: "collide",
    label: "Ball hits",
    short: "Ball hits {}",
    options: [
      { value: 1, label: "On" },
      { value: 0, label: "Off" },
    ],
    default: 1,
  },
  {
    key: "mark",
    label: "Safe near the cup",
    short: "Safe near the cup: {}",
    options: [
      { value: 1, label: "On" },
      { value: 0, label: "Off" },
    ],
    default: 1,
    when: { key: "collide", is: [1] },
  },
];

const NEVER_SHOWN = { key: "chain", is: [0] } as const;
const always = (key: string, value: number): Setting => ({
  key,
  label: key,
  short: "{}",
  options: [{ value, label: String(value) }],
  default: value,
  when: NEVER_SHOWN,
});
const SHOT_TIME: Setting = {
  key: "shotTime",
  label: "Time to shoot",
  short: "{} to shoot",
  options: [
    { value: 0, label: "No limit" },
    { value: 60, label: "1 hour" },
    { value: 240, label: "4 hours" },
    { value: 480, label: "8 hours" },
    { value: 1440, label: "1 day" },
  ],
  default: 0,
};
const ROOMS_IN_A_MARATHON = 3;
const marathon = (): Setting[] => [
  always("course", 0),
  always("chain", 1),
  ...golf(ROOMS_IN_A_MARATHON)
    .filter((s) => s.key !== "course")
    .map((s) => (s.key === "holes" ? { ...s, label: "Rooms", short: "{} rooms", options: s.options.filter((o) => o.value <= 9) } : s)),
  SHOT_TIME,
];

const HOLES_FOR_A_DAY_OF_TURNS = 3;
const HOLES_LIVE = 6;

type GolfMode = Omit<ModeDef, "game">;
const TURNS = {
  name: "Turn-based",
  title: "golf",
  kind: "async",
  players: 8,
  minPlayers: 2,
  board: "golf",
  slug: "turns",
  blurb:
    "One course, one shot at a time: whoever's farthest from the cup goes next. Every course is new: moving platforms, portals, shortcuts and a mega map to finish.",
  wants: "a round of golf",
  settings: [...golf(HOLES_FOR_A_DAY_OF_TURNS), SHOT_TIME],
} as const satisfies GolfMode;
const MARATHON = {
  name: "Marathon",
  title: "golf marathon",
  kind: "async",
  players: 8,
  minPlayers: 2,
  board: "golf",
  slug: "marathon",
  blurb:
    "One long course, room after room. When everyone's in, the wall opens and you all play on from the last cup into the next room, one shot at a time.",
  wants: "a golf marathon",
  settings: marathon(),
} as const satisfies GolfMode;
const LIVE = {
  name: "Live",
  title: "live golf",
  kind: "realtime",
  players: 8,
  minPlayers: 2,
  board: "golf",
  slug: "live",
  blurb: "Everyone on the same hole at once. Shoot whenever you like, blow each other up, and sink it before the hole clock runs out.",
  wants: "a live round of golf",
  settings: [
    ...golf(HOLES_LIVE),
    {
      key: "holeTime",
      label: "Hole clock",
      short: "{} a hole",
      options: [
        { value: 2, label: "2 min" },
        { value: 3, label: "3 min" },
        { value: 5, label: "5 min" },
      ],
      default: 3,
    },
  ],
} as const satisfies GolfMode;

export const GOLF_MODES = {
  "golf:turns": { game: "golf", ...TURNS },
  "golf:marathon": { game: "golf", ...MARATHON },
  "golf:live": { game: "golf", ...LIVE },
} as const satisfies Record<`golf:${string}`, ModeDef>;

export const GOLF3D_MODES = {
  "golf3d:turns": {
    game: "golf3d",
    ...TURNS,
    title: "3D golf",
    wants: "a round of 3D golf",
    blurb: "Golf from behind the ball: see how steep the slopes are, one shot at a time. Whoever's farthest from the cup goes next.",
  },
  "golf3d:marathon": {
    game: "golf3d",
    ...MARATHON,
    title: "3D golf marathon",
    wants: "a 3D golf marathon",
    blurb: "One long course in 3D, room after room. When everyone's in, the wall opens and you all play on into the next one.",
  },
  "golf3d:live": {
    game: "golf3d",
    ...LIVE,
    title: "live 3D golf",
    wants: "a live round of 3D golf",
    blurb: "Everyone on the same 3D hole at once. Shoot whenever you like, and sink it before the hole clock runs out.",
  },
} as const satisfies Record<`golf3d:${string}`, ModeDef>;

export const isGolf = (mode: string) => mode in GOLF_MODES || mode in GOLF3D_MODES;
export const isGolf3D = (mode: string) => mode in GOLF3D_MODES;
export const isLiveGolf = (mode: string) => mode === "golf:live" || mode === "golf3d:live";
