import { BOARD_SHADOW, BRAND, CRUNCH, SEAT_COLORS } from "../palette.mjs";
import { h, img, listNames, svgDataUrl } from "../layout.mjs";
import { scoreText, seatsSoFar } from "../match.mjs";

const UNITS = ["", "K", "M", "B", "T", "Qa", "Qi"];
const NAMES_LISTED = 2;

function short(n) {
  const x = Math.abs(n);
  if (x < 999.5) return Number.isInteger(n) || x >= 99.95 ? String(Math.round(n)) : n.toFixed(1);
  let unit = 0;
  let scaled = n;
  while (Math.abs(scaled) >= 999.5 && unit < UNITS.length - 1) {
    scaled /= 1000;
    unit++;
  }
  const digits = Math.abs(scaled) >= 99.95 ? 0 : Math.abs(scaled) >= 9.995 ? 1 : 2;
  return `${scaled.toFixed(digits)}${UNITS[unit]}`;
}

// platform: satori's fonts have no tick or cross glyphs, so the markers are paths.
const MARKS = {
  shipped: `<circle cx="12" cy="12" r="11" fill="${CRUNCH.shipped}"/><path d="M6.5 12.5l3.8 3.8 7.2-8" fill="none" stroke="${CRUNCH.shippedInk}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`,
  working: `<circle cx="12" cy="12" r="9" fill="none" stroke="${CRUNCH.working}" stroke-width="3"/>`,
  out: `<path d="M7 7l10 10M17 7L7 17" fill="none" stroke="${CRUNCH.muted}" stroke-width="3" stroke-linecap="round"/>`,
};

