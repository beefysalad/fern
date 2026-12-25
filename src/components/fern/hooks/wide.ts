import { useSyncExternalStore } from "react";

/** The computer layout: the sidebar is there. Below it, fern.css switches to the phone layout. */
export const WIDE = "(min-width: 901px)";

const subscribe = (changed: () => void) => {
  const mq = matchMedia(WIDE);
  mq.addEventListener("change", changed);
  return () => mq.removeEventListener("change", changed);
};

/** Whether Fern shows its computer layout right now. Follows the window as it is resized. */
export const useWide = () => useSyncExternalStore(subscribe, () => matchMedia(WIDE).matches, () => true);
