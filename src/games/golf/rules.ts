import type { ModeKey, Settings } from "../../../convex/modes";

const hours = (m: number) => (m === 60 ? "an hour" : m === 1440 ? "a day" : `${m / 60} hours`);
const COURSE = ["holes generated from the seed", "Bumper Plains, made by hand", "Cold Start, made by hand on ice"];

export function golfRules(mode: ModeKey, s: Settings): string[] {
  const live = mode === "golf:live";
  const marathon = mode === "golf:marathon";
  const hits = s.collide !== 0;
  return [
    marathon
      ? `2 to 8 players, ${s.holes ?? 6} rooms in a row, generated from the seed. Fewest strokes over the lot wins.`
      : `2 to 8 players, ${s.holes ?? 9} holes on ${COURSE[s.course ?? 0]}. Fewest strokes over the round wins.`,
    ...(marathon
      ? [
          "When everyone's in, the wall by the cup opens. The next hole starts right where the last one ended: play through the gap into the next room and find its cup.",
        ]
      : []),
    "Drag back from anywhere and let go to putt: the further you pull, the harder you hit. Water and the void cost a stroke and put you back where you hit from.",
    "Chevrons on the ground point downhill. A ball rolls back down a slope it can't climb, and one going fast over the top takes off, sometimes clean over the wall.",
    "Some holes have wind, shown by the arrow under the top bar. It nudges a rolling ball a little and shoves one in the air a lot more.",
    live
      ? `Everyone plays the hole at once. You've ${s.holeTime ?? 3} minutes: whoever's still out when the clock runs out picks up and takes par plus four.`
      : "One shot at a time. Whoever's farthest from the cup goes next, like real golf; on the tee, whoever did best on the last hole goes first.",
    `Take par plus four and you pick up. Your ball's done once it's in; watch everyone else finish.`,
    s.boxes === 0
      ? "No item boxes this game."
      : `Roll through a box for an item. You hold three, and ${live ? "they" : "whatever you hold"} come with you to the next hole. Use them before your shot${live ? "" : " on your turn"}; the menu says what each one does. Three or more strokes behind the leader, your boxes lean toward the ones that hit other players.`,
    hits
      ? `Balls knock into each other, and a hard hit steals an item. Getting knocked never costs you a stroke, but knocked off the course you drop where you went out, not where you were.${s.mark !== 0 ? " Balls sitting close to the cup are marked, so nobody can knock them away (items still can)." : ""}`
      : "Balls roll straight through each other this game. Items still reach other players.",
    ...(live
      ? []
      : [
          s.shotTime
            ? `We ping you when it's your shot. Leave it ${hours(s.shotTime)} and your caddie has a go for you (never better than a putt for the cup); three in a row and they keep at it till you open the game again.`
            : "We ping you when it's your shot, and it waits for you, however long you take.",
        ]),
  ];
}
