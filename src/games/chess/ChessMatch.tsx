import { useMemo, type CSSProperties, type ReactNode } from "react";
import { useQuery, useMutation } from "convex/react";
import { motion } from "motion/react";
import { CrownSimpleIcon, HandshakeIcon } from "@phosphor-icons/react";
import { Chess } from "chess.js";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import type { ClassicState, FourState, RealtimeState } from "../../../convex/chess";
import { fourCaptures, type Capture4 } from "../../../convex/chess/four/classic";
import type { State as RtState } from "../../../convex/chess/realtime";
import type { MatchView } from "../../../convex/matches";
import { MODES, type ModeKey } from "../../../convex/modes";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { AsyncButton } from "@/components/AsyncButton";
import { ConfirmButton } from "@/components/ConfirmButton";
import { MenuResign } from "@/components/GameMenu";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/parts";
import { Result } from "@/components/match";
import { ActionRail, DockNote, InMenu } from "@/components/game/GameFrame";
import { Scores } from "@/components/game/MenuParts";
import { SeatDot } from "@/components/game/SeatDot";
import { TurnText } from "@/components/game/TurnText";
import { useHere } from "@/presence";
import { seatColor } from "@/games/seats";
import type { Player } from "@/games/types";
import { plural } from "@/lib/text";
import { cn } from "@/lib/utils";
import { ClassicGame } from "./ClassicGame";
import { FourGame } from "./FourGame";
import { RealtimeGame } from "./RealtimeGame";
import type { Dock } from "./dock";
import { BackToNowPill, useLookingBack } from "./history";
import { COLOR_NAMES } from "./text";
import { pieceSrc } from "./geometry";
import { CapturedPieces } from "./captured";
import { useClassicSide } from "./review";

export function ChessGame({ match, meId }: { match: MatchView; meId: Id<"users"> | undefined }) {
  const mode = MODES[match.mode as ModeKey];
  const four = mode.players > 2;
  const mine = match.players.find((p) => p.userId === meId);
  const near = mine ?? match.players.find((p) => p.color === "w") ?? match.players[0];
  const far = match.players.find((p) => p !== near)!;

  const seats = four ? <FourSeats match={match} meId={meId} /> : null;
  const top = !four ? <PlayerBar player={far} match={match} meId={meId} /> : null;
  const bottom = !four ? <PlayerBar player={near} match={match} meId={meId} near /> : <FourStatus match={match} meId={meId} />;
  const dock: Dock = (confirm, beside) =>
    match.status === "finished" ? (
      <Result match={match} meId={meId} />
    ) : mine ? (
      <Controls match={match} me={mine} confirm={confirm} beside={beside} />
    ) : (
      <ActionRail>
        <DockNote>You're watching.</DockNote>
        {beside}
      </ActionRail>
    );
  return (
    <>
      {match.mode === "chess:classic" ? (
        <ClassicGame match={match} meId={meId} above={top} below={bottom} dock={dock} />
      ) : match.mode === "chess:four" ? (
        <FourGame match={match} meId={meId} overlay={seats} below={bottom} dock={dock} />
      ) : (
        <RealtimeGame match={match} meId={meId} above={top} below={bottom} overlay={seats} dock={dock()} />
      )}
      <InMenu part="scores">
        <ChessScores match={match} meId={meId} />
      </InMenu>
      {mine && match.status === "active" && (
        <InMenu part="footer">
          <Resign match={match} me={mine} />
        </InMenu>
      )}
    </>
  );
}

function sideToMove(match: MatchView) {
  if (match.mode !== "chess:classic") return null;
  return new Chess((match.state as ClassicState).fen).turn();
}

