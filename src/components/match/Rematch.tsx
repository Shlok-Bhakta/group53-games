import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { useMutation } from "convex/react";
import { ArrowsClockwiseIcon, PlayIcon } from "@phosphor-icons/react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import type { MatchView } from "../../../convex/matches";
import { MODES, flexibleSeats, matchPath, type ModeKey } from "../../../convex/modes";
import { Button } from "@/components/ui/button";
import { AsyncButton } from "@/components/AsyncButton";
import { ConfirmButton } from "@/components/ConfirmButton";
import { usePresence } from "@/presence";
import { listNames } from "@/lib/text";
import { cn } from "@/lib/utils";

const TIGHT_ON_ITS_SIDE = "phone-landscape:px-2 phone-landscape:text-callout";
const SWAPPED_BUTTONS_IGNORE_TAPS_MS = 500;

function useSettled(shown: string) {
  const [settled, setSettled] = useState(shown);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(shown), SWAPPED_BUTTONS_IGNORE_TAPS_MS);
    return () => clearTimeout(timer);
  }, [shown]);
  return settled === shown;
}

export function Rematch({ match, meId }: { match: MatchView; meId: Id<"users"> }) {
  const rematch = useMutation(api.matches.rematch);
  const join = useMutation(api.matches.join);
  const decline = useMutation(api.matches.decline);
  const cancel = useMutation(api.matches.cancel);
  const leave = useMutation(api.matches.leave);
  const startGame = useMutation(api.matches.startGame);
  const navigate = useNavigate();
  const { isOnline } = usePresence();
  const next = match.rematch;
  const status = next?.status;
  const mode = MODES[match.mode as ModeKey];
  const others = match.players.filter((p) => p.userId !== meId);
  const namesOf = (ids: Id<"users">[]) => listNames(ids.map((id) => match.players.find((p) => p.userId === id)?.name ?? "Someone"));
  const nextPath = next && matchPath({ _id: next.matchId, mode: match.mode });
  const imIn = !!next?.yes.includes(meId);
  const askedMe = status === "pending" && !!next?.waitingOn.includes(meId);
  const canStart = status === "pending" && next?.by === meId && flexibleSeats(match.mode) && next.yes.length >= mode.minPlayers;
  const passed = next ? others.map((p) => p.userId).filter((id) => !next.yes.includes(id) && !next.waitingOn.includes(id)) : [];
  const settled = useSettled([status, imIn, askedMe, canStart].join());
  const wrap = cn("mt-6 flex w-full flex-col gap-2.5", !settled && "pointer-events-none");

  const lastStatus = useRef(status);
  useEffect(() => {
    const justStarted = status === "accepted" && lastStatus.current !== "accepted";
    lastStatus.current = status;
    if (justStarted && imIn && nextPath) navigate(nextPath, { replace: true });
  }, [status, imIn, nextPath, navigate]);

  if (nextPath && status === "accepted") {
    return (
      <div className={wrap}>
        <Button size="xl" className="w-full" asChild>
          <Link to={nextPath}>
            <ArrowsClockwiseIcon weight="bold" /> {imIn ? "Go to the rematch" : "Watch the rematch"}
          </Link>
        </Button>
      </div>
    );
  }
  const whoPassed = passed.length > 0 && <p className="text-callout text-muted-foreground">{namesOf(passed)} passed on a rematch.</p>;
  if (next && status === "pending" && imIn) {
    const alone = next.yes.length === 1;
    const waitingFor = next.waitingOn.length ? namesOf(next.waitingOn) : `${mode.players - next.yes.length} more`;
    const callOff = () => cancel({ id: next.matchId });
    return (
      <div className={wrap}>
        <p className="font-semibold">
          {alone && next.waitingOn.length ? `Rematch sent to ${waitingFor}` : `You're in. Waiting for ${waitingFor}`}
        </p>
        {whoPassed}
        <div className="flex gap-2.5 *:flex-1">
          {next.by !== meId ? (
            <AsyncButton size="xl" variant="secondary" onClick={() => leave({ id: next.matchId })}>
              Leave
            </AsyncButton>
          ) : alone ? (
            <AsyncButton size="xl" variant="secondary" onClick={callOff}>
              Cancel
            </AsyncButton>
          ) : (
            <ConfirmButton
              trigger={
                <Button size="xl" variant="secondary" className={TIGHT_ON_ITS_SIDE}>
                  Cancel
                </Button>
              }
              title="Cancel the rematch?"
              detail="Everyone who's in is sent back."
              keep="Keep it"
              confirm="Cancel rematch"
              onConfirm={callOff}
            />
          )}
          {canStart && (
            <AsyncButton
              size="xl"
              className={TIGHT_ON_ITS_SIDE}
              icon={<PlayIcon weight="fill" className="phone-landscape:hidden" />}
              onClick={() => startGame({ id: next.matchId })}
            >
              Start with {next.yes.length}
            </AsyncButton>
          )}
        </div>
      </div>
    );
  }
  if (next && askedMe) {
    return (
      <div className={wrap}>
        <p className="font-semibold">
          {namesOf([next.by])} wants a rematch{next.yes.length > 1 ? ` (${next.yes.length}/${match.players.length} in)` : ""}
        </p>
        {whoPassed}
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
  const stillHere = others.filter((p) => isOnline(p.userId));
  return (
    <div className={wrap}>
      {whoPassed ||
        (stillHere.length > 0 && (
          <p className="flex items-center justify-center gap-2 text-footnote text-muted-foreground">
            <span className="size-2 rounded-full bg-online" />
            {stillHere.length === others.length
              ? others.length === 1
                ? `${others[0].name} is still here`
                : "Everyone's still here"
              : `${listNames(stillHere.map((p) => p.name))} still here`}
          </p>
        ))}
      <AsyncButton size="xl" className="w-full" icon={<ArrowsClockwiseIcon weight="bold" />} onClick={() => rematch({ id: match._id })}>
        Rematch
      </AsyncButton>
    </div>
  );
}
