import type { ComponentProps } from "react";
import { PlayingCard, rankLabel, rankName } from "@/components/ui/playing-card";
import { cn } from "@/lib/utils";
import { STYLES, portraitOf, runnerOf } from "./deck";

const PLACES = [1, 2, 3, 4] as const;

function StyleMark({ suit, className }: { suit: string; className?: string }) {
  const { place, color } = STYLES[suit];
  return (
    <svg viewBox="0 0 48 48" className={className} data-style-mark={place} aria-hidden="true">
      <circle cx="24" cy="24" r="21.8" fill="var(--color-paper)" stroke={color} strokeWidth="4.4" />
      {PLACES.map((p) => {
        const x = p * 8.9 - 0.6;
        return <path key={p} d={`M${x} 14 L${x + 7.7} 24 L${x} 34 Z`} fill={p === place ? color : "var(--color-uma-arrow)"} />;
      })}
    </svg>
  );
}

function Horseshoe() {
  return (
    <svg viewBox="0 0 48 67" className="absolute inset-0 size-full" aria-hidden="true">
      <path
        d="M15 46 C10 34 12 20 24 20 C36 20 38 34 33 46"
        fill="none"
        stroke="var(--color-paper)"
        strokeWidth="7"
        strokeLinecap="square"
      />
      <path
        d="M14.6 41 C11.5 31 14 21.6 24 21.6 C34 21.6 36.5 31 33.4 41"
        fill="none"
        stroke="var(--seat, var(--primary))"
        strokeWidth="2.2"
        strokeDasharray="0.1 6.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function UmaCard({ card, className, style, slot, ...props }: ComponentProps<typeof PlayingCard>) {
  if (slot) return <PlayingCard slot className={className} style={style} {...props} />;
  if (!card) return <PlayingCard className={cn("playing-card-uma-back", className)} style={style} face={<Horseshoe />} {...props} />;
  const suit = card[1];
  return (
    <PlayingCard
      card={card}
      className={cn("playing-card-uma", className)}
      style={{ "--style": STYLES[suit].color, ...style } as typeof style}
      label={`${rankName(card)} of ${STYLES[suit].name}, ${runnerOf(card)}`}
      face={
        <>
          <img src={portraitOf(card)} alt="" draggable={false} decoding="sync" className="absolute inset-0 size-full" />
          <span className="playing-card-uma-rank">{rankLabel(card)}</span>
          <StyleMark suit={suit} className="playing-card-uma-mark" />
        </>
      }
      {...props}
    />
  );
}
