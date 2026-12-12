"use client";

import { ChevronLeftIcon } from "@heroicons/react/24/outline";
import "./booking4.css";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import API from "@/lib/api";
import { checkoutTracking } from "@/lib/meta";
import { referralField } from "@/lib/referral";
import AddressField, { type AddressValue, type ServiceAreaState } from "@/app/components/address/AddressField";
import { useContactCompletion } from "@/app/components/auth/ContactCompletion";
import ConfirmEmailOffer from "@/app/components/auth/ConfirmEmailOffer";
import { useAuth } from "@/lib/useAuth";
import { addHome, missingContact } from "@/lib/auth2";
import {
  bookIncludedFullDay,
  createBooking,
  createFullDayCheckout,
  createOneTimeVisitCheckout,
  getFullDayAvailability,
  getFullDayConfig,
  getFullDayEligibility,
  getOneTimeVisitConfig,
  type FullDayAvailabilityDay,
  type FullDayEligibility,
} from "@/lib/booking-service";
import { PLAN_DETAILS } from "@/lib/stripe-links";
import { trackEvent, trackInitiateCheckout } from "@/lib/analytics";
import {
  EMPTY_HANDYMAN_DRAFT,
  clearHandymanDraft,
  cameBack,
  loadHandymanDraft,
  loadOwnHomeDraft,
  markHomeDraft,
  replaceHandymanDraft,
  loadHandymanPhotos,
  newClientRequestId,
  saveHandymanDraft,
  saveHandymanPhotos,
  type HandymanDraft,
} from "@/lib/handyman-draft";
import LoyaltyEarnedPopup from "./LoyaltyEarnedPopup";
import InstallAppCard from "@/app/components/pwa/InstallAppCard";
import SlotPicker, { formatTime12, formatWhen } from "./SlotPicker";
import PhotoPicker from "./PhotoPicker";
import WelcomeOfferBanner from "@/app/components/membership/WelcomeOfferBanner";
import { WELCOME_OFFER_ERROR_CODES, formatCents, offerPrice, useWelcomeOffer } from "@/lib/welcome-offer";
import HoldCountdown from "./HoldCountdown";
import { useServiceTextsOptIn } from "@/app/components/booking/ServiceTextsOptIn";
import { afterLayout, revealFirstError, scrollBehavior } from "@/lib/form-guide";
import { abandonGuestCheckout } from "@/lib/guest-checkout";
import { clarityBookingEvent } from "@/lib/clarity";
import { announceBookingSucceeded } from "@/lib/booking-events";

/* Annual members pay for ten months and get twelve (as on the plans page; Stripe holds the real price). */
const ANNUAL_MONTHS_CHARGED = 10;
const PLAN_IDS: string[] = PLAN_DETAILS.map((p) => p.id);

/*
 * Book a Handyman (Customer Experience 4.0).
 *
 *   1. What needs doing - the job, the address, optional photos
 *   2. When - a real open time, held for them from here (POST /api/bookings/hold)
 *   3. Your details - signed out only: name, mobile, email (2026-11-17: no
 *      account needed to pay for a One-Time Visit; "I have an account" stays
 *      one tap away). Signed in, this step does not exist.
 *   4. How to book - the member's included visit, a One-Time Visit, or a
 *      membership. A guest pays for a One-Time Visit as a guest
 *      (lib/guest-checkout, BackEnd routes/guestBookings); a membership belongs
 *      to an account, so choosing one asks for the account here, with
 *      everything typed kept.
 *   5. Pay (Stripe) - then the request waits for the owner's approval
 *
 * The draft (lib/handyman-draft) survives sign-in, Stripe and back, a refresh
 * and a failed payment. Step 2 opens on the earliest opening already chosen
 * (Customer Experience 4.2); nothing is held until they press Continue. Every money rule is the server's: one checkout per
 * press (clientRequestId), the slot held while paying, no second membership for
 * a home, the member seven-day lead time.
 *
 * Membership first visit (2026-11-03): somebody without a membership books
 * the job and the time first, then picks a plan (monthly or annual) and pays.
 * Before Stripe opens, the visit (job, home, photos, time, hold) is saved on
 * the server (POST /api/bookings/first-visit-draft) and the checkout names it;
 * the Stripe webhook books it when the payment is confirmed, whether or not
 * the customer comes back (BackEnd utils/membershipFirstVisitFulfillment.js).
 * Back here, the page only shows what the server made - or, if the webhook is
 * slow, asks the server to finish it once Stripe says paid. The new
 * membership's first visit is not held to the member seven days.
 * `intent="membership"` (and /book/handyman?membership=<plan>&cycle=) opens
 * with the membership chosen.
 *
 * `embedded`: the same flow inside the homepage's booking panel
 * (home/HomeBookingPanel) - no h1 (the page has its own), drawn compact. Signing
 * in and both checkouts still return to /book/handyman, where the saved draft
 * picks up exactly where the homepage left it.
 */

const TZ = "America/New_York";
const MEMBER_LEAD_DAYS = 7;

/*
 * The mobile redesign (2026-12) puts the time first, as on the homepage:
 *   1. When and what - the live calendar and the job description (the
 *      homepage shows exactly this step; "Continue booking" brings the draft here)
 *   2. Where - the address and optional photos
 *   3. Account - signed out only: create one or sign in (everything is kept)
 *   4. Service - One-Time Visit, Membership or Full Day (a member home: its
 *      included visit, or a Full Day), each re-checked against its own rules
 *   5. Review and pay
 * Guests no longer pay without an account here; /visit/<token> links and the
 * guest endpoints keep working for checkouts already made.
 */
type Step = 1 | 2 | 3 | 4 | 5;
type Choice = "" | "member" | "one_time" | "membership" | "full_day";
const STEP_TITLES: Record<Step, string> = {
  1: "Pick a time",
  2: "Where is the job?",
  3: "Create your account",
  4: "Choose your service",
  5: "Review and pay",
};
type FullDayState = { price: number | null; hours: number; included: boolean; checking: boolean; days: FullDayAvailabilityDay[]; error: string };

function todayNY() {
  return new Date().toLocaleDateString("en-CA", { timeZone: TZ });
}
function addDays(ymd: string, n: number) {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n, 12)).toISOString().slice(0, 10);
}
/** The instant a New York wall-clock time is, as ISO. */
function nyIso(date: string, time: string) {
  const guess = new Date(`${date}T${time}:00Z`);
  const shown = new Date(guess.toLocaleString("en-US", { timeZone: TZ }));
  const offset = guess.getTime() - shown.getTime();
  return new Date(guess.getTime() + offset).toISOString();
}
/*
 * One tap instead of typing (Customer Experience 4.2). From the jobs customers
 * book most (lib/profixter-data TASK_MIX). A tap adds its sentence on its own
 * line - never replacing what is there, never twice - and the text stays theirs
 * to edit. Each is at least three words, the description's minimum.
 */
const JOB_SHORTCUTS: Array<{ label: string; text: string }> = [
  { label: "Replace faucet", text: "Replace an existing faucet." },
  { label: "Fix door", text: "Fix a door that sticks or won't latch." },
  { label: "Light fixture", text: "Install a light fixture." },
  { label: "Patch drywall", text: "Patch and repair drywall." },
  { label: "Replace outlet", text: "Replace an outlet or switch." },
  { label: "Fix cabinet", text: "Fix a cabinet door or hinge." },
  { label: "Showerhead", text: "Replace a showerhead." },
  { label: "Install shelves", text: "Install wall shelves." },
  { label: "Paint touch-up", text: "Touch up paint on walls or trim." },
];
const hasTask = (task: string, text: string) => task.toLowerCase().includes(text.toLowerCase().replace(/\.$/, ""));
function addTask(task: string, text: string) {
  if (hasTask(task, text)) return task;
  const kept = task.replace(/\s+$/, "");
  return kept ? `${kept}\n${text}` : text;
}

