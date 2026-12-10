import { spawn, spawnSync, execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { scope, sidecarInScope } from "./scope.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
process.chdir(ROOT);

const has = (bin) => spawnSync("sh", ["-c", `command -v ${bin}`], { stdio: "ignore" }).status === 0;

const sidecar = has("cargo")
  ? ["cargo", ["test", "--manifest-path", "stonks/Cargo.toml"]]
  : [
      "docker",
      [
        "run",
        "--rm",
        "-v",
        `${ROOT}/stonks:/src`,
        "-v",
        "group53-dev-target:/src/target",
        "-w",
        "/src",
        "rust:1-alpine",
        "sh",
        "-c",
        "apk add -q musl-dev && cargo test",
      ],
    ];

const CACHE = "node_modules/.cache";

const STEPS = [
  {
    key: "format",
    title: "Formatting",
    run: ["npx", ["prettier", "--check", "--log-level", "warn", "--cache", "--cache-location", `${CACHE}/prettier`, "."]],
  },
  {
    key: "lint",
    title: "Lint rules",
    run: ["npx", ["eslint", ".", "--max-warnings", "0", "--cache", "--cache-strategy", "content", "--cache-location", `${CACHE}/eslint/`]],
  },
  { key: "dead", title: "Dead code", run: ["npx", ["knip"]] },
  { key: "types", title: "Typecheck", run: ["npx", ["tsc", "-b"]] },
  { key: "unit", title: "Unit tests and simulations", needs: ["bun"], run: ["node", ["scripts/unit.mjs"]] },
  { key: "build", title: "Build", run: ["npx", ["vite", "build"]] },
  { key: "sidecar", title: "Stonks sidecar", run: sidecar, inScope: sidecarInScope },
  { key: "e2e", title: "End-to-end on phones (portrait and landscape)", needs: ["docker"], run: ["node", ["e2e/run.mjs"]], last: true },
];

const args = process.argv.slice(2);
const only = args
  .find((a) => a.startsWith("--only="))
  ?.slice("--only=".length)
  .split(",");
const steps = only ? STEPS.filter((s) => only.includes(s.key)) : STEPS;
if (only && steps.length !== only.length) {
  console.error(`Unknown step in --only. Steps: ${STEPS.map((s) => s.key).join(", ")}`);
  process.exit(2);
}

const git = (...a) => execFileSync("git", a, { encoding: "utf8" }).trim();
const stampDir = path.join(git("rev-parse", "--git-common-dir"), "group53-verified");
const clean = git("status", "--porcelain") === "";
const tree = git("rev-parse", "HEAD^{tree}");

const bold = (s) => `\x1b[1m${s}\x1b[0m`;
const red = (s) => `\x1b[31m${s}\x1b[0m`;
const green = (s) => `\x1b[32m${s}\x1b[0m`;
const dim = (s) => `\x1b[2m${s}\x1b[0m`;

const started = Date.now();
const seconds = (since) => Math.round((Date.now() - since) / 1000);
const unchanged = () => git("rev-parse", "HEAD^{tree}") === tree && (git("status", "--porcelain") === "") === clean;
const stopIfChanged = () => {
  if (unchanged()) return;
  console.error(
    red("\nThe checkout changed while verify was running (a commit, a checkout or an edit), so this run proves nothing. Run it again."),
  );
  process.exit(1);
};

const missing = steps.flatMap((s) => (s.needs ?? []).filter((b) => !has(b)).map((b) => `${s.title} needs ${b}`));
if (missing.length) {
  console.error(red(`\n${missing.join("\n")}\nInstall it and run again; nothing is skipped.`));
  process.exit(1);
}

const decision = steps.some((s) => s.inScope) ? scope() : null;

function runCaptured(step) {
  const t = Date.now();
  return new Promise((resolve) => {
    const [cmd, cmdArgs] = step.run;
    const child = spawn(cmd, cmdArgs, { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, FORCE_COLOR: "1" } });
    const out = [];
    child.stdout.on("data", (c) => out.push(c));
    child.stderr.on("data", (c) => out.push(c));
    child.on("close", (code) => resolve({ step, code: code ?? 1, output: Buffer.concat(out).toString(), seconds: seconds(t) }));
  });
}

function report({ step, code, output, seconds: s }) {
  console.log(bold(`\n${step.title}`));
  if (output.trim()) process.stdout.write(output.endsWith("\n") ? output : `${output}\n`);
  console.log(code === 0 ? green(`✔ ${step.title} (${s}s)`) : red(`✘ ${step.title} failed (${s}s)`));
}

stopIfChanged();
const together = steps.filter((s) => !s.last);
const skipped = together.filter((s) => s.inScope && !s.inScope(decision));
const running = together.filter((s) => !skipped.includes(s));
if (running.length) console.log(bold(`Running ${running.map((s) => s.key).join(", ")} side by side...`));
for (const s of skipped) console.log(dim(`${s.title}: skipped, nothing it tests changed.`));
const results = await Promise.all(running.map((s) => runCaptured(s).then((r) => (report(r), r))));
const failed = results.filter((r) => r.code !== 0);
if (failed.length) {
  console.error(
    red(
      `\n✘ ${failed.map((r) => r.step.title).join(", ")} failed. Fix it and run \`npm run verify\` again; every step has to pass before a push.`,
    ),
  );
  process.exit(1);
}

for (const step of steps.filter((s) => s.last)) {
  stopIfChanged();
  console.log(bold(`\n${step.title}`));
  const t = Date.now();
  const [cmd, cmdArgs] = step.run;
  const result = spawnSync(cmd, cmdArgs, { stdio: "inherit", env: { ...process.env, FORCE_COLOR: "1" } });
  if (result.status !== 0) {
    console.error(red(`\n✘ ${step.title} failed. Fix it and run \`npm run verify\` again; every step has to pass before a push.`));
    process.exit(result.status ?? 1);
  }
  console.log(green(`✔ ${step.title} (${seconds(t)}s)`));
}

stopIfChanged();
const total = seconds(started);
if (only) {
  console.log(green(`\n✔ ${steps.map((s) => s.key).join(", ")} passed in ${total}s. Partial runs don't count for a push.`));
} else if (clean && unchanged()) {
  fs.mkdirSync(stampDir, { recursive: true });
  fs.writeFileSync(path.join(stampDir, tree), new Date().toISOString());
  console.log(green(`\n✔ Everything passed in ${total}s. This commit can be pushed.`));
} else {
  console.log(
    green(`\n✔ Everything passed in ${total}s.`) + ` Uncommitted changes, so nothing is recorded: commit and run it again before pushing.`,
  );
}
