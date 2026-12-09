import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { AnimatePresence, motion } from "motion/react";
import { toast } from "sonner";
import { ArrowLeftIcon, CoinsIcon, CrosshairIcon, DiceFiveIcon, HeartIcon, ListIcon, PersonSimpleRunIcon } from "@phosphor-icons/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { BOONS, ENEMIES, aimFor, buildFloor, type Boon, type Spot } from "../../../convex/cungeon/engine";
import { useGoBack } from "@/components/AppHeader";
import { usePending } from "@/components/AsyncButton";
import { ConfirmButton } from "@/components/ConfirmButton";
import { FloatButton, FloatingTopBar, FloatPill, FullscreenStage } from "@/components/game/floating";
import { Group, SectionTitle } from "@/components/parts";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { Rules } from "@/components/Rules";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { errorText } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { sfx } from "@/sound";
import { SEAT_COLORS } from "../palette";
import { STYLES, THINGS, type StyleKey } from "./palette";
import { CUNGEON_RULES } from "./rules";
import { CungeonScene, type Burst } from "./scene";

type View = NonNullable<FunctionReturnType<typeof api.cungeon.view>>;
type Event = View["events"][number];
type Floater = { id: number; text: string; x: number; y: number; h: number; tone: "hurt" | "gold" | "plain" };

const STYLE_ORDER: StyleKey[] = ["jungle", "sunlit", "crystal"];
const SEATS = ["blue", "red", "yellow", "green", "purple", "orange", "teal", "pink"];
const FLOAT_MS = 1300;
const TICKER_MS = 5000;

const styleFor = (n: number) => STYLES[STYLE_ORDER[(n - 1) % STYLE_ORDER.length]];
const sum = (xs: readonly number[] | null) => (xs ?? []).reduce((a, b) => a + b, 0);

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
    enter({}).catch((e: unknown) => toast.error(errorText(e)));
  }, [enter]);

  const mine = view?.players.find((p) => p.userId === me?._id);
  if (!view || !me || !mine) return <FullscreenStage aria-busy="true" />;
  return <Cave key={view.floor.seed} view={view} meId={me._id} crew={crew ?? []} />;
}

