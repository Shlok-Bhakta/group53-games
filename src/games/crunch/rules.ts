import { settingsOf, type ModeKey, type Settings } from "../../../convex/modes";
import {
  COFFEE,
  MAX_OPS,
  MAX_WALLS,
  NIGHT_MIN,
  OPS,
  OP_KEYS,
  PERKS_OFFERED,
  REWRITE_MIN,
  RUST_PER_SPRINT,
  SPRINT_MIN,
} from "../../../convex/crunch/engine";

export function crunchRules(mode: ModeKey, raw: Settings): string[] {
  const s = settingsOf(mode, raw);
  const time = s.sprintTime
    ? `Each sprint stays open for ${s.sprintTime === 24 ? "a day" : `${s.sprintTime} hours`}. Miss it and the intern ships it for you, badly.`
    : "";
  return [
    `${s.sprints} sprints. Whoever has written the most lines at the end wins. Spending lines never lowers your score.`,
    `Every sprint gives everyone the same ${SPRINT_MIN / 60} hours. Nothing happens while you're away: you burn your hours when you open the game, as fast as you like, so nobody gets ahead by checking in more.`,
    "Lines buy hires and upgrades, which write more lines. Tap something you can't afford yet and the clock runs until you can.",
    `You get ${COFFEE} coffees a sprint. Each tap of the key drinks one for a burst of lines.`,
    `Each sprint you pick one of ${PERKS_OFFERED} perks, the same ${PERKS_OFFERED} for everyone.`,
    `Once a game you can rewrite it in Rust: ${REWRITE_MIN / 60} hours of nothing, then everything writes more for good. It grows ${Math.round(RUST_PER_SPRINT * 100)}% for every sprint you wait.`,
    `An All-Nighter buys ${NIGHT_MIN} more minutes with lines, and costs double each time in a sprint.`,
    ...(s.ops
      ? [
          `From sprint 2 you can spend minutes on ${MAX_OPS === 1 ? "one op" : `${MAX_OPS} ops`} a sprint, plus up to ${MAX_WALLS} firewalls. Ops are cheap against someone well ahead of you and very expensive against someone level or behind.`,
          "Nobody sees anyone's ops, or what anyone did this sprint, until the sprint closes. Then everything lands at once.",
          ...OP_KEYS.map((k) => `${OPS[k].name}: ${OPS[k].text}`),
        ]
      : []),
    `The sprint closes when the last of you ships.${time ? ` ${time}` : ""}`,
  ];
}
