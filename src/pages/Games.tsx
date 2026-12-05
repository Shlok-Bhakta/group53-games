import { useEffect, useRef, type ReactNode } from "react";
import { useConvex } from "convex/react";
import { Link } from "react-router";
import { motion, useInView } from "motion/react";
import { ArchiveIcon, ClockCounterClockwiseIcon, HammerIcon, LockSimpleIcon, PlayIcon, ShareNetworkIcon } from "@phosphor-icons/react";
import { games, type GameCard } from "@/games";
import { Button, IconButton } from "@/components/ui/button";
import { Disclosure } from "@/components/ui/disclosure";
import { LargeTitle } from "@/components/AppHeader";
import { NotificationBanner } from "@/components/NotificationBanner";
import { AvatarStack } from "@/components/PlayerAvatar";
import { useNotifications } from "@/notifications";
import { usePlayingIn } from "@/presence";
import { shareLink } from "@/share";
import { cn } from "@/lib/utils";

export function Games() {
  const push = useNotifications();
  const locked = push.state !== "on" && push.state !== "unsupported";
  const live = games.filter((g) => !g.retired);
  const retired = games.filter((g) => g.retired);

  return (
    <div className="flex flex-col gap-5">
      <LargeTitle title="Games" />
      <NotificationBanner push={push} />

      {live.map((g, i) => (
        <Card key={g.path} game={g} index={i} locked={locked} />
      ))}

      {retired.length > 0 && (
        <Disclosure icon={<ArchiveIcon weight="fill" />} title="Retired" label="Retired games">
          <div className="flex flex-col gap-5 pt-2">
            {retired.map((g, i) => (
              <Card key={g.path} game={g} index={i} locked={locked} />
            ))}
          </div>
        </Disclosure>
      )}
    </div>
  );
}

function Card({ game: g, index: i, locked }: { game: GameCard; index: number; locked: boolean }) {
  const convex = useConvex();
  return (
    <motion.article
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: "spring", bounce: 0, duration: 0.45, delay: i * 0.06 }}
      data-slot="card"
      className="overflow-hidden rounded-lg bg-card"
    >
      <div className="relative grid place-items-center bg-muted/60 px-4 py-9 [background-image:radial-gradient(color-mix(in_oklch,var(--foreground)_9%,transparent)_1px,transparent_1px)] [background-size:14px_14px]">
        <PlayWhenSeen onSeen={g.prefetch && (() => g.prefetch!(convex))}>{g.banner()}</PlayWhenSeen>
      </div>
      <div className="p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-title">{g.name}</h2>
          {g.wip ? (
            <span className="flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-footnote font-semibold text-muted-foreground">
              <HammerIcon weight="bold" /> Soon
            </span>
          ) : (
            <PlayingNow gamePath={g.path} />
          )}
        </div>
        <p className="mt-1.5 text-callout text-muted-foreground">{g.blurb}</p>
        <div className="mt-5 flex gap-2.5">
          {g.wip ? (
            <Button size="xl" className="flex-1" variant="secondary" disabled>
              Coming soon
            </Button>
          ) : g.retired ? (
            <Button size="xl" className="flex-1" variant="secondary" asChild>
              <Link to={g.path} aria-label={`Past ${g.name} games`}>
                <ClockCounterClockwiseIcon weight="bold" /> Past games
              </Link>
            </Button>
          ) : locked ? (
            <Button size="xl" className="flex-1" variant="secondary" disabled>
              <LockSimpleIcon weight="bold" /> Locked
            </Button>
          ) : (
            <Button size="xl" className="flex-1" asChild>
              <Link to={g.path} aria-label={`Play ${g.name}`} onPointerDown={g.prefetch && (() => g.prefetch!(convex))}>
                <PlayIcon weight="fill" /> Play
              </Link>
            </Button>
          )}
          <IconButton
            label={`Share ${g.name}`}
            variant="secondary"
            size="icon-xl"
            onClick={() => void shareLink(g.path, `${g.name} on Group 53:`)}
          >
            <ShareNetworkIcon weight="bold" />
          </IconButton>
        </div>
      </div>
    </motion.article>
  );
}

function PlayingNow({ gamePath }: { gamePath: string }) {
  const playing = usePlayingIn(gamePath);
  if (playing.length === 0) return null;
  const label = playing.length === 1 ? `${playing[0].name} is playing` : `${playing.length} playing`;
  return (
    <span className="flex min-w-0 items-center gap-2 text-footnote font-medium text-muted-foreground">
      <AvatarStack people={playing.map((p) => ({ name: p.name, image: p.image }))} size={24} />
      <span className="truncate">{label}</span>
    </span>
  );
}

function PlayWhenSeen({ children, onSeen }: { children: ReactNode; onSeen?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, amount: 0.6 });
  const onSeenRef = useRef(onSeen);
  onSeenRef.current = onSeen;
  useEffect(() => {
    if (seen) onSeenRef.current?.();
  }, [seen]);
  return (
    <div
      ref={ref}
      className={cn("w-full", !seen && "invisible")}
      aria-hidden={seen ? undefined : true}
      data-art={seen ? "played" : "waiting"}
    >
      <div key={seen ? "seen" : "waiting"} className="grid w-full place-items-center">
        {children}
      </div>
    </div>
  );
}
