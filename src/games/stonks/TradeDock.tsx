import { useState } from "react";
import { useNavigate } from "react-router";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { CaretUpDownIcon } from "@phosphor-icons/react";
import { api } from "../../../convex/_generated/api";
import { display, type Market } from "../../../convex/stonks/market";
import { roomFor, ruledOut } from "../../../convex/stonks/rules";
import { timeLeft } from "../../../convex/stonks/state";
import { MIN_ORDER, opens, type Side } from "../../../convex/stonks/trade";
import { AmountSheet } from "@/components/AmountSheet";
import { ListRow } from "@/components/ListRow";
import { Group } from "@/components/parts";
import { Segmented } from "@/components/Segmented";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import { useNow } from "@/lib/time";
import { sfx } from "@/sound";
import { stockPath, useBook, type GameId } from "./book";
import { frac, price, shareCount, unitOf } from "./format";
import { PINNED_DOCK } from "./skeletons";
import { reaches, VERB, whenFills, type Portfolio } from "./Trade";

type Quote = NonNullable<FunctionReturnType<typeof api.stonks.quote>>;

const MORE: Record<Side, string> = { buy: "Buy more", short: "Short more", sell: "Sell", cover: "Cover" };

export function TradeDock({ symbol, quote, me, market }: { symbol: string; quote: Quote; me: Portfolio; market: Market }) {
  const [side, setSide] = useState<Side | null>(null);
  const { rules } = me;
  const held = me.positions.find((p) => p.symbol === symbol);
  const waiting = me.waiting.filter((o) => o.symbol === symbol).reduce((n, o) => n + (o.dollars ?? 0), 0);
  const room = roomFor(rules, me.worth, held?.value ?? 0) - waiting;
  const free = Math.min(me.free, room);
  const allowed = (s: Side) => !(s === "short" && !rules.shorts && !held);
  const sides = (
    held === undefined ? (["buy", "short"] as const) : held.shares > 0 ? (["sell", "buy"] as const) : (["cover", "short"] as const)
  ).filter(allowed);
  const opening = sides.find(opens);
  const cantOpen =
    (opening && ruledOut(rules, opening, { ...quote, symbol })) ??
    (me.free < MIN_ORDER ? "Nothing free to invest" : room < MIN_ORDER ? "That's the most this game allows in one stock" : null);
  const blocked = quote.rate === undefined ? "Waiting for an exchange rate" : cantOpen;
  return (
    <>
      <div className={`${PINNED_DOCK} z-10 flex-wrap bg-linear-to-t from-background from-70% to-transparent`}>
        <BookSwitch symbol={symbol} />
        {blocked && <p className="w-full text-center text-footnote font-semibold text-muted-foreground">{blocked}</p>}
        {sides.map((s, i) => (
          <Button
            key={s}
            size="xl"
            variant={i === 0 ? "default" : "secondary"}
            className="flex-1"
            disabled={quote.rate === undefined || (opens(s) && cantOpen !== null)}
            onClick={() => setSide(s)}
          >
            {held ? MORE[s] : VERB[s]}
          </Button>
        ))}
      </div>
      {side && (
        <TradeSheet
          symbol={symbol}
          side={side}
          last={quote.price}
          unit={unitOf(quote)}
          usd={quote.price * (quote.rate ?? 1)}
          free={free}
          held={held?.shares ?? 0}
          fee={rules.fee}
          extended={rules.extended}
          market={market}
          onClose={() => setSide(null)}
        />
      )}
    </>
  );
}

function BookSwitch({ symbol }: { symbol: string }) {
  const { game } = useBook();
  const navigate = useNavigate();
  const books = useQuery(api.stonks.books, {});
  const now = useNow(60_000);
  const [open, setOpen] = useState(false);
  const here = books?.find((b) => (b.game ?? undefined) === game);
  if (!books || books.length < 2 || !here) return null;
  const pick = (to: GameId) => {
    setOpen(false);
    if (to !== game) void navigate(stockPath(symbol, to), { replace: true });
  };
  return (
    <>
      <Button
        variant="ghost"
        className="-mb-2 h-11 w-full"
        aria-label={`Trading in ${here.name ?? "Practice"}`}
        onClick={() => setOpen(true)}
      >
        <span className="truncate">{here.name ?? "Practice"}</span>
        <CaretUpDownIcon weight="bold" aria-hidden />
      </Button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Trade in" closable>
        <Group>
          {books.map((b) => (
            <ListRow
              key={b.game ?? "practice"}
              size="lg"
              selected={b === here}
              aria-current={b === here || undefined}
              onClick={() => pick(b.game ?? undefined)}
              title={b.name ?? "Practice"}
              detail={b.endsAt === null ? undefined : timeLeft(b.endsAt, now)}
              trailing={<span className="text-callout font-semibold tabular-nums">{price(b.free)} free</span>}
            />
          ))}
        </Group>
      </Sheet>
    </>
  );
}

