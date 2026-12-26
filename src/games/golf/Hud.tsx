import { useEffect, useRef, useState, type Ref } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowRightIcon,
  BinocularsIcon,
  CaretLeftIcon,
  CornersInIcon,
  CornersOutIcon,
  CubeIcon,
  FlagPennantIcon,
  FlameIcon,
  GolfIcon,
  KeyReturnIcon,
  ListIcon,
  XIcon,
} from "@phosphor-icons/react";
import { BAG_SIZE, tierOf, type Course, type Power, type Wind } from "../../../convex/golf/engine";
import type { Ball } from "../../../convex/golf/world";
import { Button, IconButton } from "@/components/ui/button";
import { AvatarStack, type Face } from "@/components/PlayerAvatar";
import { FloatButton, FloatingTopBar, FloatPill } from "@/components/game/floating";
import { useHold } from "@/components/game/hold";
import { cn } from "@/lib/utils";
import { plural } from "@/lib/text";
import { ConfirmButton } from "@/components/ConfirmButton";
import { itemOf, RARITY_NAMES, whenOf } from "./items";
import { RARITY_COLORS } from "./palette";
import type { Target } from "./useGolfLoop";
import type { Round } from "./GolfWorld";

export const BESIDE_RAIL =
  "phone-landscape:top-[max(12px,var(--safe-top))] phone-landscape:left-[calc(max(12px,var(--safe-left))+var(--rail-width)+8px)] phone-landscape:right-[max(12px,var(--safe-right))]";
const RAIL_PILL = "phone-landscape:w-(--rail-width)";

export type Hud = {
  ready: boolean;
  mode: Ball["mode"] | null;
  bag: Power[];
  armed: Power | null;
  shot: Power | null;
  holes: number;
  strokes: number;
  status: string | null;
  canShoot: boolean;
  slow: boolean;
  can: boolean[];
  endTurn: boolean;
  wind: Wind | null;
  era: number;
  kit: number;
  drop: boolean;
  lava: number | null;
};

export function TopBar({
  ref,
  course,
  hole,
  others,
  hud,
  onBack,
}: {
  ref: Ref<HTMLDivElement>;
  course: Course;
  hole?: { number: number };
  others: Face[];
  hud: Hud;
  onBack: () => void;
}) {
  return (
    <FloatingTopBar ref={ref} className="phone-landscape:*:last:mt-0">
      <FloatButton aria-label="Back" onClick={onBack}>
        <CaretLeftIcon size={22} weight="bold" />
      </FloatButton>
      <FloatPill className={cn("flex-1 py-1 pl-4 pr-1.5", RAIL_PILL)}>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-display text-callout leading-tight">{course.name}</span>
          <span className="block truncate text-caption text-muted-foreground">
            {hole
              ? `Hole ${hole.number}, par ${course.par}`
              : others.length === 0
                ? "Just you"
                : others.length === 1
                  ? `${others[0].name} is here`
                  : `${others.length + 1} here`}
          </span>
        </span>
        <AvatarStack people={others.map((p) => ({ name: p.name, image: p.image }))} />
        {hole ? (
          <span
            className="flex h-9 min-w-9 shrink-0 items-center justify-center rounded-full bg-primary px-3 font-display text-callout text-primary-foreground"
            aria-label={`${hud.strokes} strokes`}
          >
            {hud.strokes}
          </span>
        ) : (
          <span
            className="flex h-9 shrink-0 items-center gap-1 rounded-full bg-primary px-3 font-display text-callout text-primary-foreground"
            aria-label={`${hud.holes} sunk`}
          >
            <FlagPennantIcon weight="fill" size={16} />
            {hud.holes}
          </span>
        )}
      </FloatPill>
    </FloatingTopBar>
  );
}

export function RoundBar({
  ref,
  course,
  round,
  hud,
  onBack,
}: {
  ref: Ref<HTMLDivElement>;
  course: Course;
  round: Round;
  hud: Hud;
  onBack: () => void;
}) {
  return (
    <FloatingTopBar ref={ref}>
      <FloatButton aria-label="Back" onClick={onBack}>
        <CaretLeftIcon size={22} weight="bold" />
      </FloatButton>
      <FloatPill onClick={round.onMenu} aria-label="Scorecard" className={cn("flex-1 py-1 pl-1.5 pr-1.5", RAIL_PILL)}>
        {round.bar}
        <span
          className="grid size-9 shrink-0 place-items-center rounded-full bg-primary font-display text-callout tabular-nums leading-none text-primary-foreground"
          aria-label={`Hole ${round.number}, par ${course.par}, ${hud.strokes} strokes`}
        >
          {hud.strokes}
        </span>
      </FloatPill>
      <FloatButton aria-label="Menu" onClick={round.onMenu}>
        <ListIcon size={22} weight="bold" />
      </FloatButton>
    </FloatingTopBar>
  );
}

