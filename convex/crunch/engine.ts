export type Rng = () => number;

export const SPRINT_MIN = 480;
export const COFFEE = 40;
export const START_BANK = 50;
export const SELF_RATE = 1;
export const GROWTH = 1.15;
export const TAP_MIN = 0.25;
export const MAX_OPS = 1;
export const MAX_WALLS = 2;
export const NIGHT_MIN = 30;
export const NIGHT_SHARE = 0.1;
export const NIGHT_LEAST = 500;
export const PERKS_OFFERED = 3;
export const PUSH_GAP = 0.5;
export const PUSH_CAP = 0.24;
export const PUSH_LOSS = 0.5;
export const CONFLICT_SLOW = 0.1;
export const SLOW_CAP = 0.2;
export const MEETING_MIN = 30;
export const MEETING_CAP = 60;
export const POACH_SHARE = 0.1;
export const POACH_CAP = 0.2;
export const CHEAPEST = 0.4;
export const DEAREST = 3;
export const STANDING_POWER = 4;
export const STANDING_PAR = 0.8;
export const RUST_PER_SPRINT = 0.03;
export const REWRITE_MIN = 240;

export type GenDef = { key: string; name: string; cost: number; rate: number; text: string };

export const GENS: readonly GenDef[] = [
  { key: "duck", name: "Rubber Duck", cost: 12, rate: 0.15, text: "Listens. Somehow that helps." },
  { key: "intern", name: "Intern", cost: 90, rate: 0.9, text: "Paid in pizza and exposure." },
  { key: "junior", name: "Junior Dev", cost: 800, rate: 6, text: "Ships fast. Reads the docs later." },
  { key: "senior", name: "Senior Dev", cost: 7_500, rate: 40, text: "Says it depends, then ships anyway." },
  { key: "agent", name: "AI Agent", cost: 80_000, rate: 300, text: "You're absolutely right. 4,000 lines changed." },
  { key: "farm", name: "CI Farm", cost: 900_000, rate: 2_400, text: "Green on the third retry." },
  { key: "datacenter", name: "Datacenter", cost: 11_000_000, rate: 21_000, text: "It's always DNS." },
  { key: "dyson", name: "Dyson Sphere", cost: 150_000_000, rate: 200_000, text: "A star, to run the linter." },
];

export type UpgradeDef = {
  key: string;
  name: string;
  cost: number;
  text: string;
  gen?: number;
  needs?: number;
  tap?: number;
  all?: number;
  coffee?: number;
};

const GEN_UPGRADE_NAMES: readonly (readonly [string, string, string])[] = [
  ["Bigger Duck", "Duck With Sunglasses", "Duck Typing"],
  ["Free Pizza", "Company Hoodie", "Return Offer"],
  ["Stack Overflow Account", "A Linter", "A Mentor"],
  ["Noise-Cancelling Headphones", "Standing Desk", "Equity"],
  ["Bigger Context Window", "System Prompt", "Fine-Tune"],
  ["Build Cache", "Parallel Jobs", "Flaky Test Quarantine"],
  ["Liquid Cooling", "Second Region", "A Working Backup"],
  ["Solar Panels, But More", "Stellar Lifting", "Matrioshka Brain"],
];
const GEN_UPGRADE_NEEDS = [1, 10, 25] as const;
const GEN_UPGRADE_COST = [8, 60, 600] as const;

const genUpgrades: UpgradeDef[] = GENS.flatMap((g, gen) =>
  GEN_UPGRADE_NEEDS.map((needs, level) => ({
    key: `${g.key}${level + 1}`,
    name: GEN_UPGRADE_NAMES[gen][level],
    cost: g.cost * GEN_UPGRADE_COST[level],
    text: `${g.name}s write twice as much.`,
    gen,
    needs,
  })),
);

