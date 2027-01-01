import { useEffect, useState, type ReactNode } from "react";
import { motion } from "motion/react";
import type { Id } from "../../../convex/_generated/dataModel";
import type { MatchView } from "../../../convex/matches";
import { reasonOf } from "../../../convex/modes";
import { GameFrame, InMenu } from "@/components/game/GameFrame";
import { usePhoneLandscape } from "@/components/game/landscape";
import { Scores } from "@/components/game/MenuParts";
import { ToMove } from "@/components/game/ToMove";
import { missedTheEnd, seatsOf } from "@/components/game/useDuel";
import { MenuResign } from "@/components/GameMenu";
import { Result } from "@/components/match";
import { Chip } from "@/components/parts";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import type { Player } from "@/games/types";
import { cn } from "@/lib/utils";
import { ThinkingDots, useHere } from "@/presence";
import { sfx } from "@/sound";

type Props = {
  match: MatchView;
  meId: Id<"users"> | undefined;
  turn: number | null;
  piece: (seat: number) => ReactNode;
  score?: (seat: number) => number;
  celebrateMs: number;
  dock?: ReactNode;
  children: ReactNode;
};

function useEnding(match: MatchView, meId: Id<"users"> | undefined, celebrateMs: number) {
  const finished = match.status === "finished";
  const [shown, setShown] = useState(finished && !missedTheEnd(match, meId));
  const wait = match.result && reasonOf(match.result.reason, match.mode).onTheBoard ? celebrateMs : 0;
  const won = !!meId && !!match.result?.winners.includes(meId);
  const lost = !!match.result && !match.result.draw && !won && seatsOf(match, meId).mine !== null;
  useEffect(() => {
    if (!finished || shown) return;
    const timer = setTimeout(() => {
      setShown(true);
      if (won) sfx("win", { live: true });
      else if (lost) sfx("lose", { live: true });
    }, wait);
    return () => clearTimeout(timer);
  }, [finished, shown, wait, won, lost]);
  return finished && shown;
}

export function DuelFrame({ match, meId, turn, piece, score, celebrateMs, dock, children }: Props) {
  const { mine, near, far } = seatsOf(match, meId);
  const landscape = usePhoneLandscape();
  const over = useEnding(match, meId, celebrateMs);
  const bar = (seat: number) => (
    <DuelBar
      player={match.players[seat]}
      isMe={seat === mine}
      up={seat === turn}
      winner={over && !!match.result?.winners.includes(match.players[seat].userId)}
      piece={piece(seat)}
      score={score?.(seat)}
      compact={landscape}
    />
  );
  return (
    <GameFrame
      dock={over ? <Result match={match} meId={meId} /> : dock}
      aside={
        landscape && (
          <div className="flex flex-col gap-1">
            {bar(far)}
            {bar(near)}
          </div>
        )
      }
    >
      <motion.div
        layout="position"
        transition={{ type: "spring", bounce: 0, duration: 0.4 }}
        className="flex w-full flex-col gap-2 phone-landscape:items-center"
      >
        {!landscape && bar(far)}
        <div
          className={cn(
            "mx-auto w-full transition-[max-width] duration-400 phone-landscape:contents",
            over ? "max-w-[max(12rem,calc(100svh-var(--safe-top)-var(--safe-bottom)-28.5rem))]" : "max-w-[100vw]",
          )}
        >
          {children}
        </div>
        {!landscape && bar(near)}
      </motion.div>
      <InMenu part="scores">
        <Scores
          match={match}
          meId={meId}
          title={score ? "Scores" : "Players"}
          lines={[far, near].map((seat) => ({
            seat,
            up: seat === turn,
            score: score?.(seat),
            mark: <span className="block size-5 shrink-0">{piece(seat)}</span>,
          }))}
        />
      </InMenu>
      {mine !== null && match.status === "active" && (
        <InMenu part="footer">
          <MenuResign match={match} detail="Your opponent gets the win and the rating points." />
        </InMenu>
      )}
    </GameFrame>
  );
}

function DuelBar({
  player,
  isMe,
  up,
  winner,
  piece,
  score,
  compact,
}: {
  player: Player;
  isMe: boolean;
  up: boolean;
  winner: boolean;
  piece: ReactNode;
  score: number | undefined;
  compact: boolean;
}) {
  const { online, here } = useHere(player.userId);
  return (
    <div
      className="flex h-12 items-center gap-3 px-1 phone-landscape:gap-1.5 phone-landscape:px-0"
      data-duel-seat={isMe ? "me" : "them"}
      data-up={up || undefined}
    >
      <PlayerAvatar player={player} size={compact ? 32 : 40} online={online} dotRing="background" />
      <p className="flex min-w-0 flex-1 items-center gap-2 font-semibold phone-landscape:gap-1">
        <span className="truncate">
          {isMe ? "You" : player.name} {player.badge}
        </span>
        <span className="block size-5 shrink-0">{piece}</span>
        {up && !isMe && here && <ThinkingDots />}
      </p>
      {up && (isMe || !here) && <ToMove mine={isMe} className="phone-landscape:px-2.5" />}
      {winner && <Chip tone="win">Winner</Chip>}
      {score !== undefined && (
        <motion.span
          key={score}
          initial={{ scale: score ? 1.5 : 1 }}
          animate={{ scale: 1 }}
          transition={{ type: "spring", bounce: 0.4, duration: 0.4 }}
          className="min-w-6 text-right phone-landscape:min-w-4 font-display text-title tabular-nums"
        >
          {score}
        </motion.span>
      )}
    </div>
  );
}
