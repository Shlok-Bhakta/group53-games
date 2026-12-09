import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const SHELL = "shell";

const ALIASES = { monopoly: "landlord", catan: "hexhaven", four: "chess", hosted: "mereddia" };

const SPEC_OWNERS = { "four.spec.ts": "chess", "hosted.spec.ts": "mereddia", "sound.spec.ts": "sound" };

const PUBLIC_OWNERS = { pieces: "chess", "mereddia-card": "mereddia" };

const REGISTRIES = new Set([
  "convex/schema.ts",
  "convex/testing.ts",
  "convex/modes.ts",
  "convex/games.ts",
  "convex/previews.ts",
  "convex/crons.ts",
  "convex/http.ts",
  "convex/_generated/api.d.ts",
  "src/games/index.tsx",
  "src/App.tsx",
  "src/style.css",
]);

const NO_E2E = [
  /\.md$/,
  /^\.agents\//,
  /^\.claude\//,
  /\.test\.tsx?$/,
  /^e2e\/timings\.json$/,
  /^e2e\/(og-preview|load|playtest[\w-]*)\.(mjs|ts)$/,
  /^og\//,
  /^deploy\//,
  /^cloudflared\//,
  /^(compose|dekit)\.yaml$/,
  /^nginx\.conf$/,
  /^LICENSE$/,
];

const git = (...args) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
const lines = (text) => text.split("\n").filter(Boolean);

export const gameKeys = () =>
  readdirSync("src/games", { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();

function specOwner(file, games) {
  if (SPEC_OWNERS[file]) return SPEC_OWNERS[file];
  const game = games.filter((g) => file.startsWith(g)).sort((a, b) => b.length - a.length)[0];
  return game ?? SHELL;
}

export function specsByOwner(games = gameKeys()) {
  const owners = new Map();
  for (const file of readdirSync("e2e").filter((f) => f.endsWith(".spec.ts"))) {
    const owner = specOwner(file, games);
    owners.set(owner, [...(owners.get(owner) ?? []), `e2e/${file}`]);
  }
  return owners;
}

function gamesNamed(text, games) {
  const lower = text.toLowerCase();
  const found = new Set(games.filter((g) => new RegExp(`\\b${g}`).test(lower)));
  for (const [alias, game] of Object.entries(ALIASES))
    if (games.includes(game) && new RegExp(`\\b${alias}\\b`).test(lower)) found.add(game);
  return found;
}

function hunks(diff) {
  const out = [];
  let current = null;
  for (const line of diff.split("\n")) {
    if (line.startsWith("@@")) out.push((current = []));
    else if (current && /^[+-]/.test(line) && !/^(\+\+\+|---) /.test(line)) current.push(line.slice(1));
  }
  return out.map((h) => h.join("\n"));
}

export function ownerOf(file, games) {
  if (NO_E2E.some((re) => re.test(file))) return { owners: [] };
  const parts = file.split("/");
  if (parts[0] === "src" && parts[1] === "games" && games.includes(parts[2]) && parts.length > 3) return { owners: [parts[2]] };
  if (parts[0] === "convex" && parts.length === 2) {
    const name = parts[1].replace(/\.ts$/, "");
    if (games.includes(name)) return { owners: [name] };
  }
  if (parts[0] === "convex" && games.includes(parts[1]) && parts.length > 2) return { owners: [parts[1]] };
  if (parts[0] === "e2e" && file.endsWith(".spec.ts")) return { owners: [specOwner(parts[1], games)] };
  if (parts[0] === "public" && PUBLIC_OWNERS[parts[1]]) return { owners: [PUBLIC_OWNERS[parts[1]]] };
  if (parts[0] === "stonks") return { owners: ["stonks"] };
  if (REGISTRIES.has(file)) return { registry: true };
  return { shared: true };
}

export function decide(changes, games = gameKeys()) {
  const owners = new Set();
  const why = new Map();
  const note = (owner, file) => {
    owners.add(owner);
    why.set(owner, [...(why.get(owner) ?? []), file]);
  };
  for (const { file, diff } of changes) {
    const { owners: own, registry, shared } = ownerOf(file, games);
    if (shared) return { all: true, reason: `${file} is shared by every game` };
    for (const o of own ?? []) note(o, file);
    if (!registry) continue;
    for (const hunk of hunks(diff ?? "")) {
      const named = gamesNamed(hunk, games);
      if (named.size === 0) return { all: true, reason: `${file} changed a line that names no game` };
      for (const g of named) note(g, file);
    }
    note(SHELL, file);
  }
  return { all: false, owners: [...owners].sort(), why };
}

function eventPayload() {
  try {
    return JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
  } catch {
    return null;
  }
}

function baseRef() {
  if (process.env.E2E_BASE) return git("rev-parse", process.env.E2E_BASE);
  if (process.env.GITHUB_ACTIONS) {
    if (process.env.GITHUB_EVENT_NAME !== "pull_request") return null;
    const sha = eventPayload()?.pull_request?.base?.sha;
    if (!sha) return null;
    git("fetch", "--no-tags", "--depth=1", "origin", sha);
    return sha;
  }
  try {
    return git("merge-base", "HEAD", "origin/main");
  } catch {
    return null;
  }
}

export function localChanges() {
  const base = baseRef();
  if (!base) return null;
  const files = new Set(lines(git("diff", "--name-only", base)));
  for (const f of lines(git("ls-files", "--others", "--exclude-standard"))) files.add(f);
  return [...files].sort().map((file) => ({
    file,
    diff: REGISTRIES.has(file) ? git("diff", "--unified=0", base, "--", file) : "",
  }));
}

export function scope() {
  if (process.env.E2E_ALL === "1") return { all: true, reason: "E2E_ALL=1" };
  let changes;
  try {
    changes = localChanges();
  } catch (error) {
    return { all: true, reason: `couldn't read the changes (${String(error).split("\n")[0]})` };
  }
  if (!changes)
    return { all: true, reason: process.env.GITHUB_ACTIONS ? "a push to main runs everything" : "no origin/main to compare with" };
  return decide(changes);
}

export function specsFor(decision) {
  if (decision.all) return null;
  const owners = specsByOwner();
  return decision.owners.flatMap((o) => owners.get(o) ?? []);
}

export function describe(decision, specs) {
  if (decision.all) return `e2e scope: everything, because ${decision.reason}.`;
  if (specs.length === 0) return "e2e scope: nothing, none of the changes reaches a phone.";
  const parts = decision.owners.map(
    (o) => `${o} (${decision.why.get(o).slice(0, 3).join(", ")}${decision.why.get(o).length > 3 ? ", ..." : ""})`,
  );
  return `e2e scope: ${parts.join("; ")}. ${specs.map((s) => path.basename(s)).join(", ")}. Run everything with --all.`;
}

if (process.argv[1] === import.meta.filename) {
  const decision = scope();
  console.log(describe(decision, specsFor(decision) ?? []));
}
