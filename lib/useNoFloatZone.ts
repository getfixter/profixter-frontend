"use client";

import { useEffect, useState } from "react";

/**
 * True while any element marked `data-no-float` is on screen (2026-12-12).
 *
 * The floating Call and chat buttons sit in the bottom corners of every
 * customer page. Content that must never be covered (the plan comparison,
 * where every cell is information) marks itself `data-no-float`, and both
 * buttons step aside while any of it is visible. Pass the pathname so a
 * client-side navigation looks again.
 */
export function useNoFloatZone(key?: string | null): boolean {
  const [inZone, setInZone] = useState(false);
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    let io: IntersectionObserver | null = null;
    const seen = new Map<Element, boolean>();
    const attach = () => {
      io?.disconnect();
      seen.clear();
      const els = document.querySelectorAll("[data-no-float]");
      if (!els.length) {
        setInZone(false);
        return;
      }
      io = new IntersectionObserver((entries) => {
        for (const e of entries) seen.set(e.target, e.isIntersecting);
        setInZone([...seen.values()].some(Boolean));
      });
      els.forEach((el) => io?.observe(el));
    };
    attach();
    // A page reached by client navigation may render a moment after this runs.
    const later = window.setTimeout(attach, 500);
    return () => {
      io?.disconnect();
      window.clearTimeout(later);
    };
  }, [key]);
  return inZone;
}
