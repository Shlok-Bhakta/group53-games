import type { GameKey } from "../../convex/modes";
import { MenuSection } from "@/components/game/MenuParts";
import { Button } from "@/components/ui/button";
import { setGameTheme, useGameTheme, type GameTheme } from "@/gameThemes";
import { cn } from "@/lib/utils";

type Props = { game: GameKey; themes: readonly [GameTheme, ...GameTheme[]] };

export function GameThemePicker({ game, themes }: Props) {
  const current = useGameTheme(game, themes);
  return (
    <div role="radiogroup" aria-label="Theme" className="grid grid-cols-2 gap-3">
      {themes.map((t) => (
        <Button
          key={t.id}
          variant="bare"
          size="option"
          role="radio"
          aria-checked={t.id === current.id}
          onClick={() => setGameTheme(game, t.id)}
          className={cn(
            "flex-col items-center justify-between gap-2 border-2 bg-muted/50 px-2 pb-2.5 pt-4",
            t.id === current.id ? "border-primary" : "border-transparent",
          )}
        >
          <span aria-hidden="true">{t.art()}</span>
          <span className="text-callout font-semibold">{t.name}</span>
        </Button>
      ))}
    </div>
  );
}

export function MenuTheme(props: Props) {
  return (
    <MenuSection title="Theme">
      <GameThemePicker {...props} />
    </MenuSection>
  );
}
