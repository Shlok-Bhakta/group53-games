import type { BrowserContext, Page } from "@playwright/test";

type Server = { matches: Record<string, { status: string; turn?: string; waitingOn?: string[] }>; me: string | null };
type Box = { left: number; top: number; right: number; bottom: number };
type Words = { text: string; el: Element; box: Box; shown: Box; size: number };
type Eyes = ReturnType<typeof makeEyes>;
type Rule = { says: string; forMs: number; broken: (eyes: Eyes) => string[] };

export const RULES = {
  "no-junk": {
    says: "the screen never shows undefined, NaN or [object Object]",
    forMs: 0,
    broken: (eyes) =>
      eyes
        .textNodes()
        .filter((n) => /\b(undefined|NaN|Invalid Date)\b|\[object \w+\]/.test(n.data) && eyes.visible(n.parentElement!))
        .map((n) => `"${n.data.trim().slice(0, 60)}"`),
  },
  "no-crash": {
    says: "nothing crashes",
    forMs: 0,
    broken: (eyes) =>
      eyes
        .textNodes()
        .filter((n) => /hit a bug|server hiccuped/i.test(n.data) && eyes.visible(n.parentElement!))
        .map((n) => `"${n.data.trim().slice(0, 60)}"`),
  },
  "loading-ends": {
    says: "anything loading or busy finishes",
    forMs: 10_000,
    broken: (eyes) =>
      eyes
        .all("[aria-busy=true], [data-slot=skeleton]")
        .filter((el) => !/being made|building the course/i.test(eyes.named(el.closest("[aria-busy=true]") ?? el)))
        .map(eyes.named),
  },
  "never-blank": {
    says: "a screen is never blank",
    forMs: 5_000,
    broken: (eyes) => (eyes.words().length > 0 || eyes.all("canvas, iframe, svg, img").length > 0 ? [] : ["nothing is on it"]),
  },
  "closing-ends": {
    says: "a closing sheet goes away and the page takes taps again",
    forMs: 2_500,
    broken: (eyes) => {
      const open = eyes.all("[role=dialog][data-state=open], [role=alertdialog][data-state=open]");
      const closing = eyes.all("[role=dialog][data-state=closed], [role=alertdialog][data-state=closed]").map(eyes.named);
      const locked = open.length === 0 && getComputedStyle(document.body).pointerEvents === "none";
      return [...closing, ...(locked ? ["the page ignores taps with nothing open"] : [])];
    },
  },
  "text-apart": {
    says: "text is never drawn over other text",
    forMs: 700,
    broken: (eyes) => {
      const words = eyes.words();
      const found: string[] = [];
      for (const [i, a] of words.entries())
        for (const b of words.slice(i + 1)) {
          const width = Math.min(a.shown.right, b.shown.right) - Math.max(a.shown.left, b.shown.left);
          const height = Math.min(a.shown.bottom, b.shown.bottom) - Math.max(a.shown.top, b.shown.top);
          if (a.el !== b.el && width > 3 && height > 3 && !eyes.backdropBetween(a.el, b.el)) found.push(`"${a.text}" over "${b.text}"`);
        }
      return found;
    },
  },
  "text-uncovered": {
    says: "nothing sits on top of text",
    forMs: 700,
    broken: (eyes) =>
      eyes.words().flatMap((w) => {
        const over = eyes.coverOf(w, 0.2) ?? eyes.coverOf(w) ?? eyes.coverOf(w, 0.8);
        return over ? [`"${w.text}" is under ${eyes.named(over)}`] : [];
      }),
  },
  "text-whole": {
    says: "text is never sliced by its box",
    forMs: 700,
    broken: (eyes) =>
      eyes.words().flatMap((w) => {
        const shown = eyes.unscrolled(w);
        if (!shown) return [];
        const height = (shown.bottom - shown.top) / (w.box.bottom - w.box.top);
        return height < 0.75 ? [`"${w.text}" shows ${Math.round(height * 100)}% of its height`] : [];
      }),
  },
  "rows-whole": {
    says: "a row or button is never cut off by a box that can't scroll",
    forMs: 700,
    broken: (eyes) =>
      eyes.all("li, button, a[href]").flatMap((el) => {
        const box = el.getBoundingClientRect();
        const shown = eyes.unscrolled({ el, box });
        const cut = shown ? Math.round(box.height - (shown.bottom - shown.top)) : 0;
        return cut > 6 ? [`${eyes.named(el)} loses ${cut}px of its height`] : [];
      }),
  },
  "names-readable": {
    says: "shortened text keeps at least three letters",
    forMs: 700,
    broken: (eyes) =>
      eyes.all(".truncate").flatMap((el) => {
        if (!(el instanceof HTMLElement) || el.scrollWidth <= el.clientWidth + 1) return [];
        const style = getComputedStyle(el);
        if (style.textOverflow !== "ellipsis" || style.overflowX === "visible") return [];
        const text = (el.textContent ?? "").trim();
        const fits = Math.floor((text.length * el.clientWidth) / el.scrollWidth) - 1;
        return text.length > 3 && fits < 3 ? [`"${text.slice(0, 40)}" shows about ${Math.max(0, fits)} letters`] : [];
      }),
  },
  "buttons-uncovered": {
    says: "every button can be tapped in its middle",
    forMs: 1_500,
    broken: (eyes) => {
      const top = eyes.all("[role=dialog][data-state=open], [role=alertdialog][data-state=open]").at(-1);
      return eyes.all("button:not([disabled]), a[href], [role=switch], [role=radio]").flatMap((el) => {
        if (top && !top.contains(el)) return [];
        const over = eyes.coverOf({ el, box: el.getBoundingClientRect() });
        return over && !el.contains(over) ? [`${eyes.named(el)} is under ${eyes.named(over)}`] : [];
      });
    },
  },
  "no-sideways-scroll": {
    says: "the page never scrolls sideways",
    forMs: 700,
    broken: () => {
      const root = document.documentElement;
      return root.scrollWidth > root.clientWidth + 1 ? [`${root.scrollWidth}px wide in ${root.clientWidth}px`] : [];
    },
  },
  "board-steady": {
    says: "the board never moves while you play",
    forMs: 500,
    broken: (eyes) => eyes.movedBoards(),
  },
  "taps-answer": {
    says: "tapping a button changes something",
    forMs: 1_500,
    broken: (eyes) => eyes.unanswered(),
  },
  "ending-shows": {
    says: "a finished game shows its result",
    forMs: 20_000,
    broken: (eyes) => {
      const match = eyes.match();
      if (match?.status !== "finished") return [];
      return document.querySelector('section[aria-label="Result"]') ? [] : ["the game is over and no result shows"];
    },
  },
  "turn-honest": {
    says: "the screen never says it's your move when it isn't",
    forMs: 5_000,
    broken: (eyes) => {
      const match = eyes.match();
      const me = eyes.me();
      if (!match || !me || (match.status === "active" && (match.turn === me || match.waitingOn?.includes(me)))) return [];
      return eyes
        .words()
        .filter((w) => /^your (move|turn)\b/i.test(w.text))
        .map((w) => `"${w.text}" while the game is ${match.status === "active" ? "waiting on someone else" : match.status}`);
    },
  },
} satisfies Record<string, Rule>;

