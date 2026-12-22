import { SideMenu } from "@/components/GameMenu";
import { MenuSection } from "@/components/game/MenuParts";
import { ListRow } from "@/components/ListRow";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { price } from "./format";
import { STONKS_RULES } from "./rules";
import type { Crew } from "./Trade";
import { playerPath } from "./warm";

export function StonksMenu({ open, onOpenChange, crew }: { open: boolean; onOpenChange: (open: boolean) => void; crew: Crew }) {
  return (
    <SideMenu
      open={open}
      onOpenChange={onOpenChange}
      title="Stonks"
      rules={STONKS_RULES}
      share={{ path: "/stonks", text: "Stonks on Group 53:" }}
      scores={
        <MenuSection title="Scores">
          <ol data-slot="card" className="divide-y divide-border overflow-hidden rounded-lg bg-muted/50" aria-label="Scores">
            {crew.map((c) => (
              <li key={c.userId}>
                <ListRow
                  to={playerPath(c.userId)}
                  onClick={() => onOpenChange(false)}
                  selected={c.me}
                  leading={<PlayerAvatar player={c} size={36} />}
                  title={c.me ? "You" : c.name}
                  trailing={<span className="font-display text-body tabular-nums">{price(c.worth)}</span>}
                />
              </li>
            ))}
          </ol>
        </MenuSection>
      }
    />
  );
}
