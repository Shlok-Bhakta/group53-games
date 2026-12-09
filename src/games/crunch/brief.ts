import {
  ANGEL_LEAST,
  ANGEL_SHARE,
  CONFLICT_SLOW,
  FLOW_BOOST,
  HOTKEYS,
  MEETING_MIN,
  OVERTIME_MIN,
  SALE,
  type Desk,
  type OpKey,
  type PerkKey,
  type UpgradeDef,
} from "../../../convex/crunch/engine";
import { short } from "../../../convex/crunch/text";

const percent = (share: number) => `${Math.round(share * 100)}%`;

export function perkBrief(perk: PerkKey, desk: Desk): string {
  if (perk === "flow") return `+${percent(FLOW_BOOST - 1)} lines`;
  if (perk === "overtime") return `+${OVERTIME_MIN} min`;
  if (perk === "caffeine") return "2× coffee";
  if (perk === "sale") return `Hires −${percent(1 - SALE)}`;
  if (perk === "blackhat") return "Ops half price";
  if (perk === "vpn") return "Free firewall";
  if (perk === "angel") return `+${short(Math.max(ANGEL_LEAST, Math.round(desk.lastMade * ANGEL_SHARE)))} lines`;
  return `Taps ×${HOTKEYS}`;
}

export const OP_BRIEF: Record<OpKey, string> = {
  push: "Half their sprint lead",
  conflict: `−${percent(CONFLICT_SLOW)} next sprint`,
  meeting: `Take ${MEETING_MIN} min`,
  poach: "Their best hires",
  firewall: "Blocks one op",
};

export function boostOf(u: UpgradeDef): string {
  if (u.coffee) return `+${u.coffee}`;
  if (u.all) return `+${percent(u.all - 1)}`;
  return `×${u.tap ?? 2}`;
}
