"use client";

import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

type Tag = "div" | "h1" | "h2" | "p" | "ul";

/**
 * Scroll-reveal wrapper. Below-the-fold elements start hidden (`rv-pending`) and fade up when
 * they enter the viewport; with `always` (About page) every element starts hidden.
 */
export function Rv({
  as = "div",
  className = "",
  style,
  always = false,
  children,
}: {
  as?: Tag;
  className?: string;
  style?: CSSProperties;
  always?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  const [pending, setPending] = useState(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (always || el.getBoundingClientRect().top > innerHeight) setPending(true);
    const io = new IntersectionObserver(
      (es) =>
        es.forEach((en) => {
          if (en.isIntersecting) {
            setPending(false);
            io.disconnect();
          }
        }),
      { threshold: 0.15 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [always]);

  const Comp = as as "div";
  return (
    <Comp ref={ref as React.RefObject<HTMLDivElement>} className={`${className} rv${pending ? " rv-pending" : ""}`.trim()} style={style}>
      {children}
    </Comp>
  );
}