export const UPGRADES: readonly UpgradeDef[] = [
  ...genUpgrades,
  { key: "keyboard", name: "Mechanical Keyboard", cost: 400, text: "Taps hit twice as hard.", tap: 2 },
  { key: "split", name: "Split Keyboard", cost: 30_000, text: "Taps hit twice as hard.", tap: 2 },
  { key: "vim", name: "Vim Motions", cost: 3_000_000, text: "Taps hit twice as hard. You still can't quit.", tap: 2 },
  { key: "espresso", name: "Espresso Machine", cost: 2_500, text: "20 more coffee every sprint.", coffee: 20 },
  { key: "coldbrew", name: "Cold Brew Tap", cost: 400_000, text: "20 more coffee every sprint.", coffee: 20 },
  { key: "darkmode", name: "Dark Mode", cost: 5_000, text: "Everything writes 15% more.", all: 1.15 },
  { key: "monorepo", name: "Monorepo", cost: 600_000, text: "Everything writes 15% more.", all: 1.15 },
  { key: "tabs", name: "Tabs vs Spaces, Settled", cost: 60_000_000, text: "Everything writes 15% more.", all: 1.15 },
];

const UPGRADE_BY_KEY = new Map(UPGRADES.map((u) => [u.key, u]));
export const upgradeOf = (key: string) => UPGRADE_BY_KEY.get(key);

export type PerkKey = "flow" | "overtime" | "caffeine" | "sale" | "blackhat" | "vpn" | "angel" | "hotkeys";

export const FLOW_BOOST = 1.3;
export const OVERTIME_MIN = 90;
export const SALE = 0.85;
export const BLACKHAT = 0.5;
export const ANGEL_SHARE = 0.25;
export const ANGEL_LEAST = 200;
export const HOTKEYS = 3;

export const PERKS: Record<PerkKey, { name: string; text: string }> = {
  flow: { name: "Flow State", text: "Everything writes 30% more this sprint." },
  overtime: { name: "Overtime", text: "90 more minutes this sprint." },
  caffeine: { name: "Double Shot", text: "Twice the coffee this sprint." },
  sale: { name: "Hiring Spree", text: "Hires cost 15% less this sprint." },
  blackhat: { name: "Black Hat", text: "Ops cost half the minutes this sprint." },
  vpn: { name: "VPN", text: "A free Firewall this sprint." },
  angel: { name: "Angel Check", text: "Lines now, worth a quarter of your last sprint." },
  hotkeys: { name: "Hot Keys", text: "Taps hit three times as hard this sprint." },
};
export const PERK_KEYS = Object.keys(PERKS) as PerkKey[];
export const isPerk = (k: string): k is PerkKey => Object.hasOwn(PERKS, k);

export type OpKey = "push" | "conflict" | "meeting" | "poach" | "firewall";

export const OPS: Record<OpKey, { name: string; cost: number; target: boolean; text: string }> = {
  push: {
    name: "Force Push",
    cost: 80,
    target: true,
    text: "Take half of however much more than you they write this sprint. It costs them half of that.",
  },
  conflict: { name: "Merge Conflict", cost: 50, target: true, text: "They write 10% less next sprint." },
  meeting: { name: "Meeting Invite", cost: 70, target: true, text: "Take 30 minutes off their next sprint and add them to yours." },
  poach: { name: "Poach", cost: 70, target: true, text: "Hire away a tenth of their best team, at least one." },
  firewall: {
    name: "Firewall",
    cost: 20,
    target: false,
    text: "Blocks one op aimed at you. Short of firewalls, the leaders' ops are the ones stopped.",
  },
};
export const OP_KEYS = Object.keys(OPS) as OpKey[];
export const isOp = (k: string): k is OpKey => Object.hasOwn(OPS, k);

export type Op = { op: OpKey; target: number; cost: number };

export type Landed = { by: number; op: OpKey; target: number; blocked?: boolean; took?: number; gen?: number };

export type Player = {
  score: number;
  rate: number;
  gens: number[];
  rust: number;
  done: boolean;
  out?: boolean;
};

export type Round = { made: number[]; score: number[]; ops: Landed[]; covered?: number[] };

export type Rules = { sprints: number; ops: boolean };

