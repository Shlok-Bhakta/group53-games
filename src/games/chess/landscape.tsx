import type { ReactNode } from "react";

export { usePhoneLandscape } from "@/components/game/landscape";

export function BesideTheBoard({ finished, children }: { finished: boolean; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      {children}
      {finished && (
        <div
          data-panel-fade
          aria-hidden
          className="pointer-events-none sticky bottom-0 h-6 shrink-0 bg-linear-to-t from-background from-30% to-transparent"
        />
      )}
    </div>
  );
}
