import type { Id } from "../../../convex/_generated/dataModel";
import type { MatchView } from "../../../convex/matches";
import { isGone, isOutOfHand, type Out, type UnoState } from "../../../convex/uno/engine";
import { entryText } from "../../../convex/uno/text";
import { MenuLog, Scores, type LogLine } from "@/components/game/MenuParts";
import { plural } from "@/lib/text";
import { UnoCard } from "./Card";
import { cap } from "./fx";

const OUT_TEXT: Record<Out["reason"], string> = { mercy: "Mercy rule", resign: "Resigned", idle: "Timed out" };

export function UnoScores({ match, state, meId }: { match: MatchView; state: UnoState; meId: Id<"users"> | undefined }) {
  const { goal } = state.rules;
  const last = goal > 0 ? isGone : isOutOfHand;
  const rank = (seat: number) => (goal > 0 ? -state.scores[seat] : state.counts[seat]);
  const seats = match.players.map((_, seat) => seat).sort((a, b) => Number(last(state, a)) - Number(last(state, b)) || rank(a) - rank(b));
  return (
    <Scores
      match={match}
      meId={meId}
      title={goal > 0 ? `Hand ${state.hand}` : undefined}
      lines={seats.map((seat) => {
        const out = isOutOfHand(state, seat);
        const why = out ? OUT_TEXT[state.out.filter((o) => o.seat === seat).at(-1)!.reason] : null;
        const up = match.status === "active" && state.turn === seat;
        if (goal === 0)
          return {
            seat,
            up,
            out,
            score: out ? "Out" : state.counts[seat],
            detail: why ?? (state.counts[seat] === 1 ? "card left" : "cards left"),
          };
        return {
          seat,
          up,
          out,
          score: (
            <>
              {state.scores[seat]}
              <span className="text-callout text-muted-foreground">/{goal}</span>
            </>
          ),
          label: `${plural(state.scores[seat], "point")} of ${goal}`,
          detail: why ?? plural(state.counts[seat], "card"),
        };
      })}
    />
  );
}

export function UnoLog({ state, nameOf }: { state: UnoState; nameOf: (seat: number) => string }) {
  const lines: LogLine[] = [...state.log].reverse().map((e) => ({
    key: `${e.seq}:${e.kind}:${e.seat}`,
    icon: e.card ? <UnoCard card={e.card} width={22} chosen={e.color} /> : <span className="w-[22px]" />,
    text: cap(entryText(e, nameOf)),
    aside: e.hand !== state.hand && `Hand ${e.hand}`,
  }));
  const won = state.last;
  if (won)
    lines.splice(state.log.filter((e) => e.hand > won.hand).length, 0, {
      key: `won:${won.hand}`,
      icon: <span className="w-[22px]" />,
      text: `${cap(nameOf(won.winner))} won hand ${won.hand} for ${won.points}`,
    });
  return <MenuLog lines={lines} />;
}
