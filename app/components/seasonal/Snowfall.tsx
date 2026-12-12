"use client";

/*
 * Subtle winter snowfall (2026-12): the site's only seasonal decoration.
 *
 * One mount in the root layout, so the same overlay stays put while a
 * customer moves between pages (the layout never remounts on a client
 * navigation) instead of restarting on every page.
 *
 * Decoration only, and built so it can never get in the way:
 *  - pointer-events: none and aria-hidden, so taps, clicks, scrolling, text
 *    entry, the calendar and checkout all go straight through it and screen
 *    readers never see it;
 *  - it sits BELOW the header, bottom bars, chat, popups and dialogs
 *    (z-index 20, see snowfall.css), so no button label or tap area ever has a
 *    flake drawn over it, and nothing settles or builds up anywhere;
 *  - a handful of flakes (8 on a phone, 14 on a larger screen), animated with
 *    CSS transforms only, which the compositor runs off the main thread: no
 *    JavaScript per frame, no canvas, no images;
 *  - nothing at all with the reduced-motion preference, or with Save-Data on;
 *  - customer pages only: never /admin or the /event kiosk (lib/surface.ts).
 *
 * The end date is SNOW_LAST_DAY_EXCLUSIVE in lib/seasonal.ts (March 20, 2027,
 * New York time). It is checked on load, every 15 minutes, and whenever the
 * tab comes back, so a page left open overnight switches off on its own.
 */

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { isSnowSeason } from "@/lib/seasonal";
import { surfaceFor } from "@/lib/surface";
import "./snowfall.css";

const PHONE_FLAKES = 8;
const WIDE_FLAKES = 14;
const RECHECK_MS = 15 * 60 * 1000;

type Flake = {
  left: number; // % of the viewport width
  size: number; // px
  opacity: number;
  fall: number; // seconds per trip down the screen
  delay: number; // negative: already part-way down on first paint
  sway: number; // px either side
  swayTime: number; // seconds per sway
};

/* Fixed, evenly spread values (no Math.random), so every page and every visit looks the same. */
function makeFlakes(count: number): Flake[] {
  return Array.from({ length: count }, (_, i) => {
    const t = (i * 0.618034) % 1; // golden-ratio spread across the width
    const u = ((i * 7 + 3) % 11) / 10; // a second, unrelated 0..1 sequence
    return {
      left: 3 + t * 94,
      size: 3 + u * 3,
      opacity: 0.35 + (1 - u) * 0.35,
      fall: 16 + u * 10,
      delay: -((i * 2.9) % 24),
      sway: 10 + t * 14,
      swayTime: 3.5 + u * 2.5,
    };
  });
}

function allowed(): boolean {
  if (typeof window === "undefined") return false;
  if (!isSnowSeason()) return false;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return false;
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  if (conn?.saveData) return false;
  return true;
}

export default function Snowfall() {
  const pathname = usePathname() || "/";
  const [on, setOn] = useState(false);
  const [count, setCount] = useState(PHONE_FLAKES);

  useEffect(() => {
    const check = () => setOn(allowed());
    const sizeUp = () =>
      setCount(window.matchMedia("(min-width: 640px)").matches ? WIDE_FLAKES : PHONE_FLAKES);
    check();
    sizeUp();

    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const wide = window.matchMedia("(min-width: 640px)");
    motion.addEventListener?.("change", check);
    wide.addEventListener?.("change", sizeUp);
    const timer = window.setInterval(check, RECHECK_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") check();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      motion.removeEventListener?.("change", check);
      wide.removeEventListener?.("change", sizeUp);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  if (!on || surfaceFor(pathname) !== "site") return null;

  return (
    <div className="pf-snow" aria-hidden="true" data-snow="on">
      {makeFlakes(count).map((f, i) => (
        <span
          key={i}
          className="pf-snow__col"
          style={{
            left: `${f.left}%`,
            animationDuration: `${f.fall}s`,
            animationDelay: `${f.delay}s`,
          }}
        >
          <span
            className="pf-snow__flake"
            style={
              {
                width: f.size,
                height: f.size,
                opacity: f.opacity,
                animationDuration: `${f.swayTime}s`,
                animationDelay: `${f.delay}s`,
                "--pf-sway": `${f.sway}px`,
              } as React.CSSProperties
            }
          />
        </span>
      ))}
    </div>
  );
}
