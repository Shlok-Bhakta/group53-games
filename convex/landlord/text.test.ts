import { describe, expect, test } from "vitest";
import { BANK, POT, type Ev, type Trade, type Why } from "./engine";
import { say } from "./text";

type Lines = [event: Ev, asChris: string | null, asSam: string | null, watching: string | null];

const CHRIS = 0;
const SAM = 1;
const NAMES = ["Chris", "Sam"];
const seenBy = (reader: number) => (seat: number) => (seat === reader ? "you" : NAMES[seat]);
const same = (e: Ev, text: string | null): Lines => [e, text, text, text];

const trade: Trade = {
  id: 1,
  from: CHRIS,
  to: SAM,
  give: { cash: 0, props: [39], free: [] },
  get: { cash: 300, props: [], free: ["chance"] },
};
const pay = (why: Why, from: number, to: number, pos?: number): Ev => ({ t: "pay", from, to, amount: 50, why, pos, cash: [0, 0], pot: 0 });

const PAYMENTS: Record<Why, Lines[]> = {
  rent: [[pay("rent", CHRIS, SAM), "You paid Sam $50 rent.", "Chris paid you $50 rent.", "Chris paid Sam $50 rent."]],
  tax: [[pay("tax", CHRIS, BANK), "You paid $50 tax.", "Chris paid $50 tax.", "Chris paid $50 tax."]],
  go: [
    [
      pay("go", BANK, CHRIS),
      "You collected $50 for passing GO.",
      "Chris collected $50 for passing GO.",
      "Chris collected $50 for passing GO.",
    ],
  ],
  card: [
    [pay("card", CHRIS, SAM), "You paid Sam $50.", "Chris paid you $50.", "Chris paid Sam $50."],
    [pay("card", CHRIS, BANK), "You paid $50.", "Chris paid $50.", "Chris paid $50."],
    [pay("card", BANK, CHRIS), "You collected $50.", "Chris collected $50.", "Chris collected $50."],
  ],
  jail: [
    [
      pay("jail", CHRIS, BANK),
      "You paid $50 to get out of jail.",
      "Chris paid $50 to get out of jail.",
      "Chris paid $50 to get out of jail.",
    ],
  ],
  buy: [
    [pay("buy", CHRIS, BANK, 39), "You bought Boardwalk for $50.", "Chris bought Boardwalk for $50.", "Chris bought Boardwalk for $50."],
  ],
  build: [same(pay("build", CHRIS, BANK, 39), null)],
  sell: [same(pay("sell", BANK, CHRIS, 39), null)],
  mortgage: [
    [
      pay("mortgage", BANK, CHRIS, 39),
      "You mortgaged Boardwalk for $50.",
      "Chris mortgaged Boardwalk for $50.",
      "Chris mortgaged Boardwalk for $50.",
    ],
  ],
  unmortgage: [
    [
      pay("unmortgage", CHRIS, BANK, 39),
      "You lifted the mortgage on Boardwalk.",
      "Chris lifted the mortgage on Boardwalk.",
      "Chris lifted the mortgage on Boardwalk.",
    ],
  ],
  interest: [
    [
      pay("interest", CHRIS, BANK),
      "You paid $50 interest on mortgages.",
      "Chris paid $50 interest on mortgages.",
      "Chris paid $50 interest on mortgages.",
    ],
  ],
  auction: [same(pay("auction", CHRIS, BANK, 39), null)],
  pot: [[pay("pot", POT, CHRIS), "You hit the jackpot: $50!", "Chris hit the jackpot: $50!", "Chris hit the jackpot: $50!"]],
  seed: [same(pay("seed", BANK, POT), null)],
  trade: [same(pay("trade", CHRIS, SAM), null)],
  bankrupt: [same(pay("bankrupt", CHRIS, SAM), null)],
};

const jail = (into: boolean, how?: Extract<Ev, { t: "jail" }>["how"]): Ev => ({ t: "jail", seat: CHRIS, in: into, how });
const both = (e: Ev, rest: string): Lines => [e, `You ${rest}`, `Chris ${rest}`, `Chris ${rest}`];

