import { useEffect, useEffectEvent, useRef, useState, type RefObject } from "react";
import { toast } from "sonner";
import { useReducedMotion } from "motion/react";
import type { Course, World } from "../../../convex/golf/engine";
import { canDrawGl } from "@/lib/gl";
import type { GolfScene } from "./scene3d";
import { newRig } from "./view3d";

export function use3D(gl: RefObject<HTMLCanvasElement | null>, course: Course, world: World, wanted: boolean) {
  const [view, setView] = useState<"flat" | "building" | "deep">(() => (wanted && canDrawGl() ? "building" : "flat"));
  const rigRef = useRef(newRig());
  rigRef.current.building = view === "building";
  rigRef.current.on = view === "deep";
  const sceneRef = useRef<GolfScene | null>(null);
  const still = useReducedMotion();

  const build = useEffectEvent(async () => {
    const { GolfScene } = await import("./scene3d");
    if (!gl.current) return;
    sceneRef.current ??= new GolfScene(gl.current, course, world, still ? 0 : 1);
    await sceneRef.current.ready;
  });
  const building = view === "building";
  useEffect(() => {
    if (!building) return;
    let left = false;
    build().then(
      () => left || setView("deep"),
      () => {
        if (left) return;
        setView("flat");
        toast.error("This phone couldn't draw the hole in 3D.");
      },
    );
    return () => {
      left = true;
    };
  }, [building]);
  useEffect(
    () => () => {
      sceneRef.current?.dispose();
      sceneRef.current = null;
    },
    [],
  );
  return { view, rigRef, sceneRef };
}
