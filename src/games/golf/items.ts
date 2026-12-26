import {
  ArrowFatLinesUpIcon,
  FastForwardIcon,
  HandFistIcon,
  HandGrabbingIcon,
  RadioButtonIcon,
  ShootingStarIcon,
  WindIcon,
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
import { LASER_R, PAD, phaseOf, placedBumperR, PLACED_BUMPER, POWERS, type Phase, type Power } from "../../../convex/golf/engine";
import { maskOn, type Settings } from "../../../convex/modes";
import { ELEPHANT, FREEZE_R, PICKPOCKET, PISTOL, SHOVE, STORM, TELEPORT } from "../../../convex/golf/world";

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
  catch?: string;
  aim?: { kind: "line" | "area" | "dart"; range?: number; r?: number };
};

export const RARITY_NAMES = ["Common", "Rare", "Epic", "Legendary"] as const;

const WHEN: Record<Phase, string> = {
  before: "Before your shot",
  rolling: "While your ball rolls",
  after: "After your shot",
  both: "Before or after your shot",
  any: "Any time, even on someone else's turn",
};
export const whenOf = (p: Power, kit: number) => {
  const ph = phaseOf(p, kit);
  return ph ? WHEN[ph] : null;
};

const ITEMS: Record<Power, ItemUI> = {
  rocket: {
    name: "Rocket Driver",
    does: "Your next shot hits nearly twice as hard.",
    catch: "Easy to overcook on a short hole.",
    short: "Rocket",
    icon: RocketLaunchIcon,
  },
  phase: {
    name: "Ghost",
    does: "Your next shot goes through everything: walls, bumpers, balls, water, the void.",
    catch: "It has to stop on solid ground, or you blow up.",
    short: "Ghost",
    icon: GhostIcon,
  },
  ghost: { name: "Ghost", does: "Your next shot passes through inner walls.", short: "Ghost", icon: GhostIcon },
  magnet: {
    name: "Magnet",
    does: "Your next shot curls into the cup from close by.",
    catch: "It only pulls near the cup. A bad line is still a bad line.",
    short: "Magnet",
    icon: MagnetIcon,
  },
  brake: {
    name: "Brake",
    does: "Tap it while your ball rolls and it stops dead.",
    catch: "Tap too early and you're short.",
    short: "Brake",
    icon: HandPalmIcon,
  },
  mulligan: {
    name: "Mulligan",
    does: "Takes back the shot you just took, stroke and all.",
    catch: "Only that shot. Boxes you opened stay open.",
    short: "Mulligan",
    icon: ClockCounterClockwiseIcon,
  },
  bigcup: { name: "Big cup", does: "The cup is nearly twice as wide for you this hole.", short: "Big cup", icon: ArrowsOutIcon },
  jump: {
    name: "Jump",
    does: "Tap it while your ball rolls to hop a wall or water.",
    catch: "One hop. Tap just before the edge.",
    short: "Jump",
    icon: ArrowFatLinesUpIcon,
  },
  bouncy: { name: "Bouncy", does: "Your next shot bounces harder off everything.", short: "Bouncy", icon: BasketballIcon },
  spring: { name: "Spring Boots", does: "Your next shot flies: pull harder to carry further.", short: "Spring", icon: SneakerMoveIcon },
  cart: { name: "Golf Cart", does: "Your next shot doesn't slow down for a moment.", short: "Cart", icon: CarProfileIcon },
  jumbo: {
    name: "Jumbo Burger",
    does: "Your ball is huge for one shot and flattens bumpers.",
    catch: "It still has to fit through the gaps.",
    short: "Jumbo",
    icon: HamburgerIcon,
  },
  smoke: { name: "Smoke Bomb", does: "Your next shot slips past bumpers and mines.", short: "Smoke", icon: CloudIcon },
  laser: {
    name: "Orbital Laser",
    does: "Tap a spot. A beat later it blows up every ball under it and clears bumpers and mines.",
    catch: "It doesn't check whose ball it is.",
    short: "Laser",
    icon: CrosshairIcon,
    hint: "Tap where to strike",
    aim: { kind: "area", r: LASER_R },
  },
  mine: {
    name: "Landmine",
    does: "Buried where you tap. The next ball over it blows up.",
    catch: "Anyone's ball, yours included. It gives up after four of your turns.",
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
  shield: {
    name: "Electromagnet",
    does: "Anything aimed at you bounces back at whoever sent it.",
    catch: "Lasts until the end of your next turn.",
    short: "Shield",
    icon: ShieldIcon,
  },
  freeze: {
    name: "Freeze",
    does: "Tap a spot. Balls there are iced: their next shot carries about half as far. Water there turns to ice.",
    catch: "The chill wears off after one shot, and can't reach a ball on a pad.",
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
    does: "A sticky puddle where you tap. Balls stop dead in it.",
    catch: "Gone after two of your turns.",
    short: "Honey",
    icon: DropIcon,
    hint: "Tap where to pour it",
    aim: { kind: "area", r: 2.4 },
  },
  shove: {
    name: "Shove",
    does: "Knocks the first ball on your line about 8 units.",
    catch: "No effect on a ball on a pad or by the cup.",
    short: "Shove",
    icon: HandFistIcon,
    hint: "Tap who to shove",
    aim: { kind: "line", range: SHOVE.range },
  },
  teleport: {
    name: "Teleporter",
    does: "Fire a dart. You trade places with the first ball it hits, even one by the cup.",
    catch: `${TELEPORT.range} units, one bank. Misses anyone on a pad or behind an Electromagnet.`,
    short: "Teleport",
    icon: ShootingStarIcon,
    hint: "Tap which way to fire",
    aim: { kind: "dart", range: TELEPORT.range },
  },
  pickpocket: {
    name: "Pickpocket",
    does: `Takes a random item from the first ball on your line, up to ${PICKPOCKET.range} units away.`,
    catch: "Not from a ball on a pad or by the cup.",
    short: "Pickpocket",
    icon: HandGrabbingIcon,
    hint: "Tap who to rob",
    aim: { kind: "line", range: PICKPOCKET.range },
  },
  gust: {
    name: "Gust",
    does: "A gale blows the way you point until your next turn.",
    catch: "Everyone after you plays in it too.",
    short: "Gust",
    icon: WindIcon,
    hint: "Tap which way it blows",
    aim: { kind: "line", range: 6 },
  },
  pad: {
    name: "Boost Pad",
    does: "Drop a pad that fires any ball crossing it the way you pointed it.",
    catch: `${PAD.uses} balls or ${PAD.rounds} of your turns, yours included. One at a time.`,
    short: "Pad",
    icon: FastForwardIcon,
    hint: "Tap where to drop it. It points away from you",
    aim: { kind: "area", r: PAD.r },
  },
  bumper: {
    name: "Bumper",
    does: "Drop a bumper where you tap. It shrinks with each hit.",
    catch: `${PLACED_BUMPER.uses} hits or ${PLACED_BUMPER.rounds} of your turns. Not by the cup or on a pad.`,
    short: "Bumper",
    icon: RadioButtonIcon,
    hint: "Tap where to drop it",
    aim: { kind: "area", r: placedBumperR(PLACED_BUMPER.uses) },
  },
};

const ON_NEW_HOLES: Partial<Record<Power, Partial<ItemUI>>> = {
  rocket: {
    does: "Your next shot hits nearly twice as hard and blows up any ball it touches.",
    catch: "Easy to overcook when the ground runs out.",
  },
  jumbo: {
    does: "Your ball is huge for one shot. It flattens bumpers, trees and whatever drives into it.",
    catch: "It still has to fit across the bridge.",
  },
  laser: {
    does: "Tap a spot. A beat later it blows up every ball, tree and machine under it and burns off the fog.",
    catch: "It doesn't check whose ball it is. Hit a portal and the other end goes up too.",
  },
  mine: {
    does: "Buried where you tap. The next ball over it blows up.",
    catch: "Anyone's ball, yours included. Leave it on a platform and it rides along.",
  },
  freeze: {
    does: "Tap a spot. Water and lava there turn to ice, and balls there are iced: their next shot goes about a fifth as far.",
    catch: "The ice melts after anyone's second shot.",
  },
  honey: { catch: "Gone after anyone's second shot. Leave it on a platform and it rides along." },
  shove: {
    does: "Nudges the first ball on your line a few units.",
    catch: "A wall in the way stops it. So does a pad or the ring round the cup.",
  },
  teleport: {
    does: "Your next shot swaps places with the first ball it touches, even one by the cup.",
    catch: "You swap checkpoints too. It passes balls still on a pad, and an Electromagnet stops it.",
    aim: undefined,
    hint: undefined,
  },
  pickpocket: {
    does: "Takes a random item from the first ball on your line.",
    catch: "A wall in the way stops it. So does a pad or the ring round the cup.",
  },
  gust: {
    does: "A gale blows the way you point and clears the fog. Every ball's next shot feels it once.",
    catch: "Yours too.",
  },
  pad: {
    does: "Drop a pad that fires the next ball over it the way you pointed it.",
    catch: "One ball, yours included. One pad at a time.",
  },
  bumper: {
    does: "Drop a bumper where you tap. The next ball to hit it goes flying.",
    catch: "One hit. Not by the cup or on a pad.",
  },
};
const NEW_ITEMS = Object.fromEntries(Object.entries(ITEMS).map(([p, item]) => [p, { ...item, ...ON_NEW_HOLES[p as Power] }])) as Record<
  Power,
  ItemUI
>;
const KINDER_ITEMS: Record<Power, ItemUI> = {
  ...NEW_ITEMS,
  phase: { ...NEW_ITEMS.phase, catch: "It carries about 24 units flat out, and has to stop on solid ground or you blow up." },
  freeze: {
    ...NEW_ITEMS.freeze,
    does: "Tap a spot. Water and lava there turn to ice, and balls there are iced: their next shot goes about half as far.",
  },
  gust: {
    ...NEW_ITEMS.gust,
    does: "A gale blows the way you point and clears the fog. Everyone else's next shot feels it once.",
    catch: undefined,
  },
  pad: { ...NEW_ITEMS.pad, does: ITEMS.pad.does, catch: "Three balls, yours included. One pad at a time." },
  bumper: { ...NEW_ITEMS.bumper, does: ITEMS.bumper.does, catch: "Three hits. Not by the cup or on a pad." },
};
export const itemOf = (p: Power, kit: number) => (kit >= 2 ? KINDER_ITEMS : kit ? NEW_ITEMS : ITEMS)[p];