function PlayerBar({
  player,
  match,
  meId,
  near = false,
}: {
  player: Player;
  match: MatchView;
  meId: Id<"users"> | undefined;
  near?: boolean;
}) {
  const { online, here } = useHere(player.userId);
  const isMe = player.userId === meId;
  const lookingBack = useLookingBack() !== null;
  const wayBack = near && lookingBack;
  const toMove = !lookingBack && match.status === "active" && sideToMove(match) === player.color;
  const winner = !wayBack && match.result && !match.result.draw && match.result.winners.includes(player.userId);
  const ready =
    match.mode === "chess:realtime" &&
    (match.state as RealtimeState)?.startAt === null &&
    (match.state as RealtimeState)?.ready.includes(player.userId);
  const color = COLOR_NAMES[player.color ?? ""] ?? "";
  const side = useClassicSide();
  const mine = player.color === "w" || player.color === "b" ? player.color : null;
  const took = side && mine ? side.captured[mine] : [];
  const lead = side && mine ? (mine === "w" ? side.captured.balance : -side.captured.balance) : 0;
  const accuracy = side?.accuracy && mine ? Math.round(side.accuracy[mine]) : null;
  const status = !isMe && here && match.status === "active" ? `${color}, here now` : color;
  return (
    <div className="flex min-h-12 items-center gap-3 px-1">
      <PlayerAvatar player={player} size={36} online={online} dotRing="background" />
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold">
          {isMe ? "You" : player.name} {player.badge}
        </p>
        {took.length > 0 || lead > 0 ? (
          <p className="flex items-center gap-1.5 text-footnote text-muted-foreground">
            <CapturedPieces kinds={took} color={mine === "w" ? "b" : "w"} balance={lead} />
            {!isMe && here && match.status === "active" && <span className="truncate">here now</span>}
          </p>
        ) : (
          <p className="truncate text-footnote text-muted-foreground">{status}</p>
        )}
      </div>
      {toMove &&
        (isMe ? (
          <motion.span
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ type: "spring", bounce: 0.2, duration: 0.3 }}
            className="pointer-events-none rounded-full bg-primary px-3.5 py-2 font-display text-callout text-primary-foreground"
          >
            Your move
          </motion.span>
        ) : (
          <span className="pointer-events-none rounded-full bg-muted px-3 py-1.5 text-footnote font-semibold text-muted-foreground">
            To move
          </span>
        ))}
      {ready && <Chip tone="quiet">Ready</Chip>}
      {accuracy !== null && (
        <span className={cn("flex flex-col items-end leading-none", wayBack && "phone-landscape:hidden")} data-accuracy={accuracy}>
          <span className="font-display text-body tabular-nums">{accuracy}%</span>
          <span className="text-caption text-muted-foreground">accuracy</span>
        </span>
      )}
      {winner && <Chip tone="win">Winner</Chip>}
      {wayBack && <BackToNowPill />}
    </div>
  );
}

const SEAT_ORDER = ["red", "blue", "yellow", "green"];
const SIDES = ["bottom", "left", "top", "right"] as const;
const CORNER: Record<(typeof SIDES)[number], CSSProperties> = {
  bottom: { left: 0, bottom: 0 },
  left: { left: 0, top: 0 },
  top: { right: 0, top: 0 },
  right: { right: 0, bottom: 0 },
};

function useOut(match: MatchView): (color: string | undefined) => string | undefined {
  const rt = useQuery(api.chess.rtState, match.mode === "chess:realtime4" ? { id: match._id } : "skip");
  const fallen = (rt?.snapshot as RtState | null)?.out ?? [];
  const gone = match.mode === "chess:four" ? (match.state as FourState).out : fallen.map(({ color }) => ({ color, reason: "king" }));
  return (color) => gone.find((o) => o.color === color)?.reason;
}