const WIND_NAMES: [number, string][] = [
  [5, "Gale"],
  [3, "Windy"],
  [0, "Breeze"],
];
const COMPASS = ["east", "south-east", "south", "south-west", "west", "north-west", "north", "north-east"];
export function Weather({ wind, lava, lowered }: { wind: Wind | null; lava: number | null; lowered: boolean }) {
  if (!wind && lava === null) return null;
  return (
    <div
      className={cn(
        "pointer-events-none absolute left-3 z-10 flex gap-2 transition-[top] duration-200",
        "phone-landscape:left-[calc(max(12px,var(--safe-left))+var(--rail-width)+8px)]",
        lowered
          ? "top-[calc(var(--safe-top)+148px)] phone-landscape:top-[calc(max(12px,var(--safe-top))+56px)]"
          : "top-[calc(var(--safe-top)+92px)] phone-landscape:top-[max(12px,var(--safe-top))]",
      )}
    >
      {wind && <WindVane wind={wind} />}
      {lava !== null && (
        <FloatPill role="img" aria-label={lavaText(lava)} className="gap-1.5 py-1.5 pl-2.5 pr-3 font-display text-footnote">
          <FlameIcon size={18} weight="fill" />
          {lavaText(lava)}
        </FloatPill>
      )}
    </div>
  );
}
const lavaText = (shots: number) => (shots === 0 ? "Lava is up" : `Lava in ${plural(shots, "shot")}`);

function WindVane({ wind }: { wind: Wind }) {
  const turn = Math.atan2(wind.dir.y, wind.dir.x);
  const name = WIND_NAMES.find(([from]) => wind.strength >= from)![1];
  const toward = COMPASS[((Math.round(turn / (Math.PI / 4)) % 8) + 8) % 8];
  return (
    <FloatPill role="img" aria-label={`${name}, blowing ${toward}`} className="gap-1.5 py-1.5 pl-2.5 pr-3 font-display text-footnote">
      <ArrowRightIcon size={18} weight="bold" style={{ transform: `rotate(calc(${turn}rad + var(--view-yaw, 0rad)))` }} />
      {name}
    </FloatPill>
  );
}

export function ViewButtons({
  on,
  loading,
  lowered,
  looking,
  onToggle,
  onLook,
}: {
  on: boolean;
  loading: boolean;
  lowered: boolean;
  looking: boolean;
  onToggle: () => void;
  onLook: () => void;
}) {
  return (
    <div
      className={cn(
        "absolute right-3 z-10 flex flex-col gap-2 transition-[top] duration-200 phone-landscape:right-[max(12px,var(--safe-right))]",
        lowered
          ? "top-[calc(var(--safe-top)+148px)] phone-landscape:top-[calc(max(12px,var(--safe-top))+56px)]"
          : "top-[calc(var(--safe-top)+92px)] phone-landscape:top-[max(12px,var(--safe-top))]",
      )}
    >
      <FloatButton
        aria-label="3D view"
        aria-pressed={on}
        aria-busy={loading}
        onClick={onToggle}
        className={cn(on && "bg-primary text-primary-foreground")}
      >
        <CubeIcon size={24} weight={on ? "fill" : "bold"} className={cn(loading && "motion-safe:animate-spin")} />
      </FloatButton>
      {on && !loading && (
        <FloatButton
          aria-label="Look around"
          aria-pressed={looking}
          onClick={onLook}
          className={cn(looking && "bg-primary text-primary-foreground")}
        >
          <BinocularsIcon size={24} weight={looking ? "fill" : "bold"} />
        </FloatButton>
      )}
    </div>
  );
}

export function LookHint({ onDone }: { onDone: () => void }) {
  return (
    <div className={cn("absolute inset-x-0 top-[calc(var(--safe-top)+92px)] z-10 flex justify-center px-16", BESIDE_RAIL)}>
      <FloatPill className="py-1 pl-4 pr-1 font-display text-callout">
        Drag to look around
        <Button size="sm" onClick={onDone} className="rounded-full px-4">
          Putt
        </Button>
      </FloatPill>
    </div>
  );
}

