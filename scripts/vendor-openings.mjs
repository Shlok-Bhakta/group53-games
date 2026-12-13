import { writeFileSync } from "node:fs";
import path from "node:path";
import { Chess } from "chess.js";

const COMMIT = "48a8c0e733facfdc9a3723fe882e51ec28014074";
const FILES = ["a", "b", "c", "d", "e"].map((v) => `https://raw.githubusercontent.com/lichess-org/chess-openings/${COMMIT}/${v}.tsv`);
const OUT = path.resolve("convex/chess/book.ts");

const keyOf = (fen) => fen.split(" ").slice(0, 4).join(" ");

const rows = new Map();
for (const url of FILES) {
  const text = await fetch(url).then((r) => {
    if (!r.ok) throw new Error(`${url} answered ${r.status}`);
    return r.text();
  });
  for (const line of text.trim().split("\n").slice(1)) {
    const [eco, name, pgn] = line.split("\t");
    const chess = new Chess();
    chess.loadPgn(pgn);
    const key = keyOf(chess.fen());
    const ply = chess.history().length;
    const had = rows.get(key);
    if (!had || ply < had.ply) rows.set(key, { eco, name, ply });
  }
}

const body = [...rows].map(([key, { eco, name }]) => `${key}\t${eco}\t${name}`).join("\n");
writeFileSync(OUT, `export const BOOK =\n  ${JSON.stringify(body)};\n`);
console.log(`Wrote ${rows.size} openings to ${path.relative(process.cwd(), OUT)} from lichess-org/chess-openings@${COMMIT.slice(0, 7)}.`);
