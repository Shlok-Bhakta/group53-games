import { GAMES } from "../../../convex/modes";
import { usePlayingIn } from "@/presence";

export const golfPath = (deep: boolean) => (deep ? GAMES.golf3d.path : GAMES.golf.path);

export function usePlayingInEither(under: string) {
  const flat = usePlayingIn(golfPath(false) + under);
  const deep = usePlayingIn(golfPath(true) + under);
  return [...flat, ...deep];
}
