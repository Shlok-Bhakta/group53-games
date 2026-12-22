import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "convex/react";
import { AnimatePresence, motion } from "motion/react";
import { PathIcon, ScrollIcon, StackIcon, SwordIcon } from "@phosphor-icons/react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import type { MatchView } from "../../../convex/matches";
import { PIECES, RESOURCE_NAMES, type Piece } from "../../../convex/hexhaven/board";
import {
  ARMY_MIN,
  AWARD_POINTS,
  LONGEST_MIN,
  actor,
  alive,
  banditHexes,
  canSeeHand,
  cantTrade,
  cardsIn,
  publicPoints,
  roadSpots,
  roadsOf,
  townSpots,
  townsOf,
  villageSpots,
  villagesOf,
  waitingOn,
  withHand,
  type Held,
  type HexState,
} from "../../../convex/hexhaven/engine";
import { say } from "../../../convex/hexhaven/text";
import { GameFrame, InMenu } from "@/components/game/GameFrame";
import { MenuLog, MenuSection, Scores } from "@/components/game/MenuParts";
import { usePhoneLandscape } from "@/components/game/landscape";
import { MenuResign } from "@/components/GameMenu";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { seatColor } from "@/games/seats";
import { plural } from "@/lib/text";
import { cn } from "@/lib/utils";
import { sfx } from "@/sound";
import { Board, type Pick } from "./Board";
import { CardsSheet } from "./CardsSheet";
import { Dock, type Building } from "./Dock";
import { PALETTE } from "./palette";
import { InfoSheet, type Topic } from "./InfoSheet";
import { Cost, Fact, Facts, PIECE_NAME, ResIcon } from "./parts";
import { TradeSheet, blankOffer } from "./TradeSheet";

const GAIN_SHOWN_MS = 1600;
const NO_GAIN = [0, 0, 0, 0, 0];

function pickFor(s: HexState, seat: number, building: Building | null): Pick | null {
  if (seat < 0 || actor(s) !== seat) return null;
  const ph = s.phase;
  if (ph.k === "setup")
    return ph.at < 0 ? { kind: "village", spots: villageSpots(s, seat, true) } : { kind: "road", spots: roadSpots(s, seat, ph.at) };
  if (ph.k === "bandit") return { kind: "hex", spots: banditHexes(s, seat) };
  if (ph.k === "roads") return { kind: "road", spots: roadSpots(s, seat) };
  if (ph.k === "main" && building === "road") return { kind: "road", spots: roadSpots(s, seat) };
  if (ph.k === "main" && building === "village") return { kind: "village", spots: villageSpots(s, seat) };
  if (ph.k === "main" && building === "town") return { kind: "town", spots: townSpots(s, seat) };
  return null;
}

function useLive(state: HexState, mySeat: number, ready: boolean) {
  const seen = useRef(state.seq);
  const hand = mySeat >= 0 ? state.players[mySeat].res : NO_GAIN;
  const prevHand = useRef<number[] | null>(null);
  const [gained, setGained] = useState(NO_GAIN);
  useEffect(() => {
    const fresh = state.log.filter((e) => e.n >= seen.current);
    seen.current = state.seq;
    const others = fresh.filter((e) => !("seat" in e) || e.seat !== mySeat);
    if (others.some((e) => e.t === "roll")) sfx("shuffle", { live: true });
    if (others.some((e) => e.t === "build")) sfx("place", { live: true });
    if (fresh.some((e) => e.t === "steal" && e.from === mySeat)) sfx("invalid", { live: true });
    if (fresh.some((e) => e.t === "offer" && e.offer.from !== mySeat && (e.offer.to === mySeat || e.offer.to < 0)))
      sfx("knock", { live: true });
    if (fresh.some((e) => e.t === "turn" && e.seat === mySeat)) sfx("turn", { live: true });
  }, [state.seq, state.log, mySeat]);
  useEffect(() => {
    if (!ready) return;
    const prev = prevHand.current ?? hand;
    const diff = hand.map((n, r) => n - prev[r]);
    prevHand.current = hand;
    if (!diff.some((d) => d)) return;
    if (diff.some((d) => d > 0)) sfx("chips", { live: true });
    setGained(diff);
    const t = setTimeout(() => setGained(NO_GAIN), GAIN_SHOWN_MS);
    return () => clearTimeout(t);
  }, [hand, ready]);
  return gained;
}

