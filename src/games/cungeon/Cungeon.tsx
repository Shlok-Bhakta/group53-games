import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { AnimatePresence, motion } from "motion/react";
import { toast } from "sonner";
import {
  ArrowLeftIcon,
  BackpackIcon,
  CoinsIcon,
  CrosshairIcon,
  CrownIcon,
  DiceFiveIcon,
  HeartIcon,
  InfinityIcon,
  ListIcon,
  PersonSimpleRunIcon,
  StairsIcon,
  StorefrontIcon,
  SwordIcon,
  UsersThreeIcon,
} from "@phosphor-icons/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import {
  BAG_SIZE,
  ENEMIES,
  ITEMS,
  MODES,
  MODE_KEYS,
  MODS,
  aimFor,
  buildFloor,
  canTake,
  type Item,
  type Kit,
  type Mode,
  type Spot,
} from "../../../convex/cungeon/engine";
import { useGoBack } from "@/components/AppHeader";
import { usePending } from "@/components/AsyncButton";
import { ConfirmButton } from "@/components/ConfirmButton";
import { FloatButton, FloatingTopBar, FloatPill, FullscreenStage } from "@/components/game/floating";
import { Group, SectionTitle } from "@/components/parts";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { Rules } from "@/components/Rules";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { Sheet } from "@/components/ui/sheet";
import { errorText } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { sfx } from "@/sound";
import { SEAT_COLORS } from "../palette";
import { STYLES, THINGS, type StyleKey } from "./palette";
import { CUNGEON_RULES } from "./rules";
import { CungeonScene, type Burst } from "./scene";

type View = NonNullable<FunctionReturnType<typeof api.cungeon.view>>;
type Event = View["events"][number];
type Player = View["players"][number];
type Floater = { id: number; text: string; x: number; y: number; h: number; tone: "hurt" | "gold" | "plain" };
type Crew = FunctionReturnType<typeof api.profiles.crew>;

const STYLE_ORDER: StyleKey[] = ["jungle", "sunlit", "crystal"];
const SEATS = ["blue", "red", "yellow", "green", "purple", "orange", "teal", "pink"];
const FLOAT_MS = 1300;
const TICKER_MS = 5000;
const MODE_ICON: Record<Mode, ReactNode> = {
  coop: <UsersThreeIcon weight="fill" />,
  versus: <SwordIcon weight="fill" />,
  endless: <InfinityIcon weight="bold" />,
};

const styleFor = (n: number) => STYLES[STYLE_ORDER[(n - 1) % STYLE_ORDER.length]];
const sum = (xs: readonly number[] | null) => (xs ?? []).reduce((a, b) => a + b, 0);
const diceText = (dice: readonly number[]) => dice.map((d) => `d${d}`).join(" + ");
const kitOf = (p: Player): Kit => ({
  dice: p.dice,
  hp: p.hp,
  maxHp: p.maxHp,
  luck: p.luck,
  greed: p.greed,
  edge: p.edge,
  items: p.items,
  bag: p.bag,
});
const scoreOf = (p: Player, mode: Mode) => (mode === "versus" ? p.banked + p.gold : p.earned);

function caveError(e: unknown) {
  return e instanceof ConvexError && typeof e.data === "string" ? e.data : errorText(e);
}

function canDrawGl() {
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return !!gl;
  } catch {
    return false;
  }
}

function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function CungeonDrawler() {
  const view = useQuery(api.cungeon.view);
  const me = useQuery(api.users.me);
  const crew = useQuery(api.profiles.crew);
  const enter = useMutation(api.cungeon.enter);
  const entered = useRef(false);

  useEffect(() => {
    if (entered.current) return;
    entered.current = true;
    enter({}).catch((e: unknown) => toast.error(caveError(e)));
  }, [enter]);

  const mine = view?.players.find((p) => p.userId === me?._id);
  if (!view || !me || !mine) return <FullscreenStage aria-busy="true" />;
  return <Cave key={view.floor.seed} view={view} meId={me._id} crew={crew ?? []} />;
}

