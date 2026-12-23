import { useEffect, type ComponentProps, type ReactNode } from "react";
import { PlayingCard } from "@/components/ui/playing-card";
import { useGameTheme, type GameTheme } from "@/gameThemes";
import { UmaCard } from "./uma/UmaCard";
import { preloadPortraits } from "./uma/deck";

type CardFace = (props: ComponentProps<typeof PlayingCard>) => ReactNode;
type PokerTheme = GameTheme & { Card: CardFace; preload?: () => void };

const SAMPLE = ["Ad", "Ac", "Ah"];

function Sample({ Card }: { Card: CardFace }) {
  return (
    <span className="flex justify-center">
      {SAMPLE.map((card, i) => (
        <span key={card} className="-mx-1.5 block" style={{ rotate: `${(i - 1) * 10}deg`, transformOrigin: "50% 130%" }}>
          <Card card={card} width={38} />
        </span>
      ))}
    </span>
  );
}

export const POKER_THEMES: readonly [PokerTheme, ...PokerTheme[]] = [
  { id: "classic", name: "Classic", art: () => <Sample Card={PlayingCard} />, Card: PlayingCard },
  { id: "umamusume", name: "Umamusume", art: () => <Sample Card={UmaCard} />, Card: UmaCard, preload: preloadPortraits },
];

export function PokerCard(props: ComponentProps<typeof PlayingCard>) {
  const { Card } = useGameTheme("poker", POKER_THEMES);
  return <Card {...props} />;
}

export function usePokerPreload() {
  const { preload } = useGameTheme("poker", POKER_THEMES);
  useEffect(() => preload?.(), [preload]);
}
