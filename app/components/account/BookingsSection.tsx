"use client";

import Image from "next/image";
import { useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import { addBookingDetails } from "@/lib/booking-service";
import { compressImage } from "@/lib/compressImage";
import { libraryLabel } from "@/lib/booking-library";
import { LibraryThumb } from "@/app/components/booking/PhotoLibraryPicker";
import { reviewHref } from "@/lib/google-review";
import UpgradeVisitSheet from "@/app/components/account/UpgradeVisitSheet";
import RescheduleSheet from "@/app/components/account/RescheduleSheet";
import { fetchPaymentStatus, paymentNotice, paymentStateSettles, type BookingUpgrade, type PaymentNotice, type PaymentStatus } from "@/lib/visit-upgrade";

type Booking = {
  _id: string;
  bookingNumber?: string;
  addressId?: string | null;
  date: string;
  status: string;
  service?: string;
  selectedTask?: string;
  accessType?: "membership" | "one_time" | "free_first_visit" | "admin" | string;
  bookingType?: "membership_visit" | "one_time_handyman_visit" | "full_day_visit" | string;
  paymentState?: string;
  entitlementId?: string | null;
  note?: string;
  phone?: string;
  address?: string;
  city?: string;
  state?: string;
  zip?: string;
  subscription?: string;
  images?: string[];
  /** A Profixter Library example chosen at booking (not a photo of the home). */
  libraryReference?: string;
  /** A free visit (or one upgraded from it): whether it can be upgraded, and how an upgrade stands. */
  upgrade?: BookingUpgrade;
  /** Set once, on the load that joined this guest visit to the account (BackEnd utils/freeVisit/guestLink). */
  linkedJustNow?: boolean;
  /** Completed visits: the attributed Profixter tip link the server issued (same as the completion email). */
  tipUrl?: string;
};

/*
 * Never the old static Stripe tip link: a tip paid there records nothing on
 * the website (the 2026-11-25 missing tip). Without a server link the bare
 * Profixter page still works and asks which Fixter it is for.
 */
function tipHrefFor(booking: Booking): string {
  try {
    const url = new URL(String(booking.tipUrl || ""));
    const ours = /(^|\.)profixter\.com$/.test(url.hostname) || (typeof window !== "undefined" && url.host === window.location.host);
    return ours && url.pathname === "/tip" ? url.toString() : "/tip";
  } catch {
    return "/tip";
  }
}

type MeResponse = {
  name?: string;
  email?: string;
  phone?: string;
  subscription?: string | null;
  addresses?: Array<{
    _id?: string;
    hasActiveSubscription?: boolean;
  }>;
};

type FilterKey = "all" | "active" | "completed" | "cancelled";

function normalizeStatus(status: string) {
  return String(status || "").trim().toLowerCase();
}

/* A free visit waiting for Profixter's approval is still the customer's to change or cancel. */
const AWAITING = "pending confirmation";

function canCancel(status: string) {
  const s = normalizeStatus(status);
  return s === "pending" || s === AWAITING || s === "confirmed";
}

function canAddDetails(status: string) {
  const s = normalizeStatus(status);
  return s === "pending" || s === AWAITING || s === "confirmed";
}

function hoursUntilVisit(booking: Booking) {
  const start = new Date(booking.date);
  if (Number.isNaN(start.getTime())) return null;
  return (start.getTime() - Date.now()) / (60 * 60 * 1000);
}

function detailLockReason(booking: Booking) {
  if (!canAddDetails(booking.status)) {
    return "Only pending or confirmed appointments can be updated.";
  }
  const hours = hoursUntilVisit(booking);
  if (hours === null || hours <= 48) {
    return "Appointment can only be updated more than 48 hours before the visit.";
  }
  return "";
}

function isFullDayVisit(booking: Booking) {
  return booking.bookingType === "full_day_visit";
}

/*
 * A paid Full Day also carries accessType "one_time", because that is what it
 * is from the billing side: bought, not included. That would have badged it
 * "One-Time Visit", which is a different product at a different price, so the
 * booking type is checked first and wins.
 */
function isOneTimeVisit(booking: Booking) {
  if (isFullDayVisit(booking)) return false;
  return (
    booking.bookingType === "one_time_handyman_visit" ||
    booking.accessType === "one_time"
  );
}

function isMemberBooking(booking: Booking) {
  if (booking.accessType === "membership") return true;
  if (booking.accessType === "one_time" || booking.accessType === "free_first_visit") {
    return false;
  }
  if (booking.bookingType === "one_time_handyman_visit") return false;
  return true;
}

function hasActiveMembershipForBooking(me: MeResponse | null, booking: Booking) {
  if (booking.accessType === "membership") return true;

  const activeAddresses = me?.addresses?.filter((address) => address.hasActiveSubscription) || [];
  if (!activeAddresses.length) return false;

  if (!booking.addressId) return true;
  return activeAddresses.some(
    (address) => String(address._id || "") === String(booking.addressId)
  );
}

function isActiveStatus(status: string) {
  const s = normalizeStatus(status);
  return s === "pending" || s === AWAITING || s === "confirmed" || s === "in-progress";
}

function isCompletedStatus(status: string) {
  return normalizeStatus(status) === "completed";
}

function isCancelledStatus(status: string) {
  const s = normalizeStatus(status);
  return s === "cancelled" || s === "canceled";
}

function statusBadge(status: string) {
  const s = normalizeStatus(status);
  const map: Record<string, string> = {
    pending: "bg-amber-50 text-amber-700 border-amber-200",
    [AWAITING]: "bg-amber-50 text-amber-700 border-amber-200",
    confirmed: "bg-[#EEF5FF] text-[#1D4ED8] border-[#C7D9FF]",
    "in-progress": "bg-[#F3F0FF] text-[#6D28D9] border-[#DDD6FE]",
    completed: "bg-[#F0FDF4] text-[#166534] border-[#BBF7D0]",
    cancelled: "bg-[#FFF1F2] text-[#9F1239] border-[#FECDD3]",
    canceled: "bg-[#FFF1F2] text-[#9F1239] border-[#FECDD3]",
  };
  return map[s] || "bg-[#F8FAFF] text-[#475569] border-[#E2E8F0]";
}

function statusLabel(status: string) {
  const s = normalizeStatus(status);
  if (s === "in-progress") return "In Progress";
  if (s === AWAITING) return "Awaiting confirmation";
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function formatNY(iso: string) {
  const d = new Date(iso);
  return d.toLocaleString("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatAddress(b: Booking) {
  const parts = [
    b.address?.trim(),
    [b.city?.trim(), b.state?.trim(), b.zip?.trim()].filter(Boolean).join(" "),
  ].filter(Boolean);
  return parts.join(", ");
}

function sanitizeTel(phone: string) {
  return String(phone || "").replace(/[^\d+]/g, "");
}

function Gallery({ images = [] }: { images?: string[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const safe = (images || []).filter((u) => u && !u.startsWith("local://"));

  if (!safe.length) return null;

  return (
    <>
      <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
        {safe.slice(0, 8).map((src, i) => (
          <button
            key={src + i}
            type="button"
            onClick={() => setOpen(src)}
            className="relative w-full aspect-square rounded-[6px] overflow-hidden border border-[#E0E6F5] bg-white active:scale-[0.97] transition"
            title="View photo"
          >
            <Image
              src={src}
              alt={`Photo ${i + 1}`}
              fill
              className="object-cover"
              sizes="(max-width: 640px) 33vw, 25vw"
            />
          </button>
        ))}
      </div>

      {open && (
        <div
          className="fixed inset-0 z-[9999] bg-black/75 flex items-center justify-center p-3 sm:p-6"
          onClick={() => setOpen(null)}
        >
          <div
            className="relative w-full max-w-[900px] bg-black rounded-[8px] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="relative w-full h-[72vh]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={open} alt="Photo" className="w-full h-full object-contain" />
            </div>
            <div className="p-3 flex justify-end bg-black/60">
              <button
                type="button"
                onClick={() => setOpen(null)}
                className="px-4 py-2 rounded-[6px] bg-white text-[#313234] font-semibold text-sm"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function CancelModal({
  open,
  booking,
  loading,
  error,
  onClose,
  onConfirm,
}: {
  open: boolean;
  booking: Booking | null;
  loading: boolean;
  error: string;
  onClose: () => void;
  onConfirm: () => void;
}) {
  // Escape keeps the visit, like the Keep visit button (mobile redesign, 2026-12).
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open || !booking) return null;

  return (
    <div
      data-kb-overlay
      className="fixed inset-0 z-[9999] bg-black/55 flex items-end sm:items-center justify-center sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="cancel-visit-title"
        data-cancel-visit-dialog
        className="w-full sm:max-w-[460px] bg-white rounded-t-[10px] sm:rounded-[8px] border border-[#E0E6F5] p-5 sm:p-6"
        onClick={(e) => e.stopPropagation()}
        style={{ boxShadow: "0 -8px 60px rgba(0,0,0,0.18)" }}
      >
        <div className="flex justify-center mb-4 sm:hidden">
          <div className="w-10 h-1 rounded-full bg-[#E2E8F0]" />
        </div>

        <div id="cancel-visit-title" className="text-[18px] font-bold text-[#313234] mb-1">Cancel this visit?</div>
        <div className="text-[14px] text-[#6A6D71] mb-4">
          <div className="mt-1.5">
            <span className="font-semibold text-[#313234]">When:</span>{" "}
            {formatNY(booking.date)}
          </div>
          <div className="mt-1">
            <span className="font-semibold text-[#313234]">Service:</span>{" "}
            {booking.service || "-"}
          </div>
        </div>

        {error && (
          <div className="mb-3 rounded-[8px] bg-red-50 border border-red-200 text-red-700 px-3 py-2 text-[13px]">
            {error}
          </div>
        )}

        <div className="flex gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            autoFocus
            data-action="keep-visit"
            className="flex-1 py-3 rounded-[8px] border border-[#E0E6F5] bg-white text-[#313234] font-semibold text-[14px] hover:bg-[#F8FAFF] transition disabled:opacity-60"
          >
            Keep visit
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={loading}
            className="flex-1 py-3 rounded-[8px] bg-red-500 text-white font-semibold text-[14px] hover:bg-red-600 transition disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {loading ? "Canceling..." : "Yes, cancel"}
          </button>
        </div>

        <div className="mt-3 text-[12px] text-[#9CA3AF] text-center">
          Need help? Call{" "}
          <a className="text-[#306EEC] font-semibold" href="tel:631-599-1363">631-599-1363</a>
        </div>
      </div>
    </div>
  );
}

function AddDetailsModal({
  booking,
  onClose,
  onSaved,
}: {
  booking: Booking | null;
  onClose: () => void;
  onSaved: (booking: Booking) => void;
}) {
  const [note, setNote] = useState("");
  const [photos, setPhotos] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const cameraRef = useRef<HTMLInputElement>(null);
  const uploadRef = useRef<HTMLInputElement>(null);

  const addFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    const compressed: File[] = [];
    for (const file of Array.from(files)) compressed.push(await compressImage(file));
    setPhotos((prev) => [...prev, ...compressed].slice(0, 10));
  };

  useEffect(() => {
    setNote("");
    setPhotos([]);
    setError("");
  }, [booking?._id]);

  if (!booking) return null;

  const submit = async () => {
    setError("");
    if (!note.trim() && !photos.length) {
      setError("Add a note or photo first.");
      return;
    }
    setSaving(true);
    try {
      const updated = await addBookingDetails(booking._id, {
        note: note.trim(),
        images: photos,
      });
      onSaved(updated);
      setNote("");
      setPhotos([]);
      onClose();
    } catch (err) {
      setError((err as Error)?.message || "Failed to update appointment details.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      data-kb-overlay
      className="fixed inset-0 z-[9999] bg-black/55 flex items-end sm:items-center justify-center sm:p-4"
      onClick={() => !saving && onClose()}
    >
      <div
        className="w-full sm:max-w-[500px] bg-white rounded-t-[10px] sm:rounded-[8px] border border-[#E0E6F5] p-5 sm:p-6"
        onClick={(e) => e.stopPropagation()}
        style={{ boxShadow: "0 -8px 60px rgba(0,0,0,0.18)" }}
      >
        <div className="flex justify-center mb-4 sm:hidden">
          <div className="w-10 h-1 rounded-full bg-[#E2E8F0]" />
        </div>
        <div className="text-[18px] font-bold text-[#313234]">
          {booking.libraryReference && !booking.images?.length ? "Add real photos" : "Add notes/photos"}
        </div>
        <div className="mt-1 text-[13px] text-[#6A6D71]">
          {booking.libraryReference && !booking.images?.length
            ? "Real photos of the actual issue help your Fixter prepare for your visit."
            : "You can add missing details. Existing notes and photos stay unchanged."}
        </div>

        <label className="mt-4 block">
          <span className="text-[12px] font-bold uppercase tracking-[0.12em] text-[#6A6D71]">
            Additional note
          </span>
          <textarea
            value={note}
            onChange={(event) => setNote(event.target.value)}
            rows={4}
            className="mt-1 w-full rounded-[8px] border border-[#E0E6F5] px-3 py-2 text-[14px] text-[#313234] outline-none focus:border-[#306EEC] focus:ring-4 focus:ring-[#D9E4FF]"
            placeholder="Add anything the team should know before arriving"
          />
        </label>

        <div className="mt-3 rounded-[8px] border border-dashed border-[#C7D9FF] bg-[#F8FAFF] px-3 py-3">
          <div className="text-[13px] font-semibold text-[#313234]">Add photos</div>
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              onClick={() => cameraRef.current?.click()}
              className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-[6px] bg-[#306EEC] px-3 text-[13px] font-semibold text-white hover:bg-[#2557C7]"
            >
              Take Photo
            </button>
            <button
              type="button"
              onClick={() => uploadRef.current?.click()}
              className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-[6px] border border-[#C5CBD8] bg-white px-3 text-[13px] font-semibold text-[#475569] hover:border-[#306EEC] hover:text-[#306EEC]"
            >
              Upload Photos
            </button>
          </div>
          <input
            ref={cameraRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(event) => {
              void addFiles(event.target.files);
              event.target.value = "";
            }}
          />
          <input
            ref={uploadRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
            multiple
            className="hidden"
            onChange={(event) => {
              void addFiles(event.target.files);
              event.target.value = "";
            }}
          />
          {photos.length > 0 && (
            <div className="mt-2 flex items-center justify-between text-[12px] text-[#6A6D71]">
              <span>
                {photos.length} photo{photos.length === 1 ? "" : "s"} ready to add
              </span>
              <button type="button" onClick={() => setPhotos([])} className="font-semibold text-[#306EEC]">
                Clear
              </button>
            </div>
          )}
        </div>

        {error && (
          <div className="mt-3 rounded-[8px] bg-red-50 border border-red-200 text-red-700 px-3 py-2 text-[13px]">
            {error}
          </div>
        )}

        <div className="mt-5 flex gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="flex-1 py-3 rounded-[8px] border border-[#E0E6F5] bg-white text-[#313234] font-semibold text-[14px] hover:bg-[#F8FAFF] transition disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={saving}
            className="flex-1 py-3 rounded-[8px] bg-[#306EEC] text-white font-semibold text-[14px] hover:bg-[#2557C7] transition disabled:opacity-60"
          >
            {saving ? "Saving..." : "Add details"}
          </button>
        </div>
      </div>
    </div>
  );
}

/*
 * "Upgrade to a handyman visit": a free visit that has not happened yet, with
 * no payment for it under way. The server has the last word when the sheet
 * opens (it may still say no, and why).
 */
function canOfferUpgrade(booking: Booking) {
  if (!booking.upgrade?.freeVisit) return false;
  const s = normalizeStatus(booking.status);
  if (s !== "pending" && s !== AWAITING && s !== "confirmed") return false;
  const hours = hoursUntilVisit(booking);
  if (hours === null || hours <= 2) return false;
  const current = booking.upgrade.current?.status;
  return current !== "processing" && current !== "paid_attention";
}

function upgradedTo(current: NonNullable<BookingUpgrade["current"]>) {
  if (current.kind === "one_time") return "a paid One-Time Visit";
  return `a ${current.offerLabel.replace(/\s*\((monthly|annual)\)$/, "")} visit`;
}

function UpgradeStatus({ upgrade }: { upgrade?: BookingUpgrade }) {
  const current = upgrade?.current;
  if (!current) return null;
  const text =
    current.status === "processing"
      ? "Payment received. We're updating your visit; this takes a moment."
      : current.status === "paid_attention"
        ? "We received your payment, but couldn't update your visit automatically, so nothing about it has changed yet. We'll call you to sort it out."
        : current.status === "converted"
          ? `Upgraded from your free visit: now ${upgradedTo(current)}.`
          : "";
  if (!text) return null;
  return (
    <div
      className={`rounded-[8px] border px-3 py-2.5 text-[12.5px] font-semibold leading-[1.45] ${current.status === "converted" ? "border-[#BBF7D0] bg-[#F0FDF4] text-[#166534]" : "border-amber-200 bg-amber-50 text-amber-800"}`}
      data-upgrade-status={current.status}
    >
      {text}
    </div>
  );
}

function BookingCard({
  booking,
  me,
  onCancelClick,
  onDetailsSaved,
  onUpgradeClick,
  onRescheduleClick,
  cancelLoading,
}: {
  booking: Booking;
  me: MeResponse | null;
  onCancelClick: (b: Booking) => void;
  onDetailsSaved: (booking: Booking) => void;
  onUpgradeClick: (b: Booking) => void;
  onRescheduleClick: (b: Booking) => void;
  cancelLoading: boolean;
}) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const addr = formatAddress(booking);
  const phone = booking.phone || me?.phone;
  const memberBooking = isMemberBooking(booking);
  const memberCanSelfCancel = memberBooking && hasActiveMembershipForBooking(me, booking);
  const showCancel = canCancel(booking.status) && memberCanSelfCancel;
  const showCallToChange = canCancel(booking.status) && !memberCanSelfCancel;
  /*
   * Mobile redesign (2026-12): an included membership visit can be moved by
   * the member, on the member calendar (BackEnd routes/myVisits.js applies
   * the same rule). Paid visits and Full Days keep the call.
   */
  const showReschedule =
    showCancel &&
    booking.accessType === "membership" &&
    !isFullDayVisit(booking) &&
    (hoursUntilVisit(booking) ?? 0) > 0;
  const bookingId = booking.bookingNumber || booking._id.slice(-6).toUpperCase();
  const isOneTime = isOneTimeVisit(booking);
  const isFullDay = isFullDayVisit(booking);
  const serviceLabel = booking.selectedTask || booking.service || "-";
  const canAddAppointmentDetails = canAddDetails(booking.status);
  const detailsLockReason = canAddAppointmentDetails ? detailLockReason(booking) : "";

  return (
    <div className="bg-white border border-[#E0E6F5] rounded-[8px] overflow-hidden transition hover:border-[#C7D9FF]">
      {/* Card header */}
      <div className="flex items-center justify-between px-4 pt-4 pb-3 border-b border-[#F0F4FF]">
        <div>
          <div className="text-[12px] font-bold uppercase tracking-[0.1em] text-[#9CA3AF]">
            Visit #{bookingId}
          </div>
          <div className="text-[14px] font-semibold text-[#313234] mt-0.5">
            {formatNY(booking.date)}
          </div>
        </div>
        <div className="flex flex-col items-end gap-1.5">
          {isFullDay ? (
            <span className="rounded-[6px] border border-[#D9E4FF] bg-[#F0F7FF] px-2.5 py-1 text-[11px] font-bold text-[#1D4ED8]">
              Full Day Fixter
            </span>
          ) : isOneTime ? (
            <span className="rounded-[6px] border border-[#D9E4FF] bg-[#F0F7FF] px-2.5 py-1 text-[11px] font-bold text-[#1D4ED8]">
              One-Time Visit
            </span>
          ) : booking.upgrade?.freeVisit ? (
            <span className="rounded-[6px] border border-[#D9E4FF] bg-[#F0F7FF] px-2.5 py-1 text-[11px] font-bold text-[#1D4ED8]" data-badge="free-visit">
              Free Visit
            </span>
          ) : null}
          <span className={`px-2.5 py-1 rounded-[6px] text-[11px] font-bold border ${statusBadge(booking.status)}`}>
            {statusLabel(booking.status)}
          </span>
        </div>
      </div>

      {/* Card body */}
      <div className="p-4 space-y-2.5">
        {/* Service */}
        <div className="flex items-start gap-2.5">
          <div className="flex-shrink-0 w-6 h-6 rounded-full bg-[#EEF2FF] flex items-center justify-center mt-0.5">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#306EEC" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
            </svg>
            </div>
            <div>
              <div className="text-[11px] font-semibold text-[#9CA3AF] uppercase tracking-[0.08em]">Service</div>
            <div className="text-[13px] font-semibold text-[#313234] leading-snug">{serviceLabel}</div>
            {isOneTime && (
              <div className="mt-1 text-[12px] font-semibold text-[#6A6D71]">
                $99 / 90-minute paid request
              </div>
            )}
          </div>
        </div>

        {/* Address */}
        {addr && (
          <div className="flex items-start gap-2.5">
            <div className="flex-shrink-0 w-6 h-6 rounded-full bg-[#EEF2FF] flex items-center justify-center mt-0.5">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#306EEC" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                <circle cx="12" cy="10" r="3" />
              </svg>
            </div>
            <div>
              <div className="text-[11px] font-semibold text-[#9CA3AF] uppercase tracking-[0.08em]">Address</div>
              <div className="text-[13px] text-[#313234] leading-snug">{addr}</div>
            </div>
          </div>
        )}

        {/* Note */}
        {booking.note && (
          <div className="flex items-start gap-2.5">
            <div className="flex-shrink-0 w-6 h-6 rounded-full bg-[#EEF2FF] flex items-center justify-center mt-0.5">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#306EEC" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <polyline points="14 2 14 8 20 8" />
              </svg>
            </div>
            <div>
              <div className="text-[11px] font-semibold text-[#9CA3AF] uppercase tracking-[0.08em]">Notes</div>
              <div className="text-[13px] text-[#313234] whitespace-pre-wrap leading-snug">{booking.note}</div>
            </div>
          </div>
        )}

        {/* The Profixter example chosen at booking: job type, never a photo of the home. */}
        {libraryLabel(booking.libraryReference) && (
          <div className="flex items-center gap-3 rounded-[8px] border border-[#D9E4FF] bg-[#F5F8FF] p-2.5">
            <LibraryThumb
              itemKey={booking.libraryReference || ""}
              label={libraryLabel(booking.libraryReference)}
              className="h-12 w-12 flex-none rounded-[6px]"
            />
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#306EEC]">Profixter example</div>
              <div className="text-[13px] font-semibold text-[#313234]">{libraryLabel(booking.libraryReference)}</div>
              {!booking.images?.length && (
                <div className="text-[12px] leading-4 text-[#6A6D71]">
                  Real photos of the actual issue help your Fixter prepare.
                </div>
              )}
            </div>
          </div>
        )}

        {/* Photos */}
        {!!booking.images?.length && (
          <div>
            <div className="text-[11px] font-semibold text-[#9CA3AF] uppercase tracking-[0.08em] mb-2">
              {booking.libraryReference ? "Your photos" : "Photos"} ({booking.images.length})
            </div>
            <Gallery images={booking.images} />
          </div>
        )}

        <UpgradeStatus upgrade={booking.upgrade} />

        {canOfferUpgrade(booking) && (
          <div className="pt-1">
            <button
              type="button"
              onClick={() => onUpgradeClick(booking)}
              className="min-h-[max(44px,var(--tap,44px))] w-full rounded-[8px] bg-[#0B1628] px-3 py-2.5 text-[13px] font-semibold text-white transition hover:bg-[#1B2A44]"
              data-action="upgrade-visit"
            >
              Upgrade to a handyman visit
            </button>
            <div className="mt-1.5 text-center text-[12px] text-[#6A6D71]">
              Keep this time and get the work done: a membership or a One-Time Visit.
            </div>
          </div>
        )}

        {/* Actions */}
        {canAddAppointmentDetails && (
          <div className="pt-1">
            {!detailsLockReason ? (
              <button
                type="button"
                onClick={() => setDetailsOpen(true)}
                className={
                  booking.libraryReference && !booking.images?.length
                    ? "w-full rounded-[8px] bg-[#306EEC] px-3 py-2.5 text-[13px] font-semibold text-white transition hover:bg-[#2557C7]"
                    : "w-full rounded-[8px] border border-[#D9E4FF] bg-[#F0F7FF] px-3 py-2.5 text-[13px] font-semibold text-[#1D4ED8] transition hover:bg-[#E6F0FF]"
                }
              >
                {booking.libraryReference && !booking.images?.length ? "Add real photos" : "Edit details or photos"}
              </button>
            ) : (
              <div className="rounded-[8px] border border-[#E0E6F5] bg-[#F8FAFF] px-3 py-2.5 text-[12px] font-semibold text-[#6A6D71]">
                {detailsLockReason}
              </div>
            )}
          </div>
        )}

        <div className="flex gap-2 pt-1">
          {showReschedule && (
            <button
              type="button"
              onClick={() => onRescheduleClick(booking)}
              className="min-h-[44px] flex-1 rounded-[8px] border border-[#D9E4FF] bg-[#F0F7FF] py-2.5 text-[13px] font-semibold text-[#1D4ED8] transition hover:bg-[#E6F0FF]"
              data-action="reschedule-visit"
            >
              Reschedule
            </button>
          )}
          {showCancel && (
            <button
              type="button"
              data-action="cancel-visit"
              onClick={() => onCancelClick(booking)}
              disabled={cancelLoading}
              className="flex-1 py-2.5 rounded-[8px] text-[13px] font-semibold border border-red-200 text-red-600 bg-red-50 hover:bg-red-100 transition disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {cancelLoading ? "..." : "Cancel visit"}
            </button>
          )}
          {/*
            A paid Full Day is deliberately not self-service. There is $499 on
            it and no automatic refund, so cancelling is a conversation with a
            person rather than a button that quietly does nothing about money.
            The included Elite Full Day is a membership booking and keeps the
            normal Cancel button above, which is what returns the entitlement.
          */}
          {showCallToChange && (
            <a
              href="tel:631-599-1363"
              className="flex-1 rounded-[8px] border border-[#D9E4FF] bg-[#F0F7FF] px-3 py-2.5 text-center text-[13px] font-semibold text-[#1D4ED8] transition hover:bg-[#E6F0FF]"
            >
              {isFullDay
                ? "Change or cancel: call 631-599-1363"
                : "Reschedule or cancel: call 631-599-1363"}
            </a>
          )}
          {isCompletedStatus(booking.status) && (
            <>
              <a
                href={tipHrefFor(booking)}
                target="_blank"
                rel="noreferrer"
                data-tip-link="account"
                className="flex-1 py-2.5 rounded-[8px] text-[13px] font-semibold border border-[#E0E6F5] text-[#6A6D71] bg-white hover:bg-[#F8FAFF] transition text-center"
              >
                Leave a tip
              </a>
              <a
                href={reviewHref("account")}
                target="_blank"
                rel="noreferrer"
                data-review-link="account"
                className="flex-1 py-2.5 rounded-[8px] text-[13px] font-semibold border border-[#E0E6F5] bg-white text-[#6A6D71] hover:bg-[#F8FAFF] transition text-center"
              >
                Leave a review
              </a>
            </>
          )}
          {phone && (
            <a
              href={`tel:${sanitizeTel(phone)}`}
              className="flex-shrink-0 w-10 h-10 rounded-[8px] border border-[#E0E6F5] bg-white flex items-center justify-center hover:bg-[#F8FAFF] transition"
              title={`Call ${phone}`}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#306EEC" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.69 13.6a19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 3.6 3h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8 10.91a16 16 0 0 0 6 6l1.27-.85a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 18.09z" />
              </svg>
            </a>
          )}
        </div>
      </div>

      <AddDetailsModal
        booking={detailsOpen ? booking : null}
        onClose={() => setDetailsOpen(false)}
        onSaved={(updated) => {
          onDetailsSaved(updated);
          setDetailsOpen(false);
        }}
      />

    </div>
  );
}

/** Completed visits shown before the member asks for the rest. */
const HISTORY_PREVIEW = 3;

const FILTER_TABS: { key: FilterKey; label: string }[] = [
  { key: "all", label: "All" },
  { key: "active", label: "Active" },
  { key: "completed", label: "Completed" },
  { key: "cancelled", label: "Cancelled" },
];

export default function BookingsSection({ variant = "page" }: { variant?: "page" | "account" } = {}) {
  const inAccount = variant === "account";
  const [loading, setLoading] = useState(true);
  const [me, setMe] = useState<MeResponse | null>(null);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [error, setError] = useState("");
  /*
   * Active, not All. This list sits directly under the booking form on Book,
   * and a member who opens Book is nearly always there for a visit that has
   * not happened yet. Defaulting to All meant a long-standing member landed on
   * every visit they had ever had, which on a phone is several thousand pixels
   * of history before anything current.
   */
  const [filter, setFilter] = useState<FilterKey>("active");
  const [historyExpanded, setHistoryExpanded] = useState(false);
  const [lastFilter, setLastFilter] = useState<FilterKey>("active");

  // Collapse again when the member switches tabs, so Completed does not open
  // pre-expanded because they expanded All a moment ago.
  if (filter !== lastFilter) {
    setLastFilter(filter);
    setHistoryExpanded(false);
  }

  const [cancelTarget, setCancelTarget] = useState<Booking | null>(null);
  const [rescheduleTarget, setRescheduleTarget] = useState<Booking | null>(null);
  const [movedNotice, setMovedNotice] = useState("");
  const [cancelLoading, setCancelLoading] = useState(false);
  const [cancelError, setCancelError] = useState("");
  const [fullDayCancelNotice, setFullDayCancelNotice] = useState("");
  /* "Upgrade to a handyman visit": the sheet, and the way back from Stripe. */
  const [upgradeTarget, setUpgradeTarget] = useState<string | null>(null);
  const [upgradeReturnedUnpaid, setUpgradeReturnedUnpaid] = useState(false);
  /* After Stripe: the payment's verified state, for this visit. */
  const [paymentFor, setPaymentFor] = useState<{ bookingId: string; notice: PaymentNotice; status: PaymentStatus | null } | null>(null);
  const [paymentCheck, setPaymentCheck] = useState(0);
  const [linkedNotice, setLinkedNotice] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const apiBase = process.env.NEXT_PUBLIC_API_URL || "";

  const authHeaders = () => {
    const token = typeof window !== "undefined" ? localStorage.getItem("token") : null;
    return token ? { Authorization: `Bearer ${token}` } : null;
  };

  useEffect(() => {
    const headers = authHeaders();
    if (!headers) {
      setLoading(false);
      setError("Please open My Home again.");
      return;
    }

    (async () => {
      try {
        setLoading(true);
        setError("");

        const [meRes, bRes] = await Promise.all([
          axios.get(`${apiBase}/api/auth/me`, { headers }),
          axios.get(`${apiBase}/api/bookings`, { headers }),
        ]);

        setMe(meRes.data || null);

        const list: Booking[] = Array.isArray(bRes.data)
          ? bRes.data
          : bRes.data?.bookings || [];

        const now = Date.now();
        const sorted = [...list].sort((a, b) => {
          const aTime = new Date(a.date).getTime();
          const bTime = new Date(b.date).getTime();
          const aUpcoming = isActiveStatus(a.status) && aTime >= now;
          const bUpcoming = isActiveStatus(b.status) && bTime >= now;

          if (aUpcoming !== bUpcoming) return aUpcoming ? -1 : 1;
          if (aUpcoming && bUpcoming) return aTime - bTime;
          return bTime - aTime;
        });
        setBookings(sorted);
        /* A visit booked as a guest, just joined to this account on the phone or email it proved. */
        const linked = sorted.filter((b) => b.linkedJustNow);
        if (linked.length) {
          setLinkedNotice(
            linked.length === 1
              ? `We found the free visit you booked for ${formatNY(linked[0].date)} with your verified phone or email, and added it here.`
              : `We found ${linked.length} free visits you booked with your verified phone or email, and added them here.`
          );
        }
      } catch (e) {
        console.error("Bookings load failed:", e);
        setError("Could not load your visits. Please try again.");
      } finally {
        setLoading(false);
      }
    })();
  }, [apiBase, reloadKey]);

  /*
   * Back from the upgrade's Stripe page, either way: ?upgraded=<visit> (Stripe's
   * success page) or ?upgrade=<visit> (backed out). Neither proves anything -
   * a slow webhook, a paid page and an abandoned one can all come back here -
   * so the server is asked, and it asks Stripe (customerPaymentStatus). Only a
   * verified "unpaid" says nothing was charged, and only then is the sheet
   * offered again. Payment received, pending or unknown: asked again for a
   * while, and never an invitation to pay twice.
   */
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const returnedFor = params.get("upgraded") || params.get("upgrade");
    /* From My Account's "Next visit": open the sheet, nothing more. */
    const openFor = params.get("upgradeVisit");
    if (!returnedFor && !openFor) return;
    params.delete("upgraded");
    params.delete("upgrade");
    params.delete("upgradeVisit");
    const rest = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${rest ? `?${rest}` : ""}${window.location.hash}`);
    const timer = window.setTimeout(() => {
      if (returnedFor) setPaymentFor({ bookingId: String(returnedFor), notice: paymentNotice(null), status: null });
      else setUpgradeTarget(String(openFor));
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const checkingFor = paymentFor?.bookingId || "";
  useEffect(() => {
    if (!checkingFor) return;
    let alive = true;
    let timer = 0;
    let tries = 0;
    let failures = 0;
    const MAX_TRIES = 36; /* about three minutes of "processing" */
    const poll = async () => {
      tries += 1;
      let status: PaymentStatus | null = null;
      try {
        status = await fetchPaymentStatus(checkingFor);
      } catch {
        failures += 1;
      }
      if (!alive) return;
      const notice = status ? paymentNotice(status, { slow: tries >= MAX_TRIES }) : paymentNotice(null, { error: true });
      setPaymentFor({ bookingId: checkingFor, notice, status });
      if (status && !paymentStateSettles(status.state)) {
        setReloadKey((k) => k + 1);
        return;
      }
      const gaveUp = status ? tries >= MAX_TRIES : failures >= 4;
      if (gaveUp) {
        setReloadKey((k) => k + 1);
        return;
      }
      timer = window.setTimeout(poll, status ? 5000 : 3000);
    };
    poll();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [checkingFor, paymentCheck]);

  const filtered = useMemo(() => {
    if (filter === "active") return bookings.filter((b) => isActiveStatus(b.status));
    if (filter === "completed") return bookings.filter((b) => isCompletedStatus(b.status));
    if (filter === "cancelled") return bookings.filter((b) => isCancelledStatus(b.status));
    return bookings;
  }, [bookings, filter]);

  /*
   * How much of the list renders before the member asks for more.
   *
   * Nothing current is ever hidden: Active shows in full, and All shows every
   * active visit and then only the head of the history behind it. The cap is a
   * display limit and not a filter, so every visit stays one tap away and the
   * counts on the tabs still report the true totals.
   */
  const previewCount = useMemo(() => {
    if (filter === "active") return filtered.length;
    if (filter === "all") {
      return filtered.filter((b) => isActiveStatus(b.status)).length + HISTORY_PREVIEW;
    }
    return HISTORY_PREVIEW;
  }, [filtered, filter]);

  const visible = historyExpanded ? filtered : filtered.slice(0, previewCount);
  const hiddenCount = filtered.length - visible.length;

  const counts = useMemo(() => ({
    all: bookings.length,
    active: bookings.filter((b) => isActiveStatus(b.status)).length,
    completed: bookings.filter((b) => isCompletedStatus(b.status)).length,
    cancelled: bookings.filter((b) => isCancelledStatus(b.status)).length,
  }), [bookings]);

  const openCancel = (b: Booking) => {
    setCancelError("");
    setCancelTarget(b);
  };

  const cancelBooking = async () => {
    if (!cancelTarget) return;

    const headers = authHeaders();
    if (!headers) {
      setCancelError("Please open My Home again.");
      return;
    }

    setCancelLoading(true);
    setCancelError("");

    try {
      const response = await axios.post<{
        includedFullDayRestored?: boolean;
      }>(`${apiBase}/api/bookings/cancel/${cancelTarget._id}`, null, { headers });

      setBookings((prev) =>
        prev.map((b) =>
          b._id === cancelTarget._id ? { ...b, status: "cancelled" } : b
        )
      );
      // Whether an included Full Day came back is the one thing a customer
      // needs to be told at this moment, and the answer is not always yes.
      if (isFullDayVisit(cancelTarget)) {
        setFullDayCancelNotice(
          response.data?.includedFullDayRestored
            ? "Your included Full Day is available again for this billing period."
            : ""
        );
      }
      setCancelTarget(null);
    } catch (e: unknown) {
      const error = e as { response?: { data?: { message?: string } }; message?: string };
      const msg =
        error?.response?.data?.message || error?.message || "Failed to cancel. Please call us.";
      setCancelError(msg);
    } finally {
      setCancelLoading(false);
    }
  };

  const handleDetailsSaved = (updated: Booking) => {
    setBookings((prev) =>
      prev.map((booking) =>
        booking._id === updated._id ? { ...booking, ...updated } : booking
      )
    );
  };

  return (
    <div className="w-full">
      {/* Header */}
      <div className="mb-5">
        <h2 className="text-[21px] font-bold text-[#313234]" id={inAccount ? "acct-visits" : undefined}>
          {inAccount ? "Your visits" : "My Visits"}
        </h2>
        <p className="text-[13px] text-[#6A6D71] mt-0.5">
          {inAccount ? "Edit, reschedule or cancel upcoming visits" : "Upcoming and past home visits"}
        </p>
      </div>

      {movedNotice ? (
        <div className="mb-5 rounded-[8px] border border-[#D9E7D2] bg-[#F4F9F1] px-4 py-3" role="status" data-resched-done>
          <p className="text-[13.5px] font-semibold text-[#1E4620]">{movedNotice}</p>
        </div>
      ) : null}

      {paymentFor ? (
        <div
          className={`mb-5 rounded-[8px] border px-4 py-3 ${paymentFor.notice.tone === "ok" ? "border-[#D9E7D2] bg-[#F4F9F1]" : paymentFor.notice.tone === "attention" ? "border-amber-200 bg-amber-50" : "border-[#E0E6F5] bg-white"}`}
          role="status"
          aria-live="polite"
          data-upgrade-notice={paymentFor.notice.tone}
          data-payment-state={paymentFor.notice.state}
        >
          <p className={`text-[13.5px] font-semibold ${paymentFor.notice.tone === "ok" ? "text-[#1E4620]" : paymentFor.notice.tone === "attention" ? "text-amber-800" : "text-[#313234]"}`}>
            {paymentFor.notice.text}
          </p>
          {paymentFor.notice.action ? (
            <button
              type="button"
              className="mt-2.5 inline-flex min-h-[max(44px,var(--tap,44px))] items-center rounded-[8px] border border-[#D5DDF0] bg-white px-4 text-[13.5px] font-semibold text-[#2F55D4] hover:bg-[#F5F8FF]"
              data-action={paymentFor.notice.action === "retry" ? "payment-check-again" : "payment-reopen"}
              onClick={() => {
                if (paymentFor.notice.action === "retry") {
                  setPaymentFor({ bookingId: paymentFor.bookingId, notice: paymentNotice(null), status: null });
                  setPaymentCheck((n) => n + 1);
                  return;
                }
                setUpgradeReturnedUnpaid(true);
                setUpgradeTarget(paymentFor.bookingId);
                setPaymentFor(null);
              }}
            >
              {paymentFor.notice.actionLabel}
            </button>
          ) : null}
        </div>
      ) : null}

      {linkedNotice ? (
        <div className="mb-5 rounded-[8px] border border-[#E0E6F5] bg-white px-4 py-3" role="status" data-guest-linked="">
          <p className="text-[13.5px] font-semibold text-[#313234]">{linkedNotice}</p>
        </div>
      ) : null}

      {fullDayCancelNotice ? (
        <div className="mb-5 rounded-[8px] border border-[#D9E7D2] bg-[#F4F9F1] px-4 py-3">
          <p className="text-[13.5px] font-semibold text-[#1E4620]">
            {fullDayCancelNotice}
          </p>
        </div>
      ) : null}

      {/* CTA strip */}
      {inAccount ? null : <div className="bg-white border border-[#E0E6F5] rounded-[8px] p-4 mb-5 flex flex-col sm:flex-row sm:items-center gap-4 justify-between">
        <div>
          <div className="text-[14px] font-semibold text-[#313234]">Questions or changes?</div>
          <div className="text-[13px] text-[#6A6D71] mt-0.5">
            Paid visits, including a purchased Full Day, are changed by phone. Call{" "}
            <a className="text-[#306EEC] font-semibold" href="tel:631-599-1363">
              631-599-1363
            </a>{" "}
            and we&apos;ll help right away.
          </div>
        </div>
      </div>}

      {/* Status filter tabs */}
      {!loading && !error && (
        <div className="flex gap-1.5 mb-4 overflow-x-auto scrollbar-none pb-0.5">
          {FILTER_TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setFilter(t.key)}
              className={`flex-shrink-0 flex items-center gap-1.5 px-3.5 py-2 rounded-[6px] text-[13px] font-semibold transition ${
                filter === t.key
                  ? "bg-[#306EEC] text-white"
                  : "bg-white border border-[#E0E6F5] text-[#6A6D71] hover:text-[#313234] hover:border-[#C7D9FF]"
              }`}
            >
              {t.label}
              <span className={`text-[11px] font-bold px-1.5 py-0.5 rounded-[6px] ${
                filter === t.key ? "bg-white/20 text-white" : "bg-[#EEF2FF] text-[#6A6D71]"
              }`}>
                {counts[t.key]}
              </span>
            </button>
          ))}
        </div>
      )}

      {/* States */}
      {loading && (
        <div className="flex items-center gap-3 py-8 justify-center text-[#6A6D71]">
          <div className="w-5 h-5 border-2 border-[#306EEC] border-t-transparent rounded-full animate-spin" />
          <span className="text-[14px]">Loading your visits...</span>
        </div>
      )}

      {!loading && error && (
        <div className="bg-red-50 border border-red-200 rounded-[8px] p-4 text-[14px] text-red-700">
          {error}
        </div>
      )}

      {!loading && !error && filtered.length === 0 && (
        <div className="bg-white border border-[#E0E6F5] rounded-[8px] p-8 text-center">
          <div className="mb-3 text-[26px] text-[#306EEC]">Visit</div>
          {/*
           * Keyed off the real total rather than the tab, because the default
           * tab is Active now: a member with no visits at all would otherwise
           * be told there are no active visits and sent to a full history that
           * is also empty.
           */}
          <div className="text-[15px] font-semibold text-[#313234] mb-1">
            {bookings.length === 0 ? "No visits yet" : `No ${filter} visits`}
          </div>
          <div className="text-[13px] text-[#6A6D71]">
            {bookings.length === 0
              ? "Your visit history will appear here once you book."
              : `Switch to \"All\" to see your full history.`}
          </div>
          {bookings.length === 0 && (
            <a
              href="/book?visit=membership"
              className="inline-flex items-center justify-center mt-4 px-5 py-2.5 rounded-[8px] bg-[#306EEC] text-white font-semibold text-[13px] hover:bg-[#2557C7] transition"
            >
              Book a visit
            </a>
          )}
        </div>
      )}

      {!loading && !error && filtered.length > 0 && (
        <div className="space-y-3">
          {visible.map((b) => (
            <BookingCard
              key={b._id}
              booking={b}
              me={me}
              onCancelClick={openCancel}
              onDetailsSaved={handleDetailsSaved}
              onRescheduleClick={(target) => {
                setMovedNotice("");
                setRescheduleTarget(target);
              }}
              onUpgradeClick={(target) => {
                setUpgradeReturnedUnpaid(false);
                setUpgradeTarget(target._id);
              }}
              cancelLoading={cancelLoading && cancelTarget?._id === b._id}
            />
          ))}

          {hiddenCount > 0 && (
            <button
              type="button"
              onClick={() => setHistoryExpanded(true)}
              className="inline-flex min-h-[44px] w-full items-center justify-center rounded-[8px] border border-[#E0E6F5] bg-white px-4 text-[14px] font-semibold text-[#306EEC] transition hover:border-[#C7D9FF] hover:bg-[#F8FAFF]"
            >
              Show all {filtered.length}
            </button>
          )}

          {historyExpanded && filtered.length > previewCount && (
            <button
              type="button"
              onClick={() => setHistoryExpanded(false)}
              className="inline-flex min-h-[44px] w-full items-center justify-center rounded-[8px] border border-[#E0E6F5] bg-white px-4 text-[14px] font-semibold text-[#6A6D71] transition hover:border-[#C7D9FF] hover:text-[#313234]"
            >
              Show less
            </button>
          )}
        </div>
      )}

      {/* Book new visit footer */}
      {!loading && !error && bookings.length > 0 && (
        <div className="mt-5 text-[13px] text-[#6A6D71] text-center">
          Need a new visit?{" "}
          <a className="text-[#306EEC] font-semibold hover:underline" href="/book?visit=membership">
            Book another visit
          </a>
        </div>
      )}

      {upgradeTarget ? (
        <UpgradeVisitSheet
          bookingId={upgradeTarget}
          open
          returnedUnpaid={upgradeReturnedUnpaid}
          onClose={() => {
            setUpgradeTarget(null);
            setUpgradeReturnedUnpaid(false);
          }}
        />
      ) : null}

      {rescheduleTarget ? (
        <RescheduleSheet
          bookingId={rescheduleTarget._id}
          currentLabel={formatNY(rescheduleTarget.date)}
          onClose={() => setRescheduleTarget(null)}
          onMoved={(moved) => {
            setBookings((prev) =>
              prev.map((b) => (b._id === moved._id ? { ...b, date: String(moved.date), status: moved.status || b.status } : b))
            );
            setMovedNotice(`Your visit is now ${formatNY(String(moved.date))}. We emailed you the new time.`);
            setRescheduleTarget(null);
          }}
        />
      ) : null}

      <CancelModal
        open={!!cancelTarget}
        booking={cancelTarget}
        loading={cancelLoading}
        error={cancelError}
        onClose={() => {
          if (!cancelLoading) {
            setCancelTarget(null);
            setCancelError("");
          }
        }}
        onConfirm={cancelBooking}
      />
    </div>
  );
}
