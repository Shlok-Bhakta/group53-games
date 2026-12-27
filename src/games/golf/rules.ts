import type { ModeKey, Settings } from "../../../convex/modes";
import { isGolf3D, isLiveGolf } from "../../../convex/golf/modes";
import { BIOMES, MIXED } from "../../../convex/golf/biomes";

const hours = (m: number) => (m === 60 ? "an hour" : m === 1440 ? "a day" : `${m / 60} hours`);
const COURSE = ["generated holes", "holes of Bumper Plains, made by hand", "holes of Cold Start, made by hand on ice"];

type BiomeKey = (typeof BIOMES)[number]["key"];
const TWIST: Record<BiomeKey, string> = {
  hills: "Hills: roll gently into a sheep and you hitch a ride on it until your next shot.",
  forest:
    "Forest: Bigfoot runs toward a hard shot and blows up whoever he reaches, except the player who called him. Putt softly near him.",
  ice: "Ice: powder grows your ball into a snowball that's harder to knock about, until it hits something and bursts.",
  desert: "Desert: hit a powder keg hard and its fuse lights. Be somewhere else when it goes.",
  volcano: "Volcano: every few shots the dark stone floods with lava. The count is under the top bar.",
  swamp: "Swamp: slime halves how far your next shot carries. Touch another ball to pass it on.",
  city: "City: cars flatten you, and rolling onto a road flips the traffic light, so they crawl or speed up for whoever's next.",
  orbit: "Orbit: past the edge you float for a moment before you fall, long enough to reach something close by.",
  arcade: "Arcade: hit a bumper and it's yours. You roll straight through it; everyone else gets kicked harder.",
  server: "Server room: your ball leaves a glowing trace, and everybody else rolls fast along it.",
};
const LIMIT = "You pick up at a limit of strokes that grows with par: 10 on a par 5, 18 on a par 10.";

export function golfRules(mode: ModeKey, s: Settings): string[] {
  const live = isLiveGolf(mode);
  const marathon = mode.endsWith(":marathon");
  const hits = s.collide !== 0;
  const generated = marathon || (s.course ?? 0) === 0;
  const biome = s.biome ?? MIXED;
  const twists = generated ? BIOMES.filter((_, i) => biome === MIXED || biome === i + 1).map((b) => TWIST[b.key]) : [];
  return [
    marathon
      ? `2 to 8 players, ${s.holes ?? 3} generated rooms in a row. Fewest strokes over the lot wins.`
      : `2 to 8 players, ${s.holes ?? 3} ${COURSE[s.course ?? 0]}. Fewest strokes over the round wins.`,
    ...(marathon
      ? [
          "When everyone's in, the wall by the cup opens. The next hole starts right where the last one ended: play through the gap into the next room and find its cup.",
        ]
      : []),
    "Drag back from anywhere and let go to putt: the further you pull, the harder you hit.",
    "Go out (water, the void, over the wall) or get blown up and you're back at your last checkpoint, or the tee if you haven't lit one. Roll near a checkpoint flag to light it; you always go back to the last one you lit. Out on your own shot costs a stroke.",
    "Blown up or knocked out by someone else? You get a stroke back, and nobody can touch you until you light your next flag: your ball has a ring round it and the others roll straight through.",
    ...(generated
      ? [
          "Stuck? Drop puts you back at your checkpoint for a stroke.",
          "Platforms carry whatever's on them, and portals set you down just past the other end, however fast you went in. A sign with an item on it marks a shortcut for that item, and a box near it always has one.",
          "Fog hides part of some holes. It clears round a ball, so somebody has to go in first: whoever does gets an item for it. Explosions blow a lot of it away.",
          ...(s.mega !== 0
            ? [
                `The last ${marathon ? "room" : "hole"} is a mega map: several times the size, with items that reach further${live ? " and twice the time on the clock" : ""}.`,
              ]
            : []),
          ...twists,
        ]
      : []),
    "Your shot from the tee rolls straight through other balls, so starting in the back of the pack never boxes you in. Nothing can blow you up inside the dashed ring round the cup.",
    "Chevrons on the ground point downhill. A ball rolls back down a slope it can't climb, and one going fast over the top takes off, sometimes clean over the wall.",
    "Drag with two fingers to look further along the hole, with one while it isn't your shot. The view stays where you put it until you shoot or tap the ball button.",
    ...(isGolf3D(mode)
      ? [
          "Tap the binoculars and drag to look around before you putt; tap Putt and the view stays where you left it. Twisting two fingers turns it at any time. The camera never turns by itself; the red arrow points at the hole.",
        ]
      : []),
    "The arrow under the top bar shows the wind when somebody uses a Gust. It nudges a rolling ball a little and shoves one in the air a lot more.",
    live
      ? `Everyone plays the hole at once. You've ${s.holeTime ?? 3} minutes: whoever's still out when the clock runs out picks up on the most strokes the hole allows.`
      : "One shot at a time. Whoever's farthest from the cup goes next, like real golf; on the tee, whoever did best on the last hole goes first.",
    `${generated ? LIMIT : "Take par plus four and you pick up."} Your ball's done once it's in; watch everyone else finish.`,
    s.boxes === 0
      ? "No item boxes this game."
      : `Roll through a box for an item. You hold three, and ${live ? "they" : "whatever you hold"} come with you to the next hole. Use them before your shot${live ? "" : " on your turn"}; the menu says what each one does. Three or more strokes behind the leader, your boxes lean toward the ones that hit other players.`,
    hits
      ? `Balls knock into each other, and a hard hit steals an item. Hit someone at full speed and their ball blows up: they go back to their checkpoint with their items, and you barely slow down.${s.mark !== 0 ? " Balls sitting close to the cup are marked, so other balls roll straight through them." : ""}`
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
