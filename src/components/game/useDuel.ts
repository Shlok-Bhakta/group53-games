import type { OptimisticLocalStore } from "convex/browser";
import { toast } from "sonner";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import type { MatchView } from "../../../convex/matches";
import { errorText } from "@/lib/errors";

export function seatsOf(match: MatchView, meId: Id<"users"> | undefined) {
  const mine = match.players.findIndex((p) => p.userId === meId);
  const near = Math.max(0, mine);
  return { mine: mine < 0 ? null : mine, near, far: 1 - near };
}

export const missedTheEnd = (match: MatchView, meId: Id<"users"> | undefined) =>
  match.status === "finished" && seatsOf(match, meId).mine !== null && !match.endSeen?.includes(meId!);

export function playAhead(store: OptimisticLocalStore, id: Id<"matches">, next: (match: MatchView) => unknown) {
  const match = store.getQuery(api.matches.get, { id });
  if (!match) return;
  try {
    const turn = match.players.find((p) => p.userId !== match.turn)?.userId;
    store.setQuery(api.matches.get, { id }, { ...match, state: next(match), turn });
  } catch {
    return;
  }
}

export const sayWhy = (err: unknown) => void toast.error(errorText(err));
