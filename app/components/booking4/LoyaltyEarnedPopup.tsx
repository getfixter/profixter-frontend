"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  acknowledgeLoyaltyGrant,
  getLoyaltyStatus,
  type LoyaltyBenefit,
  type LoyaltyStatus,
} from "@/lib/subscription-service";

/*
 * "You earned a Loyalty Benefit" - once, on the booking page (mobile redesign,
 * 2026-12).
 *
 * Everything shown comes from the member's existing grant record: the benefit
 * (headline and detail, worded on the server), why (the milestone) and its
 * dates. Dismissing it in any way - Continue booking, the details link, the
 * close button - acknowledges it on the server (LoyaltyGrant.acknowledgedAt),
 * so it does not come back on this or any other device. The full details stay
 * in My Account (Plan details & Loyalty). A local note covers the moment the
 * acknowledgement cannot reach the server.
 */

const LOCAL_KEY = (id: string) => `pf_loyalty_ack_${id}`;
const longDate = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "long", day: "numeric", year: "numeric" }) : "";

function unseen(status: LoyaltyStatus | null): LoyaltyBenefit | null {
  if (!status?.enabled) return null;
  const all = [...(status.activeBenefits || []), ...(status.history || [])];
  const live = all.filter(
    (g) =>
      !g.acknowledgedAt &&
      (g.active || g.pendingFreeMonth || (g.kind === "loyalty_full_day" && g.status === "granted"))
  );
  const seen = new Set<string>();
  for (const g of live) {
    if (seen.has(g.id)) continue;
    seen.add(g.id);
    try {
      if (window.localStorage.getItem(LOCAL_KEY(g.id))) continue;
    } catch {}
    return g;
  }
  return null;
}

export default function LoyaltyEarnedPopup({ addressId }: { addressId: string }) {
  const [grant, setGrant] = useState<LoyaltyBenefit | null>(null);
  const [status, setStatus] = useState<LoyaltyStatus | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!addressId) return;
    let alive = true;
    getLoyaltyStatus(addressId)
      .then((s) => {
        if (!alive) return;
        setStatus(s);
        setGrant(unseen(s));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [addressId]);

  useEffect(() => {
    if (grant) closeRef.current?.focus();
  }, [grant]);

  if (!grant) return null;

  const acknowledge = () => {
    const id = grant.id;
    try {
      window.localStorage.setItem(LOCAL_KEY(id), "1");
    } catch {}
    acknowledgeLoyaltyGrant(id).catch(() => {});
    setGrant(null);
  };

  const dates =
    grant.kind === "tier_upgrade" && grant.effectiveFrom && grant.effectiveUntil
      ? `From ${longDate(grant.effectiveFrom)} to ${longDate(grant.effectiveUntil)}.`
      : grant.kind === "loyalty_full_day"
        ? status?.nextLoyaltyFullDayExpiresAt
          ? `Earned ${longDate(grant.grantedAt)}. Book it by ${longDate(status.nextLoyaltyFullDayExpiresAt)}.`
          : `Earned ${longDate(grant.grantedAt)}.`
        : grant.kind === "free_month"
          ? `Earned ${longDate(grant.grantedAt)}. It applies to your next renewal.`
          : "";

  return (
    <div
      className="fixed inset-0 z-[9999] flex items-end justify-center bg-black/50 sm:items-center sm:p-4"
      onClick={acknowledge}
      data-loyalty-popup={grant.id}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="loyalty-earned-title"
        className="relative w-full rounded-t-[12px] bg-white p-5 pb-[max(20px,env(safe-area-inset-bottom))] sm:max-w-[440px] sm:rounded-[12px] sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          ref={closeRef}
          type="button"
          aria-label="Close"
          onClick={acknowledge}
          className="absolute right-3 top-3 grid h-10 w-10 place-items-center rounded-full text-[20px] text-[#6A6D71] hover:bg-[#F3F5F9]"
          data-action="loyalty-close"
        >
          ×
        </button>
        <p className="text-[12px] font-bold uppercase tracking-[0.12em] text-[#306EEC]">Loyalty Benefit</p>
        <h2 id="loyalty-earned-title" className="mt-1 pr-10 text-[20px] font-bold leading-tight text-[#0B1628]">
          You earned {grant.headline.charAt(0).toLowerCase() + grant.headline.slice(1)}
        </h2>
        <p className="mt-2 text-[14px] text-[#313234]" data-loyalty-why>
          Thank you for {grant.milestone} months as a Profixter member.
        </p>
        {grant.detail ? <p className="mt-1 text-[14px] text-[#5B6475]">{grant.detail}</p> : null}
        {dates ? (
          <p className="mt-2 text-[14px] font-semibold text-[#0B1628]" data-loyalty-dates>
            {dates}
          </p>
        ) : null}
        <div className="mt-5 flex flex-col gap-2">
          <button
            type="button"
            onClick={acknowledge}
            className="min-h-[48px] rounded-[10px] bg-[#306EEC] text-[15px] font-semibold text-white"
            data-action="loyalty-continue"
          >
            Continue booking
          </button>
          <Link
            href="/account?tab=plan"
            onClick={acknowledge}
            className="min-h-[44px] content-center rounded-[10px] text-center text-[14px] font-semibold text-[#306EEC]"
          >
            Details in My Account
          </Link>
        </div>
      </div>
    </div>
  );
}
