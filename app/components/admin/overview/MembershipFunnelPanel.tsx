"use client";

import { useEffect, useState } from "react";
import API from "@/lib/api";
import { num } from "@/lib/admin-overview";

/**
 * Membership funnel (2026-12): the membership homepage's own session-linked
 * event log (BackEnd utils/analytics/membershipFunnelReport), for the last 7
 * or 14 complete New York days. Works whether or not GA4, Clarity or Meta
 * reporting is reachable. Test and staff activity is excluded; a paid
 * membership with no visit to tie it to is counted as source unknown.
 *
 * Rates appear only in the cohort table, where every step counts the SAME
 * sessions that started on the homepage. The other numbers are counts.
 */
type Row = { key: string; homepageSessions: number; plansShown: number; planSelected: number; checkoutStarted: number; newPaid: number };
type Report = {
  window: { days: number; from: string; to: string };
  totals: {
    homepageSessions: number;
    homepageVisitors: number;
    plansShown: number;
    planSelected: number;
    timeChosen: number;
    detailsCompleted: number;
    checkoutStarted: number;
    newPaid: number;
    newPaidUnattributed: number;
    firstVisitConfirmed: number;
    subscriptionsNewPaid: number | null;
  };
  cohort: Array<{ step: string; label: string; sessions: number; ofPrevious: number | null; ofCohort: number | null }>;
  bySource: Row[];
  byDevice: Row[];
  errors: Record<string, number>;
  otherMembershipPayments: Record<string, number>;
  definitions: Record<string, string>;
  dataStarts: string;
};

const SOURCE_LABEL: Record<string, string> = {
  direct: "Direct / unknown",
  unknown: "Unknown (no visit tied)",
  google_organic: "Google Organic",
  google_ads: "Google Ads",
  meta_facebook: "Facebook Ads",
  meta_instagram: "Instagram Ads",
  meta_other: "Meta Ads, other placements",
  meta_untagged: "Facebook / Instagram, no ad tags",
  chatgpt_ads: "ChatGPT Ads",
  chatgpt: "ChatGPT",
  search_other: "Bing & other search",
  referral: "Referral",
  events_qr: "Events / QR",
  outreach: "Outreach",
  other: "Other sites",
};
const ERROR_LABEL: Record<string, string> = {
  no_availability: "No open times",
  slot_taken: "Time just taken",
  hold_expired: "Held time ran out",
  address_outside: "Address outside area",
  address_invalid: "Address not finished",
  offer_ended: "Welcome offer ended",
  already_member: "Home already a member",
  draft_invalid: "Visit details changed",
  checkout_failed: "Checkout could not open",
  network: "Connection problem",
  checkout_canceled: "Back from Stripe unpaid",
  checkout_expired: "Stripe page expired",
  "payment_failed:card_declined": "Card declined",
};

const box = "rounded-adm-md border border-adm-line p-4";

