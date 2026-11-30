"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { CATALOG, TERMS, money, type Cycle } from "@/lib/membership-catalog";
import { funnel } from "@/lib/funnel";
import { trackEvent } from "@/lib/analytics";

/**
 * The four plans, with prices, on the homepage (server-rendered with monthly
 * prices; the toggle switches every card to annual billing).
 *
 * Measurement (lib/funnel):
 *  - plans_shown: once a plan card is actually on screen (60% of a card in
 *    view), not merely rendered below the fold;
 *  - plan_selected: the Choose button, with the plan and billing cycle.
 * The Choose button is a real link (/join?plan=&cycle=), so it works before
 * JavaScript and for every crawler.
 */
export default function PlanPicker() {
  const [cycle, setCycle] = useState<Cycle>("monthly");
  const [canceled, setCanceled] = useState(false);
  const gridRef = useRef<HTMLDivElement>(null);

  // Back from a membership checkout that was not paid (old /start cancel links land here).
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get("canceled") === "membership" || q.get("canceled") === "true") {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one notice for a return from Stripe
      setCanceled(true);
    }
  }, []);

  useEffect(() => {
    const grid = gridRef.current;
    if (!grid || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting && e.intersectionRatio >= 0.6)) {
          funnel("plans_shown");
          observer.disconnect();
        }
      },
      { threshold: [0.6] }
    );
    grid.querySelectorAll("[data-plan-card]").forEach((card) => observer.observe(card));
    return () => observer.disconnect();
  }, []);

  const choose = (plan: string) => {
    funnel("plan_selected", { plan, cycle });
    trackEvent("plan_selected", { plan, billing_cycle: cycle, flow: "membership_home" });
  };

  return (
    <>
      <div className="mh-plans__head">
        <div>
          <h2 className="mh-h2" id="plans-title">
            Plans
          </h2>
          <p className="mh-sub">Every plan: 90-minute visits for small repairs, booked online, as often as you need.</p>
        </div>
        <div className="mh-toggle" role="group" aria-label="Billing">
          <button type="button" aria-pressed={cycle === "monthly"} onClick={() => setCycle("monthly")} data-cycle="monthly">
            Monthly
          </button>
          <button type="button" aria-pressed={cycle === "annual"} onClick={() => setCycle("annual")} data-cycle="annual">
            Annual <small>2 months free</small>
          </button>
        </div>
      </div>

      {canceled ? (
        <p className="mh-sub" role="status" style={{ marginBottom: 12 }}>
          Payment wasn&rsquo;t completed, so nothing was charged. Choose a plan to start again.
        </p>
      ) : null}
      <div className="mh-grid" ref={gridRef}>
        {CATALOG.map((plan) => (
          <article key={plan.id} className="mh-card" data-plan-card={plan.id} aria-labelledby={`plan-${plan.id}`}>
            <div className="mh-card__top">
              <h3 id={`plan-${plan.id}`}>{plan.name}</h3>
              <div className="mh-price" data-price={plan.id}>
                <b>{money(cycle === "annual" ? plan.annual : plan.monthly)}</b>
                <span>{cycle === "annual" ? "/year" : "/month"}</span>
              </div>
            </div>
            {cycle === "annual" ? <p className="mh-annual-note">Instead of {money(plan.monthly * 12)}</p> : null}
            <p className="mh-card__pitch">{plan.pitch}</p>
            <ul>
              {plan.includes.map((row) => (
                <li key={row.id}>
                  <span className="mh-check" aria-hidden="true">
                    ✓
                  </span>
                  <span>
                    {row.label}
                    {row.detail ? <small>{row.detail}</small> : null}
                  </span>
                </li>
              ))}
            </ul>
            <Link
              href={`/join?plan=${plan.id}&cycle=${cycle}`}
              className="mh-btn mh-btn--primary"
              data-action="choose-plan"
              data-plan={plan.id}
              onClick={() => choose(plan.id)}
              aria-label={`Choose ${plan.name}, ${money(cycle === "annual" ? plan.annual : plan.monthly)} ${cycle === "annual" ? "a year" : "a month"}`}
            >
              Choose {plan.name}
            </Link>
          </article>
        ))}
      </div>

      <div className="mh-terms">
        <p>
          <b>Month to month</b>
          {TERMS.monthly.replace(/^Billed monthly, plus applicable sales tax\. Month to month: /, "")}
        </p>
        <p>
          <b>Annual</b>
          Pay for 10 months, get 12. Billed once a year. It won&rsquo;t renew if you cancel.
        </p>
        <p>
          <b>Price</b>
          Plus applicable sales tax, shown before you pay. Your first visit is picked before checkout.
        </p>
      </div>
    </>
  );
}
