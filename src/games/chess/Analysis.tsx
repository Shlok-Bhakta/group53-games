import { useState } from "react";
import { Chess } from "chess.js";
import { ArrowsDownUpIcon, TreeStructureIcon } from "@phosphor-icons/react";
import { GAMES } from "../../../convex/modes";
import type { Side } from "../../../convex/chess/plan";
import { NavBar, useGoBack } from "@/components/AppHeader";
import { ListRow } from "@/components/ListRow";
import { Section } from "@/components/parts";
import { GameChrome } from "@/components/game/GameFrame";
import { PlanBoard } from "./PlanBoard";
import { useKeptPlan } from "./usePlan";

export const ANALYSIS_PATH = `${GAMES.chess.path}/analysis`;
const TITLE = "Analysis board";
const START = new Chess().fen();

export function AnalysisLink() {
  return (
    <Section title="On your own">
      <ListRow to={ANALYSIS_PATH} leading={<TreeStructureIcon size={24} weight="bold" className="text-primary" />} title={TITLE} />
    </Section>
  );
}

export function AnalysisScreen() {
  const planning = useKeptPlan();
  const [bottom, setBottom] = useState<Side>("w");
  const goBack = useGoBack(GAMES.chess.path);
  return (
    <div className="group/match flex min-h-[calc(100svh-var(--safe-bottom)-16px)] flex-col">
      <NavBar title={TITLE} back={GAMES.chess.path} className="phone-landscape:hidden" />
      <GameChrome title={TITLE} onBack={goBack}>
        <PlanBoard
          fen={START}
          planning={planning}
          bottom={bottom}
          me={null}
          exit={{
            label: "Flip",
            icon: <ArrowsDownUpIcon weight="bold" />,
            onClick: () => setBottom(bottom === "w" ? "b" : "w"),
          }}
        />
      </GameChrome>
    </div>
  );
}
