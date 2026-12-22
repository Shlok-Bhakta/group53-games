import { describe, expect, test } from "vitest";
import type { EvBody, Offer } from "./engine";
import { say } from "./text";

type Lines = [event: EvBody, asChris: string | null, asSam: string | null, watching: string | null];

const CHRIS = 0;
const SAM = 1;
const NAMES = ["Chris", "Sam"];
const seenBy = (reader: number) => (seat: number) => (seat === reader ? "you" : NAMES[seat]);
const same = (e: EvBody, text: string | null): Lines => [e, text, text, text];
const both = (e: EvBody, rest: string): Lines => [e, `You ${rest}`, `Chris ${rest}`, `Chris ${rest}`];

const toSam: Offer = { id: 1, from: CHRIS, to: SAM, give: [1, 0, 0, 0, 0], get: [0, 0, 0, 0, 2], no: [] };
const toAll: Offer = { ...toSam, to: -1 };

const LINES: Record<EvBody["t"], Lines[]> = {
  build: [
    both({ t: "build", seat: CHRIS, kind: "road", at: 0 }, "built a road."),
    both({ t: "build", seat: CHRIS, kind: "village", at: 0 }, "built a settlement."),
    both({ t: "build", seat: CHRIS, kind: "town", at: 0 }, "built a city."),
  ],
  start: [
    [
      { t: "start", seat: CHRIS, got: [1, 1, 0, 0, 0] },
      "You start with 1 lumber and 1 brick.",
      "Chris starts with 1 lumber and 1 brick.",
      "Chris starts with 1 lumber and 1 brick.",
    ],
  ],
  roll: [both({ t: "roll", seat: CHRIS, dice: [3, 4] }, "rolled 7.")],
  gain: [
    [
      {
        t: "gain",
        got: [
          [1, 0, 0, 0, 0],
          [0, 0, 0, 0, 2],
        ],
      },
      "You got 1 lumber; Sam got 2 ore.",
      "Chris got 1 lumber; you got 2 ore.",
      "Chris got 1 lumber; Sam got 2 ore.",
    ],
    same({ t: "gain", got: [[0, 0, 0, 0, 0]] }, null),
  ],
  short: [same({ t: "short", r: 4 }, "The bank ran short of ore, so nobody got any.")],
  discard: [both({ t: "discard", seat: CHRIS, res: [2, 0, 0, 0, 2] }, "gave back 2 lumber and 2 ore.")],
  bandit: [both({ t: "bandit", seat: CHRIS, hex: 0 }, "moved the robber.")],
  steal: [
    [{ t: "steal", seat: CHRIS, from: SAM, r: 4 }, "You stole ore from Sam.", "Chris stole ore from you.", "Chris stole ore from Sam."],
    [
      { t: "steal", seat: CHRIS, from: SAM, r: -1 },
      "You stole a card from Sam.",
      "Chris stole a card from you.",
      "Chris stole a card from Sam.",
    ],
  ],
  buy: [both({ t: "buy", seat: CHRIS }, "bought a development card.")],
  play: [
    both({ t: "play", seat: CHRIS, card: "knight" }, "played Knight."),
    both({ t: "play", seat: CHRIS, card: "roads" }, "played Road Building."),
    both({ t: "play", seat: CHRIS, card: "plenty", got: [0, 0, 0, 1, 1] }, "played Year of Plenty for 1 grain and 1 ore."),
    both({ t: "play", seat: CHRIS, card: "corner", r: 4, took: 3 }, "played Monopoly and took 3 ore."),
  ],
  bank: [
    both({ t: "bank", seat: CHRIS, give: 0, paid: 4, get: 4 }, "traded 4 lumber with the bank for 1 ore."),
    both({ t: "bank", seat: CHRIS, give: 0, get: 4 }, "traded lumber with the bank for 1 ore."),
  ],
  offer: [
    [
      { t: "offer", offer: toSam },
      "You offered Sam 1 lumber for 2 ore.",
      "Chris offered you 1 lumber for 2 ore.",
      "Chris offered Sam 1 lumber for 2 ore.",
    ],
    both({ t: "offer", offer: toAll }, "offered anyone 1 lumber for 2 ore."),
  ],
  traded: [
    [
      { t: "traded", offer: toSam, by: SAM },
      "Sam took your 1 lumber for 2 ore.",
      "You took Chris's 1 lumber for 2 ore.",
      "Sam took Chris's 1 lumber for 2 ore.",
    ],
  ],
  untrade: [
    [
      { t: "untrade", offer: toSam, by: SAM, why: "reject" },
      "Sam turned down your trade.",
      "You turned down Chris's trade.",
      "Sam turned down Chris's trade.",
    ],
    [
      { t: "untrade", offer: toAll, by: SAM, why: "reject", all: true },
      "Everyone turned down your trade.",
      "Everyone turned down Chris's trade.",
      "Everyone turned down Chris's trade.",
    ],
    [
      { t: "untrade", offer: toSam, by: CHRIS, why: "lapse" },
      "You no longer hold 1 lumber, so that offer's off.",
      "Chris no longer holds 1 lumber, so that offer's off.",
      "Chris no longer holds 1 lumber, so that offer's off.",
    ],
    same({ t: "untrade", offer: toSam, by: CHRIS, why: "withdraw" }, null),
  ],
  award: [
    [
      { t: "award", kind: "road", seat: CHRIS, from: -1 },
      "You have the longest road.",
      "Chris has the longest road.",
      "Chris has the longest road.",
    ],
    [
      { t: "award", kind: "army", seat: CHRIS, from: SAM },
      "You have the largest army.",
      "Chris has the largest army.",
      "Chris has the largest army.",
    ],
    same({ t: "award", kind: "road", seat: -1, from: CHRIS }, "Nobody has the longest road now."),
  ],
  turn: [same({ t: "turn", seat: CHRIS }, null)],
  out: [both({ t: "out", seat: CHRIS }, "left the game.")],
  win: [
    both({ t: "win", seat: CHRIS, points: 10 }, "won with 10 points."),
    both({ t: "win", seat: CHRIS, points: 1 }, "won with 1 point."),
  ],
};

describe("every log line reads right for the player it's about, for the other one, and for anyone watching", () => {
  test.each(Object.entries(LINES))("%s", (_, lines) => {
    for (const [event, asChris, asSam, watching] of lines) {
      const seen = { ...event, n: 0 };
      expect(say(seen, seenBy(CHRIS))).toBe(asChris);
      expect(say(seen, seenBy(SAM))).toBe(asSam);
      expect(say(seen, seenBy(-1))).toBe(watching);
    }
  });
});
