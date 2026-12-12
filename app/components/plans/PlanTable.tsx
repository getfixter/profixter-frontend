"use client";

import Link from "next/link";
import { Fragment, useEffect, useState } from "react";
import { useAuth } from "@/lib/useAuth";
import { funnel } from "@/lib/funnel";
import { trackEvent } from "@/lib/analytics";
import { ANNUAL_MONTHS_CHARGED, COMPARE_ROWS, type CompareCell, type CompareIcon } from "@/app/data/plan-benefits";

type PlanLite = { id: string; name: string; price: number };
type Cycle = "monthly" | "annual";

const RANK: Record<string, number> = { basic: 1, plus: 2, premium: 3, elite: 4 };
const money = (n: number) => `$${n.toLocaleString("en-US")}`;

/*
 * The compact plan table (2026-12-12). One grid: the four plan columns are
 * also the plan picker (tap a column), the Monthly/Annual switch changes the
 * prices in place, every benefit is one short row, explanations sit behind
 * the (i) buttons, and ONE button below starts the selected plan.
 *
 * Both prices are in the server HTML (the hidden one carries `hidden`), so
 * search engines and the SEO checks still read monthly and annual for all
 * four plans. Prices come from the same plan data checkout uses.
 */
export default function PlanTable({ plans, defaultPlan = "plus" }: { plans: PlanLite[]; defaultPlan?: string }) {
  const { user } = useAuth();
  const homes = (user?.addresses || []) as Array<{ hasActiveSubscription?: boolean; plan?: string }>;
  const current = String(homes.find((h) => h.hasActiveSubscription && h.plan)?.plan || "").toLowerCase();

  const [cycle, setCycle] = useState<Cycle>("monthly");
  const [selected, setSelected] = useState(defaultPlan);
  const [note, setNote] = useState<string | null>(null);

  // A member starts on their own plan.
  useEffect(() => {
    if (current && RANK[current]) setSelected(current);
  }, [current]);

  const sel = plans.find((p) => p.id === selected) || plans[0];
  const priceOf = (p: PlanLite) => (cycle === "annual" ? p.price * ANNUAL_MONTHS_CHARGED : p.price);
  const per = cycle === "annual" ? "/yr" : "/mo";

  return (
    <div className="pt" data-sel={sel.id} data-cycle-now={cycle}>
      <div className="pt-cycle" role="radiogroup" aria-label="Billing">
        {(["monthly", "annual"] as const).map((c) => (
          <button key={c} type="button" role="radio" aria-checked={cycle === c} data-cycle={c} onClick={() => setCycle(c)}>
            {c === "monthly" ? "Monthly" : "Annual"}
            {c === "annual" ? <small>2 months free</small> : null}
          </button>
        ))}
      </div>

      <section className="pt-grid" aria-label="Compare membership plans" data-no-float>
        <div className="pt-row pt-row--head">
          <span className="pt-corner">
            <span className="pt-hint">Tap a plan</span>
          </span>
          {plans.map((p) => (
            <button
              key={p.id}
              type="button"
             
              className="pt-plan"
              data-col={p.id}
              data-plan-card={p.id}
              aria-pressed={sel.id === p.id}
              onClick={() => setSelected(p.id)}
            >
              <span className="pt-plan__name">{p.name}</span>
              <span className="pt-plan__price">
                <span data-price={p.id} hidden={cycle !== "monthly"}>
                  {money(p.price)}
                  <small>/mo</small>
                </span>
                <span data-annual-price={p.id} hidden={cycle !== "annual"}>
                  {money(p.price * ANNUAL_MONTHS_CHARGED)}
                  <small>/yr</small>
                </span>
              </span>
              {current === p.id ? <span className="pt-plan__tag">Your plan</span> : <span className="pt-plan__radio" aria-hidden="true" />}
            </button>
          ))}
        </div>

        {COMPARE_ROWS.map((row) => {
          const open = note === row.id;
          return (
            <Fragment key={row.id}>
              <div className="pt-row" data-row={row.id}>
                <span className="pt-label">
                  <Icon name={row.icon} />
                  <span className="pt-label__text">{row.label}</span>
                  {row.note ? (
                    <button
                      type="button"
                      className="pt-info"
                      aria-label={`About ${row.label}`}
                      aria-expanded={open}
                      aria-controls={`pt-note-${row.id}`}
                      onClick={() => setNote(open ? null : row.id)}
                    >
                      i
                    </button>
                  ) : null}
                </span>
                {plans.map((p) => (
                  <span key={p.id} className="pt-cell" data-col={p.id} data-cell={`${row.id}:${p.id}`}>
                    <span className="pt-sr">{p.name}: </span>
                    <Cell v={row.cells[p.name as keyof typeof row.cells]} />
                  </span>
                ))}
              </div>
              {row.note ? (
                <p className="pt-note" id={`pt-note-${row.id}`} hidden={!open} data-row-note={row.id}>
                  {row.note}
                </p>
              ) : null}
            </Fragment>
          );
        })}
      </section>

      <Cta plan={sel} price={priceOf(sel)} per={per} cycle={cycle} current={current} />
      <p className="pt-fine">Cancel anytime. Prices are before tax. Annual: pay for {ANNUAL_MONTHS_CHARGED} months, get 12.</p>
    </div>
  );
}

function Cta({ plan, price, per, cycle, current }: { plan: PlanLite; price: number; per: string; cycle: Cycle; current: string }) {
  if (current) {
    if (current === plan.id) {
      return (
        <span className="pt-cta pt-cta--current" data-plan-cta="current">
          {plan.name} is your plan
        </span>
      );
    }
    const up = (RANK[plan.id] || 0) > (RANK[current] || 0);
    return (
      <Link className="pt-cta" href={`/account?tab=plan&change=${plan.id}`} data-plan-cta={up ? "upgrade" : "downgrade"}>
        {up ? "Upgrade" : "Downgrade"} to {plan.name}
      </Link>
    );
  }
  return (
    <Link
      className="pt-cta"
      href={`/join?plan=${plan.id}&cycle=${cycle}`}
      data-action="choose-plan"
      data-plan={plan.id}
      onClick={() => {
        funnel("plan_selected", { plan: plan.id });
        trackEvent("plan_selected", { plan: plan.id, cycle, flow: "plan_compare" });
      }}
    >
      Choose {plan.name} · {money(price)}
      {per}
    </Link>
  );
}

function Cell({ v }: { v: CompareCell }) {
  if (v === true)
    return (
      <svg className="pt-yes" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" role="img" aria-label="Included">
        <path d="M5 12.5l4.5 4.5L19 7.5" />
      </svg>
    );
  if (v === false)
    return (
      <span className="pt-no" role="img" aria-label="Not included">
        –
      </span>
    );
  return <span className="pt-val">{v}</span>;
}

const PATHS: Record<CompareIcon, string> = {
  clock: "M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z",
  calendar: "M8 3v3M16 3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z",
  box: "M21 8l-9-5-9 5 9 5 9-5zM3 8v8l9 5 9-5V8M12 13v8",
  cart: "M3 4h2l2.4 11h10.2L20 8H6.2M9 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2zM17 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2z",
  bolt: "M13 2L4 14h7l-1 8 9-12h-7l1-8z",
  sun: "M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4",
  tag: "M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8zM7.5 7.5h.01",
  team: "M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8",
};

function Icon({ name }: { name: CompareIcon }) {
  return (
    <svg className="pt-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}
