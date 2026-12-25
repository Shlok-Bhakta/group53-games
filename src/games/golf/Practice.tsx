import { FlagPennantIcon, GlobeHemisphereWestIcon } from "@phosphor-icons/react";
import { ListRow } from "@/components/ListRow";
import { Section } from "@/components/parts";
import { golfPath } from "./paths";

export function GolfPractice({ deep }: { deep: boolean }) {
  return (
    <Section title="Practice">
      <ListRow
        to={`${golfPath(deep)}/practice`}
        leading={<FlagPennantIcon size={24} weight="fill" className="text-primary" />}
        title="Practice holes"
        detail="Bumper Plains and Cold Start, eighteen holes"
      />
      <ListRow
        to={`${golfPath(deep)}/world`}
        leading={<GlobeHemisphereWestIcon size={24} weight="fill" className="text-primary" />}
        title="Driftwood Bay"
        detail="The open world, with whoever's in it"
      />
    </Section>
  );
}
