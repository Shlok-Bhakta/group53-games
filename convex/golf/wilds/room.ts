import type { Course } from "../engine";
import { mix, randOf } from "../field";
import { BIOMES, MIXED } from "../biomes";
import { WILD_BIOMES } from "./biomes";
import type { Plan } from "./compose";
import { makeWild } from "./make";

export const FINALE = 99;
const SMALL: Plan[] = ["trail", "islands", "warp", "spiral"];
const DRAFTS = { small: { tries: 8, enough: 2, batches: 2 }, mega: { tries: 4, enough: 1, batches: 8 } };

function dealt<T>(all: readonly T[], seed: number, n: number): T {
  const { R } = randOf(mix(seed, Math.floor(n / all.length), all.length));
  const deck = [...all];
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(R(0, i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck[n % all.length];
}

export type RoomOpts = { seed: number; biome: number; slot: number };
export function layoutOf({ seed, biome, slot }: RoomOpts): { biome: string; plan: Plan } {
  const finale = slot === FINALE;
  const at = finale ? BIOMES.length - 1 : slot;
  return {
    biome: biome === MIXED ? dealt(BIOMES, seed, at).key : BIOMES[biome - 1].key,
    plan: finale ? "mega" : dealt(SMALL, seed, slot),
  };
}

const FINALE_NAME = 17;
export function nameOf(opts: RoomOpts): string {
  const [first, second] = WILD_BIOMES.find((b) => b.key === layoutOf(opts).biome)!.names;
  const n = opts.slot === FINALE ? FINALE_NAME : opts.slot;
  const { R } = randOf(mix(opts.seed, 5));
  const from = Math.floor(R(0, first.length)),
    shift = Math.floor(R(0, second.length));
  return `${first[(from + n) % first.length]} ${second[(shift + n + Math.floor(n / first.length)) % second.length]}`;
}

export function wildRoom(opts: RoomOpts): Course {
  const { biome, plan } = layoutOf(opts);
  const { tries, enough, batches } = plan === "mega" ? DRAFTS.mega : DRAFTS.small;
  for (let k = 0; ; k++) {
    const made = makeWild(mix(opts.seed, opts.slot, k), biome, k < batches ? plan : SMALL[k % SMALL.length], tries, enough);
    if (made) return { ...made.course, name: nameOf(opts), line: made.legs.map(({ kind, from, to }) => ({ kind, from, to })) };
  }
}