export type CrunchState = {
  rules: Rules;
  sprint: number;
  over: boolean;
  deadline: number | null;
  players: Player[];
  perks: PerkKey[];
  history: Round[];
};

export type Desk = {
  sprint: number;
  seq: number;
  bank: number;
  shipped: number;
  made: number;
  lastMade: number;
  left: number;
  coffee: number;
  gens: number[];
  ups: string[];
  rust: number;
  rewrites: number;
  perk: PerkKey | null;
  ops: Op[];
  slow: number;
  done: boolean;
  nights?: number;
  opened?: number;
};

export type Action =
  | { t: "run"; min: number }
  | { t: "tap"; n: number }
  | { t: "buy"; gen: number; n: number }
  | { t: "up"; key: string }
  | { t: "perk"; perk: PerkKey }
  | { t: "op"; op: OpKey; target: number }
  | { t: "unop"; at: number }
  | { t: "rewrite" }
  | { t: "night" }
  | { t: "ship" };

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

export const alive = (s: CrunchState) => s.players.flatMap((p, i) => (p.out ? [] : [i]));
export const waitingOn = (s: CrunchState) => (s.over ? [] : s.players.flatMap((p, i) => (p.out || p.done ? [] : [i])));
export const sprintDone = (s: CrunchState) => !s.over && waitingOn(s).length === 0;
export const lastSprint = (s: CrunchState) => s.sprint >= s.rules.sprints - 1;
export const opsOpen = (s: CrunchState) => s.rules.ops && s.sprint > 0;

function shuffled<T>(items: readonly T[], rng: Rng): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export const pickPerks = (rng: Rng): PerkKey[] => shuffled(PERK_KEYS, rng).slice(0, PERKS_OFFERED);

const blankDesk = (): Desk => ({
  sprint: 0,
  seq: 0,
  bank: START_BANK,
  shipped: 0,
  made: 0,
  lastMade: 0,
  left: SPRINT_MIN,
  coffee: COFFEE,
  gens: GENS.map(() => 0),
  ups: [],
  rust: 1,
  rewrites: 0,
  perk: null,
  ops: [],
  slow: 0,
  done: false,
});

export function newGame(seats: number, rules: Rules, rng: Rng): { s: CrunchState; desks: Desk[] } {
  const desks = Array.from({ length: seats }, blankDesk);
  const s: CrunchState = {
    rules,
    sprint: 0,
    over: false,
    deadline: null,
    players: desks.map((d) => ({ score: 0, rate: rateOf(d), gens: [...d.gens], rust: 1, done: false })),
    perks: pickPerks(rng),
    history: [],
  };
  return { s, desks };
}

const has = (desk: Desk, key: string) => desk.ups.includes(key);

function multOf(desk: Desk, pick: (u: UpgradeDef) => number | undefined) {
  let m = 1;
  for (const key of desk.ups) m *= pick(UPGRADE_BY_KEY.get(key) ?? { key, name: "", cost: 0, text: "" }) ?? 1;
  return m;
}

export function genRate(desk: Desk, gen: number) {
  let doubled = 1;
  for (const key of desk.ups) if (UPGRADE_BY_KEY.get(key)?.gen === gen) doubled *= 2;
  return GENS[gen].rate * doubled;
}

const boostOf = (desk: Desk) => multOf(desk, (u) => u.all) * desk.rust * (1 - desk.slow) * (desk.perk === "flow" ? FLOW_BOOST : 1);

export function rateOf(desk: Desk) {
  let base = SELF_RATE;
  for (let g = 0; g < GENS.length; g++) base += desk.gens[g] * genRate(desk, g);
  return base * boostOf(desk);
}

export const tapPower = (desk: Desk) => 1 + TAP_MIN * multOf(desk, (u) => u.tap) * (desk.perk === "hotkeys" ? HOTKEYS : 1) * rateOf(desk);

export const coffeePerSprint = (desk: Desk) => COFFEE + desk.ups.reduce((n, key) => n + (UPGRADE_BY_KEY.get(key)?.coffee ?? 0), 0);

