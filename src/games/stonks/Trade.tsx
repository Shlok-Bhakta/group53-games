import { useEffect, useRef } from "react";
import { Link } from "react-router";
import type { FunctionReturnType } from "convex/server";
import { toast } from "sonner";
import { CaretRightIcon } from "@phosphor-icons/react";
import type { api } from "../../../convex/_generated/api";
import { display, type Market } from "../../../convex/stonks/market";
import type { Side } from "../../../convex/stonks/trade";
import { sfx } from "@/sound";
import { Change } from "./bits";
import { opensAt, price } from "./format";
import { MONEY_CARD, S } from "./skeletons";
import { Ticker } from "./Ticker";
import { useBook } from "./book";

export type Portfolio = NonNullable<FunctionReturnType<typeof api.stonks.portfolio>>;
export type Crew = FunctionReturnType<typeof api.stonks.crew>;
export type Trades = FunctionReturnType<typeof api.stonks.trades>;
export type Holders = FunctionReturnType<typeof api.stonks.holders>;

export const VERB: Record<Side, string> = { buy: "Buy", sell: "Sell", short: "Short", cover: "Cover" };
export const DID: Record<Side, string> = { buy: "bought", sell: "sold", short: "shorted", cover: "covered" };

export const reaches = (trigger: number, above: boolean, unit: string) => `When it ${above ? "rises" : "falls"} to ${price(trigger, unit)}`;

export function whenFills(m: Market, extended: boolean) {
  const afterHours = extended && (m.clock?.state === "pre" || m.clock?.state === "post");
  if (m.open || afterHours) return m.late ? `Next trade, about ${m.late} min` : "Next trade";
  return m.clock ? `At the open, ${opensAt(m.clock.nextOpen)}` : "When it next trades";
}

export function useFillNotice(me: Portfolio | null | undefined) {
  const seen = useRef<string | null | undefined>(undefined);
  const fill = me?.lastFill;
  const loaded = me !== undefined;
  useEffect(() => {
    if (!loaded) return;
    const id = fill?.id ?? null;
    if (seen.current === undefined || id === seen.current) return void (seen.current = id);
    seen.current = id;
    if (!fill) return;
    sfx("land");
    toast.success(
      `${DID[fill.side][0].toUpperCase()}${DID[fill.side].slice(1)} ${price(fill.amount)} of ${display(fill.symbol)} at ${price(fill.price, fill.currency)}`,
    );
  }, [fill, loaded]);
}

export function Money({ me, crew }: { me: Portfolio; crew: Crew }) {
  const book = useBook();
  const place = crew.findIndex((c) => c.me) + 1;
  const mine = crew.find((c) => c.me);
  return (
    <section aria-label="Your money" data-slot="card" className={MONEY_CARD}>
      <div className={`flex ${S.heroTop} items-center justify-between gap-3`}>
        <span className="text-callout font-semibold text-muted-foreground">Your money</span>
        {mine && (
          <Link
            to={book.player(mine.userId)}
            aria-label="Your profile"
            className="-mr-1 flex h-11 items-center gap-0.5 pl-3 text-footnote font-medium text-muted-foreground active:scale-[0.97]"
          >
            {crew.length > 1 ? `#${place} of ${crew.length}` : "Your profile"}
            <CaretRightIcon weight="bold" aria-hidden />
          </Link>
        )}
      </div>
      <div className={`flex ${S.heroPrice} items-center font-display text-title-lg`}>
        <Ticker value={me.worth} text={price(me.worth)} />
      </div>
      <div className={`flex ${S.heroLine} items-center`}>
        <Change change={me.gain} base={me.start} label={me.name ? "This game" : "All time"} />
      </div>
      <div className={`flex ${S.heroLine} items-center text-footnote text-muted-foreground`}>
        {me.trading ? `${price(Math.max(0, me.free))} free to invest` : "Cashed out"}
        {me.cash < 0 && me.rules.leverage > 1 ? ` · ${price(-me.cash)} borrowed` : ""}
      </div>
    </section>
  );
}