const LINES: Record<Ev["t"], Lines[]> = {
  turn: [same({ t: "turn", seat: CHRIS }, null)],
  roll: [
    same({ t: "roll", seat: CHRIS, dice: [3, 4] }, null),
    both({ t: "roll", seat: CHRIS, dice: [3, 4], util: true }, "rolled 7 for the utility."),
  ],
  move: [same({ t: "move", seat: CHRIS, from: 0, to: 7, how: "walk" }, null)],
  pay: Object.values(PAYMENTS).flat(),
  card: [both({ t: "card", seat: CHRIS, deck: "chance", card: 0 }, "drew Chance: Take a stroll up to Boardwalk.")],
  jail: [
    both(jail(true), "went to jail."),
    both(jail(true, "three"), "rolled three doubles and went to jail."),
    both(jail(false, "doubles"), "rolled doubles out of jail."),
    both(jail(false, "card"), "used a get-out-of-jail card."),
    same(jail(false, "paid"), null),
    [jail(false, "third"), "You paid your way out of jail.", "Chris paid their way out of jail.", "Chris paid their way out of jail."],
  ],
  own: [same({ t: "own", pos: 39, owner: CHRIS, mortgaged: false, houses: 0 }, null)],
  build: [
    same({ t: "build", pos: 39, houses: 4, bank: { houses: 0, hotels: 0 } }, null),
    same({ t: "build", pos: 39, houses: 5, bank: { houses: 0, hotels: 0 } }, "A hotel went up on Boardwalk."),
  ],
  auction: [same({ t: "auction", pos: 39, in: [CHRIS, SAM] }, "Boardwalk is up for auction.")],
  bid: [both({ t: "bid", seat: CHRIS, amount: 1250 }, "bid $1,250 on it.")],
  fold: [same({ t: "fold", seat: CHRIS }, null)],
  sold: [both({ t: "sold", pos: 39, seat: CHRIS, amount: 50 }, "won Boardwalk for $50.")],
  unsold: [same({ t: "unsold", pos: 39 }, "Nobody bid on Boardwalk.")],
  debt: [
    [
      { t: "debt", seat: CHRIS, to: SAM, amount: 50, why: "rent" },
      "You owe Sam $50 and have to raise it.",
      "Chris owes you $50 and has to raise it.",
      "Chris owes Sam $50 and has to raise it.",
    ],
    [
      { t: "debt", seat: CHRIS, to: BANK, amount: 50, why: "tax" },
      "You owe the bank $50 and have to raise it.",
      "Chris owes the bank $50 and has to raise it.",
      "Chris owes the bank $50 and has to raise it.",
    ],
    [
      { t: "debt", seat: CHRIS, to: POT, amount: 50, why: "tax" },
      "You owe the jackpot $50 and have to raise it.",
      "Chris owes the jackpot $50 and has to raise it.",
      "Chris owes the jackpot $50 and has to raise it.",
    ],
  ],
  offer: [
    [
      { t: "offer", trade },
      "You offer Boardwalk for $300, a get-out-of-jail card.",
      "Chris offers Boardwalk for $300, a get-out-of-jail card.",
      "Chris offers Boardwalk for $300, a get-out-of-jail card.",
    ],
  ],
  traded: [[{ t: "traded", trade }, "Sam took your trade.", "You took Chris's trade.", "Sam took Chris's trade."]],
  untrade: [
    [{ t: "untrade", trade, by: SAM, why: "reject" }, "Sam turned a trade down.", "You turned a trade down.", "Sam turned a trade down."],
    same({ t: "untrade", trade, by: CHRIS, why: "withdraw" }, null),
    same({ t: "untrade", trade, by: -1, why: "stale" }, null),
  ],
  out: [
    both({ t: "out", seat: CHRIS, to: BANK }, "went bankrupt."),
    [{ t: "out", seat: CHRIS, to: SAM }, "You went bankrupt to Sam.", "Chris went bankrupt to you.", "Chris went bankrupt to Sam."],
  ],
  over: [same({ t: "over" }, null)],
};

describe("every log line reads right for the player it's about, for the other one, and for anyone watching", () => {
  test.each(Object.entries(LINES))("%s", (_, lines) => {
    for (const [event, asChris, asSam, watching] of lines) {
      expect(say(event, seenBy(CHRIS))).toBe(asChris);
      expect(say(event, seenBy(SAM))).toBe(asSam);
      expect(say(event, seenBy(-1))).toBe(watching);
    }
  });
});
