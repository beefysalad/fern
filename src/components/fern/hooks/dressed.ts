"use client";

import { useEffect, useState } from "react";
import { USUAL_LOOK, type HomeLook } from "@/lib/fern/home-look";
import { dress } from "../app/virtual-home/look";

type Sheet = HTMLImageElement | HTMLCanvasElement;

/** The drawn sheet for a look, null until it is ready. If the parts can't be loaded, it is the usual one. */
export function useDressed(look: HomeLook | null): { sheet: Sheet | null; failed: boolean } {
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [failed, setFailed] = useState(false);
  const wanted = look && JSON.stringify(look);
  useEffect(() => {
    if (!wanted) return;
    let current = true;
    void dress(JSON.parse(wanted) as HomeLook).catch(() => dress(USUAL_LOOK)).then((s) => { if (current) setSheet(s); }, () => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [wanted]);
  return { sheet, failed: failed && !sheet };
}