export function TargetHint({ target, kit, onCancel }: { target: Target | null; kit: number; onCancel: () => void }) {
  return (
    <AnimatePresence>
      {target && (
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ type: "spring", bounce: 0, duration: 0.3 }}
          className={cn("absolute inset-x-0 top-[calc(var(--safe-top)+92px)] z-20 flex justify-center", BESIDE_RAIL)}
        >
          <FloatPill className="py-1 pl-4 pr-1 font-display text-callout">
            {itemOf(target.kind, kit).hint}
            <IconButton label="Cancel" variant="bare" size="float" onClick={onCancel} className="-m-1">
              <span className="grid size-9 place-items-center rounded-full bg-muted">
                <XIcon weight="bold" />
              </span>
            </IconButton>
          </FloatPill>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

const FOUND_MS = 5000;
function useFound(bag: Power[]) {
  const [found, setFound] = useState<{ item: Power } | null>(null);
  const held = useRef(bag.length);
  const newest = bag.at(-1);
  useEffect(() => {
    const grew = bag.length > held.current;
    held.current = bag.length;
    if (grew && newest) setFound({ item: newest });
  }, [bag.length, newest]);
  useEffect(() => {
    if (!found) return;
    const timer = setTimeout(() => setFound(null), FOUND_MS);
    return () => clearTimeout(timer);
  }, [found]);
  return found && bag.includes(found.item) ? found.item : null;
}

function Slot({
  p,
  i,
  on,
  can,
  era,
  kit,
  onItem,
  onInfo,
}: {
  p: Power | undefined;
  i: number;
  on: boolean;
  can: boolean;
  era: number;
  kit: number;
  onItem: (i: number) => void;
  onInfo: (p: Power) => void;
}) {
  const hold = useHold(() => p && onInfo(p));
  const item = p ? itemOf(p, kit) : null;
  const Ico = item?.icon;
  const ring = p && era === 2 ? RARITY_COLORS[tierOf(p, kit)] : undefined;
  return (
    <FloatButton
      {...hold}
      disabled={!p}
      aria-disabled={!can}
      onClick={() => p && (can ? onItem(i) : onInfo(p))}
      aria-label={item ? `Use ${item.name}` : "Empty slot"}
      className={cn(
        "size-14 rounded-lg disabled:opacity-60",
        !can && "opacity-60",
        !p && "bg-card/50 shadow-none",
        on && "bg-primary text-primary-foreground",
      )}
      style={ring ? { boxShadow: `inset 0 0 0 3px ${ring}` } : undefined}
    >
      {Ico && (
        <motion.span
          initial={{ scale: 0.4, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: "spring", bounce: 0.4, duration: 0.4 }}
        >
          <Ico size={26} weight={on ? "fill" : "bold"} />
        </motion.span>
      )}
    </FloatButton>
  );
}

function ItemInfo({ p, era, kit, onClose }: { p: Power; era: number; kit: number; onClose: () => void }) {
  const item = itemOf(p, kit);
  const when = era === 2 ? whenOf(p, kit) : null;
  const tier = tierOf(p, kit);
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 8 }}
      transition={{ type: "spring", bounce: 0, duration: 0.25 }}
      role="dialog"
      aria-label={item.name}
      onClick={onClose}
      className="absolute inset-x-3 bottom-full mb-2 rounded-lg bg-card p-3 text-card-foreground shadow-lg"
    >
      <p className="flex items-baseline justify-between gap-2">
        <span className="font-display text-callout">{item.name}</span>
        {era === 2 && (
          <span className="font-display text-footnote" style={{ color: RARITY_COLORS[tier] }}>
            {RARITY_NAMES[tier]}
          </span>
        )}
      </p>
      <p className="text-footnote">{item.does}</p>
      {item.catch && era === 2 && <p className="text-footnote text-muted-foreground">{item.catch}</p>}
      {when && <p className="mt-1 font-display text-caption text-muted-foreground">{when}</p>}
    </motion.div>
  );
}

const INFO_MS = 6000;

