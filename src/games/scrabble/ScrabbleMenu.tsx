import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { PencilSimpleIcon } from "@phosphor-icons/react";
import type { Id } from "../../../convex/_generated/dataModel";
import type { MatchView } from "../../../convex/matches";
import { settingsOf, type ModeKey } from "../../../convex/modes";
import type { ScrabbleState } from "../../../convex/scrabble/engine";
import { GameMenu, MenuResign } from "@/components/GameMenu";
import { Button } from "@/components/ui/button";
import { MenuSection, Scores } from "@/components/game/MenuParts";
import { SeatDot } from "@/components/game/SeatDot";
import { seatColor } from "@/games/seats";
import type { Player } from "@/games/types";
import { plural } from "@/lib/text";
import { cn } from "@/lib/utils";
import { scrabbleRules } from "./rules";

type Planning = { userId: Id<"users">; count: number }[] | undefined;

export function ScrabbleMenu({
  open,
  onOpenChange,
  match,
  state,
  meId,
  planning,
  playing,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  match: MatchView;
  state: ScrabbleState;
  meId: Id<"users"> | undefined;
  planning: Planning;
  playing: boolean;
}) {
  return (
    <GameMenu
      open={open}
      onOpenChange={onOpenChange}
      match={match}
      rules={scrabbleRules(match.mode as ModeKey, settingsOf(match.mode, match.settings))}
      scores={<ScrabbleScores match={match} state={state} meId={meId} planning={planning} />}
      footer={
        playing && (
          <MenuResign
            match={match}
            detail={
              match.players.length > 2
                ? "Your tiles go back in the bag and the others play on. You place last."
                : "The other player wins and gets the rating points."
            }
          />
        )
      }
    >
      <WordsPlayed match={match} state={state} meId={meId} />
    </GameMenu>
  );
}

export function ScrabbleScores({
  match,
  state,
  meId,
  planning,
}: {
  match: MatchView;
  state: ScrabbleState;
  meId: Id<"users"> | undefined;
  planning?: Planning;
}) {
  const active = match.status === "active";
  const { rounds } = settingsOf(match.mode, match.settings);
  return (
    <Scores
      match={match}
      meId={meId}
      title={active ? `Round ${state.round}${rounds > 0 ? ` of ${rounds}` : ""}` : undefined}
      lines={match.players
        .map((p, seat) => ({ p, seat }))
        .sort((a, b) => state.scores[b.seat] - state.scores[a.seat])
        .map(({ p, seat }) => {
          const isMe = p.userId === meId;
          const out = state.out.includes(seat);
          const up = active && state.turn === seat;
          const planned = isMe ? 0 : (planning?.find((x) => x.userId === p.userId)?.count ?? 0);
          return {
            seat,
            out,
            up,
            score: state.scores[seat],
            label: plural(state.scores[seat], "point"),
            detail: (
              <>
                {out ? "Resigned" : up ? (isMe ? "Your move" : "Their move") : active && plural(state.racks[seat], "tile")}
                {planned > 0 && (
                  <span className="flex items-center gap-0.5" aria-label={`Planning ${plural(planned, "tile")}`}>
                    · <PencilSimpleIcon weight="fill" size={12} /> {planned}
                  </span>
                )}
              </>
            ),
          };
        })}
    />
  );
}

export function WordsPlayed({ match, state, meId }: { match: MatchView; state: ScrabbleState; meId: Id<"users"> | undefined }) {
  const plays = state.moves
    .map((m, i) => ({ m, i }))
    .filter(({ m }) => m.kind === "play")
    .reverse();
  if (plays.length === 0) return null;
  return (
    <MenuSection title="Words played">
      <ul data-slot="card" className="divide-y divide-border overflow-hidden rounded-lg bg-muted/50">
        {plays.map(({ m, i }) => (
          <PlayedWords key={i} words={m.words!} by={match.players[m.seat]} isMe={match.players[m.seat]?.userId === meId} score={m.score} />
        ))}
      </ul>
    </MenuSection>
  );
}

function PlayedWords({
  words,
  by,
  isMe,
  score,
}: {
  words: { word: string; score: number }[];
  by: Player | undefined;
  isMe: boolean;
  score: number;
}) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <li className="px-3 py-2">
      <div className="flex items-center gap-2">
        <SeatDot color={seatColor(by)} />
        <span className="min-w-0 flex-1 truncate text-footnote text-muted-foreground">{isMe ? "You" : by?.name}</span>
        <span className="text-footnote font-semibold tabular-nums">+{score}</span>
      </div>
      <div className="mt-1 flex flex-wrap gap-1.5">
        {words.map((w) => (
          <Button
            key={w.word}
            variant="bare"
            size="pill"
            onClick={() => setOpen((o) => (o === w.word ? null : w.word))}
            aria-expanded={open === w.word}
            className="-my-1 py-1"
          >
            <span
              className={cn(
                "grid min-h-9 place-items-center rounded-md px-2.5 font-display text-callout tracking-wide transition-colors",
                open === w.word ? "bg-primary text-primary-foreground" : "bg-card",
              )}
            >
              {w.word}
            </span>
          </Button>
        ))}
      </div>
      <AnimatePresence initial={false}>{open && <Definition key={open} word={open} />}</AnimatePresence>
    </li>
  );
}

const definitions = new Map<string, Promise<{ part: string; text: string } | null>>();
function define(word: string) {
  if (!definitions.has(word)) {
    definitions.set(
      word,
      fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word.toLowerCase())}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          const m = d?.[0]?.meanings?.[0];
          return m ? { part: m.partOfSpeech as string, text: m.definitions?.[0]?.definition as string } : null;
        })
        .catch(() => null),
    );
  }
  return definitions.get(word)!;
}

function Definition({ word }: { word: string }) {
  const [def, setDef] = useState<{ part: string; text: string } | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void define(word).then((d) => live && setDef(d));
    return () => {
      live = false;
    };
  }, [word]);
  return (
    <motion.p
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: "auto" }}
      exit={{ opacity: 0, height: 0 }}
      className="overflow-hidden text-footnote"
    >
      <span className="block pt-2">
        {def === undefined ? (
          "Looking it up…"
        ) : def ? (
          <>
            <span className="italic text-muted-foreground">{def.part}. </span>
            {def.text}
          </>
        ) : (
          "No definition found, but it's in the word list."
        )}
      </span>
    </motion.p>
  );
}
