import { lazy, Suspense, useEffect, type ReactNode } from "react";
import { Navigate, Route, Routes, useLocation, useParams } from "react-router";
import { Authenticated, AuthLoading, Unauthenticated, useQuery } from "convex/react";
import { AnimatePresence, MotionConfig } from "motion/react";
import { canonicalGamePath, modesOf } from "../convex/modes";
import { api } from "../convex/_generated/api";
import { ANALYSIS_PATH, AnalysisScreen } from "./games/chess/Analysis";
import { Daily, DailyHistory } from "./games/daily/Daily";
import { GAME_UI } from "./games";
import { HostedGame } from "./games/HostedGame";
import { InstallGate } from "./InstallGate";
import { TAB_BAR_SPACE, TabBar } from "@/components/TabBar";
import { TopEdge } from "@/components/TopEdge";
import { NavBar, useGoBack } from "@/components/AppHeader";
import { NotificationsRequired } from "@/components/NotificationsRequired";
import { Skeleton } from "@/components/ui/skeleton";
import { Toaster } from "@/components/ui/sonner";
import { Crew } from "@/pages/Crew";
import { Games } from "@/pages/Games";
import { GameHub } from "@/pages/GameHub";
import { MatchScreen } from "@/pages/MatchScreen";
import { ModePage } from "@/pages/ModePage";
import { Home } from "@/pages/Home";
import { LINK_CHECK_PATH, LinkCheck } from "@/pages/LinkCheck";
import { SignIn } from "@/pages/SignIn";
import { You } from "@/pages/You";
import { ArrivalPills, TapLayer, usePresenceReporter } from "@/presence";
import { Page, TAB_ROUTES, useAppBadge, useNavDirection, useNoPageZoom, useScrollMemory, useViewportGap } from "@/shell";
import { HoldUpdates, recover, UpdateOverlay, useVersionCheck } from "@/version";
import { CrashBoundary } from "@/components/CrashBoundary";
import { ConnectionLost } from "@/connection";
import { wantMusic } from "@/sound";
import { useDeepLinks } from "@/deepLinks";
import { GamePlayerRoute, GameStockRoute, isGameId, PlayerRoute, PracticeRoute, StockRoute } from "./games/stonks/load";

const CungeonDrawler = lazy(() => import("./games/cungeon/Cungeon").then((m) => ({ default: m.CungeonDrawler })));
const GolfHub = lazy(() => import("./games/golf/GolfHub").then((m) => ({ default: m.GolfHub })));
const GolfOpenWorld = lazy(() => import("./games/golf/GolfHub").then((m) => ({ default: m.GolfOpenWorld })));
const GolfHole = lazy(() => import("./games/golf/GolfHub").then((m) => ({ default: m.GolfHole })));
const golfRoute = (path: string, element: ReactNode) => (
  <Route
    key={path}
    path={path}
    element={
      <NotificationsRequired>
        <Suspense fallback={<Skeleton className="mt-[calc(var(--safe-top)+44px)] h-96 w-full rounded-lg" />}>{element}</Suspense>
      </NotificationsRequired>
    }
  />
);

export function App() {
  useViewportGap();
  useNoPageZoom();
  useVersionCheck();
  const { pathname } = useLocation();
  if (pathname === LINK_CHECK_PATH) return <LinkCheck />;
  return (
    <MotionConfig reducedMotion="user">
      <InstallGate>
        <CrashBoundary title="Group 53 hit a bug" onCrash={recover} className="min-h-[100dvh] px-page">
          <AuthLoading>
            <div className="mx-auto flex max-w-md flex-col gap-4 px-page pt-[calc(var(--safe-top)+44px)]">
              <Skeleton className="h-10 w-32" />
              <Skeleton className="h-48 w-full rounded-lg" />
            </div>
          </AuthLoading>
          <Unauthenticated>
            <div className="mx-auto max-w-md px-5 pt-[var(--safe-top)]">
              <SignIn />
            </div>
          </Unauthenticated>
          <Authenticated>
            <SignedIn />
          </Authenticated>
        </CrashBoundary>
        {/* platform: sonner uses mobileOffset on phones, not offset. */}
        <Toaster
          position="top-center"
          offset={{ top: "var(--toast-top)" }}
          mobileOffset={{ top: "var(--toast-top)", left: "var(--toast-side)", right: "var(--toast-side)" }}
        />
        <ConnectionLost />
        <UpdateOverlay />
        <TopEdge />
      </InstallGate>
    </MotionConfig>
  );
}

