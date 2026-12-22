import { RUNNER_IDS } from "./ears";
import { FRAME_COLOR } from "./palette";

export { FRAME_COLORS } from "./palette";

export const FRAMES = ["none", "solid", "comet", "pulse", "neon", "gold", "fire", "ice", "toxic", "holo", "rgb", "horseshoe"] as const;
export const CUSTOM_COLOR_FRAMES: readonly Frame[] = ["solid", "comet", "pulse", "neon"];
export const EFFECTS = ["none", "foil", "crt", "spurt"] as const;
export const BADGES = [
  "",
  "👑",
  "🐐",
  "🔥",
  "💀",
  "🤡",
  "🧠",
  "🎯",
  "🐍",
  "🍀",
  "🥶",
  "😈",
  "🗿",
  "🦀",
  "🫡",
  "💻",
  "🐛",
  "☕",
  "🚀",
  "🐧",
  "👾",
  "🃏",
  "🎲",
  "⚡",
  "🥕",
  "🐴",
  "🏇",
  "🥇",
  "🌸",
  "🎤",
] as const;
export const EARS = ["none", ...RUNNER_IDS] as const;
export const TAGLINE_MAX = 40;

export type Frame = (typeof FRAMES)[number];
export type Effect = (typeof EFFECTS)[number];
export type EarsId = (typeof EARS)[number];

export const DEFAULT_PROFILE = {
  frame: "none",
  frameColor: FRAME_COLOR.green,
  glow: false,
  effect: "none",
  badge: "",
  ears: "none",
  tagline: "",
} as const;

export const isHexColor = (s: string) => /^#[0-9a-f]{6}$/i.test(s);