export type RuleName = keyof typeof RULES;

function makeEyes() {
  const server = () => (window as unknown as { __server: Server }).__server;
  const match = () => server().matches[location.pathname.split("/")[2] ?? ""];
  const OPAQUE = 0.5;
  const NUDGE_PX = 4;
  const SETTLE_MS = 600;
  const PIECE = ".playing-card, [class*=playing-card-], [data-card], .stile, [role=img]";
  const BOARD = ".ll-board, [data-board], [role=grid]";
  let seen = new WeakMap<Element, boolean>();
  let wordsNow: Words[] | null = null;
  const pending = new Set<Element>();

  const visible = (el: Element) => {
    const known = seen.get(el);
    if (known !== undefined) return known;
    const r = el.getBoundingClientRect();
    const answer =
      el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
      r.width > 0 &&
      r.height > 0 &&
      !el.closest("[inert], [aria-hidden=true], .sr-only");
    seen.set(el, answer);
    return answer;
  };
  const named = (el: Element) => {
    const label = el.getAttribute("aria-label") ?? (el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 40);
    return `<${el.tagName.toLowerCase()} class="${String(el.getAttribute("class") ?? "").slice(0, 60)}"> "${label}"`;
  };
  const all = (selector: string) => [...document.querySelectorAll(selector)].filter(visible);
  const textNodes = () => {
    const found: Text[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) if ((n as Text).data.trim()) found.push(n as Text);
    return found;
  };
  const scrolls = (style: CSSStyleDeclaration) => /auto|scroll/.test(`${style.overflowX} ${style.overflowY}`);
  const shownPart = (el: Element, box: Box, through = (_: CSSStyleDeclaration) => false): Box | null => {
    const shown = { left: box.left, top: box.top, right: box.right, bottom: box.bottom };
    for (let a: Element | null = el; a && a !== document.body; a = a.parentElement) {
      const style = getComputedStyle(a);
      if (style.position === "fixed" && a !== el) break;
      if ((style.overflowX === "visible" && style.overflowY === "visible") || through(style)) continue;
      const r = a.getBoundingClientRect();
      if (style.overflowX !== "visible") [shown.left, shown.right] = [Math.max(shown.left, r.left), Math.min(shown.right, r.right)];
      if (style.overflowY !== "visible") [shown.top, shown.bottom] = [Math.max(shown.top, r.top), Math.min(shown.bottom, r.bottom)];
    }
    return shown.right - shown.left > 1 && shown.bottom - shown.top > 1 ? shown : null;
  };
  const words = () => {
    if (wordsNow) return wordsNow;
    wordsNow = [];
    for (const node of textNodes()) {
      const el = node.parentElement!;
      if (!visible(el)) continue;
      const size = parseFloat(getComputedStyle(el).fontSize);
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const r of range.getClientRects()) {
        const middle = (r.top + r.bottom) / 2;
        const half = Math.min(r.height / 2, size * 0.36);
        const box = { left: r.left, right: r.right, top: middle - half, bottom: middle + half };
        if (box.bottom < 0 || box.top > innerHeight || box.right < 0 || box.left > innerWidth) continue;
        const shown = shownPart(el, box);
        if (shown) wordsNow.push({ text: node.data.trim().replace(/\s+/g, " ").slice(0, 40), el, box, shown, size });
      }
    }
    return wordsNow;
  };
  const alphaOf = (color: string) => {
    if (color === "transparent") return 0;
    const slash = /\/\s*([\d.]+)(%?)\s*\)/.exec(color);
    if (slash) return Number(slash[1]) / (slash[2] ? 100 : 1);
    const rgba = /rgba\([^)]*,\s*([\d.]+)\)/.exec(color);
    return rgba ? Number(rgba[1]) : 1;
  };
  const opaque = (el: Element) => {
    const style = getComputedStyle(el);
    return (
      alphaOf(style.backgroundColor) > OPAQUE ||
      style.backgroundImage !== "none" ||
      style.backdropFilter !== "none" ||
      /^(img|canvas|video|iframe)$/i.test(el.tagName)
    );
  };
  const shared = (a: Element, b: Element) => {
    let e: Element | null = a;
    while (e && !e.contains(b)) e = e.parentElement;
    return e;
  };
  const backdropBetween = (a: Element, b: Element) => {
    const top = shared(a, b);
    for (const from of [a, b]) for (let e: Element | null = from; e && e !== top; e = e.parentElement) if (opaque(e)) return true;
    return !!a.closest(PIECE) && !!b.closest(PIECE);
  };
  const pinned = (el: Element, until: Element | null) => {
    for (let e: Element | null = el; e && e !== until; e = e.parentElement)
      if (/fixed|sticky/.test(getComputedStyle(e).position) || scrolls(getComputedStyle(e))) return true;
    return false;
  };
  const coverOf = ({ el, box }: { el: Element; box: Box }, across = 0.5) => {
    const x = box.left + (box.right - box.left) * across;
    const y = (box.top + box.bottom) / 2;
    if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return null;
    if (!shownPart(el, { left: x - 1, right: x + 1, top: y - 1, bottom: y + 1 })) return null;
    if (el.closest(BOARD) || getComputedStyle(el).pointerEvents === "none") return null;
    const hit = document.elementFromPoint(x, y);
    if (!hit || hit.closest(".bg-scrim") || hit.contains(el) || (hit.closest(PIECE) && el.closest(PIECE))) return null;
    const top = shared(hit, el);
    if (pinned(hit, top) || pinned(el, top)) return null;
    for (let e: Element | null = hit; e && e !== top; e = e.parentElement) if (opaque(e)) return hit;
    return null;
  };

  let changes = 1;
  let answers = 0;
  const isAnswer = ({ type, target, attributeName }: MutationRecord) => {
    const el = target instanceof Element ? target : target.parentElement;
    if (type === "attributes" && (/^(style|class)$/.test(attributeName!) || el === document.documentElement)) return false;
    return !el?.closest(".fixed.pointer-events-none[aria-hidden=true]");
  };
  const changed = (what: MutationRecord[] | Event) => {
    changes++;
    if (Array.isArray(what) && what.some(isAnswer)) answers++;
  };
  const drawn = () =>
    all("canvas").some((el) => {
      const r = el.getBoundingClientRect();
      return r.width * r.height > (innerWidth * innerHeight) / 3;
    });
  const sounds = () => (window as unknown as { __sfx: unknown[] }).__sfx.length;
  new MutationObserver(changed).observe(document, { childList: true, subtree: true, attributes: true, characterData: true });
  for (const event of ["scroll", "resize", "transitionend", "animationend", "load"])
    window.addEventListener(event, changed, { capture: true, passive: true });
  const now = () => ({ answers: answers + sounds(), href: location.href });
  let pressed = now;
  document.addEventListener(
    "pointerdown",
    () => {
      const before = now();
      pressed = () => before;
    },
    true,
  );
  document.addEventListener(
    "click",
    (e) => {
      const el = (e.target as Element).closest("button, [role=switch], [role=radio]");
      if (!el || drawn() || el.matches("[aria-checked=true], [aria-pressed=true], [data-state=on], [aria-disabled=true]")) return;
      const before = pressed();
      pressed = now;
      pending.add(el);
      changes++;
      const answered = setInterval(() => {
        if (now().answers === before.answers && now().href === before.href) return;
        pending.delete(el);
        changes++;
        clearInterval(answered);
      }, 50);
    },
    true,
  );

  const sliding = (el: Element) => {
    for (let e: Element | null = el; e; e = e.parentElement) {
      const { transform, translate } = getComputedStyle(e);
      const moved = new DOMMatrix(transform === "none" ? undefined : transform);
      if (moved.m41 !== 0 || moved.m42 !== 0 || translate !== "none") return true;
    }
    return false;
  };
  const rests = new Map<string, { at: number[]; since: number }>();
  const movedBoards = () => {
    if (match()?.status !== "active") return [];
    return all("[role=grid], [role=group][aria-label=Board]").flatMap((el) => {
      if (sliding(el)) return [];
      const r = el.getBoundingClientRect();
      const safeTop = getComputedStyle(document.documentElement).getPropertyValue("--safe-top");
      const key = [location.pathname, innerWidth, safeTop, el.getAttribute("aria-label") ?? el.tagName].join();
      const at = [r.left, r.top + scrollY, r.width, r.height].map(Math.round);
      const rest = rests.get(key);
      const moved = !!rest && at.some((n, i) => Math.abs(n - rest.at[i]) > NUDGE_PX);
      if (!rest || (moved && performance.now() - rest.since < SETTLE_MS)) rests.set(key, { at, since: performance.now() });
      else if (moved) return [`the board went from ${rest.at.join()} to ${at.join()}`];
      return [];
    });
  };

  return {
    refresh() {
      seen = new WeakMap();
      wordsNow = null;
    },
    changes: () => changes,
    visible,
    named,
    all,
    textNodes,
    words,
    unscrolled: ({ el, box }: { el: Element; box: Box }) => (el.closest(BOARD) ? null : shownPart(el, box, scrolls)),
    backdropBetween,
    coverOf,
    movedBoards,
    unanswered: () => [...pending].filter((el) => el.isConnected).map(named),
    match,
    me: () => server().me,
  };
}