export default function HexhavenGame({ match, meId }: { match: MatchView; meId: Id<"users"> | undefined }) {
  const shared = match.state as HexState;
  const mySeat = match.players.findIndex((p) => p.userId === meId);
  const playing = mySeat >= 0;
  const landscape = usePhoneLandscape();
  const held = useQuery(api.hexhaven.cards, playing ? { id: match._id } : "skip") ?? [];
  const hidden = playing && shared.players[mySeat].n !== undefined;
  const hand = useQuery(api.hexhaven.hand, hidden ? { id: match._id } : "skip");
  const state = useMemo(() => withHand(shared, mySeat, hand), [shared, mySeat, hand]);
  const [building, setBuilding] = useState<Building | null>(null);
  const [chosen, setChosen] = useState<number | null>(null);
  const [sheet, setSheet] = useState<"trade" | "cards" | null>(null);
  const [player, setPlayer] = useState<number | null>(null);
  const [draft, setDraft] = useState(() => blankOffer());
  const [topic, setTopic] = useState<Topic | null>(null);
  const gained = useLive(state, mySeat, !hidden || hand !== undefined);
  const active = match.status === "active";
  const pick = active ? pickFor(state, mySeat, building) : null;
  const pickKey = pick ? `${state.phase.k}:${pick.kind}` : "";
  const [chosenFor, setChosenFor] = useState(pickKey);
  if (chosenFor !== pickKey) {
    setChosenFor(pickKey);
    setChosen(null);
  }
  const live = chosen !== null && pick?.spots.includes(chosen) ? chosen : null;
  const colors = match.players.map((p) => seatColor(p));

  const wasOver = useRef(match.status === "finished");
  useEffect(() => {
    if (match.status !== "finished" || wasOver.current) return;
    wasOver.current = true;
    if (mySeat >= 0) sfx(match.result?.winners.includes(match.players[mySeat].userId) ? "win" : "lose");
  }, [match.status, match.result, match.players, mySeat]);

  const top = <TopLine state={state} />;
  const players = <Players match={match} state={state} mySeat={mySeat} onPlayer={setPlayer} />;
  return (
    <GameFrame
      tight
      aside={
        landscape ? (
          <div className="flex flex-col gap-1">
            {top}
            {players}
          </div>
        ) : undefined
      }
      dock={
        <Dock
          match={match}
          meId={meId}
          state={state}
          mySeat={mySeat}
          held={held}
          gained={gained}
          pick={pick}
          chosen={live}
          building={building}
          setBuilding={setBuilding}
          onDone={() => setChosen(null)}
          onTrade={() => setSheet("trade")}
          onCards={() => setSheet("cards")}
          onInfo={setTopic}
        />
      }
    >
      {!landscape && top}
      {!landscape && players}
      <div className="relative phone-landscape:square-fit" data-seq={state.seq}>
        <Board
          state={state}
          colors={colors}
          pick={pick}
          chosen={live}
          onChoose={setChosen}
          ghostColor={colors[mySeat]}
          onInspect={setTopic}
        />
      </div>
      {playing && (
        <>
          <TradeSheet
            open={sheet === "trade"}
            onClose={() => setSheet(null)}
            match={match}
            state={state}
            seat={mySeat}
            draft={draft}
            onDraft={setDraft}
          />
          <CardsSheet open={sheet === "cards"} onClose={() => setSheet(null)} match={match} state={state} seat={mySeat} held={held} />
        </>
      )}
      <InfoSheet topic={topic} onClose={() => setTopic(null)} match={match} state={state} mySeat={mySeat} />
      <InMenu part="scores">
        <Points match={match} meId={meId} state={state} />
      </InMenu>
      <InMenu>
        <CostsMenu state={state} mySeat={mySeat} />
        <Log match={match} state={state} mySeat={mySeat} />
      </InMenu>
      {active && playing && !state.players[mySeat].out && (
        <InMenu part="footer">
          <MenuResign match={match} detail={resignDetail(match, state, mySeat)} />
        </InMenu>
      )}
      <PlayerSheet
        seat={player}
        onClose={() => setPlayer(null)}
        match={match}
        state={state}
        mySeat={mySeat}
        held={held}
        onTrade={() => {
          if (player !== null && player !== draft.to) setDraft(blankOffer(player));
          setPlayer(null);
          setSheet("trade");
        }}
      />
    </GameFrame>
  );
}

