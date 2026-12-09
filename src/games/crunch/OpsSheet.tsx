import { useState } from "react";
import { CheckIcon, PlusIcon } from "@phosphor-icons/react";
import type { MatchView } from "../../../convex/matches";
import {
  MAX_WALLS,
  OPS,
  OP_KEYS,
  SPRINT_MIN,
  alive,
  cantOp,
  lastSprint,
  opCost,
  pushTake,
  type Action,
  type CrunchState,
  type Desk,
  type OpKey,
} from "../../../convex/crunch/engine";
import { clock, short } from "../../../convex/crunch/text";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { seatColor } from "@/games/seats";
import { cn } from "@/lib/utils";
import { OP_BRIEF } from "./brief";
import { DayBar, Mins, OpIcon } from "./parts";

const ATTACKS = OP_KEYS.filter((k) => OPS[k].target);

export function OpsSheet({
  open,
  onClose,
  match,
  state,
  seat,
  desk,
  linesOf,
  go,
}: {
  open: boolean;
  onClose: () => void;
  match: MatchView;
  state: CrunchState;
  seat: number;
  desk: Desk;
  linesOf: (seat: number) => number;
  go: (actions: Action[], sound?: "place" | "recall") => boolean;
}) {
  const rivals = alive(state)
    .filter((i) => i !== seat)
    .sort((a, b) => linesOf(b) - linesOf(a));
  const [picked, setPicked] = useState<number | null>(null);
  const lined = desk.ops.findIndex((o) => o.op !== "firewall");
  const aimed = lined >= 0 ? desk.ops[lined].target : null;
  const target = aimed ?? (picked !== null && rivals.includes(picked) ? picked : (rivals[0] ?? -1));
  const walls = desk.ops.flatMap((o, at) => (o.op === "firewall" ? [at] : []));
  const shown = lastSprint(state) ? ATTACKS.filter((k) => k === "push") : ATTACKS;
  const lineUp = (op: OpKey, at: number) => go([{ t: "op", op, target: at }], "place");
  const cancel = (at: number) => go([{ t: "unop", at }], "recall");
  const wallCost = opCost(state, desk, seat, "firewall", -1);
  const noWall = cantOp(state, desk, seat, "firewall", -1);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Ops"
      closable
      pinned={
        <div className="px-4 pb-3" data-ops={desk.ops.length} data-ops-left={desk.left}>
          <DayBar left={desk.left} full={Math.max(SPRINT_MIN, desk.left)} />
        </div>
      }
    >
      <section className="flex flex-col gap-2" aria-label="Hit someone">
        <div className="-mx-1 flex gap-2 overflow-x-auto px-1 py-1" role="radiogroup" aria-label="Aim at">
          {rivals.map((i) => {
            const from = Math.min(...shown.map((op) => opCost(state, desk, seat, op, i)));
            return (
              <Button
                key={i}
                variant="bare"
                size="choice"
                role="radio"
                aria-checked={i === target}
                aria-label={`${match.players[i].name}, ${short(linesOf(i))} lines, ops from ${from} minutes`}
                disabled={aimed !== null && i !== aimed}
                onClick={() => setPicked(i)}
                className={cn(
                  "w-20 shrink-0 items-center gap-1 px-1 py-2",
                  i === target ? "bg-primary/15 ring-2 ring-primary ring-inset" : "bg-muted/60",
                )}
              >
                <PlayerAvatar player={match.players[i]} size={36} seat={seatColor(match.players[i])} />
                <span className="w-full truncate text-center text-footnote">{match.players[i].name}</span>
                <span className="font-display text-caption text-muted-foreground tabular-nums">{short(linesOf(i))}</span>
                <Mins min={from} className="text-caption font-normal" />
              </Button>
            );
          })}
        </div>
        {target >= 0 && (
          <div className="grid grid-cols-2 gap-2">
            {shown.map((op) => {
              const queued = lined >= 0 && desk.ops[lined].op === op;
              const no = queued ? null : cantOp(state, desk, seat, op, target);
              const cost = queued ? desk.ops[lined].cost : opCost(state, desk, seat, op, target);
              const take = op === "push" ? pushTake(state, seat, target) : 0;
              return (
                <Button
                  key={op}
                  variant="secondary"
                  size="choice"
                  disabled={!!no}
                  aria-pressed={queued}
                  data-op={op}
                  data-cost={cost}
                  aria-label={`${OPS[op].name} on ${match.players[target].name}, ${cost} minutes. ${OPS[op].text}`}
                  onClick={() => (queued ? cancel(lined) : lineUp(op, target))}
                  className={cn(
                    "h-24 items-stretch justify-start gap-1 px-3 py-2.5 text-left whitespace-normal",
                    queued && "bg-primary/15 ring-2 ring-primary ring-inset",
                  )}
                >
                  <span className="flex items-center justify-between">
                    <OpIcon op={op} size={26} className="text-[var(--tile-hit)]" />
                    {queued ? (
                      <CheckIcon weight="bold" className="size-5 text-primary" aria-hidden="true" />
                    ) : (
                      <Mins min={cost} className="font-display text-callout" />
                    )}
                  </span>
                  <span className="text-callout font-semibold">{OPS[op].name}</span>
                  <span className={cn("text-caption font-normal", no && lined < 0 ? "text-destructive" : "text-muted-foreground")}>
                    {no && lined < 0
                      ? no
                      : queued
                        ? `${clock(cost)} booked`
                        : take > 0
                          ? `${OP_BRIEF[op]}, ${short(take)} last sprint`
                          : OP_BRIEF[op]}
                  </span>
                </Button>
              );
            })}
          </div>
        )}
      </section>
      <section className="flex items-center gap-3 rounded-lg bg-secondary py-1.5 pr-1.5 pl-3" aria-label="Defend">
        <OpIcon op="firewall" size={26} className="text-[var(--tile-green)]" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-callout font-semibold">{OPS.firewall.name}</span>
          <span className="flex items-center gap-1 text-caption text-muted-foreground">
            {OP_BRIEF.firewall}
            <Mins min={wallCost} />
          </span>
        </span>
        {Array.from({ length: MAX_WALLS }, (_, k) => {
          const up = k < walls.length;
          return (
            <Button
              key={k}
              variant="bare"
              size="icon-square"
              aria-pressed={up}
              aria-label={up ? `Cancel ${OPS.firewall.name}` : `${OPS.firewall.name}, ${wallCost} minutes`}
              data-op={!up && k === walls.length ? "firewall" : undefined}
              data-wall={up || undefined}
              disabled={!up && (k > walls.length || !!noWall)}
              onClick={() => (up ? cancel(walls[k]) : lineUp("firewall", -1))}
              className={cn(up ? "bg-[var(--tile-green)]/20 text-[var(--tile-green)]" : "bg-background text-muted-foreground")}
            >
              {up ? <OpIcon op="firewall" size={22} /> : <PlusIcon weight="bold" />}
            </Button>
          );
        })}
      </section>
    </Sheet>
  );
}