type Found = { rule: RuleName; what: string; path: string };
type WatchWindow = { __brokenRule: (found: Found) => Promise<void> };

function watch(rules: [RuleName, number, Rule["broken"]][], eyes: Eyes) {
  const since = new Map<string, number>();
  const told = new Set<string>();
  const tell = (window as unknown as WatchWindow).__brokenRule;
  let seenAt = 0;
  let seenPath = "";
  let now: { rule: RuleName; what: string; forMs: number }[] = [];
  const look = () => {
    const started = performance.now();
    if (document.body && !document.hidden && location.protocol.startsWith("http")) {
      const path = location.pathname;
      if (seenAt !== eyes.changes() || seenPath !== path) {
        seenAt = eyes.changes();
        seenPath = path;
        eyes.refresh();
        now = rules.flatMap(([rule, forMs, broken]) => {
          try {
            return broken(eyes).map((what) => ({ rule, what, forMs }));
          } catch (error) {
            return [{ rule, what: `the rule itself failed: ${String(error)}`, forMs: 0 }];
          }
        });
      }
      const keys = new Set<string>();
      for (const { rule, what, forMs } of now) {
        const key = `${rule}\n${what}\n${path}`;
        keys.add(key);
        if (!since.has(key)) since.set(key, started);
        if (started - since.get(key)! < forMs || told.has(key)) continue;
        told.add(key);
        tell({ rule, what, path }).catch(() => {});
      }
      for (const key of since.keys()) if (!keys.has(key)) since.delete(key);
    }
    setTimeout(look, Math.max(250, (performance.now() - started) * 15));
  };
  look();
}