const mark = (kind, size) =>
  img(svgDataUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${MARKS[kind]}</svg>`), size, size);

const clamp = (n, low, high) => Math.max(low, Math.min(high, n));

const stillIn = (x) => x.score.flatMap((_, i) => (x.out[i] ? [] : [i]));

const ranked = (x) => x.score.map((_, i) => i).sort((a, b) => Number(x.out[a]) - Number(x.out[b]) || x.score[b] - x.score[a] || a - b);

function leaders(x) {
  const seats = stillIn(x);
  const top = Math.max(0, ...seats.map((i) => x.score[i]));
  return { top, seats: seats.filter((i) => x.score[i] === top) };
}

function leadText(x, names) {
  const { top, seats } = leaders(x);
  if (top <= 0) return "";
  if (seats.length === 1) return ` ${names[seats[0]]} leads with ${short(top)} lines.`;
  const who = seats.length <= NAMES_LISTED ? listNames(seats.map((i) => names[i])) : `${seats.length} of them`;
  return ` ${who} are tied on ${short(top)} lines.`;
}

function waitText(x, names) {
  const seats = stillIn(x);
  const waiting = seats.filter((i) => !x.done[i]);
  if (!waiting.length) return "";
  if (waiting.length <= NAMES_LISTED) return ` Waiting on ${listNames(waiting.map((i) => names[i]))}.`;
  return ` ${seats.length - waiting.length} of ${seats.length} shipped so far.`;
}

function header(m, x) {
  const over = !!x?.over || m.status === "finished";
  const title = !x ? "Now hiring" : over ? "Final" : `Sprint ${x.sprint} of ${x.sprints}`;
  const aside = !x ? "" : over ? `${x.sprints} sprints` : x.ops ? `${x.ops} ${x.ops === 1 ? "op" : "ops"} landed` : "";
  return h(
    "div",
    { flexDirection: "column", gap: 12 },
    h(
      "div",
      { alignItems: "flex-end", justifyContent: "space-between" },
      h("div", { fontSize: 36, fontWeight: 800, lineHeight: 1, color: CRUNCH.ink }, title),
      aside ? h("div", { fontSize: 22, fontWeight: 500, lineHeight: 1, color: CRUNCH.muted }, aside) : [],
    ),
    h(
      "div",
      { gap: 6 },
      ...Array.from({ length: x?.sprints ?? 1 }, (_, i) => {
        const current = !!x && !over && i === x.sprint - 1;
        const done = !!x && (over || i < x.sprint - 1);
        return h("div", { flex: 1, height: 8, borderRadius: 4, background: current ? BRAND : done ? CRUNCH.pipDone : CRUNCH.pip });
      }),
    ),
  );
}

function row(m, x, seat, top, size) {
  const out = !!x?.out[seat];
  const score = x?.score[seat] ?? 0;
  const over = !!x?.over || m.status === "finished";
  const color = SEAT_COLORS[m.players[seat].color] ?? CRUNCH.unknownSeat;
  const share = top > 0 ? Math.max(0, score) / top : 0;
  const kind = out ? "out" : !x || over ? null : x.done[seat] ? "shipped" : "working";
  return h(
    "div",
    { flexDirection: "column", gap: size.inner, opacity: out ? 0.45 : 1 },
    h(
      "div",
      { alignItems: "center", gap: Math.round(size.font * 0.4) },
      kind ? mark(kind, Math.round(size.font * 0.95)) : [],
      h(
        "div",
        {
          flex: 1,
          minWidth: 0,
          fontSize: size.font,
          fontWeight: 800,
          lineHeight: 1.2,
          color: CRUNCH.ink,
          overflow: "hidden",
          whiteSpace: "nowrap",
          textOverflow: "ellipsis",
        },
        m.players[seat].name,
      ),
      x ? h("div", { flexShrink: 0, fontSize: size.font, fontWeight: 800, lineHeight: 1.2, color: CRUNCH.ink }, short(score)) : [],
    ),
    h(
      "div",
      { height: size.bar, borderRadius: size.bar / 2, background: CRUNCH.track },
      share > 0
        ? h("div", { width: `${share * 100}%`, minWidth: size.bar, height: size.bar, borderRadius: size.bar / 2, background: color })
        : [],
    ),
  );
}

export const crunch = {
  key: "crunch",
  paths: ["/crunch"],
  page: {
    title: "Crunch",
    description:
      "An idle game with a deadline. Same hours for everyone each sprint: hire, ship, and spend minutes on ops against whoever's ahead.",
  },
  card: {
    word: "CRUNCH",
    states: ["green", "green", "yellow", "green", "hit", "gray"],
    tileSize: 118,
    blurb: "An idle game with a deadline. Hire, ship, and sabotage whoever's ahead.",
    blurbWidth: 900,
  },
  modeTitles: { "crunch:classic": "Crunch" },
  text(m, { names, title }) {
    if (m.status === "waiting") return { title: `${names[0]} wants a game of Crunch`, status: seatsSoFar(m) };
    const x = m.crunch;
    if (m.status === "finished") {
      const total = x && m.result.reason === "sprints" ? ` ${short(leaders(x).top)} lines in ${x.sprints} sprints.` : "";
      if (m.result.draw) return { title, status: `Everyone tied.${total}` };
      return { title, status: `${m.result.winner ?? "Someone"} won ${m.result.how || ""}`.trim() + `.${total}` };
    }
    if (!x) return { title, status: "Sprint planning." };
    return { title, status: `Sprint ${x.sprint} of ${x.sprints}.${leadText(x, names)}${waitText(x, names)}` };
  },
  version: (m) => {
    const x = m.crunch;
    return x ? `${x.sprint}:${x.over}:${x.score.join(",")}:${x.done.map(Number).join("")}:${x.out.map(Number).join("")}:${x.ops}` : "";
  },
  seatScore: (m, i) => {
    const x = m.crunch;
    if (!x || m.status === "waiting") return [];
    return scoreText(x.out[i] ? "out" : `${short(x.score[i])} lines`);
  },
  board(m, { side }) {
    const x = m.crunch;
    const n = Math.max(1, m.players.length);
    const pad = 28;
    const head = 56;
    const gap = n > 6 ? 9 : n > 4 ? 14 : n > 3 ? 22 : 34;
    const rowHeight = clamp(Math.floor((side - pad * 2 - head - gap * n) / n), 34, 110);
    const font = clamp(Math.round(rowHeight * 0.46), 17, 30);
    const inner = clamp(Math.round(rowHeight * 0.1), 3, 10);
    const size = { font, inner, bar: clamp(rowHeight - Math.ceil(font * 1.2) - inner, 9, 40) };
    const order = x ? ranked(x) : m.players.map((_, i) => i);
    const top = x ? Math.max(0, ...x.score) : 0;
    return h(
      "div",
      {
        width: side,
        height: side,
        flexShrink: 0,
        flexDirection: "column",
        gap,
        padding: pad,
        borderRadius: 18,
        background: CRUNCH.board,
        boxShadow: BOARD_SHADOW,
      },
      header(m, x),
      h("div", { flex: 1, flexDirection: "column", justifyContent: "center", gap }, ...order.map((seat) => row(m, x, seat, top, size))),
    );
  },
};