function SignedIn() {
  const location = useLocation();
  const me = useQuery(api.users.me);
  const inTabs = TAB_ROUTES.includes(location.pathname);
  const direction = useNavDirection();
  const goBack = useGoBack("/");
  usePresenceReporter({ shareTaps: inTabs });
  useDeepLinks();
  useScrollMemory(direction);
  useAppBadge();
  useEffect(() => {
    wantMusic(true);
    return () => wantMusic(false);
  }, []);

  return (
    <>
      <main className="relative mx-auto w-full max-w-md overflow-x-clip px-page phone-landscape:max-w-[calc(36rem+var(--gutter-left)+var(--gutter-right))] phone-landscape:has-[[data-wide]]:max-w-none">
        <AnimatePresence mode="popLayout" initial={false} custom={direction}>
          <Page key={location.pathname} direction={direction} onBack={inTabs ? null : goBack}>
            <div style={{ paddingBottom: inTabs ? TAB_BAR_SPACE : "calc(var(--safe-bottom) + 16px)" }}>
              <Routes location={location}>
                <Route path="/" element={<Home />} />
                <Route path="/games" element={<Games />} />
                <Route path="/crew" element={<Crew />} />
                <Route path="/you" element={<You />} />
                <Route path="/settings" element={<Navigate to="/you" replace />} />
                <Route
                  path="/daily"
                  element={
                    <NotificationsRequired>
                      <Daily />
                    </NotificationsRequired>
                  }
                />
                <Route
                  path="/daily/:game"
                  element={
                    <NotificationsRequired>
                      <DailyHistory />
                    </NotificationsRequired>
                  }
                />
                {golfRoute(
                  "/cungeon",
                  <>
                    <HoldUpdates />
                    <CungeonDrawler />
                  </>,
                )}
                {golfRoute("/mereddia", <HostedGame game="mereddia" title="Journey Across Mereddia" />)}
                {[GAME_UI.golf, GAME_UI.golf3d].flatMap(({ key, path }) => {
                  const deep = key === "golf3d";
                  return [
                    golfRoute(`${path}/practice`, <GolfHub deep={deep} />),
                    golfRoute(
                      `${path}/world`,
                      <>
                        <HoldUpdates />
                        <GolfOpenWorld deep={deep} />
                      </>,
                    ),
                    golfRoute(
                      `${path}/:course/:hole`,
                      <>
                        <HoldUpdates />
                        <GolfHole deep={deep} />
                      </>,
                    ),
                  ];
                })}
                {[
                  { path: ANALYSIS_PATH, element: <AnalysisScreen /> },
                  { path: "/stonks/market", element: <PracticeRoute /> },
                  { path: "/stonks/u/:id", element: <PlayerRoute /> },
                  { path: "/stonks/:id", element: <StockOrGame /> },
                  { path: "/stonks/:game/u/:id", element: <GamePlayerRoute /> },
                  { path: "/stonks/:game/:symbol", element: <GameStockRoute /> },
                ].map(({ path, element }) => (
                  <Route key={path} path={path} element={<NotificationsRequired>{element}</NotificationsRequired>} />
                ))}
                {Object.values(GAME_UI).flatMap((g) => [
                  <Route
                    key={g.key}
                    path={g.path}
                    element={
                      <NotificationsRequired>
                        {modesOf(g.key).length === 1 ? <ModePage game={g} /> : <GameHub game={g} />}
                      </NotificationsRequired>
                    }
                  />,
                  <Route
                    key={`${g.key}-mode`}
                    path={`${g.path}/mode/:slug`}
                    element={
                      <NotificationsRequired>
                        <ModePage game={g} />
                      </NotificationsRequired>
                    }
                  />,
                  <Route
                    key={`${g.key}-match`}
                    path={`${g.path}/:id`}
                    element={
                      <NotificationsRequired>
                        <MatchScreen game={g} />
                      </NotificationsRequired>
                    }
                  />,
                ])}
                <Route path="*" element={<NotFound />} />
              </Routes>
            </div>
          </Page>
        </AnimatePresence>
      </main>
      {inTabs && <TabBar />}
      {inTabs && <TapLayer meId={me?._id} />}
      <ArrivalPills />
    </>
  );
}

function StockOrGame() {
  const { id = "" } = useParams();
  return isGameId(id) ? <MatchScreen game={GAME_UI.stonks} /> : <StockRoute symbol={id} />;
}

function NotFound() {
  const { pathname, search, hash } = useLocation();
  const canonical = canonicalGamePath(pathname);
  if (canonical !== pathname) return <Navigate to={canonical + search + hash} replace />;

  return (
    <div>
      <NavBar title="Not found" />
    </div>
  );
}