export function Dock({
  ref,
  hud,
  target,
  hole,
  game,
  big,
  overview,
  onItem,
  onRolling,
  onOverview,
  onReset,
  onEndTurn,
  onDrop,
}: {
  ref: Ref<HTMLDivElement>;
  hud: Hud;
  target: Target | null;
  hole: boolean;
  game: boolean;
  big: boolean;
  overview: boolean;
  onItem: (i: number) => void;
  onRolling: () => void;
  onOverview: () => void;
  onReset: () => void;
  onEndTurn: () => void;
  onDrop: () => void;
}) {
  const found = useFound(hud.bag);
  const [info, setInfo] = useState<Power | null>(null);
  useEffect(() => {
    if (!info) return;
    const timer = setTimeout(() => setInfo(null), INFO_MS);
    return () => clearTimeout(timer);
  }, [info]);
  const tip = info ? null : (hud.armed ?? found);
  return (
    <div
      ref={ref}
      className={cn(
        "absolute inset-x-0 bottom-0 z-10 flex items-center gap-2 px-3 pb-[calc(var(--safe-bottom)+12px)] pt-3",
        "phone-landscape:right-[max(12px,var(--safe-right))] phone-landscape:left-[calc(max(12px,var(--safe-left))+var(--rail-width)+8px)] phone-landscape:px-0 phone-landscape:pb-[max(12px,var(--safe-bottom))]",
      )}
    >
      {hud.drop && !info && (
        <div className="absolute right-3 bottom-full phone-landscape:right-0">
          <ConfirmButton
            trigger={
              <FloatButton aria-label="Drop at your checkpoint">
                <KeyReturnIcon size={22} weight="bold" />
              </FloatButton>
            }
            title="Drop at your checkpoint?"
            detail="Your ball goes back to the last checkpoint you lit, or the tee. It costs a stroke and this shot."
            keep="Play it from here"
            confirm="Drop"
            tone="default"
            onConfirm={onDrop}
          />
        </div>
      )}
      {tip && (
        <span
          className={cn(
            "pointer-events-none absolute inset-x-3 bottom-full pb-1 text-center font-display text-footnote text-foreground [text-shadow:0_1px_3px_var(--background)]",
            hud.drop && "px-12",
          )}
          aria-live="polite"
        >
          {itemOf(tip, hud.kit).name}: {itemOf(tip, hud.kit).does}
        </span>
      )}
      <AnimatePresence>
        {info && <ItemInfo key={info} p={info} era={hud.era} kit={hud.kit} onClose={() => setInfo(null)} />}
      </AnimatePresence>
      <div className="flex gap-2">
        {Array.from({ length: BAG_SIZE }, (_, i) => {
          const p = hud.bag[i];
          const on = target?.i === i || (!!p && hud.armed === p && i === hud.bag.indexOf(p));
          return (
            <Slot
              key={`${i}-${p ?? "empty"}`}
              p={p}
              i={i}
              on={on}
              can={!!hud.can[i]}
              era={hud.era}
              kit={hud.kit}
              onItem={onItem}
              onInfo={setInfo}
            />
          );
        })}
      </div>
      <span
        className="min-w-0 flex-1 text-center font-display text-footnote text-foreground [text-shadow:0_1px_3px_var(--background)]"
        aria-live="polite"
      >
        {hud.slow && <span className="block truncate">Slow connection</span>}
        {hud.status && <span className="block truncate">{hud.status}</span>}
        {hud.armed && <span className="block truncate">{itemOf(hud.armed, hud.kit).name} next shot</span>}
      </span>
      {hud.endTurn ? (
        <Button size="xl" onClick={onEndTurn} className="border-0 px-5 font-display text-callout shadow-md">
          End turn
        </Button>
      ) : hud.mode === "roll" && (hud.shot === "brake" || hud.shot === "jump") ? (
        <Button size="xl" onPointerDown={onRolling} className="border-0 px-5 font-display text-callout shadow-md">
          {hud.shot === "jump" ? "Jump" : "Brake"}
        </Button>
      ) : (
        <>
          {big && (
            <FloatButton aria-label={overview ? "Follow my ball" : "See the whole map"} onClick={onOverview} className="size-14">
              {overview ? <CornersInIcon size={24} weight="bold" /> : <CornersOutIcon size={24} weight="bold" />}
            </FloatButton>
          )}
          {!game && (
            <FloatButton
              aria-label={hole ? "Start the hole again" : "Back to a tee"}
              disabled={hud.mode !== "aim"}
              onClick={onReset}
              className="size-14 disabled:opacity-60"
            >
              <GolfIcon size={24} weight="bold" />
            </FloatButton>
          )}
        </>
      )}
    </div>
  );
}