function Cave({ view, meId, crew }: { view: View; meId: Id<"users">; crew: Crew }) {
  const goBack = useGoBack("/games");
  const move = useMutation(api.cungeon.move);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<CungeonScene | null>(null);
  const [glFailed] = useState(() => !canDrawGl());
  const [booted, setBooted] = useState(false);
  const [menu, setMenu] = useState(false);
  const [shop, setShop] = useState(false);
  const [floaters, setFloaters] = useState<Floater[]>([]);
  const [ticker, setTicker] = useState<{ text: string; key: string } | null>(null);
  const floor = useMemo(
    () => buildFloor(view.floor.seed, view.floor.depth, view.floor.wyrm),
    [view.floor.seed, view.floor.depth, view.floor.wyrm],
  );
  const style = styleFor(view.floor.n);
  const run = view.run;
  const me = view.players.find((p) => p.userId === meId)!;
  const latest = useRef({ me, view });
  latest.current = { me, view };
  const byUser = useMemo(() => new Map(crew.map((c) => [c._id, c])), [crew]);
  const nameOf = useCallback((userId: Id<"users">) => byUser.get(userId)?.name ?? "Player", [byUser]);
  const seatOf = useCallback(
    (userId: Id<"users">) =>
      SEAT_COLORS[
        SEATS[
          Math.max(
            0,
            view.players.findIndex((p) => p.userId === userId),
          ) % SEATS.length
        ]
      ],
    [view.players],
  );

  const walkTo = useCallback(
    (x: number, y: number): Spot | null => {
      const { me: now, view: v } = latest.current;
      if (now.fighting || now.offer.length || now.down || now.below) return null;
      const aim = aimFor(floor, now, { x, y }, [...v.chests, floor.fire, floor.merchant], v.enemies);
      if (!aim) {
        sfx("invalid");
        return null;
      }
      sfx("tick");
      move({ x: aim.x, y: aim.y })
        .then((r) => {
          if (r && "shop" in r && r.shop) setShop(true);
          if (r && "wait" in r && r.wait) toast(`Catch your breath: ${r.wait}s until you can mug again`);
          if (r && "shaken" in r && r.shaken) toast(`They were just robbed. Give them ${r.shaken}s`);
        })
        .catch((e: unknown) => {
          sfx("invalid");
          toast.error(caveError(e));
        });
      return aim;
    },
    [move, floor],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage || glFailed) return;
    const scene = new CungeonScene(canvas, overlayRef.current, style, {
      reduced: prefersReducedMotion(),
      onTap: walkTo,
      onReady: () => setBooted(true),
    });
    scene.setFloor(floor);
    sceneRef.current = scene;
    const fit = () => scene.resize(stage.clientWidth, stage.clientHeight);
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(stage);
    return () => {
      watch.disconnect();
      scene.dispose();
      sceneRef.current = null;
    };
  }, [floor, style, walkTo, glFailed]);

  useEffect(() => {
    sceneRef.current?.sync({
      players: view.players.map((p) => ({
        id: p.userId,
        x: p.x,
        y: p.y,
        path: p.path,
        moves: p.moves,
        color: seatOf(p.userId),
        me: p.userId === meId,
        down: p.down,
        below: p.below,
      })),
      enemies: view.enemies,
      chests: view.chests,
      piles: view.piles,
      seen: me.seen,
    });
  }, [view, me.seen, meId, seatOf]);

  const float = useCallback((text: string, x: number, y: number, tone: Floater["tone"], h = 1.4) => {
    const id = Math.random();
    setFloaters((fs) => [...fs.slice(-10), { id, text, x, y, h, tone }]);
    window.setTimeout(() => setFloaters((fs) => fs.filter((f) => f.id !== id)), FLOAT_MS);
  }, []);

  const seenEvents = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (seenEvents.current === null) {
      seenEvents.current = new Set(view.events.map((e) => e.id));
      return;
    }
    const fresh = view.events.filter((e) => !seenEvents.current!.has(e.id)).reverse();
    for (const e of fresh) {
      seenEvents.current.add(e.id);
      react(e);
    }
    if (fresh.length) setTicker({ text: fresh[fresh.length - 1].text, key: fresh[fresh.length - 1].id });

    function react(e: Event) {
      const scene = sceneRef.current;
      const mineEvent = e.userId === meId;
      const burst = (kind: Burst, x = e.x, y = e.y) => scene?.burst(kind, x, y);
      const who = scene?.positionOf(e.userId) ?? { x: e.x, y: e.y };
      if (e.kind === "roll" || e.kind === "mug") {
        float(`${sum(e.mine)} vs ${sum(e.theirs)}`, e.x, e.y, "plain", 2.4);
        if ((e.amount ?? 0) > 0) {
          burst("hit");
          float(`-${e.amount}`, e.x, e.y, "hurt", 1.6);
        } else if ((e.amount ?? 0) < 0) {
          burst("down", who.x, who.y);
          float(`-${-(e.amount ?? 0)}`, who.x, who.y, "hurt", 1.8);
        }
        if (mineEvent) sfx(e.amount ? "knock" : "deal");
      }
      if (e.kind === "bomb") {
        burst("hit");
        burst("poof");
        float(`-${e.amount}`, e.x, e.y, "hurt", 1.6);
        if (mineEvent) sfx("slam");
      }
      if (e.kind === "kill" || e.kind === "chest" || e.kind === "loot") {
        burst(e.kind === "kill" ? "poof" : "gold");
        if (e.kind !== "kill") burst("gold");
        float(`+${e.amount} gold`, e.x, e.y, "gold", 1.2);
        if (mineEvent) sfx(e.kind === "chest" ? "flip" : "chips");
      }
      if (e.kind === "down") {
        burst("down");
        if (mineEvent) sfx("lose");
      }
      if (e.kind === "revive" || e.kind === "heal") {
        burst("heal");
        if (e.amount) float(`+${e.amount}`, e.x, e.y, "plain", 1.6);
        if (mineEvent) sfx("bingo");
      }
      if (e.kind === "stairs") {
        burst("heal");
        if (e.amount) float(`Banked ${e.amount}`, e.x, e.y, "gold", 1.8);
        if (mineEvent) sfx("payout");
      }
      if (e.kind === "open" || e.kind === "floor" || e.kind === "start") sfx("turn");
      if (e.kind === "mimic") {
        burst("down");
        sfx("slam");
      }
      if (e.kind === "end") sfx(run.state === "lost" ? "lose" : "win");
      if (e.kind === "flee") float(`Rolled ${sum(e.mine)}`, who.x, who.y, "plain", 1.9);
      if (e.kind === "boon" && mineEvent) sfx("bingo");
      if (e.kind === "buy" && mineEvent) sfx("chips");
    }
  }, [view.events, meId, float, run.state]);

  useEffect(() => {
    if (!ticker) return;
    const t = window.setTimeout(() => setTicker(null), TICKER_MS);
    return () => window.clearTimeout(t);
  }, [ticker]);

  useEffect(() => {
    const hook = {
      moveTo: (x: number, y: number) => walkTo(x, y),
      floor: () => ({ seed: view.floor.seed, n: view.floor.n, depth: view.floor.depth, wyrm: view.floor.wyrm }),
      enemies: () => latest.current.view.enemies,
      merchant: () => floor.merchant,
      stairs: () => floor.stairs,
    };
    (window as unknown as { __cungeon?: typeof hook }).__cungeon = hook;
    return () => void delete (window as unknown as { __cungeon?: typeof hook }).__cungeon;
  }, [walkTo, view.floor.seed, view.floor.n, view.floor.depth, view.floor.wyrm, floor]);

  const on = run.state === "on";
  const ended = run.state === "won" || run.state === "lost" || run.state === "over";
  const foe = me.fighting ? view.enemies.find((e) => e.id === me.fighting) : undefined;
  const myLastRoll = view.events.find((e) => e.kind === "roll" && e.userId === meId)?.id ?? "";
  const lastRound = foe ? view.events.find((e) => e.kind === "roll" && e.userId === meId && e.x === foe.x && e.y === foe.y) : undefined;
  const nearMerchant = on && Math.abs(me.x - floor.merchant.x) + Math.abs(me.y - floor.merchant.y) === 1;
  const title = run.state === "camp" ? "Camp" : `Floor ${view.floor.depth}${run.floors ? `/${run.floors}` : ""}`;

  return (
    <FullscreenStage
      ref={stageRef}
      className="touch-none select-none"
      data-cungeon
      data-floor={view.floor.n}
      data-depth={view.floor.depth}
      data-run={run.state}
      data-mode={run.mode}
      data-gl={glFailed ? "off" : "on"}
      data-booted={booted || glFailed ? "yes" : "no"}
      data-fighting={foe ? "yes" : "no"}
      data-down={me.down ? "yes" : "no"}
      data-below={me.below ? "yes" : "no"}
      data-last-roll={myLastRoll}
      data-hp={me.hp}
      data-gold={me.gold}
      data-x={me.x}
      data-y={me.y}
      style={{ background: style.void }}
    >
      <canvas ref={canvasRef} aria-label={`${style.name} cave, ${title.toLowerCase()}`} className="absolute left-0 top-0 block" />
      {glFailed && (
        <div className="absolute inset-0 grid place-items-center px-8 text-center text-body text-muted-foreground">
          This phone can't draw the cave.
        </div>
      )}
      <div ref={overlayRef} className="pointer-events-none absolute inset-0 overflow-hidden">
        {view.players
          .filter((p) => !p.below)
          .map((p) => {
            const person = byUser.get(p.userId);
            return (
              <div
                key={p.userId}
                data-follow={`p:${p.userId}`}
                className={cn("absolute left-0 top-0 pb-1", p.down && "opacity-60 grayscale")}
                data-player={p.userId}
                data-at={`${p.x},${p.y}`}
                data-player-down={p.down ? "yes" : "no"}
              >
                <PlayerAvatar player={person} name={person?.name ?? "Player"} size={p.userId === meId ? 26 : 22} seat={seatOf(p.userId)} />
              </div>
            );
          })}
        {view.enemies.map((e) => (
          <div key={e.id} data-follow={`e:${e.id}`} className="absolute left-0 top-0 pb-1">
            <HpBar hp={e.hp} max={e.maxHp} elite={e.elite} />
          </div>
        ))}
        {floaters.map((f) => (
          <div key={f.id} data-wx={f.x} data-wy={f.y} data-wh={f.h} className="absolute left-0 top-0">
            <motion.div
              initial={{ y: 4, opacity: 0, scale: 0.8 }}
              animate={{ y: -22, opacity: [0, 1, 1, 0], scale: 1 }}
              transition={{ duration: FLOAT_MS / 1000, ease: "easeOut" }}
              className={cn(
                "whitespace-nowrap font-display text-callout font-bold [text-shadow:0_1px_0_var(--background),0_0_6px_var(--background)]",
                f.tone === "hurt" && "text-destructive",
                f.tone === "gold" && "text-(--tile-yellow)",
                f.tone === "plain" && "text-foreground",
              )}
            >
              {f.text}
            </motion.div>
          </div>
        ))}
      </div>

      <FloatingTopBar>
        <FloatButton aria-label="Back" onClick={goBack}>
          <ArrowLeftIcon size={22} weight="bold" />
        </FloatButton>
        <FloatPill className="flex-1 justify-between py-1 pl-4 pr-3">
          <h1 className="truncate font-display text-callout font-semibold">{title}</h1>
          <Stats me={me} />
        </FloatPill>
        <FloatButton aria-label="Menu" onClick={() => setMenu(true)}>
          <ListIcon size={22} weight="bold" />
        </FloatButton>
      </FloatingTopBar>

      <div
        className="pointer-events-none absolute inset-x-0 top-[calc(var(--safe-top)+92px)] z-10 flex flex-col items-center gap-2 px-4"
        aria-live="polite"
      >
        {on && run.descendAt && !me.below && <StairsClock at={run.descendAt} />}
        <AnimatePresence>
          {ticker && (
            <motion.div
              key={ticker.key}
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="max-w-full truncate rounded-full bg-card/90 px-4 py-2 text-footnote shadow-md backdrop-blur-md"
            >
              {ticker.text}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex flex-col gap-3 pl-[max(0.75rem,var(--safe-left))] pr-[max(0.75rem,var(--safe-right))] pb-[calc(var(--safe-bottom)+12px)] phone-landscape:left-auto phone-landscape:w-[min(26rem,55vw)]">
        <div className="flex items-end justify-end gap-2">
          {nearMerchant && !foe && (
            <FloatButton aria-label="Shop" className="pointer-events-auto" onClick={() => setShop(true)}>
              <StorefrontIcon size={22} weight="fill" />
            </FloatButton>
          )}
          <FloatButton aria-label="Find me" className="pointer-events-auto" onClick={() => sceneRef.current?.recenter()}>
            <CrosshairIcon size={22} weight="bold" />
          </FloatButton>
        </div>
        {run.state === "camp" && <RunPicker n={view.floor.n} here={view.players.length} />}
        {ended && <Results view={view} meId={meId} nameOf={nameOf} />}
        {on && me.down && <DownPanel mode={run.mode} />}
        {on && me.below && <BelowPanel at={run.descendAt} />}
        {on && !me.down && !me.below && foe && (
          <Fight
            foe={foe}
            me={me}
            allies={view.players.filter((p) => p.userId !== meId && p.fighting === foe.id).length}
            round={lastRound}
          />
        )}
        {on && !me.down && !me.below && !foe && me.offer.length > 0 && <ItemPick offer={me.offer} kit={kitOf(me)} />}
        {on && !me.down && !me.below && !foe && me.offer.length === 0 && me.bag.length > 0 && <BagBar bag={me.bag} me={me} />}
      </div>

      <Shop open={shop && nearMerchant} onClose={() => setShop(false)} wares={view.shop} me={me} />
      <CaveMenu open={menu} onOpenChange={setMenu} view={view} meId={meId} byUser={byUser} nameOf={nameOf} />
    </FullscreenStage>
  );
}

function Stats({ me }: { me: Player }) {
  return (
    <span className="flex shrink-0 items-center gap-3 font-display text-callout tabular-nums">
      <span className="flex items-center gap-1" aria-label={`${me.hp} of ${me.maxHp} health`}>
        <HeartIcon size={16} weight="fill" className="text-destructive" />
        {me.hp}
      </span>
      <span className="flex items-center gap-1" aria-label={`Dice ${me.dice.map((d) => `d${d}`).join(" ")}`}>
        <DiceFiveIcon size={16} weight="fill" className="text-primary" />
        {me.dice.length === 1 ? `d${me.dice[0]}` : `${me.dice.length}d`}
      </span>
      <span className="flex items-center gap-1" aria-label={`${me.gold} gold`}>
        <CoinsIcon size={16} weight="fill" className="text-(--tile-yellow)" />
        {me.gold}
      </span>
    </span>
  );
}

function useSecondsTo(at: number | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!at) return;
    const t = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(t);
  }, [at]);
  return at ? Math.max(0, Math.ceil((at - now) / 1000)) : 0;
}

