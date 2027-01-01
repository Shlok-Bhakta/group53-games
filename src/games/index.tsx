import { lazy, Suspense, type ComponentType, type ReactNode } from "react";
import type { Id } from "../../convex/_generated/dataModel";
import type { MatchView } from "../../convex/matches";
import { GAMES, isRetired, type GameKey, type ModeKey, type Settings } from "../../convex/modes";
import { AnalysisLink } from "./chess/Analysis";
import { ChessBanner } from "./chess/ChessBanner";
import { ChessGame } from "./chess/ChessMatch";
import { ChessModeArt } from "./chess/ModeArt";
import { chessRules } from "./chess/rules";
import { ScrabbleBanner, ScrabbleModeArt } from "./scrabble/art";
import { ScrabbleGame } from "./scrabble/ScrabbleGame";
import { scrabbleRules } from "./scrabble/rules";
import { GolfBanner } from "./golf/GolfBanner";
import { GolfModeArt } from "./golf/ModeArt";
import { Golf3DBanner, Golf3DModeArt } from "./golf/art3d";
import { GolfPractice } from "./golf/Practice";
import { GolfHoles } from "./golf/HolesPreview";
import { golfRules } from "./golf/rules";
import { MereddiaBanner } from "./mereddia/card";
import { DailyBanner } from "./daily/DailyBanner";
import { CungeonBanner } from "./cungeon/CungeonBanner";
import { StonksBanner, StonksModeArt } from "./stonks/StonksBanner";
import { prefetchStonks, StonksGameScreen } from "./stonks/load";
import { PracticeCard } from "./stonks/PracticeCard";
import { stonksRules } from "./stonks/rules";
import { stonksSummary } from "./stonks/summary";
import type { ConvexReactClient } from "convex/react";
import { PokerBanner, PokerModeArt } from "./poker/art";
import { PokerGame } from "./poker/PokerGame";
import { pokerRules } from "./poker/rules";
import { POKER_THEMES } from "./poker/themes";
import { LandlordBanner, LandlordModeArt } from "./landlord/art";
import { landlordRules } from "./landlord/rules";
import { landlordSummary } from "./landlord/summary";
import { HexhavenBanner, HexhavenModeArt } from "./hexhaven/art";
import { hexhavenRules } from "./hexhaven/rules";
import { hexhavenSummary } from "./hexhaven/summary";
import { WordleBanner, WordleModeArt } from "./wordle/art";
import { wordleRules } from "./wordle/rules";
import { wordleSummary } from "./wordle/summary";
import { UnoBanner, UnoModeArt } from "./uno/art";
import { unoRulesText } from "./uno/rules";
import { unoSummary } from "./uno/summary";
import { CrunchBanner, CrunchModeArt } from "./crunch/art";
import { crunchRules } from "./crunch/rules";
import { crunchSummary } from "./crunch/summary";
import { ConnectBanner, ConnectModeArt } from "./connect/art";
import { connectRulesText } from "./connect/rules";
import { connectSummary } from "./connect/summary";
import { TicBanner, TicModeArt } from "./tictactoe/art";
import { ticRulesText } from "./tictactoe/rules";
import { ticSummary } from "./tictactoe/summary";
import { chessSummary } from "./chess/summary";
import { scrabbleSummary } from "./scrabble/summary";
import { pokerSummary } from "./poker/summary";
import { golfSummary } from "./golf/summary";
import type { GameSummary } from "./summary";
import type { GameTheme } from "@/gameThemes";

export type GameUI = {
  key: GameKey;
  path: string;
  name: string;
  banner: () => ReactNode;
  modeArt: (mode: ModeKey) => ReactNode;
  rules: (mode: ModeKey, settings: Settings) => string[];
  Game: ComponentType<GameScreenProps>;
  summary: GameSummary;
  fullscreen?: (match: MatchView) => boolean;
  extra?: () => ReactNode;
  prefetch?: (convex: ConvexReactClient) => void;
  themes?: readonly [GameTheme, ...GameTheme[]];
  setup?: (p: { mode: ModeKey; settings: Settings; onChange: (next: Settings) => void; editable?: boolean }) => ReactNode;
};

type GameScreenProps = { match: MatchView; meId: Id<"users"> | undefined };

function downloadedWhenOpened(load: () => Promise<{ default: ComponentType<GameScreenProps> }>) {
  const Screen = lazy(load);
  return function LazyGameScreen(props: GameScreenProps) {
    return (
      <Suspense fallback={<div className="h-[100dvh]" aria-busy="true" />}>
        <Screen {...props} />
      </Suspense>
    );
  };
}

const GolfGame = downloadedWhenOpened(() => import("./golf/GolfGame"));
const LandlordGame = downloadedWhenOpened(() => import("./landlord/LandlordGame"));
const HexhavenGame = downloadedWhenOpened(() => import("./hexhaven/HexhavenGame"));
const WordleGame = downloadedWhenOpened(() => import("./wordle/WordleGame"));
const UnoGame = downloadedWhenOpened(() => import("./uno/UnoGame"));
const ConnectGame = downloadedWhenOpened(() => import("./connect/ConnectGame"));
const TicGame = downloadedWhenOpened(() => import("./tictactoe/TicGame"));
const CrunchGame = downloadedWhenOpened(() => import("./crunch/CrunchGame"));

