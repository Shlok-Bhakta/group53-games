import type { GameDef, ModeDef, Setting } from "../modeKit";

export const CRUNCH_GAME = {
  name: "Crunch",
  path: "/crunch",
  retired: true,
  reasons: {
    sprints: { label: "Most lines shipped", push: "most lines shipped", won: "with the most lines shipped" },
  },
} as const satisfies GameDef;

const CRUNCH: Setting[] = [
  {
    key: "sprints",
    label: "Sprints",
    short: "{} sprints",
    options: [6, 8, 10].map((v) => ({ value: v, label: String(v) })),
    default: 8,
  },
  {
    key: "sprintTime",
    label: "Time per sprint",
    short: "{} per sprint",
    options: [
      { value: 0, label: "No limit" },
      { value: 12, label: "12 hours" },
      { value: 24, label: "1 day" },
      { value: 48, label: "2 days" },
    ],
    default: 24,
  },
  {
    key: "ops",
    label: "Ops",
    short: "Ops {}",
    options: [
      { value: 1, label: "On" },
      { value: 0, label: "Off" },
    ],
    default: 1,
  },
];

export const CRUNCH_MODES = {
  "crunch:classic": {
    game: "crunch",
    name: "Classic",
    title: "Crunch",
    kind: "async",
    players: 8,
    minPlayers: 2,
    board: "crunch",
    slug: "classic",
    blurb:
      "An idle game with a deadline. Everyone gets the same hours each sprint: hire, ship, and spend minutes on ops against whoever's ahead.",
    wants: "a game of Crunch",
    settings: CRUNCH,
  },
} as const satisfies Record<`crunch:${string}`, ModeDef>;
