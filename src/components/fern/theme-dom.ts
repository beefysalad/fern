export function curTheme(): "light" | "dark" {
  const d = document.documentElement.dataset.theme;
  return d === "dark" || d === "light" ? d : matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/**
 * Applies a theme and remembers it. Where View Transitions are supported it is revealed as a
 * circle growing from `origin` (the click point); otherwise, or with reduced motion, it swaps instantly.
 */
export function setTheme(t: "light" | "dark", origin?: { x: number; y: number }) {
  const root = document.documentElement;
  const flip = () => {
    root.dataset.theme = t;
    try {
      localStorage.setItem("db-theme", t);
    } catch {}
  };
  if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches || t === curTheme()) {
    flip();
    return;
  }
  const x = origin?.x ?? innerWidth / 2;
  const y = origin?.y ?? 30;
  const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const vt = document.startViewTransition(flip);
  vt.finished.catch(() => {});
  vt.updateCallbackDone.catch(() => {});
  vt.ready
    .then(() =>
      root.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
        { duration: 700, easing: "cubic-bezier(.22,1,.36,1)", pseudoElement: "::view-transition-new(root)" },
      ),
    )
    .catch(() => {});
}

export const originOf = (e: { clientX: number; clientY: number; currentTarget: HTMLElement }) => {
  const r = e.currentTarget.getBoundingClientRect();
  return { x: e.clientX || r.left + r.width / 2, y: e.clientY || r.top + r.height / 2 };
};
