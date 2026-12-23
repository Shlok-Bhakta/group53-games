import type { CSSProperties, ReactNode } from "react";
import { cn } from "@/lib/utils";

// platform: U+FE0E asks for the text glyph, so iOS never swaps in an emoji heart.
const PIP: Record<string, string> = { s: "♠\uFE0E", h: "♥\uFE0E", d: "♦\uFE0E", c: "♣\uFE0E" };
const SUIT_NAME: Record<string, string> = { s: "spades", h: "hearts", d: "diamonds", c: "clubs" };
const RANK_NAME: Record<string, string> = { A: "Ace", K: "King", Q: "Queen", J: "Jack", T: "10" };

const rankName = (card: string) => RANK_NAME[card[0]] ?? card[0];
const rankLabel = (card: string) => (card[0] === "T" ? "10" : card[0]);

function cardName(card: string) {
  return `${rankName(card)} of ${SUIT_NAME[card[1]]}`;
}

function PlayingCard({
  card,
  width,
  seat,
  slot,
  best,
  label,
  face,
  className,
  style,
}: {
  card?: string;
  width: number;
  seat?: string;
  slot?: boolean;
  best?: boolean;
  label?: string;
  face?: ReactNode;
  className?: string;
  style?: CSSProperties;
}) {
  const vars = { "--w": `${width}px`, ...(seat ? { "--seat": seat } : {}), ...style } as CSSProperties;
  if (!card) {
    return (
      <span
        data-slot="playing-card"
        data-back={slot ? undefined : ""}
        className={cn("playing-card", slot ? "playing-card-slot" : "playing-card-back", className)}
        style={vars}
        aria-hidden="true"
      >
        {face}
      </span>
    );
  }
  return (
    <span
      data-slot="playing-card"
      className={cn("playing-card", className)}
      data-suit={card[1]}
      data-card={card}
      data-best={best ? "true" : undefined}
      style={vars}
      role="img"
      aria-label={label ?? cardName(card)}
    >
      {face ?? (
        <>
          <span className="playing-card-rank">{rankLabel(card)}</span>
          {width >= 34 && <span className="playing-card-pip">{PIP[card[1]]}</span>}
          <span className="playing-card-big">{PIP[card[1]]}</span>
        </>
      )}
    </span>
  );
}

function PokerChip({ width = 14, seat }: { width?: number; seat?: string }) {
  return (
    <span
      data-slot="poker-chip"
      className="poker-chip"
      style={{ "--w": `${width}px`, ...(seat ? { "--seat": seat } : {}) } as CSSProperties}
      aria-hidden="true"
    />
  );
}

export { PlayingCard, PokerChip, cardName, rankLabel, rankName };
