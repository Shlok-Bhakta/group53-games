export const FRAME_COLOR = {
  white: "#f8fafc",
  green: "#5fae57",
  gold: "#e3b341",
  red: "#e5484d",
  blue: "#3b82f6",
  purple: "#a855f7",
  pink: "#ec4899",
  cyan: "#22d3ee",
} as const;

export const FRAME_COLORS = Object.values(FRAME_COLOR);

const OUTLINE = "#2b1d18";
const PINK_LINING = "#f3b6bd";

export const RUNNER_COLORS = {
  spe: { fur: "#6d4531", tip: "#573424", lining: PINK_LINING, outline: OUTLINE, main: "#8f55c8", trim: "#f3dcff" },
  suzuka: { fur: "#3fae62", tip: "#3fae62", lining: "#2a8a4a", outline: "#123d22", main: "#36a35a", trim: "#ffce48" },
  teio: { fur: "#8a4a2b", tip: "#8a4a2b", lining: PINK_LINING, outline: OUTLINE, main: "#3376d2", trim: "#ffd257" },
  mcqueen: { fur: "#bfa9d2", tip: "#4f3d55", lining: PINK_LINING, outline: "#3b2d44", main: "#00a5ae", trim: "#d8f7f7" },
  goldship: { fur: "#c9c7d1", tip: "#b3b0be", lining: "#eac3c8", outline: "#45424f", main: "#7d4bb0", trim: "#e9da36" },
  oguri: { fur: "#d3d4d8", tip: "#8e9098", lining: "#eac3c8", outline: "#474950", main: "#3a7ad2", trim: "#ffd84a" },
  rice: { fur: "#38292f", tip: "#241a1f", lining: "#a5707c", outline: "#120c0f", main: "#3f5fd0", trim: "#a9c0ff" },
  urara: { fur: "#f58fae", tip: "#b23467", lining: "#ffd3df", outline: "#6d1f3f", main: "#ffffff", trim: "#e0408a" },
  scarlet: { fur: "#a14a2c", tip: "#8a3b22", lining: PINK_LINING, outline: OUTLINE, main: "#f0609c", trim: "#ffd9e8" },
  vodka: { fur: "#4a3328", tip: "#38251c", lining: "#c48e8c", outline: "#1b110c", main: "#e2b92c", trim: "#3dd1d7" },
  rudolf: { fur: "#a5683f", tip: "#4a2c1c", lining: PINK_LINING, outline: OUTLINE, main: "#e8c65a", trim: "#18a08a" },
  tachyon: { fur: "#99684a", tip: "#4c3122", lining: PINK_LINING, outline: OUTLINE, main: "#dfe5ea", trim: "#9fdcdf" },
  cafe: { fur: "#26242a", tip: "#17161a", lining: "#7d6670", outline: "#070709", main: "#e8c65a", trim: "#25a7a0" },
  turbo: { fur: "#3a86dd", tip: "#7cc4f5", lining: "#57c2b0", outline: "#14365f", main: "#ffffff", trim: "#2b2d33" },
  kitasan: { fur: "#2f2b30", tip: "#1d1a1e", lining: "#a5707c", outline: "#0c0a0d", main: "#e0342f", trim: "#ffd257" },
} as const;

export const KITASAN_FLOWER = { main: "#f78fb6", trim: "#ffe27a" } as const;
