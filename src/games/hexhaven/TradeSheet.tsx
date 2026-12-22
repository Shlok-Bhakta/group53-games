import { useState, type Dispatch, type SetStateAction } from "react";
import { noHand, type Hand } from "../../../convex/hexhaven/board";
import { bankOf, cantAccept, cantOffer, cantTrade, rateFor, type HexState, type Offer } from "../../../convex/hexhaven/engine";
import { handText, resName } from "../../../convex/hexhaven/text";
import type { MatchView } from "../../../convex/matches";
import { AsyncButton } from "@/components/AsyncButton";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { SectionTitle } from "@/components/parts";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { seatColor } from "@/games/seats";
import { cn } from "@/lib/utils";
import { Counts, ResPicker, useHexMove } from "./parts";

export const offersFor = (s: HexState, seat: number) =>
  s.offers.filter((o) => o.from !== seat && (o.to === seat || (o.to < 0 && !o.no.includes(seat))));

type OfferDraft = { to: number; give: Hand; get: Hand };
export const blankOffer = (to = -1): OfferDraft => ({ to, give: noHand(), get: noHand() });

export function TradeSheet({
  open,
  onClose,
  match,
  state,
  seat,
  draft,
  onDraft,
}: {
  open: boolean;
  onClose: () => void;
  match: MatchView;
  state: HexState;
  seat: number;
  draft: OfferDraft;
  onDraft: Dispatch<SetStateAction<OfferDraft>>;
}) {
  const toMe = offersFor(state, seat);
  const fromMe = state.offers.filter((o) => o.from === seat);
  const closed = cantTrade(state);
  const bank = state.current === seat && state.phase.k === "main";
  return (
    <Sheet open={open} onClose={onClose} title="Trade" closable>
      {toMe.map((o) => (
        <OfferCard key={o.id} o={o} state={state} match={match} seat={seat} />
      ))}
      {fromMe.map((o) => (
        <OfferCard key={o.id} o={o} state={state} match={match} seat={seat} />
      ))}
      {closed ? (
        <p className="py-2 text-center text-callout text-muted-foreground">{closed}</p>
      ) : (
        <>
          {bank && <BankTrade match={match} state={state} seat={seat} />}
          <NewOffer match={match} state={state} seat={seat} draft={draft} onDraft={onDraft} />
        </>
      )}
    </Sheet>
  );
}

function OfferCard({ o, state, match, seat }: { o: Offer; state: HexState; match: MatchView; seat: number }) {
  const act = useHexMove(match._id, state.seq);
  const mine = o.from === seat;
  const them = match.players[mine ? o.to : o.from];
  const why = mine ? null : cantAccept(state, seat, o);
  return (
    <section
      data-offer={o.id}
      className="flex flex-col gap-3 rounded-lg bg-muted/50 p-3"
      aria-label={mine ? "Your offer" : `${match.players[o.from].name}'s offer`}
    >
      <div className="flex items-center gap-2">
        {them ? <PlayerAvatar player={them} size={32} seat={seatColor(them)} /> : null}
        <span className="font-semibold">
          {mine ? (o.to >= 0 ? `You offered ${them.name}` : "You offered everyone") : `${match.players[o.from].name} offers`}
        </span>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-callout">
        <dt className="text-muted-foreground">{mine ? "You give" : "You get"}</dt>
        <dd>{handText(o.give)}</dd>
        <dt className="text-muted-foreground">{mine ? "You get" : "You give"}</dt>
        <dd>{handText(o.get)}</dd>
        {o.no.length > 0 && (
          <>
            <dt className="text-muted-foreground">Declined</dt>
            <dd className="flex flex-wrap gap-x-3 gap-y-1" data-declined={o.no.join(",")}>
              {o.no.map((i) => (
                <span key={i} className="flex items-center gap-1">
                  <PlayerAvatar player={match.players[i]} size={20} seat={seatColor(match.players[i])} />
                  {match.players[i].name}
                </span>
              ))}
            </dd>
          </>
        )}
      </dl>
      {mine ? (
        <AsyncButton variant="secondary" className="h-11 w-full" onClick={() => act({ k: "withdraw", id: o.id })}>
          Withdraw
        </AsyncButton>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2">
            <AsyncButton variant="secondary" className="h-11" onClick={() => act({ k: "reject", id: o.id })}>
              Decline
            </AsyncButton>
            <AsyncButton className="h-11" disabled={!!why} onClick={() => act({ k: "accept", id: o.id })}>
              Accept
            </AsyncButton>
          </div>
          {why && <p className="text-footnote text-muted-foreground">{why}</p>}
        </>
      )}
    </section>
  );
}

