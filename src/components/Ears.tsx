import type { CSSProperties } from "react";
import { earLayers, type EarLayer } from "../../convex/ears";

const percent = (share: number) => `${share * 100}%`;

const placed = ({ side, box, pivot }: EarLayer, apart: number): CSSProperties => ({
  left: percent(box.left + (side === "left" ? apart : -apart)),
  top: percent(box.top),
  width: percent(box.width),
  height: percent(box.height),
  transformOrigin: `${percent(pivot.x)} ${percent(pivot.y)}`,
});

export function Ears({
  kind,
  drooped = false,
  lively = false,
  apart = 0,
}: {
  kind?: string;
  drooped?: boolean;
  lively?: boolean;
  apart?: number;
}) {
  return earLayers(kind).map((layer) => (
    <span
      key={layer.side}
      className="ear"
      data-ear={layer.side}
      data-drooped={drooped}
      data-lively={lively && !drooped}
      style={placed(layer, apart)}
      dangerouslySetInnerHTML={{ __html: layer.svg }}
      aria-hidden="true"
    />
  ));
}
