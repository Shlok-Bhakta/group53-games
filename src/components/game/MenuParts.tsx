import { useState, type ReactNode } from "react";
import type { Id } from "../../../convex/_generated/dataModel";
import type { MatchView } from "../../../convex/matches";
import { SectionTitle } from "@/components/parts";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { Button } from "@/components/ui/button";
import { SeatDot } from "@/components/game/SeatDot";
import { SEAT_COLORS, seatColor } from "@/games/seats";
import type { Player } from "@/games/types";
import { useHere } from "@/presence";
import { cn } from "@/lib/utils";

const LATEST = 8;

export function MenuSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <SectionTitle className="pb-2">{title}</SectionTitle>
      {children}
    </section>
  );
}

export type ScoreLine = {
  seat: number;
  score: ReactNode;
  mark?: ReactNode;
  label?: string;
  detail?: ReactNode;
  up?: boolean;
  out?: boolean;
};

export function Scores({
  match,
  meId,
  lines,
  title = "Scores",
}: {
  match: MatchView;
  meId: Id<"users"> | undefined;
  lines: ScoreLine[];
  title?: string;
}) {
  return (
    <MenuSection title={title}>
      <ol data-slot="card" className="divide-y divide-border overflow-hidden rounded-lg bg-muted/50" aria-label="Scores">
        {lines.map((line) => {
          const player = match.players[line.seat];
          return player ? <ScoreRow key={player.userId} {...line} player={player} isMe={player.userId === meId} /> : null;
        })}
      </ol>
    </MenuSection>
  );
}

function ScoreRow({ player, isMe, score, mark, label, detail, up, out }: ScoreLine & { player: Player; isMe: boolean }) {
  const { online } = useHere(player.userId);
  return (
    <li
      className={cn("flex min-h-14 items-center gap-3 px-3 py-2", up && "bg-primary/12", out && "opacity-50")}
      aria-current={up || undefined}
    >
      <PlayerAvatar player={player} size={36} online={online} dotRing="card" />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 font-semibold">
          {!mark && player.color && player.color in SEAT_COLORS && <SeatDot color={seatColor(player, out)} />}
          <span className="truncate">{isMe ? "You" : player.name}</span>
          {mark}
        </span>
        {detail && <span className="flex flex-wrap items-center gap-1 text-footnote text-muted-foreground tabular-nums">{detail}</span>}
      </span>
      <span className="shrink-0 font-display text-heading tabular-nums" aria-label={label}>
        {score}
      </span>
    </li>
  );
}

export type LogLine = { key: string | number; text: ReactNode; icon?: ReactNode; aside?: ReactNode };

export function MenuLog({ lines, title = "What happened" }: { lines: LogLine[]; title?: string }) {
  return (
    <LatestFirst title={title}>
      {lines.map((l) => (
        <li key={l.key} className="flex min-h-11 items-center gap-2.5 px-3 py-2">
          {l.icon}
          <span className="min-w-0 flex-1">{l.text}</span>
          {l.aside && <span className="shrink-0 text-footnote text-muted-foreground">{l.aside}</span>}
        </li>
      ))}
    </LatestFirst>
  );
}

export function LatestFirst({ title, children }: { title: string; children: ReactNode[] }) {
  const [all, setAll] = useState(false);
  if (children.length === 0) return null;
  const folded = !all && children.length > LATEST;
  return (
    <MenuSection title={title}>
      <ol data-slot="card" className="divide-y divide-border overflow-hidden rounded-lg bg-muted/50 text-callout" aria-label={title}>
        {folded ? children.slice(0, LATEST) : children}
      </ol>
      {folded && (
        <Button variant="ghost" className="w-full" onClick={() => setAll(true)}>
          Show all {children.length}
        </Button>
      )}
    </MenuSection>
  );
}
