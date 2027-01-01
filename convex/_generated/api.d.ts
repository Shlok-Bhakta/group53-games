/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as auth from "../auth.js";
import type * as chess from "../chess.js";
import type * as chess_book from "../chess/book.js";
import type * as chess_four_board from "../chess/four/board.js";
import type * as chess_four_classic from "../chess/four/classic.js";
import type * as chess_modes from "../chess/modes.js";
import type * as chess_openings from "../chess/openings.js";
import type * as chess_pgn from "../chess/pgn.js";
import type * as chess_plan from "../chess/plan.js";
import type * as chess_preview from "../chess/preview.js";
import type * as chess_realtime from "../chess/realtime.js";
import type * as chess_review from "../chess/review.js";
import type * as chess_stockfish from "../chess/stockfish.js";
import type * as connect from "../connect.js";
import type * as connect_engine from "../connect/engine.js";
import type * as connect_modes from "../connect/modes.js";
import type * as connect_preview from "../connect/preview.js";
import type * as crons from "../crons.js";
import type * as crunch from "../crunch.js";
import type * as crunch_bot from "../crunch/bot.js";
import type * as crunch_engine from "../crunch/engine.js";
import type * as crunch_modes from "../crunch/modes.js";
import type * as crunch_preview from "../crunch/preview.js";
import type * as crunch_text from "../crunch/text.js";
import type * as cungeon from "../cungeon.js";
import type * as cungeon_engine from "../cungeon/engine.js";
import type * as daily from "../daily.js";
import type * as daily_days from "../daily/days.js";
import type * as daily_games from "../daily/games.js";
import type * as daily_standings from "../daily/standings.js";
import type * as devAuth from "../devAuth.js";
import type * as devCrew from "../devCrew.js";
import type * as ears from "../ears.js";
import type * as games from "../games.js";
import type * as golf from "../golf.js";
import type * as golf_battle from "../golf/battle.js";
import type * as golf_bot from "../golf/bot.js";
import type * as golf_build from "../golf/build.js";
import type * as golf_chain from "../golf/chain.js";
import type * as golf_checkpoints from "../golf/checkpoints.js";
import type * as golf_coldstart from "../golf/coldstart.js";
import type * as golf_distance from "../golf/distance.js";
import type * as golf_dmath from "../golf/dmath.js";
import type * as golf_engine from "../golf/engine.js";
import type * as golf_field from "../golf/field.js";
import type * as golf_gen from "../golf/gen.js";
import type * as golf_holes from "../golf/holes.js";
import type * as golf_layouts from "../golf/layouts.js";
import type * as golf_modes from "../golf/modes.js";
import type * as golf_names from "../golf/names.js";
import type * as golf_plains from "../golf/plains.js";
import type * as golf_preview from "../golf/preview.js";
import type * as golf_round from "../golf/round.js";
import type * as golf_sandbox from "../golf/sandbox.js";
import type * as golf_scenarios from "../golf/scenarios.js";
import type * as golf_shapes from "../golf/shapes.js";
import type * as golf_solutions from "../golf/solutions.js";
import type * as golf_world from "../golf/world.js";
import type * as hexhaven from "../hexhaven.js";
import type * as hexhaven_board from "../hexhaven/board.js";
import type * as hexhaven_bot from "../hexhaven/bot.js";
import type * as hexhaven_engine from "../hexhaven/engine.js";
import type * as hexhaven_modes from "../hexhaven/modes.js";
import type * as hexhaven_preview from "../hexhaven/preview.js";
import type * as hexhaven_text from "../hexhaven/text.js";
import type * as hosted from "../hosted.js";
import type * as http from "../http.js";
import type * as landlord from "../landlord.js";
import type * as landlord_board from "../landlord/board.js";
import type * as landlord_bot from "../landlord/bot.js";
import type * as landlord_cards from "../landlord/cards.js";
import type * as landlord_engine from "../landlord/engine.js";
import type * as landlord_modes from "../landlord/modes.js";
import type * as landlord_preview from "../landlord/preview.js";
import type * as landlord_text from "../landlord/text.js";
import type * as lib_drafts from "../lib/drafts.js";
import type * as lib_duel from "../lib/duel.js";
import type * as lib_people from "../lib/people.js";
import type * as lib_refusals from "../lib/refusals.js";
import type * as lib_seats from "../lib/seats.js";
import type * as lib_secrets from "../lib/secrets.js";
import type * as lib_turns from "../lib/turns.js";
import type * as links from "../links.js";
import type * as matches from "../matches.js";
import type * as modeKit from "../modeKit.js";
import type * as modes from "../modes.js";
import type * as notifications from "../notifications.js";
import type * as notify from "../notify.js";
import type * as palette from "../palette.js";
import type * as poker from "../poker.js";
import type * as poker_cards from "../poker/cards.js";
import type * as poker_engine from "../poker/engine.js";
import type * as poker_modes from "../poker/modes.js";
import type * as poker_preview from "../poker/preview.js";
import type * as poker_text from "../poker/text.js";
import type * as presence from "../presence.js";
import type * as presenceConfig from "../presenceConfig.js";
import type * as previews from "../previews.js";
import type * as profileOptions from "../profileOptions.js";
import type * as profiles from "../profiles.js";
import type * as push from "../push.js";
import type * as ratings from "../ratings.js";
import type * as scrabble from "../scrabble.js";
import type * as scrabble_dictionary from "../scrabble/dictionary.js";
import type * as scrabble_engine from "../scrabble/engine.js";
import type * as scrabble_modes from "../scrabble/modes.js";
import type * as scrabble_preview from "../scrabble/preview.js";
import type * as scrabble_words from "../scrabble/words.js";
import type * as stonks from "../stonks.js";
import type * as stonks_board from "../stonks/board.js";
import type * as stonks_market from "../stonks/market.js";
import type * as stonks_profile from "../stonks/profile.js";
import type * as stonks_trade from "../stonks/trade.js";
import type * as testing from "../testing.js";
import type * as tictactoe from "../tictactoe.js";
import type * as tictactoe_engine from "../tictactoe/engine.js";
import type * as tictactoe_modes from "../tictactoe/modes.js";
import type * as tictactoe_preview from "../tictactoe/preview.js";
import type * as time from "../time.js";
import type * as uno from "../uno.js";
import type * as uno_cards from "../uno/cards.js";
import type * as uno_engine from "../uno/engine.js";
import type * as uno_modes from "../uno/modes.js";
import type * as uno_preview from "../uno/preview.js";
import type * as uno_text from "../uno/text.js";
import type * as users from "../users.js";
import type * as wordle from "../wordle.js";
import type * as wordle_answers from "../wordle/answers.js";
import type * as wordle_engine from "../wordle/engine.js";
import type * as wordle_modes from "../wordle/modes.js";
import type * as wordle_preview from "../wordle/preview.js";
import type * as wordle_text from "../wordle/text.js";
import type * as wordle_words from "../wordle/words.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  auth: typeof auth;
  chess: typeof chess;
  "chess/book": typeof chess_book;
  "chess/four/board": typeof chess_four_board;
  "chess/four/classic": typeof chess_four_classic;
  "chess/modes": typeof chess_modes;
  "chess/openings": typeof chess_openings;
  "chess/pgn": typeof chess_pgn;
  "chess/plan": typeof chess_plan;
  "chess/preview": typeof chess_preview;
  "chess/realtime": typeof chess_realtime;
  "chess/review": typeof chess_review;
  "chess/stockfish": typeof chess_stockfish;
  connect: typeof connect;
  "connect/engine": typeof connect_engine;
  "connect/modes": typeof connect_modes;
  "connect/preview": typeof connect_preview;
  crons: typeof crons;
  crunch: typeof crunch;
  "crunch/bot": typeof crunch_bot;
  "crunch/engine": typeof crunch_engine;
  "crunch/modes": typeof crunch_modes;
  "crunch/preview": typeof crunch_preview;
  "crunch/text": typeof crunch_text;
  cungeon: typeof cungeon;
  "cungeon/engine": typeof cungeon_engine;
  daily: typeof daily;
  "daily/days": typeof daily_days;
  "daily/games": typeof daily_games;
  "daily/standings": typeof daily_standings;
  devAuth: typeof devAuth;
  devCrew: typeof devCrew;
  ears: typeof ears;
  games: typeof games;
  golf: typeof golf;
  "golf/battle": typeof golf_battle;
  "golf/bot": typeof golf_bot;
  "golf/build": typeof golf_build;
  "golf/chain": typeof golf_chain;
  "golf/checkpoints": typeof golf_checkpoints;
  "golf/coldstart": typeof golf_coldstart;
  "golf/distance": typeof golf_distance;
  "golf/dmath": typeof golf_dmath;
  "golf/engine": typeof golf_engine;
  "golf/field": typeof golf_field;
  "golf/gen": typeof golf_gen;
  "golf/holes": typeof golf_holes;
  "golf/layouts": typeof golf_layouts;
  "golf/modes": typeof golf_modes;
  "golf/names": typeof golf_names;
  "golf/plains": typeof golf_plains;
  "golf/preview": typeof golf_preview;
  "golf/round": typeof golf_round;
  "golf/sandbox": typeof golf_sandbox;
  "golf/scenarios": typeof golf_scenarios;
  "golf/shapes": typeof golf_shapes;
  "golf/solutions": typeof golf_solutions;
  "golf/world": typeof golf_world;
  hexhaven: typeof hexhaven;
  "hexhaven/board": typeof hexhaven_board;
  "hexhaven/bot": typeof hexhaven_bot;
  "hexhaven/engine": typeof hexhaven_engine;
  "hexhaven/modes": typeof hexhaven_modes;
  "hexhaven/preview": typeof hexhaven_preview;
  "hexhaven/text": typeof hexhaven_text;
  hosted: typeof hosted;
  http: typeof http;
  landlord: typeof landlord;
  "landlord/board": typeof landlord_board;
  "landlord/bot": typeof landlord_bot;
  "landlord/cards": typeof landlord_cards;
  "landlord/engine": typeof landlord_engine;
  "landlord/modes": typeof landlord_modes;
  "landlord/preview": typeof landlord_preview;
  "landlord/text": typeof landlord_text;
  "lib/drafts": typeof lib_drafts;
  "lib/duel": typeof lib_duel;
  "lib/people": typeof lib_people;
  "lib/refusals": typeof lib_refusals;
  "lib/seats": typeof lib_seats;
  "lib/secrets": typeof lib_secrets;
  "lib/turns": typeof lib_turns;
  links: typeof links;
  matches: typeof matches;
  modeKit: typeof modeKit;
  modes: typeof modes;
  notifications: typeof notifications;
  notify: typeof notify;
  palette: typeof palette;
  poker: typeof poker;
  "poker/cards": typeof poker_cards;
  "poker/engine": typeof poker_engine;
  "poker/modes": typeof poker_modes;
  "poker/preview": typeof poker_preview;
  "poker/text": typeof poker_text;
  presence: typeof presence;
  presenceConfig: typeof presenceConfig;
  previews: typeof previews;
  profileOptions: typeof profileOptions;
  profiles: typeof profiles;
  push: typeof push;
  ratings: typeof ratings;
  scrabble: typeof scrabble;
  "scrabble/dictionary": typeof scrabble_dictionary;
  "scrabble/engine": typeof scrabble_engine;
  "scrabble/modes": typeof scrabble_modes;
  "scrabble/preview": typeof scrabble_preview;
  "scrabble/words": typeof scrabble_words;
  stonks: typeof stonks;
  "stonks/board": typeof stonks_board;
  "stonks/market": typeof stonks_market;
  "stonks/profile": typeof stonks_profile;
  "stonks/trade": typeof stonks_trade;
  testing: typeof testing;
  tictactoe: typeof tictactoe;
  "tictactoe/engine": typeof tictactoe_engine;
  "tictactoe/modes": typeof tictactoe_modes;
  "tictactoe/preview": typeof tictactoe_preview;
  time: typeof time;
  uno: typeof uno;
  "uno/cards": typeof uno_cards;
  "uno/engine": typeof uno_engine;
  "uno/modes": typeof uno_modes;
  "uno/preview": typeof uno_preview;
  "uno/text": typeof uno_text;
  users: typeof users;
  wordle: typeof wordle;
  "wordle/answers": typeof wordle_answers;
  "wordle/engine": typeof wordle_engine;
  "wordle/modes": typeof wordle_modes;
  "wordle/preview": typeof wordle_preview;
  "wordle/text": typeof wordle_text;
  "wordle/words": typeof wordle_words;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
