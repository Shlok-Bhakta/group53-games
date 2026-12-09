import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery } from "convex/react";
import { AnimatePresence, motion, useAnimationControls } from "motion/react";
import { toast } from "sonner";
import {
  AlarmIcon,
  ArrowFatLinesUpIcon,
  CheckIcon,
  CodeIcon,
  CoffeeIcon,
  CrosshairIcon,
  GearSixIcon,
  KeyboardIcon,
  LockSimpleIcon,
  MoonIcon,
  RocketLaunchIcon,
  TrendUpIcon,
} from "@phosphor-icons/react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import type { MatchView } from "../../../convex/matches";
import {
  GENS,
  NIGHT_MIN,
  PERKS,
  REWRITE_MIN,
  SPRINT_MIN,
  bestOffer,
  canRewrite,
  lastSprint,
  minutesFor,
  nightCost,
  offers,
  opsOpen,
  rateOf,
  rustAt,
  tapPower,
  upgradeOf,
  waitingOn,
  watched,
  type Action,
  type CrunchState,
  type Desk,
  type Offer,
  type Watched,
} from "../../../convex/crunch/engine";
import { clock, opLine, short } from "../../../convex/crunch/text";
import { ConfirmButton } from "@/components/ConfirmButton";
import { DockNote, GameFrame, InMenu } from "@/components/game/GameFrame";
import { usePhoneLandscape } from "@/components/game/landscape";
import { ResignButton, Result } from "@/components/match";
import { SectionTitle } from "@/components/parts";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { seatColor } from "@/games/seats";
import { listNames } from "@/lib/text";
import { cn } from "@/lib/utils";
import { sfx } from "@/sound";
import { Tiles } from "@/Tiles";
import { boostOf, perkBrief } from "./brief";
import { OpsSheet } from "./OpsSheet";
import { Count, DayBar, Drops, Fact, GenIcon, KeyCap, Mins, OpIcon, PerkIcon, Tile } from "./parts";
import { useDesk } from "./useDesk";

const RUN_TICK_MS = 100;
const RUN_STEP_MIN = 4;
const DEV_TAPS = 7;
const HIRES_AHEAD = 2;
const DOCK_HEIGHT = "h-[60px]";
const SHAKE = [0, -9, 8, -6, 5, -2, 0];
const SCROLLER =
  "-mx-1 flex min-h-[180px] flex-1 flex-col overflow-y-auto overscroll-contain px-1 pb-1 contain-size phone-landscape:min-h-0 phone-landscape:flex-none phone-landscape:overflow-visible phone-landscape:[contain:none]";

const MILESTONES: [number, string][] = [
  [404, "404 lines. Found them."],
  [1337, "1337."],
  [65_536, "One more than fits in a uint16."],
  [1_000_000, "A million lines. Nobody has read any of them."],
  [2_147_483_648, "Signed 32-bit overflow. Good thing these are floats."],
];

const STATUS_TEXT = { out: "out", shipped: "shipped", working: "at it", idle: "not started" } as const;

type Go = (actions: Action[], sound?: Parameters<typeof sfx>[0]) => boolean;
type View = NonNullable<ReturnType<typeof useBoard>>;
const useBoard = (id: Id<"matches">) => useQuery(api.crunch.board, { id });

