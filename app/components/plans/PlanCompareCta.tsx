"use client";

import Link from "next/link";
import { useAuth } from "@/lib/useAuth";
import { funnel } from "@/lib/funnel";
import { trackEvent } from "@/lib/analytics";

const RANK: Record<string, number> = { basic: 1, plus: 2, premium: 3, elite: 4 };

/*
 * One button per plan. A visitor starts that plan (/join, the existing
 * purchase path with its first visit); a member sees their own plan marked
 * and Upgrade or Downgrade, which opens the plan change in My Account (price
 * and effective date are shown there before anything changes).
 */
export default function PlanCompareCta({ plan, name }: { plan: string; name: string }) {
  const { user } = useAuth();
  const homes = (user?.addresses || []) as Array<{ _id?: string; hasActiveSubscription?: boolean; plan?: string }>;
  const memberHome = homes.find((h) => h.hasActiveSubscription && h.plan);
  if (memberHome?.plan) {
    const current = String(memberHome.plan).toLowerCase();
    if (current === plan) {
      return (
        <span className="pc-cta pc-cta--current" data-plan-cta="current">
          Your plan
        </span>
      );
    }
    const up = (RANK[plan] || 0) > (RANK[current] || 0);
    return (
      <Link className="pc-cta pc-cta--secondary" href={`/account?tab=plan&change=${plan}`} data-plan-cta={up ? "upgrade" : "downgrade"}>
        {up ? "Upgrade" : "Downgrade"}
      </Link>
    );
  }
  return (
    <Link
      className="pc-cta"
      href={`/join?plan=${plan}`}
      data-action="choose-plan"
      data-plan={plan}
      onClick={() => {
        // The funnel's "Chose a plan" (the billing cycle is chosen on /join).
        funnel("plan_selected", { plan });
        trackEvent("plan_selected", { plan, flow: "plan_compare" });
      }}
    >
      Choose {name}
    </Link>
  );
}