function StairsClock({ at }: { at: number }) {
  const left = useSecondsTo(at);
  return (
    <div
      className="flex items-center gap-2 rounded-full bg-primary px-4 py-2 font-display text-callout font-semibold text-primary-foreground shadow-md"
      data-stairs-clock
    >
      <StairsIcon size={18} weight="bold" />
      Down the stairs in {left}s
    </div>
  );
}

function HpBar({ hp, max, elite }: { hp: number; max: number; elite: boolean }) {
  return (
    <div
      className={cn("h-1.5 w-8 overflow-hidden rounded-full bg-background/80", elite && "h-2 w-10 bg-(--tile-yellow)")}
      role="img"
      aria-label={`${hp} of ${max} health`}
    >
      <div className="h-full bg-destructive" style={{ width: `${(100 * hp) / max}%` }} />
    </div>
  );
}

function Panel({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <section
      aria-label={label}
      className={cn("pointer-events-auto flex flex-col gap-3 rounded-lg bg-card/95 p-3 shadow-lg backdrop-blur-md", className)}
    >
      {children}
    </section>
  );
}

function RunPicker({ n, here }: { n: number; here: number }) {
  const start = useMutation(api.cungeon.start);
  const [pending, act] = usePending();
  return (
    <Panel label="Start a run">
      <h2 className="px-1 font-display text-heading">Start a run · {here} here</h2>
      {MODE_KEYS.map((m) => (
        <Button
          key={m}
          variant={m === "coop" ? "default" : "secondary"}
          size="option"
          disabled={pending}
          onClick={() => act(() => start({ mode: m, n }).catch((e: unknown) => toast.error(caveError(e))))}
          className="h-auto min-h-14 justify-start gap-3 px-4 py-2 text-left"
        >
          {MODE_ICON[m]}
          <span className="flex flex-col items-start">
            <span className="font-display text-body font-semibold">{MODES[m].name}</span>
            <span className={cn("text-footnote", m === "coop" ? "text-primary-foreground/80" : "text-muted-foreground")}>
              {MODES[m].does}
            </span>
          </span>
        </Button>
      ))}
    </Panel>
  );
}

