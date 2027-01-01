import { BOARD_SHADOW, CONNECT } from "../palette.mjs";
import { h } from "../layout.mjs";
import { moverName } from "../match.mjs";

const EMPTY = { w: 7, h: 6, discs: [] };

export const connect = {
  key: "connect",
  paths: ["/connect4"],
  page: { title: "Connect Four", description: "Drop discs, line up four before they do. Pop Out and bigger boards if you like." },
  card: {
    word: "FOUR",
    states: ["hit", "yellow", "hit", "yellow"],
    tileSize: 140,
    blurb: "Line up four before they do.",
  },
  modeTitles: { "connect:classic": "Connect Four" },
  text(m, { names, mode, title }) {
    if (m.status === "waiting") return { title: `${names[0]} wants a game of ${mode}`, status: "Tap to take the other seat." };
    if (m.status === "finished")
      return { title, status: m.result.draw ? "Drawn." : `${m.result.winner} won ${m.result.how || ""}`.trim() + "." };
    return { title, status: `${moverName(m)} to drop.` };
  },
  version: (m) => [m.connect?.discs.length ?? 0],
  board(m, { side }) {
    const { w, h: rows, discs } = m.connect ?? EMPTY;
    const pad = 16;
    const cell = (side - pad * 2) / w;
    const at = new Map(discs.map((d) => [`${d.col}:${d.row}`, d]));
    const hole = (col, row) => {
      const disc = at.get(`${col}:${row}`);
      return h(
        "div",
        { width: cell, height: cell, flexShrink: 0, alignItems: "center", justifyContent: "center" },
        h("div", {
          width: cell * 0.82,
          height: cell * 0.82,
          borderRadius: cell,
          background: disc ? CONNECT.discs[disc.seat] : CONNECT.hole,
          border: `${disc?.won ? 6 : 0}px solid ${CONNECT.won}`,
        }),
      );
    };
    return h(
      "div",
      {
        width: side,
        padding: pad,
        flexShrink: 0,
        flexDirection: "column",
        borderRadius: 32,
        background: CONNECT.frame,
        boxShadow: BOARD_SHADOW,
      },
      Array.from({ length: rows }, (_, i) =>
        h(
          "div",
          {},
          Array.from({ length: w }, (_, col) => hole(col, rows - 1 - i)),
        ),
      ),
    );
  },
};
