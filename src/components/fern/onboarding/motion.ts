import type { Variants } from "framer-motion";

/** Same easing as the landing page reveals. */
export const EASE = [0.2, 0.7, 0.2, 1] as const;

/** Step slide: 28px along the direction of travel plus a fade. Opacity only when motion is reduced. */
export function stepVariants(reduced: boolean): Variants {
  const dx = (dir: 1 | -1) => (reduced ? 0 : 28 * dir);
  return {
    initial: (dir: 1 | -1) => ({ opacity: 0, x: dx(dir) }),
    animate: { opacity: 1, x: 0, transition: { duration: 0.5, ease: EASE } },
    exit: (dir: 1 | -1) => ({ opacity: 0, x: -dx(dir), transition: { duration: 0.22, ease: EASE } }),
  };
}