export function genCost(desk: Desk, gen: number, n = 1) {
  const sale = desk.perk === "sale" ? SALE : 1;
  let total = 0;
  for (let i = 0; i < n; i++) total += Math.ceil(GENS[gen].cost * GROWTH ** (desk.gens[gen] + i) * sale);
  return total;
}

export const upgradeOpen = (desk: Desk, u: UpgradeDef) => !has(desk, u.key) && (u.gen === undefined || desk.gens[u.gen] >= (u.needs ?? 0));

export const openUpgrades = (desk: Desk) => UPGRADES.filter((u) => upgradeOpen(desk, u));

export function minutesFor(desk: Desk, cost: number) {
  if (cost <= desk.bank) return 0;
  const rate = rateOf(desk);
  const min = Math.ceil((cost - desk.bank) / rate);
  return desk.bank + rate * min < cost ? min + 1 : min;
}

export type Offer = { key: string; name: string; text: string; cost: number; gain: number; wait: number; owned?: number; action: Action };

function baseOf(desk: Desk) {
  let base = SELF_RATE;
  for (let g = 0; g < GENS.length; g++) base += desk.gens[g] * genRate(desk, g);
  return base;
}

function upgradeGain(desk: Desk, u: UpgradeDef, rate: number, boost: number) {
  if (u.gen !== undefined) return desk.gens[u.gen] * genRate(desk, u.gen) * boost;
  if (u.all) return rate * (u.all - 1);
  if (u.tap) return (coffeePerSprint(desk) * TAP_MIN * multOf(desk, (x) => x.tap) * rate) / SPRINT_MIN;
  return ((u.coffee ?? 0) * TAP_MIN * multOf(desk, (x) => x.tap) * rate) / SPRINT_MIN;
}

export function offers(desk: Desk): Offer[] {
  const rate = rateOf(desk);
  const boost = rate / baseOf(desk);
  const wait = (cost: number) => (cost <= desk.bank ? 0 : Math.ceil((cost - desk.bank) / rate));
  const hires = GENS.map((g, gen): Offer => {
    const cost = genCost(desk, gen);
    return {
      key: g.key,
      name: g.name,
      text: g.text,
      cost,
      gain: genRate(desk, gen) * boost,
      wait: wait(cost),
      owned: desk.gens[gen],
      action: { t: "buy", gen, n: 1 },
    };
  });
  const ups = openUpgrades(desk).map((u): Offer => ({
    key: u.key,
    name: u.name,
    text: u.text,
    cost: u.cost,
    gain: upgradeGain(desk, u, rate, boost),
    wait: wait(u.cost),
    action: { t: "up", key: u.key },
  }));
  return [...hires, ...ups];
}

export const minutesAhead = (s: CrunchState, desk: Desk) => desk.left + (s.rules.sprints - s.sprint - 1) * SPRINT_MIN;

export const worthIt = (o: Offer, desk: Desk, ahead: number) => o.gain > 0 && o.wait <= desk.left && o.cost / o.gain < ahead - o.wait;

export function bestOffer(s: CrunchState, desk: Desk): Offer | null {
  const ahead = minutesAhead(s, desk);
  let best: Offer | null = null;
  for (const o of offers(desk)) {
    if (!worthIt(o, desk, ahead)) continue;
    if (!best || o.cost / o.gain + o.wait < best.cost / best.gain + best.wait) best = o;
  }
  return best;
}

export function pushTake(s: CrunchState, seat: number, target: number) {
  const last = s.history.at(-1);
  return last ? Math.max(0, last.made[target] - last.made[seat]) * PUSH_GAP : 0;
}

export type Watched = { made: number; rate: number; left: number; gens: number[]; rust: number; done: boolean };

export const watched = (desk: Desk): Watched => ({
  made: desk.made,
  rate: rateOf(desk),
  left: desk.left,
  gens: desk.gens,
  rust: desk.rust,
  done: desk.done,
});

export const startedSprint = (desk: Desk) => desk.done || desk.seq > (desk.opened ?? 0);

