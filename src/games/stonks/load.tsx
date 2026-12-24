import { Suspense, use } from "react";
import { useParams } from "react-router";
import type { ConvexReactClient } from "convex/react";
import type { MatchView } from "../../../convex/matches";
import type { Id } from "../../../convex/_generated/dataModel";
import { InGame } from "./book";
import { BoardSkeleton, PlayerSkeleton, StockSkeleton } from "./skeletons";
import type * as StonksScreens from "./Stonks";
import { warmBoard } from "./warm";

// platform: React.lazy shows its fallback for a frame even when the code's already here; `use` on a settled, tracked promise returns at once.

type Mod = typeof StonksScreens;
type Tracked = Promise<Mod> & { status?: "pending" | "fulfilled" | "rejected"; value?: Mod; reason?: unknown };
let loading: Tracked | null = null;

function loadStonks(): Promise<Mod> {
  if (!loading) {
    const p: Tracked = import("./Stonks");
    p.status = "pending";
    p.then(
      (m) => Object.assign(p, { status: "fulfilled", value: m }),
      (e) => {
        Object.assign(p, { status: "rejected", reason: e });
        loading = null;
      },
    );
    loading = p;
  }
  return loading;
}

export function prefetchStonks(convex: ConvexReactClient) {
  void loadStonks();
  warmBoard(convex, undefined);
}

export function PracticeRoute() {
  return (
    <Suspense fallback={<BoardSkeleton title="Practice" back="/stonks" />}>
      <Practice />
    </Suspense>
  );
}

function Practice() {
  const m = use(loadStonks());
  return <m.PracticeBoard />;
}

type Playing = { match: MatchView; meId: Id<"users"> | undefined };

export function StonksGameScreen(props: Playing) {
  return (
    <InGame game={props.match._id}>
      <Suspense fallback={<div className="h-[100dvh]" aria-busy="true" />}>
        <Game {...props} />
      </Suspense>
    </InGame>
  );
}

function Game(props: Playing) {
  const m = use(loadStonks());
  return <m.StonksGame {...props} />;
}

export function StockRoute({ symbol }: { symbol: string }) {
  return (
    <Suspense fallback={<StockSkeleton symbol={symbol} />}>
      <Stock symbol={symbol} />
    </Suspense>
  );
}

function Stock({ symbol }: { symbol: string }) {
  const m = use(loadStonks());
  return <m.StockPage symbol={symbol} />;
}

export function GameStockRoute() {
  const { game = "", symbol = "" } = useParams();
  return (
    <InGame game={game as Id<"matches">}>
      <StockRoute symbol={symbol} />
    </InGame>
  );
}

export function PlayerRoute() {
  return (
    <Suspense fallback={<PlayerSkeleton />}>
      <Player />
    </Suspense>
  );
}

function Player() {
  const m = use(loadStonks());
  return <m.PlayerPage />;
}

export function GamePlayerRoute() {
  const { game = "" } = useParams();
  return (
    <InGame game={game as Id<"matches">}>
      <PlayerRoute />
    </InGame>
  );
}

export { isGameId } from "./book";
