import { useEffect, useEffectEvent, useRef, useState, type RefObject } from "react";
import { toast } from "sonner";
import { useReducedMotion } from "motion/react";
import type { Course, World } from "../../../convex/golf/engine";
import { canDrawGl } from "@/lib/gl";
import type { GolfScene } from "./scene3d";
import { newRig } from "./view3d";

const KEPT = "golf-3d";
const remembered = () => {
  try {
    return localStorage.getItem(KEPT) !== "0";
  } catch {
    return true;
  }
};
const remember = (on: boolean) => {
  try {
    localStorage.setItem(KEPT, on ? "1" : "0");
  } catch {
    return;
  }
};

export function use3D(gl: RefObject<HTMLCanvasElement | null>, course: Course, world: World, wanted: boolean) {
  const [can] = useState(() => wanted && canDrawGl());
  const [on, setOn] = useState(() => can && remembered());
  const [built, setBuilt] = useState(false);
  const rigRef = useRef(newRig());
  const sceneRef = useRef<GolfScene | null>(null);
  const still = useReducedMotion();
  const live = on && built;

  const build = useEffectEvent(async () => {
    const { GolfScene } = await import("./scene3d");
    if (!gl.current) return;
    sceneRef.current ??= new GolfScene(gl.current, course, world, still ? 0 : 1);
    await sceneRef.current.ready;
  });
  useEffect(() => {
    if (!on || built) return;
    let left = false;
    build().then(
      () => left || setBuilt(true),
      () => {
        if (left) return;
        setOn(false);
        toast.error("This phone couldn't draw the hole in 3D.");
      },
    );
    return () => {
      left = true;
    };
  }, [on, built]);
  useEffect(() => {
    rigRef.current.on = live;
  }, [live]);
  useEffect(
    () => () => {
      sceneRef.current?.dispose();
      sceneRef.current = null;
    },
    [],
  );
  const toggle = () => {
    remember(!on);
    setOn(!on);
  };
  return { can, on, live, loading: on && !built, rigRef, sceneRef, toggle };
}