export const rustAt = (sprint: number) => 1 + RUST_PER_SPRINT * (sprint + 1);

export const canRewrite = (desk: Desk) => desk.rewrites === 0 && desk.left >= REWRITE_MIN;

export const nightCost = (desk: Desk) => Math.ceil(Math.max(NIGHT_LEAST, desk.lastMade * NIGHT_SHARE) * 2 ** (desk.nights ?? 0));

const isWall = (o: { op: OpKey }) => o.op === "firewall";

export function standing(s: CrunchState, seat: number, target: number) {
  const mine = s.players[seat].score;
  const theirs = s.players[target].score;
  if (theirs <= 0) return DEAREST;
  return clamp((mine / theirs / STANDING_PAR) ** STANDING_POWER, CHEAPEST, DEAREST);
}

export function opCost(s: CrunchState, desk: Desk, seat: number, op: OpKey, target: number) {
  const factor = OPS[op].target ? standing(s, seat, target) : 1;
  return Math.max(5, Math.round((OPS[op].cost * factor * (desk.perk === "blackhat" ? BLACKHAT : 1)) / 5) * 5);
}

export function cantOp(s: CrunchState, desk: Desk, seat: number, op: OpKey, target: number): string | null {
  if (!s.rules.ops) return "Ops are off in this game.";
  if (s.sprint === 0) return "Ops open in sprint 2.";
  if (op === "firewall" && desk.ops.filter(isWall).length >= MAX_WALLS) return `${MAX_WALLS} firewalls a sprint.`;
  if (op !== "firewall" && desk.ops.filter((o) => !isWall(o)).length >= MAX_OPS) return "One op a sprint.";
  if (OPS[op].target) {
    const them = s.players[target];
    if (!them || target === seat || them.out) return "Pick someone still playing.";
    if (lastSprint(s) && op !== "push") return "Nothing left for that to hit. Force Push still works.";
  }
  if (!(opCost(s, desk, seat, op, target) <= desk.left)) return "Not enough minutes left.";
  return null;
}

const made = (desk: Desk, lines: number): Desk => ({
  ...desk,
  bank: desk.bank + lines,
  shipped: desk.shipped + lines,
  made: desk.made + lines,
});

function refuse(message: string): never {
  throw new Error(message);
}

