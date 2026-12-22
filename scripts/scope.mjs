import { execFileSync } from "node:child_process";
import { appendFileSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const SHELL = "shell";
const SOUND = "sound";

const ALIASES = { monopoly: "landlord", catan: "hexhaven", four: "chess", hosted: "mereddia" };

const SPEC_OWNERS = { "four.spec.ts": "chess", "hosted.spec.ts": "mereddia", "sound.spec.ts": SOUND };

const PUBLIC_OWNERS = { pieces: "chess", "mereddia-card": "mereddia", stockfish: "chess" };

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

const NOTHING = [
  /\.md$/,
  /^\.agents\//,
  /^\.claude\//,
  /^e2e\/timings\.json$/,
  /^e2e\/(og-preview|load|playtest[\w-]*)\.(mjs|ts)$/,
  /^og\//,
  /^deploy\//,
  /^cloudflared\//,
  /^(compose|dekit)\.yaml$/,
  /^nginx\.conf$/,
  /^LICENSE$/,
  /^scripts\/(gen-|golf-|palette|publish-hosted|screens-diff|vendor-stockfish|dev)/,
];

const UNIT_ALL = [
  /^package(-lock)?\.json$/,
  /^vitest\.config\.ts$/,
  /^tsconfig[^/]*\.json$/,
  /^convex\/tsconfig\.json$/,
  /^convex\/[^/]+\.ts$/,
  /^convex\/lib\//,
];

const SOUND_FILES = [/^src\/sound\.ts$/, /^public\/(sounds|music|audio)\//];

const git = (...args) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
const paths = (text) => text.split("\0").filter(Boolean);
const isUnitTest = (file) => /\.test\.tsx?$/.test(file);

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
  if (NOTHING.some((re) => re.test(file))) return { owners: [] };
  const parts = file.split("/");
  if (parts[0] === "src" && parts[1] === "games" && games.includes(parts[2]) && parts.length > 3) return { owners: [parts[2]] };
  if (parts[0] === "convex" && parts.length === 2) {
    const name = parts[1].replace(/\.ts$/, "");
    if (games.includes(name)) return { owners: [name] };
  }
  if (parts[0] === "convex" && games.includes(parts[1]) && parts.length > 2) return { owners: [parts[1]] };
  if (parts[0] === "e2e" && file.endsWith(".spec.ts")) return { owners: [specOwner(parts[1], games)] };
  if (parts[0] === "public" && PUBLIC_OWNERS[parts[1]]) return { owners: [PUBLIC_OWNERS[parts[1]]] };
  if (parts[0] === "stonks") return { owners: ["stonks"], sidecar: true };
  if (SOUND_FILES.some((re) => re.test(file))) return { owners: [SOUND, SHELL] };
  if (REGISTRIES.has(file)) return { registry: true };
  return { owners: [SHELL] };
}

export function decide(changes, games = gameKeys()) {
  const e2e = new Map();
  const unit = new Map();
  let unitAll = null;
  let sidecar = false;
  const note = (map, owner, file) => map.set(owner, [...(map.get(owner) ?? []), file]);
  for (const { file, diff } of changes) {
    const { owners = [], registry, sidecar: rust } = ownerOf(file, games);
    sidecar ||= !!rust;
    const serverWide = !registry && !isUnitTest(file) && owners.includes(SHELL) && UNIT_ALL.some((re) => re.test(file));
    if (!unitAll && serverWide) unitAll = file;
    const named = new Set(owners);
    if (registry) {
      named.add(SHELL);
      for (const hunk of hunks(diff ?? "")) for (const g of gamesNamed(hunk, games)) named.add(g);
    }
    const e2eOnly = file.startsWith("e2e/");
    for (const o of named) {
      if (!e2eOnly) note(unit, o, file);
      if (!isUnitTest(file)) note(e2e, o, file);
    }
  }
  return { e2e, unit, unitAll, sidecar };
}

function eventPayload() {
  try {
    return JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
  } catch {
    return null;
  }
}

const ZERO = /^0+$/;

function fetched(sha) {
  git("fetch", "--no-tags", "--depth=1", "origin", sha);
  return sha;
}

function baseRef() {
  if (process.env.SCOPE_BASE) return git("rev-parse", process.env.SCOPE_BASE);
  if (process.env.GITHUB_ACTIONS) {
    const event = eventPayload();
    const sha = process.env.GITHUB_EVENT_NAME === "pull_request" ? event?.pull_request?.base?.sha : event?.before;
    if (!sha || ZERO.test(sha)) return null;
    return fetched(sha);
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
  const files = new Set(paths(git("diff", "--name-only", "--no-renames", "-z", base)));
  for (const f of paths(git("ls-files", "--others", "--exclude-standard", "-z"))) files.add(f);
  return [...files].sort().map((file) => ({
    file,
    diff: REGISTRIES.has(file) ? git("diff", "--unified=0", base, "--", file) : "",
  }));
}

export function scope() {
  if (process.env.SCOPE_ALL === "1") return { all: true, reason: "SCOPE_ALL=1" };
  let changes;
  try {
    changes = localChanges();
  } catch (error) {
    return { all: true, reason: `couldn't read the changes (${String(error).split("\n")[0]})` };
  }
  if (!changes) return { all: true, reason: "there's no base commit to compare with" };
  return { all: false, ...decide(changes) };
}

const why = (map, owner) => {
  const files = map.get(owner);
  return `${owner} (${files.slice(0, 3).join(", ")}${files.length > 3 ? ", ..." : ""})`;
};

export function specsFor(decision) {
  if (decision.all) return null;
  const owners = specsByOwner();
  return [...decision.e2e.keys()].sort().flatMap((o) => owners.get(o) ?? []);
}

export function describeE2e(decision, specs) {
  if (decision.all) return `e2e scope: everything, because ${decision.reason}.`;
  if (specs.length === 0) return "e2e scope: nothing, none of the changes reaches a phone.";
  const parts = [...decision.e2e.keys()].sort().map((o) => why(decision.e2e, o));
  return `e2e scope: ${parts.join("; ")}. ${specs.map((s) => path.basename(s)).join(", ")}. Run everything with --all.`;
}

function testFiles(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((d) => d.isFile() && isUnitTest(d.name))
    .map((d) => path.posix.join(d.parentPath.split(path.sep).join("/"), d.name))
    .sort();
}

export function unitTestsByOwner(games = gameKeys()) {
  const owners = new Map();
  for (const file of [...testFiles("convex"), ...testFiles("src")]) {
    const parts = file.split("/");
    const owner =
      parts[0] === "convex" && games.includes(parts[1]) && parts.length > 2
        ? parts[1]
        : parts[0] === "src" && parts[1] === "games" && games.includes(parts[2])
          ? parts[2]
          : parts.length === 2
            ? SHELL
            : null;
    if (owner) owners.set(owner, [...(owners.get(owner) ?? []), file]);
  }
  return owners;
}

export function unitTestsFor(decision) {
  if (decision.all || decision.unitAll) return null;
  const owners = unitTestsByOwner();
  return [...decision.unit.keys()].sort().flatMap((o) => owners.get(o) ?? []);
}

export function describeUnit(decision, files) {
  if (decision.all) return `unit scope: everything, because ${decision.reason}.`;
  if (decision.unitAll) return `unit scope: everything, because ${decision.unitAll} can change every game's tests.`;
  if (files.length === 0) return "unit scope: nothing, none of the changes has unit tests.";
  const parts = [...decision.unit.keys()].sort().map((o) => why(decision.unit, o));
  return `unit scope: ${parts.join("; ")}. ${files.length} test files. Run everything with SCOPE_ALL=1.`;
}

export const sidecarInScope = (decision) => decision.all || decision.sidecar;

if (process.argv[1] === import.meta.filename) {
  const decision = scope();
  if (process.argv.includes("--github")) {
    const unit = unitTestsFor(decision);
    const specs = specsFor(decision);
    const out = [
      `sidecar=${sidecarInScope(decision)}`,
      `unit=${unit === null || unit.length > 0}`,
      `e2e=${specs === null || specs.length > 0}`,
    ];
    appendFileSync(process.env.GITHUB_OUTPUT, `${out.join("\n")}\n`);
  }
  console.log(describeUnit(decision, unitTestsFor(decision) ?? []));
  console.log(describeE2e(decision, specsFor(decision) ?? []));
  console.log(sidecarInScope(decision) ? "sidecar: in scope." : "sidecar: out of scope, nothing under stonks/ changed.");
}
