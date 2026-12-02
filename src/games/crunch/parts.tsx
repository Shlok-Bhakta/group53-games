import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  BirdIcon,
  CalendarXIcon,
  ClockClockwiseIcon,
  CoffeeIcon,
  CpuIcon,
  DetectiveIcon,
  GitBranchIcon,
  GitMergeIcon,
  HandGrabbingIcon,
  HardDrivesIcon,
  HourglassMediumIcon,
  KeyReturnIcon,
  KeyboardIcon,
  LightningIcon,
  MoneyIcon,
  PauseIcon,
  PlayIcon,
  RobotIcon,
  ShieldCheckIcon,
  SparkleIcon,
  StudentIcon,
  SunIcon,
  TagIcon,
  UserFocusIcon,
  UserIcon,
  WallIcon,
  type Icon,
} from "@phosphor-icons/react";
import type { OpKey, PerkKey } from "../../../convex/crunch/engine";
import { clock, short } from "../../../convex/crunch/text";
import { Button, IconButton, type ButtonProps } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const TWEEN_MS = 320;
const POPS_SHOWN = 6;
const POP_SPREAD = 49;
const HAPTIC_MS = 8;

const GEN_ICONS: Icon[] = [BirdIcon, StudentIcon, UserIcon, UserFocusIcon, RobotIcon, CpuIcon, HardDrivesIcon, SunIcon];

const OP_ICONS: Record<OpKey, Icon> = {
  push: GitBranchIcon,
  conflict: GitMergeIcon,
  meeting: CalendarXIcon,
  poach: HandGrabbingIcon,
  firewall: WallIcon,
};

const PERK_ICONS: Record<PerkKey, Icon> = {
  flow: LightningIcon,
  overtime: ClockClockwiseIcon,
  caffeine: CoffeeIcon,
  sale: TagIcon,
  blackhat: DetectiveIcon,
  vpn: ShieldCheckIcon,
  angel: MoneyIcon,
  hotkeys: KeyboardIcon,
};

type IconProps = { size?: number; className?: string };

export function GenIcon({ gen, size = 20, className }: IconProps & { gen: number }) {
  const Shape = GEN_ICONS[gen] ?? UserIcon;
  return <Shape size={size} weight="fill" className={cn("shrink-0", className)} aria-hidden="true" />;
}

export function OpIcon({ op, size = 20, className }: IconProps & { op: OpKey }) {
  const Shape = OP_ICONS[op];
  return <Shape size={size} weight="fill" className={cn("shrink-0", className)} aria-hidden="true" />;
}

export function PerkIcon({ perk, size = 20, className }: IconProps & { perk: PerkKey }) {
  const Shape = PERK_ICONS[perk];
  return <Shape size={size} weight="fill" className={cn("shrink-0", className)} aria-hidden="true" />;
}

export function Count({ value, className, prefix = "" }: { value: number; className?: string; prefix?: string }) {
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    if (reduced) {
      from.current = value;
      return;
    }
    const start = performance.now();
    const began = from.current;
    let frame = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / TWEEN_MS);
      const eased = 1 - (1 - t) * (1 - t) * (1 - t);
      from.current = began + (value - began) * eased;
      setShown(from.current);
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, reduced]);
  return (
    <span className={cn("tabular-nums", className)} data-value={Math.round(value)}>
      {prefix}
      {short(reduced ? value : shown)}
    </span>
  );
}

export function Mins({ min, className }: { min: number; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-0.5 tabular-nums", className)}>
      <HourglassMediumIcon weight="fill" aria-hidden="true" />
      {clock(min)}
    </span>
  );
}

type Pop = { id: number; text: string; drift: number; tone?: "good" | "spent" };

function usePops() {
  const [pops, setPops] = useState<Pop[]>([]);
  const next = useRef(0);
  const add = useCallback((text: string, tone?: Pop["tone"]) => {
    const id = next.current++;
    setPops((all) => [...all.slice(1 - POPS_SHOWN), { id, text, tone, drift: ((id * 37) % POP_SPREAD) - (POP_SPREAD - 1) / 2 }]);
  }, []);
  const drop = useCallback((id: number) => setPops((all) => all.filter((x) => x.id !== id)), []);
  return { pops, add, drop };
}