export const GAME_UI: Record<GameKey, GameUI> = {
  chess: {
    key: "chess",
    path: GAMES.chess.path,
    name: GAMES.chess.name,
    banner: () => <ChessBanner />,
    modeArt: (mode) => <ChessModeArt mode={mode} />,
    rules: chessRules,
    Game: ChessGame,
    summary: chessSummary,
    extra: () => <AnalysisLink />,
  },
  poker: {
    key: "poker",
    path: GAMES.poker.path,
    name: GAMES.poker.name,
    banner: () => <PokerBanner />,
    modeArt: (mode) => <PokerModeArt mode={mode} />,
    rules: pokerRules,
    Game: PokerGame,
    summary: pokerSummary,
    themes: POKER_THEMES,
  },
  golf: {
    key: "golf",
    path: GAMES.golf.path,
    name: GAMES.golf.name,
    banner: () => <GolfBanner />,
    modeArt: (mode) => <GolfModeArt mode={mode} />,
    rules: golfRules,
    Game: GolfGame,
    summary: golfSummary,
    fullscreen: (m) => m.status === "active",
    extra: () => <GolfPractice deep={false} />,
    setup: (p) => <GolfHoles {...p} />,
  },
  golf3d: {
    key: "golf3d",
    path: GAMES.golf3d.path,
    name: GAMES.golf3d.name,
    banner: () => <Golf3DBanner />,
    modeArt: (mode) => <Golf3DModeArt mode={mode} />,
    rules: golfRules,
    Game: GolfGame,
    summary: golfSummary,
    fullscreen: (m) => m.status === "active",
    extra: () => <GolfPractice deep />,
    setup: (p) => <GolfHoles {...p} />,
  },
  scrabble: {
    key: "scrabble",
    path: GAMES.scrabble.path,
    name: GAMES.scrabble.name,
    banner: () => <ScrabbleBanner />,
    modeArt: (mode) => <ScrabbleModeArt mode={mode} />,
    rules: scrabbleRules,
    Game: ScrabbleGame,
    summary: scrabbleSummary,
    fullscreen: (m) => m.status === "active",
  },
  landlord: {
    key: "landlord",
    path: GAMES.landlord.path,
    name: GAMES.landlord.name,
    banner: () => <LandlordBanner />,
    modeArt: () => <LandlordModeArt />,
    rules: landlordRules,
    Game: LandlordGame,
    summary: landlordSummary,
    fullscreen: (m) => m.status === "active" || m.status === "finished",
  },
  hexhaven: {
    key: "hexhaven",
    path: GAMES.hexhaven.path,
    name: GAMES.hexhaven.name,
    banner: () => <HexhavenBanner />,
    modeArt: () => <HexhavenModeArt />,
    rules: hexhavenRules,
    Game: HexhavenGame,
    summary: hexhavenSummary,
  },
  wordle: {
    key: "wordle",
    path: GAMES.wordle.path,
    name: GAMES.wordle.name,
    banner: () => <WordleBanner />,
    modeArt: () => <WordleModeArt />,
    rules: wordleRules,
    Game: WordleGame,
    summary: wordleSummary,
  },
  uno: {
    key: "uno",
    path: GAMES.uno.path,
    name: GAMES.uno.name,
    banner: () => <UnoBanner />,
    modeArt: (mode) => <UnoModeArt mode={mode} />,
    rules: unoRulesText,
    Game: UnoGame,
    summary: unoSummary,
  },
  connect: {
    key: "connect",
    path: GAMES.connect.path,
    name: GAMES.connect.name,
    banner: () => <ConnectBanner />,
    modeArt: () => <ConnectModeArt />,
    rules: connectRulesText,
    Game: ConnectGame,
    summary: connectSummary,
  },
  tictactoe: {
    key: "tictactoe",
    path: GAMES.tictactoe.path,
    name: GAMES.tictactoe.name,
    banner: () => <TicBanner />,
    modeArt: () => <TicModeArt />,
    rules: ticRulesText,
    Game: TicGame,
    summary: ticSummary,
  },
  stonks: {
    key: "stonks",
    path: GAMES.stonks.path,
    name: GAMES.stonks.name,
    banner: () => <StonksBanner />,
    modeArt: () => <StonksModeArt />,
    rules: stonksRules,
    Game: StonksGameScreen,
    summary: stonksSummary,
    fullscreen: (m) => m.status === "active" || m.status === "finished",
    extra: () => <PracticeCard />,
    prefetch: prefetchStonks,
  },
  crunch: {
    key: "crunch",
    path: GAMES.crunch.path,
    name: GAMES.crunch.name,
    banner: () => <CrunchBanner />,
    modeArt: () => <CrunchModeArt />,
    rules: crunchRules,
    Game: CrunchGame,
    summary: crunchSummary,
  },
};

export type GameCard = {
  path: string;
  name: string;
  banner: () => ReactNode;
  shelf?: "wip" | "retired";
  by?: string;
  shareOnCard?: boolean;
  prefetch?: (convex: ConvexReactClient) => void;
};
const MEREDDIA: GameCard = {
  path: "/mereddia",
  name: "Journey Across Mereddia",
  banner: () => <MereddiaBanner />,
  shelf: "wip",
  by: "Chris",
  shareOnCard: true,
};
const DAILY: GameCard = {
  path: "/daily",
  name: "Dailies",
  banner: () => <DailyBanner />,
};
const CUNGEON: GameCard = {
  path: "/cungeon",
  name: "Cungeon Drawler",
  banner: () => <CungeonBanner />,
  shelf: "wip",
};
const matchGames: GameCard[] = Object.values(GAME_UI).map((g) => (isRetired(g.key) ? { ...g, shelf: "retired" } : g));
export const games: GameCard[] = [...matchGames, DAILY, CUNGEON, MEREDDIA];
export { DailyStrip } from "./daily/DailyStrip";