function FourSeats({ match, meId }: { match: MatchView; meId: Id<"users"> | undefined }) {
  const outOf = useOut(match);
  const classic = match.mode === "chess:four" ? (match.state as FourState) : null;
  const rt = match.mode === "chess:realtime4" ? (match.state as RealtimeState) : null;
  const myColor = match.players.find((p) => p.userId === meId)?.color ?? "red";
  const base = SEAT_ORDER.indexOf(myColor);
  const captures = useMemo(() => (classic ? fourCaptures(classic) : null), [classic]);
  return (
    <div className="pointer-events-none absolute inset-0" aria-label="Players">
      {match.players.map((p) => {
        const side = SIDES[(SEAT_ORDER.indexOf(p.color!) - base + 4) % 4];
        const toMove = match.status === "active" && classic?.turn === p.color;
        const ready = rt && rt.startAt === null && rt.ready.includes(p.userId);
        const winner = match.result?.winners.includes(p.userId);
        return (
          <Seat
            key={p.userId}
            player={p}
            isMe={p.userId === meId}
            style={CORNER[side]}
            out={outOf(p.color)}
            toMove={toMove}
            ready={!!ready}
            winner={!!winner}
            points={classic ? classic.points[p.color as keyof FourState["points"]] : null}
            captured={captures?.[p.color as keyof FourState["points"]] ?? []}
          />
        );
      })}
    </div>
  );
}

function Seat({
  player: p,
  isMe,
  style,
  out,
  toMove,
  ready,
  winner,
  points,
  captured,
}: {
  player: Player;
  isMe: boolean;
  style: CSSProperties;
  out?: string;
  toMove: boolean;
  ready: boolean;
  winner: boolean;
  points: number | null;
  captured: Capture4[];
}) {
  const { online } = useHere(p.userId);
  const color = seatColor(p, !!out);
  return (
    <div
      data-seat={p.color}
      className="absolute flex h-[21.4%] w-[21.4%] flex-col items-center justify-center gap-0.5 text-center"
      style={style}
    >
      <span
        className={cn("relative mb-[3px] flex rounded-full transition-shadow duration-300", out && "opacity-50 grayscale")}
        style={{ boxShadow: toMove ? `0 0 0 2px var(--background), 0 0 0 4px ${color}` : undefined }}
      >
        <PlayerAvatar player={p} size={32} online={online} dotRing="background" />
      </span>
      <span data-seat-name className="w-full truncate px-0.5 text-caption font-semibold">
        {isMe ? "You" : p.name}
      </span>
      <span className="flex items-center gap-1 text-footnote font-semibold tabular-nums leading-none">
        {winner ? (
          <CrownSimpleIcon size={14} weight="fill" className="text-[var(--tile-yellow)]" aria-label="Winner" />
        ) : (
          <SeatDot color={color} />
        )}
        {out ? outText(out) : ready ? "Ready" : points !== null ? points : COLOR_NAMES[p.color!]}
        {captured.length > 0 && <FourCaptured captured={captured} />}
      </span>
    </div>
  );
}

const FOUR_ORDER = ["Q", "R", "B", "N", "P"];
const FOUR_SHOWN = 4;

function FourCaptured({ captured }: { captured: Capture4[] }) {
  const sorted = [...captured].sort((a, b) => FOUR_ORDER.indexOf(a.kind) - FOUR_ORDER.indexOf(b.kind));
  const extra = sorted.length - FOUR_SHOWN;
  return (
    <span className="ml-0.5 flex h-3 items-center" aria-label={`Took ${captured.length}`} data-captured={captured.length}>
      {sorted.slice(0, FOUR_SHOWN).map((c, i) => (
        <img
          key={i}
          src={pieceSrc({ color: c.color, kind: c.kind, dead: c.dead })}
          alt=""
          draggable={false}
          className="-ml-1 size-3 first:ml-0"
        />
      ))}
      {extra > 0 && <span className="ml-0.5 text-caption leading-none text-muted-foreground">+{extra}</span>}
    </span>
  );
}

function FourStatus({ match, meId }: { match: MatchView; meId: Id<"users"> | undefined }) {
  const classic = match.mode === "chess:four" ? (match.state as FourState) : null;
  const up = classic && match.status === "active" ? match.players.find((p) => p.color === classic.turn) : undefined;
  if (useLookingBack())
    return (
      <div className="flex min-h-12 items-center justify-center">
        <BackToNowPill />
      </div>
    );
  if (!up) return match.mode === "chess:four" ? <div className="min-h-12" /> : null;
  return (
    <p className="flex min-h-12 items-center justify-center gap-2 font-display text-heading">
      <SeatDot color={seatColor(up)} size="md" />
      <TurnText up={up} meId={meId} />
    </p>
  );
}

