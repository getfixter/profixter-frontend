"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import API from "@/lib/api";
import { formatWhen } from "@/app/components/booking4/SlotPicker";
import { clearJoinDraft } from "@/lib/join-draft";

type View = {
  id: string;
  status: string;
  reason?: string;
  requestedDate: string;
  requestedTime: string;
  booking?: { bookingNumber: string; status: string } | null;
};

/**
 * The first visit bought on /join, shown on the confirmation page beside the
 * membership. Read-only: the Stripe webhook books it (exactly once, BackEnd
 * utils/membershipFirstVisitFulfillment); if that has not happened after a
 * few seconds this asks the server to finish it, which re-checks the payment
 * with Stripe first. Nothing here can book twice or charge anything.
 */
export default function JoinFirstVisit({ sessionId }: { sessionId: string }) {
  const [view, setView] = useState<View | null>(null);
  const [gaveUp, setGaveUp] = useState(false);

  useEffect(() => {
    clearJoinDraft();
    let stop = false;
    (async () => {
      for (let i = 0; i < 20 && !stop; i++) {
        try {
          let v = (await API.get(`/api/bookings/first-visit-draft/by-session/${encodeURIComponent(sessionId)}`)).data as View;
          if (i === 4 && !["booked", "rebooked", "needs_admin"].includes(v.status)) {
            v = (await API.post(`/api/bookings/first-visit-draft/${v.id}/fulfill`)).data as View;
          }
          if (stop) return;
          setView(v);
          if (["booked", "rebooked", "needs_admin", "expired"].includes(v.status)) return;
        } catch {
          /* not readable yet: keep waiting */
        }
        await new Promise((r) => setTimeout(r, i < 5 ? 1500 : 3000));
      }
      if (!stop) setGaveUp(true);
    })();
    return () => {
      stop = true;
    };
  }, [sessionId]);

  const when = view ? formatWhen(view.requestedDate, view.requestedTime) : "";
  const booked = view && ["booked", "rebooked"].includes(view.status);
  return (
    <div className="mb-5 rounded-[var(--ui-r-md)] border border-[color:var(--ui-line)] bg-white p-4 text-left" data-join-first-visit={view?.status || "waiting"}>
      <h3 className="mb-1 text-[14px] font-semibold text-[color:var(--ui-ink)]">Your first visit</h3>
      {booked ? (
        <p className="text-[15px] leading-[1.55] text-[color:var(--ui-text-2)]">
          <b className="text-[color:var(--ui-ink)]">{when}</b>, up to 90 minutes.
          {view?.booking?.bookingNumber ? ` Booking #${view.booking.bookingNumber}.` : ""} We&rsquo;ll confirm the appointment by email.
        </p>
      ) : view?.status === "needs_admin" ? (
        <p className="text-[15px] leading-[1.55] text-[color:var(--ui-text-2)]">
          Your membership is active, but we couldn&rsquo;t book {when || "that time"} automatically. We&rsquo;ll contact you to set it up - or book another time now.
        </p>
      ) : gaveUp ? (
        <p className="text-[15px] leading-[1.55] text-[color:var(--ui-text-2)]">
          Your payment went through. Your visit is still being booked - it will appear in your visits shortly.
        </p>
      ) : (
        <p className="text-[15px] leading-[1.55] text-[color:var(--ui-text-2)]">Booking {when || "the time you chose"}…</p>
      )}
      <Link href={view?.status === "needs_admin" ? "/book?visit=membership" : "/book#your-visits"} className="ui-btn ui-btn--primary ui-btn--block mt-3" data-action="join-see-visit">
        {view?.status === "needs_admin" ? "Book a time" : "See my visits"}
      </Link>
    </div>
  );
}
