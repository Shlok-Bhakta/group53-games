import { useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router";
import { useMutation, useQuery } from "convex/react";
import { AnimatePresence, motion } from "motion/react";
import { ArchiveIcon, CaretRightIcon, CheckIcon, MagnifyingGlassIcon, SpinnerGapIcon, SwordIcon } from "@phosphor-icons/react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { MODES, flexibleSeats, isRetired, matchPath, modeBySlug, modePath, modesOf, type ModeKey, type Settings } from "../../convex/modes";
import { NavBar } from "@/components/AppHeader";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { AsyncButton, usePending } from "@/components/AsyncButton";
import { ListRow } from "@/components/ListRow";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { Rules } from "@/components/Rules";
import { SettingsSection, useModeSettings } from "@/components/SettingsPicker";
import { Chip, Group, Leaderboard, MatchRow, ResultChip, Section, TurnChip, fullModeLabel } from "@/components/parts";
import { ShareButton } from "@/components/ShareButton";
import type { GameUI } from "@/games";
import type { MatchView } from "../../convex/matches";
import { OnlineDot, usePresence } from "@/presence";
import { cn } from "@/lib/utils";

export function ModePage({ game }: { game: GameUI }) {
  const { slug } = useParams<{ slug: string }>();
  const modes = modesOf(game.key);
  const mode = slug === undefined && modes.length === 1 ? modes[0] : modeBySlug(game.key, slug ?? "");
  if (!mode) return <Navigate to={game.path} replace />;
  return <ModeScreen key={mode} game={game} mode={mode} />;
}

function ModeScreen({ game, mode }: { game: GameUI; mode: ModeKey }) {
  const lobby = useQuery(api.matches.lobby, { mode });
  const me = useQuery(api.users.me);
  const ratings = useQuery(api.ratings.mine);
  const queue = useMutation(api.matches.queue);
  const navigate = useNavigate();
  const [settings, setSettings] = useModeSettings(mode);
  const title = fullModeLabel(mode);
  const flexible = flexibleSeats(mode);
  const waiting = lobby?.waiting ?? [];
  const openLobby = waiting.find((m) => !m.rematchOf && (m.invited.length === 0 || m.openSeats));
  const retired = isRetired(game.key);
  const queueJoins = !!lobby?.open.some((m) => !m.rematchOf);
  const joining = queueJoins && !openLobby;
  const settingsSection = (
    <SettingsSection
      mode={mode}
      value={settings}
      onChange={setSettings}
      defaultOpen={new URLSearchParams(location.search).has("settings")}
      preview={game.setup?.({ mode, settings, onChange: setSettings })}
    />
  );

  return (
    <div className="flex flex-col gap-7">
      <NavBar
        title={title}
        back={modesOf(game.key).length === 1 ? "/games" : game.path}
        action={<ShareButton path={modePath(mode)} name={title} />}
      />

      {lobby === undefined || lobby === null ? (
        <Skeleton className="h-14 rounded-lg" />
      ) : (
        <div className="flex flex-col gap-2">
          {waiting.map((m) => (
            <WaitingCard key={m._id} match={m} meId={me?._id} />
          ))}
          {retired ? (
            waiting.length === 0 && (
              <Button size="xl" className="w-full" variant="secondary" disabled>
                <ArchiveIcon weight="bold" /> Retired
              </Button>
            )
          ) : (
            <>
              {!openLobby && (
                <AsyncButton
                  size="xl"
                  className="w-full"
                  icon={<MagnifyingGlassIcon weight="bold" />}
                  onClick={() => queue({ mode, settings }).then((id) => navigate(matchPath({ _id: id, mode })))}
                >
                  {queueJoins ? "Join a game" : flexible ? "Open a game" : "Find a game"}
                </AsyncButton>
              )}
              {!joining && settingsSection}
            </>
          )}
        </div>
      )}

      {lobby && lobby.open.length > 0 && (
        <Section title="Open seats">
          {lobby.open.map((m) => (
            <MatchRow key={m._id} match={m} meId={me?._id} status={<Chip>Join</Chip>} />
          ))}
        </Section>
      )}
      {lobby && lobby.mine.length > 0 && (
        <Section title="Your games">
          {lobby.mine.map((m) => (
            <MatchRow key={m._id} match={m} meId={me?._id} status={<TurnChip match={m} meId={me?._id} />} />
          ))}
        </Section>
      )}
      {!retired && <Challenge mode={mode} meId={me?._id} settings={settings} sent={waiting} />}
      {!retired && joining && <div>{settingsSection}</div>}
      {modesOf(game.key).length === 1 && game.extra?.()}

      {ratings && <Rules rules={game.rules(mode, settings)} defaultOpen={!retired && !ratings[mode]?.games} />}

      {lobby && lobby.live.length > 0 && (
        <Section title="Happening now">
          {lobby.live.map((m) => (
            <MatchRow key={m._id} match={m} meId={me?._id} vs status={<Chip tone="quiet">Watch</Chip>} />
          ))}
        </Section>
      )}

      <Section title="Leaderboard" bare>
        <Leaderboard mode={mode} meId={me?._id} />
      </Section>

      {lobby && lobby.recent.length > 0 && (
        <Section title="Recent games">
          {lobby.recent.map((m) => (
            <MatchRow key={m._id} match={m} meId={me?._id} vs status={<ResultChip match={m} meId={me?._id} />} />
          ))}
        </Section>
      )}
    </div>
  );
}

function WaitingCard({ match, meId }: { match: MatchView; meId?: Id<"users"> }) {
  const seats = MODES[match.mode as ModeKey].players;
  const challenged = match.invitedPeople.filter((p) => p.userId !== meId).map((p) => p.name);
  const label = flexibleSeats(match.mode)
    ? `${match.players.length} in, waiting to start`
    : seats > 2
      ? `${match.players.length} of ${seats} in`
      : challenged.length
        ? `${match.rematchOf ? "Rematch" : "Challenge"} sent to ${challenged.join(", ")}`
        : "Looking for an opponent";
  return (
    <Link
      to={matchPath(match)}
      className="flex min-h-16 items-center gap-3 rounded-lg bg-primary/10 px-4 py-3 ring-2 ring-primary/50 transition-transform duration-100 active:scale-[0.98]"
    >
      <span className="grid size-11 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground">
        {challenged.length ? <SwordIcon size={22} weight="bold" /> : <MagnifyingGlassIcon size={22} weight="bold" />}
      </span>
      <span className="flex-1 font-semibold">{label}</span>
      <CaretRightIcon size={18} weight="bold" className="text-muted-foreground" />
    </Link>
  );
}

function Challenge({ mode, meId, settings, sent }: { mode: ModeKey; meId?: Id<"users">; settings: Settings; sent: MatchView[] }) {
  const crew = useQuery(api.profiles.crew);
  const challenge = useMutation(api.matches.challenge);
  const { isOnline } = usePresence();
  const navigate = useNavigate();
  const [pending, run] = usePending();
  const [busy, setBusy] = useState<string | null>(null);
  const [picked, setPicked] = useState<Id<"users">[]>([]);
  const m = MODES[mode];
  const multi = m.players > 2;
  const flexible = flexibleSeats(mode);
  const max = m.players - 1;
  const others = (crew ?? [])
    .filter((p) => p._id !== meId)
    .sort((a, b) => Number(isOnline(b._id)) - Number(isOnline(a._id)) || a.name.localeCompare(b.name));
  if (crew && others.length === 0) return null;

  const send = (opponents: Id<"users">[]) =>
    run(async () => {
      setBusy(opponents.length === 1 && !multi ? opponents[0] : "send");
      try {
        navigate(matchPath({ _id: await challenge({ mode, opponents, settings }), mode }));
      } finally {
        setBusy(null);
      }
    });
  const tap = (id: Id<"users">) => {
    if (!multi) return void send([id]);
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length < max ? [...p, id] : p));
  };
  const free = max - picked.length;
  const challenged = (id: Id<"users">) => !multi && sent.some((g) => !g.rematchOf && g.createdBy === meId && g.invited.includes(id));

  return (
    <Section title="Challenge" bare>
      <div className="flex flex-col gap-2.5">
        <Group>
          {others.map((p) => {
            const on = picked.includes(p._id);
            return (
              <ListRow
                key={p._id}
                size="lg"
                disabled={pending}
                aria-pressed={multi ? on : undefined}
                aria-label={multi ? p.name : `Challenge ${p.name}`}
                onClick={() => tap(p._id)}
                className={cn("py-2.5", on && "bg-primary/10")}
                leading={
                  <span className="relative shrink-0">
                    <PlayerAvatar player={p} size={40} />
                    <span className="absolute -bottom-0.5 -right-0.5">
                      <OnlineDot online={isOnline(p._id)} />
                    </span>
                  </span>
                }
                title={p.name}
                trailing={
                  busy === p._id ? (
                    <SpinnerGapIcon size={20} weight="bold" className="animate-spin text-muted-foreground" />
                  ) : challenged(p._id) ? (
                    <Chip tone="quiet">Sent</Chip>
                  ) : multi ? (
                    <span
                      className={cn(
                        "grid size-7 place-items-center rounded-full border-2 transition-colors",
                        on ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground/40",
                      )}
                    >
                      <AnimatePresence>
                        {on && (
                          <motion.span
                            initial={{ scale: 0.5, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            exit={{ scale: 0.5, opacity: 0 }}
                            transition={{ type: "spring", bounce: 0.4, duration: 0.3 }}
                          >
                            <CheckIcon size={16} weight="bold" />
                          </motion.span>
                        )}
                      </AnimatePresence>
                    </span>
                  ) : (
                    <SwordIcon size={20} weight="bold" className="text-muted-foreground" />
                  )
                }
              />
            );
          })}
        </Group>
        <AnimatePresence initial={false}>
          {multi && picked.length > 0 && (
            <motion.div
              key="send"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ type: "spring", bounce: 0, duration: 0.3 }}
              className="overflow-hidden"
            >
              <AsyncButton size="xl" className="mt-0.5 w-full" icon={<SwordIcon weight="bold" />} onClick={() => send(picked)}>
                {flexible
                  ? `Challenge ${picked.length}`
                  : free > 0
                    ? `Challenge ${picked.length}, open ${free} seat${free > 1 ? "s" : ""}`
                    : "Send challenge"}
              </AsyncButton>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </Section>
  );
}
