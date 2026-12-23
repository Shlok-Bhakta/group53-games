import { describe, expect, test } from "vitest";
import { SUITS, deckOf } from "../../../../convex/poker/cards";
import { RUNNERS, STYLES, portraitOf, runnerOf } from "./deck";

describe("the Umamusume deck", () => {
  const deck = deckOf(false);

  test("every card is a different runner with a portrait of their own", () => {
    expect(new Set(deck.map(runnerOf)).size).toBe(52);
    expect(deck.filter((card) => !portraitOf(card))).toEqual([]);
    expect(new Set(deck.map(portraitOf)).size).toBe(52);
  });

  test("each suit is a running style, thirteen runners deep", () => {
    expect(Object.keys(RUNNERS).sort()).toEqual([...SUITS].sort());
    expect(Object.values(RUNNERS).map((r) => r.length)).toEqual([13, 13, 13, 13]);
    expect([..."dcsh"].map((suit) => STYLES[suit].place)).toEqual([4, 3, 2, 1]);
  });

  test("the aces are the most popular runner of each style", () => {
    expect(["Ad", "Ac", "As", "Ah"].map(runnerOf)).toEqual(["Silence Suzuka", "Oguri Cap", "Manhattan Cafe", "Gold Ship"]);
  });
});
