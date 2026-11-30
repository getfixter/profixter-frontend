/**
 * What a homeowner has chosen on the membership purchase path (/join), kept in
 * this browser for 24 hours so the plan, the visit time and the details
 * survive a refresh, Back, the sign-in detour and a canceled Stripe page.
 *
 * Its own key (never pf_handyman_draft): the homepage booker and the old
 * welcome flow wrote that one, and sharing it once brought back other
 * people's old choices (home-booker-fresh-start). Cleared on a confirmed
 * payment. Contact details stay on this device only and are sent to our API
 * when the account is completed, never to analytics.
 */
import type { Cycle, PlanId } from "@/lib/membership-catalog";

export type JoinAddress = {
  line1: string;
  unit?: string;
  city: string;
  state: string;
  zip: string;
  placeId?: string;
  lat?: number | null;
  lng?: number | null;
};

export type JoinDraft = {
  plan: PlanId;
  cycle: Cycle;
  date: string;
  time: string;
  /** The time was tapped (not the calendar's own preselection). */
  timeTapped: boolean;
  holdToken: string;
  holdFor: string;
  holdExpiresAt: string;
  address: JoinAddress | null;
  addressId: string;
  note: string;
  name: string;
  phone: string;
  email: string;
  /** The server's saved visit for this exact time and home (reused instead of saving a second one). */
  draftId: string;
  draftFor: string;
  /** They left for sign-in / sign-up from the details step (account_ready on return). */
  accountPending: boolean;
  updatedAt: number;
};

const KEY = "pf_join";
const TTL_MS = 24 * 60 * 60 * 1000;

export const EMPTY_JOIN: JoinDraft = {
  plan: "plus",
  cycle: "monthly",
  date: "",
  time: "",
  timeTapped: false,
  holdToken: "",
  holdFor: "",
  holdExpiresAt: "",
  address: null,
  addressId: "",
  note: "",
  name: "",
  phone: "",
  email: "",
  draftId: "",
  draftFor: "",
  accountPending: false,
  updatedAt: 0,
};

export function loadJoinDraft(): JoinDraft | null {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as JoinDraft;
    if (!d || Date.now() - Number(d.updatedAt || 0) > TTL_MS) {
      window.localStorage.removeItem(KEY);
      return null;
    }
    return { ...EMPTY_JOIN, ...d };
  } catch {
    return null;
  }
}

export function saveJoinDraft(d: JoinDraft) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ ...d, updatedAt: Date.now() }));
  } catch {
    /* blocked storage: the page still works until it is closed */
  }
}

export function clearJoinDraft() {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    /* nothing to clear */
  }
}
