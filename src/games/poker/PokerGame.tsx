import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { CaretRightIcon } from "@phosphor-icons/react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import type { MatchView } from "../../../convex/matches";
import { settingsOf } from "../../../convex/modes";
import { isOut, streetOf, type PokerState } from "../../../convex/poker/engine";
import { AsyncButton } from "@/components/AsyncButton";
import { ActionRail, DockNote, GameFrame, InMenu } from "@/components/game/GameFrame";
import { MenuResign } from "@/components/GameMenu";
import { MenuTheme } from "@/components/GameThemePicker";
import { Button } from "@/components/ui/button";
import { Result } from "@/components/match";
import { sfx } from "@/sound";
import { BetDock, type Move } from "./BetDock";
import { chips } from "./format";
import { usePhoneLandscape } from "@/components/game/landscape";
import { LastHand } from "./LastHand";
import { PokerScores } from "./PokerScores";
import { useShow } from "./show";
import { POKER_THEMES, usePokerPreload } from "./themes";
import { Table } from "./Table";
import { WaitDock } from "./WaitDock";

const FRESH_MS = 4000;

export function PokerGame({ match, meId }: { match: MatchView; meId: Id<"users"> | undefined }) {
  if (meId === undefined && match.status === "finished") return null;
  return <PokerTable match={match} meId={meId} />;
}

function PokerTable({ match, meId }: { match: MatchView; meId: Id<"users"> | undefined }) {
  const real = match.state as PokerState;
  const mySeat = match.players.findIndex((p) => p.userId === meId);
  const playing = mySeat >= 0;
  const active = match.status === "active";
  const nameOf = (seat: number) => (match.players[seat].userId === meId ? "You" : match.players[seat].name);
  const [fresh] = useState(() => active && real.hand === 1 && real.log.length <= 2 && Date.now() - (match.startedAt ?? 0) < FRESH_MS);
  const [replay] = useState(() => match.status === "finished" && playing && !!meId && !match.endSeen?.includes(meId));
  const show = useShow(real, { mySeat, nameOf, fresh, replay });
  const landscape = usePhoneLandscape();
  usePokerPreload();
  const state = show.state;
  const myTurn = active && playing && !show.busy && show.turn === mySeat;
  const hand = useQuery(api.poker.cards, playing ? { id: match._id } : "skip");
  const held = useRef<Record<number, string[]>>({});
  if (hand) held.current[hand.hand] = hand.cards;
  for (const r of real.recent ?? []) {
    const shown = playing ? r.shown[mySeat] : null;
    if (shown && !held.current[r.hand]) held.current[r.hand] = shown;
  }
  const myCards = held.current[state.hand] ?? null;
  const draw = streetOf(state).kind === "draw";
  const spot = `${state.hand}:${state.street}`;
  const [picked, setPicked] = useState<{ spot: string; cards: number[] }>({ spot, cards: [] });
  const swap = picked.spot === spot ? picked.cards : [];
  const toggleSwap = (i: number) => {
    sfx("pick");
    setPicked({ spot, cards: swap.includes(i) ? swap.filter((x) => x !== i) : [...swap, i] });
  };

  const [seenMoves, setSeenMoves] = useState(match.moveCount);
  if (!show.behind && seenMoves !== match.moveCount) setSeenMoves(match.moveCount);
  const send = useMutation(api.poker.move);
  const move = async (m: Move) => {
    await send({ id: match._id, hand: state.hand, street: state.street, moveCount: seenMoves, ...m });
  };

  const over = match.status === "finished" && !show.busy && !show.behind;
  const wasOver = useRef(match.status === "finished" && !replay);
  useEffect(() => {
    if (!over || wasOver.current) return;
    wasOver.current = true;
    if (mySeat >= 0) sfx(match.result?.winners.includes(match.players[mySeat].userId) ? "win" : "lose");
  }, [over, match.result, match.players, mySeat]);

  const dock = over ? (
    <Result match={match} meId={meId} />
  ) : show.busy || match.status === "finished" ? (
    <div className="h-[60px]" />
  ) : !playing ? (
    <DockNote>You're watching.</DockNote>
  ) : isOut(state, mySeat) ? (
    <DockNote>You're out. Stick around to see who wins.</DockNote>
  ) : myTurn && draw ? (
    <ActionRail>
      <AsyncButton className="h-[60px] w-full rounded-lg text-body" onClick={() => move({ kind: "draw", discard: swap })}>
        {swap.length ? `Swap ${swap.length}` : "Keep all five"}
      </AsyncButton>
    </ActionRail>
  ) : myTurn ? (
    <BetDock state={state} seat={mySeat} move={move} />
  ) : (
    <WaitDock match={match} state={state} seat={mySeat} />
  );

  const topLine = <TopLine match={match} state={state} meId={meId} nameOf={nameOf} />;
  return (
    <GameFrame tight dock={dock} aside={landscape ? topLine : undefined}>
      {!landscape && topLine}
      <Table
        match={match}
        show={show}
        behind={show.behind}
        over={over}
        mySeat={mySeat}
        cards={myCards}
        picking={myTurn && draw}
        swap={swap}
        onPick={toggleSwap}
      />
      <InMenu part="scores">
        <PokerScores match={match} show={show} meId={meId} />
      </InMenu>
      <InMenu>
        <MenuTheme game="poker" themes={POKER_THEMES} />
      </InMenu>
      {active && playing && !isOut(state, mySeat) && (
        <InMenu part="footer">
          <MenuResign
            match={match}
            detail={
              match.players.length > 2
                ? "You fold, your chips leave with you, and you place below everyone still playing."
                : "You fold and your opponent gets the win."
            }
          />
        </InMenu>
      )}
    </GameFrame>
  );
}

function TopLine({
  match,
  state,
  meId,
  nameOf,
}: {
  match: MatchView;
  state: PokerState;
  meId: Id<"users"> | undefined;
  nameOf: (seat: number) => string;
}) {
  const hands = settingsOf(match.mode, match.settings).hands;
  const [open, setOpen] = useState(false);
  const last = state.last;
  const results = state.recent?.length ? state.recent : last ? [last] : [];
  return (
    <div className="flex h-11 items-center justify-between gap-2 px-1">
      <p className="flex items-center gap-2 text-footnote text-muted-foreground tabular-nums">
        <span className="font-semibold text-foreground">{hands ? `Hand ${state.hand} of ${hands}` : `Hand ${state.hand}`}</span>
        <span>
          Blinds {chips(state.sb)}/{chips(state.bb)}
        </span>
      </p>
      {last && (
        <>
          <Button variant="ghost" size="sm" className="-mr-2 gap-1 text-muted-foreground" onClick={() => setOpen(true)}>
            Last hand <CaretRightIcon weight="bold" />
          </Button>
          <LastHand match={match} results={results} meId={meId} nameOf={nameOf} open={open} onClose={() => setOpen(false)} />
        </>
      )}
    </div>
  );
}