function BankTrade({ match, state, seat }: { match: MatchView; state: HexState; seat: number }) {
  const act = useHexMove(match._id, state.seq);
  const hand = state.players[seat].res;
  const bank = bankOf(state);
  const rates = hand.map((_, r) => rateFor(state, seat, r));
  const [give, setGive] = useState(() =>
    Math.max(
      0,
      rates.findIndex((n, r) => hand[r] >= n),
    ),
  );
  const [get, setGet] = useState(give === 0 ? 4 : 0);
  const n = rates[give];
  const why =
    hand[give] < n
      ? `You need ${n} ${resName(give)}.`
      : give === get
        ? "Pick something else to get."
        : bank[get] < 1
          ? "The bank's out of that."
          : null;
  return (
    <section className="flex flex-col gap-2" aria-label="Trade with the bank">
      <SectionTitle>With the bank</SectionTitle>
      <span className="px-1 text-footnote text-muted-foreground">Give</span>
      <ResPicker label="Give the bank" value={give} onChange={setGive} note={(r) => `${rates[r]}:1`} />
      <span className="px-1 text-footnote text-muted-foreground">Get</span>
      <ResPicker label="Get from the bank" value={get} onChange={setGet} disabled={(r) => r === give} />
      <AsyncButton size="xl" className="w-full" disabled={!!why} onClick={() => act({ k: "bank", give, get })}>
        {`Trade ${n} ${resName(give)} for 1 ${resName(get)}`}
      </AsyncButton>
      {why && <p className="text-center text-footnote text-muted-foreground">{why}</p>}
    </section>
  );
}

function NewOffer({
  match,
  state,
  seat,
  draft,
  onDraft,
}: {
  match: MatchView;
  state: HexState;
  seat: number;
  draft: OfferDraft;
  onDraft: Dispatch<SetStateAction<OfferDraft>>;
}) {
  const act = useHexMove(match._id, state.seq);
  const others = state.players.flatMap((p, i) => (i !== seat && !p.out ? [i] : []));
  const { to: partner, give, get } = draft.to < 0 || others.includes(draft.to) ? draft : blankOffer();
  const why = cantOffer(state, seat, partner, give, get);
  const name = (i: number) => match.players[i]?.name ?? "Someone";
  return (
    <section className="flex flex-col gap-2" aria-label="New offer">
      <SectionTitle>With the others</SectionTitle>
      {others.length > 0 && (
        <div className="-mx-1 flex gap-2 overflow-x-auto p-1" role="radiogroup" aria-label="Offer to">
          {[-1, ...others].map((i) => (
            <Button
              key={i}
              variant="bare"
              size="chip"
              role="radio"
              aria-checked={partner === i}
              onClick={() => partner !== i && onDraft({ to: i, give, get })}
              className={cn(
                "shrink-0 gap-2 rounded-full py-1 pr-3 transition-colors duration-150",
                i < 0 ? "pl-3" : "pl-1",
                partner === i ? "bg-primary text-primary-foreground" : "bg-muted",
              )}
            >
              {i >= 0 && <PlayerAvatar player={match.players[i]} size={32} seat={seatColor(match.players[i])} />}
              <span className="font-semibold">{i < 0 ? "Anyone" : name(i)}</span>
            </Button>
          ))}
        </div>
      )}
      <span className="px-1 text-footnote text-muted-foreground">You give</span>
      <Counts label="You give" value={give} max={state.players[seat].res} onChange={(next) => onDraft({ to: partner, give: next, get })} />
      <span className="px-1 text-footnote text-muted-foreground">You get</span>
      <Counts label="You get" value={get} onChange={(next) => onDraft({ to: partner, give, get: next })} />
      <AsyncButton
        size="xl"
        className="w-full"
        disabled={!!why}
        onClick={() =>
          act({ k: "offer", to: partner, give, get }).then(() => onDraft((now) => (now === draft ? blankOffer(partner) : now)))
        }
      >
        {partner < 0 ? "Offer to everyone" : `Send to ${name(partner)}`}
      </AsyncButton>
      {why && (give.some((n) => n) || get.some((n) => n)) ? <p className="text-center text-footnote text-muted-foreground">{why}</p> : null}
    </section>
  );
}