function Pops({ pops, drop, rise, className }: { pops: Pop[]; drop: (id: number) => void; rise: number; className?: string }) {
  return (
    <AnimatePresence>
      {pops.map((p) => (
        <motion.span
          key={p.id}
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute font-display text-callout whitespace-nowrap",
            p.tone === "good" ? "text-[var(--tile-green)]" : p.tone === "spent" ? "text-muted-foreground" : "text-primary",
            className,
          )}
          initial={{ opacity: 1, y: 0, x: 0, scale: 0.8 }}
          animate={{ opacity: 0, y: -rise, x: p.drift, scale: 1.15 }}
          transition={{ duration: 0.7, ease: "easeOut" }}
          onAnimationComplete={() => drop(p.id)}
        >
          {p.text}
        </motion.span>
      ))}
    </AnimatePresence>
  );
}

export function KeyCap({ coffee, power, disabled, onTap }: { coffee: number; power: number; disabled: boolean; onTap: () => boolean }) {
  const { pops, add, drop } = usePops();
  const [hits, setHits] = useState(0);
  return (
    <div className="relative flex shrink-0 justify-center">
      <Button
        variant="bare"
        size="overlay"
        aria-label="Crunch"
        data-coffee={coffee}
        disabled={disabled}
        onClick={() => {
          if (!onTap()) return;
          navigator.vibrate?.(HAPTIC_MS);
          setHits((n) => n + 1);
          add(`+${short(power)}`);
        }}
        className="group size-[88px] rounded-3xl bg-[color-mix(in_oklch,var(--primary),var(--foreground)_45%)] pb-2 disabled:opacity-40"
      >
        <span className="grid size-full place-items-center rounded-3xl bg-primary text-primary-foreground transition-transform duration-75 group-active:translate-y-2">
          <KeyReturnIcon size={38} weight="bold" aria-hidden="true" />
        </span>
      </Button>
      {hits > 0 && (
        <motion.span
          key={hits}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-3xl border-2 border-primary"
          initial={{ opacity: 0.7, scale: 1 }}
          animate={{ opacity: 0, scale: 1.3 }}
          transition={{ duration: 0.4, ease: "easeOut" }}
        />
      )}
      <Pops pops={pops} drop={drop} rise={64} className="top-0" />
      <span className="pointer-events-none absolute -top-1.5 -right-1.5 flex items-center gap-0.5 rounded-full bg-card px-1.5 py-0.5 text-caption text-card-foreground tabular-nums">
        <CoffeeIcon weight="fill" aria-hidden="true" />
        {coffee}
      </span>
    </div>
  );
}

export function DayBar({
  left,
  full,
  running = false,
  step = 0,
  onRun,
  children,
}: {
  left: number;
  full: number;
  running?: boolean;
  step?: number;
  onRun?: () => void;
  children?: ReactNode;
}) {
  const { pops, add, drop } = usePops();
  const was = useRef({ left, running });
  const share = Math.min(100, (left / Math.max(1, full)) * 100);
  useEffect(() => {
    const moved = left - was.current.left;
    const ran = running || was.current.running;
    was.current = { left, running };
    if (Math.abs(moved) < 1 || (ran && moved < 0 && -moved <= step)) return;
    add(moved < 0 ? `−${clock(-moved)}` : `+${clock(moved)}`, moved > 0 ? "good" : undefined);
  }, [left, running, step, add]);
  return (
    <div className="flex shrink-0 items-center gap-2">
      {onRun && (
        <IconButton
          label={running ? "Pause" : "Run"}
          variant="secondary"
          aria-pressed={running}
          disabled={left <= 0}
          onClick={onRun}
          data-run
        >
          {running ? <PauseIcon weight="fill" /> : <PlayIcon weight="fill" />}
        </IconButton>
      )}
      <div className="relative h-11 min-w-0 flex-1">
        <div
          className="absolute inset-0 overflow-hidden rounded-full bg-muted"
          role="progressbar"
          aria-label="Minutes left"
          aria-valuemin={0}
          aria-valuemax={full}
          aria-valuenow={left}
          aria-valuetext={`${clock(left)} left`}
        >
          <div className="h-full rounded-full bg-primary/30 transition-[width] duration-300 ease-out" style={{ width: `${share}%` }} />
        </div>
        <div className="absolute inset-0 flex items-center gap-1.5 overflow-hidden pr-1.5 pl-3">
          <Mins min={left} className="shrink-0 font-display text-body" />
          <span className="ml-auto flex min-w-0 items-center gap-1 overflow-hidden">{children}</span>
        </div>
        <span className="pointer-events-none absolute top-0" style={{ left: `clamp(2rem, ${share}%, calc(100% - 3rem))` }}>
          <Pops pops={pops} drop={drop} rise={36} />
        </span>
      </div>
    </div>
  );
}