const cap = (t: string) => t[0].toUpperCase() + t.slice(1);
const due = (at: number) => new Intl.DateTimeFormat(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" }).format(at);

export default function CrunchGame({ match, meId }: { match: MatchView; meId: Id<"users"> | undefined }) {
  const state = match.state as CrunchState;
  const view = useBoard(match._id);
  const seat = match.players.findIndex((p) => p.userId === meId);
  const landscape = usePhoneLandscape();
  const server = view && view.sprint === state.sprint ? view.desk : null;
  const { desk, run, unsent } = useDesk(match._id, state, seat, server);
  const [ops, setOps] = useState(false);
  const [player, setPlayer] = useState<number | null>(null);
  const [runAt, setRunAt] = useState<number | null>(null);
  const [launches, setLaunches] = useState(0);
  const [spent, setSpent] = useState({ n: 0, cost: 0 });
  const shake = useAnimationControls();
  const finished = match.status === "finished";
  const me = seat >= 0 ? state.players[seat] : null;
  const playing = match.status === "active" && !!desk && !!me && !me.out && !desk.done;
  const name = (i: number) => (i === seat ? "you" : (match.players[i]?.name ?? "someone"));
  useLive(match, state, seat, () => void shake.start({ x: SHAKE, transition: { duration: 0.45 } }));
  useMilestones(playing ? desk.shipped : null);

  const go: Go = (actions, sound) => {
    const no = run(actions);
    if (no) {
      sfx("invalid");
      toast.error(no, { id: "crunch" });
      return false;
    }
    if (sound) sfx(sound);
    return true;
  };

  const stop = useCallback(() => setRunAt(null), []);
  const going = runAt === state.sprint && playing && desk.left > 0;
  if (runAt !== null && !going) setRunAt(null);
  const tick = useRef(() => {});
  tick.current = () => {
    if (!playing || desk.left <= 0) return stop();
    const step = Math.min(RUN_STEP_MIN, desk.left);
    run([{ t: "run", min: step }]);
    if (step >= desk.left) stop();
  };
  const linesOf = (i: number) => {
    const live = state.over ? null : i === seat ? desk : (view?.others[i] ?? null);
    return state.players[i].score + (live?.made ?? 0);
  };
  useEffect(() => {
    if (!going) return;
    const timer = setInterval(() => tick.current(), RUN_TICK_MS);
    const hidden = () => document.hidden && setRunAt(null);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [going]);

  const shop = playing ? (
    <Shop
      state={state}
      desk={desk}
      seat={seat}
      go={go}
      name={name}
      onPause={stop}
      onSpend={(cost) => setSpent((was) => ({ n: was.n + 1, cost }))}
    />
  ) : null;
  let dock;
  if (finished) dock = <Result match={match} meId={meId} />;
  else if (playing)
    dock = (
      <Rail
        state={state}
        desk={desk}
        onPause={stop}
        onOps={() => {
          stop();
          setOps(true);
        }}
        onShip={() => {
          if (go([{ t: "ship" }], "land")) setLaunches((n) => n + 1);
        }}
      />
    );
  else if (!me) dock = <DockNote className={DOCK_HEIGHT}>Watching</DockNote>;
  else if (me.out) dock = <DockNote className={DOCK_HEIGHT}>You&rsquo;re out of this one</DockNote>;
  else dock = <Waiting match={match} state={state} seat={seat} />;

  return (
    <GameFrame tight aside={landscape && shop ? shop : undefined} dock={dock}>
      <motion.div
        animate={shake}
        className="relative flex min-h-0 w-full flex-1 flex-col gap-1.5"
        aria-busy={view === undefined || undefined}
        data-crunch
        data-sprint={state.sprint}
        data-left={desk?.left}
        data-bank={desk ? Math.floor(desk.bank) : undefined}
        data-shipped={desk ? Math.floor(desk.shipped) : undefined}
        data-done={desk?.done || undefined}
        data-unsent={unsent}
        data-running={going || undefined}
      >
        <Players
          match={match}
          state={state}
          seat={seat}
          view={view}
          linesOf={linesOf}
          onPlayer={(i) => {
            stop();
            setPlayer(i);
          }}
        />
        <SprintLine state={state} finished={finished} />
        {finished && seat >= 0 && <Report state={state} seat={seat} name={name} />}
        {playing ? (
          <>
            <Hero desk={desk} go={go} spent={spent} />
            <DayBar
              key={state.sprint}
              left={desk.left}
              full={Math.max(SPRINT_MIN, desk.left)}
              running={going}
              step={RUN_STEP_MIN}
              onRun={() => setRunAt(going ? null : state.sprint)}
            >
              <Status desk={desk} />
            </DayBar>
            {!landscape && shop}
          </>
        ) : (
          !finished && <Watch match={match} state={state} seat={seat} view={view} desk={desk} />
        )}
        <AnimatePresence>
          {launches > 0 && (
            <motion.span
              key={launches}
              aria-hidden="true"
              className="pointer-events-none absolute right-1/4 bottom-0 z-10 text-primary"
              initial={{ y: 40, x: 0, opacity: 1, scale: 1 }}
              animate={{ y: -520, x: 60, opacity: [1, 1, 0], scale: 1.8 }}
              transition={{ duration: 0.75, ease: [0.55, 0, 0.9, 0.5] }}
              onAnimationComplete={() => setLaunches(0)}
            >
              <RocketLaunchIcon size={48} weight="fill" />
            </motion.span>
          )}
        </AnimatePresence>
      </motion.div>
      {playing && (
        <OpsSheet open={ops} onClose={() => setOps(false)} match={match} state={state} seat={seat} desk={desk} linesOf={linesOf} go={go} />
      )}
      <InMenu>
        <WhileOpen then={stop} />
        <Log match={match} state={state} name={name} />
      </InMenu>
      <PlayerSheet
        seat={player}
        onClose={() => setPlayer(null)}
        match={match}
        state={state}
        me={seat}
        view={view}
        desk={desk}
        linesOf={linesOf}
      />
    </GameFrame>
  );
}

function WhileOpen({ then }: { then: () => void }) {
  useEffect(then, [then]);
  return null;
}

function useLive(match: MatchView, state: CrunchState, seat: number, onHit: () => void) {
  const prev = useRef(state);
  const hit = useRef(onHit);
  hit.current = onHit;
  useEffect(() => {
    const was = prev.current;
    prev.current = state;
    if (was === state) return;
    if (state.sprint !== was.sprint) {
      const hurt = state.history.at(-1)?.ops.some((o) => o.target === seat && !o.blocked);
      sfx(hurt ? "slam" : "turn", { live: true });
      if (hurt) hit.current();
      return;
    }
    state.players.forEach((p, i) => {
      if (i !== seat && p.done && !was.players[i]?.done) sfx("knock", { live: true });
    });
  }, [state, seat]);
  const wasOver = useRef(match.status === "finished");
  useEffect(() => {
    if (match.status !== "finished" || wasOver.current) return;
    wasOver.current = true;
    if (seat >= 0) sfx(match.result?.winners.includes(match.players[seat].userId) ? "win" : "lose");
  }, [match.status, match.result, match.players, seat]);
}

function useMilestones(shipped: number | null) {
  const last = useRef(shipped);
  useEffect(() => {
    const was = last.current;
    last.current = shipped;
    if (was === null || shipped === null) return;
    const passed = MILESTONES.filter(([at]) => was < at && shipped >= at).at(-1);
    if (passed) toast(passed[1], { id: "crunch-milestone" });
  }, [shipped]);
}

function Players({
  match,
  state,
  seat,
  view,
  linesOf,
  onPlayer,
}: {
  match: MatchView;
  state: CrunchState;
  seat: number;
  view: View | null | undefined;
  linesOf: (seat: number) => number;
  onPlayer: (seat: number) => void;
}) {
  const order = state.players.map((_, i) => i).sort((a, b) => linesOf(b) - linesOf(a) || a - b);
  return (
    <div className="-mx-3 flex shrink-0 justify-center gap-1 overflow-x-auto px-3 py-1" aria-label="Players">
      {order.map((i) => {
        const p = state.players[i];
        const pl = match.players[i];
        const mine = i === seat;
        const status = p.out ? "out" : p.done ? "shipped" : view?.started[i] ? "working" : "idle";
        const lines = linesOf(i);
        return (
          <motion.div key={i} layout="position" className="min-w-11 max-w-20 flex-1 basis-0">
            <Button
              variant="bare"
              size="choice"
              data-seat={i}
              data-score={p.score}
              data-status={status}
              data-shipped={p.done || undefined}
              onClick={() => onPlayer(i)}
              aria-label={`${mine ? "You" : pl.name}: ${short(lines)} lines, ${STATUS_TEXT[status]}`}
              className={cn("w-full items-center gap-0.5 rounded-lg py-1", mine && "bg-primary/10", p.out && "opacity-45")}
            >
              <span className="relative">
                <PlayerAvatar player={pl} size={36} seat={seatColor(pl, p.out)} />
                {(status === "shipped" || status === "working") && (
                  <span
                    className={cn(
                      "absolute -right-1.5 -bottom-1 grid size-[18px] place-items-center rounded-full bg-card",
                      status === "shipped" ? "text-[var(--tile-green)]" : "text-primary",
                    )}
                  >
                    {status === "shipped" ? (
                      <CheckIcon size={12} weight="bold" aria-hidden="true" />
                    ) : (
                      <CodeIcon size={12} weight="bold" aria-hidden="true" />
                    )}
                  </span>
                )}
              </span>
              <Count value={lines} className={cn("font-display text-caption", mine ? "text-foreground" : "text-muted-foreground")} />
            </Button>
          </motion.div>
        );
      })}
    </div>
  );
}

function SprintLine({ state, finished }: { state: CrunchState; finished: boolean }) {
  return (
    <p className="flex shrink-0 items-center gap-2 px-1 text-footnote text-muted-foreground tabular-nums">
      <span className="font-semibold text-foreground" data-round={state.sprint}>
        {finished ? `${state.history.length} sprints shipped` : `Sprint ${state.sprint + 1}/${state.rules.sprints}`}
      </span>
      {!finished && lastSprint(state) && <span className="text-[var(--tile-hit)]">Last one</span>}
      {!finished && !!state.deadline && (
        <span className="ml-auto flex items-center gap-1" role="img" aria-label={`Sprint closes ${due(state.deadline)}`}>
          <AlarmIcon weight="fill" aria-hidden="true" />
          {due(state.deadline)}
        </span>
      )}
    </p>
  );
}

function Hero({ desk, go, spent }: { desk: Desk; go: Go; spent: { n: number; cost: number } }) {
  const taps = useRef(0);
  const bump = useAnimationControls();
  const faster = useAnimationControls();
  const rate = rateOf(desk);
  const lastRate = useRef(rate);
  useEffect(() => {
    const was = lastRate.current;
    lastRate.current = rate;
    if (rate > was) void faster.start({ scale: [1.18, 1], transition: { duration: 0.25 } });
  }, [rate, faster]);
  return (
    <div className="flex shrink-0 items-center gap-3 px-1">
      <div className="relative flex min-w-0 flex-1 flex-col gap-1">
        <Button
          variant="bare"
          size="chip"
          className="items-baseline gap-2 self-start"
          aria-label={`${short(desk.bank)} lines to spend`}
          onClick={() => {
            taps.current++;
            if (taps.current === DEV_TAPS) toast("You are now a developer.", { id: "crunch-dev" });
          }}
        >
          <motion.span animate={bump} className="inline-block origin-left">
            <Count value={desk.bank} className="font-display text-title-lg leading-none" />
          </motion.span>
          <span className="text-footnote font-normal text-muted-foreground">lines to spend</span>
        </Button>
        <Drops n={spent.n} text={`−${short(spent.cost)}`} className="top-9 left-2" />
        <motion.p
          animate={faster}
          className="flex origin-left items-center gap-1 self-start text-callout text-[var(--tile-green)] tabular-nums"
          data-rate={rate}
        >
          <TrendUpIcon weight="bold" aria-hidden="true" />
          <span>
            <Count value={rate} prefix="+" />
            /min
          </span>
        </motion.p>
      </div>
      <KeyCap
        coffee={desk.coffee}
        power={tapPower(desk)}
        disabled={desk.coffee <= 0}
        onTap={() => {
          if (!go([{ t: "tap", n: 1 }], "pick")) return false;
          void bump.start({ scale: [1.08, 1], transition: { duration: 0.18 } });
          return true;
        }}
      />
    </div>
  );
}

function Status({ desk }: { desk: Desk }) {
  return (
    <>
      {desk.perk && (
        <Fact label={PERKS[desk.perk].name} icon={<PerkIcon perk={desk.perk} size={14} />}>
          {perkBrief(desk.perk, desk)}
        </Fact>
      )}
      {desk.ops.map((o, i) => (
        <Fact key={i} label={`Lined up, ${clock(o.cost)}`} icon={<OpIcon op={o.op} size={14} />} />
      ))}
      {desk.slow > 0 && (
        <Fact label="Merge conflict" tone="hit" icon={<OpIcon op="conflict" size={14} />}>{`−${Math.round(desk.slow * 100)}%`}</Fact>
      )}
      {desk.rust > 1 && (
        <Fact label="Rewritten in Rust" tone="good" icon={<GearSixIcon size={14} weight="fill" aria-hidden="true" />}>
          <span data-rust={desk.rust}>{`×${desk.rust.toFixed(2)}`}</span>
        </Fact>
      )}
    </>
  );
}

function Shop({
  state,
  desk,
  seat,
  go,
  name,
  onPause,
  onSpend,
}: {
  state: CrunchState;
  desk: Desk;
  seat: number;
  go: Go;
  name: (seat: number) => string;
  onPause: () => void;
  onSpend: (cost: number) => void;
}) {
  const all = offers(desk);
  const best = bestOffer(state, desk);
  const inReach = all.slice(0, GENS.length).reduce((hi, o, g) => (o.owned || minutesFor(desk, o.cost) <= desk.left ? g : hi), -1);
  const hires = all.slice(0, Math.min(GENS.length, inReach + 1 + HIRES_AHEAD));
  const kinds = new Set<string>();
  const ups = all
    .slice(GENS.length)
    .sort((a, b) => a.cost - b.cost)
    .flatMap((offer) => {
      const up = upgradeOf(offer.key);
      const kind = !up ? "" : up.gen !== undefined ? `gen${up.gen}` : up.tap ? "tap" : up.coffee ? "coffee" : "all";
      if (!up || kinds.has(kind)) return [];
      kinds.add(kind);
      return [{ offer, up }];
    });
  const buy = (o: Offer) => {
    const wait = minutesFor(desk, o.cost);
    if (!go(wait > 0 ? [{ t: "run", min: wait }, o.action] : [o.action], "chips")) return;
    onSpend(o.cost);
  };
  if (!desk.perk)
    return (
      <div className={cn(SCROLLER, "gap-2")} role="group" aria-label="Pick a perk">
        <Report key={state.sprint} state={state} seat={seat} name={name} />
        <SectionTitle>Pick a perk</SectionTitle>
        <div className="grid shrink-0 grid-cols-3 gap-1.5">
          {state.perks.map((perk, k) => (
            <motion.div
              key={perk}
              initial={{ opacity: 0, y: 24, rotate: (k - 1) * 5 }}
              animate={{ opacity: 1, y: 0, rotate: 0 }}
              transition={{ type: "spring", bounce: 0.3, duration: 0.5, delay: k * 0.07 }}
            >
              <Button
                variant="secondary"
                size="choice"
                data-perk={perk}
                aria-label={`${PERKS[perk].name}: ${PERKS[perk].text}`}
                onClick={() => go([{ t: "perk", perk }], "play")}
                className="h-32 w-full items-center justify-start gap-1.5 px-1.5 py-2.5 whitespace-normal"
              >
                <span className="grid size-11 shrink-0 place-items-center rounded-full bg-primary/15 text-primary">
                  <PerkIcon perk={perk} size={24} />
                </span>
                <span className="text-center text-callout leading-tight font-semibold">{PERKS[perk].name}</span>
                <span className="text-center text-caption font-normal text-muted-foreground">{perkBrief(perk, desk)}</span>
              </Button>
            </motion.div>
          ))}
        </div>
      </div>
    );
  const night = nightCost(desk);
  const rust = rustAt(state.sprint);
  return (
    <div className={cn(SCROLLER, "gap-2")} data-shop>
      <div role="group" aria-label="Hire" className="grid shrink-0 grid-cols-4 gap-1.5 phone-landscape:grid-cols-3">
        {hires.map((o, g) => (
          <OfferTile
            key={o.key}
            offer={o}
            desk={desk}
            best={best?.key === o.key}
            icon={<GenIcon gen={g} size={26} />}
            name={o.name}
            badge={o.owned ? `×${o.owned}` : undefined}
            bump={o.owned}
            onBuy={() => buy(o)}
          />
        ))}
      </div>
      <div role="group" aria-label="Boosts" className="grid shrink-0 grid-cols-4 gap-1.5 phone-landscape:grid-cols-3">
        {desk.rewrites === 0 && (
          <ConfirmButton
            key={state.sprint}
            tone="default"
            title="Rewrite it in Rust?"
            detail={`${clock(REWRITE_MIN)} of this sprint go to the rewrite and write nothing. After that everything you own writes ×${rust.toFixed(2)} for the rest of the game. You get one rewrite, and it would be ×${rustAt(state.sprint + 1).toFixed(2)} next sprint.`}
            keep="Not yet"
            confirm="cargo build --release"
            onConfirm={() => {
              if (go([{ t: "rewrite" }], "bingo")) toast("Blazingly fast.", { id: "crunch-rust" });
            }}
            trigger={
              <Tile
                icon={<GearSixIcon size={24} weight="fill" aria-hidden="true" />}
                name="Rust"
                badge={`×${rust.toFixed(2)}`}
                boost
                price={<Mins min={REWRITE_MIN} />}
                reach={canRewrite(desk) ? "wait" : "far"}
                data-offer="rewrite"
                aria-label={`Rewrite it in Rust, ${REWRITE_MIN} minutes`}
                onClick={onPause}
              />
            }
          />
        )}
        <Tile
          icon={<MoonIcon size={24} weight="fill" aria-hidden="true" />}
          name="All-Nighter"
          badge={`+${NIGHT_MIN}m`}
          boost
          price={short(night)}
          reach={night <= desk.bank ? "now" : "far"}
          bump={desk.nights ?? 0}
          data-offer="night"
          aria-label={`All-Nighter: ${NIGHT_MIN} more minutes for ${short(night)} lines`}
          onClick={() => {
            if (go([{ t: "night" }], "chips")) onSpend(night);
          }}
        />
        {ups.map(({ offer, up }) => (
          <OfferTile
            key={offer.key}
            offer={offer}
            desk={desk}
            best={best?.key === offer.key}
            icon={<UpgradeIcon gen={up.gen} tap={!!up.tap} coffee={!!up.coffee} />}
            name={offer.name}
            badge={boostOf(up)}
            boost
            onBuy={() => buy(offer)}
          />
        ))}
      </div>
    </div>
  );
}

function UpgradeIcon({ gen, tap, coffee }: { gen?: number; tap: boolean; coffee: boolean }) {
  if (gen !== undefined) return <GenIcon gen={gen} size={26} />;
  if (tap) return <KeyboardIcon size={26} weight="fill" aria-hidden="true" />;
  if (coffee) return <CoffeeIcon size={26} weight="fill" aria-hidden="true" />;
  return <ArrowFatLinesUpIcon size={26} weight="fill" aria-hidden="true" />;
}

function OfferTile({
  offer,
  desk,
  best,
  icon,
  name,
  badge,
  boost,
  bump,
  onBuy,
}: {
  offer: Offer;
  desk: Desk;
  best: boolean;
  icon: ReactNode;
  name: string;
  badge?: string;
  boost?: boolean;
  bump?: number;
  onBuy: () => void;
}) {
  const wait = minutesFor(desk, offer.cost);
  const now = wait === 0;
  const reachable = wait <= desk.left;
  return (
    <Tile
      icon={icon}
      name={name}
      badge={badge}
      boost={boost}
      bump={bump}
      best={best}
      reach={now ? "now" : reachable ? "wait" : "far"}
      price={now || !reachable ? short(offer.cost) : <Mins min={wait} />}
      data-offer={offer.key}
      data-best={best ? offer.key : undefined}
      data-wait={wait}
      data-cost={offer.cost}
      aria-label={`${offer.name}: ${offer.text} ${short(offer.cost)} lines${now ? "" : `, runs the clock ${clock(wait)} first`}`}
      onClick={onBuy}
    />
  );
}

function Rail({
  state,
  desk,
  onPause,
  onOps,
  onShip,
}: {
  state: CrunchState;
  desk: Desk;
  onPause: () => void;
  onOps: () => void;
  onShip: () => void;
}) {
  const best = bestOffer(state, desk);
  const open = opsOpen(state);
  const ready = desk.left <= 0 || (!!desk.perk && !best);
  const idle = best && best.wait === 0 ? ` You have ${short(desk.bank)} lines in the bank and ${best.name} is worth buying first.` : "";
  const unpicked = desk.perk ? "" : " You haven't picked a perk.";
  return (
    <div role="group" aria-label="Actions" className={cn("grid gap-2", state.rules.ops && "grid-cols-[1fr_2fr]")}>
      {state.rules.ops && (
        <Button variant="secondary" size="dock" onClick={onOps} disabled={!open} aria-label={open ? undefined : "Ops open in sprint 2"}>
          {open ? <CrosshairIcon weight="fill" /> : <LockSimpleIcon weight="fill" />}
          {desk.ops.length ? `Ops ${desk.ops.length}` : "Ops"}
        </Button>
      )}
      <ConfirmButton
        key={state.sprint}
        tone="default"
        title={`Ship sprint ${state.sprint + 1}?`}
        detail={`${desk.left > 0 ? `Your last ${clock(desk.left)} run by themselves.` : "You're out of minutes."}${idle}${unpicked} You can't change anything after this.`}
        keep="Keep going"
        confirm="Ship it"
        onConfirm={onShip}
        trigger={
          <Button
            size="dock"
            variant={ready ? "default" : "secondary"}
            className="flex-row gap-2 text-body"
            data-ship
            data-ready={ready || undefined}
            onClick={onPause}
          >
            <RocketLaunchIcon weight="fill" />
            Ship
          </Button>
        }
      />
    </div>
  );
}

function Waiting({ match, state, seat }: { match: MatchView; state: CrunchState; seat: number }) {
  const on = waitingOn(state)
    .filter((i) => i !== seat)
    .map((i) => match.players[i]?.name ?? "someone");
  return <DockNote className={DOCK_HEIGHT}>{on.length ? `Shipped. Waiting on ${listNames(on)}` : "Shipped"}</DockNote>;
}

function Watch({
  match,
  state,
  seat,
  view,
  desk,
}: {
  match: MatchView;
  state: CrunchState;
  seat: number;
  view: View | null | undefined;
  desk: Desk | null;
}) {
  const rows = state.players
    .map((p, i) => {
      const live: Watched | null = i === seat && desk ? watched(desk) : (view?.others[i] ?? null);
      return { i, p, live };
    })
    .sort((a, b) => (state.over ? b.p.score - a.p.score : (b.live?.made ?? 0) - (a.live?.made ?? 0)));
  const most = Math.max(1, ...rows.map((r) => (state.over ? r.p.score : (r.live?.made ?? r.p.score))));
  return (
    <div className="flex min-h-[200px] flex-1 flex-col gap-1.5 phone-landscape:min-h-0" aria-label="This sprint" data-watch>
      {rows.map(({ i, p, live }) => {
        const pl = match.players[i];
        const amount = state.over ? p.score : (live?.made ?? p.score);
        return (
          <motion.div
            key={i}
            layout="position"
            className="flex items-center gap-3 rounded-lg bg-muted/50 px-3 py-2"
            data-watch-seat={i}
            data-made={live ? Math.floor(live.made) : undefined}
          >
            <PlayerAvatar player={pl} size={32} seat={seatColor(pl, p.out)} />
            <span className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="flex items-baseline justify-between gap-2 text-callout">
                <span className="truncate font-semibold">{i === seat ? "You" : pl.name}</span>
                <Count value={amount} className="font-display" prefix={live && !state.over ? "+" : ""} />
              </span>
              <span className="h-2 overflow-hidden rounded-full bg-muted">
                <motion.span
                  className="block h-full rounded-full"
                  style={{ background: seatColor(pl, p.out) }}
                  animate={{ width: `${(amount / most) * 100}%` }}
                  transition={{ type: "spring", bounce: 0, duration: 0.4 }}
                />
              </span>
            </span>
            <span className="flex w-16 justify-end text-caption text-muted-foreground tabular-nums">
              {p.out ? "out" : live && !live.done ? <Mins min={live.left} /> : `${short(live?.rate ?? p.rate)}/min`}
            </span>
          </motion.div>
        );
      })}
    </div>
  );
}

function Report({ state, seat, name }: { state: CrunchState; seat: number; name: (i: number) => string }) {
  const round = state.history.at(-1);
  const lines = (round?.ops ?? []).filter((o) => o.target === seat || o.by === seat);
  const covered = !!round?.covered?.includes(seat);
  const [open, setOpen] = useState(lines.length > 0 || covered);
  const hurt = lines.some((o) => o.target === seat && !o.blocked);
  const said = [...(covered ? ["The intern shipped your last sprint"] : []), ...lines.map((o) => cap(opLine(o, name)))];
  if (!open) return null;
  return (
    <motion.div
      className="shrink-0"
      initial={{ opacity: 0, scale: 1.2 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ type: "spring", bounce: 0.4, duration: 0.5 }}
      data-incoming
    >
      <Button
        variant="bare"
        size="overlay"
        aria-label={`${said.join(". ")}. Dismiss`}
        onClick={() => setOpen(false)}
        className="flex w-full items-center gap-3 rounded-lg bg-muted/60 px-3 py-2 text-left"
      >
        <Tiles
          word={hurt ? "HIT" : "OPS"}
          states={hurt ? ["hit", "hit", "hit"] : ["green", "green", "green"]}
          size="sm"
          flip
          label="Last sprint"
        />
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          {covered && <span className="text-footnote">The intern shipped your last sprint</span>}
          {lines.map((o, i) => (
            <span key={i} className="flex items-center gap-1.5 text-footnote">
              <OpIcon
                op={o.op}
                size={16}
                className={o.blocked ? "text-muted-foreground" : o.target === seat ? "text-[var(--tile-hit)]" : "text-[var(--tile-green)]"}
              />
              {cap(opLine(o, name))}
            </span>
          ))}
        </span>
      </Button>
    </motion.div>
  );
}

function Log({ match, state, name }: { match: MatchView; state: CrunchState; name: (seat: number) => string }) {
  if (!state.history.length) return null;
  return (
    <section aria-label="Sprints so far" className="flex flex-col gap-4">
      {[...state.history].reverse().map((round, k) => {
        const n = state.history.length - k;
        return (
          <div key={n} className="flex flex-col gap-2" data-log-sprint={n}>
            <SectionTitle>{`Sprint ${n}`}</SectionTitle>
            <ul className="flex flex-col gap-1.5 text-callout">
              {round.made.map((made, i) =>
                match.players[i] ? (
                  <li key={i} className="flex items-center gap-2 rounded-md bg-muted/50 px-2 py-1.5">
                    <PlayerAvatar player={match.players[i]} size={20} seat={seatColor(match.players[i])} />
                    <span className="min-w-0 flex-1 truncate">{match.players[i].name}</span>
                    <span className="font-display tabular-nums">{`+${short(made)}`}</span>
                  </li>
                ) : null,
              )}
            </ul>
            {(round.ops.length > 0 || !!round.covered?.length) && (
              <ul className="flex flex-col gap-1.5 text-callout">
                {round.covered?.map((i) => (
                  <li key={`c${i}`} className="rounded-md bg-muted/50 px-3 py-2">{`The intern shipped it for ${name(i)}`}</li>
                ))}
                {round.ops.map((o, i) => (
                  <li key={i} className="flex items-center gap-2 rounded-md bg-muted/50 px-3 py-2">
                    <OpIcon op={o.op} className={o.blocked ? "text-muted-foreground" : "text-[var(--tile-hit)]"} />
                    {cap(opLine(o, name))}
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </section>
  );
}

function PlayerSheet({
  seat,
  onClose,
  match,
  state,
  me,
  view,
  desk,
  linesOf,
}: {
  seat: number | null;
  onClose: () => void;
  match: MatchView;
  state: CrunchState;
  me: number;
  view: View | null | undefined;
  desk: Desk | null;
  linesOf: (seat: number) => number;
}) {
  const p = seat === null ? null : state.players[seat];
  const pl = seat === null ? null : match.players[seat];
  const live: Watched | null = seat === null ? null : seat === me ? (desk ? watched(desk) : null) : (view?.others[seat] ?? null);
  const gens = live?.gens ?? p?.gens ?? [];
  const rate = live?.rate ?? p?.rate ?? 0;
  return (
    <Sheet open={seat !== null} onClose={onClose} title={pl ? (seat === me ? "You" : pl.name) : ""} closable>
      {p && pl && seat !== null && (
        <>
          <div className="flex items-center gap-3">
            <PlayerAvatar player={pl} size={56} seat={seatColor(pl, p.out)} />
            <div className="flex flex-col gap-0.5">
              <span className="font-display text-title tabular-nums">{`${short(linesOf(seat))} lines`}</span>
              <span className="text-footnote text-muted-foreground tabular-nums">
                {`${short(rate)}/min`}
                {(live?.rust ?? p.rust) > 1 && ` · Rust ×${(live?.rust ?? p.rust).toFixed(2)}`}
              </span>
            </div>
          </div>
          <ul className="grid grid-cols-2 gap-1.5 text-callout" aria-label="Team">
            {GENS.map((g, i) =>
              gens[i] > 0 ? (
                <li key={g.key} className="flex items-center gap-2 rounded-md bg-muted/50 px-3 py-2" data-team={g.key} data-count={gens[i]}>
                  <GenIcon gen={i} className="text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate">{g.name}</span>
                  <span className="font-display tabular-nums">{gens[i]}</span>
                </li>
              ) : null,
            )}
          </ul>
          {seat === me && match.status === "active" && !p.out && (
            <ResignButton match={match} detail="You'll drop to last and the sprints go on without you." className="w-full" size="lg" />
          )}
        </>
      )}
    </Sheet>
  );
}