function words(text: string) {
  return text.trim().split(/\s+/).filter(Boolean).length;
}
function sameAddress(a: { line1?: string; zip?: string }, b: { line1?: string; zip?: string }) {
  const norm = (v?: string) => String(v || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  return norm(a.line1) === norm(b.line1) && norm(a.zip) === norm(b.zip);
}

export default function HandymanBooker({
  embedded = false,
  fromFreeVisit = false,
  intent,
}: { embedded?: boolean; fromFreeVisit?: boolean; intent?: "membership" } = {}) {
  const router = useRouter();
  const params = useSearchParams();
  const { user, isLoading, refreshUser } = useAuth();
  const { ensureContact, contactSheet } = useContactCompletion();
  // The optional, unticked "Text me about my visits" (consent sms_service.booking.v1), saved only once the booking goes through.
  const { serviceTextsOptIn, applyServiceTextsOptIn } = useServiceTextsOptIn();

  const [ready, setReady] = useState(false);
  const [step, setStep] = useState<Step>(1);
  const [draft, setDraft] = useState<HandymanDraft>(EMPTY_HANDYMAN_DRAFT);
  const [photos, setPhotos] = useState<File[]>([]);
  const [typedAddress, setTypedAddress] = useState<AddressValue | null>(null);
  // Typed into the address box but not picked from the list yet (AddressField onPendingText).
  const [addressText, setAddressText] = useState("");
  const [addressMode, setAddressMode] = useState<"lookup" | "manual">("lookup");
  const [area, setArea] = useState<ServiceAreaState>("unknown");
  const [useNewAddress, setUseNewAddress] = useState(false);
  const [choice, setChoice] = useState<Choice>("");
  const [plan, setPlan] = useState("basic");
  const [cycle, setCycle] = useState<"monthly" | "annual">("monthly");
  const [price, setPrice] = useState<number | null>(null);
  const [banner, setBanner] = useState<{ tone: "info" | "warn" | "ok"; text: string } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<null | { when: string; pending?: boolean; draftId?: string; kind?: "member" | "membership_first" | "full_day" }>(null);
  // Still asking the server whether a paid first visit is booked (the "See my visits" button waits for the answer).
  const [checkingVisit, setCheckingVisit] = useState(false);
  const [memberLead, setMemberLead] = useState(false);
  const [fd, setFd] = useState<FullDayState>({ price: null, hours: 8, included: false, checking: false, days: [], error: "" });
  // Sent back from Review to change one thing: return there, not through every step again.
  const backTo = useRef<Step | null>(null);
  // Step 4 shows a member's included Full Day as Included (or says this month's is used) before they choose.
  const [fdUsed, setFdUsed] = useState(false);
  const [taskFocused, setTaskFocused] = useState(false);
  const pressing = useRef(false);
  const resumed = useRef(false);
  const started = useRef(false);
  /* First touch of the booker: the start of this funnel (Clarity; counted once per page). */
  const markStarted = () => {
    if (started.current) return;
    started.current = true;
    clarityBookingEvent("booking_started", "handyman");
  };
  const rootRef = useRef<HTMLDivElement>(null);

  /*
   * The homepage booker opens empty (2026-11-22): the stored draft is often the
   * welcome flow's (same key) or a visit from hours ago, which reopened it on
   * Step 4 with an old time. Until its first answer, storage still holds that
   * older draft, so the first save replaces it rather than merging into it (an
   * old hold, home or time must not come back on /book/handyman after sign-in).
   * Handed over from the Free Visit tab, or a return to this tab's own answers
   * (browser Back, reload), it picks the draft up as before.
   */
  const homeFresh = useRef(embedded && !fromFreeVisit);
  const persist = useCallback(
    (whole: HandymanDraft) => {
      const at = homeFresh.current ? replaceHandymanDraft(whole) : saveHandymanDraft(whole);
      homeFresh.current = false;
      if (embedded) markHomeDraft(at);
    },
    [embedded]
  );

  const update = useCallback((patch: Partial<HandymanDraft>) => {
    setDraft((prev) => {
      const next = { ...prev, ...patch };
      persist(next);
      return next;
    });
  }, [persist]);

  /* Restore the draft (and its photos) once. */
  useEffect(() => {
    let alive = true;
    (async () => {
      const saved = !embedded || fromFreeVisit ? loadHandymanDraft() : cameBack() ? loadOwnHomeDraft() : null;
      if (saved) homeFresh.current = false;
      const savedPhotos = saved?.photoCount ? await loadHandymanPhotos() : [];
      if (!alive) return;
      if (saved) {
        setDraft(saved);
        setChoice(saved.choice || "");
        if (saved.plan) setPlan(saved.plan);
        if (saved.cycle === "annual") setCycle("annual");
        if (saved.address) {
          setTypedAddress({ ...saved.address, unit: saved.address.unit || "", placeId: saved.address.placeId || "", lat: saved.address.lat ?? null, lng: saved.address.lng ?? null, formatted: [saved.address.line1, saved.address.city, saved.address.state, saved.address.zip].filter(Boolean).join(", "), verified: Boolean(saved.address.placeId) });
          setUseNewAddress(true);
        }
      }
      setPhotos(savedPhotos);
      // Came to book a membership (a plan button, or the membership booking tab): it is chosen at Step 4.
      const wantPlan = String(params.get("membership") || "").toLowerCase();
      if (intent === "membership" || PLAN_IDS.includes(wantPlan)) {
        const nextPlan = PLAN_IDS.includes(wantPlan) ? wantPlan : saved?.plan || "basic";
        const wantCycle = params.get("cycle");
        const nextCycle: "monthly" | "annual" = wantCycle === "annual" ? "annual" : wantCycle === "monthly" ? "monthly" : saved?.cycle || "monthly";
        setChoice("membership");
        setPlan(nextPlan);
        setCycle(nextCycle);
        saveHandymanDraft({ choice: "membership", plan: nextPlan, cycle: nextCycle });
      }
      setReady(true);
      trackEvent("handyman_booking_viewed", { resumed: Boolean(saved) });
    })();
    getOneTimeVisitConfig()
      .then((c) => alive && setPrice(c.enabled ? Math.round(c.priceCents / 100) : null))
      .catch(() => alive && setPrice(99));
    getFullDayConfig()
      .then((c) => alive && setFd((f) => ({ ...f, price: c.enabled ? Math.round(c.priceCents / 100) : null, hours: c.approximateHours || 8 })))
      .catch(() => alive && setFd((f) => ({ ...f, price: 499 })));
    return () => {
      alive = false;
    };
    // Once, on arrival: the draft, and the plan the customer came for.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!ready) return;
    // A fresh homepage booker leaves the stored draft (and its photos) alone until they add something.
    if (homeFresh.current) {
      if (!photos.length) return;
      setDraft((prev) => {
        const next = { ...prev, photoCount: photos.length };
        persist(next);
        return next;
      });
    } else {
      const at = saveHandymanDraft({ photoCount: photos.length });
      if (embedded) markHomeDraft(at);
    }
    void saveHandymanPhotos(photos);
  }, [photos, ready, persist, embedded]);

  /*
   * The option, plan and billing they chose live in the draft too. They are
   * their own state, and every update() saves the whole draft, so a draft that
   * did not carry them wrote an empty choice over the plan picked on the plans
   * page (Choose Plus, then a time, then sign-up came back to "Choose an
   * option" with no plan). Kept in step here, the next save (holding the
   * time, going to sign up) carries them. Only the working copy: writing
   * storage from here would bring back a draft just cleared after booking.
   */
  useEffect(() => {
    if (!ready) return;
    setDraft((prev) => (prev.choice === choice && prev.plan === plan && prev.cycle === cycle ? prev : { ...prev, choice, plan, cycle }));
  }, [ready, choice, plan, cycle]);

  const homes = useMemo(() => user?.addresses || [], [user]);
  const selectedHome = homes.find((h) => h._id === draft.addressId) || null;
  const isMemberHome = Boolean(selectedHome?.hasActiveSubscription);
  // The first visit of a membership bought after booking it: any open time, not the member seven days.
  const exemptHome = Boolean(selectedHome?.firstVisitExempt);
  const earliestMember = addDays(todayNY(), MEMBER_LEAD_DAYS);
  // A member home books only its included visit, so it only sees times that visit can take.
  const memberCalendar = memberLead || (isMemberHome && !exemptHome);
  // The new-customer welcome offer, for the home being booked (the server decides; this only shows it).
  const offerHome = selectedHome ? { addressId: selectedHome._id } : draft.address ? { line1: draft.address.line1, zip: draft.address.zip } : null;
  const offer = useWelcomeOffer(Boolean(user) && step >= 4 && !isMemberHome, offerHome);
  const planCents = (id: string, fallback: number) => offer.plans[id]?.monthlyCents ?? fallback * 100;
  const chosenOffer = offerPrice(offer, plan, cycle);
  // The Membership card's "from" price: the lowest plan, on the cycle shown.
  const teaserOffer = offerPrice(offer, "basic", cycle);
  /* The plan's price this cycle, in cents: the server's own when it sent them, else the published price. */
  const cycleCents = (id: string, monthly: number) =>
    cycle === "annual" ? (offer.plans[id]?.annualCents ?? monthly * ANNUAL_MONTHS_CHARGED * 100) : planCents(id, monthly);
  /* A changed day or time is a new suggestion until they press Continue on it. */
  const onWhen = useCallback(
    (w: { date: string; time: string }) =>
      setDraft((prev) => {
        if (prev.date === w.date && prev.time === w.time) return prev;
        const next = { ...prev, date: w.date, time: w.time, timeConfirmed: false };
        persist(next);
        return next;
      }),
    [persist]
  );

  /* Where to start once we know who they are. */
  useEffect(() => {
    if (!ready || isLoading || resumed.current) return;
    resumed.current = true;
    const canceled = params.get("canceled");
    const resume = params.get("resume");
    if (params.get("from") === "free-visit" || fromFreeVisit) setBanner({ tone: "info", text: "Your details came with you. Tell us what needs doing." });
    if (canceled === "1") {
      const id = params.get("booking_id") || draft.pendingBookingId;
      if (id && user) API.post(`/api/bookings/one-time/${id}/abandon`).catch(() => undefined);
      // A guest's checkout is released by the press's own id, which only this browser has.
      else if (id && draft.clientRequestId) void abandonGuestCheckout(id, draft.clientRequestId);
      update({ pendingBookingId: "", clientRequestId: "" });
      setBanner({ tone: "warn", text: "Checkout canceled. Nothing was charged, and your details are saved." });
    }
    if (canceled === "membership") setBanner({ tone: "warn", text: "Membership checkout canceled. Nothing was charged." });
    const hasTask = words(draft.task) >= 3;
    const hasPlace = Boolean(draft.addressId || draft.address);
    const hasJob = hasTask && hasPlace;
    // A time the picker chose for them is a suggestion; only one they pressed Continue on counts.
    const hasTime = Boolean(draft.date && draft.time) && Boolean(draft.timeConfirmed || draft.holdToken);
    // A member home books its included visit, which the time picked before
    // signing in may be too soon for: say so now, not after a press.
    const tooSoonForMember = Boolean(user && isMemberHome && !exemptHome && hasTime && draft.date < earliestMember && resume !== "membership" && draft.choice !== "full_day");
    if (embedded) {
      // The homepage shows only the first step; "Continue booking" opens the rest at /book/handyman.
    } else if (tooSoonForMember) {
      dropHold();
      update({ time: "", timeConfirmed: false });
      setBanner({ tone: "info", text: "We picked the next open time for your visit. Change it if you like - your job and address are saved." });
      // Continue goes on to Choose your service: the address is already known, never asked again.
      if (hasPlace) backTo.current = 4;
      setStep(1);
    } else if (hasTask && hasTime && hasPlace) {
      // Signed in: choose a service, or straight to Review when one is already chosen (a plan button, or back from Stripe).
      if (user) setStep(draft.choice && (canceled || resume || draft.choice === "membership" || params.get("membership")) ? 5 : 4);
      else setStep(3);
    } else if (hasTask && hasTime) setStep(2);
    if (user && !embedded && draft.choice === "full_day" && hasJob) void checkFullDay();
    // Back from signing in: keep holding their time (extends it, or holds it
    // afresh if it lapsed). Not after a checkout - their own pending booking
    // still has the time until Stripe lets it go.
    if (!embedded && hasTask && hasTime && !tooSoonForMember && !canceled && !resume && !draft.pendingBookingId && draft.choice !== "full_day") {
      void holdTime(draft.date, draft.time, draft.holdToken);
    }
    if (resume === "membership" && user) {
      void finishAfterMembership();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, isLoading]);

  // A new step can open above the screen (the job card is taller than the calendar): bring its top back - on the homepage and on Book alike.
  useEffect(() => {
    const el = rootRef.current;
    if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
  }, [step]);

  // A press found something missing: take them to the first field it is about (lib/form-guide).
  useEffect(() => {
    if (!Object.keys(errors).length) return;
    afterLayout(() => revealFirstError(rootRef.current));
  }, [errors]);

  // A signed-in customer with homes: preselect their first one if none chosen.
  useEffect(() => {
    if (!user || draft.addressId || useNewAddress || !homes.length) return;
    const match = draft.address ? homes.find((h) => sameAddress(h, draft.address || {})) : null;
    const addressId = (match || homes[0])._id;
    // A fresh homepage booker only shows the pick; it is saved with their first answer (persist).
    if (homeFresh.current) setDraft((prev) => ({ ...prev, addressId }));
    else update({ addressId });
  }, [user, homes, draft.addressId, draft.address, useNewAddress, update]);

  /* Step 2 -> account or service: the address (typed, or a saved home). */
  const goFromWhere = () => {
    const found: Record<string, string> = {};
    const typed = !user || useNewAddress || !homes.length;
    if (typed) {
      /*
       * 2026-11-17: "Please enter the service address" was shown to people who
       * HAD typed it but not picked it from the list (the field only reports a
       * picked or fully entered address). Say which of the two it is.
       */
      if (!typedAddress?.line1 || !typedAddress.city || !typedAddress.zip) {
        found.address = addressText
          ? addressMode === "manual"
            ? "Finish the address: street, city and a 5-digit ZIP."
            : "Choose your address from the list under the box, or tap \u201cCan\u2019t find your address?\u201d to type it in."
          : "Enter the service address: start typing, then choose it from the list.";
      } else if (area === "outside") found.address = "We serve Nassau and Suffolk counties. That address is outside our area for now.";
    } else if (!draft.addressId) found.address = "Choose the home for this visit.";
    setErrors(found);
    if (Object.keys(found).length) return;
    if (typed && typedAddress) {
      update({ address: { line1: typedAddress.line1, unit: typedAddress.unit, city: typedAddress.city, state: typedAddress.state || "NY", zip: typedAddress.zip, placeId: typedAddress.placeId, lat: typedAddress.lat, lng: typedAddress.lng }, addressId: "" });
    }
    trackEvent("handyman_job_described", { photos: photos.length });
    if (user) clarityBookingEvent("booking_details_completed", "handyman");
    if (backTo.current && user) {
      const to = backTo.current;
      backTo.current = null;
      setStep(to);
      if (choice === "full_day") void checkFullDay();
      return;
    }
    setStep(user ? 4 : 3);
  };

  /*
   * Hold the chosen time while they sign in and choose how to book. A taken
   * time sends them back to pick another; any other failure goes on without a
   * hold - the booking re-checks the time when it is made.
   */
  const holdTime = async (date: string, time: string, token: string): Promise<boolean> => {
    try {
      const res = await API.post("/api/bookings/hold", { requestedDate: date, requestedTime: time, token: token || null });
      update({ holdToken: res.data?.token || "", holdFor: res.data?.token ? `${date} ${time}` : "", holdExpiresAt: res.data?.holdExpiresAt || "" });
      return true;
    } catch (error) {
      const f = failure(error, "");
      if (f.code === "SLOT_UNAVAILABLE") {
        update({ time: "", timeConfirmed: false, holdToken: "", holdFor: "", holdExpiresAt: "" });
        setErrors({ when: "That time was just taken, so we picked the next opening - everything else is saved." });
        setStep(1);
        return false;
      }
      return true;
    }
  };

  /* Their held time cannot be used (the member seven-day rule): let it go now. */
  const dropHold = () => {
    if (draft.holdToken) API.post("/api/bookings/hold/release", { token: draft.holdToken }).catch(() => undefined);
    update({ holdToken: "", holdFor: "", holdExpiresAt: "" });
  };

  /* Step 1 -> where: a real time, held for them, and the job in a few words. */
  const goFromWhen = async () => {
    if (busy) return;
    const found: Record<string, string> = {};
    if (!draft.date || !draft.time) found.when = "Pick a day and a time.";
    else if (memberCalendar && draft.date < earliestMember) found.when = "That day isn't open for your visit. Pick a later day.";
    if (words(draft.task) < 3) found.task = "Tell us what needs doing, in at least 3 words.";
    setErrors(found);
    if (Object.keys(found).length) return;
    setBusy(true);
    const held = await holdTime(draft.date, draft.time, draft.holdToken);
    setBusy(false);
    if (!held) return;
    update({ timeConfirmed: true });
    trackEvent("handyman_time_selected", {});
    if (embedded) {
      router.push("/book/handyman");
      return;
    }
    if (backTo.current && user && (draft.addressId || draft.address)) {
      const to = backTo.current;
      backTo.current = null;
      setStep(to);
      return;
    }
    setStep(2);
  };

  /* A Full Day is booked by the day: which days are open from the one they picked, and is theirs included. */
  const checkFullDay = async () => {
    setFd((f) => ({ ...f, checking: true, error: "" }));
    const saved = loadHandymanDraft();
    const picked = saved?.date || draft.date || todayNY();
    const from = picked < todayNY() ? todayNY() : picked;
    const addressId = saved?.addressId || draft.addressId;
    try {
      const [avail, elig] = await Promise.all([
        getFullDayAvailability(from, addDays(from, 45)),
        user && addressId ? getFullDayEligibility(addressId).catch(() => null) : Promise.resolve(null),
      ]);
      const open = (avail.days || []).filter((d) => d.available);
      const current = saved?.fullDayDate || draft.fullDayDate || "";
      const keep = current && open.some((d) => d.date === current) ? current : open.some((d) => d.date === picked) ? picked : "";
      update({ fullDayDate: keep });
      const e = elig as (null | { includedAvailable?: boolean; loyaltyAvailable?: boolean; freeDayAvailable?: boolean });
      setFd((f) => ({
        ...f,
        checking: false,
        days: open.slice(0, 8),
        included: Boolean(e && (e.includedAvailable || e.loyaltyAvailable || e.freeDayAvailable)),
        error: open.length ? "" : "No Full Day is open in the next few weeks. Call 631-599-1363 and we'll find one.",
      }));
    } catch {
      setFd((f) => ({ ...f, checking: false, error: "We couldn't check Full Day dates. Check your connection and try again." }));
    }
  };

  /* Step 4: whether this home has an included Full Day right now (Elite, loyalty). */
  const eligibilityHome = step === 4 && user && isMemberHome ? selectedHome?._id || "" : "";
  useEffect(() => {
    if (!eligibilityHome) return;
    let live = true;
    getFullDayEligibility(eligibilityHome)
      .then((e) => {
        if (!live) return;
        const x = e as FullDayEligibility & { loyaltyAvailable?: boolean; freeDayAvailable?: boolean };
        setFd((f) => ({ ...f, included: Boolean(x.includedAvailable || x.loyaltyAvailable || x.freeDayAvailable) }));
        setFdUsed(Boolean(x.includedUsed));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [eligibilityHome]);

  /* Step 4: the service, re-checked against its own rules before Review. */
  const chooseService = async (c: Choice) => {
    setErrors({});
    setBanner(null);
    setChoice(c);
    update({ choice: c });
    trackEvent("handyman_option_selected", { choice: c });
    if (c === "member" && draft.date < earliestMember && !exemptHome) {
      // Member visits start 7 days out: the time picked first can't be used. Everything else stays.
      setMemberLead(true);
      dropHold();
      update({ time: "", timeConfirmed: false });
      setBanner({ tone: "info", text: `${formatWhen(draft.date, draft.time)} isn't open for your visit, so we picked the next open time below - your job and address are saved.` });
      backTo.current = 5;
      setStep(1);
      return;
    }
    if (c === "full_day") void checkFullDay();
    setStep(5);
  };

  const signIn = (mode: "signin" | "signup") => {
    persist({ ...draft });
    trackEvent("handyman_auth_started", { mode });
    router.push(`/${mode}?next=${encodeURIComponent("/book/handyman")}&intent=handyman`);
  };

  /* The home on the account this visit is for, adding a typed one if needed. */
  const resolveAddressId = async (): Promise<string | null> => {
    if (draft.addressId && homes.some((h) => h._id === draft.addressId)) return draft.addressId;
    if (!draft.address) return null;
    const existing = homes.find((h) => sameAddress(h, draft.address || {}));
    if (existing) {
      update({ addressId: existing._id });
      return existing._id;
    }
    const created = await addHome({ ...draft.address, label: homes.length ? "Home" : "Primary" });
    await refreshUser();
    update({ addressId: created.address._id });
    return created.address._id;
  };

  const failure = (error: unknown, fallback: string) => {
    const data = (error as { response?: { data?: { message?: string; code?: string } }; message?: string })?.response?.data;
    return { message: data?.message || (error as Error)?.message || fallback, code: data?.code || "" };
  };

  const bookMemberVisit = async (addressId: string) => {
    const res = await createBooking({
      service: draft.task.trim().slice(0, 120),
      date: nyIso(draft.date, draft.time),
      note: draft.task.trim(),
      addressId,
      requestedDate: draft.date,
      requestedTime: draft.time,
      images: photos,
      clientRequestId: draft.clientRequestId || newClientRequestId(),
      holdToken: draft.holdToken || undefined,
    });
    trackEvent("member_visit_booked", { source: "book_a_handyman" });
    clarityBookingEvent("booking_request_submitted", "handyman", String(res?.booking?.bookingNumber || ""));
    await applyServiceTextsOptIn();
    await clearHandymanDraft();
    setDone({ when: formatWhen(draft.date, draft.time), kind: "member" });
    announceBookingSucceeded("handyman");
    return res;
  };

  /*
   * Back from a membership checkout whose visit the server books: show what it
   * made. The webhook usually has; if not yet, wait a little, then ask the
   * server to finish it (it checks the payment with Stripe first). Nothing is
   * booked from here.
   */
  const showServerFirstVisit = async (draftId: string) => {
    type View = { status: string; reason?: string; requestedDate: string; requestedTime: string; booking?: { bookingNumber: string } | null };
    let view: View | null = null;
    for (let i = 0; i < 8; i++) {
      try {
        view = (await API.get(`/api/bookings/first-visit-draft/${draftId}`)).data as View;
      } catch {
        view = null;
      }
      if (view && !["draft", "checkout_open", "paid", "fulfilling"].includes(view.status)) break;
      if (i === 4) {
        try {
          view = (await API.post(`/api/bookings/first-visit-draft/${draftId}/fulfill`)).data as View;
          if (view && !["draft", "checkout_open", "paid", "fulfilling"].includes(view.status)) break;
        } catch {
          /* keep waiting */
        }
      }
      await new Promise((r) => setTimeout(r, 2000));
    }
    await refreshUser();
    if (view?.status === "booked" || view?.status === "rebooked") {
      trackEvent("member_visit_booked", { source: "membership_first_visit" });
      clarityBookingEvent("booking_payment_confirmed", "handyman", draftId);
      await clearHandymanDraft();
      setDone({ when: formatWhen(view.requestedDate, view.requestedTime), kind: "membership_first" });
      announceBookingSucceeded("handyman");
      return;
    }
    if (view?.status === "needs_admin") {
      // Their membership is active; the time could not be kept. They pick another (the server already told the owner).
      update({ firstVisitDraftId: "", time: "", timeConfirmed: false, holdToken: "", holdFor: "", holdExpiresAt: "", clientRequestId: "" });
      setChoice("member");
      if (view.reason === "member_lead_time") setMemberLead(true);
      setBanner({
        tone: "info",
        text:
          view.reason === "member_lead_time"
            ? "Your membership is active. Please pick a time below for your visit - we've also emailed you."
            : "Your membership is active. The time you chose was just taken, so please pick another below - we've also emailed you, and we can book it by phone.",
      });
      backTo.current = 5;
      setStep(1);
      return;
    }
    if (view?.status === "expired") {
      setBanner({ tone: "warn", text: "That checkout expired before it was paid. Nothing was charged - your details are saved." });
      update({ firstVisitDraftId: "" });
      setStep(5);
      return;
    }
    // Paid but not finished yet (Stripe or the membership still on its way): the server books it and emails them.
    await clearHandymanDraft();
    setDone({ when: formatWhen(view?.requestedDate || draft.date, view?.requestedTime || draft.time), pending: true, draftId, kind: "membership_first" });
    announceBookingSucceeded("handyman");
  };

  /*
   * Paid, but the server had not booked the visit yet: keep asking, read-only,
   * for up to two minutes. Booked turns the screen into the normal "requested"
   * one; anything else (Admin will call, or still waiting) keeps the honest
   * pending text, and the button stops waiting either way.
   */
  useEffect(() => {
    const draftId = done?.pending ? done.draftId : "";
    if (!draftId) return;
    let alive = true;
    let tries = 0;
    let timer = 0;
    setCheckingVisit(true);
    const ask = async () => {
      tries += 1;
      let status = "";
      let view: { status?: string; requestedDate?: string; requestedTime?: string } | null = null;
      try {
        view = (await API.get(`/api/bookings/first-visit-draft/${draftId}`)).data;
        status = String(view?.status || "");
      } catch {
        status = "";
      }
      if (!alive) return;
      if (status === "booked" || status === "rebooked") {
        await refreshUser();
        if (!alive) return;
        trackEvent("member_visit_booked", { source: "membership_first_visit" });
        setDone((prev) => ({ when: (view?.requestedDate && view?.requestedTime ? formatWhen(view.requestedDate, view.requestedTime) : "") || prev?.when || "" }));
        setCheckingVisit(false);
        return;
      }
      const stillWorking = !status || ["draft", "checkout_open", "paid", "fulfilling"].includes(status);
      if (!stillWorking || tries >= 30) {
        setCheckingVisit(false);
        return;
      }
      timer = window.setTimeout(ask, 4000);
    };
    void ask();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done?.pending, done?.draftId]);

  /* Back from a membership checkout: book the visit they described. */
  const finishAfterMembership = async () => {
    setBusy(true);
    try {
      const saved = loadHandymanDraft();
      if (!saved) return;
      if (saved.firstVisitDraftId) {
        await showServerFirstVisit(saved.firstVisitDraftId);
        return;
      }
      // Stripe's webhook can land a few seconds after the customer does: give it a moment before saying so.
      let fresh = await refreshUser();
      let home = (fresh?.addresses || []).find((h) => h._id === saved.addressId);
      for (let i = 0; i < 6 && fresh && !home?.hasActiveSubscription; i++) {
        await new Promise((r) => setTimeout(r, 2000));
        fresh = await refreshUser();
        home = (fresh?.addresses || []).find((h) => h._id === saved.addressId);
      }
      if (!fresh) return;
      if (!home?.hasActiveSubscription) {
        setBanner({ tone: "info", text: "Your membership is being set up. Give it a moment, then press Book my visit." });
        setChoice("member");
        setStep(5);
        return;
      }
      if (!saved.date || (saved.date < earliestMember && !home.firstVisitExempt)) {
        setMemberLead(true);
        dropHold();
        update({ time: "", timeConfirmed: false });
        setBanner({ tone: "ok", text: "Welcome to Profixter! We picked the next open time for your visit. Change it if you like, then Continue." });
        setChoice("member");
        update({ choice: "member" });
        backTo.current = 5;
        setStep(1);
        return;
      }
      setChoice("member");
      await bookMemberVisit(home._id);
    } catch (error) {
      const f = failure(error, "We couldn't book that time.");
      setBanner({ tone: "warn", text: f.code === "SLOT_UNAVAILABLE" ? "That time was just taken. Pick another - your membership is active." : f.message });
      backTo.current = 5;
      setStep(1);
    } finally {
      setBusy(false);
    }
  };

  const submit = async () => {
    if (pressing.current || !choice) return;
    pressing.current = true;
    setBusy(true);
    setBanner(null);
    try {
      if (!user) {
        // Every service is booked on an account (step 3); a lost session goes back to it with the draft kept.
        signIn("signin");
        return;
      }
      if (!(await ensureContact())) return;
      const addressId = await resolveAddressId();
      if (!addressId) {
        setStep(2);
        setErrors({ address: "Please enter the service address." });
        return;
      }
      const clientRequestId = draft.clientRequestId || newClientRequestId();
      update({ clientRequestId, choice, plan, cycle });

      if (choice === "member") {
        if (draft.date < earliestMember && !exemptHome) {
          setMemberLead(true);
          dropHold();
          update({ time: "", timeConfirmed: false });
          setBanner({ tone: "info", text: "We picked the next open time for your visit. Change it if you like." });
          backTo.current = 5;
          setStep(1);
          return;
        }
        await bookMemberVisit(addressId);
        return;
      }

      if (choice === "full_day") {
        const day = draft.fullDayDate || "";
        if (!day || !fd.days.some((d) => d.date === day)) {
          setErrors({ fullday: "Choose an open day for your Full Day." });
          return;
        }
        // The 90-minute time held in step 1 is not used by a Full Day: let it go, so it cannot block their own day.
        dropHold();
        const data = { addressId, date: day, note: draft.task.trim(), images: photos };
        if (fd.included) {
          const res = await bookIncludedFullDay(data);
          trackEvent("full_day_booked", { included: true, source: "book_a_handyman" });
          clarityBookingEvent("booking_request_submitted", "handyman", String(res.bookingNumber || ""));
          await applyServiceTextsOptIn();
          await clearHandymanDraft();
          setDone({ when: formatWhen(day, ""), kind: "full_day" });
          announceBookingSucceeded("handyman");
          return;
        }
        trackInitiateCheckout({ content_name: "full_day_visit", value: fd.price ?? undefined, currency: "USD" });
        const res = await createFullDayCheckout({ ...data, returnTo: "handyman" });
        update({ pendingBookingId: res.bookingId });
        clarityBookingEvent("booking_request_submitted", "handyman", res.bookingId);
        await applyServiceTextsOptIn();
        window.location.assign(res.url);
        return;
      }

      if (choice === "one_time") {
        trackInitiateCheckout({ content_name: "one_time_visit", value: price ?? undefined, currency: "USD" });
        const res = await createOneTimeVisitCheckout({
          addressId,
          selectedTask: draft.task.trim().slice(0, 120),
          date: nyIso(draft.date, draft.time),
          note: draft.task.trim(),
          images: photos,
          requestedDate: draft.date,
          requestedTime: draft.time,
          clientRequestId,
          returnTo: "handyman",
          holdToken: draft.holdToken || undefined,
        });
        // The booking took the time over; the hold is spent.
        update({ pendingBookingId: res.bookingId, holdToken: "", holdFor: "", holdExpiresAt: "" });
        clarityBookingEvent("booking_request_submitted", "handyman", res.bookingId);
        await applyServiceTextsOptIn();
        window.location.assign(res.url);
        return;
      }

      // Membership: the visit is saved on the server first; the payment books it (webhook), not this page.
      trackInitiateCheckout({ content_name: `membership_${plan}`, currency: "USD" });
      const fvForm = new FormData();
      fvForm.append("addressId", addressId);
      fvForm.append("note", draft.task.trim());
      fvForm.append("requestedDate", draft.date);
      fvForm.append("requestedTime", draft.time);
      fvForm.append("holdToken", draft.holdToken || "");
      for (const file of photos) fvForm.append("images", file, file.name || "photo.jpg");
      const saved = await API.post("/api/bookings/first-visit-draft", fvForm);
      const firstVisitDraftId = String(saved.data?.draftId || "");
      update({ firstVisitDraftId });
      // welcomeOffer: the price they were shown. The server re-checks it and refuses rather than charge another.
      const res = await API.post("/api/stripe/checkout/create-checkout-session", {
        plan,
        addressId,
        billingCycle: cycle,
        returnTo: "handyman",
        welcomeOffer: Boolean(chosenOffer),
        firstVisit: { draftId: firstVisitDraftId, holdToken: draft.holdToken || "", requestedDate: draft.date, requestedTime: draft.time },
        ...checkoutTracking(),
        ...referralField(),
      });
      // An expired hold is renewed under a new token: keep the one that now holds the time.
      if (res.data?.holdToken) update({ holdToken: res.data.holdToken, holdFor: `${draft.date} ${draft.time}`, holdExpiresAt: res.data.holdExpiresAt || draft.holdExpiresAt });
      clarityBookingEvent("booking_request_submitted", "handyman", firstVisitDraftId);
      await applyServiceTextsOptIn();
      window.location.assign(res.data.url);
    } catch (error) {
      const f = failure(error, "Something went wrong. Please try again.");
      if (f.code === "SLOT_UNAVAILABLE") {
        update({ time: "", timeConfirmed: false, clientRequestId: "", holdToken: "", holdFor: "", holdExpiresAt: "" });
        setErrors({ when: "That time was just taken, so we picked the next opening - everything else is saved." });
        backTo.current = 5;
        setStep(1);
      } else if (choice === "full_day") {
        // The day may have just gone: show the days that are open now, with everything else kept.
        setBanner({ tone: "warn", text: f.message || "We couldn't book that Full Day. Please choose another day." });
        void checkFullDay();
      } else if (WELCOME_OFFER_ERROR_CODES.includes(f.code)) {
        // Nothing was opened. The page re-prices to the regular price and they decide again.
        offer.refresh();
        update({ clientRequestId: "" });
        setBanner({ tone: "warn", text: f.message });
      } else if (f.code === "ADDRESS_ALREADY_SUBSCRIBED") {
        await refreshUser();
        setChoice("member");
        setBanner({ tone: "info", text: "This home already has a membership, so this visit is included. Press Book my visit." });
      } else if (f.code === "MEMBERSHIP_PAYMENT_RECOVERY_REQUIRED") {
        setBanner({ tone: "warn", text: "This home's membership payment needs attention. Update your payment in your account - no need to buy a new one." });
      } else {
        update({ clientRequestId: "" });
        setBanner({ tone: "warn", text: f.message });
      }
    } finally {
      pressing.current = false;
      setBusy(false);
    }
  };

  if (!ready) return <div className={embedded ? "bk bk--embedded" : "bk"} style={{ minHeight: embedded ? 320 : 420 }} aria-busy="true" />;

  /*
   * "See my visits" opens Book, where a member's visits are listed and managed
   * (BookingsSection under #your-visits) - not the Account overview.
   *
   * After a paid membership the visit is booked by the server (the Stripe
   * webhook, or the draft sweep). If it has not finished yet the button waits,
   * saying so, while this screen keeps asking - read-only: nothing is booked
   * or paid from here, so pressing it can never make a second booking or open
   * a second checkout.
   */

  if (done) {
    return (
      <div className={embedded ? "bk bk--embedded" : "bk"} data-handyman-done>
        <div className="bk-card bk-done">
          <div className="bk-done-icon" aria-hidden="true">✓</div>
          {embedded ? <h2 className="bk-title">Visit requested</h2> : <h1 className="bk-title">Visit requested</h1>}
          {done.pending ? (
            <p className="bk-lede" data-done-pending>
              Payment received. We&apos;re booking your visit for <b>{done.when}</b> and will email you the details - you don&apos;t need to stay on this page.
            </p>
          ) : (
            <p className="bk-lede">
              We have your request for <b>{done.when}</b>. We&apos;ll review it and confirm your appointment shortly.
            </p>
          )}
          {/* What it is, where it stands, what happens next (2026-11-17). */}
          <dl className="bk-done-facts" data-done-facts>
            <div>
              <dt>Visit</dt>
              <dd>{done.kind === "membership_first" ? "First membership visit" : done.kind === "full_day" ? "Full Day (included)" : "Membership visit"}</dd>
            </div>
            <div>
              <dt>When</dt>
              <dd>{done.when}</dd>
            </div>
            <div>
              <dt>Payment</dt>
              <dd data-done-payment>{done.kind === "membership_first" ? "Membership paid" : "Included in your membership - no charge"}</dd>
            </div>
            <div>
              <dt>Status</dt>
              <dd data-done-status>{done.pending ? "Payment received - booking your visit" : "Waiting for approval"}</dd>
            </div>
          </dl>
          <p className="bk-note" data-done-next>
            Next: we review the request and text or email you once it&apos;s confirmed. To change or cancel, open My Account or call or text 631-599-1363.
          </p>
          <div className="bk-actions">
            {done.pending && checkingVisit ? (
              <button type="button" className="bk-btn bk-btn--primary bk-btn--block" disabled aria-busy="true" data-see-visits="waiting">
                Finishing your booking…
              </button>
            ) : (
              <Link className="bk-btn bk-btn--primary bk-btn--block" href="/account" data-see-visits="ready">
                Go to My Account
              </Link>
            )}
          </div>
          {/* Bought with one code: offer to confirm the receipt email (2026-11-20). */}
          {done.kind === "membership_first" ? <ConfirmEmailOffer /> : null}
          <div className="mt-4">
            <InstallAppCard context="booked" />
          </div>
        </div>
      </div>
    );
  }

  const heldSlot = draft.holdToken && draft.holdFor ? { date: draft.holdFor.slice(0, 10), time: draft.holdFor.slice(11) } : null;
  const err = (k: string) => (errors[k] ? <p className="bk-error" data-error-for={k}>{errors[k]}</p> : null);
  const typedMode = !user || useNewAddress || !homes.length;
  const addressLine = selectedHome
    ? [selectedHome.line1, selectedHome.city, selectedHome.zip].filter(Boolean).join(", ")
    : draft.address
      ? [draft.address.line1, draft.address.city, draft.address.zip].filter(Boolean).join(", ")
      : "";
  const planName = selectedHome?.plan ? `${selectedHome.plan.charAt(0).toUpperCase()}${selectedHome.plan.slice(1)}` : "";
  const fdDay = fd.days.find((d) => d.date === draft.fullDayDate) || null;
  const serviceName =
    choice === "member" ? "Member visit (included)" : choice === "one_time" ? "One-Time Visit" : choice === "membership" ? `${(PLAN_DETAILS.find((p) => p.id === plan) || PLAN_DETAILS[0]).name} membership` : choice === "full_day" ? "Full Day" : "";
  const fdLabel = fd.included ? "Included" : fd.price != null ? `$${fd.price}` : "";
  /* Back from Review to change one thing, then straight back to Review. */
  const change = (to: Step) => {
    backTo.current = 5;
    setStep(to);
  };
  const payLabel =
    choice === "member"
      ? "Book my visit"
      : choice === "one_time"
        ? `Pay${price != null ? ` $${price}` : ""} and request visit`
        : choice === "full_day"
          ? fd.included
            ? "Book my Full Day"
            : `Pay${fd.price != null ? ` $${fd.price}` : ""} and request Full Day`
          : choice === "membership"
            ? chosenOffer
              ? `Continue to checkout · ${formatCents(chosenOffer.firstCents)} first ${cycle === "annual" ? "year" : "month"}`
              : (() => {
                  // The price they will be charged, on the button as for every other service.
                  const p = PLAN_DETAILS.find((x) => x.id === plan) || PLAN_DETAILS[0];
                  return `Continue to checkout · ${formatCents(cycleCents(p.id, p.price))}/${cycle === "annual" ? "yr" : "mo"}`;
                })()
            : "Choose a service";

  return (
    <div className={embedded ? "bk bk--embedded" : "bk"} data-handyman-booker data-step={step} ref={rootRef} onFocusCapture={markStarted} onPointerDownCapture={markStarted}>
      {/* A newly earned Loyalty Benefit, once (acknowledged on the server when dismissed). */}
      {user && isMemberHome && selectedHome ? <LoyaltyEarnedPopup addressId={selectedHome._id} /> : null}
      {!embedded ? (
        <header className="bk-head">
          {step > 1 ? (
            <button
              type="button"
              className="bk-back"
              aria-label="Back"
              data-action="back"
              onClick={() => setStep(step === 5 ? 4 : step === 4 || step === 3 ? 2 : 1)}
            >
              <ChevronLeftIcon aria-hidden="true" />
            </button>
          ) : null}
          <div className="bk-head__text">
            <span className="bk-eyebrow">Step {step} of 5</span>
            <h1 className="bk-title">{STEP_TITLES[step]}</h1>
          </div>
        </header>
      ) : null}
      {!embedded ? (
        <div className="bk-steps" aria-hidden="true">
          {[1, 2, 3, 4, 5].map((n) => <span key={n} data-on={step >= n ? "1" : "0"} />)}
        </div>
      ) : null}
      {banner && <div className={`bk-banner bk-banner--${banner.tone}`} role="status">{banner.text}</div>}
      {/* Came from a plan button ("Choose Plus"): say which membership, and that payment is the last step. */}
      {choice === "membership" && step < 4 && !embedded ? (() => {
        const chosen = PLAN_DETAILS.find((p) => p.id === plan) || PLAN_DETAILS[0];
        return (
          <div className="bk-banner bk-banner--info" data-chosen-plan={chosen.id}>
            {chosen.name} membership · {formatCents(cycleCents(chosen.id, chosen.price))}
            {cycle === "annual" ? "/yr" : "/mo"}. You pay on the last step.{" "}
            <Link href="/membership/plans" data-link="change-plan">Compare plans</Link>
          </div>
        );
      })() : null}

      {step === 1 && (
        <section className="bk-card" data-step-when>
          <div className="bk-field" data-error={errors.when ? "1" : undefined}>
            <span className="bk-label">Pick a day and time</span>
            <SlotPicker date={draft.date} time={draft.time} onChange={onWhen} visit={memberCalendar ? "membership" : undefined} held={heldSlot} />
            {err("when")}
          </div>
          <div className="bk-field" data-error={errors.task ? "1" : undefined}>
            <div className="bk-label-row">
              <label className="bk-label" htmlFor="bk-task">What needs doing?</label>
              {taskFocused ? (
                <button type="button" className="bk-done-key" onPointerDown={(e) => e.preventDefault()} onClick={() => (document.activeElement as HTMLElement | null)?.blur()} data-action="keyboard-done">
                  Done
                </button>
              ) : null}
            </div>
            <textarea
              data-clarity-mask="true"
              id="bk-task"
              className="bk-textarea"
              name="task"
              rows={3}
              aria-invalid={errors.task ? "true" : undefined}
              value={draft.task}
              onFocus={() => setTaskFocused(true)}
              onBlur={() => setTaskFocused(false)}
              onChange={(e) => {
                update({ task: e.target.value });
                if (errors.task && words(e.target.value) >= 3) setErrors((x) => ({ ...x, task: "" }));
              }}
              placeholder="For example: fix a leaking kitchen faucet and hang two shelves"
              maxLength={1200}
            />
            {err("task")}
            <div className="bk-chips" role="group" aria-label="Common jobs - tap to add">
              {JOB_SHORTCUTS.slice(0, 6).map((job) => {
                const added = hasTask(draft.task, job.text);
                return (
                  <button key={job.label} type="button" className="bk-chip" aria-pressed={added} data-shortcut={job.label} onClick={() => update({ task: addTask(draft.task, job.text).slice(0, 1200) })}>
                    <span aria-hidden="true">{added ? "✓" : "+"}</span>
                    {job.label}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="bk-actions bk-actions--bar" data-fixed-bottom>
            <button type="button" className="bk-btn bk-btn--primary bk-btn--block" onClick={goFromWhen} disabled={busy} data-action="continue-booking">
              {busy ? "Holding your time…" : embedded ? "Continue booking" : "Continue"}
            </button>
          </div>
          {embedded && !user ? (
            <p className="bk-note bk-center" data-signin-hint>
              Already have an account? <Link href="/signin">Sign in</Link>
            </p>
          ) : null}
        </section>
      )}

      {step === 2 && (
        <section className="bk-card" data-step-where>
          <div className="bk-summary" style={{ marginBottom: 14 }}>
            <span><b>{formatWhen(draft.date, draft.time)}</b> · <button type="button" className="bk-link" onClick={() => setStep(1)}>Change</button></span>
            {draft.holdToken && draft.holdExpiresAt ? <HoldCountdown expiresAt={draft.holdExpiresAt} style={{ marginTop: 2 }} /> : null}
          </div>
          <div className="bk-field" data-error={errors.address ? "1" : undefined} data-address-field>
            <span className="bk-label">Service address</span>
            {typedMode ? <span className="bk-hint" data-address-hint>Start typing, then tap your address. Nassau and Suffolk only.</span> : null}
            {!typedMode ? (
              <>
                <select className="bk-input" value={draft.addressId} onChange={(e) => update({ addressId: e.target.value, address: null })} data-input="home">
                  {homes.map((h) => (
                    <option key={h._id} value={h._id}>
                      {[h.line1, h.city, h.zip].filter(Boolean).join(", ")}
                      {h.hasActiveSubscription ? " · Member" : ""}
                    </option>
                  ))}
                </select>
                <button type="button" className="bk-link" style={{ marginTop: 8 }} onClick={() => setUseNewAddress(true)}>Use a different address</button>
              </>
            ) : (
              <>
                <AddressField
                  value={typedAddress}
                  onChange={(v) => {
                    setTypedAddress(v);
                    if (v && errors.address) setErrors((e) => ({ ...e, address: "" }));
                  }}
                  onServiceArea={setArea}
                  onPendingText={(text, mode) => {
                    setAddressText(text);
                    setAddressMode(mode);
                  }}
                />
                {user && homes.length > 0 && (
                  <button type="button" className="bk-link" style={{ marginTop: 8 }} onClick={() => setUseNewAddress(false)}>Choose a saved home</button>
                )}
              </>
            )}
            {err("address")}
          </div>
          <span className="bk-label">Photos <small>(optional)</small></span>
          <PhotoPicker photos={photos} onChange={setPhotos} />
          <div className="bk-actions bk-actions--bar" data-fixed-bottom>
            <button type="button" className="bk-btn bk-btn--primary bk-btn--block" onClick={goFromWhere} data-action="continue-where">Continue</button>
          </div>
        </section>
      )}

      {step === 3 && (
        <section className="bk-card" data-auth-step>
          <div className="bk-summary" style={{ marginBottom: 14 }}>
            <span><b>{formatWhen(draft.date, draft.time)}</b></span>
            <span>{addressLine}</span>
          </div>
          {draft.holdToken && draft.holdExpiresAt ? <HoldCountdown expiresAt={draft.holdExpiresAt} style={{ marginTop: 0, marginBottom: 10 }} /> : null}
          <p className="bk-lede" style={{ marginTop: 0 }}>Create a free account to choose your service and pay. Your time, job and address are saved.</p>
          <div className="bk-actions bk-actions--bar" data-fixed-bottom>
            <button type="button" className="bk-btn bk-btn--primary bk-btn--block" onClick={() => signIn("signup")} data-action="create-account">Create account</button>
          </div>
          <p className="bk-note bk-center" style={{ marginTop: 12 }}>
            Already have an account?{" "}
            <button type="button" className="bk-link" onClick={() => signIn("signin")} data-action="sign-in">Sign in</button>
          </p>
        </section>
      )}

      {step === 4 && (
        <section className="bk-card" aria-label="Choose your service" data-step-service>
          <div className="bk-summary" style={{ marginBottom: 14 }}>
            <span><b>{formatWhen(draft.date, draft.time)}</b> · {addressLine}</span>
          </div>
          <div className="bk-services">
            {isMemberHome ? (
              <button type="button" className="bk-option" aria-pressed={choice === "member"} onClick={() => chooseService("member")} data-option="member">
                <div className="bk-option-top">
                  <span className="bk-option-name">Member visit</span>
                  <span className="bk-option-price">Included</span>
                </div>
                <p>Up to 90 minutes of work, part of your {planName} membership.</p>
              </button>
            ) : (
              <>
                <button type="button" className="bk-option" aria-pressed={choice === "one_time"} onClick={() => chooseService("one_time")} data-option="one_time">
                  <div className="bk-option-top">
                    <span className="bk-option-name">One-Time Visit</span>
                    <span className="bk-option-price">{price != null ? `$${price}` : ""}</span>
                  </div>
                  <p>One visit with up to 90 minutes of labor. No membership.</p>
                </button>
                <button type="button" className="bk-option" aria-pressed={choice === "membership"} onClick={() => chooseService("membership")} data-option="membership">
                  <div className="bk-option-top">
                    <span className="bk-option-name">Membership</span>
                    {teaserOffer ? (
                      <span className="bk-option-price bk-option-price--offer" data-membership-teaser="offer">
                        <small>from </small>
                        <s className="wo-was">{formatCents(teaserOffer.regularCents)}</s> <span className="wo-now">{formatCents(teaserOffer.firstCents)}</span>
                        <small> first {cycle === "annual" ? "year" : "month"}</small>
                      </span>
                    ) : (
                      <span className="bk-option-price" data-membership-teaser="regular">from {formatCents(cycleCents("basic", PLAN_DETAILS[0].price))}<small>{cycle === "annual" ? "/yr" : "/mo"}</small></span>
                    )}
                  </div>
                  <p>90-minute visits as often as you need, labor included. Month to month. This is your first visit.</p>
                </button>
              </>
            )}
            <button type="button" className="bk-option" aria-pressed={choice === "full_day"} onClick={() => chooseService("full_day")} data-option="full_day">
              <div className="bk-option-top">
                <span className="bk-option-name">Full Day</span>
                <span className="bk-option-price">{fd.included ? "Included" : fd.price != null ? `$${fd.price}` : ""}</span>
              </div>
              <p>
                One Fixter for about {fd.hours} hours for a bigger list. Booked by the day.
                {isMemberHome && planName === "Elite"
                  ? fdUsed && !fd.included
                    ? ` This month's included Full Day is used; another is $${fd.price ?? ""}.`
                    : " One a month is included with Elite."
                  : ""}
              </p>
            </button>
          </div>
          <p className="bk-note bk-center" style={{ marginTop: 12 }}>
            <Link href="/membership/plans" data-link="compare-plans">Compare membership plans</Link>
          </p>
        </section>
      )}

      {step === 5 && (
        <>
          <section className="bk-card" data-review>
            <dl className="bk-review" data-summary>
              <div>
                <dt>Service</dt>
                <dd>
                  <span data-review-service>{serviceName}</span>{" "}
                  <button type="button" className="bk-link" onClick={() => setStep(4)} data-change="service">Change</button>
                </dd>
              </div>
              <div>
                <dt>When</dt>
                <dd>
                  {choice === "full_day" ? (
                    <span data-review-when>{fdDay ? `${formatWhen(fdDay.date, "")} · starts ${formatTime12(fdDay.startTime)}, about ${fd.hours} hours` : "Choose a day below"}</span>
                  ) : (
                    <>
                      <span data-review-when>{formatWhen(draft.date, draft.time)}</span>{" "}
                      <button type="button" className="bk-link" onClick={() => change(1)} data-change="when">Change</button>
                    </>
                  )}
                </dd>
              </div>
              <div>
                <dt>Where</dt>
                <dd>
                  {addressLine} <button type="button" className="bk-link" onClick={() => change(2)} data-change="where">Change</button>
                </dd>
              </div>
              <div>
                <dt>Job</dt>
                <dd>
                  {draft.task.length > 120 ? `${draft.task.slice(0, 120)}…` : draft.task}{" "}
                  <button type="button" className="bk-link" onClick={() => change(1)} data-change="job">Change</button>
                </dd>
              </div>
              {choice !== "member" && choice !== "membership" ? (
                <div>
                  <dt>Price</dt>
                  <dd data-review-price>{choice === "full_day" ? fdLabel : price != null ? `$${price}` : ""}{choice !== "full_day" || !fd.included ? " plus applicable tax" : ""}</dd>
                </div>
              ) : null}
            </dl>
            {choice !== "full_day" && draft.holdToken && draft.holdExpiresAt ? <HoldCountdown expiresAt={draft.holdExpiresAt} /> : null}
          </section>

          {choice === "full_day" && (
            <section className="bk-card" data-fullday-days data-error={errors.fullday ? "1" : undefined}>
              {fd.checking ? (
                <p className="bk-note">Checking Full Day dates…</p>
              ) : fd.error ? (
                <div className="bk-banner bk-banner--warn" role="status">
                  {fd.error} <button type="button" className="bk-link" onClick={() => void checkFullDay()}>Try again</button>
                </div>
              ) : (
                <>
                  {draft.date && !fd.days.some((d) => d.date === draft.date) ? (
                    <p className="bk-note" data-fullday-moved>
                      A Full Day needs the whole day free, and {formatWhen(draft.date, "")} isn&apos;t open for one. Choose one of these days - everything else is saved.
                    </p>
                  ) : (
                    <span className="bk-label">Full Day date</span>
                  )}
                  <div className="bk-days bk-days--wrap" role="group" aria-label="Choose a Full Day">
                    {fd.days.map((d) => (
                      <button key={d.date} type="button" className="bk-day" aria-pressed={draft.fullDayDate === d.date} data-fullday={d.date} onClick={() => { update({ fullDayDate: d.date }); setErrors({}); }}>
                        <span>{formatWhen(d.date, "").split(",")[0]}</span>
                        <b>{Number(d.date.slice(8))}</b>
                        <span>{formatWhen(d.date, "").split(" ")[1]}</span>
                      </button>
                    ))}
                  </div>
                </>
              )}
              {err("fullday")}
            </section>
          )}

          {choice === "membership" && (
            <section className="bk-card" aria-label="Plan">
              <WelcomeOfferBanner offer={offer} className="bk-offer" monthlyOnly={!Object.values(offer.plans).some((p) => p.firstYearCents != null)} />
                {choice === "membership" && (
                <div className="bk-cycle" role="radiogroup" aria-label="Billing">
                  {(["monthly", "annual"] as const).map((c) => (
                    <button
                      key={c}
                      type="button"
                      role="radio"
                      aria-checked={cycle === c}
                      className="bk-cycle-btn"
                      data-cycle={c}
                      onClick={() => {
                        setCycle(c);
                        update({ cycle: c });
                      }}
                    >
                      {c === "monthly" ? "Monthly" : "Annual"}
                      {c === "annual" ? <small>2 months free</small> : null}
                    </button>
                  ))}
                </div>
              )}
              {choice === "membership" && (
                <div className="bk-plans" role="radiogroup" aria-label="Plan">
                  {PLAN_DETAILS.map((p) => {
                    const monthly = cycleCents(p.id, p.price);
                    const first = cycle === "annual" ? offer.plans[p.id]?.firstYearCents : offer.plans[p.id]?.firstMonthCents;
                    return (
                      <button key={p.id} type="button" role="radio" className="bk-plan" aria-checked={plan === p.id} data-plan={p.id} onClick={() => setPlan(p.id)}>
                        <b>{p.name}</b>
                        <span className="bk-plan-labor">Labor included</span>
                        {first != null ? (
                          <span className="bk-plan-price" data-plan-offer>
                            <s className="wo-was">{formatCents(monthly)}</s> <span className="wo-now">{formatCents(first)}</span> first {cycle === "annual" ? "year" : "month"}
                          </span>
                        ) : (
                          <span className="bk-plan-price">{formatCents(monthly)}{cycle === "annual" ? "/yr" : "/mo"}</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
              {choice === "membership" && (
                <p className="bk-note bk-plan-terms" data-plan-terms>
                  {cycle === "annual"
                    ? chosenOffer
                      ? `${formatCents(chosenOffer.firstCents)} for your first year, then ${formatCents(chosenOffer.regularCents)}/year, plus applicable taxes. Pay for 10 months, get 12. Billed once a year.`
                      : "Pay for 10 months, get 12. Billed once a year, plus applicable taxes."
                    : chosenOffer
                      ? `${formatCents(chosenOffer.firstCents)} for your first month, then ${formatCents(chosenOffer.regularCents)}/month afterward, plus applicable taxes. Month to month, cancel anytime.`
                      : "Billed monthly, plus applicable taxes. Month to month, cancel anytime."}{" "}
                  <Link href="/membership/plans" data-link="all-plans">See all plans</Link>
                </p>
              )}
            </section>
          )}

          {user && choice && choice !== "member" && (missingContact(user).name || missingContact(user).email) ? (
            <p className="bk-note" style={{ marginTop: 12 }} data-contact-next>
              Next: {missingContact(user).name && missingContact(user).email ? "your name and an email for receipts" : missingContact(user).name ? "your name" : "an email for receipts"}
              {missingContact(user).email ? " (we'll email you a code)" : ""}, then secure payment.
            </p>
          ) : null}
          {serviceTextsOptIn ? <div className="bk-texts">{serviceTextsOptIn}</div> : null}
          <div className="bk-actions bk-actions--bar" data-fixed-bottom>
            <button type="button" className="bk-btn bk-btn--primary bk-btn--block" onClick={submit} disabled={!choice || busy || (choice === "full_day" && (fd.checking || !fdDay))} data-action="book-handyman">
              {busy ? <span className="bk-spinner" aria-hidden="true" /> : null}
              {payLabel}
            </button>
          </div>
          <p className="bk-note bk-center" data-review-next>
            {choice === "member" || (choice === "full_day" && fd.included)
              ? "Nothing to pay. We review every request and confirm your appointment by text or email."
              : "Secure payment by Stripe. Payment holds your spot; we review every request and confirm your appointment by text or email."}
          </p>
        </>
      )}
      {contactSheet}
    </div>
  );
}