type When = "now" | "price";
const NUDGES = [-0.1, -0.05, 0.05, 0.1];
const rounded = (n: number) => Number(n.toPrecision(n >= 1000 ? 6 : 5));

function TradeSheet({
  symbol,
  side,
  last,
  unit,
  usd,
  free,
  held,
  fee,
  extended,
  market,
  onClose,
}: {
  symbol: string;
  side: Side;
  last: number;
  unit: string;
  usd: number;
  free: number;
  held: number;
  fee: number;
  extended: boolean;
  market: Market;
  onClose: () => void;
}) {
  const { game } = useBook();
  const order = useMutation(api.stonks.order);
  const closing = !opens(side);
  const max = closing ? 100 : Math.floor(free);
  const [submission] = useState(() => crypto.randomUUID());
  const [amount, setAmount] = useState(() => (closing ? 100 : Math.min(max, Math.max(MIN_ORDER, Math.round(free / 40) * 10))));
  const [when, setWhen] = useState<When>("now");
  const [target, setTarget] = useState(() => String(rounded(last)));
  const parsed = Number(target.replaceAll(",", ""));
  const trigger = when === "price" && parsed > 0 && parsed !== last ? parsed : undefined;
  const at = trigger ?? last;
  const usdAt = (usd / last) * at;
  const exactMax = amount >= max;
  const dollars = closing ? (Math.abs(held) * amount * usdAt) / 100 : exactMax ? free : amount;
  const shares = closing ? (Math.abs(held) * amount) / 100 : dollars / usdAt;
  const presets = closing
    ? [25, 50, 75].map((p) => ({ label: `${p}%`, value: p })).concat({ label: "All", value: 100 })
    : [10, 25, 50]
        .map((p) => ({ label: `${p}%`, value: Math.max(MIN_ORDER, Math.round((free * p) / 1000) * 10) }))
        .concat({ label: "Max", value: max });
  const snap = (v: number) => (closing || v >= max || v <= MIN_ORDER ? v : Math.round(v / 10) * 10);
  return (
    <AmountSheet
      open
      onClose={onClose}
      title={`${VERB[side]} ${display(symbol)}`}
      value={amount}
      onChange={setAmount}
      min={closing ? 1 : MIN_ORDER}
      max={max}
      snap={snap}
      presets={presets}
      display={price(dollars)}
      detail={`About ${shareCount(shares, symbol)} at ${price(at, unit)}`}
      confirm={`${VERB[side]} ${price(dollars)}`}
      onConfirm={async () => {
        await order({
          game,
          symbol,
          side,
          submission,
          trigger,
          ...(closing ? { shares: amount >= 100 ? undefined : shares } : { dollars: exactMax ? free : amount }),
        });
        sfx("place");
        onClose();
      }}
    >
      <Segmented
        label="When"
        value={when}
        onChange={setWhen}
        options={[
          { value: "now", label: "Now" },
          { value: "price", label: "At a price" },
        ]}
      />
      {when === "price" && (
        <div className="flex flex-col gap-2">
          <Input
            inputMode="decimal"
            enterKeyHint="done"
            aria-label="Price"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            className="h-12 rounded-md border-0 bg-muted text-center text-body font-semibold tabular-nums"
          />
          <div className="grid grid-cols-4 gap-2">
            {NUDGES.map((n) => (
              <Button key={n} variant="secondary" className="h-11 px-1" onClick={() => setTarget(String(rounded(last * (1 + n))))}>
                {n > 0 ? "+" : "−"}
                {Math.abs(n * 100)}%
              </Button>
            ))}
          </div>
        </div>
      )}
      <div className="flex items-center justify-between gap-3 text-footnote text-muted-foreground">
        <span>Fills</span>
        <span className="font-semibold">
          {trigger === undefined ? whenFills(market, extended) : reaches(trigger, trigger > last, unit)}
        </span>
      </div>
      {fee > 0 && (
        <div className="flex items-center justify-between text-footnote text-muted-foreground">
          <span>Fee, {frac(fee)}</span>
          <span className="font-semibold tabular-nums">{price(dollars * fee)}</span>
        </div>
      )}
    </AmountSheet>
  );
}
