import { useEffect, useMemo, useRef } from "react";
import { LightningIcon } from "@phosphor-icons/react";
import { NOW, nextMoves, sideAt, type Plan, type PlanMove, type Side } from "../../../convex/chess/plan";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Row = { ply: number; indent: number; moves: PlanMove[] };

const DEEPEST_INDENT = 4;

function rowsOf(plan: Plan): Row[] {
  const rows: Row[] = [];
  const grow = (first: PlanMove, ply: number, indent: number) => {
    const row: Row = { ply, indent, moves: [first] };
    rows.push(row);
    const others: { move: PlanMove; ply: number }[] = [];
    for (let next = nextMoves(plan, first.id); next.length; next = nextMoves(plan, next[0].id)) {
      const at = ply + row.moves.length;
      others.push(...next.slice(1).map((move) => ({ move, ply: at })));
      row.moves.push(next[0]);
    }
    for (const other of others) grow(other.move, other.ply, indent + 1);
  };
  for (const move of nextMoves(plan, NOW)) grow(move, plan.ply, 0);
  return rows;
}

const numberAt = (ply: number) => `${Math.floor(ply / 2) + 1}${sideAt(ply) === "w" ? "." : "…"}`;

export function PlanTree({ plan, at, me, onGo }: { plan: Plan; at: number; me: Side | null; onGo: (id: number) => void }) {
  const rows = useMemo(() => rowsOf(plan), [plan]);
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const chip = list.current?.querySelector<HTMLElement>("[data-current]");
    const panel = list.current?.parentElement;
    if (!chip || !panel) return;
    const [c, p] = [chip.getBoundingClientRect(), panel.getBoundingClientRect()];
    if (c.top < p.top) panel.scrollBy({ top: c.top - p.top });
    else if (c.bottom > p.bottom) panel.scrollBy({ top: c.bottom - p.bottom });
  }, [at, rows]);
  return (
    <ol ref={list} aria-label="Lines" className="font-display text-callout tabular-nums">
      {rows.map(({ ply, indent, moves }) => (
        <li
          key={moves[0].id}
          className={cn("flex flex-wrap items-center", indent > 0 && "border-l-2 border-border pl-2")}
          style={{ marginLeft: Math.min(indent, DEEPEST_INDENT) * 14 }}
        >
          {moves.map((m, i) => (
            <span key={m.id} className="flex items-center">
              {(i === 0 || sideAt(ply + i) === "w") && <span className="pr-0.5 text-muted-foreground">{numberAt(ply + i)}</span>}
              <PlanChip move={m} mine={sideAt(ply + i) === me} current={m.id === at} onGo={onGo} />
            </span>
          ))}
        </li>
      ))}
    </ol>
  );
}

function PlanChip({ move, mine, current, onGo }: { move: PlanMove; mine: boolean; current: boolean; onGo: (id: number) => void }) {
  return (
    <Button
      variant="bare"
      size="chip"
      data-current={current || undefined}
      data-auto={move.auto}
      aria-current={current ? "step" : undefined}
      aria-label={move.auto ? `${move.san}, plays itself` : move.san}
      onClick={() => onGo(move.id)}
      className="min-w-11 justify-center"
    >
      <span
        className={cn(
          "flex items-center gap-0.5 rounded-sm px-1.5 py-0.5",
          mine ? "font-semibold" : "text-muted-foreground",
          current && "bg-primary text-primary-foreground",
        )}
      >
        {move.auto && <LightningIcon weight="fill" size={14} className={cn(!current && "text-primary")} />}
        {move.san}
      </span>
    </Button>
  );
}