function Results({ view, meId, nameOf }: { view: View; meId: Id<"users">; nameOf: (id: Id<"users">) => string }) {
  const start = useMutation(api.cungeon.start);
  const [pending, act] = usePending();
  const last = view.runs[0];
  const mode = view.run.mode;
  const headline =
    view.run.state === "won"
      ? "You beat the cave"
      : view.run.state === "lost"
        ? `The cave won on floor ${last?.depth ?? view.floor.depth}`
        : last?.winner
          ? `${last.winner === meId ? "You win" : `${nameOf(last.winner)} wins`}`
          : "Run over";
  return (
    <Panel label="Run results" className="max-h-[60dvh] overflow-y-auto">
      <h2 className="flex items-center gap-2 px-1 font-display text-heading" data-result={view.run.state}>
        {(view.run.state === "won" || last?.winner) && <CrownIcon weight="fill" className="text-(--tile-yellow)" />}
        {headline}
      </h2>
      {last && (
        <ol className="flex flex-col">
          {last.players.map((p, i) => (
            <li key={p.userId} className="flex min-h-11 items-center gap-3 px-1" data-result-player={p.userId}>
              <span className="w-5 font-display text-callout text-muted-foreground tabular-nums">{i + 1}</span>
              <span className={cn("min-w-0 flex-1 truncate text-callout font-semibold", p.userId === meId && "text-primary")}>
                {nameOf(p.userId)}
              </span>
              <span className="text-footnote text-muted-foreground tabular-nums">
                {p.kills} {p.kills === 1 ? "kill" : "kills"}
                {p.downs ? ` · ${p.downs} down` : ""}
              </span>
              <span
                className="flex w-16 items-center justify-end gap-1 font-display text-callout tabular-nums"
                aria-label={`${p.gold} gold`}
              >
                <CoinsIcon size={14} weight="fill" className="text-(--tile-yellow)" />
                {p.gold}
              </span>
            </li>
          ))}
        </ol>
      )}
      <div className="grid grid-cols-3 gap-2">
        {MODE_KEYS.map((m) => (
          <Button
            key={m}
            variant={m === mode ? "default" : "secondary"}
            size="xl"
            className="px-2"
            disabled={pending}
            onClick={() => act(() => start({ mode: m, n: view.floor.n }).catch((e: unknown) => toast.error(caveError(e))))}
          >
            {MODES[m].name}
          </Button>
        ))}
      </div>
    </Panel>
  );
}

