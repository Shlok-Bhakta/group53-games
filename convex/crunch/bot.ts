import {
  act,
  alive,
  bestOffer,
  canRewrite,
  cantOp,
  minutesAhead,
  nightCost,
  offers,
  opsOpen,
  standing,
  worthIt,
  type Action,
  type CrunchState,
  type Desk,
  type OpKey,
  type PerkKey,
  type Rng,
} from "./engine";

export type Style = {
  build: "best" | "cheap";
  slop: number;
  taps: "early" | "late";
  attack: OpKey[];
  deal: number;
  walls: number;
  rewrite: number | "mid";
  perks: PerkKey[];
  nights: number;
};

export const STYLES = {
  builder: {
    build: "best",
    slop: 0.05,
    taps: "late",
    attack: [],
    deal: 1,
    walls: 0,
    rewrite: "mid",
    perks: ["flow", "overtime", "sale"],
    nights: 6,
  },
  raider: {
    build: "best",
    slop: 0.05,
    taps: "late",
    attack: ["push", "poach", "meeting", "conflict"],
    deal: 1,
    walls: 1,
    rewrite: "mid",
    perks: ["blackhat", "flow", "overtime"],
    nights: 6,
  },
  casual: { build: "cheap", slop: 0.3, taps: "early", attack: ["conflict", "push"], deal: 3, walls: 0, rewrite: -1, perks: [], nights: 0 },
  intern: { build: "best", slop: 0.1, taps: "late", attack: [], deal: 0, walls: 0, rewrite: -1, perks: [], nights: 0 },
} as const satisfies Record<string, Style>;

function leaderFor(s: CrunchState, seat: number) {
  const others = alive(s).filter((i) => i !== seat);
  return others.sort((a, b) => s.players[b].score - s.players[a].score)[0] ?? -1;
}

const leading = (s: CrunchState, seat: number) => alive(s).every((i) => s.players[i].score <= s.players[seat].score);

export function plan(s: CrunchState, desk0: Desk, seat: number, style: Style, rng: Rng): Action[] {
  const actions: Action[] = [];
  let desk = desk0;
  const go = (a: Action) => {
    desk = act(s, desk, seat, a);
    actions.push(a);
  };

  const rewriteIn = style.rewrite === "mid" ? Math.floor(s.rules.sprints / 2) : style.rewrite;
  if (rewriteIn === s.sprint && canRewrite(desk)) go({ t: "rewrite" });
  const perk = style.perks.find((p) => s.perks.includes(p));
  if (!desk.perk && perk) go({ t: "perk", perk });

  if (opsOpen(s)) {
    const walls = leading(s, seat) ? style.walls : 0;
    for (let i = 0; i < walls; i++) if (!cantOp(s, desk, seat, "firewall", -1)) go({ t: "op", op: "firewall", target: -1 });
    const them = leaderFor(s, seat);
    const op = style.attack[Math.floor(rng() * style.attack.length)];
    if (op && them >= 0 && standing(s, seat, them) <= style.deal && !cantOp(s, desk, seat, op, them)) go({ t: "op", op, target: them });
  }

  if (style.taps === "early" && desk.coffee > 0) go({ t: "tap", n: desk.coffee });

  for (let guard = 0; guard < 5000 && desk.left > 0; guard++) {
    const ahead = minutesAhead(s, desk);
    const worth = offers(desk).filter((o) => worthIt(o, desk, ahead));
    if (!worth.length) break;
    const pick =
      rng() < style.slop
        ? worth[Math.floor(rng() * worth.length)]
        : style.build === "cheap"
          ? worth.reduce((a, b) => (a.cost <= b.cost ? a : b))
          : (bestOffer(s, desk) ?? worth[0]);
    if (pick.wait > desk.left) break;
    if (pick.wait > 0) go({ t: "run", min: pick.wait });
    if (pick.cost > desk.bank) {
      if (desk.left < 1) break;
      go({ t: "run", min: 1 });
      continue;
    }
    go(pick.action);
  }
  if (desk.left > 0) go({ t: "run", min: desk.left });
  for (let nights = 0; nights < style.nights && nightCost(desk) <= desk.bank; nights++) {
    go({ t: "night" });
    go({ t: "run", min: desk.left });
  }
  if (desk.coffee > 0) go({ t: "tap", n: desk.coffee });
  go({ t: "ship" });
  return actions;
}

export function playSprint(s: CrunchState, desk: Desk, seat: number, style: Style, rng: Rng): Desk {
  return plan(s, desk, seat, style, rng).reduce((d, a) => act(s, d, seat, a), desk);
}

export function spend(s: CrunchState, desk0: Desk, seat: number): Action[] {
  const actions: Action[] = [];
  let desk = desk0;
  for (let guard = 0; guard < 500; guard++) {
    const ahead = minutesAhead(s, desk);
    const now = offers(desk).filter((o) => o.wait === 0 && o.cost <= desk.bank && worthIt(o, desk, ahead));
    if (!now.length) break;
    const pick = now.reduce((a, b) => (a.cost / a.gain <= b.cost / b.gain ? a : b));
    desk = act(s, desk, seat, pick.action);
    actions.push(pick.action);
  }
  return actions;
}