export function Drops({ n, text, className }: { n: number; text: string; className?: string }) {
  const { pops, add, drop } = usePops();
  const seen = useRef(n);
  useEffect(() => {
    if (n === seen.current) return;
    seen.current = n;
    add(text, "spent");
  }, [n, text, add]);
  return (
    <span className={cn("pointer-events-none absolute", className)}>
      <Pops pops={pops} drop={drop} rise={-30} />
    </span>
  );
}

export function Fact({ icon, children, tone, label }: { icon: ReactNode; children?: ReactNode; tone?: "hit" | "good"; label: string }) {
  return (
    <span
      role="img"
      aria-label={label}
      className={cn(
        "flex h-8 shrink-0 items-center gap-1 rounded-full bg-background/70 px-2 text-caption whitespace-nowrap tabular-nums",
        tone === "hit" ? "text-[var(--tile-hit)]" : tone === "good" ? "text-[var(--tile-green)]" : "text-foreground",
      )}
    >
      {icon}
      {children}
    </span>
  );
}

type TileProps = Omit<ButtonProps, "children" | "variant" | "size"> & {
  icon: ReactNode;
  name: string;
  price: ReactNode;
  badge?: ReactNode;
  boost?: boolean;
  reach: "now" | "wait" | "far";
  best?: boolean;
  bump?: number | string;
};

export function Tile({ icon, name, price, badge, boost, reach, best, bump, className, ...props }: TileProps) {
  return (
    <Button
      variant="bare"
      size="choice"
      disabled={reach === "far"}
      {...props}
      className={cn(
        "items-center gap-0 rounded-lg px-1 pt-1.5 pb-1.5",
        boost ? "h-[84px]" : "h-[72px]",
        reach === "now" ? "bg-secondary text-secondary-foreground" : "bg-muted/50 text-muted-foreground",
        best && "ring-2 ring-primary ring-inset",
        className,
      )}
    >
      {best && <SparkleIcon weight="fill" className="absolute top-1.5 left-1.5 size-3.5 text-primary" aria-hidden="true" />}
      <span className="flex h-7 items-center justify-center gap-0.5">
        <AnimatePresence initial={false}>
          <motion.span
            key={bump ?? "still"}
            className={cn("grid place-items-center", reach === "now" && "text-primary")}
            initial={{ scale: 1.3, y: -5 }}
            animate={{ scale: 1, y: 0 }}
            transition={{ type: "spring", bounce: 0.5, duration: 0.3 }}
          >
            {icon}
          </motion.span>
        </AnimatePresence>
        <AnimatePresence initial={false}>
          {badge !== undefined && (
            <motion.span
              key={String(badge)}
              className={cn(
                "text-caption font-semibold tabular-nums",
                !boost && "absolute top-1 right-1 rounded-full bg-background/70 px-1.5",
                boost ? "text-[var(--tile-green)]" : "text-foreground",
              )}
              initial={{ scale: 1.35 }}
              animate={{ scale: 1 }}
              transition={{ type: "spring", bounce: 0.45, duration: 0.3 }}
            >
              {badge}
            </motion.span>
          )}
        </AnimatePresence>
      </span>
      <span
        className={cn(
          "w-full text-center text-caption font-normal",
          boost ? "flex h-7 items-center justify-center leading-tight whitespace-normal" : "truncate",
        )}
      >
        <span className={cn(boost && "line-clamp-2")}>{name}</span>
      </span>
      <span
        className={cn(
          "font-display whitespace-nowrap tabular-nums",
          boost ? "text-caption" : "text-footnote",
          reach === "now" && "text-foreground",
        )}
      >
        {price}
      </span>
    </Button>
  );
}
