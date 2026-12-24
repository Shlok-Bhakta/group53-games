import { NavBar } from "@/components/AppHeader";
import { Group } from "@/components/parts";
import { Skeleton } from "@/components/ui/skeleton";
import { display, INDEX } from "../../../convex/stonks/market";
import { useBook } from "./book";

export const S = {
  heroTop: "h-6",
  heroPrice: "h-10",
  heroLine: "h-6",
  chart: 200,
  segmented: "h-[52px]",
  row: "h-16",
  mover: "h-9",
  range: "h-[68px]",
  stat: "h-12",
  crew: "h-14",
  search: "h-11",
  crewChart: 190,
} as const;

export const PINNED_DOCK =
  "sticky pin-bottom bleed-x flex gap-2.5 px-page pt-5 pb-[calc(var(--safe-bottom)+12px)] mb-[calc(-1*(var(--safe-bottom)+16px))]";

export const MONEY_CARD = "rounded-lg bg-card px-4 py-3";

export const CHART_CARD = "flex flex-col gap-3 rounded-lg bg-card px-4 py-3";

export const CREW_CHART = "px-4 py-3";

export const BOARD_NAV_BAR = "grid-cols-[92px_minmax(0,1fr)_92px]";

export const WIDE_NAV_BAR = "phone-landscape:mx-0";

export const STOCK_COLUMNS = "flex flex-col gap-6 phone-landscape:grid phone-landscape:grid-cols-2 phone-landscape:items-start";

const BLANK_LINE = "\u00a0";
const MOVERS = 6;
const STATS = 6;

function SectionHead({ wide = "w-24" }: { wide?: string }) {
  return (
    <div className="flex h-[34px] items-start px-1">
      <Skeleton className={`h-6 ${wide}`} />
    </div>
  );
}

function HeroSkeleton({ extended }: { extended?: boolean }) {
  return (
    <div>
      <div className={`flex ${S.heroTop} items-center justify-between`}>
        <Skeleton className="h-4 w-28" />
        <Skeleton className="h-3.5 w-32" />
      </div>
      <div className={`flex ${S.heroPrice} items-center`}>
        <Skeleton className="h-9 w-48" />
      </div>
      <div className={`flex ${S.heroLine} items-center`}>
        <Skeleton className="h-4 w-40" />
      </div>
      {extended && <div className={S.heroLine} />}
    </div>
  );
}

function ChartSkeleton() {
  return (
    <div className="relative w-full" style={{ height: S.chart }} aria-hidden>
      <div className="absolute inset-x-0 top-[38%] border-t border-dotted border-muted-foreground/30" />
      <Skeleton className="absolute inset-x-0 bottom-0 h-[55%] rounded-sm opacity-60" />
    </div>
  );
}

function RowSkeleton() {
  return (
    <div className={`flex ${S.row} items-center gap-3 px-4`}>
      <Skeleton className="h-3.5 w-4 shrink-0" />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <Skeleton className="h-4 w-14" />
        <Skeleton className="h-3 w-28" />
      </div>
      <Skeleton className="h-[30px] w-16 shrink-0 opacity-60" />
      <div className="flex w-[92px] shrink-0 flex-col items-end gap-1.5">
        <Skeleton className="h-4 w-16" />
        <Skeleton className="h-3 w-12" />
      </div>
    </div>
  );
}

export function BoardSkeleton({ title, subtitle, back }: { title: string; subtitle?: string; back: string }) {
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <NavBar title={title} subtitle={subtitle} back={back} className={BOARD_NAV_BAR} />
      <Skeleton className={`${S.search} w-full rounded-md`} />
      <div data-slot="card" className={MONEY_CARD}>
        <HeroSkeleton extended />
      </div>
      <section>
        <SectionHead wide="w-16" />
        <Group>
          <div className={CREW_CHART} aria-hidden>
            <Skeleton className="w-full rounded-sm opacity-60" style={{ height: S.crewChart }} />
          </div>
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i}>
              <div className={`flex ${S.crew} items-center gap-3 px-4`}>
                <Skeleton className="size-9 shrink-0 rounded-full" />
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="h-3 w-16" />
                </div>
                <Skeleton className="h-4 w-20 shrink-0" />
              </div>
            </div>
          ))}
        </Group>
      </section>
      <section data-slot="card" className={CHART_CARD}>
        <HeroSkeleton />
        <ChartSkeleton />
        <Skeleton className={`${S.segmented} w-full rounded-md`} />
      </section>
      <Group>
        {[0, 1].map((i) => (
          <div key={i} className={`${S.range} px-4 py-3`}>
            <Skeleton className="h-full w-full" />
          </div>
        ))}
      </Group>
      <section>
        <SectionHead wide="w-36" />
        <Group>
          {Array.from({ length: MOVERS }, (_, i) => (
            <div key={i}>
              <div className={`flex ${S.mover} items-center px-4`}>
                <Skeleton className="h-3.5 w-full" />
              </div>
            </div>
          ))}
        </Group>
      </section>
      <section>
        <SectionHead />
        <Group>
          {Array.from({ length: 20 }, (_, i) => (
            <div key={i}>
              <RowSkeleton />
            </div>
          ))}
        </Group>
      </section>
    </div>
  );
}

function StatsSkeleton() {
  return (
    <section>
      <SectionHead wide="w-16" />
      <Group>
        {[0, 1].map((i) => (
          <div key={`r${i}`} className={`${S.range} px-4 py-3`}>
            <Skeleton className="h-full w-full" />
          </div>
        ))}
        {Array.from({ length: STATS }, (_, i) => (
          <div key={i} className={`flex ${S.stat} items-center justify-between px-4`}>
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-4 w-20" />
          </div>
        ))}
      </Group>
    </section>
  );
}

export function StockSkeleton({ symbol }: { symbol: string }) {
  const { home } = useBook();
  return (
    <div data-wide className="flex flex-col gap-6" aria-busy="true">
      <NavBar title={display(symbol)} subtitle={BLANK_LINE} back={home} className={WIDE_NAV_BAR} />
      <div className={STOCK_COLUMNS}>
        <section data-slot="card" className={CHART_CARD}>
          <HeroSkeleton extended={symbol !== INDEX} />
          <ChartSkeleton />
          <Skeleton className={`${S.segmented} w-full rounded-md`} />
        </section>
        <StatsSkeleton />
      </div>
      <div className={`${PINNED_DOCK} bg-background`}>
        <Skeleton className="h-14 flex-1 rounded-lg" />
        <Skeleton className="h-14 flex-1 rounded-lg" />
      </div>
    </div>
  );
}

export function PlayerSkeleton() {
  const { home } = useBook();
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <NavBar title="" subtitle={BLANK_LINE} back={home} />
      <div className="flex gap-4">
        <Skeleton className="aspect-[3/4] w-[132px] shrink-0 rounded-lg" />
        <div className="flex min-w-0 flex-1 flex-col justify-center gap-3">
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-4 w-1/2" />
        </div>
      </div>
      <ChartSkeleton />
      <Skeleton className="mx-auto size-[220px] rounded-full opacity-60" />
      <section>
        <SectionHead wide="w-28" />
        <Group>
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i}>
              <RowSkeleton />
            </div>
          ))}
        </Group>
      </section>
    </div>
  );
}
