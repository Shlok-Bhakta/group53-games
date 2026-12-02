import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { act, type Action, type CrunchState, type Desk } from "../../../convex/crunch/engine";
import { errorText } from "@/lib/errors";

type Queued = { sprint: number; seq: number; a: Action };

const FLUSH_MS = 250;
const STALE = "That changed while you were looking. Try again.";
const MOST_AT_ONCE = 100;

function merged(last: Action, next: Action): Action | null {
  if (last.t === "run" && next.t === "run") return { t: "run", min: last.min + next.min };
  if (last.t === "tap" && next.t === "tap") return { t: "tap", n: last.n + next.n };
  if (last.t === "buy" && next.t === "buy" && last.gen === next.gen && last.n + next.n <= MOST_AT_ONCE)
    return { t: "buy", gen: last.gen, n: last.n + next.n };
  return null;
}

function fold(state: CrunchState, server: Desk, seat: number, queue: Queued[]) {
  let desk = server;
  for (const q of queue) {
    try {
      desk = act(state, desk, seat, q.a);
    } catch {
      break;
    }
  }
  return desk;
}

const overtaken = (queue: Queued[], sprint: number, sentTo: number, seq: number) =>
  queue.some((q) => q.sprint === sprint && q.seq >= sentTo && q.seq < seq);

const liveOf = (queue: Queued[], server: Desk, sprint: number) => queue.filter((q) => q.sprint === sprint && q.seq >= server.seq);

export function useDesk(id: Id<"matches">, state: CrunchState, seat: number, server: Desk | null) {
  const [queue, setQueue] = useState<Queued[]>([]);
  const [flights, setFlights] = useState(0);
  const queueRef = useRef(queue);
  const serverRef = useRef(server);
  const stateRef = useRef(state);
  const sent = useRef(0);
  const flying = useRef(false);
  const gone = useRef(false);
  const send = useMutation(api.crunch.act);
  serverRef.current = server;
  stateRef.current = state;

  const desk = useMemo(
    () => (server ? fold(state, server, seat, liveOf(queue, server, state.sprint)) : null),
    [server, queue, state, seat],
  );
  const unsent = server ? liveOf(queue, server, state.sprint).length : 0;

  const drop = useCallback((why: string) => {
    toast.error(why, { id: "crunch" });
    queueRef.current = [];
    sent.current = 0;
    setQueue([]);
  }, []);

  const run = useCallback(
    (actions: Action[]): string | null => {
      const base = serverRef.current;
      const s = stateRef.current;
      if (!base) return "One second.";
      if (overtaken(queueRef.current, s.sprint, sent.current, base.seq)) {
        drop(STALE);
        return STALE;
      }
      let next = liveOf(queueRef.current, base, s.sprint);
      let desk0 = fold(s, base, seat, next);
      for (const a of actions) {
        try {
          const after = act(s, desk0, seat, a);
          const last = next.at(-1);
          const joined = actions.length === 1 && last && last.seq >= sent.current ? merged(last.a, a) : null;
          next = joined && last ? [...next.slice(0, -1), { ...last, a: joined }] : [...next, { sprint: s.sprint, seq: desk0.seq, a }];
          desk0 = joined ? fold(s, base, seat, next) : after;
        } catch (e) {
          return (e as Error).message;
        }
      }
      queueRef.current = next;
      setQueue(next);
      return null;
    },
    [seat, drop],
  );

  const flushFrom = useRef((_acked: number) => {});
  const flush = useCallback(
    (acked = 0) => {
      const base = serverRef.current;
      const s = stateRef.current;
      if (!base || flying.current) return;
      const at = Math.max(base.seq, acked);
      if (overtaken(queueRef.current, s.sprint, sent.current, at)) return drop(STALE);
      const todo = queueRef.current.filter((q) => q.sprint === s.sprint && q.seq >= at && q.seq >= sent.current);
      if (!todo.length || todo[0].seq !== at) return;
      flying.current = true;
      sent.current = todo[todo.length - 1].seq + 1;
      send({ id, sprint: s.sprint, seq: at, actions: todo.map((q) => q.a) })
        .then(
          () => true,
          (err) => {
            drop(errorText(err));
            return false;
          },
        )
        .then((landed) => {
          flying.current = false;
          setFlights((n) => n + 1);
          if (landed && gone.current) flushFrom.current(sent.current);
        });
    },
    [id, send, drop],
  );
  flushFrom.current = flush;

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!server) return;
    if (overtaken(queue, state.sprint, sent.current, server.seq)) return drop(STALE);
    const todo = liveOf(queue, server, state.sprint).filter((q) => q.seq >= sent.current);
    if (!todo.length) return;
    if (todo.some((q) => q.a.t === "ship")) {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      flush();
      return;
    }
    if (timer.current) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      flush();
    }, FLUSH_MS);
  }, [queue, server, state.sprint, flights, flush, drop]);

  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      if (timer.current) clearTimeout(timer.current);
      flush();
    };
  }, [flush]);

  return { desk, run, unsent };
}
