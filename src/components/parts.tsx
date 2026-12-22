import { Fragment, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { useMutation, useQuery } from "convex/react";
import { motion } from "motion/react";
import { ArrowsClockwiseIcon, SwordIcon } from "@phosphor-icons/react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import type { MatchView } from "../../convex/matches";
import { GAMES, MODES, flexibleSeats, matchPath, modesOf, seedSummary, type ModeKey } from "../../convex/modes";
import { AvatarStack, PlayerAvatar } from "@/components/PlayerAvatar";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { AsyncButton } from "@/components/AsyncButton";
import { lastMove } from "@/games/summary";
import { listNames, ordinal, reasonText } from "@/lib/text";
import { ago } from "@/lib/time";
import { ListRow } from "@/components/ListRow";

const modeLabel = (mode: string) => MODES[mode as ModeKey]?.name ?? mode;
export const fullModeLabel = (mode: string) => {
  const m = MODES[mode as ModeKey];
  if (!m) return mode;
  return modesOf(m.game).length === 1 ? GAMES[m.game].name : `${GAMES[m.game].name} ${m.name}`;
};

export const WholeWords = ({ text }: { text: string }) =>
  text.split(" ").map((word, i) => (
    <Fragment key={i}>
      {i > 0 && " "}
      <span className="whitespace-nowrap">{word}</span>
    </Fragment>
  ));

export function SectionTitle({ children, action, className }: { children: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex items-end justify-between gap-3 px-1 pb-2.5", className)}>
      <h2 className="font-display text-heading">{children}</h2>
      {action}
    </div>
  );
}

export function Section({
  title,
  children,
  action,
  footer,
  bare,
  className,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
  footer?: ReactNode;
  bare?: boolean;
  className?: string;
}) {
  return (
    <section aria-label={title} className={className}>
      <SectionTitle action={action}>{title}</SectionTitle>
      {bare ? children : <Group>{children}</Group>}
      {footer && <p className="px-1 pt-2 text-footnote text-muted-foreground">{footer}</p>}
    </section>
  );
}

export function Group({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div data-slot="card" className={cn("divide-y divide-border overflow-hidden rounded-lg bg-card", className)}>
      {children}
    </div>
  );
}

export function Chip({ tone = "primary", children }: { tone?: "primary" | "live" | "win" | "quiet"; children: ReactNode }) {
  return (
    <Badge variant={tone} className="flex">
      {tone === "live" && <span className="size-1.5 rounded-full bg-current" />}
      {children}
    </Badge>
  );
}

function detail(match: MatchView) {
  const parts: string[] = [fullModeLabel(match.mode)];
  const seats = MODES[match.mode as ModeKey]?.players ?? 2;
  if (match.status === "waiting") {
    if (flexibleSeats(match.mode)) parts.push(`${match.players.length} in`);
    else if (seats > 2) parts.push(`${match.players.length} of ${seats} in`);
    return parts.join(", ");
  }
  if (match.status === "active") {
    const last = lastMove(match);
    if (last) parts.push(last);
    if (MODES[match.mode as ModeKey]?.kind === "async") parts.push(ago(Date.now() - match.lastActivityAt));
  }
  if (match.status === "finished") {
    const seed = seedSummary(match.mode, match.settings);
    if (seed) parts.push(seed.toLowerCase());
  }
  return parts.join(", ");
}

export function MatchRow({ match, meId, status, vs }: { match: MatchView; meId?: Id<"users">; status: ReactNode; vs?: boolean }) {
  const seated = vs ? match.players : match.players.filter((p) => p.userId !== meId);
  const asked = match.status === "waiting" ? match.invitedPeople.filter((p) => !p.joined && p.userId !== meId) : [];
  const others = seated.length > 0 ? seated : asked;
  const label = others.map((p) => p.name).join(vs && others.length === 2 ? " vs " : ", ");
  return (
    <ListRow
      to={matchPath(match)}
      size="lg"
      leading={
        others.length === 0 ? (
          <span className="grid size-10 shrink-0 place-items-center rounded-full border-2 border-dashed border-muted-foreground/40" />
        ) : (
          <AvatarStack people={others} size={others.length > 1 ? 32 : 40} />
        )
      }
      title={label || "Open seat"}
      detail={detail(match)}
      trailing={status}
    />
  );
}

export function TurnChip({ match, meId }: { match: MatchView; meId?: Id<"users"> }) {
  if (MODES[match.mode as ModeKey]?.kind === "realtime") return <Chip tone="live">Live</Chip>;
  if (match.turn === meId || (meId && match.waitingOn?.includes(meId))) return <Chip>Your move</Chip>;
  const waiting = match.waitingOn ?? [];
  if (waiting.length > 1) return <Chip tone="quiet">Waiting on {waiting.length}</Chip>;
  const who = match.players.find((p) => p.userId === (match.turn ?? waiting[0]));
  return <Chip tone="quiet">{match.players.length > 2 && who ? `${who.name}'s move` : "Their move"}</Chip>;
}

export function ResultChip({ match, meId }: { match: MatchView; meId?: Id<"users"> }) {
  const r = match.result;
  if (!r) return null;
  const mine = !!meId && match.players.some((p) => p.userId === meId);
  if (mine && !r.draw && r.winners.includes(meId!)) return <Chip tone="win">Won</Chip>;
  if (mine) {
    const place = match.players.length > 2 ? (r.standings?.findIndex((g) => g.includes(meId!)) ?? -1) : -1;
    return <Chip tone="quiet">{r.draw ? "Draw" : place > 0 ? ordinal(place + 1) : "Lost"}</Chip>;
  }
  const winners = match.players.filter((p) => r.winners.includes(p.userId)).map((p) => p.name);
  return (
    <span
      className="max-w-[40%] truncate text-right text-footnote font-medium text-muted-foreground"
      title={reasonText(r.reason, match.mode)}
    >
      {r.draw ? "Draw" : `${listNames(winners)} won`}
    </span>
  );
}

export function InviteCard({ match }: { match: MatchView }) {
  const join = useMutation(api.matches.join);
  const decline = useMutation(api.matches.decline);
  const navigate = useNavigate();
  const host = match.players.find((p) => p.userId === match.createdBy) ?? match.players[0];
  const m = MODES[match.mode as ModeKey];
  const alsoAsked = match.invitedPeople.length - 1;
  const rematch = !!match.rematchOf;
  return (
    <motion.section
      layout
      initial={{ opacity: 0, scale: 0.97 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.97 }}
      transition={{ type: "spring", bounce: 0, duration: 0.3 }}
      data-slot="card"
      className="flex flex-col gap-3 rounded-lg bg-card p-3.5 ring-2 ring-primary/60"
      aria-label={`${rematch ? "Rematch" : "Challenge"} from ${host.name}`}
    >
      <div className="flex items-center gap-3">
        <PlayerAvatar name={host.name} image={host.image} frame={host.frame} frameColor={host.frameColor} size={44} />
        <p className="min-w-0 flex-1">
          <span className="line-clamp-2 font-semibold text-pretty">
            {rematch ? `${host.name} wants a rematch` : `${host.name} challenged you`}
          </span>
          <span className="block truncate text-footnote text-muted-foreground">
            {fullModeLabel(match.mode)}
            {m.players > 2 && alsoAsked > 0 ? `, with ${alsoAsked} other${alsoAsked > 1 ? "s" : ""}` : ""}
          </span>
        </p>
      </div>
      <div className="grid grid-cols-[1fr_1.4fr] gap-2">
        <AsyncButton size="lg" variant="secondary" onClick={() => decline({ id: match._id })}>
          Decline
        </AsyncButton>
        <AsyncButton
          size="lg"
          icon={rematch ? <ArrowsClockwiseIcon weight="bold" /> : <SwordIcon weight="bold" />}
          onClick={() => join({ id: match._id }).then(() => navigate(matchPath(match)))}
        >
          Accept
        </AsyncButton>
      </div>
    </motion.section>
  );
}

export function RankTile({ rank }: { rank: number | null }) {
  if (!rank) return <span className="w-[30px] shrink-0 text-center font-display text-body text-muted-foreground">–</span>;
  const tone = rank === 1 ? "tile-yellow" : rank === 2 ? "tile-green" : "tile-gray";
  return (
    <span className={cn("tile shrink-0", tone)} style={{ width: 30, height: 30, borderRadius: 8, fontSize: 15 }}>
      {rank}
    </span>
  );
}

export function Leaderboard({ mode, meId, onPick }: { mode: ModeKey; meId?: Id<"users">; onPick?: (userId: Id<"users">) => void }) {
  const rows = useQuery(api.ratings.leaderboard, { mode });
  const crew = useQuery(api.profiles.crew);
  if (!rows || !crew) return <Group className="h-[232px]">{null}</Group>;
  const people = new Map(crew.map((p) => [p._id, p]));
  const four = MODES[mode].players > 2;
  let rank = 0;
  return (
    <ol
      data-slot="card"
      className="divide-y divide-border overflow-hidden rounded-lg bg-card"
      aria-label={`${modeLabel(mode)} leaderboard`}
    >
      {rows.map((r) => {
        const p = people.get(r.userId);
        if (!p) return null;
        const ranked = r.games > 0;
        if (ranked) rank++;
        const row = {
          leading: (
            <>
              <RankTile rank={ranked ? rank : null} />
              <PlayerAvatar player={p} size={34} />
            </>
          ),
          title: r.userId === meId ? "You" : p.name,
          detail: ranked && (
            <span className="tabular-nums">
              {four ? `${r.wins} won of ${r.games}` : `${r.wins} won, ${r.losses} lost${r.draws ? `, ${r.draws} drawn` : ""}`}
            </span>
          ),
          trailing: <span className={cn("font-display text-heading tabular-nums", !ranked && "text-muted-foreground")}>{r.rating}</span>,
          selected: r.userId === meId,
        };
        return <li key={r.userId}>{onPick ? <ListRow {...row} onClick={() => onPick(r.userId)} /> : <ListRow {...row} />}</li>;
      })}
    </ol>
  );
}
