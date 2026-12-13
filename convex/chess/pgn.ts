import { REVIEW_DEPTH, type Eval, type Review, type Verdict } from "./review";

export type PgnGame = {
  white: string;
  black: string;
  startedAt: number;
  sans: string[];
  site: string;
  result?: { winner: "w" | "b" | null; termination: string };
  evals?: Map<number, Eval>;
  review?: Review;
};

const NAGS: Partial<Record<Verdict, string>> = { brilliant: "$3", great: "$1", inaccuracy: "$6", mistake: "$2", miss: "$2", blunder: "$4" };
const WORDS: Partial<Record<Verdict, string>> = {
  brilliant: "Brilliant",
  great: "Great move",
  inaccuracy: "Inaccuracy",
  mistake: "Mistake",
  miss: "Miss",
  blunder: "Blunder",
};
const NAMES_BEST: Verdict[] = ["inaccuracy", "mistake", "miss", "blunder"];

const quoted = (s: string) => s.replaceAll("\\", "/").replaceAll('"', "'");

function evalTag(e: Eval | undefined) {
  if (!e || e.end) return "";
  if (e.mate !== undefined) return `[%eval #${e.mate}]`;
  return `[%eval ${((e.cp ?? 0) / 100).toFixed(2)}]`;
}

export function pgnOf(game: PgnGame): string {
  const d = new Date(game.startedAt);
  const date = `${d.getUTCFullYear()}.${String(d.getUTCMonth() + 1).padStart(2, "0")}.${String(d.getUTCDate()).padStart(2, "0")}`;
  const result = !game.result ? "*" : game.result.winner === "w" ? "1-0" : game.result.winner === "b" ? "0-1" : "1/2-1/2";
  const headers: [string, string][] = [
    ["Event", "Group 53 Classic"],
    ["Site", game.site],
    ["Date", date],
    ["Round", "-"],
    ["White", game.white],
    ["Black", game.black],
    ["Result", result],
  ];
  if (game.result) headers.push(["Termination", game.result.termination]);
  if (game.evals?.size) headers.push(["Annotator", `Stockfish 18 lite, depth ${REVIEW_DEPTH}`]);
  const moves = game.sans.map((san, ply) => {
    const number = ply % 2 === 0 ? `${ply / 2 + 1}. ` : "";
    const judged = game.review?.moves.find((m) => m.ply === ply);
    const nag = judged && NAGS[judged.verdict] ? ` ${NAGS[judged.verdict]}` : "";
    const word = judged && WORDS[judged.verdict];
    const words = word ? `${word}.${judged.bestSan && NAMES_BEST.includes(judged.verdict) ? ` ${judged.bestSan} was best.` : ""}` : "";
    const comment = [evalTag(game.evals?.get(ply + 1)), words].filter(Boolean).join(" ");
    return `${number}${san}${nag}${comment ? ` {${comment}}` : ""}`;
  });
  const body = [...moves, result].join(" ");
  const lines: string[] = [];
  let line = "";
  for (const token of body.split(" ")) {
    if (line && line.length + token.length + 1 > 80) {
      lines.push(line);
      line = token;
    } else line = line ? `${line} ${token}` : token;
  }
  if (line) lines.push(line);
  return `${headers.map(([k, v]) => `[${k} "${quoted(v)}"]`).join("\n")}\n\n${lines.join("\n")}\n`;
}
