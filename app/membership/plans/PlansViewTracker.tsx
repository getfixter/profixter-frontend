"use client";

import { useEffect } from "react";
import { trackStep } from "@/lib/meta";

/* The membership path's server-side step, once per page view (as before the redesign). */
export default function PlansViewTracker() {
  useEffect(() => {
    trackStep("plans_view");
  }, []);
  return null;
}
