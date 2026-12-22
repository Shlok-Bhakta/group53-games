import { useEffect, useRef, type ReactNode } from "react";
import { useConvex } from "convex/react";
import { Link } from "react-router";
import { motion, useInView } from "motion/react";
import { ArchiveIcon, LockSimpleIcon } from "@phosphor-icons/react";
import { games, type GameCard } from "@/games";
import { Disclosure } from "@/components/ui/disclosure";
import { LargeTitle } from "@/components/AppHeader";
import { NotificationBanner } from "@/components/NotificationBanner";
import { SectionTitle } from "@/components/parts";
import { AvatarStack } from "@/components/PlayerAvatar";
import { ShareButton } from "@/components/ShareButton";
import { useNotifications } from "@/notifications";
import { usePlayingIn } from "@/presence";
import { cn } from "@/lib/utils";

export function Games() {
  const push = useNotifications();
  const locked = push.state !== "on" && push.state !== "unsupported";
  const on = (shelf: GameCard["shelf"]) => games.filter((g) => g.shelf === shelf);
  const retired = on("retired");

  return (
    <div className="flex flex-col gap-7">
      <div>
        <LargeTitle title="Games" />
        <div className="mb-4 empty:hidden">
          <NotificationBanner push={push} />
        </div>
        <Shelf games={on(undefined)} locked={locked} />
      </div>
      <section aria-label="Work in progress">
        <SectionTitle className="pb-2.5">Work in progress</SectionTitle>
        <Shelf games={on("wip")} locked={locked} />
      </section>
      {retired.length > 0 && (
        <Disclosure icon={<ArchiveIcon weight="fill" />} title="Retired" label="Retired games">
          <Shelf games={retired} locked={locked} className="pt-2" />
        </Disclosure>
      )}
    </div>
  );
}

function Shelf({ games, locked, className }: { games: GameCard[]; locked: boolean; className?: string }) {
  return (
    <div className={cn("grid grid-cols-2 gap-3 phone-landscape:grid-cols-3", className)}>
      {games.map((g, i) => (
        <Card key={g.path} game={g} index={i} locked={locked} />
      ))}
    </div>
  );
}

function Card({ game: g, index: i, locked }: { game: GameCard; index: number; locked: boolean }) {
  const convex = useConvex();
  return (
    <motion.article
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: "spring", bounce: 0, duration: 0.45, delay: i * 0.04 }}
      data-slot="card"
      className="relative flex flex-col overflow-hidden rounded-lg bg-card transition-transform duration-100 has-[a:active]:scale-[0.97]"
    >
      <div className="relative h-28 overflow-hidden bg-muted/60 [background-image:radial-gradient(color-mix(in_oklch,var(--foreground)_9%,transparent)_1px,transparent_1px)] [background-size:14px_14px]">
        <PlayWhenSeen onSeen={g.prefetch && (() => g.prefetch!(convex))}>{g.banner()}</PlayWhenSeen>
        <PlayingNow gamePath={g.path} />
      </div>
      <div className="flex flex-1 items-center gap-2 px-3 py-2.5">
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-body">{g.name}</h2>
          {g.by && <p className="text-footnote text-muted-foreground">by {g.by}</p>}
        </div>
        {locked && (
          <LockSimpleIcon
            weight="bold"
            className={cn("shrink-0 text-muted-foreground", g.shareOnCard && "mt-1 self-start")}
            role="img"
            aria-label="Locked"
          />
        )}
      </div>
      {!locked && (
        <Link
          to={g.path}
          aria-label={g.shelf === "retired" ? `Past ${g.name} games` : `Play ${g.name}`}
          className="absolute inset-0 rounded-lg"
          onPointerDown={g.prefetch && (() => g.prefetch!(convex))}
        />
      )}
      {g.shareOnCard && (
        <div className="absolute right-0 bottom-0">
          <ShareButton path={g.path} name={g.name} />
        </div>
      )}
    </motion.article>
  );
}

function PlayingNow({ gamePath }: { gamePath: string }) {
  const playing = usePlayingIn(gamePath);
  if (playing.length === 0) return null;
  return (
    <span className="absolute right-2 bottom-2" role="img" aria-label={`${playing.map((p) => p.name).join(", ")} playing now`}>
      <AvatarStack people={playing.map((p) => ({ name: p.name, image: p.image }))} size={24} />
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
      className={cn("absolute inset-0", !seen && "invisible")}
      aria-hidden={seen ? undefined : true}
      data-art={seen ? "played" : "waiting"}
    >
      <div key={seen ? "seen" : "waiting"} className="absolute top-1/2 left-1/2 grid w-80 -translate-1/2 scale-50 place-items-center">
        {children}
      </div>
    </div>
  );
}
