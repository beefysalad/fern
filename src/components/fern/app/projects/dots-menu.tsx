"use client";

import { useState, type KeyboardEvent, type ReactNode } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Icon } from "../../icon";
import "./dots-menu.css";

const focusNext = (e: KeyboardEvent<HTMLElement>) => {
  const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
  if (!step) return;
  e.preventDefault();
  const items = [...e.currentTarget.querySelectorAll<HTMLElement>("a,button:not([disabled])")];
  items.at((items.indexOf(document.activeElement as HTMLElement) + step) % items.length)?.focus();
};

/** Three dots, or another `trigger`, and what they open. Pressing anything in it closes it. */
export function DotsMenu({ label, title = label, trigger = <Icon n="dots" />, align = "end", className = "dm-dots", open, onOpen, children }: {
  /** Needed when what is pressed has no words of its own. */ label?: string; title?: string; trigger?: ReactNode; align?: "start" | "end";
  className?: string; /** For one that is also opened by a key. */ open?: boolean; onOpen?: (open: boolean) => void; children: ReactNode;
}) {
  const [own, setOwn] = useState(false);
  const show = onOpen ?? setOwn;
  return (
    <Popover open={open ?? own} onOpenChange={(next) => show(next)}>
      <PopoverTrigger type="button" className={className} aria-label={label} title={title}>{trigger}</PopoverTrigger>
      <PopoverContent align={align} className="tk-menu gap-0 p-1" onClick={() => show(false)} onKeyDown={focusNext}>{children}</PopoverContent>
    </Popover>
  );
}
