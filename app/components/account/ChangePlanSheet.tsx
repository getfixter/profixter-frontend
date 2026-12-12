"use client";

import { createPortal } from "react-dom";
import { useEffect, useRef, useState } from "react";
import API from "@/lib/api";
import {
  changeSubscriptionPlan,
  getSubscriptionActionErrorMessage,
  type ManagedSubscription,
} from "@/lib/subscription-service";

/*
 * Upgrade or downgrade (mobile redesign, 2026-12).
 *
 * Before anything changes the member sees, from the server, exactly what will
 * happen: what is charged today (Stripe's own proration preview), the date the
 * new plan starts and what renews after. The change itself is the existing
 * plan-change endpoint (PATCH /api/subscriptions/manage/address/:id): upgrade
 * now with proration, downgrade at the next renewal. Prices are the live ones;
 * nothing here invents an amount - the list shows the published price and the
 * summary shows Stripe's.
 */

export type PlanKey = "basic" | "plus" | "premium" | "elite";
export const PLAN_ORDER: PlanKey[] = ["basic", "plus", "premium", "elite"];
const NAMES: Record<PlanKey, string> = { basic: "Basic", plus: "Plus", premium: "Premium", elite: "Elite" };
/* Published prices: same as the plan comparison and Stripe (annual = 10 months). */
const MONTHLY: Record<PlanKey, number> = { basic: 149, plus: 249, premium: 349, elite: 499 };
const priceFor = (plan: PlanKey, cycle: "monthly" | "annual") => (cycle === "annual" ? MONTHLY[plan] * 10 : MONTHLY[plan]);
const money = (dollars: number) => `$${dollars.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
const cents = (c: number) => money(Math.round(c) / 100);
const longDate = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "long", day: "numeric", year: "numeric" }) : "";

type Preview = {
  changeType: "upgrade" | "downgrade" | "same";
  current: { plan: PlanKey; cycle: string; priceCents: number; currentPeriodEnd: string | null };
  requested: { plan: PlanKey; cycle: string; priceCents: number };
  amountDueNowCents: number;
  creditCents: number;
  nextRenewalDate: string | null;
  nextRenewalAmountCents: number;
  effective: "now" | "period_end";
  warnings: Array<{ code: string; message: string }>;
};

export function planKey(value: unknown): PlanKey | null {
  const v = String(value || "").toLowerCase();
  return (PLAN_ORDER as string[]).includes(v) ? (v as PlanKey) : null;
}

export default function ChangePlanSheet({
  subscription,
  initialPlan,
  onClose,
  onChanged,
}: {
  subscription: ManagedSubscription;
  initialPlan?: PlanKey | null;
  onClose: () => void;
  onChanged: (next: ManagedSubscription, message: string) => void;
}) {
  const currentPlan = planKey(subscription.subscriptionType) || "basic";
  const currentCycle: "monthly" | "annual" = String(subscription.billingCycle || "").toLowerCase() === "annual" ? "annual" : "monthly";
  const [plan, setPlan] = useState<PlanKey>(initialPlan && initialPlan !== currentPlan ? initialPlan : currentPlan);
  const [cycle, setCycle] = useState<"monthly" | "annual">(currentCycle);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewError, setPreviewError] = useState("");
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submitted = useRef(false);
  const same = plan === currentPlan && cycle === currentCycle;
  const addressId = String(subscription.addressId || "");

  useEffect(() => {
    if (same || !addressId) return;
    let alive = true;
    const timer = window.setTimeout(async () => {
      setLoadingPreview(true);
      setPreview(null);
      setPreviewError("");
      try {
        const { data } = await API.get<Preview>(`/api/subscriptions/manage/address/${addressId}/plan-change/preview`, {
          params: { plan, billingCycle: cycle },
        });
        if (alive) setPreview(data);
      } catch (err) {
        if (alive) setPreviewError(getSubscriptionActionErrorMessage(err));
      } finally {
        if (alive) setLoadingPreview(false);
      }
    }, 0);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [plan, cycle, same, addressId]);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  const confirm = async () => {
    if (busy || submitted.current || !preview || same) return;
    submitted.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await changeSubscriptionPlan({ addressId, plan, billingCycle: cycle });
      onChanged(
        result.subscription,
        preview.changeType === "upgrade"
          ? `You're now on ${NAMES[plan]}.`
          : `${NAMES[plan]} starts on ${longDate(preview.nextRenewalDate) || "your next renewal"}. You keep ${NAMES[currentPlan]} until then.`
      );
    } catch (err) {
      setError(getSubscriptionActionErrorMessage(err));
      submitted.current = false;
      setBusy(false);
    }
  };

  const upgrade = preview?.changeType === "upgrade";
  const cycleWord = cycle === "annual" ? "year" : "month";

  // Portalled: an ancestor with a transform (a press or entrance animation) would trap a fixed overlay.
  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-end justify-center bg-black/55 sm:items-center sm:p-4"
      onClick={() => !busy && onClose()}
      data-sheet="change-plan"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="cp-title"
        className="max-h-[92vh] w-full overflow-y-auto rounded-t-[10px] border border-[#E0E6F5] bg-white p-5 sm:max-w-[520px] sm:rounded-[8px] sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="cp-title" className="text-[18px] font-bold text-[color:var(--ui-ink)]">
          Change plan
        </h2>
        <p className="mt-1 text-[13.5px] text-[color:var(--ui-text-2)]">
          You&rsquo;re on <b>{NAMES[currentPlan]}</b>, billed {currentCycle === "annual" ? "yearly" : "monthly"}.
        </p>

        <div className="mt-4 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Plan">
          {PLAN_ORDER.map((p) => {
            const isCurrent = p === currentPlan;
            const direction = PLAN_ORDER.indexOf(p) > PLAN_ORDER.indexOf(currentPlan) ? "Upgrade" : PLAN_ORDER.indexOf(p) < PLAN_ORDER.indexOf(currentPlan) ? "Downgrade" : "Current";
            return (
              <button
                key={p}
                type="button"
                role="radio"
                aria-checked={plan === p}
                onClick={() => setPlan(p)}
                data-plan-option={p}
                className={`min-h-[64px] rounded-[10px] border px-3 py-2 text-left transition ${
                  plan === p ? "border-[#306EEC] bg-[#F0F6FF] ring-1 ring-[#306EEC]" : "border-[color:var(--ui-line)] bg-white hover:bg-[#F8FAFF]"
                }`}
              >
                <span className="block text-[14px] font-semibold text-[color:var(--ui-ink)]">{NAMES[p]}</span>
                <span className="block text-[13px] text-[color:var(--ui-text-2)]">
                  {money(priceFor(p, cycle))}/{cycleWord}
                </span>
                <span className={`block text-[11.5px] font-semibold ${isCurrent ? "text-[color:var(--ui-text-3)]" : "text-[#306EEC]"}`}>{direction}</span>
              </button>
            );
          })}
        </div>

        <div className="mt-3 flex gap-2" role="radiogroup" aria-label="Billing">
          {(["monthly", "annual"] as const).map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={cycle === c}
              onClick={() => setCycle(c)}
              className={`min-h-[44px] flex-1 rounded-[10px] border text-[13.5px] font-semibold transition ${
                cycle === c ? "border-[#306EEC] bg-[#F0F6FF] text-[#1D4ED8]" : "border-[color:var(--ui-line)] bg-white text-[color:var(--ui-ink)]"
              }`}
            >
              {c === "monthly" ? "Monthly" : "Yearly (2 months free)"}
            </button>
          ))}
        </div>

        <div className="mt-4 rounded-[10px] border border-[color:var(--ui-line)] bg-[color:var(--ui-bg-soft,#F7F9FC)] p-4 text-[13.5px]" data-plan-preview aria-live="polite">
          {same ? (
            <p className="font-semibold text-[color:var(--ui-ink)]">Choose a different plan to see the price and the date it starts.</p>
          ) : loadingPreview ? (
            <p className="text-[color:var(--ui-text-2)]">Checking the price with Stripe…</p>
          ) : previewError ? (
            <p role="alert" className="font-semibold text-[#B91C1C]">{previewError}</p>
          ) : preview ? (
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
              <dt className="text-[color:var(--ui-text-2)]">Starts</dt>
              <dd className="text-right font-semibold" data-preview-starts>
                {upgrade ? "Today" : longDate(preview.nextRenewalDate) || "At your next renewal"}
              </dd>
              <dt className="text-[color:var(--ui-text-2)]">Charged today</dt>
              <dd className="text-right font-semibold" data-preview-due>
                {upgrade ? cents(preview.amountDueNowCents) : "$0"}
              </dd>
              <dt className="text-[color:var(--ui-text-2)]">Then</dt>
              <dd className="text-right font-semibold" data-preview-renews>
                {cents(preview.nextRenewalAmountCents)}/{cycleWord}
                {preview.nextRenewalDate ? ` from ${longDate(preview.nextRenewalDate)}` : ""}
              </dd>
              <dd className="col-span-2 mt-1.5 text-[12.5px] text-[color:var(--ui-text-2)]">
                {upgrade
                  ? "Today's amount is the difference for the rest of this billing period, with credit for what you already paid."
                  : `You keep ${NAMES[currentPlan]} and its benefits until then. Nothing is charged today.`}
                {preview.warnings.some((w) => w.code === "REPLACES_SCHEDULED_CHANGE") ? " This replaces the plan change already scheduled." : ""}
              </dd>
            </dl>
          ) : null}
        </div>

        {error ? (
          <p role="alert" className="mt-3 rounded-[8px] border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-700">
            {error}
          </p>
        ) : null}

        <div className="sticky bottom-0 -mx-5 mt-4 flex gap-3 border-t border-[#EEF1F7] bg-white px-5 pb-[max(4px,env(safe-area-inset-bottom))] pt-3 sm:-mx-6 sm:px-6">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="min-h-[44px] flex-1 rounded-[10px] border border-[color:var(--ui-line)] bg-white text-[14px] font-semibold text-[color:var(--ui-ink)] disabled:opacity-60"
          >
            Keep {NAMES[currentPlan]}
          </button>
          <button
            type="button"
            onClick={confirm}
            disabled={busy || !preview || same || loadingPreview}
            className="min-h-[44px] flex-1 rounded-[10px] bg-[color:var(--ui-ink)] text-[14px] font-semibold text-white disabled:opacity-50"
            data-action="confirm-plan-change"
          >
            {busy ? "Saving…" : !preview || same ? "Choose a plan" : upgrade ? `Upgrade to ${NAMES[plan]}` : `Switch to ${NAMES[plan]}`}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
