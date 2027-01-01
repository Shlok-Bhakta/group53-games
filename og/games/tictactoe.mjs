import { TICTACTOE } from "../palette.mjs";
import { h, img, svgDataUrl } from "../layout.mjs";
import { moverName } from "../match.mjs";

const SHAPES = ['<path d="M24 24 L76 76 M76 24 L24 76"/>', '<circle cx="50" cy="50" r="30"/>'];

const mark = (seat, size) =>
  img(
    svgDataUrl(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" fill="none" stroke="${TICTACTOE.marks[seat]}" stroke-width="14" stroke-linecap="round">${SHAPES[seat]}</svg>`,
    ),
    size,
    size,
  );

function grid(side, gap, square) {
  const size = (side - gap * 2) / 3;
  return h(
    "div",
    { width: side, height: side, flexShrink: 0, flexDirection: "column", gap },
    [0, 1, 2].map((row) =>
      h(
        "div",
        { gap },
        [0, 1, 2].map((col) => square(row * 3 + col, size)),
      ),
    ),
  );
}

const square = (size, background, radius, child) =>
  h(
    "div",
    { width: size, height: size, flexShrink: 0, alignItems: "center", justifyContent: "center", borderRadius: radius, background },
    child ?? [],
  );

export const tictactoe = {
  key: "tictactoe",
  paths: ["/tictactoe"],
  page: { title: "Tic-Tac-Toe", description: "Three in a row, or Mega: nine boards at once, where your move picks their board." },
  card: {
    word: "XOXO",
    states: ["hit", "green", "hit", "green"],
    tileSize: 140,
    blurb: "Three in a row, or nine boards at once.",
  },
  modeTitles: { "tictactoe:classic": "Tic-Tac-Toe" },
  text(m, { names, mode, title }) {
    if (m.status === "waiting") return { title: `${names[0]} wants a game of ${mode}`, status: "Tap to take the other seat." };
    if (m.status === "finished")
      return { title, status: m.result.draw ? "Drawn." : `${m.result.winner} won ${m.result.how || ""}`.trim() + "." };
    return { title, status: `${moverName(m)} to move.` };
  },
  version: (m) => [m.tictactoe?.marks.length ?? 0, m.tictactoe?.won ? "mega" : ""],
  board(m, { side }) {
    const { marks, won, target } = m.tictactoe ?? { marks: [], won: null, target: null };
    const at = new Map(marks.map((x) => [x.cell, x.seat]));
    if (!won) return grid(side, 14, (i, size) => square(size, TICTACTOE.square, 24, at.has(i) ? mark(at.get(i), size * 0.9) : null));
    return grid(side, 12, (b, size) => {
      if (won[b] === "tied") return square(size, TICTACTOE.square, 14, h("div", { fontSize: 90, color: TICTACTOE.tied }, "="));
      if (won[b] !== null) return square(size, TICTACTOE.square, 14, mark(won[b], size * 0.9));
      const edge = 6;
      return h(
        "div",
        {
          width: size,
          height: size,
          flexShrink: 0,
          borderRadius: 14,
          padding: edge,
          background: target === b ? TICTACTOE.target : TICTACTOE.square,
        },
        grid(size - edge * 2, 4, (c, small) =>
          square(small, TICTACTOE.small, 6, at.has(b * 9 + c) ? mark(at.get(b * 9 + c), small) : null),
        ),
      );
    });
  },
};
