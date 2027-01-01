export type ConnectMove = { kind: "drop" | "pop"; col: number };
export type ConnectState = { moves: ConnectMove[] };
export type ConnectRules = { w: number; h: number; pop: boolean };
export type Disc = { id: number; seat: number; col: number; row: number };
export type ConnectEnd = { winner: number | null; reason: "four" | "full" | "endless" };
export type ConnectBoard = { discs: Disc[]; turn: number; four: number[]; end: ConnectEnd | null };

const HEIGHTS: Record<number, number> = { 7: 6, 8: 7, 9: 7 };
const DIRECTIONS = [
  [1, 0],
  [0, 1],
  [1, 1],
  [1, -1],
] as const;
export const MOST_MOVES = 200;

export const connectRules = (settings: Record<string, number>): ConnectRules => ({
  w: settings.size,
  h: HEIGHTS[settings.size],
  pop: settings.pop === 1,
});

type Columns = number[][];
const seatOfDisc = (id: number) => id % 2;
const other = (seat: number) => 1 - seat;

function fourOf(columns: Columns, { w, h }: ConnectRules, seat: number): number[] {
  const owns = (col: number, row: number) => {
    const id = columns[col]?.[row];
    return id !== undefined && seatOfDisc(id) === seat;
  };
  const found = new Set<number>();
  for (let col = 0; col < w; col++)
    for (let row = 0; row < h; row++)
      for (const [dc, dr] of DIRECTIONS) {
        const line = [0, 1, 2, 3].map((k) => [col + dc * k, row + dr * k] as const);
        if (line.every(([c, r]) => owns(c, r))) for (const [c, r] of line) found.add(columns[c][r]);
      }
  return [...found];
}

const canDropIn = (columns: Columns, { h }: ConnectRules, col: number) => columns[col] !== undefined && columns[col].length < h;
const canPopFrom = (columns: Columns, { pop }: ConnectRules, seat: number, col: number) => {
  const bottom = columns[col]?.[0];
  return pop && bottom !== undefined && seatOfDisc(bottom) === seat;
};

function columnsAfter(moves: ConnectMove[], { w }: ConnectRules): Columns {
  const columns: Columns = Array.from({ length: w }, () => []);
  moves.forEach((m, id) => {
    if (m.kind === "drop") columns[m.col].push(id);
    else columns[m.col].shift();
  });
  return columns;
}

function endOf(columns: Columns, rules: ConnectRules, moves: number): { four: number[]; end: ConnectEnd | null } {
  const turn = moves % 2;
  for (const seat of [other(turn), turn]) {
    const four = fourOf(columns, rules, seat);
    if (four.length) return { four, end: { winner: seat, reason: "four" } };
  }
  const stuck = columns.every((_, col) => !canDropIn(columns, rules, col) && !canPopFrom(columns, rules, turn, col));
  if (stuck) return { four: [], end: { winner: null, reason: "full" } };
  return { four: [], end: moves >= MOST_MOVES ? { winner: null, reason: "endless" } : null };
}

export function boardOf({ moves }: ConnectState, rules: ConnectRules): ConnectBoard {
  const columns = columnsAfter(moves, rules);
  const discs = columns.flatMap((ids, col) => ids.map((id, row) => ({ id, seat: seatOfDisc(id), col, row })));
  return { discs, turn: moves.length % 2, ...endOf(columns, rules, moves.length) };
}

export const landingRow = (board: ConnectBoard, { h }: ConnectRules, col: number) => {
  const row = board.discs.filter((d) => d.col === col).length;
  return row < h ? row : null;
};
export const poppable = (board: ConnectBoard, { pop }: ConnectRules, seat: number) =>
  pop ? board.discs.filter((d) => d.row === 0 && d.seat === seat).map((d) => d.col) : [];

export function play(state: ConnectState, rules: ConnectRules, move: ConnectMove): ConnectState {
  const columns = columnsAfter(state.moves, rules);
  const seat = state.moves.length % 2;
  if (endOf(columns, rules, state.moves.length).end) throw new Error("This game is over.");
  if (!columns[move.col]) throw new Error("There's no such column.");
  if (move.kind === "drop" && !canDropIn(columns, rules, move.col)) throw new Error("That column is full.");
  if (move.kind === "pop" && !canPopFrom(columns, rules, seat, move.col)) throw new Error("You can only pop your own disc.");
  return { moves: [...state.moves, { kind: move.kind, col: move.col }] };
}
