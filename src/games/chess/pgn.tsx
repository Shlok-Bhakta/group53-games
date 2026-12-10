import { toast } from "sonner";
import { CopyIcon, DownloadSimpleIcon } from "@phosphor-icons/react";
import type { ClassicState } from "../../../convex/chess";
import type { MatchView } from "../../../convex/matches";
import { matchPath } from "../../../convex/modes";
import { pgnOf } from "../../../convex/chess/pgn";
import { Button } from "@/components/ui/button";
import { reasonText } from "@/lib/text";
import type { ChessReview } from "./review";

export function pgnOfMatch(match: MatchView, review: ChessReview | null) {
  const state = match.state as ClassicState;
  const name = (color: string) => match.players.find((p) => p.color === color)?.name ?? "?";
  const winner = match.result?.winners[0];
  return pgnOf({
    white: name("w"),
    black: name("b"),
    startedAt: match.startedAt ?? match._creationTime,
    sans: state.moves.map((m) => m.san),
    site: `${location.origin}${matchPath(match)}`,
    result: match.result
      ? {
          winner: match.result.draw ? null : (match.players.find((p) => p.userId === winner)?.color as "w" | "b"),
          termination: reasonText(match.result.reason, match.mode),
        }
      : undefined,
    evals: review?.evals,
    review: review?.review,
  });
}

const copy = (text: string) =>
  navigator.clipboard
    ?.writeText(text)
    .then(() => toast.success("PGN copied"))
    .catch(() => toast.error("Couldn't copy. Try Download PGN in the menu."));

export function CopyPgn({ match, review, className }: { match: MatchView; review: ChessReview | null; className?: string }) {
  return (
    <Button
      variant="card"
      size="xl"
      icon={<CopyIcon weight="bold" />}
      className={className}
      onClick={() => void copy(pgnOfMatch(match, review))}
    >
      PGN
    </Button>
  );
}

function download(match: MatchView, review: ChessReview | null) {
  const name = `${match.players
    .map((p) => p.name)
    .join("-vs-")
    .replace(/[^\w-]+/g, "_")}.pgn`;
  const file = new File([pgnOfMatch(match, review)], name, { type: "application/x-chess-pgn" });
  if (navigator.canShare?.({ files: [file] })) return void navigator.share({ files: [file] }).catch(() => {});
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function PgnMenu({ match, review }: { match: MatchView; review: ChessReview | null }) {
  return (
    <div className="mt-3 grid gap-2">
      <Button variant="secondary" className="h-12 w-full justify-start rounded-lg" onClick={() => void copy(pgnOfMatch(match, review))}>
        <CopyIcon weight="bold" /> Copy PGN
      </Button>
      <Button variant="secondary" className="h-12 w-full justify-start rounded-lg" onClick={() => download(match, review)}>
        <DownloadSimpleIcon weight="bold" /> Download PGN
      </Button>
    </div>
  );
}
