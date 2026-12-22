import { useEffect, useRef, type ReactNode } from "react";
import { ListIcon, ShareNetworkIcon, SlidersHorizontalIcon, XIcon } from "@phosphor-icons/react";
import type { MatchView } from "../../convex/matches";
import {
  MODES,
  acceptPath,
  gameOf,
  matchPath,
  settingApplies,
  settingLabel,
  settingsOf,
  type ModeKey,
  type Setting,
} from "../../convex/modes";
import type { MenuSlotRefs } from "@/components/game/menuSlots";
import { ResignButton } from "@/components/match/ResignButton";
import { Group, WholeWords, fullModeLabel } from "@/components/parts";
import { Rules } from "@/components/Rules";
import { Button, IconButton } from "@/components/ui/button";
import { Disclosure } from "@/components/ui/disclosure";
import { Drawer, DrawerClose, DrawerContent, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { shareLink } from "@/share";
import { cn } from "@/lib/utils";

export function MenuButton({ onClick, className }: { onClick: () => void; className?: string }) {
  return (
    <IconButton label="Menu" onClick={onClick} className={className}>
      <ListIcon size={22} weight="bold" />
    </IconButton>
  );
}

export function SideMenu({
  open,
  onOpenChange,
  title,
  scores,
  rules,
  children,
  settings,
  share,
  footer,
  slots,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  scores?: ReactNode;
  rules: string[];
  children?: ReactNode;
  settings?: ReactNode;
  share: { path: string; text: string };
  footer?: ReactNode;
  slots?: MenuSlotRefs;
}) {
  return (
    <Drawer open={open} onOpenChange={onOpenChange} direction="right">
      <DrawerContent className="w-[86%] max-w-sm overflow-hidden" aria-describedby={undefined}>
        <div className="flex h-full flex-col gap-6 overflow-y-auto overscroll-contain pl-4 pr-[max(1rem,var(--safe-right))] pb-[calc(var(--safe-bottom)+20px)] pt-[calc(var(--safe-top)+34px)]">
          <DrawerHeader className="flex-row items-center justify-between gap-2 px-1 py-0 text-left">
            <DrawerTitle className="min-w-0 font-display text-title">
              <WholeWords text={title} />
            </DrawerTitle>
            <DrawerClose asChild>
              <IconButton label="Close" variant="secondary" className="shrink-0">
                <XIcon weight="bold" />
              </IconButton>
            </DrawerClose>
          </DrawerHeader>
          {scores}
          {slots && <div ref={slots.scores} className="flex flex-col gap-6 empty:hidden" />}
          <Rules rules={rules} defaultOpen={false} />
          {children}
          {slots && <div ref={slots.more} className="flex flex-col gap-6 empty:hidden" />}
          <div className="flex flex-col gap-2">
            {settings}
            <Button variant="secondary" className="h-14 w-full rounded-lg" onClick={() => void shareLink(share.path, share.text)}>
              <ShareNetworkIcon weight="bold" /> Share this game
            </Button>
          </div>
          <div className="mt-auto empty:hidden">{footer}</div>
          {slots && <div ref={slots.footer} className="mt-auto empty:hidden" />}
        </div>
      </DrawerContent>
    </Drawer>
  );
}

export function GameMenu({
  match,
  ...menu
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  match: MatchView;
  rules: string[];
  scores?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  slots?: MenuSlotRefs;
}) {
  const title = MODES[match.mode as ModeKey]?.title ?? gameOf(match.mode);
  const { onOpenChange } = menu;
  const over = match.status === "finished";
  const wasOver = useRef(over);
  useEffect(() => {
    if (over && !wasOver.current) onOpenChange(false);
    wasOver.current = over;
  }, [over, onOpenChange]);
  return (
    <SideMenu
      {...menu}
      title={fullModeLabel(match.mode)}
      settings={<MatchSettings match={match} />}
      share={{
        path: match.status === "waiting" ? acceptPath(match) : matchPath(match),
        text: `${title[0].toUpperCase()}${title.slice(1)} on Group 53:`,
      }}
    />
  );
}

export function MenuResign({ match, detail }: { match: MatchView; detail: string }) {
  return <ResignButton match={match} detail={detail} className="h-14 w-full rounded-lg" />;
}

function MatchSettings({ match }: { match: MatchView }) {
  const value = settingsOf(match.mode, match.settings);
  const defs = ((MODES[match.mode as ModeKey]?.settings ?? []) as readonly Setting[]).filter((s) => settingApplies(s, value));
  if (defs.length === 0) return null;
  return (
    <Disclosure icon={<SlidersHorizontalIcon weight="bold" />} title="Settings" label="Game settings">
      <Group className="mt-1 bg-muted/50">
        {defs.map((s) => (
          <div key={s.key} className="flex min-h-12 items-center gap-3 px-3 py-2">
            <span className="min-w-0 flex-1 text-callout text-muted-foreground">{s.label}</span>
            <span className={cn("shrink-0 text-callout font-semibold", value[s.key] !== s.default && s.kind !== "seed" && "text-primary")}>
              {settingLabel(match.mode, s.key, value[s.key])}
            </span>
          </div>
        ))}
      </Group>
    </Disclosure>
  );
}
