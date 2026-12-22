import { BOARD, BUYABLE } from "../../../convex/landlord/board";
import { actor, alive, worth, type MonoState } from "../../../convex/landlord/engine";
import { money } from "../../../convex/landlord/text";
import { settingsOf, type ModeKey } from "../../../convex/modes";
import type { MatchView } from "../../../convex/matches";
import { GameMenu, MenuResign } from "@/components/GameMenu";
import { MenuLog, Scores } from "@/components/game/MenuParts";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { seatColor } from "@/games/seats";
import { plural } from "@/lib/text";
import { cn } from "@/lib/utils";
import { landlordRules } from "./rules";

export function LandlordMenu({
  open,
  onOpenChange,
  match,
  state,
  mySeat,
  feed,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  match: MatchView;
  state: MonoState;
  mySeat: number;
  feed: { key: number; text: string }[];
}) {
  const playing = mySeat >= 0 && !state.players[mySeat]?.out && match.status === "active";
  return (
    <GameMenu
      open={open}
      onOpenChange={onOpenChange}
      match={match}
      rules={landlordRules(match.mode as ModeKey, settingsOf(match.mode, match.settings))}
      footer={playing && <MenuResign match={match} detail={resignDetail(match, state, mySeat)} />}
      scores={
        <Scores
          title="Net worth"
          match={match}
          meId={match.players[mySeat]?.userId}
          lines={state.players
            .map((p, seat) => ({ p, seat, w: worth(state, seat) }))
            .sort((a, b) => Number(a.p.out) - Number(b.p.out) || b.w - a.w)
            .map(({ p, seat, w }) => ({
              seat,
              out: p.out,
              up: !p.out && match.status === "active" && actor(state) === seat,
              score: p.out ? "Bankrupt" : money(w),
              detail: !p.out && (
                <>
                  {money(p.cash)} cash
                  {p.jail >= 0 && " · in jail"}
                  <Owned state={state} seat={seat} />
                </>
              ),
            }))}
        />
      }
    >
      <MenuLog lines={[...feed].reverse()} />
    </GameMenu>
  );
}

function resignDetail(match: MatchView, state: MonoState, seat: number) {
  const others = alive(state).filter((i) => i !== seat);
  if (others.length < 2) return `The game ends and ${match.players[others[0]]?.name ?? "nobody"} wins.`;
  if (state.rules.short && state.out.length > 0) return "That's the second bankruptcy, so the game ends and whoever's richest wins.";
  return "You go bankrupt: what you own goes to whoever you owe, or back to the bank. The others play on, and you place below them.";
}

function Owned({ state, seat }: { state: MonoState; seat: number }) {
  const props = BUYABLE.filter((i) => state.props[i]!.owner === seat);
  if (!props.length) return null;
  return (
    <div className="flex basis-full flex-wrap gap-0.5 pt-1" aria-label={plural(props.length, "property", "properties")}>
      {props.map((i) => {
        const sq = BOARD[i];
        return (
          <span
            key={i}
            className={cn("ll-swatch h-3 w-2 rounded-xs", state.props[i]!.mortgaged && "opacity-35")}
            data-group={sq.kind === "street" ? sq.group : undefined}
            style={sq.kind === "street" ? undefined : { background: "var(--muted-foreground)" }}
          />
        );
      })}
    </div>
  );
}

export function PlayerSheet({
  seat,
  onClose,
  match,
  state,
  mySeat,
  onDeed,
  onTrade,
}: {
  seat: number | null;
  onClose: () => void;
  match: MatchView;
  state: MonoState;
  mySeat: number;
  onDeed: (pos: number) => void;
  onTrade: (seat: number) => void;
}) {
  const p = seat === null ? null : state.players[seat];
  const player = seat === null ? null : match.players[seat];
  const props = seat === null ? [] : BUYABLE.filter((i) => state.props[i]!.owner === seat);
  return (
    <Sheet open={seat !== null} onClose={onClose} title={player ? (seat === mySeat ? "You" : player.name) : ""} closable>
      {p && player && seat !== null && (
        <>
          <div className="flex items-center gap-3 pt-1">
            <PlayerAvatar player={player} size={56} seat={seatColor(player, p.out)} />
            <div>
              <div className="font-display text-title tabular-nums">{p.out ? "Bankrupt" : money(p.cash)}</div>
              <div className="text-footnote text-muted-foreground">
                worth {money(worth(state, seat))}
                {p.free.length > 0 && ` · ${plural(p.free.length, "get-out-of-jail card")}`}
                {p.jail >= 0 && " · in jail"}
              </div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {props.map((i) => {
              const sq = BOARD[i];
              const prop = state.props[i]!;
              return (
                <Button key={i} variant="bare" size="chip" onClick={() => onDeed(i)} className="gap-2 rounded-md bg-muted/60 px-2">
                  <span
                    className="ll-swatch size-4 shrink-0 rounded-xs"
                    data-group={sq.kind === "street" ? sq.group : undefined}
                    style={sq.kind === "street" ? undefined : { background: "var(--muted-foreground)" }}
                  />
                  <span className="min-w-0 flex-1 truncate text-callout">{sq.name}</span>
                  <span className="text-footnote text-muted-foreground">
                    {prop.mortgaged ? "M" : prop.houses === 5 ? "H" : prop.houses || ""}
                  </span>
                </Button>
              );
            })}
          </div>
          {seat !== mySeat && mySeat >= 0 && !p.out && !state.players[mySeat].out && match.status === "active" && (
            <Button size="xl" variant="secondary" className="w-full" onClick={() => onTrade(seat)}>
              Trade with {player.name}
            </Button>
          )}
        </>
      )}
    </Sheet>
  );
}