const outText = (reason: string) =>
  ({ checkmate: "Mated", stalemate: "Stalemated", resign: "Resigned", timeout: "Timed out", king: "King fell" })[reason] ?? "Out";

function ChessScores({ match, meId }: { match: MatchView; meId: Id<"users"> | undefined }) {
  const outOf = useOut(match);
  const classic = match.mode === "chess:four" ? (match.state as FourState) : null;
  const toMove = classic ? classic.turn : sideToMove(match);
  const lines = match.players.map((p, seat) => {
    const out = outOf(p.color);
    const up = match.status === "active" && toMove === p.color;
    const points = classic?.points[p.color as keyof FourState["points"]];
    return {
      seat,
      out: !!out,
      up,
      points: points ?? 0,
      score: points,
      label: points === undefined ? undefined : plural(points, "point"),
      detail: out ? outText(out) : up ? (p.userId === meId ? "Your move" : "To move") : COLOR_NAMES[p.color!],
    };
  });
  return (
    <Scores
      match={match}
      meId={meId}
      title={classic ? "Scores" : "Players"}
      lines={lines.sort((a, b) => b.points - a.points || Number(a.out) - Number(b.out))}
    />
  );
}

function Resign({ match, me }: { match: MatchView; me: Player }) {
  const out = useOut(match)(me.color);
  if (out) return null;
  return (
    <MenuResign
      match={match}
      detail={
        match.players.length > 2
          ? "Your army turns grey and the others play on. You keep your place for how long you lasted."
          : "Your opponent gets the win and the rating points."
      }
    />
  );
}

function Controls({ match, me, confirm, beside }: { match: MatchView; me: Player; confirm?: ReactNode; beside?: ReactNode }) {
  const out = useOut(match)(me.color);
  if (out) return <DockNote>You're out. Stick around to see who wins.</DockNote>;
  if (match.players.length > 2) return confirm ?? <div className="h-[60px]" />;
  const offered = match.drawOffer && match.drawOffer !== me.userId;
  return (
    <div className="flex flex-col gap-2.5">
      {offered && <DrawOffered match={match} />}
      {confirm ?? (!offered && <OfferDraw match={match} me={me} beside={beside} />)}
    </div>
  );
}

function DrawOffered({ match }: { match: MatchView }) {
  const accept = useMutation(api.matches.offerDraw);
  const decline = useMutation(api.matches.declineDraw);
  return (
    <div className="flex h-[60px] items-center gap-2 rounded-lg bg-card p-2 pl-4 ring-2 ring-primary/60">
      <HandshakeIcon size={22} weight="fill" className="shrink-0 text-primary phone-landscape:hidden" />
      <span className="min-w-0 flex-1 font-semibold phone-landscape:text-footnote">Draw offered</span>
      <AsyncButton size="sm" variant="secondary" onClick={() => decline({ id: match._id })}>
        No
      </AsyncButton>
      <AsyncButton size="sm" onClick={() => accept({ id: match._id, accept: true })}>
        Accept
      </AsyncButton>
    </div>
  );
}

function OfferDraw({ match, me, beside }: { match: MatchView; me: Player; beside?: ReactNode }) {
  const offer = useMutation(api.matches.offerDraw);
  const waiting = match.drawOffer === me.userId;
  const opponent = match.players.find((p) => p.userId !== me.userId)!;
  return (
    <ActionRail>
      <ConfirmButton
        tone="default"
        trigger={
          <Button variant="card" size="dock" disabled={waiting} icon={<HandshakeIcon weight="bold" />}>
            {waiting ? "Draw offered" : "Offer draw"}
          </Button>
        }
        title="Offer a draw?"
        detail={`If ${opponent.name} accepts, the game ends in a draw.`}
        keep="Keep playing"
        confirm="Offer draw"
        onConfirm={() => offer({ id: match._id })}
      />
      {beside}
    </ActionRail>
  );
}
