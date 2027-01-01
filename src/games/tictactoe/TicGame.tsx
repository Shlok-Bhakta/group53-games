import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import type { MatchView } from "../../../convex/matches";
import { settingsOf } from "../../../convex/modes";
import { boardsWon, megaBoard, openCells, play, smallBoard, ticRules, type TicState } from "../../../convex/tictactoe/engine";
import { DuelFrame } from "@/components/game/DuelFrame";
import { missedTheEnd, playAhead, sayWhy, seatsOf } from "@/components/game/useDuel";
import { sfx } from "@/sound";
import { MarkShape } from "./marks";
import { MegaBoard } from "./MegaBoard";
import { SmallBoard } from "./SmallBoard";

const CELEBRATE_MS = 1100;

const rulesOf = (match: MatchView) => ticRules(settingsOf(match.mode, match.settings));

function useMoveSounds(moves: number, boards: number) {
  const heard = useRef({ moves, boards });
  useEffect(() => {
    const before = heard.current;
    heard.current = { moves, boards };
    if (moves > before.moves) sfx(boards > before.boards ? "land" : "place", { live: true });
  }, [moves, boards]);
}

export default function TicGame({ match, meId }: { match: MatchView; meId: Id<"users"> | undefined }) {
  const state = match.state as TicState;
  const rules = useMemo(() => ticRules(settingsOf(match.mode, match.settings)), [match.mode, match.settings]);
  const mega = useMemo(() => (rules.mega ? megaBoard(state) : null), [state, rules]);
  const small = useMemo(() => smallBoard(state, rules), [state, rules]);
  const { turn, end } = mega ?? small;
  const { mine } = seatsOf(match, meId);
  const going = match.status === "active" && !end;
  const myTurn = going && mine === turn;
  const [firstNew] = useState(state.moves.length - (match.status === "active" || missedTheEnd(match, meId) ? 1 : 0));
  useMoveSounds(state.moves.length, mega?.won.filter((w) => w !== null).length ?? 0);
  const move = useMutation(api.tictactoe.move).withOptimisticUpdate((store, { id, cell }) =>
    playAhead(store, id, (m) => play(m.state as TicState, rulesOf(m), cell)),
  );
  const onPlay = (cell: number) => void move({ id: match._id, seen: state.moves.length, cell }).catch(sayWhy);

  return (
    <DuelFrame
      match={match}
      meId={meId}
      turn={going ? turn : null}
      celebrateMs={CELEBRATE_MS}
      piece={(seat) => <MarkShape seat={seat} width={18} />}
      score={mega ? (seat) => boardsWon(mega.won, seat) : undefined}
      dock={<div className="h-[60px] phone-landscape:hidden" />}
    >
      {mega ? (
        <MegaBoard board={mega} open={myTurn ? openCells(state, rules) : []} mySeat={mine} firstNew={firstNew} onPlay={onPlay} />
      ) : (
        <SmallBoard board={small} myTurn={myTurn} firstNew={firstNew} onPlay={onPlay} />
      )}
    </DuelFrame>
  );
}
