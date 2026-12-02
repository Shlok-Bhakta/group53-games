import { existsSync, mkdirSync, readFileSync, rmdirSync, writeFileSync } from "node:fs";
import {
  GENS,
  MAX_OPS,
  MAX_WALLS,
  NIGHT_MIN,
  OPS,
  OP_KEYS,
  PERKS,
  REWRITE_MIN,
  UPGRADES,
  act,
  bestOffer,
  canRewrite,
  closeSprint,
  genCost,
  isOp,
  isPerk,
  lastSprint,
  minutesFor,
  newGame,
  nightCost,
  offers,
  opCost,
  opsOpen,
  rateOf,
  rustAt,
  shipped,
  sprintDone,
  standings,
  tapPower,
  waitingOn,
  type Action,
  type CrunchState,
  type Desk,
} from "../convex/crunch/engine";
import { clock, opLine, short } from "../convex/crunch/text";

const STATE_DIR = "e2e/.state";
const FILE = `${STATE_DIR}/playtest-crunch-${process.env.TABLE ?? "table"}.json`;
const LOCK = `${FILE}.lock`;
const DEADLINE_MS = Number(process.env.DEADLINE_MIN ?? 7) * 60_000;
const WAIT_MS = 85_000;
const NO_BUDGET = 9999;
const USAGE = `Crunch at a command line, for playtesting the rules with agents (no browser, no backend).
  bun e2e/playtest-crunch.ts new --players Ada,Linus,Grace,Ken [--budgets 0,12,0,12] [--sprints 8] [--seed 7]
  bun e2e/playtest-crunch.ts look --as Ada
  bun e2e/playtest-crunch.ts do "perk flow; until intern; buy duck 3; run 60; tap; op push Linus; ship" --as Ada
  bun e2e/playtest-crunch.ts wait --as Ada
  bun e2e/playtest-crunch.ts status
A budget is how many commands a player gets per sprint (0 = no cap), to stand in for someone with two minutes on their phone.
A sprint closes when everyone has shipped, or DEADLINE_MIN (7) real minutes after it opened. TABLE names the table.`;

