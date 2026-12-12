"use client";

import { useEffect } from "react";
import { trackStep } from "@/lib/meta";
import { funnel } from "@/lib/funnel";

/*
 * The membership path's server-side step, once per page view (as before the
 * redesign), and the funnel's "Saw the plans" milestone: on this page the plan
 * cards are the first thing on screen (once per session, lib/funnel).
 */
export default function PlansViewTracker() {
  useEffect(() => {
    trackStep("plans_view");
    funnel("plans_shown");
  }, []);
  return null;
}