function Die({ n }: { n: number }) {
  const dots: Record<number, [number, number][]> = {
    1: [[1, 1]],
    2: [
      [0, 0],
      [2, 2],
    ],
    3: [
      [0, 0],
      [1, 1],
      [2, 2],
    ],
    4: [
      [0, 0],
      [2, 0],
      [0, 2],
      [2, 2],
    ],
    5: [
      [0, 0],
      [2, 0],
      [1, 1],
      [0, 2],
      [2, 2],
    ],
    6: [
      [0, 0],
      [2, 0],
      [0, 1],
      [2, 1],
      [0, 2],
      [2, 2],
    ],
  };
  return (
    <svg viewBox="0 0 30 30" width={28} height={28} aria-hidden="true">
      <rect x="1" y="1" width="28" height="28" rx="6" fill={PALETTE.dieFace} />
      {dots[n]?.map(([x, y], i) => (
        <circle key={i} cx={7 + x * 8} cy={7 + y * 8} r="2.6" fill={PALETTE.dieInk} />
      ))}
    </svg>
  );
}

function TopLine({ state }: { state: HexState }) {
  const lastRoll = [...state.log].reverse().find((e) => e.t === "roll");
  return (
    <div className="flex h-11 items-center justify-between gap-2 px-1">
      <p className="flex items-center gap-2 text-footnote text-muted-foreground tabular-nums">
        <span className="font-semibold text-foreground">{state.phase.k === "setup" ? "Settling" : `Turn ${state.turn}`}</span>
        <span>First to {state.rules.points}</span>
      </p>
      <div className="flex items-center gap-1">
        <AnimatePresence mode="popLayout" initial={false}>
          {state.dice && (
            <motion.span
              key={lastRoll?.n ?? "dice"}
              className="flex items-center gap-1"
              aria-label={`Rolled ${state.dice[0] + state.dice[1]}`}
              data-roll={state.dice[0] + state.dice[1]}
              initial={{ rotate: -90, scale: 0.4, opacity: 0 }}
              animate={{ rotate: 0, scale: 1, opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ type: "spring", bounce: 0.35, duration: 0.5 }}
            >
              <Die n={state.dice[0]} />
              <Die n={state.dice[1]} />
            </motion.span>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

function Players({
  match,
  state,
  mySeat,
  onPlayer,
}: {
  match: MatchView;
  state: HexState;
  mySeat: number;
  onPlayer: (seat: number) => void;
}) {
  const waiting = new Set(waitingOn(state));
  return (
    <div className="-mx-3 -mt-1 flex gap-1.5 overflow-x-auto px-3 py-1 phone-landscape:flex-wrap" aria-label="Players">
      {state.players.map((p, seat) => {
        const pl = match.players[seat];
        const pts = p.points ?? publicPoints(state, seat);
        return (
          <Button
            key={seat}
            variant="bare"
            size="chip"
            data-seat={seat}
            data-points={pts}
            onClick={() => onPlayer(seat)}
            aria-label={`${seat === mySeat ? "You" : pl.name}: ${plural(pts, "point")}, ${plural(cardsIn(p), "card")}`}
            className={cn(
              "relative shrink-0 rounded-full py-1 pl-1 pr-3 transition-colors duration-150",
              waiting.has(seat) ? "bg-primary/15" : "bg-muted/60",
              p.out && "opacity-45",
            )}
          >
            <PlayerAvatar player={pl} size={32} seat={seatColor(pl, p.out)} />
            <span className="flex flex-col leading-tight">
              <span className="font-display text-callout tabular-nums">{pts}</span>
              <span className="flex items-center gap-1 text-caption text-muted-foreground tabular-nums">
                <StackIcon size={11} weight="fill" />
                {cardsIn(p)}
                <ScrollIcon size={11} weight="fill" />
                {p.devs}
                {state.longest === seat && <PathIcon size={11} weight="fill" className="text-primary" />}
                {state.army === seat && <SwordIcon size={11} weight="fill" className="text-primary" />}
              </span>
            </span>
          </Button>
        );
      })}
    </div>
  );
}

function Points({ match, meId, state }: { match: MatchView; meId: Id<"users"> | undefined; state: HexState }) {
  const waiting = match.status === "active" ? waitingOn(state) : [];
  const detail = (seat: number) => {
    const p = state.players[seat];
    if (p.out) return "Resigned";
    return [
      plural(cardsIn(p), "card"),
      p.devs > 0 && plural(p.devs, "development card"),
      state.longest === seat && "Longest Road",
      state.army === seat && "Largest Army",
    ]
      .filter(Boolean)
      .join(" · ");
  };
  return (
    <Scores
      match={match}
      meId={meId}
      lines={state.players
        .map((p, seat) => ({ seat, out: p.out, points: p.points ?? publicPoints(state, seat) }))
        .sort((a, b) => Number(a.out) - Number(b.out) || b.points - a.points)
        .map(({ seat, out, points }) => ({
          seat,
          out,
          up: waiting.includes(seat),
          score: points,
          label: plural(points, "point"),
          detail: detail(seat),
        }))}
    />
  );
}

function Log({ match, state, mySeat }: { match: MatchView; state: HexState; mySeat: number }) {
  const name = (seat: number) => (seat === mySeat ? "you" : (match.players[seat]?.name ?? "someone"));
  const lines = state.log.flatMap((e) => {
    const text = say(e, name);
    return text ? [{ key: e.n, text }] : [];
  });
  return <MenuLog lines={lines.reverse()} />;
}

function resignDetail(match: MatchView, state: HexState, seat: number) {
  const others = alive(state).filter((i) => i !== seat);
  if (others.length < 2) return `The game ends and ${match.players[others[0]]?.name ?? "nobody"} wins.`;
  return "Your cards go back to the bank. Your roads, settlements and cities stay on the island but earn nothing. The others play on, and you place below them.";
}

function PlayerSheet({
  seat,
  onClose,
  match,
  state,
  mySeat,
  held,
  onTrade,
}: {
  seat: number | null;
  onClose: () => void;
  match: MatchView;
  state: HexState;
  mySeat: number;
  held: Held[];
  onTrade: () => void;
}) {
  const p = seat === null ? null : state.players[seat];
  const pl = seat === null ? null : match.players[seat];
  const canTrade =
    seat !== null && seat !== mySeat && mySeat >= 0 && !state.players[seat].out && match.status === "active" && !cantTrade(state);
  const mine = seat === mySeat;
  const revealed = seat !== null && state.players[seat].points !== undefined;
  const secret =
    seat === null
      ? 0
      : revealed
        ? state.players[seat].points! - publicPoints(state, seat)
        : mine
          ? held.filter((h) => h.c === "point").length
          : 0;
  return (
    <Sheet open={seat !== null} onClose={onClose} title={pl ? (mine ? "You" : pl.name) : ""} closable>
      {p && pl && seat !== null && (
        <>
          <div className="flex items-center gap-3">
            <PlayerAvatar player={pl} size={56} seat={seatColor(pl, p.out)} />
            <div>
              <div className="font-display text-title tabular-nums">{plural(p.points ?? publicPoints(state, seat), "point")}</div>
              <div className="text-footnote text-muted-foreground tabular-nums">
                {!revealed && secret > 0 ? `${publicPoints(state, seat) + secret} with hidden · ` : ""}
                {state.rules.points} to win
              </div>
            </div>
          </div>
          {mine || canSeeHand(state, seat) ? (
            <div className="grid grid-cols-5 gap-1.5" aria-label="Their cards" role="list">
              {p.res.map((n, r) => (
                <div
                  key={r}
                  role="listitem"
                  aria-label={`${n} ${RESOURCE_NAMES[r].toLowerCase()}`}
                  className="flex h-12 items-center justify-center gap-1.5 rounded-md bg-muted/60"
                >
                  <ResIcon r={r} size={24} />
                  <span className="font-display text-body tabular-nums">{n}</span>
                </div>
              ))}
            </div>
          ) : (
            <div
              data-hidden-hand={cardsIn(p)}
              className="flex h-12 items-center justify-center gap-2 rounded-md bg-muted/60 text-callout text-muted-foreground tabular-nums"
            >
              <StackIcon size={20} weight="fill" />
              {plural(cardsIn(p), "card")}, hidden
            </div>
          )}
          <Facts label="Points">
            <Fact label={`${plural(villagesOf(state, seat), "settlement")} ×1`}>{villagesOf(state, seat)}</Fact>
            <Fact label={`${plural(townsOf(state, seat), "city", "cities")} ×2`}>{2 * townsOf(state, seat)}</Fact>
            <Fact
              label={
                <>
                  <PathIcon weight="fill" /> Longest Road · {state.lengths[seat] ?? 0} of {LONGEST_MIN}+
                </>
              }
              tone={state.longest === seat ? "good" : undefined}
            >
              {state.longest === seat ? AWARD_POINTS : 0}
            </Fact>
            <Fact
              label={
                <>
                  <SwordIcon weight="fill" /> Largest Army · {p.knights} of {ARMY_MIN}+
                </>
              }
              tone={state.army === seat ? "good" : undefined}
            >
              {state.army === seat ? AWARD_POINTS : 0}
            </Fact>
            {secret > 0 && <Fact label="Victory Point cards">{secret}</Fact>}
            <Fact
              label={
                <>
                  <ScrollIcon weight="fill" /> Development cards
                </>
              }
            >
              {p.devs}
            </Fact>
            <Fact label="Roads · settlements · cities left">
              {`${PIECES.road - roadsOf(state, seat)} · ${PIECES.village - villagesOf(state, seat)} · ${PIECES.town - townsOf(state, seat)}`}
            </Fact>
          </Facts>
          {canTrade && (
            <Button size="xl" variant="secondary" className="w-full" onClick={onTrade}>
              Trade with {pl.name}
            </Button>
          )}
        </>
      )}
    </Sheet>
  );
}

function CostsMenu({ state, mySeat }: { state: HexState; mySeat: number }) {
  const hand = mySeat >= 0 ? state.players[mySeat].res : undefined;
  return (
    <MenuSection title="Building costs">
      <Facts label="Building costs">
        {(["road", "village", "town", "card"] as Piece[]).map((k) => (
          <Fact key={k} label={PIECE_NAME[k]}>
            <Cost kind={k} hand={hand} size={20} />
            <span className="w-12 text-muted-foreground">{POINTS_OF[k]}</span>
          </Fact>
        ))}
      </Facts>
    </MenuSection>
  );
}

const POINTS_OF: Record<Piece, string> = { road: "0 pts", village: "1 pt", town: "2 pts", card: "?" };
