export type TicState = { moves: number[] };
export type TicRules = { mega: boolean; vanish: boolean };
export type Mark = { id: number; seat: number; cell: number };
export type TicEnd = { winner: number | null; reason: "line" | "boards" | "full" | "endless" };
export type SmallBoard = { marks: Mark[]; turn: number; line: readonly number[] | null; fading: number | null; end: TicEnd | null };
export type Won = number | "tied" | null;
export type MegaBoard = {
  marks: Mark[];
  turn: number;
  won: Won[];
  target: number | null;
  line: readonly number[] | null;
  end: TicEnd | null;
};

const LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
] as const;
const SQUARES = 9;
const KEPT = 6;
export const MOST_MOVES = 60;
const NAMES = ["top left", "top", "top right", "left", "middle", "right", "bottom left", "bottom", "bottom right"];

export const ticRules = (settings: Record<string, number>): TicRules => ({
  mega: settings.mega === 1,
  vanish: settings.mega !== 1 && settings.vanish === 1,
});
export const squareName = (square: number) => NAMES[square];
export const boardAt = (cell: number) => Math.floor(cell / SQUARES);
export const squareAt = (cell: number) => cell % SQUARES;

const marksOf = (moves: number[]): Mark[] => moves.map((cell, id) => ({ id, seat: id % 2, cell }));
const lineIn = (owners: readonly Won[], seat: number) => LINES.find((l) => l.every((i) => owners[i] === seat)) ?? null;
function ownersOf(marks: Mark[], board = 0): Won[] {
  const owners: Won[] = Array.from({ length: SQUARES }, () => null);
  for (const m of marks) if (boardAt(m.cell) === board) owners[squareAt(m.cell)] = m.seat;
  return owners;
}
function winnerOf(owners: readonly Won[]) {
  for (const seat of [0, 1]) {
    const line = lineIn(owners, seat);
    if (line) return { winner: seat, line };
  }
  return null;
}

export function smallBoard({ moves }: TicState, { vanish }: TicRules): SmallBoard {
  const all = marksOf(moves);
  const marks = vanish ? all.slice(-KEPT) : all;
  const won = winnerOf(ownersOf(marks));
  const end: TicEnd | null = won
    ? { winner: won.winner, reason: "line" }
    : marks.length === SQUARES
      ? { winner: null, reason: "full" }
      : moves.length >= MOST_MOVES
        ? { winner: null, reason: "endless" }
        : null;
  return {
    marks,
    turn: moves.length % 2,
    line: won?.line ?? null,
    fading: vanish && !end && marks.length === KEPT ? marks[0].id : null,
    end,
  };
}

function settle(owners: readonly Won[]): Won {
  const won = winnerOf(owners);
  return won ? won.winner : owners.every((o) => o !== null) ? "tied" : null;
}

export function megaBoard({ moves }: TicState): MegaBoard {
  const marks = marksOf(moves);
  const won = Array.from({ length: SQUARES }, (_, board) => settle(ownersOf(marks, board)));
  const overall = winnerOf(won);
  const sent = moves.length ? squareAt(moves[moves.length - 1]) : null;
  const end = overall ? ({ winner: overall.winner, reason: "line" } as const) : won.every((w) => w !== null) ? mostBoards(won) : null;
  return {
    marks,
    turn: moves.length % 2,
    won,
    target: !end && sent !== null && won[sent] === null ? sent : null,
    line: overall?.line ?? null,
    end,
  };
}

function mostBoards(won: readonly Won[]): TicEnd {
  const [x, o] = [0, 1].map((seat) => boardsWon(won, seat));
  return x === o ? { winner: null, reason: "full" } : { winner: x > o ? 0 : 1, reason: "boards" };
}

export const boardsWon = (won: readonly Won[], seat: number) => won.filter((w) => w === seat).length;
export const endOf = (state: TicState, rules: TicRules) => (rules.mega ? megaBoard(state) : smallBoard(state, rules)).end;

export function openCells(state: TicState, rules: TicRules): number[] {
  if (endOf(state, rules)) return [];
  if (!rules.mega) {
    const taken = new Set(smallBoard(state, rules).marks.map((m) => m.cell));
    return Array.from({ length: SQUARES }, (_, i) => i).filter((i) => !taken.has(i));
  }
  const { won, target } = megaBoard(state);
  const taken = new Set(state.moves);
  return Array.from({ length: SQUARES * SQUARES }, (_, i) => i).filter(
    (i) => !taken.has(i) && won[boardAt(i)] === null && (target === null || target === boardAt(i)),
  );
}

export function play(state: TicState, rules: TicRules, cell: number): TicState {
  if (endOf(state, rules)) throw new Error("This game is over.");
  if (!openCells(state, rules).includes(cell)) {
    const target = rules.mega ? megaBoard(state).target : null;
    throw new Error(
      target !== null && boardAt(cell) !== target ? `You have to play in the ${squareName(target)} board.` : "That square is taken.",
    );
  }
  return { moves: [...state.moves, cell] };
}
