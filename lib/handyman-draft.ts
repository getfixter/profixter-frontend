"use client";

import { loadPhotos, savePhotos } from "./booking-draft";

/**
 * The Book a Handyman draft: what the customer described, where, and when.
 *
 * It has to outlive everything between describing the job and paying for it:
 * signing in or registering (a full page), a Stripe checkout and the trip back,
 * a refresh, a recoverable payment error. So the text lives in localStorage
 * (survives a new tab from an email sign-in code, too) and the photos in
 * IndexedDB (lib/booking-draft, slot "handyman"). It expires after a day.
 *
 * The chosen time is held for 20 minutes once they reach sign-in or Step 4
 * (POST /api/bookings/hold); holdToken proves the hold is theirs and is sent
 * with the booking, which takes the time over. The server re-checks the time
 * then either way, so an expired hold costs nothing but the guarantee.
 */

const KEY = "pf_handyman_draft";
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const HANDYMAN_PHOTO_SLOT = "handyman";

export type DraftAddress = {
  line1: string;
  unit?: string;
  city: string;
  state: string;
  zip: string;
  placeId?: string;
  lat?: number | null;
  lng?: number | null;
};

export type HandymanDraft = {
  task: string;
  /** An address already on the account, when signed in. */
  addressId: string;
  /** A typed address, before it is saved to the account. */
  address: DraftAddress | null;
  date: string;
  time: string;
  /** Contact from the Free Visit form, when they switched over from it. */
  name: string;
  phone: string;
  email: string;
  photoCount: number;
  /** One id per press of Pay; kept until checkout opens so a retry reuses it. */
  clientRequestId: string;
  /** The choice they made at Step 4, so a return from Stripe lands back there. */
  choice: "" | "member" | "one_time" | "membership" | "full_day";
  /** The day a Full Day is booked for (its own availability: a whole day, not the time picked first). */
  fullDayDate?: string;
  plan: string;
  /** Monthly or annual, for the membership chosen at Step 4. */
  cycle?: "monthly" | "annual";
  /** The visit saved on the server for the membership checkout; the Stripe webhook books it. */
  firstVisitDraftId?: string;
  /** The held booking a One-Time checkout created, to release if they come back without paying. */
  pendingBookingId: string;
  /** Their sign-in hold ("<id>.<secret>"), the time it holds ("YYYY-MM-DD HH:mm") and when it lapses (ISO). */
  holdToken: string;
  holdFor: string;
  holdExpiresAt: string;
  /**
   * They pressed Continue on this time. The picker chooses the earliest opening
   * for them, which on its own is a suggestion, not a decision: only a confirmed
   * time is held or skipped past on the way back from signing in.
   */
  timeConfirmed?: boolean;
  updatedAt: number;
};

export const EMPTY_HANDYMAN_DRAFT: HandymanDraft = {
  task: "",
  addressId: "",
  address: null,
  date: "",
  time: "",
  name: "",
  phone: "",
  email: "",
  photoCount: 0,
  clientRequestId: "",
  choice: "",
  plan: "",
  cycle: "monthly",
  pendingBookingId: "",
  holdToken: "",
  holdFor: "",
  holdExpiresAt: "",
  timeConfirmed: false,
  updatedAt: 0,
};

export function loadHandymanDraft(): HandymanDraft | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as HandymanDraft;
    if (!parsed?.updatedAt || Date.now() - parsed.updatedAt > MAX_AGE_MS) {
      localStorage.removeItem(KEY);
      return null;
    }
    return { ...EMPTY_HANDYMAN_DRAFT, ...parsed };
  } catch {
    return null;
  }
}

export function saveHandymanDraft(draft: Partial<HandymanDraft>): number {
  const updatedAt = Date.now();
  try {
    const current = loadHandymanDraft() || EMPTY_HANDYMAN_DRAFT;
    localStorage.setItem(KEY, JSON.stringify({ ...current, ...draft, updatedAt }));
  } catch {
    /* private mode or full storage: the draft is lost, the page still works */
  }
  return updatedAt;
}

/**
 * Write the whole draft, dropping whatever was stored before (no merge). For a
 * fresh start that must not inherit an older draft's time, hold or home: the
 * homepage booker's first answer, and the Free Visit handing over what was typed.
 */
export function replaceHandymanDraft(draft: Partial<HandymanDraft>): number {
  const updatedAt = Date.now();
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...EMPTY_HANDYMAN_DRAFT, ...draft, updatedAt }));
  } catch {
    /* ignore */
  }
  return updatedAt;
}

/*
 * The homepage booker (2026-11-22). Every fresh homepage visit opens it empty
 * on Step 1: the stored draft may be the welcome flow's (same key) or a visit
 * from hours ago. Coming back in the same tab (browser Back, or a reload) to
 * answers the homepage booker wrote itself brings them back. This tab's mark
 * is the updatedAt of the homepage's last write, so a later write by the
 * welcome flow or /book/handyman no longer matches.
 */
const HOME_MARK = "pf_handyman_home_wrote";

export function markHomeDraft(updatedAt: number) {
  try {
    sessionStorage.setItem(HOME_MARK, String(updatedAt));
  } catch {
    /* ignore */
  }
}

/**
 * The stored draft, if this tab's homepage booker started it - including
 * what the later steps (/book/handyman) added to it since. Mobile redesign
 * (2026-12): the homepage is step one of the booking, so Back from the
 * address or account step must find the job, time and address, not a blank
 * calendar whose auto-picked time then overwrote them. A draft from another
 * tab or an older visit carries no mark of this tab and is still left alone.
 */
export function loadOwnHomeDraft(): HandymanDraft | null {
  const saved = loadHandymanDraft();
  try {
    const mark = Number(sessionStorage.getItem(HOME_MARK) || 0);
    return saved && mark > 0 && Number(saved.updatedAt || 0) >= mark ? saved : null;
  } catch {
    return null;
  }
}

let lastPopstate = 0;
if (typeof window !== "undefined") window.addEventListener("popstate", () => (lastPopstate = Date.now()));

/** This page view is a return (browser Back/Forward or a reload), not a fresh visit. */
export function cameBack(): boolean {
  if (Date.now() - lastPopstate < 4000) return true;
  try {
    const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    return Boolean(nav && (nav.type === "back_forward" || nav.type === "reload") && performance.now() < 15000);
  } catch {
    return false;
  }
}

export async function saveHandymanPhotos(files: File[]) {
  await savePhotos(files, HANDYMAN_PHOTO_SLOT);
}

export async function loadHandymanPhotos(): Promise<File[]> {
  return loadPhotos(HANDYMAN_PHOTO_SLOT);
}

export async function clearHandymanDraft() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
  await savePhotos([], HANDYMAN_PHOTO_SLOT);
}

export function newClientRequestId() {
  const random = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID().replace(/-/g, "") : Math.random().toString(36).slice(2);
  return `hb${Date.now().toString(36)}${random}`.slice(0, 48);
}