function DownPanel({ mode }: { mode: Mode }) {
  return (
    <Panel label="You're down">
      <h2 className="px-1 font-display text-heading">{mode === "versus" ? "Knocked out" : "You're down. A teammate can pick you up."}</h2>
    </Panel>
  );
}

function BelowPanel({ at }: { at: number | null }) {
  const left = useSecondsTo(at);
  return (
    <Panel label="Down the stairs">
      <h2 className="flex items-center gap-2 px-1 font-display text-heading" data-below-clock>
        <StairsIcon weight="bold" className="shrink-0" />
        {at ? `Everyone follows in ${left}s` : "Everyone's coming down"}
      </h2>
    </Panel>
  );
}

function Faces({ faces, tone }: { faces: number[]; tone: "mine" | "theirs" }) {
  return (
    <span className={cn("flex flex-wrap gap-1", tone === "mine" && "justify-end")}>
      {faces.map((f, i) => (
        <motion.span
          key={`${i}-${f}`}
          initial={{ rotate: -90, scale: 0.4 }}
          animate={{ rotate: 0, scale: 1 }}
          transition={{ type: "spring", bounce: 0.4, duration: 0.45, delay: i * 0.05 }}
          className={cn(
            "grid size-8 place-items-center rounded-sm font-display text-callout font-bold",
            tone === "mine" ? "bg-primary text-primary-foreground" : "bg-destructive",
          )}
          style={tone === "theirs" ? { color: THINGS.dieFace } : undefined}
        >
          {f}
        </motion.span>
      ))}
    </span>
  );
}

