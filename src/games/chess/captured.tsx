import { cn } from "@/lib/utils";
import type { Kind } from "../../../convex/chess/review";

const OUTLINE =
  "[filter:drop-shadow(1px_0_0_var(--foreground))_drop-shadow(-1px_0_0_var(--foreground))_drop-shadow(0_1px_0_var(--foreground))_drop-shadow(0_-1px_0_var(--foreground))]";
const ORDER: Kind[] = ["p", "n", "b", "r", "q"];
const NAMES: Record<Kind, string> = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen" };

export function CapturedPieces({ kinds, color, balance }: { kinds: Kind[]; color: "w" | "b"; balance: number }) {
  const groups = ORDER.map((k) => ({ kind: k, count: kinds.filter((x) => x === k).length })).filter((g) => g.count > 0);
  const label = groups.map((g) => `${g.count} ${NAMES[g.kind]}${g.count > 1 ? "s" : ""}`).join(", ");
  return (
    <span className="flex h-5 min-w-0 items-center gap-1" aria-label={`Took ${label}`} data-captured={kinds.length}>
      {groups.map((g) => (
        <span key={g.kind} className="flex shrink-0 items-center">
          {Array.from({ length: g.count }, (_, i) => (
            <img
              key={i}
              src={`/pieces/${color}${g.kind.toUpperCase()}.svg`}
              alt=""
              className={cn("-ml-2.5 size-5 first:ml-0", color === "b" && OUTLINE)}
              draggable={false}
            />
          ))}
        </span>
      ))}
      {balance > 0 && <span className="ml-0.5 font-semibold tabular-nums text-muted-foreground">+{balance}</span>}
    </span>
  );
}
