import { useEffect, useRef } from "react";
import { Link, useNavigate } from "react-router";
import { useMutation } from "convex/react";
import { ArrowsClockwiseIcon } from "@phosphor-icons/react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import type { MatchView } from "../../../convex/matches";
import { flexibleSeats, matchPath, modePath, type ModeKey } from "../../../convex/modes";
import { Button } from "@/components/ui/button";
import { AsyncButton } from "@/components/AsyncButton";
import { usePresence } from "@/presence";
import { listNames } from "@/lib/text";

const TIGHT_ON_ITS_SIDE = "phone-landscape:px-2 phone-landscape:text-callout";
const WRAP = "mt-6 flex w-full flex-col gap-2.5";

export function Rematch({ match, meId }: { match: MatchView; meId: Id<"users"> }) {
  const rematch = useMutation(api.matches.rematch);
  const join = useMutation(api.matches.join);
  const decline = useMutation(api.matches.decline);
  const cancel = useMutation(api.matches.cancel);
  const leave = useMutation(api.matches.leave);
  const navigate = useNavigate();
  const { isOnline } = usePresence();
  const next = match.rematch;
  const others = match.players.filter((p) => p.userId !== meId);
  const nameOf = (id: Id<"users">) => match.players.find((p) => p.userId === id)?.name ?? "Someone";
  const nextPath = next && matchPath({ _id: next.matchId, mode: match.mode });
  const imIn = !!next?.yes.includes(meId);
  const status = next?.status;

  const lastStatus = useRef(status);
  useEffect(() => {
    const justStarted = status === "accepted" && lastStatus.current !== "accepted";
    lastStatus.current = status;
    if (justStarted && imIn && nextPath) navigate(nextPath, { replace: true });
  }, [status, imIn, nextPath, navigate]);

  if (nextPath && status === "accepted") {
    return (
      <div className={WRAP}>
        <Button size="xl" className="w-full" asChild>
          <Link to={nextPath}>
            <ArrowsClockwiseIcon weight="bold" /> Go to the rematch
          </Link>
        </Button>
      </div>
    );
  }
  if (next && nextPath && status === "pending" && imIn) {
    const waitingOn = next.waitingOn.length ? listNames(next.waitingOn.map(nameOf)) : "one more";
    return (
      <div className={WRAP}>
        <p className="font-semibold">{next.yes.length === 1 ? `Rematch sent to ${waitingOn}` : `You're in. Waiting for ${waitingOn}`}</p>
        <div className="flex gap-2.5 *:flex-1">
          <AsyncButton
            size="xl"
            variant="secondary"
            className={TIGHT_ON_ITS_SIDE}
            onClick={() => (next.by === meId ? cancel : leave)({ id: next.matchId })}
          >
            Cancel
          </AsyncButton>
          {next.by === meId && flexibleSeats(match.mode) && next.yes.length > 1 && (
            <Button size="xl" className={TIGHT_ON_ITS_SIDE} asChild>
              <Link to={nextPath}>Start early</Link>
            </Button>
          )}
        </div>
      </div>
    );
  }
  if (next && status === "pending" && next.waitingOn.includes(meId)) {
    return (
      <div className={WRAP}>
        <p className="font-semibold">
          {nameOf(next.by)} wants a rematch{next.yes.length > 1 ? ` (${next.yes.length}/${match.players.length} in)` : ""}
        </p>
        <div className="grid grid-cols-[auto_1fr] gap-2.5">
          <AsyncButton size="xl" variant="secondary" className={TIGHT_ON_ITS_SIDE} onClick={() => decline({ id: next.matchId })}>
            No thanks
          </AsyncButton>
          <AsyncButton
            size="xl"
            className={TIGHT_ON_ITS_SIDE}
            icon={<ArrowsClockwiseIcon weight="bold" className="phone-landscape:hidden" />}
            onClick={() => join({ id: next.matchId })}
          >
            Accept rematch
          </AsyncButton>
        </div>
      </div>
    );
  }
  if (next?.declinedBy && next.declinedBy !== meId) {
    return (
      <div className={WRAP}>
        <p className="text-callout text-muted-foreground">{nameOf(next.declinedBy)} passed on a rematch.</p>
        <Button size="xl" className="w-full" onClick={() => navigate(modePath(match.mode as ModeKey))}>
          New game
        </Button>
      </div>
    );
  }
  const stillHere = others.filter((p) => isOnline(p.userId));
  return (
    <div className={WRAP}>
      {stillHere.length > 0 && (
        <p className="flex items-center justify-center gap-2 text-footnote text-muted-foreground">
          <span className="size-2 rounded-full bg-online" />
          {stillHere.length === others.length
            ? others.length === 1
              ? `${others[0].name} is still here`
              : "Everyone's still here"
            : `${listNames(stillHere.map((p) => p.name))} still here`}
        </p>
      )}
      <AsyncButton size="xl" className="w-full" icon={<ArrowsClockwiseIcon weight="bold" />} onClick={() => rematch({ id: match._id })}>
        Rematch
      </AsyncButton>
    </div>
  );
}
