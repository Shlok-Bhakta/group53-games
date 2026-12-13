import { BOOK } from "./book";
import { fensOf } from "./review";

export type Opening = { eco: string; name: string; key: string; ply: number };

const SEARCH_PLIES = 40;
const MAX_GAP = 6;
const BOOK_GAP = 2;

let table: Map<string, { eco: string; name: string }> | null = null;

const tableOf = () =>
  (table ??= new Map(
    BOOK.split("\n").map((line) => {
      const [position, eco, name] = line.split("\t");
      return [position, { eco, name }];
    }),
  ));

const positionOf = (fen: string) => fen.split(" ").slice(0, 4).join(" ");

export const openingKey = (name: string) =>
  name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/\s+/g, "_")
    .replace(/[^\w-]+/g, "");

export function openingOf(lans: string[]): { book: number; opening: Opening | null } {
  const fens = fensOf(lans.slice(0, SEARCH_PLIES));
  const book = tableOf();
  let opening: Opening | null = null;
  let inBook = 0;
  for (let ply = 1; ply < fens.length && ply - (opening?.ply ?? 0) <= MAX_GAP; ply++) {
    const found = book.get(positionOf(fens[ply]));
    if (!found) continue;
    opening = { ...found, key: openingKey(found.name), ply };
    if (ply - inBook <= BOOK_GAP) inBook = ply;
  }
  return { book: inBook, opening };
}