function Fight({ foe, me, allies, round }: { foe: View["enemies"][number]; me: Player; allies: number; round: Event | undefined }) {
  const fight = useMutation(api.cungeon.fight);
  const run = useMutation(api.cungeon.run);
  const use = useMutation(api.cungeon.use);
  const [pending, act] = usePending();
  const kind = ENEMIES[foe.kind];
  const name = `${foe.elite ? "Elite " : ""}${kind.name.toLowerCase()}`;
  const tools = me.bag.filter((i) => i === "bomb" || i === "smoke" || i === "potion");
  const tryIt = (p: Promise<unknown>) => p.catch((e: unknown) => toast.error(caveError(e)));
  return (
    <Panel label={`Fighting a ${name}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-heading first-letter:uppercase">{name}</h2>
          <p className="text-footnote text-muted-foreground">
            {diceText(foe.dice)}
            {foe.fury ? ` + ${foe.fury}` : ""} · {foe.hp}/{foe.maxHp} HP
          </p>
          {kind.trait && <p className="text-footnote text-muted-foreground">{kind.trait}</p>}
        </div>
        <div className="shrink-0 text-right text-footnote text-muted-foreground">
          <p className="font-display text-callout text-foreground">You</p>
          <p>
            {diceText(me.dice)}
            {me.edge ? ` + ${me.edge}` : ""}
            {allies ? ` + ${allies} help` : ""}
          </p>
          <p>
            {me.hp}/{me.maxHp} HP
          </p>
        </div>
      </div>
      <div className="flex min-h-8 items-center justify-between gap-2" data-round={round?.id ?? ""}>
        {round?.mine && round.theirs ? (
          <>
            <Faces key={`t${round.id}`} faces={round.theirs} tone="theirs" />
            <span className="shrink-0 font-display text-callout text-muted-foreground">
              {round.totals?.[1] ?? sum(round.theirs)} vs {round.totals?.[0] ?? sum(round.mine)}
            </span>
            <Faces key={`m${round.id}`} faces={round.mine} tone="mine" />
          </>
        ) : null}
      </div>
      {tools.length > 0 && (
        <div className="flex gap-2">
          {[...new Set(tools)].map((i) => (
            <Button
              key={i}
              variant="secondary"
              size="sm"
              disabled={pending || (i === "potion" && me.hp >= me.maxHp)}
              onClick={() => act(() => tryIt(use({ item: i })))}
            >
              {ITEMS[i].name}
              {tools.filter((t) => t === i).length > 1 ? ` ×${tools.filter((t) => t === i).length}` : ""}
            </Button>
          ))}
        </div>
      )}
      <div className="grid grid-cols-[1fr_2fr] gap-2">
        <Button variant="secondary" size="xl" disabled={pending} onClick={() => act(() => tryIt(run({})))}>
          <PersonSimpleRunIcon weight="bold" /> Run
        </Button>
        <Button size="xl" pending={pending} onClick={() => act(() => tryIt(fight({})))}>
          <DiceFiveIcon weight="fill" /> Roll
        </Button>
      </div>
    </Panel>
  );
}

function ItemPick({ offer, kit }: { offer: Item[]; kit: Kit }) {
  const pick = useMutation(api.cungeon.pick);
  const skip = useMutation(api.cungeon.skip);
  const [pending, act] = usePending();
  return (
    <Panel label="Pick an item" className="gap-2">
      <div className="flex items-center justify-between px-1">
        <h2 className="font-display text-heading">Pick an item</h2>
        <Button variant="ghost" size="sm" disabled={pending} onClick={() => act(() => skip({}))}>
          Skip
        </Button>
      </div>
      {offer.map((b) => (
        <Button
          key={b}
          variant="secondary"
          size="option"
          disabled={pending || !canTake(kit, b)}
          onClick={() => act(() => pick({ item: b }))}
          className="h-auto min-h-14 flex-col items-start gap-0 px-4 py-2 text-left"
          data-item={b}
        >
          <span className="flex items-center gap-2 font-display text-body font-semibold">
            {ITEMS[b].name}
            <Tier tier={ITEMS[b].tier} />
          </span>
          <span className="text-footnote text-muted-foreground">{ITEMS[b].does}</span>
        </Button>
      ))}
    </Panel>
  );
}

function Tier({ tier }: { tier: 1 | 2 | 3 }) {
  if (tier === 1) return null;
  return (
    <span
      className={cn(
        "rounded-full px-2 text-footnote font-semibold",
        tier === 3 ? "bg-(--tile-yellow) text-background" : "bg-primary/20 text-primary",
      )}
    >
      {tier === 3 ? "Legendary" : "Rare"}
    </span>
  );
}

function BagBar({ bag, me }: { bag: Item[]; me: Player }) {
  const use = useMutation(api.cungeon.use);
  const [pending, act] = usePending();
  const usable = [...new Set(bag)].filter((i) => i === "potion" || i === "map");
  if (!usable.length) return null;
  return (
    <div className="pointer-events-auto flex justify-end gap-2">
      {usable.map((i) => (
        <Button
          key={i}
          variant="secondary"
          className="rounded-full shadow-md"
          disabled={pending || (i === "potion" && me.hp >= me.maxHp)}
          onClick={() => act(() => use({ item: i }).catch((e: unknown) => toast.error(caveError(e))))}
        >
          <BackpackIcon weight="fill" />
          {ITEMS[i].name}
          {bag.filter((b) => b === i).length > 1 ? ` ×${bag.filter((b) => b === i).length}` : ""}
        </Button>
      ))}
    </div>
  );
}

function Shop({ open, onClose, wares, me }: { open: boolean; onClose: () => void; wares: View["shop"]; me: Player }) {
  const buy = useMutation(api.cungeon.buy);
  const [pending, act] = usePending();
  const kit = kitOf(me);
  return (
    <Sheet open={open} onClose={onClose} title="Merchant" closable>
      <p className="flex items-center gap-1 px-1 font-display text-callout tabular-nums">
        <CoinsIcon weight="fill" className="text-(--tile-yellow)" /> {me.gold} gold · bag {me.bag.length}/{BAG_SIZE}
      </p>
      <Group className="bg-muted/50">
        {wares.map((w) => {
          const bought = w.item !== "potion" && me.bought.includes(w.item);
          const blocked = bought || me.gold < w.price || !canTake(kit, w.item);
          return (
            <div key={w.item} className="flex min-h-16 items-center gap-3 px-3 py-2" data-ware={w.item}>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 text-callout font-semibold">
                  {ITEMS[w.item].name}
                  <Tier tier={ITEMS[w.item].tier} />
                </p>
                <p className="text-footnote text-muted-foreground">{ITEMS[w.item].does}</p>
              </div>
              <Button
                size="sm"
                variant={blocked ? "secondary" : "default"}
                disabled={pending || blocked}
                onClick={() => act(() => buy({ item: w.item }).catch((e: unknown) => toast.error(caveError(e))))}
                className="w-20 tabular-nums"
              >
                {bought ? "Bought" : `${w.price}g`}
              </Button>
            </div>
          );
        })}
      </Group>
    </Sheet>
  );
}

function CaveMenu({
  open,
  onOpenChange,
  view,
  meId,
  byUser,
  nameOf,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  view: View;
  meId: Id<"users">;
  byUser: Map<Id<"users">, Crew[number]>;
  nameOf: (id: Id<"users">) => string;
}) {
  const quit = useMutation(api.cungeon.quit);
  const mode = view.run.mode;
  const on = view.run.state === "on";
  const me = view.players.find((p) => p.userId === meId)!;
  const ranked = [...view.players]
    .filter((p) => !view.run.startedAt || p.at >= view.run.startedAt || p.userId === meId)
    .sort((a, b) => scoreOf(b, mode) - scoreOf(a, mode));
  const passives = [
    ...me.items,
    ...(me.luck ? ["luck" as const] : []),
    ...(me.greed ? ["greed" as const] : []),
    ...(me.edge ? ["edge" as const] : []),
  ];
  return (
    <Drawer open={open} onOpenChange={onOpenChange} direction="right">
      <DrawerContent className="w-[86%] max-w-sm overflow-hidden" aria-describedby={undefined}>
        <div className="flex h-full flex-col gap-6 overflow-y-auto overscroll-contain pl-4 pr-[max(1rem,var(--safe-right))] pb-[calc(var(--safe-bottom)+20px)] pt-[calc(var(--safe-top)+34px)]">
          <DrawerHeader className="px-1 pb-0 text-left">
            <DrawerTitle className="font-display text-title">Cungeon Drawler</DrawerTitle>
          </DrawerHeader>
          {view.run.state !== "camp" && (
            <section aria-label="Run">
              <SectionTitle className="pb-2">
                {MODES[mode].name} · floor {view.floor.depth}
                {view.run.floors ? ` of ${view.run.floors}` : ""}
              </SectionTitle>
              {view.run.mod && (
                <p className="px-1 pb-2 text-callout">
                  <span className="font-semibold">{MODS[view.run.mod].name}</span>: {MODS[view.run.mod].does.toLowerCase()}
                </p>
              )}
              <Group className="bg-muted/50">
                {ranked.map((p) => {
                  const person = byUser.get(p.userId);
                  return (
                    <div key={p.userId} className="flex min-h-14 items-center gap-3 px-3 py-2" data-haul={p.userId}>
                      <PlayerAvatar player={person} name={person?.name ?? "Player"} size={36} />
                      <div className="min-w-0 flex-1">
                        <p className={cn("truncate text-callout font-semibold", p.userId === meId && "text-primary")}>
                          {person?.name ?? "Player"}
                        </p>
                        <p className="text-footnote text-muted-foreground">
                          {p.down ? "Down · " : p.below ? "At the stairs · " : ""}
                          {p.hp}/{p.maxHp} HP · {diceText(p.dice)} · {p.kills} {p.kills === 1 ? "kill" : "kills"}
                        </p>
                      </div>
                      <span className="font-display text-heading tabular-nums">{scoreOf(p, mode)}</span>
                    </div>
                  );
                })}
              </Group>
            </section>
          )}
          <section aria-label="Your kit">
            <SectionTitle className="pb-2">Your kit</SectionTitle>
            <Group className="bg-muted/50">
              <div className="flex min-h-11 items-center justify-between px-3 py-2 text-callout">
                <span>Dice</span>
                <span className="font-display tabular-nums">{diceText(me.dice)}</span>
              </div>
              {passives.map((i, k) => (
                <div key={`${i}-${k}`} className="flex min-h-11 flex-col justify-center px-3 py-2">
                  <span className="text-callout font-semibold">
                    {ITEMS[i].name}
                    {i === "luck" && me.luck > 1 ? ` ×${me.luck}` : ""}
                    {i === "greed" && me.greed > 1 ? ` ×${me.greed}` : ""}
                    {i === "edge" && me.edge > 1 ? ` ×${me.edge}` : ""}
                  </span>
                  <span className="text-footnote text-muted-foreground">{ITEMS[i].does}</span>
                </div>
              ))}
              {me.bag.map((i, k) => (
                <div key={`bag-${i}-${k}`} className="flex min-h-11 items-center gap-2 px-3 py-2 text-callout">
                  <BackpackIcon weight="fill" className="text-muted-foreground" />
                  {ITEMS[i].name}
                </div>
              ))}
            </Group>
          </section>
          {view.runs.length > 0 && (
            <section aria-label="Past runs">
              <SectionTitle className="pb-2">Past runs</SectionTitle>
              <Group className="bg-muted/50">
                {view.runs.map((r) => (
                  <div key={r.id} className="flex min-h-11 items-center justify-between gap-3 px-3 py-2 text-callout" data-past-run={r.id}>
                    <span className="flex items-center gap-2">
                      {MODE_ICON[r.mode]}
                      {MODES[r.mode].name}
                    </span>
                    <span className="truncate text-footnote text-muted-foreground">
                      {r.mode === "versus"
                        ? r.winner
                          ? `${nameOf(r.winner)} won`
                          : "No winner"
                        : r.won
                          ? "Beat the wyrm"
                          : `Fell on floor ${r.depth}`}
                    </span>
                  </div>
                ))}
              </Group>
            </section>
          )}
          <Rules rules={CUNGEON_RULES} defaultOpen={false} />
          {on && (
            <div className="mt-auto">
              <ConfirmButton
                trigger={
                  <Button variant="secondary" className="h-14 w-full rounded-lg">
                    End the run
                  </Button>
                }
                title="End this run for everyone?"
                detail="Everyone goes back to camp and the run counts as finished where it is."
                keep="Keep going"
                confirm="End the run"
                onConfirm={() => quit({ n: view.floor.n }).then(() => onOpenChange(false))}
              />
            </div>
          )}
        </div>
      </DrawerContent>
    </Drawer>
  );
}