type Crew = FunctionReturnType<typeof api.profiles.crew>;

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
  const [floaters, setFloaters] = useState<Floater[]>([]);
  const [ticker, setTicker] = useState<{ text: string; key: string } | null>(null);
  const floor = useMemo(() => buildFloor(view.floor.seed), [view.floor.seed]);
  const style = styleFor(view.floor.n);
  const me = view.players.find((p) => p.userId === meId)!;
  const latest = useRef({ me, view });
  latest.current = { me, view };
  const byUser = useMemo(() => new Map(crew.map((c) => [c._id, c])), [crew]);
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
      if (now.fighting || now.offer.length) return null;
      const aim = aimFor(floor, now, { x, y }, [...v.chests, floor.fire], v.enemies);
      if (!aim) {
        sfx("invalid");
        return null;
      }
      sfx("tick");
      move(aim).catch((e: unknown) => {
        sfx("invalid");
        toast.error(errorText(e));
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
      if (e.kind === "roll") {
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
      if (e.kind === "escape") {
        float(`Banked ${e.amount}`, e.x, e.y, "gold", 1.8);
        if (mineEvent) sfx("win");
      }
      if (e.kind === "flee") float(`Rolled ${sum(e.mine)}`, who.x, who.y, "plain", 1.9);
      if (e.kind === "boon" && mineEvent) sfx("bingo");
    }
  }, [view.events, meId, float]);

  useEffect(() => {
    if (!ticker) return;
    const t = window.setTimeout(() => setTicker(null), TICKER_MS);
    return () => window.clearTimeout(t);
  }, [ticker]);

  useEffect(() => {
    const hook = {
      moveTo: (x: number, y: number) => walkTo(x, y),
      floor: () => ({ seed: view.floor.seed, n: view.floor.n }),
      enemies: () => latest.current.view.enemies,
    };
    (window as unknown as { __cungeon?: typeof hook }).__cungeon = hook;
    return () => void delete (window as unknown as { __cungeon?: typeof hook }).__cungeon;
  }, [walkTo, view.floor.seed, view.floor.n]);

  const foe = me.fighting ? view.enemies.find((e) => e.id === me.fighting) : undefined;
  const myLastRoll = view.events.find((e) => e.kind === "roll" && e.userId === meId)?.id ?? "";
  const lastRound = foe ? view.events.find((e) => e.kind === "roll" && e.userId === meId && e.x === foe.x && e.y === foe.y) : undefined;

  return (
    <FullscreenStage
      ref={stageRef}
      className="touch-none select-none"
      data-cungeon
      data-floor={view.floor.n}
      data-gl={glFailed ? "off" : "on"}
      data-booted={booted || glFailed ? "yes" : "no"}
      data-fighting={foe ? "yes" : "no"}
      data-last-roll={myLastRoll}
      data-hp={me.hp}
      data-gold={me.gold}
      data-x={me.x}
      data-y={me.y}
      style={{ background: style.void }}
    >
      <canvas ref={canvasRef} aria-label={`${style.name} cave, floor ${view.floor.n}`} className="absolute left-0 top-0 block" />
      {glFailed && (
        <div className="absolute inset-0 grid place-items-center px-8 text-center text-body text-muted-foreground">
          This phone can't draw the cave.
        </div>
      )}
      <div ref={overlayRef} className="pointer-events-none absolute inset-0 overflow-hidden">
        {view.players.map((p) => {
          const person = byUser.get(p.userId);
          return (
            <div
              key={p.userId}
              data-follow={`p:${p.userId}`}
              className="absolute left-0 top-0 pb-1"
              data-player={p.userId}
              data-at={`${p.x},${p.y}`}
            >
              <PlayerAvatar player={person} name={person?.name ?? "Player"} size={p.userId === meId ? 26 : 22} seat={seatOf(p.userId)} />
            </div>
          );
        })}
        {view.enemies.map((e) => (
          <div key={e.id} data-follow={`e:${e.id}`} className="absolute left-0 top-0 pb-1">
            <HpBar hp={e.hp} max={ENEMIES[e.kind].hp} />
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
          <h1 className="truncate font-display text-callout font-semibold">Floor {view.floor.n}</h1>
          <Stats me={me} />
        </FloatPill>
        <FloatButton aria-label="Menu" onClick={() => setMenu(true)}>
          <ListIcon size={22} weight="bold" />
        </FloatButton>
      </FloatingTopBar>

      <div
        className="pointer-events-none absolute inset-x-0 top-[calc(var(--safe-top)+92px)] z-10 flex justify-center px-4"
        aria-live="polite"
      >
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
        <div className="flex justify-end">
          <FloatButton aria-label="Find me" className="pointer-events-auto" onClick={() => sceneRef.current?.recenter()}>
            <CrosshairIcon size={22} weight="bold" />
          </FloatButton>
        </div>
        {foe && <Fight foe={foe} hp={me.hp} maxHp={me.maxHp} dice={me.dice} round={lastRound} />}
        {!foe && me.offer.length > 0 && <BoonPick offer={me.offer} />}
      </div>

      <CaveMenu open={menu} onOpenChange={setMenu} view={view} meId={meId} byUser={byUser} />
    </FullscreenStage>
  );
}

function Stats({ me }: { me: View["players"][number] }) {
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

function HpBar({ hp, max }: { hp: number; max: number }) {
  return (
    <div className="h-1.5 w-8 overflow-hidden rounded-full bg-background/80" role="img" aria-label={`${hp} of ${max} health`}>
      <div className="h-full bg-destructive" style={{ width: `${(100 * hp) / max}%` }} />
    </div>
  );
}

function Faces({ faces, tone }: { faces: number[]; tone: "mine" | "theirs" }) {
  return (
    <span className="flex gap-1">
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

function Fight({
  foe,
  hp,
  maxHp,
  dice,
  round,
}: {
  foe: View["enemies"][number];
  hp: number;
  maxHp: number;
  dice: number[];
  round: Event | undefined;
}) {
  const fight = useMutation(api.cungeon.fight);
  const run = useMutation(api.cungeon.run);
  const [pending, act] = usePending();
  const kind = ENEMIES[foe.kind];
  return (
    <section
      aria-label={`Fighting a ${kind.name.toLowerCase()}`}
      className="pointer-events-auto flex flex-col gap-3 rounded-lg bg-card/95 p-3 shadow-lg backdrop-blur-md"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-heading">{kind.name}</h2>
          <p className="text-footnote text-muted-foreground">
            {kind.dice.map((d) => `d${d}`).join(" + ")} · {foe.hp}/{kind.hp} HP
          </p>
        </div>
        <div className="text-right text-footnote text-muted-foreground">
          <p>{dice.map((d) => `d${d}`).join(" + ")}</p>
          <p>
            {hp}/{maxHp} HP
          </p>
        </div>
      </div>
      <div className="flex min-h-8 items-center justify-between gap-2" data-round={round?.id ?? ""}>
        {round?.mine && round.theirs ? (
          <>
            <Faces key={`m${round.id}`} faces={round.mine} tone="mine" />
            <span className="font-display text-callout text-muted-foreground">
              {sum(round.mine)} vs {sum(round.theirs)}
            </span>
            <Faces key={`t${round.id}`} faces={round.theirs} tone="theirs" />
          </>
        ) : null}
      </div>
      <div className="grid grid-cols-[1fr_2fr] gap-2">
        <Button variant="secondary" size="xl" disabled={pending} onClick={() => act(() => run({}))}>
          <PersonSimpleRunIcon weight="bold" /> Run
        </Button>
        <Button size="xl" pending={pending} onClick={() => act(() => fight({}))}>
          <DiceFiveIcon weight="fill" /> Roll
        </Button>
      </div>
    </section>
  );
}

function BoonPick({ offer }: { offer: Boon[] }) {
  const pick = useMutation(api.cungeon.pick);
  const [pending, act] = usePending();
  return (
    <section
      aria-label="Pick a boon"
      className="pointer-events-auto flex flex-col gap-2 rounded-lg bg-card/95 p-3 shadow-lg backdrop-blur-md"
    >
      <h2 className="px-1 font-display text-heading">Pick a boon</h2>
      {offer.map((b) => (
        <Button
          key={b}
          variant="secondary"
          size="option"
          disabled={pending}
          onClick={() => act(() => pick({ boon: b }))}
          className="h-auto min-h-14 flex-col items-start gap-0 px-4 py-2 text-left"
        >
          <span className="font-display text-body font-semibold">{BOONS[b].name}</span>
          <span className="text-footnote text-muted-foreground">{BOONS[b].does}</span>
        </Button>
      ))}
    </section>
  );
}

function CaveMenu({
  open,
  onOpenChange,
  view,
  meId,
  byUser,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  view: View;
  meId: Id<"users">;
  byUser: Map<Id<"users">, Crew[number]>;
}) {
  const newFloor = useMutation(api.cungeon.newFloor);
  const ranked = [...view.players].sort((a, b) => b.banked + b.gold - (a.banked + a.gold));
  return (
    <Drawer open={open} onOpenChange={onOpenChange} direction="right">
      <DrawerContent className="w-[86%] max-w-sm overflow-hidden" aria-describedby={undefined}>
        <div className="flex h-full flex-col overflow-y-auto overscroll-contain pl-4 pr-[max(1rem,var(--safe-right))] pb-[calc(var(--safe-bottom)+20px)] pt-[calc(var(--safe-top)+34px)]">
          <DrawerHeader className="px-1 pb-3 text-left">
            <DrawerTitle className="font-display text-title">Cungeon Drawler</DrawerTitle>
          </DrawerHeader>
          <section aria-label="Hauls">
            <SectionTitle className="pb-2">Hauls</SectionTitle>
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
                        Carrying {p.gold} · best {p.best}
                      </p>
                    </div>
                    <span className="font-display text-heading tabular-nums">{p.banked}</span>
                  </div>
                );
              })}
            </Group>
          </section>
          <div className="pt-6">
            <Rules rules={CUNGEON_RULES} defaultOpen={false} />
          </div>
          <div className="mt-auto pt-8">
            <ConfirmButton
              trigger={
                <Button variant="secondary" className="h-14 w-full rounded-lg">
                  New cave
                </Button>
              }
              title="Open a fresh cave?"
              detail="Everyone goes back to camp in a new cave. Gold people carry and their dice stay."
              keep="Stay here"
              confirm="New cave"
              tone="default"
              onConfirm={() => newFloor({ n: view.floor.n }).then(() => onOpenChange(false))}
            />
          </div>
        </div>
      </DrawerContent>
    </Drawer>
  );
}