export function act(s: CrunchState, desk0: Desk, seat: number, a: Action): Desk {
  if (s.over) refuse("This game is over.");
  if (desk0.done || s.players[seat].out) refuse("You've shipped this sprint.");
  const desk = { ...desk0, seq: desk0.seq + 1 };
  switch (a.t) {
    case "run": {
      const min = Math.floor(a.min);
      if (!(min >= 1) || !(min <= desk.left)) refuse("Not that many minutes left.");
      return { ...made(desk, rateOf(desk) * min), left: desk.left - min };
    }
    case "tap": {
      const n = Math.floor(a.n);
      if (!(n >= 1) || !(n <= desk.coffee)) refuse("Out of coffee.");
      return { ...made(desk, tapPower(desk) * n), coffee: desk.coffee - n };
    }
    case "buy": {
      const n = Math.floor(a.n);
      if (!GENS[a.gen] || !(n >= 1) || n > 100) refuse("That's not for hire.");
      const cost = genCost(desk, a.gen, n);
      if (cost > desk.bank) refuse("Not enough lines.");
      return { ...desk, bank: desk.bank - cost, gens: desk.gens.map((c, g) => (g === a.gen ? c + n : c)) };
    }
    case "up": {
      const u = UPGRADE_BY_KEY.get(a.key);
      if (!u || !upgradeOpen(desk, u)) refuse("That upgrade isn't open.");
      if (u.cost > desk.bank) refuse("Not enough lines.");
      return { ...desk, bank: desk.bank - u.cost, ups: [...desk.ups, u.key], coffee: desk.coffee + (u.coffee ?? 0) };
    }
    case "perk": {
      if (desk.perk) refuse("One perk a sprint.");
      if (!s.perks.includes(a.perk)) refuse("That perk isn't on offer.");
      const picked = { ...desk, perk: a.perk };
      if (a.perk === "overtime") return { ...picked, left: desk.left + OVERTIME_MIN };
      if (a.perk === "caffeine") return { ...picked, coffee: desk.coffee + coffeePerSprint(desk) };
      if (a.perk === "angel") return made(picked, Math.max(ANGEL_LEAST, desk.lastMade * ANGEL_SHARE));
      return picked;
    }
    case "op": {
      const target = OPS[a.op].target ? a.target : -1;
      const no = cantOp(s, desk, seat, a.op, target);
      if (no) refuse(no);
      const cost = opCost(s, desk, seat, a.op, target);
      return { ...desk, left: desk.left - cost, ops: [...desk.ops, { op: a.op, target, cost }] };
    }
    case "unop": {
      const op = desk.ops[a.at];
      if (!op) refuse("That op isn't lined up.");
      return { ...desk, left: desk.left + op.cost, ops: desk.ops.filter((_, i) => i !== a.at) };
    }
    case "rewrite": {
      if (desk.rewrites > 0) refuse("One rewrite a game.");
      if (!canRewrite(desk)) refuse(`A rewrite takes ${REWRITE_MIN} minutes.`);
      return { ...desk, left: desk.left - REWRITE_MIN, rust: rustAt(s.sprint), rewrites: 1 };
    }
    case "night": {
      const cost = nightCost(desk);
      if (cost > desk.bank) refuse("Not enough lines.");
      return { ...desk, bank: desk.bank - cost, left: desk.left + NIGHT_MIN, nights: (desk.nights ?? 0) + 1 };
    }
    case "ship": {
      const ran = desk.left > 0 ? { ...made(desk, rateOf(desk) * desk.left), left: 0 } : desk;
      return { ...ran, done: true };
    }
  }
}

export function shipped(s: CrunchState, seat: number): CrunchState {
  return { ...s, players: s.players.map((p, i) => (i === seat ? { ...p, done: true } : p)) };
}

export function leave(s: CrunchState, seat: number): CrunchState {
  const players = s.players.map((p, i) => (i === seat ? { ...p, out: true, done: true } : p));
  const left = players.filter((p) => !p.out).length;
  return { ...s, players, over: s.over || left < 2 };
}

function topGen(gens: number[]) {
  for (let g = GENS.length - 1; g >= 0; g--) if (gens[g] > 0) return g;
  return -1;
}