const found = new Map<BrowserContext, (Found & { shot: Promise<Buffer | null> })[]>();
const SHOTS_PER_PHONE = 2;
const SHOT_MS = 2_000;
const excused = new Map<BrowserContext, Set<RuleName>>();

export function excuse(page: Page, ...rules: RuleName[]) {
  const context = page.context();
  excused.set(context, new Set([...(excused.get(context) ?? []), ...rules]));
}

export const seenOn = (page: Page) => (found.get(page.context()) ?? []).map(({ rule }) => rule);

export async function watchRules(context: BrowserContext) {
  if (found.has(context)) return;
  const here: (Found & { shot: Promise<Buffer | null> })[] = [];
  found.set(context, here);
  await context.exposeBinding("__brokenRule", ({ page }, report: Found) => {
    const shot = here.length < SHOTS_PER_PHONE ? page.screenshot({ timeout: SHOT_MS }).catch(() => null) : Promise.resolve(null);
    here.push({ ...report, shot });
  });
  const rules = Object.entries(RULES).map(([name, rule]) => `[${JSON.stringify(name)}, ${rule.forMs}, ${rule.broken.toString()}]`);
  await context.addInitScript(`if (window === window.top) (${watch.toString()})([${rules.join(",")}], (${makeEyes.toString()})());`);
}

export async function brokenRules(save: (name: string, shot: Buffer) => void) {
  const all = new Map<string, Buffer | null>();
  for (const [context, here] of found)
    for (const { rule, what, path, shot } of here)
      if (!excused.get(context)?.has(rule)) {
        const line = `${RULES[rule].says} (${rule}): ${what} on ${path.replace(/[a-z0-9]{30,}/, ":id")}`;
        all.set(line, all.get(line) ?? (await shot));
      }
  found.clear();
  excused.clear();
  return [...all].map(([line, shot], i) => {
    const name = `rule-${i + 1}-${/\(([\w-]+)\)/.exec(line)![1]}.png`;
    if (!shot) return line;
    save(name, shot);
    return `${line} [${name}]`;
  });
}
