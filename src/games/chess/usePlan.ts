import { useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { Chess } from "chess.js";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { checkedPlan, emptyPlan, planAt, type Plan, type Side } from "../../../convex/chess/plan";
import { errorText } from "@/lib/errors";

export type Planning = { plan: Plan | null; setPlan: (plan: Plan) => void };

export function useSavedPlan(id: Id<"matches">, lans: string[], me: Side | null): Planning {
  const saved = useQuery(api.chess.plan, me ? { id } : "skip");
  const save = useMutation(api.chess.savePlan).withOptimisticUpdate((store, { id, plan }) => store.setQuery(api.chess.plan, { id }, plan));
  const plan = useMemo(() => (saved === undefined ? null : planAt(saved ?? emptyPlan(lans.length), lans, me)), [saved, lans, me]);
  return { plan, setPlan: (plan) => void save({ id, plan }).catch((err: unknown) => toast.error(errorText(err))) };
}

export function useScratchPlan(lans: string[]): Planning {
  const [scratch, setPlan] = useState(() => emptyPlan(lans.length));
  const plan = useMemo(() => planAt(scratch, lans, null), [scratch, lans]);
  return { plan, setPlan };
}

const KEPT = "chess-analysis";

function keptPlan(): Plan {
  try {
    const kept = JSON.parse(localStorage.getItem(KEPT) ?? "null") as Plan | null;
    return kept ? checkedPlan(kept, new Chess().fen(), null) : emptyPlan(0);
  } catch {
    return emptyPlan(0);
  }
}

export function useKeptPlan(): Planning {
  const [plan, keep] = useState(keptPlan);
  return {
    plan,
    setPlan: (next) => {
      keep(next);
      localStorage.setItem(KEPT, JSON.stringify(next));
    },
  };
}
