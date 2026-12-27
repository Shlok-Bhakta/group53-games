import { useMemo, useRef } from "react";
import type { Chess } from "chess.js";
import { fromName, type BoardPiece, type Sq } from "./Board";

function useStableKeys(board: ReturnType<Chess["board"]>) {
  const prev = useRef<Map<string, { key: number; color: string; type: string }>>(new Map());
  const next = useRef(0);
  return useMemo(() => {
    const now = new Map<string, { color: string; type: string }>();
    for (const row of board) for (const p of row) if (p) now.set(p.square, { color: p.color, type: p.type });
    const keyed = new Map<string, { key: number; color: string; type: string }>();
    const vanished = [...prev.current.entries()].filter(([sq, p]) => {
      const n = now.get(sq);
      if (n && n.color === p.color && n.type === p.type) {
        keyed.set(sq, p);
        return false;
      }
      return true;
    });
    for (const [sq, p] of now) {
      if (keyed.has(sq)) continue;
      const i = vanished.findIndex(([, v]) => v.color === p.color && v.type === p.type);
      const j = i >= 0 ? i : vanished.findIndex(([, v]) => v.color === p.color && v.type === "p");
      const key = j >= 0 ? vanished.splice(j, 1)[0][1].key : next.current++;
      keyed.set(sq, { key, ...p });
    }
    prev.current = keyed;
    return keyed;
  }, [board]);
}

export function usePieces(chess: Chess): BoardPiece[] {
  const board = useMemo(() => chess.board(), [chess]);
  return [...useStableKeys(board).entries()].map(([sq, p]) => {
    const [x, y] = fromName(sq);
    return { key: p.key, color: p.color, kind: p.type.toUpperCase() as BoardPiece["kind"], x, y };
  });
}

export function checkedKing(chess: Chess): Sq | null {
  if (!chess.inCheck()) return null;
  const [square] = chess.findPiece({ type: "k", color: chess.turn() });
  return square ? fromName(square) : null;
}
