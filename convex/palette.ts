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

export const EAR_COLORS = {
  goldship: { fur: "#c9c7d1", tip: "#b3b0be", lining: "#eac3c8", outline: "#45424f" },
  cat: { fur: "#57505f", tip: "#57505f", lining: "#f0a9b4", outline: "#97909f" },
  catppuccin: { fur: "#cba6f7", tip: "#cba6f7", lining: "#f5c2e7", outline: "#45356b" },
  fox: { fur: "#ee7b30", tip: "#6b4436", lining: "#fff3e4", outline: "#7c3a18" },
  wolf: { fur: "#8d97a6", tip: "#5b6472", lining: "#e9edf2", outline: "#2b313b" },
  bunny: { fur: "#fbf6f1", tip: "#fbf6f1", lining: "#f8b4c4", outline: "#77625d" },
  pup: { fur: "#d99a52", tip: "#b8743a", lining: "#d99a52", outline: "#4c2f17" },
  bear: { fur: "#8a5a37", tip: "#8a5a37", lining: "#d9a878", outline: "#36210f" },
  panda: { fur: "#2d2d33", tip: "#2d2d33", lining: "#55555f", outline: "#8b8b96" },
  mouse: { fur: "#a9afba", tip: "#a9afba", lining: "#f6b6c6", outline: "#3f444e" },
  gopher: { fur: "#6ad7e5", tip: "#6ad7e5", lining: "#3aa3b3", outline: "#164a54" },
} as const;

export const GOLD_SHIP_BOW = { main: "#7d4bb0", trim: "#e9da36" } as const;
