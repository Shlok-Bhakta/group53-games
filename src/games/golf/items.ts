import {
  ArrowFatLinesUpIcon,
  ArrowsOutIcon,
  BasketballIcon,
  BombIcon,
  CameraIcon,
  CarProfileIcon,
  ClockCounterClockwiseIcon,
  CloudIcon,
  CloudLightningIcon,
  CoffeeIcon,
  CrosshairIcon,
  CrosshairSimpleIcon,
  DropIcon,
  GhostIcon,
  HamburgerIcon,
  HandPalmIcon,
  LightningIcon,
  MagnetIcon,
  MegaphoneIcon,
  RocketIcon,
  RocketLaunchIcon,
  ShieldIcon,
  SneakerMoveIcon,
  SnowflakeIcon,
  SwapIcon,
  TargetIcon,
  type Icon,
} from "@phosphor-icons/react";
import { LASER_R, POWERS, type Power } from "../../../convex/golf/engine";
import { maskOn, type Settings } from "../../../convex/modes";
import { ELEPHANT, FREEZE_R, PISTOL, STORM } from "../../../convex/golf/world";

export function itemsIn(s: Settings): Power[] {
  if (s.boxes === 0) return [];
  const on = POWERS.filter((_, i) => maskOn(s.items ?? 0, i));
  return on.length ? on : POWERS;
}

export type ItemUI = {
  name: string;
  does: string;
  short: string;
  icon: Icon;
  hint?: string;
  aim?: { kind: "line" | "area"; range?: number; r?: number };
};

export const ITEMS: Record<Power, ItemUI> = {
  rocket: { name: "Rocket Driver", does: "Your next shot goes nearly twice as hard.", short: "Rocket", icon: RocketLaunchIcon },
  ghost: { name: "Ghost", does: "Your next shot passes through inner walls.", short: "Ghost", icon: GhostIcon },
  magnet: { name: "Magnet", does: "Your next shot curls into the cup from close by.", short: "Magnet", icon: MagnetIcon },
  brake: { name: "Brake", does: "Tap Brake while it rolls to stop dead.", short: "Brake", icon: HandPalmIcon },
  mulligan: { name: "Mulligan", does: "Takes your last shot back, stroke and all.", short: "Mulligan", icon: ClockCounterClockwiseIcon },
  bigcup: { name: "Big cup", does: "The cup is nearly twice as wide for you this hole.", short: "Big cup", icon: ArrowsOutIcon },
  jump: { name: "Jump", does: "Tap Jump while it rolls to hop walls and water.", short: "Jump", icon: ArrowFatLinesUpIcon },
  bouncy: { name: "Bouncy", does: "Your next shot bounces harder off everything.", short: "Bouncy", icon: BasketballIcon },
  spring: { name: "Spring Boots", does: "Your next shot flies: pull harder to carry further.", short: "Spring", icon: SneakerMoveIcon },
  cart: { name: "Golf Cart", does: "Your next shot doesn't slow down for a moment.", short: "Cart", icon: CarProfileIcon },
  jumbo: { name: "Jumbo Burger", does: "A huge ball for one shot. It flattens bumpers.", short: "Jumbo", icon: HamburgerIcon },
  smoke: { name: "Smoke Bomb", does: "Your next shot slips past bumpers and mines.", short: "Smoke", icon: CloudIcon },
  laser: {
    name: "Orbital Laser",
    does: "A blast lands where you tap. Balls under it blow up, balls near it fly.",
    short: "Laser",
    icon: CrosshairIcon,
    hint: "Tap where to strike",
    aim: { kind: "area", r: LASER_R },
  },
  mine: {
    name: "Landmine",
    does: "Buried where you tap. The next ball over it blows up.",
    short: "Mine",
    icon: BombIcon,
    hint: "Tap where to drop it",
    aim: { kind: "area", r: 0.6 },
  },
  railgun: {
    name: "Rail Gun",
    does: "Every ball on the line you tap blows up.",
    short: "Rail Gun",
    icon: LightningIcon,
    hint: "Tap which way to fire",
    aim: { kind: "line", range: 80 },
  },
  missile: { name: "Rocket Launcher", does: "Homes in on the nearest player and blows them up.", short: "Missile", icon: RocketIcon },
  horn: { name: "Air Horn", does: "Everyone nearby overshoots their next putt.", short: "Horn", icon: MegaphoneIcon },
  pistol: {
    name: "Dueling Pistol",
    does: "The first ball on the line you tap is knocked and stunned.",
    short: "Pistol",
    icon: CrosshairSimpleIcon,
    hint: "Tap who to shoot",
    aim: { kind: "line", range: PISTOL.range },
  },
  elephant: {
    name: "Elephant Gun",
    does: "A bigger gun that kicks you backwards.",
    short: "Elephant",
    icon: TargetIcon,
    hint: "Tap which way to fire. It kicks.",
    aim: { kind: "line", range: ELEPHANT.range },
  },
  coffee: { name: "Coffee", does: "Putt again while your ball is still rolling.", short: "Coffee", icon: CoffeeIcon },
  shield: { name: "Electromagnet", does: "Items can't touch you for a while.", short: "Shield", icon: ShieldIcon },
  freeze: {
    name: "Freeze Bomb",
    does: "Balls where you tap freeze, and water there turns to ice.",
    short: "Freeze",
    icon: SnowflakeIcon,
    hint: "Tap where to throw it",
    aim: { kind: "area", r: FREEZE_R },
  },
  flash: { name: "Flash Camera", does: "Everyone nearby loses their aim line.", short: "Flash", icon: CameraIcon },
  storm: {
    name: "Thunderstorm",
    does: "Lightning keeps striking where you tap.",
    short: "Storm",
    icon: CloudLightningIcon,
    hint: "Tap where to call it",
    aim: { kind: "area", r: STORM.r },
  },
  swap: { name: "Swap", does: "Trade places with whoever's nearest the cup, if they're ahead of you.", short: "Swap", icon: SwapIcon },
  honey: {
    name: "Honey",
    does: "A sticky puddle where you tap that stops balls dead.",
    short: "Honey",
    icon: DropIcon,
    hint: "Tap where to pour it",
    aim: { kind: "area", r: 2.4 },
  },
};