export default function MembershipFunnelPanel() {
  const [days, setDays] = useState<7 | 14>(7);
  const [data, setData] = useState<Report | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
     
    setData(null);
    setError("");
    API.get<Report>("/api/admin/overview/membership-funnel", { params: { days }, timeout: 20000 })
      // A reply that is not the report (an old API, a proxy page) is an error, never a crash of the Overview.
      .then((r) => {
        if (!live) return;
        if (r.data?.window && r.data?.totals && Array.isArray(r.data?.cohort)) setData(r.data);
        else setError("The membership funnel could not be loaded.");
      })
      .catch(() => live && setError("The membership funnel could not be loaded."));
    return () => {
      live = false;
    };
  }, [days]);

  const t = data?.totals;
  const cols = ["Home sessions", "Saw plans", "Chose plan", "Checkouts", "New paid"];
  const table = (rows: Row[], label: (k: string) => string) => (
    <div className="-mx-2 overflow-x-auto">
      <table className="w-full min-w-[520px] text-left">
        <thead>
          <tr className="text-[11px] font-semibold uppercase tracking-[0.08em] text-adm-text-3">
            <th className="px-2 pb-1" />
            {cols.map((c) => (
              <th key={c} className="px-2 pb-1 text-right">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-t border-adm-line text-[13px]">
              <td className="px-2 py-1.5 font-semibold text-adm-text-2">{label(r.key)}</td>
              {[r.homepageSessions, r.plansShown, r.planSelected, r.checkoutStarted, r.newPaid].map((v, i) => (
                <td key={i} className={`px-2 py-1.5 text-right tabular-nums ${i === 4 ? "font-semibold text-adm-ink" : "text-adm-text-2"}`}>
                  {num(v)}
                </td>
              ))}
            </tr>
          ))}
          {rows.length === 0 ? (
            <tr>
              <td colSpan={6} className="px-2 py-2 text-[13px] text-adm-text-3">
                No sessions in this period.
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );

  return (
    <section className={`${box} mb-4`} data-membership-funnel>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-[15px] font-semibold text-adm-ink">Membership funnel</h3>
          <span className="rounded-full bg-adm-sunk px-2 py-0.5 text-[11px] font-semibold text-adm-text-2">Profixter&rsquo;s own events · tests excluded</span>
          {data ? (
            <span className="text-[12px] text-adm-text-3">
              {data.window.from} to {data.window.to} · New York
            </span>
          ) : null}
        </div>
        <div className="flex gap-1" role="group" aria-label="Period">
          {([7, 14] as const).map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setDays(d)}
              aria-pressed={days === d}
              className={`rounded-adm-sm border px-3 py-1 text-[12px] font-semibold ${days === d ? "border-adm-ink bg-adm-ink text-white" : "border-adm-line text-adm-text-2"}`}
              data-funnel-days={d}
            >
              Last {d} days
            </button>
          ))}
        </div>
      </div>

      {error ? <p className="mt-3 text-[13px] text-red-700">{error}</p> : null}
      {!data && !error ? <p className="mt-3 text-[13px] text-adm-text-3">Loading…</p> : null}

      {t ? (
        <>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
            {[
              ["New paid memberships", t.newPaid, "newPaid", true],
              ["Homepage sessions", t.homepageSessions, "homepageSessions"],
              ["Homepage visitors", t.homepageVisitors, "homepageVisitors"],
              ["Saw the plans", t.plansShown, "plansShown"],
              ["Chose a plan", t.planSelected, "planSelected"],
              ["Checkouts started", t.checkoutStarted, "checkoutStarted"],
            ].map(([label, value, key, primary]) => (
              <div key={String(key)} className={`rounded-adm-sm p-3 ${primary ? "bg-adm-ink text-white" : "bg-adm-sunk"}`} title={data?.definitions[String(key)]} data-funnel-total={String(key)}>
                <div className={`text-[11px] font-semibold uppercase tracking-[0.06em] ${primary ? "text-white/70" : "text-adm-text-3"}`}>{String(label)}</div>
                <div className="mt-1 text-[22px] font-semibold tabular-nums">{num(Number(value))}</div>
              </div>
            ))}
          </div>
          <p className="mt-2 text-[12px] leading-5 text-adm-text-3">
            New paid memberships: first membership payments verified by the Stripe webhook (renewals, complimentary, gift-covered, staff and test payments
            excluded){t.newPaidUnattributed ? `; ${t.newPaidUnattributed} with no visit to tie them to, shown as Unknown` : ""}. First visits booked: {num(t.firstVisitConfirmed)}.
            {t.subscriptionsNewPaid !== null && t.subscriptionsNewPaid !== t.newPaid ? ` Cross-check: ${t.subscriptionsNewPaid} memberships carry the new-paid verdict for this period.` : ""}
          </p>

          <h4 className="mt-4 text-[13px] font-semibold text-adm-ink">Homepage cohort, same sessions step to step</h4>
          <div className="-mx-2 overflow-x-auto">
            <table className="w-full min-w-[420px] text-left" data-funnel-cohort>
              <thead>
                <tr className="text-[11px] font-semibold uppercase tracking-[0.08em] text-adm-text-3">
                  <th className="px-2 pb-1">Step</th>
                  <th className="px-2 pb-1 text-right">Sessions</th>
                  <th className="px-2 pb-1 text-right">Of previous</th>
                  <th className="px-2 pb-1 text-right">Of homepage</th>
                </tr>
              </thead>
              <tbody>
                {data!.cohort.map((c) => (
                  <tr key={c.step} className="border-t border-adm-line text-[13px]">
                    <td className="px-2 py-1.5 font-semibold text-adm-text-2">{c.label}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums text-adm-ink">{num(c.sessions)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums text-adm-text-2">{c.ofPrevious === null ? "" : `${c.ofPrevious}%`}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums text-adm-text-2">{c.ofCohort === null ? "" : `${c.ofCohort}%`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-4 xl:grid-cols-2">
            <div>
              <h4 className="mb-1 text-[13px] font-semibold text-adm-ink">By source (how the session arrived)</h4>
              {table(data!.bySource, (k) => SOURCE_LABEL[k] || k)}
            </div>
            <div>
              <h4 className="mb-1 text-[13px] font-semibold text-adm-ink">By device</h4>
              {table(data!.byDevice, (k) => (k === "unknown" ? "Unknown" : k.charAt(0).toUpperCase() + k.slice(1)))}
            </div>
          </div>

          {Object.keys(data!.errors).length ? (
            <div className="mt-4">
              <h4 className="mb-1 text-[13px] font-semibold text-adm-ink">Where people hit a problem</h4>
              <ul className="flex flex-wrap gap-2 text-[12px]">
                {Object.entries(data!.errors)
                  .sort((a, b) => b[1] - a[1])
                  .map(([k, v]) => (
                    <li key={k} className="rounded-full bg-adm-sunk px-2.5 py-1 text-adm-text-2">
                      {ERROR_LABEL[k] || k}: <b className="text-adm-ink">{num(v)}</b>
                    </li>
                  ))}
              </ul>
            </div>
          ) : null}

          <details className="mt-4 text-[12px] leading-5 text-adm-text-3">
            <summary className="cursor-pointer font-semibold text-adm-text-2">Definitions</summary>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              {Object.entries(data!.definitions).map(([k, v]) => (
                <li key={k}>{v}</li>
              ))}
              <li>{data!.dataStarts}</li>
            </ul>
          </details>
        </>
      ) : null}
    </section>
  );
}
