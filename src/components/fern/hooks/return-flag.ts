"use client";

import { useEffect } from "react";
import { useFern } from "../store";

/** Says how connecting went when another service sends the person back, and takes that out of the address. */
export function useReturnFlag(name: string, said: Record<string, string>) {
  const { toast } = useFern();
  useEffect(() => {
    const url = new URL(window.location.href);
    const flag = url.searchParams.get(name);
    if (!flag) return;
    url.searchParams.delete(name);
    window.history.replaceState(null, "", url.pathname + url.search);
    if (Object.hasOwn(said, flag)) toast(said[flag]);
  }, [toast, name, said]);
}
