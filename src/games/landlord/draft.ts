import type { Deck, MonoState, Side } from "../../../convex/landlord/engine";

const empty = (): Side => ({ cash: 0, props: [], free: [] });

export type TradeStart = { with?: number; want?: number };
export type Draft = { partner: number; give: Side; get: Side; lift: number[] };

export const blankDraft = (partner = -1): Draft => ({ partner, give: empty(), get: empty(), lift: [] });

export const retarget = (was: Draft, partner: number): Draft => ({ ...blankDraft(partner), give: was.give });

export function openDraft(was: Draft, start: TradeStart): Draft {
  const draft = start.with === undefined || start.with === was.partner ? was : retarget(was, start.with);
  if (start.want === undefined || draft.get.props.includes(start.want)) return draft;
  return { ...draft, get: { ...draft.get, props: [...draft.get.props, start.want] } };
}

function stillHeld(state: MonoState, seat: number, side: Side): Side {
  const count = (cards: Deck[], d: Deck) => cards.filter((x) => x === d).length;
  return {
    cash: side.cash,
    props: side.props.filter((i) => state.props[i]!.owner === seat),
    free: side.free.filter((d, i) => count(side.free.slice(0, i), d) < count(state.players[seat].free, d)),
  };
}

export function currentDraft(state: MonoState, seat: number, others: number[], kept: Draft): Draft {
  if (!others.includes(kept.partner)) return blankDraft(others[0]);
  return { ...kept, give: stillHeld(state, seat, kept.give), get: stillHeld(state, kept.partner, kept.get) };
}
