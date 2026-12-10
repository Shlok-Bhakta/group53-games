import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const VERSION = "18.0.8";
const GLUE = `https://unpkg.com/stockfish@${VERSION}/bin/stockfish-18-lite-single.js`;
const GLUE_SHA256 = "5243fd9b276cab7dfe3ad1d43ab9ead73568fac76468c614242977a210c4a391";
const OUT = path.resolve("public/stockfish/engine.js");

const PRELUDE = [
  "var module = { exports: {} };",
  "var exports = module.exports;",
  "var self;",
  "var onmessage;",
  "var global;",
  "var performance = { now: () => Date.now() };",
  'var nodeRequire = () => { throw new Error("Stockfish runs without Node here"); };',
].join("\n");

const glue = await fetch(GLUE).then((r) => {
  if (!r.ok) throw new Error(`${GLUE} answered ${r.status}`);
  return r.text();
});
const sha = createHash("sha256").update(glue).digest("hex");
if (sha !== GLUE_SHA256) throw new Error(`${GLUE} has sha256 ${sha}, expected ${GLUE_SHA256}`);

mkdirSync(path.dirname(OUT), { recursive: true });
writeFileSync(OUT, `${PRELUDE}\n${glue.replaceAll("require(", "nodeRequire(")}\nexport default module.exports;\n`);
console.log(`Wrote ${path.relative(process.cwd(), OUT)} from stockfish@${VERSION}.`);
