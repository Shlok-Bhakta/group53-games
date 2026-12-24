import { useEffect } from "react";
import { useConvex } from "convex/react";
import { ChartLineUpIcon } from "@phosphor-icons/react";
import { ListRow } from "@/components/ListRow";
import { Section } from "@/components/parts";
import { MARKET } from "./book";
import { prefetchStonks } from "./load";

export function PracticeCard() {
  const convex = useConvex();
  useEffect(() => prefetchStonks(convex), [convex]);
  return (
    <Section title="Practice">
      <ListRow
        to={MARKET}
        leading={<ChartLineUpIcon size={24} weight="fill" className="text-primary" />}
        title="Practice market"
        detail="$10,000 each, no deadline"
      />
    </Section>
  );
}