export function closeSprint(
  s: CrunchState,
  desks0: Desk[],
  rng: Rng,
  covered: number[] = [],
): { s: CrunchState; desks: Desk[]; round: Round } {
  const live = alive(s);
  const desks = desks0.map((d, i) => (live.includes(i) && !d.done ? act(s, d, i, { t: "ship" }) : { ...d }));
  const madeBy = desks.map((d, i) => (live.includes(i) ? d.made : 0));
  const teams = desks.map((d) => [...d.gens]);
  const nextSlow = desks.map(() => 0);
  const nextLost = desks.map(() => 0);
  const nextGain = desks.map(() => 0);
  const landed: Landed[] = [];
  const byRank = [...live].sort((a, b) => s.players[b].score - s.players[a].score || a - b);

  for (const target of live) {
    const incoming = byRank.flatMap((by) => desks[by].ops.filter((o) => o.target === target).map((o) => ({ by, op: o.op })));
    let walls = desks[target].ops.filter((o) => o.op === "firewall").length + (desks[target].perk === "vpn" ? 1 : 0);
    const through: { by: number; op: OpKey }[] = [];
    for (const hit of incoming) {
      if (walls > 0) {
        walls--;
        landed.push({ ...hit, target, blocked: true });
      } else through.push(hit);
    }
    const count = (op: OpKey) => through.filter((h) => h.op === op).length;
    const wanted = through.filter((h) => h.op === "push").map((h) => Math.max(0, madeBy[target] - madeBy[h.by]) * PUSH_GAP);
    const wantedSum = wanted.reduce((a, b) => a + b, 0);
    const pushScale = wantedSum * PUSH_LOSS > PUSH_CAP * madeBy[target] ? (PUSH_CAP * madeBy[target]) / (wantedSum * PUSH_LOSS) : 1;
    const meetEach = count("meeting") ? Math.floor(Math.min(MEETING_CAP, MEETING_MIN * count("meeting")) / count("meeting")) : 0;
    const slowEach = count("conflict") ? Math.min(SLOW_CAP, CONFLICT_SLOW * count("conflict")) / count("conflict") : 0;
    const gen = topGen(teams[target]);
    const team = gen < 0 ? 0 : teams[target][gen];
    const poached = count("poach") ? Math.max(1, Math.ceil(team * Math.min(POACH_CAP, POACH_SHARE * count("poach")))) : 0;
    let poachLeft = Math.min(team, poached);
    let poachers = count("poach");
    for (const hit of [...through].reverse()) {
      if (hit.op === "push") {
        const took = Math.max(0, madeBy[target] - madeBy[hit.by]) * PUSH_GAP * pushScale;
        desks[target].shipped -= took * PUSH_LOSS;
        desks[hit.by].shipped += took;
        desks[hit.by].bank += took;
        landed.push({ ...hit, target, took });
      } else if (hit.op === "conflict") {
        nextSlow[target] += slowEach;
        landed.push({ ...hit, target });
      } else if (hit.op === "meeting") {
        nextLost[target] += meetEach;
        nextGain[hit.by] += meetEach;
        landed.push({ ...hit, target, took: meetEach });
      } else if (hit.op === "poach") {
        const took = Math.ceil(poachLeft / poachers);
        poachLeft -= took;
        poachers--;
        if (took > 0) {
          desks[target].gens = desks[target].gens.map((c, g) => (g === gen ? c - took : c));
          desks[hit.by].gens = desks[hit.by].gens.map((c, g) => (g === gen ? c + took : c));
        }
        landed.push({ ...hit, target, took, gen: took > 0 ? gen : undefined });
      }
    }
  }

  for (const d of desks) {
    d.shipped = Math.round(d.shipped);
    d.bank = Math.round(d.bank);
  }
  const over = s.sprint + 1 >= s.rules.sprints || live.length < 2;
  const next = desks.map((d, i): Desk => {
    if (!live.includes(i) || over) return { ...d, ops: [], done: true };
    const fresh = { ...d, perk: null, ops: [], slow: nextSlow[i], nights: 0 };
    return {
      ...fresh,
      sprint: s.sprint + 1,
      opened: d.seq,
      lastMade: d.made,
      made: 0,
      left: SPRINT_MIN - nextLost[i] + nextGain[i],
      coffee: coffeePerSprint(fresh),
      done: false,
    };
  });
  const round: Round = {
    made: madeBy.map(Math.round),
    score: desks.map((d) => d.shipped),
    ops: landed.map((o) => (o.took === undefined ? o : { ...o, took: Math.round(o.took) })),
    ...(covered.length ? { covered } : {}),
  };
  const players = s.players.map((p, i) =>
    p.out ? p : { ...p, score: desks[i].shipped, rate: rateOf(next[i]), gens: [...next[i].gens], rust: next[i].rust, done: over },
  );
  return {
    s: {
      ...s,
      sprint: over ? s.sprint : s.sprint + 1,
      over,
      deadline: null,
      players,
      perks: over ? s.perks : pickPerks(rng),
      history: [...s.history, round],
    },
    desks: next,
    round,
  };
}

export function standings(s: CrunchState): number[][] {
  const groups: number[][] = [];
  const order = alive(s).sort((a, b) => s.players[b].score - s.players[a].score || a - b);
  for (const seat of order) {
    const last = groups.at(-1);
    if (last && s.players[last[0]].score === s.players[seat].score) last.push(seat);
    else groups.push([seat]);
  }
  const out = s.players.flatMap((p, i) => (p.out ? [i] : []));
  return out.length ? [...groups, out] : groups;
}
