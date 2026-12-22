import { spawnSync } from "node:child_process";
import { describeUnit, scope, unitTestsFor } from "./scope.mjs";

const args = process.argv.slice(2);
const everything = args.includes("--all");
const rest = args.filter((a) => a !== "--all");

if (rest.some((a) => !a.startsWith("-"))) {
  console.log("unit scope: only what you named.");
  process.exit(spawnSync("npx", ["vitest", "run", ...rest], { stdio: "inherit" }).status ?? 1);
}

const decision = everything ? { all: true, reason: "--all" } : scope();
const files = unitTestsFor(decision);
console.log(describeUnit(decision, files ?? []));
if (files && files.length === 0) process.exit(0);

const result = spawnSync("npx", ["vitest", "run", ...rest, ...(files ?? [])], { stdio: "inherit" });
process.exit(result.status ?? 1);
