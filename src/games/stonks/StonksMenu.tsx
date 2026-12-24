import type { ReactNode } from "react";
import type { Id } from "../../../convex/_generated/dataModel";
import type { MatchView } from "../../../convex/matches";
import { settingsOf, type ModeKey } from "../../../convex/modes";
import type { StonksState } from "../../../convex/stonks/state";
import { GameMenu, MenuResign, SideMenu } from "@/components/GameMenu";
import { MenuSection } from "@/components/game/MenuParts";
import { ListRow } from "@/components/ListRow";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { MARKET, useBook } from "./book";
import { price } from "./format";
import { PRACTICE_RULES, stonksRules } from "./rules";
import type { Crew } from "./Trade";

type Drawer = { open: boolean; onOpenChange: (open: boolean) => void; crew: Crew };

export function PracticeMenu({ crew, ...drawer }: Drawer) {
  return (
    <SideMenu
      {...drawer}
      title="Practice"
      rules={PRACTICE_RULES}
      share={{ path: MARKET, text: "Stonks on Group 53:" }}
      scores={<Worths crew={crew} onPick={() => drawer.onOpenChange(false)} />}
    />
  );
}

export function StonksGameMenu({ crew, match, meId, ...drawer }: Drawer & { match: MatchView; meId: Id<"users"> | undefined }) {
  const state = match.state as StonksState;
  const playing = match.status === "active" && match.players.some((p) => p.userId === meId) && !state.out.includes(meId ?? "");
  const left = match.players.length - state.out.length;
  return (
    <GameMenu
      {...drawer}
      match={match}
      rules={stonksRules(match.mode as ModeKey, settingsOf(match.mode, match.settings))}
      scores={<Worths crew={crew} onPick={() => drawer.onOpenChange(false)} />}
      footer={
        playing && (
          <MenuResign
            match={match}
            detail={
              left <= 2
                ? "The game ends now and the other player wins."
                : "Everything you hold is sold now, and you place below everyone still in."
            }
          />
        )
      }
    />
  );
}

function Worths({ crew, onPick }: { crew: Crew; onPick: () => void }): ReactNode {
  const book = useBook();
  return (
    <MenuSection title="Scores">
      <ol data-slot="card" className="divide-y divide-border overflow-hidden rounded-lg bg-muted/50" aria-label="Scores">
        {crew.map((c) => (
          <li key={c.userId}>
            <ListRow
              to={book.player(c.userId)}
              onClick={onPick}
              selected={c.me}
              leading={<PlayerAvatar player={c} size={36} />}
              title={c.me ? "You" : c.name}
              trailing={<span className="font-display text-body tabular-nums">{price(c.worth)}</span>}
            />
          </li>
        ))}
      </ol>
    </MenuSection>
  );
}
