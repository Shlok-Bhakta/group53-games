import { useState } from "react";

export type MenuPart = "scores" | "more" | "footer";
export type MenuSlots = Record<MenuPart, HTMLElement | null>;
export type MenuSlotRefs = Record<MenuPart, (el: HTMLElement | null) => void>;

export function useMenuSlots(): [MenuSlots, MenuSlotRefs] {
  const [slots, setSlots] = useState<MenuSlots>({ scores: null, more: null, footer: null });
  const [refs] = useState(() => {
    const into = (part: MenuPart) => (el: HTMLElement | null) => setSlots((was) => (was[part] === el ? was : { ...was, [part]: el }));
    return { scores: into("scores"), more: into("more"), footer: into("footer") };
  });
  return [slots, refs];
}
