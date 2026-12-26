import { useNavigate } from "react-router";
import { CopyIcon, ArrowClockwiseIcon } from "@phosphor-icons/react";
import { toast } from "sonner";
import type { Id } from "../../../convex/_generated/dataModel";
import type { MatchView } from "../../../convex/matches";
import { modePath, settingsOf, type ModeKey } from "../../../convex/modes";
import type { GolfState } from "../../../convex/golf/round";
import { GameMenu, MenuResign } from "@/components/GameMenu";
import { Button } from "@/components/ui/button";
import { Group, SectionTitle } from "@/components/parts";
import { MenuSection } from "@/components/game/MenuParts";
import { Scorecard } from "./Scorecard";
import { itemOf, itemsIn } from "./items";
import { golfRules } from "./rules";

export function GolfMenu({
  open,
  onOpenChange,
  match,
  st,
  meId,
  playing,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  match: MatchView;
  st: GolfState;
  meId: Id<"users"> | undefined;
  playing: boolean;
}) {
  return (
    <GameMenu
      open={open}
      onOpenChange={onOpenChange}
      match={match}
      scores={
        <MenuSection title="Scores">
          <Scorecard match={match} st={st} meId={meId} />
        </MenuSection>
      }
      rules={golfRules(match.mode as ModeKey, settingsOf(match.mode, match.settings))}
      footer={
        playing && (
          <MenuResign
            match={match}
            detail={
              match.players.length - st.out.length > 2
                ? "Your ball comes off the course and you place last. Everyone else plays on."
                : "The other player wins and gets the rating points."
            }
          />
        )
      }
    >
      <SeedRow match={match} />
      <ItemGuide match={match} />
    </GameMenu>
  );
}

function ItemGuide({ match }: { match: MatchView }) {
  const items = itemsIn(settingsOf(match.mode, match.settings));
  if (items.length === 0) return null;
  return (
    <section aria-label="Items">
      <SectionTitle className="pb-2">Items</SectionTitle>
      <Group className="bg-muted/50">
        {items.map((p) => {
          const { icon: Ico, name, does } = itemOf(p, 2);
          return (
            <div key={p} className="flex min-h-12 items-center gap-3 px-3 py-2">
              <Ico size={22} weight="bold" className="shrink-0" />
              <span className="min-w-0 flex-1 text-callout">
                <span className="font-semibold">{name}</span>
                <span className="block text-footnote text-muted-foreground">{does}</span>
              </span>
            </div>
          );
        })}
      </Group>
    </section>
  );
}

export function SeedRow({ match }: { match: MatchView }) {
  const navigate = useNavigate();
  const s = settingsOf(match.mode, match.settings);
  if (s.course !== 0 || !s.seed) return null;
  const again = () => {
    const settings = encodeURIComponent(JSON.stringify(match.settings ?? {}));
    navigate(`${modePath(match.mode as ModeKey)}?settings=${settings}`);
  };
  return (
    <div className="grid gap-2">
      <Button
        variant="secondary"
        className="h-12 w-full justify-start rounded-lg font-display"
        aria-label={`Copy seed ${s.seed}`}
        onClick={() =>
          void navigator.clipboard
            ?.writeText(String(s.seed))
            .then(() => toast.success("Seed copied"))
            .catch(() => toast(`Seed ${s.seed}`))
        }
      >
        <CopyIcon weight="bold" /> Seed {s.seed}
      </Button>
      <Button variant="secondary" className="h-12 w-full justify-start rounded-lg" onClick={again}>
        <ArrowClockwiseIcon weight="bold" /> Play these holes
      </Button>
    </div>
  );
}
