import { everyOptionOn, type GameDef, type ModeDef, type Setting } from "../modeKit";
import { ASSETS, ASSET_NAMES } from "./rules";

export const STONKS_GAME = {
  name: "Stonks",
  path: "/stonks",
  reasons: {
    bell: { label: "Closing bell", push: "the closing bell", won: "at the closing bell" },
  },
} as const satisfies GameDef;

const STONKS: Setting[] = [
  {
    key: "days",
    label: "Length",
    short: "{}",
    options: [
      { value: 1, label: "1 day" },
      { value: 7, label: "1 week" },
      { value: 14, label: "2 weeks" },
      { value: 30, label: "1 month" },
      { value: 90, label: "3 months" },
    ],
    default: 7,
  },
  {
    key: "cash",
    label: "Starting cash",
    short: "{} each",
    options: [
      { value: 1_000, label: "$1k" },
      { value: 10_000, label: "$10k" },
      { value: 100_000, label: "$100k" },
      { value: 1_000_000, label: "$1M" },
    ],
    default: 10_000,
  },
  {
    key: "kinds",
    label: "What you can trade",
    short: "Trades {}",
    options: ASSETS.map((a, i) => ({ value: i, label: ASSET_NAMES[a] })),
    default: everyOptionOn(ASSETS.length),
    kind: "mask",
  },
  {
    key: "shorts",
    label: "Shorting",
    short: "Shorting {}",
    options: [
      { value: 1, label: "On" },
      { value: 0, label: "Off" },
    ],
    default: 1,
  },
  {
    key: "extended",
    label: "After-hours trading",
    short: "After hours {}",
    options: [
      { value: 0, label: "Off" },
      { value: 1, label: "On" },
    ],
    default: 0,
  },
  {
    key: "leverage",
    label: "Borrowing",
    short: "{} borrowing",
    options: [
      { value: 1, label: "Off" },
      { value: 2, label: "2×" },
      { value: 5, label: "5×" },
      { value: 10, label: "10×" },
    ],
    default: 1,
  },
  {
    key: "cap",
    label: "Most in one stock",
    short: "{} a stock at most",
    options: [
      { value: 100, label: "No limit" },
      { value: 50, label: "50%" },
      { value: 25, label: "25%" },
      { value: 10, label: "10%" },
    ],
    default: 100,
  },
  {
    key: "minPrice",
    label: "Cheapest stock",
    short: "Stocks from {}",
    options: [
      { value: 0, label: "Any" },
      { value: 1, label: "$1" },
      { value: 5, label: "$5" },
      { value: 10, label: "$10" },
    ],
    default: 0,
  },
  {
    key: "fee",
    label: "Fee on every trade",
    short: "{} fees",
    options: [
      { value: 0, label: "None" },
      { value: 10, label: "0.1%" },
      { value: 50, label: "0.5%" },
      { value: 100, label: "1%" },
    ],
    default: 0,
  },
  {
    key: "secret",
    label: "Portfolios",
    short: "{} portfolios",
    options: [
      { value: 0, label: "Open" },
      { value: 1, label: "Secret" },
    ],
    default: 0,
  },
];

export const STONKS_MODES = {
  "stonks:classic": {
    game: "stonks",
    name: "Classic",
    title: "Stonks",
    kind: "async",
    turnless: true,
    players: 8,
    minPlayers: 2,
    board: "stonks",
    slug: "classic",
    blurb: "Everyone gets the same paper money and the same real market. The highest net worth at the closing bell wins.",
    wants: "a game of Stonks",
    settings: STONKS,
  },
} as const satisfies Record<`stonks:${string}`, ModeDef>;
