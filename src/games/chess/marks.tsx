import { useState, type PointerEvent as ReactPointerEvent } from "react";
import type { Mark, MarkColor } from "../../../convex/chess/plan";
import { fromName, squareName } from "./Board";
import { pointToScreen, type View } from "./geometry";
import { PLAN_MARKS } from "./palette";

const HEAD = 0.45;

export function Arrow({ from, to, color, view }: { from: string; to: string; color: string; view: View }) {
  const [fx, fy] = view.toScreen(...fromName(from));
  const [tx, ty] = view.toScreen(...fromName(to));
  const dx = tx - fx;
  const dy = ty - fy;
  const len = Math.sqrt(dx * dx + dy * dy);
  const ex = tx + 0.5 - (dx / len) * HEAD;
  const ey = ty + 0.5 - (dy / len) * HEAD;
  return (
    <>
      <line x1={fx + 0.5} y1={fy + 0.5} x2={ex} y2={ey} stroke={color} strokeWidth={0.2} strokeLinecap="round" />
      <polygon
        points={`${tx + 0.5},${ty + 0.5} ${ex - (dy / len) * 0.3},${ey + (dx / len) * 0.3} ${ex + (dy / len) * 0.3},${ey - (dx / len) * 0.3}`}
        fill={color}
      />
    </>
  );
}

export function Marks({ marks, view }: { marks: Mark[] | undefined; view: View }) {
  if (!marks?.length) return null;
  return (
    <svg
      viewBox="0 0 8 8"
      className="pointer-events-none absolute inset-0 z-20 size-full opacity-80"
      data-marks={marks.length}
      aria-hidden="true"
    >
      {marks.map((m) => {
        if (m.to) return <Arrow key={`${m.from}${m.to}`} from={m.from} to={m.to} color={PLAN_MARKS[m.color]} view={view} />;
        const [c, r] = view.toScreen(...fromName(m.from));
        return <circle key={m.from} cx={c + 0.5} cy={r + 0.5} r={0.44} fill="none" stroke={PLAN_MARKS[m.color]} strokeWidth={0.1} />;
      })}
    </svg>
  );
}

export function DrawLayer({ view, color, onDraw }: { view: View; color: MarkColor; onDraw: (mark: Mark) => void }) {
  const [drawing, setDrawing] = useState<Mark | null>(null);
  const squareAt = (e: ReactPointerEvent) => {
    const at = pointToScreen(e.currentTarget as HTMLElement, view.n, e.clientX, e.clientY);
    return at && squareName(view.fromScreen(Math.floor(at[0]), Math.floor(at[1])));
  };
  return (
    <div
      data-draw-layer
      className="absolute inset-0 z-30 touch-none"
      onPointerDown={(e) => {
        const from = squareAt(e);
        if (!from) return;
        e.currentTarget.setPointerCapture?.(e.pointerId);
        setDrawing({ from, color });
      }}
      onPointerMove={(e) => {
        const to = drawing && squareAt(e);
        if (to) setDrawing({ from: drawing.from, color, ...(to !== drawing.from && { to }) });
      }}
      onPointerUp={() => {
        if (drawing) onDraw(drawing);
        setDrawing(null);
      }}
      onPointerCancel={() => setDrawing(null)}
    >
      <Marks marks={drawing ? [drawing] : []} view={view} />
    </div>
  );
}
