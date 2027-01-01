import { useMemo, useState } from "react";
import { useMutation } from "convex/react";
import { ArrowLineDownIcon } from "@phosphor-icons/react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { boardOf, connectRules, play, poppable, type ConnectMove, type ConnectState } from "../../../convex/connect/engine";
import type { MatchView } from "../../../convex/matches";
import { settingsOf } from "../../../convex/modes";
import { DuelFrame } from "@/components/game/DuelFrame";
import { ActionRail } from "@/components/game/GameFrame";
import { missedTheEnd, playAhead, sayWhy, seatsOf } from "@/components/game/useDuel";
import { Button } from "@/components/ui/button";
import { Board, DiscShape } from "./Board";

const CELEBRATE_MS = 1600;

const rulesOf = (match: MatchView) => connectRules(settingsOf(match.mode, match.settings));

export default function ConnectGame({ match, meId }: { match: MatchView; meId: Id<"users"> | undefined }) {
  const state = match.state as ConnectState;
  const rules = useMemo(() => connectRules(settingsOf(match.mode, match.settings)), [match.mode, match.settings]);
  const board = useMemo(() => boardOf(state, rules), [state, rules]);
  const { mine } = seatsOf(match, meId);
  const going = match.status === "active" && !board.end;
  const myTurn = going && mine === board.turn;
  const [poppingAt, setPoppingAt] = useState<number | null>(null);
  const [replayLast] = useState(match.status === "active" || missedTheEnd(match, meId));
  const popping = myTurn && poppingAt === state.moves.length;
  const move = useMutation(api.connect.move).withOptimisticUpdate((store, { id, kind, col }) =>
    playAhead(store, id, (m) => play(m.state as ConnectState, rulesOf(m), { kind, col })),
  );
  const onMove = (next: ConnectMove) => void move({ id: match._id, seen: state.moves.length, ...next }).catch(sayWhy);

  return (
    <DuelFrame
      match={match}
      meId={meId}
      turn={going ? board.turn : null}
      celebrateMs={CELEBRATE_MS}
      piece={(seat) => (
        <svg viewBox="-50 -50 100 100" className="size-full" aria-hidden="true">
          <DiscShape seat={seat} r={48} />
        </svg>
      )}
      dock={
        rules.pop && mine !== null ? (
          <ActionRail>
            <Button
              variant={popping ? "default" : "card"}
              size="dock"
              aria-pressed={popping}
              disabled={!myTurn || poppable(board, rules, mine).length === 0}
              icon={<ArrowLineDownIcon weight="bold" />}
              onClick={() => setPoppingAt(popping ? null : state.moves.length)}
            >
              Pop
            </Button>
          </ActionRail>
        ) : (
          <div className="h-[60px] phone-landscape:hidden" />
        )
      }
    >
      <Board
        board={board}
        rules={rules}
        moves={state.moves}
        mySeat={mine}
        myTurn={myTurn}
        popping={popping}
        replayLast={replayLast && state.moves.length > 0}
        onMove={onMove}
      />
    </DuelFrame>
  );
}
