import type { Id } from "../../../convex/_generated/dataModel";
import type { MatchView } from "../../../convex/matches";
import { Scores } from "@/components/game/MenuParts";
import { chipCount, chips } from "./format";
import type { Show } from "./show";
import { statusOf } from "./table/Seat";

export function PokerScores({ match, show, meId }: { match: MatchView; show: Show; meId: Id<"users"> | undefined }) {
  const gone = show.state.out.map((o) => o.seat).reverse();
  const seats = match.players
    .map((_, seat) => seat)
    .filter((seat) => !gone.includes(seat))
    .sort((a, b) => show.stacks[b] - show.stacks[a]);
  return (
    <Scores
      match={match}
      meId={meId}
      lines={[...seats, ...gone].map((seat) => {
        const { out, folded, allIn } = statusOf(show, seat);
        return {
          seat,
          out,
          up: match.status === "active" && show.turn === seat,
          score: chips(show.stacks[seat]),
          label: chipCount(show.stacks[seat]),
          detail: out ? "Out" : allIn ? "All in" : folded ? "Folded" : null,
        };
      })}
    />
  );
}
