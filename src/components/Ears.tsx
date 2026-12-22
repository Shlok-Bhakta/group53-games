import type { CSSProperties } from "react";
import { earLayers, type EarLayer } from "../../convex/ears";

const percent = (share: number) => `${share * 100}%`;

const placed = ({ box, pivot }: EarLayer): CSSProperties => ({
  left: percent(box.left),
  top: percent(box.top),
  width: percent(box.width),
  height: percent(box.height),
  transformOrigin: `${percent(pivot.x)} ${percent(pivot.y)}`,
});

export function Ears({ runner, drooped = false, lively = false }: { runner?: string; drooped?: boolean; lively?: boolean }) {
  return earLayers(runner).map((layer) => (
    <span
      key={layer.side}
      className="ear"
      data-ear={layer.side}
      data-drooped={drooped}
      data-lively={lively && !drooped}
      style={placed(layer)}
      dangerouslySetInnerHTML={{ __html: layer.svg }}
      aria-hidden="true"
    />
  ));
}
