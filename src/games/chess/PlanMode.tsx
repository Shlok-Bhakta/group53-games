import { useEffect, useRef, type ReactNode } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";
import { CheckIcon, LightningIcon, TreeStructureIcon } from "@phosphor-icons/react";
import type { ClassicState } from "../../../convex/chess";
import type { MatchView } from "../../../convex/matches";
import { sideAt, type Side } from "../../../convex/chess/plan";
import { Button } from "@/components/ui/button";
import { PlanBoard } from "./PlanBoard";
import type { Planning } from "./usePlan";

export function usePlanScreen(match: MatchView) {
  const [params] = useSearchParams();
  const { pathname, state } = useLocation();
  const navigate = useNavigate();
  const opened = (state as { opened?: boolean } | null)?.opened;
  return {
    on: params.get("plan") === match.status,
    open: () => void navigate(`${pathname}?plan=${match.status}`, { state: { opened: true } }),
    close: () => void (opened ? navigate(-1) : navigate(pathname, { replace: true })),
  };
}

export function PlanButton({ ready = 0, onOpen, children }: { ready?: number; onOpen: () => void; children?: ReactNode }) {
  return (
    <Button
      variant="card"
      size="dock"
      icon={ready ? <LightningIcon weight="fill" className="text-primary" /> : <TreeStructureIcon weight="bold" />}
      onClick={onOpen}
    >
      {children ?? (ready ? `Plan, ${ready} ready` : "Plan ahead")}
    </Button>
  );
}

function useMoveNews(moves: ClassicState["moves"], me: Side | null, opponent: string | undefined) {
  const seen = useRef(moves.length);
  useEffect(() => {
    const from = seen.current;
    seen.current = moves.length;
    if (!me || moves.length <= from) return;
    const news = moves
      .slice(from)
      .map((m, i) => `${sideAt(from + i) === me ? "You" : opponent} ${m.planned ? "answered" : "played"} ${m.san}.`);
    toast(news.join(" "));
  }, [moves, me, opponent]);
}

export function PlanMode({
  match,
  fen,
  last,
  planning,
  bottom,
  me,
  onPlay,
  onDone,
}: {
  match: MatchView;
  fen: string;
  last?: string;
  planning: Planning;
  bottom: Side;
  me: Side | null;
  onPlay: (lan: string) => void;
  onDone: () => void;
}) {
  const opponent = match.players.find((p) => p.color !== me)?.name;
  useMoveNews((match.state as ClassicState).moves, me, opponent);
  return (
    <PlanBoard
      fen={fen}
      last={last}
      planning={planning}
      bottom={bottom}
      me={me}
      opponent={opponent}
      onPlay={onPlay}
      exit={{ label: "Done", icon: <CheckIcon weight="bold" />, onClick: onDone }}
    />
  );
}