type Table = {
  s: CrunchState;
  desks: Desk[];
  names: string[];
  budgets: number[];
  used: number[];
  log: { sprint: number; who: string; cmd: string; ok: boolean; note?: string }[];
  seed: number;
  openedAt: number;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function locked<T>(fn: () => T): Promise<T> {
  for (let tries = 0; tries < 400; tries++) {
    try {
      mkdirSync(LOCK);
      break;
    } catch {
      await sleep(25);
    }
  }
  try {
    return fn();
  } finally {
    rmdirSync(LOCK, { recursive: true });
  }
}

const load = (): Table => JSON.parse(readFileSync(FILE, "utf8")) as Table;
const save = (t: Table) => writeFileSync(FILE, JSON.stringify(t));

function rngOf(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function report(t: Table, seat: number, sprintIndex: number) {
  const round = t.s.history[sprintIndex];
  if (!round) return "";
  const name = (i: number) => (i === seat ? "you" : t.names[i]);
  const lines = [`RESULTS OF SPRINT ${sprintIndex + 1}:`];
  for (const i of round.covered ?? []) lines.push(`  The intern shipped it for ${name(i)}`);
  for (const o of round.ops) lines.push(`  ${opLine(o, name)}`);
  if (!round.ops.length) lines.push("  No ops landed.");
  lines.push(`  Lines written this sprint: ${t.names.map((n, i) => `${n} ${short(round.made[i])}`).join(", ")}`);
  return lines.join("\n");
}

function standingsText(t: Table) {
  return standings(t.s)
    .flat()
    .map((i, at) => {
      const p = t.s.players[i];
      const team =
        p.gens
          .map((c, g) => (c ? `${c} ${GENS[g].key}` : ""))
          .filter(Boolean)
          .join(", ") || "nobody";
      const done = p.done && !t.s.over ? " [shipped this sprint]" : "";
      return `  ${at + 1}. ${t.names[i]}: ${short(p.score)} lines, writes ${short(p.rate)}/min, Rust x${p.rust.toFixed(2)}, team: ${team}${done}`;
    })
    .join("\n");
}

function look(t: Table, seat: number) {
  const { s } = t;
  const d = t.desks[seat];
  if (s.over) return `GAME OVER. Final standings:\n${standingsText(t)}\n${report(t, seat, s.history.length - 1)}`;
  const out = [`CRUNCH. Sprint ${s.sprint + 1} of ${s.rules.sprints}${lastSprint(s) ? " (THE LAST ONE)" : ""}. You are ${t.names[seat]}.`];
  const owed = waitingOn(s).map((i) => t.names[i]);
  if (d.done) return `${out[0]}\nYou've shipped this sprint. Waiting on: ${owed.join(", ") || "nobody"}. Use the wait command.`;
  out.push(
    `Time left: ${clock(d.left)} (${d.left} min) | Coffee: ${d.coffee} taps (each +${short(tapPower(d))} lines) | Bank: ${short(d.bank)} | Writing: ${short(rateOf(d))}/min | SCORE (every line you've written; spending never lowers it): ${short(d.shipped)} | Rust x${d.rust.toFixed(2)}${d.slow ? ` | MERGE CONFLICT: -${Math.round(d.slow * 100)}% this sprint` : ""}`,
  );
  if (t.budgets[seat] < NO_BUDGET) out.push(`Commands left this sprint: ${t.budgets[seat] - t.used[seat]}`);
  out.push(
    d.perk
      ? `Perk picked: ${PERKS[d.perk].name}`
      : `PERK, pick one free (perk <key>): ${s.perks.map((k) => `${k} = ${PERKS[k].name}: ${PERKS[k].text}`).join(" | ")}`,
  );
  const best = bestOffer(s, d);
  out.push(
    `SHOP (buy <key> [n] or up <key>; until <key> runs the clock until you can afford it, then buys it).${best ? ` Best buy: ${best.key}.` : " Nothing left pays for itself."}`,
  );
  for (const o of offers(d)) {
    if (o.wait > d.left * 2 || o.gain <= 0) continue;
    const owned = o.owned === undefined ? "" : ` own ${o.owned}`;
    out.push(
      `  ${o.key.padEnd(11)} ${o.name}${owned}: cost ${short(o.cost)}, +${short(o.gain)}/min, pays back in ${Math.round(o.cost / o.gain)} min, affordable in ${o.wait} min`,
    );
  }
  out.push(`  night       All-Nighter: ${NIGHT_MIN} more minutes this sprint for ${short(nightCost(d))} lines, doubling each time.`);
  if (d.rewrites === 0)
    out.push(
      `  rewrite     Rewrite it in Rust, once a game: ${REWRITE_MIN} minutes, then everything writes x${rustAt(s.sprint).toFixed(2)} for good (x${rustAt(s.sprint + 1).toFixed(2)} if you wait a sprint).${canRewrite(d) ? "" : " Not enough minutes left."}`,
    );
  if (opsOpen(s)) {
    const lined = d.ops.map((o, i) => `[${i}] ${OPS[o.op].name}${o.target >= 0 ? ` on ${t.names[o.target]}` : ""} (${o.cost} min)`);
    out.push(
      `OPS cost MINUTES, not lines. ${MAX_OPS} attack a sprint plus up to ${MAX_WALLS} firewalls, secret until the sprint closes. Cheap against players well ahead of you, dear against players level or behind. (op <key> <name>, op firewall, unop <index>) Lined up: ${lined.join(", ") || "none"}`,
    );
    for (const k of OP_KEYS) {
      if (!OPS[k].target) out.push(`  ${k.padEnd(9)} ${OPS[k].name}: ${OPS[k].text} ${opCost(s, d, seat, k, -1)} min`);
      else if (!lastSprint(s) || k === "push") {
        const costs = t.names.flatMap((n, i) => (i === seat || s.players[i].out ? [] : [`${n} ${opCost(s, d, seat, k, i)} min`]));
        out.push(`  ${k.padEnd(9)} ${OPS[k].name}: ${OPS[k].text} ${costs.join(", ")}`);
      }
    }
  } else if (s.rules.ops) out.push("OPS open in sprint 2.");
  out.push(`STANDINGS as of the end of last sprint (nobody sees this sprint until they ship):\n${standingsText(t)}`);
  if (s.history.length) out.push(report(t, seat, s.history.length - 1));
  out.push(`Not shipped yet: ${owed.join(", ")}. ship = run out your remaining minutes and lock in.`);
  return out.join("\n");
}

function parse(t: Table, seat: number, cmd: string): Action[] | string {
  const [verb, a = "", b] = cmd.trim().split(/\s+/);
  const d = t.desks[seat];
  const genAt = (k: string) => GENS.findIndex((g) => g.key === k);
  switch (verb) {
    case "run":
      return [{ t: "run", min: Math.min(Number(a), d.left) }];
    case "tap":
      return [{ t: "tap", n: Math.min(a ? Number(a) : d.coffee, d.coffee) }];
    case "buy":
      return genAt(a) < 0 ? `no such hire: ${a} (upgrades use up)` : [{ t: "buy", gen: genAt(a), n: b ? Number(b) : 1 }];
    case "up":
      return [{ t: "up", key: a }];
    case "until": {
      const gen = genAt(a);
      const upgrade = UPGRADES.find((u) => u.key === a);
      if (gen < 0 && !upgrade) return `nothing called ${a}`;
      const wait = minutesFor(d, gen >= 0 ? genCost(d, gen) : upgrade!.cost);
      if (wait > d.left) return `${a} needs ${wait} more minutes and you have ${d.left}`;
      const buy: Action = gen >= 0 ? { t: "buy", gen, n: 1 } : { t: "up", key: a };
      return wait > 0 ? [{ t: "run", min: wait }, buy] : [buy];
    }
    case "perk":
      return isPerk(a) ? [{ t: "perk", perk: a }] : `no such perk: ${a}`;
    case "op": {
      if (!isOp(a)) return `no such op: ${a}`;
      const target = t.names.findIndex((n) => n.toLowerCase() === (b ?? "").toLowerCase());
      if (OPS[a].target && target < 0) return `name who: ${t.names.filter((_, i) => i !== seat).join(", ")}`;
      return [{ t: "op", op: a, target }];
    }
    case "unop":
      return [{ t: "unop", at: Number(a) }];
    case "night":
      return [{ t: "night" }];
    case "rewrite":
      return [{ t: "rewrite" }];
    case "ship":
      return [{ t: "ship" }];
    default:
      return `unknown command: ${verb}`;
  }
}

function closeIfDone(t: Table, covered: number[] = []) {
  if (!sprintDone(t.s)) return;
  const r = closeSprint(t.s, t.desks, rngOf(t.seed + t.s.sprint * 7919), covered);
  t.s = r.s;
  t.desks = r.desks;
  t.used = t.used.map(() => 0);
  t.openedAt = Date.now();
}

function deadline(t: Table) {
  if (t.s.over || Date.now() - t.openedAt < DEADLINE_MS) return false;
  const late = waitingOn(t.s);
  for (const seat of late) {
    t.log.push({ sprint: t.s.sprint, who: t.names[seat], cmd: "DEADLINE", ok: true });
    t.desks[seat] = act(t.s, t.desks[seat], seat, { t: "ship" });
    t.s = shipped(t.s, seat);
  }
  closeIfDone(t, late);
  return true;
}

function play(t: Table, seat: number, who: string, cmds: string[]) {
  const notes: string[] = [];
  for (const cmd of cmds) {
    if (t.s.over) return [...notes, "The game is over."];
    if (t.desks[seat].done) return [...notes, `(${cmd}: you've already shipped this sprint)`];
    if (t.used[seat] >= t.budgets[seat] && !cmd.startsWith("ship")) {
      notes.push(`(${cmd}: out of commands for this sprint, you can only ship)`);
      t.log.push({ sprint: t.s.sprint, who, cmd, ok: false, note: "budget" });
      continue;
    }
    const parsed = parse(t, seat, cmd);
    try {
      if (typeof parsed === "string") throw new Error(parsed);
      const d = parsed.reduce((desk, a) => act(t.s, desk, seat, a), t.desks[seat]);
      t.desks[seat] = d;
      t.used[seat]++;
      t.log.push({ sprint: t.s.sprint, who, cmd, ok: true });
      notes.push(`ok ${cmd}: bank ${short(d.bank)}, ${short(rateOf(d))}/min, ${d.left} min left, ${d.coffee} coffee`);
      if (d.done) {
        t.s = shipped(t.s, seat);
        notes.push(`You shipped sprint ${t.s.sprint + 1}: wrote ${short(d.made)} lines this sprint.`);
        closeIfDone(t);
      }
    } catch (e) {
      notes.push(`X ${cmd}: ${(e as Error).message}`);
      t.log.push({ sprint: t.s.sprint, who, cmd, ok: false, note: (e as Error).message });
    }
  }
  return notes;
}

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const verb = args[0];
const who = flag("as") ?? "";
const seatIn = (t: Table) => t.names.findIndex((n) => n.toLowerCase() === who.toLowerCase());

if (verb === "new") {
  const names = (flag("players") ?? "Ada,Linus,Grace,Ken").split(",");
  const budgets = (flag("budgets") ?? "").split(",");
  const seed = Number(flag("seed") ?? 7);
  const { s, desks } = newGame(names.length, { sprints: Number(flag("sprints") ?? 8), ops: true }, rngOf(seed));
  mkdirSync(STATE_DIR, { recursive: true });
  save({
    s,
    desks,
    names,
    budgets: names.map((_, i) => Number(budgets[i]) || NO_BUDGET),
    used: names.map(() => 0),
    log: [],
    seed,
    openedAt: Date.now(),
  });
  console.log(`New table: ${names.join(", ")}`);
} else if (!existsSync(FILE) || !["status", "look", "wait", "do"].includes(verb)) {
  console.log(USAGE);
} else if (verb === "status") {
  const t = load();
  console.log(
    `Sprint ${t.s.sprint + 1} of ${t.s.rules.sprints}${t.s.over ? ", over" : `, waiting on ${waitingOn(t.s).map((i) => t.names[i])}`}`,
  );
  console.log(standingsText(t));
  for (const [i, d] of t.desks.entries()) {
    const ops = d.ops.map((o) => `${o.op}${o.target >= 0 ? `>${t.names[o.target]}` : ""}`).join(",");
    console.log(
      `  ${t.names[i]} now: ${short(d.shipped)} lines, ${short(rateOf(d))}/min, ${d.left} min left, perk ${d.perk}, ops ${ops || "none"}`,
    );
  }
  const failed = t.log.filter((l) => !l.ok);
  console.log(
    `${t.log.length} commands, ${failed.length} refused${failed.length ? `: ${failed.map((l) => `${l.who} "${l.cmd}" (${l.note})`).join("; ")}` : ""}`,
  );
} else if (seatIn(load()) < 0) {
  console.log(`No player called ${who || "(--as missing)"}.`);
} else if (verb === "look") {
  const t = load();
  console.log(look(t, seatIn(t)));
} else if (verb === "wait") {
  const started = Date.now();
  for (;;) {
    const t = load();
    const seat = seatIn(t);
    if (t.s.over || !t.desks[seat].done) {
      console.log(look(t, seat));
      break;
    }
    if (Date.now() - t.openedAt >= DEADLINE_MS) {
      await locked(() => {
        const fresh = load();
        if (deadline(fresh)) save(fresh);
      });
    } else if (Date.now() - started > WAIT_MS) {
      console.log(`Still waiting on ${waitingOn(t.s).map((i) => t.names[i])}. Run wait again.`);
      break;
    } else await sleep(1500);
  }
} else {
  const until = args.indexOf("--as");
  const cmds = args
    .slice(1, until >= 0 ? until : undefined)
    .join(" ")
    .split(";")
    .map((c) => c.trim())
    .filter(Boolean);
  const notes = await locked(() => {
    const t = load();
    const said = play(t, seatIn(t), who, cmds);
    save(t);
    return said;
  });
  console.log(notes.join("\n"));
}
