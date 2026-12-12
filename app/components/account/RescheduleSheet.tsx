"use client";

import { createPortal } from "react-dom";
import { useState } from "react";
import "../booking4/booking4.css";
import SlotPicker, { formatWhen } from "../booking4/SlotPicker";

/*
 * Move an included membership visit to another time (mobile redesign, 2026-12).
 *
 * The calendar is the member calendar - the same availability and seven-day
 * lead time the booking page uses - and the server re-checks the time against
 * it before moving anything (BackEnd routes/myVisits.js). A paid visit or a
 * Full Day never reaches this sheet: the card offers a call instead.
 */

const OFFICE_PHONE = "631-599-1363";

type Props = {
  bookingId: string;
  currentLabel: string;
  onClose: () => void;
  onMoved: (booking: { _id: string; date: string; status: string }) => void;
};

export default function RescheduleSheet({ bookingId, currentLabel, onClose, onMoved }: Props) {
  const [when, setWhen] = useState<{ date: string; time: string }>({ date: "", time: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async () => {
    if (busy) return;
    if (!when.date || !when.time) {
      setError("Choose a day and a time.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const token = typeof window !== "undefined" ? localStorage.getItem("token") : null;
      const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL || ""}/api/my-visits/${encodeURIComponent(bookingId)}/reschedule`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify(when),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body?.message || `We couldn't move your visit. Please call ${OFFICE_PHONE}.`);
        setBusy(false);
        return;
      }
      onMoved(body.booking);
    } catch {
      setError(`We couldn't reach Profixter. Check your connection and try again, or call ${OFFICE_PHONE}.`);
      setBusy(false);
    }
  };

  // Portalled: an ancestor with a transform (a press or entrance animation) would trap a fixed overlay.
  return createPortal(
    <div
      data-kb-overlay
      className="fixed inset-0 z-[9999] flex items-end justify-center bg-black/55 sm:items-center sm:p-4"
      onClick={() => !busy && onClose()}
      data-sheet="reschedule"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="resched-title"
        className="max-h-[92vh] w-full overflow-y-auto rounded-t-[10px] border border-[#E0E6F5] bg-white p-5 sm:max-w-[560px] sm:rounded-[8px] sm:p-6"
        onClick={(e) => e.stopPropagation()}
        style={{ boxShadow: "0 -8px 60px rgba(0,0,0,0.18)" }}
      >
        <h2 id="resched-title" className="text-[18px] font-bold text-[#313234]">
          Reschedule your visit
        </h2>
        <p className="mt-1 text-[13.5px] text-[#6A6D71]">
          Now: <span className="font-semibold text-[#313234]">{currentLabel}</span>. Pick a new time below. Your
          details and photos stay with the visit.
        </p>

        <div className="mt-4">
          <SlotPicker date={when.date} time={when.time} onChange={setWhen} visit="membership" />
        </div>

        {when.time ? (
          <p className="mt-3 text-[13.5px] text-[#313234]" data-resched-new>
            New time: <span className="font-semibold">{formatWhen(when.date, when.time)}</span>
          </p>
        ) : null}

        {error ? (
          <p role="alert" className="mt-3 rounded-[8px] border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-700" data-resched-error>
            {error}
          </p>
        ) : null}

        <div className="sticky bottom-0 -mx-5 mt-4 flex gap-3 border-t border-[#EEF1F7] bg-white px-5 pb-[max(4px,env(safe-area-inset-bottom))] pt-3 sm:-mx-6 sm:px-6">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="min-h-[44px] flex-1 rounded-[8px] border border-[#E0E6F5] bg-white text-[14px] font-semibold text-[#313234] transition hover:bg-[#F8FAFF] disabled:opacity-60"
          >
            Keep current time
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={busy || !when.time}
            className="min-h-[44px] flex-1 rounded-[8px] bg-[#306EEC] text-[14px] font-semibold text-white transition hover:bg-[#2557C7] disabled:opacity-60"
            data-action="confirm-reschedule"
          >
            {busy ? "Moving…" : when.time ? "Move my visit" : "Choose a time"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
