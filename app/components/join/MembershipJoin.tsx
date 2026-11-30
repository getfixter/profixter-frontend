"use client";

import "../booking4/booking4.css";
import "./join.css";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import API from "@/lib/api";
import { checkoutTracking } from "@/lib/meta";
import { referralField } from "@/lib/referral";
import { useAuth } from "@/lib/useAuth";
import { addHome, formatPhoneInput, isValidEmail, missingContact, readApiError, updateProfileName } from "@/lib/auth2";
import AddressField, { type AddressValue, type ServiceAreaState } from "@/app/components/address/AddressField";
import { useContactCompletion } from "@/app/components/auth/ContactCompletion";
import { useServiceTextsOptIn } from "@/app/components/booking/ServiceTextsOptIn";
import SlotPicker, { formatWhen } from "@/app/components/booking4/SlotPicker";
import HoldCountdown from "@/app/components/booking4/HoldCountdown";
import { WELCOME_OFFER_ERROR_CODES, formatCents, offerPrice, useWelcomeOffer } from "@/lib/welcome-offer";
import { trackEvent, trackInitiateCheckout } from "@/lib/analytics";
import { funnel, funnelContext, flushFunnel, setFunnelSignedIn, type FunnelErrorCode } from "@/lib/funnel";
import { CATALOG, TERMS, isCycle, isPlanId, money, planById, type Cycle, type PlanId } from "@/lib/membership-catalog";
import { EMPTY_JOIN, loadJoinDraft, saveJoinDraft, type JoinDraft } from "@/lib/join-draft";

/**
 * The membership purchase path (/join, 2026-12):
 *
 *   plan (chosen on the homepage) -> first visit -> address and details ->
 *   sign in or create an account -> review and pay (Stripe) -> confirmation
 *
 * Everything is the production machinery the site already runs, reused:
 * the calendar and slot hold (POST /api/bookings/hold), address lookup and
 * service-area check (AddressField), the saved first visit
 * (POST /api/bookings/first-visit-draft) that the Stripe webhook books
 * exactly once after payment, the membership checkout
 * (POST /api/stripe/checkout/create-checkout-session, returnTo "join"), the
 * account pages (/signup, /signin) and the 20% welcome offer.
 *
 * The plan, the time and every detail are kept in this browser (lib/join-draft)
 * and the step is in the URL, so Back, a refresh, the sign-in detour and a
 * canceled Stripe page all come back to where they were.
 *
 * Measurement: lib/funnel milestones only - never anything typed here.
 */

type Step = "visit" | "details" | "review";
const STEPS: Step[] = ["visit", "details", "review"];
const STEP_LABEL: Record<Step, string> = { visit: "First visit", details: "Details", review: "Review & pay" };

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
const digits = (s: string) => s.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
function sameAddress(a: { line1?: string; zip?: string }, b: { line1?: string; zip?: string }) {
  const norm = (v?: string) => String(v || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  return norm(a.line1) === norm(b.line1) && norm(a.zip) === norm(b.zip);
}
/* A saved address back into the field's shape (it shows a restored value instead of empty boxes). */
function toAddressValue(a: JoinDraft["address"]): AddressValue | null {
  if (!a) return null;
  return {
    line1: a.line1,
    unit: a.unit || "",
    city: a.city,
    state: a.state || "NY",
    zip: a.zip,
    placeId: a.placeId || "",
    lat: a.lat ?? null,
    lng: a.lng ?? null,
    formatted: `${a.line1}, ${a.city}, ${a.state || "NY"} ${a.zip}`,
    verified: true,
  };
}
function failure(error: unknown, fallback: string) {
  const e = error as { response?: { status?: number; data?: { message?: string; code?: string } }; message?: string; code?: string };
  if (!e?.response && (e?.code === "ERR_NETWORK" || /network/i.test(String(e?.message || "")))) return { code: "NETWORK", message: "We couldn't reach Profixter. Check your connection and try again - everything is saved." };
  return { code: e?.response?.data?.code || "", message: e?.response?.data?.message || fallback };
}

type Banner = { tone: "info" | "warn"; text: string; action?: { label: string; onClick: () => void } } | null;

export default function MembershipJoin() {
  const router = useRouter();
  const params = useSearchParams();
  const { user, isAuthenticated, isLoading, refreshUser } = useAuth();
  const { ensureContact, contactSheet } = useContactCompletion();
  const { serviceTextsOptIn, applyServiceTextsOptIn } = useServiceTextsOptIn();

  const [ready, setReady] = useState(false);
  const [draft, setDraft] = useState<JoinDraft>(EMPTY_JOIN);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [banner, setBanner] = useState<Banner>(null);
  const [busy, setBusy] = useState(false);
  const pressing = useRef(false);
  const detailsStarted = useRef(false);
  const [noOpenings, setNoOpenings] = useState(false);
  const [changingPlan, setChangingPlan] = useState(false);

  // Address entry
  const [typedAddress, setTypedAddress] = useState<AddressValue | null>(null);
  const [area, setArea] = useState<ServiceAreaState>("unknown");
  const [addressText, setAddressText] = useState("");
  const [useNewAddress, setUseNewAddress] = useState(false);

  const stepParam = params.get("step");
  const requested: Step = STEPS.includes(stepParam as Step) ? (stepParam as Step) : "visit";
  const homes = useMemo(() => (user?.addresses || []).filter((a) => a && a._id), [user]);

  /* ---------------------------------------------------------------- state */
  const update = useCallback((patch: Partial<JoinDraft>) => {
    setDraft((prev) => {
      const next = { ...prev, ...patch };
      saveJoinDraft(next);
      return next;
    });
  }, []);

  // First load: the saved choices, then the plan the homepage link names.
  useEffect(() => {
    const saved = loadJoinDraft() || { ...EMPTY_JOIN };
    const plan = params.get("plan");
    const cycle = params.get("cycle");
    const next: JoinDraft = { ...saved };
    if (isPlanId(plan)) next.plan = plan;
    if (isCycle(cycle)) next.cycle = cycle;
    saveJoinDraft(next);
    setDraft(next);
    if (next.address?.line1) setTypedAddress(toAddressValue(next.address));
    setReady(true);
    // Drop plan/cycle from the address bar: the draft holds them now.
    if (plan || cycle) {
      const q = new URLSearchParams(window.location.search);
      q.delete("plan");
      q.delete("cycle");
      window.history.replaceState(window.history.state, "", `/join${q.toString() ? `?${q}` : ""}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!isLoading) setFunnelSignedIn(Boolean(isAuthenticated));
  }, [isLoading, isAuthenticated]);

  /*
   * Which step can be shown: never one whose earlier answers are missing (a
   * shared link, an old tab). The URL step is kept when it is reachable.
   */
  const detailsDone = useMemo(() => {
    const hasHome = isAuthenticated && !useNewAddress && homes.length ? Boolean(draft.addressId) : Boolean(draft.address?.line1);
    return hasHome && words(draft.note) >= 3;
  }, [draft.addressId, draft.address, draft.note, isAuthenticated, homes.length, useNewAddress]);
  const step: Step = !ready
    ? "visit"
    : requested === "visit" || !draft.date || !draft.time
      ? "visit"
      : requested === "details" || !detailsDone || (!isLoading && !isAuthenticated)
        ? "details"
        : "review";

  const go = useCallback(
    (to: Step, { replace = false } = {}) => {
      const url = `/join?step=${to}`;
      if (replace) router.replace(url, { scroll: false });
      else router.push(url, { scroll: false });
      window.scrollTo({ top: 0 });
    },
    [router]
  );

  const plan = planById(draft.plan) || CATALOG[1];
  const cycle: Cycle = draft.cycle;

  /* ---------------------------------------------------------------- funnel */
  const errorOnce = useRef<Set<string>>(new Set());
  const reportError = useCallback((code: FunnelErrorCode, once = false) => {
    if (once && errorOnce.current.has(code)) return;
    errorOnce.current.add(code);
    funnel("recoverable_error", { code, plan: draft.plan, cycle: draft.cycle });
  }, [draft.plan, draft.cycle]);

  useEffect(() => {
    if (!ready) return;
    if (step === "visit") funnel("calendar_opened", { plan: draft.plan, cycle: draft.cycle });
    if (step === "review" && isAuthenticated) {
      funnel("review_shown", { plan: draft.plan, cycle: draft.cycle });
      if (draft.accountPending) {
        funnel("account_ready", { plan: draft.plan, cycle: draft.cycle });
        update({ accountPending: false });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, step, isAuthenticated]);

  // Back from a Stripe page that was closed or failed: nothing was charged; everything is still here.
  const canceledSeen = useRef(false);
  useEffect(() => {
    if (!ready || canceledSeen.current || params.get("canceled") !== "1") return;
    canceledSeen.current = true;
    funnel("checkout_canceled", { plan: draft.plan, cycle: draft.cycle });
    flushFunnel();
     
    setBanner({ tone: "info", text: "Payment wasn't completed, so nothing was charged. Your plan, visit and details are saved - continue when you're ready." });
    const q = new URLSearchParams(window.location.search);
    q.delete("canceled");
    window.history.replaceState(window.history.state, "", `/join?${q}`);
  }, [ready, params, draft.plan, draft.cycle]);

  /* ---------------------------------------------------------------- hold */
  const holdTime = useCallback(
    async (date: string, time: string, token: string): Promise<"held" | "taken" | "unheld"> => {
      try {
        const res = await API.post("/api/bookings/hold", { requestedDate: date, requestedTime: time, token: token || null });
        update({ holdToken: res.data?.token || "", holdFor: res.data?.token ? `${date} ${time}` : "", holdExpiresAt: res.data?.holdExpiresAt || "" });
        return "held";
      } catch (error) {
        const f = failure(error, "");
        if (f.code === "SLOT_UNAVAILABLE") {
          update({ time: "", timeTapped: false, holdToken: "", holdFor: "", holdExpiresAt: "", draftId: "", draftFor: "" });
          return "taken";
        }
        // Any other failure goes on without a hold: the checkout re-checks the time before Stripe opens.
        return "unheld";
      }
    },
    [update]
  );

  const timeTaken = useCallback(() => {
    reportError("slot_taken");
    setErrors({ when: "That time was just taken. We picked the next opening - check it, or choose another. Everything else is saved." });
    go("visit");
  }, [go, reportError]);

  // A held time that runs out while they are on the review: say so once and offer to hold it again.
  const [holdEnded, setHoldEnded] = useState(false);
  useEffect(() => {
    if (!draft.holdExpiresAt) {
       
      setHoldEnded(false);
      return;
    }
    const left = new Date(draft.holdExpiresAt).getTime() - Date.now();
    if (left <= 0) {
      setHoldEnded(true);
      return;
    }
    setHoldEnded(false);
    const t = window.setTimeout(() => setHoldEnded(true), left + 250);
    return () => window.clearTimeout(t);
  }, [draft.holdExpiresAt]);
  useEffect(() => {
    if (holdEnded && step === "review") reportError("hold_expired", true);
  }, [holdEnded, step, reportError]);

  const reHold = async () => {
    if (busy) return;
    setBusy(true);
    // Their own token: the server extends a hold that is still theirs, or opens a new one if it lapsed.
    const r = await holdTime(draft.date, draft.time, draft.holdToken);
    setBusy(false);
    if (r === "taken") timeTaken();
    else setBanner({ tone: "info", text: "Your visit time is held again." });
  };

  /* ---------------------------------------------------------------- step 1 */
  const continueVisit = async () => {
    if (busy) return;
    if (!draft.date || !draft.time) {
      setErrors({ when: "Pick a day and a time for your first visit." });
      return;
    }
    setErrors({});
    setBanner(null);
    setBusy(true);
    const r = await holdTime(draft.date, draft.time, draft.holdFor === `${draft.date} ${draft.time}` ? draft.holdToken : draft.holdToken);
    setBusy(false);
    if (r === "taken") {
      reportError("slot_taken");
      setErrors({ when: "That time was just taken. We picked the next opening - check it, or choose another." });
      return;
    }
    funnel("visit_continue", { plan: draft.plan, cycle: draft.cycle, how: draft.timeTapped ? "picked" : "auto" });
    trackEvent("join_visit_chosen", { plan: draft.plan });
    go("details");
  };

  /* ---------------------------------------------------------------- step 2 */
  const startDetails = () => {
    if (detailsStarted.current) return;
    detailsStarted.current = true;
    funnel("details_started", { plan: draft.plan, cycle: draft.cycle });
  };

  // Signed in with saved homes: preselect the first one if none chosen.
  useEffect(() => {
    if (!isAuthenticated || draft.addressId || useNewAddress || !homes.length) return;
    const match = draft.address ? homes.find((h) => sameAddress(h, draft.address || {})) : null;
    update({ addressId: (match || homes[0])._id });
  }, [isAuthenticated, homes, draft.addressId, draft.address, useNewAddress, update]);

  const missing = isAuthenticated ? missingContact(user) : { name: true, phone: true, email: true };

  const continueDetails = async () => {
    if (busy) return;
    const found: Record<string, string> = {};
    const typed = !isAuthenticated || useNewAddress || !homes.length;
    let address = draft.address;
    if (typed) {
      if (!typedAddress?.line1 || !typedAddress.city || !typedAddress.zip) {
        found.address = addressText
          ? "Choose your address from the list under the box, or tap “Can’t find your address?” to type it in."
          : "Enter the address for the visit: start typing, then choose it from the list.";
        if (addressText) reportError("address_invalid");
      } else if (area === "outside") {
        found.address = "We serve Nassau and Suffolk counties on Long Island. That address is outside our area, so we can't start a membership there yet.";
        reportError("address_outside");
      } else {
        address = { line1: typedAddress.line1, unit: typedAddress.unit, city: typedAddress.city, state: typedAddress.state || "NY", zip: typedAddress.zip, placeId: typedAddress.placeId, lat: typedAddress.lat, lng: typedAddress.lng };
      }
    } else if (!draft.addressId) {
      found.address = "Choose the home for this membership.";
    }
    if (words(draft.note) < 3) found.note = "Tell us in a few words what to start with - for example “fix a leaky faucet”.";
    if (missing.name && draft.name.trim().split(/\s+/).length < 2) found.name = "Your first and last name.";
    if (missing.phone && digits(draft.phone).length !== 10) found.phone = "A 10-digit mobile number.";
    if (missing.email && !isValidEmail(draft.email.trim())) found.email = "An email for your receipt.";
    setErrors(found);
    if (Object.keys(found).length) return;
    update({ address: typed ? address : draft.address, addressId: typed ? "" : draft.addressId, name: draft.name.trim(), email: draft.email.trim(), phone: digits(draft.phone) });
    funnel("details_completed", { plan: draft.plan, cycle: draft.cycle });
    if (!isAuthenticated) {
      // A membership belongs to an account: create it (or sign in) now, with everything kept.
      update({ accountPending: true });
      funnel("account_step", { plan: draft.plan, cycle: draft.cycle });
      flushFunnel();
      router.push(`/signup?next=${encodeURIComponent("/join?step=review")}&intent=membership`);
      return;
    }
    go("review");
  };

  const signInInstead = () => {
    update({ accountPending: true });
    funnel("account_step", { plan: draft.plan, cycle: draft.cycle });
    flushFunnel();
    router.push(`/signin?next=${encodeURIComponent("/join?step=review")}&intent=membership`);
  };

  /* ---------------------------------------------------------------- step 3 */
  const offerHome = draft.address ? { line1: draft.address.line1, zip: draft.address.zip } : draft.addressId ? { addressId: draft.addressId } : null;
  const offer = useWelcomeOffer(isAuthenticated && step === "review", offerHome);
  const chosenOffer = offerPrice(offer, draft.plan, cycle);

  /* The account is the one paying: their name and email, saved without a second code where possible (as the welcome flow did). */
  const completeContact = async (): Promise<boolean> => {
    if (!user) return false;
    const need = missingContact(user);
    let fresh = user;
    // Each saved on its own: an email the server will not take (another account uses it) must not lose the name.
    if (need.name && draft.name.trim().split(/\s+/).length >= 2) await updateProfileName(draft.name.trim()).catch((error) => void readApiError(error));
    if (need.email && draft.email.trim() && user.phoneVerified !== false) await API.post("/api/auth/contact/email", { email: draft.email.trim() }).catch((error) => void readApiError(error));
    if (need.name || need.email) fresh = (await refreshUser().catch(() => null)) || user;
    const still = missingContact(fresh);
    if (!still.name && !still.phone && !still.email) return true;
    return ensureContact({ prefill: { name: draft.name, phone: draft.phone ? formatPhoneInput(draft.phone) : "", email: draft.email } });
  };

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

  const pay = async () => {
    if (pressing.current) return;
    pressing.current = true;
    setBusy(true);
    setBanner(null);
    try {
      if (!(await completeContact())) return;
      const addressId = await resolveAddressId();
      if (!addressId) {
        setErrors({ address: "Enter the address for the visit." });
        go("details");
        return;
      }
      // One saved visit per time, home and note: a second press reuses it instead of saving another.
      const draftKey = `${addressId}|${draft.date}|${draft.time}|${draft.note.trim()}`;
      let draftId = draft.draftFor === draftKey ? draft.draftId : "";
      if (!draftId) {
        const form = new FormData();
        form.append("addressId", addressId);
        form.append("note", draft.note.trim());
        form.append("requestedDate", draft.date);
        form.append("requestedTime", draft.time);
        form.append("holdToken", draft.holdToken || "");
        const saved = await API.post("/api/bookings/first-visit-draft", form);
        draftId = String(saved.data?.draftId || "");
        update({ draftId, draftFor: draftKey });
      }
      trackInitiateCheckout({ content_name: `membership_${draft.plan}`, currency: "USD" });
      const res = await API.post("/api/stripe/checkout/create-checkout-session", {
        plan: draft.plan,
        addressId,
        billingCycle: cycle,
        returnTo: "join",
        welcomeOffer: Boolean(chosenOffer),
        firstVisit: { draftId, holdToken: draft.holdToken || "", requestedDate: draft.date, requestedTime: draft.time },
        funnel: funnelContext(),
        ...checkoutTracking(),
        ...referralField(),
      });
      if (res.data?.holdToken) update({ holdToken: res.data.holdToken, holdFor: `${draft.date} ${draft.time}`, holdExpiresAt: res.data.holdExpiresAt || draft.holdExpiresAt });
      await applyServiceTextsOptIn();
      flushFunnel();
      window.location.assign(res.data.url);
    } catch (error) {
      const f = failure(error, "Something went wrong opening the payment page. Please try again - nothing was charged.");
      if (f.code === "SLOT_UNAVAILABLE") {
        update({ time: "", timeTapped: false, holdToken: "", holdFor: "", holdExpiresAt: "", draftId: "", draftFor: "" });
        timeTaken();
      } else if (f.code === "OUT_OF_SERVICE_AREA") {
        reportError("address_outside");
        setErrors({ address: f.message || "That address is outside Nassau and Suffolk." });
        update({ addressId: "", draftId: "", draftFor: "" });
        setUseNewAddress(true);
        go("details");
      } else if (WELCOME_OFFER_ERROR_CODES.includes(f.code)) {
        reportError("offer_ended");
        offer.refresh();
        setBanner({ tone: "warn", text: f.message });
      } else if (f.code === "ADDRESS_ALREADY_SUBSCRIBED") {
        reportError("already_member");
        await refreshUser();
        setBanner({ tone: "info", text: "This home already has a membership, so there's nothing to buy. Book your visit from your account.", action: { label: "Book a member visit", onClick: () => router.push("/book?visit=membership") } });
      } else if (f.code === "MEMBERSHIP_PAYMENT_RECOVERY_REQUIRED") {
        reportError("already_member");
        setBanner({ tone: "warn", text: "This home's membership payment needs attention. Update your payment in your account - no need to buy a new one." });
      } else if (f.code === "FIRST_VISIT_DRAFT_INVALID" || f.code === "TASK_REQUIRED" || f.code === "ADDRESS_REQUIRED") {
        reportError("draft_invalid");
        update({ draftId: "", draftFor: "" });
        setBanner({ tone: "warn", text: f.message || "Your visit details changed. Please check them and continue again." });
      } else if (f.code === "CHECKOUT_ALREADY_OPENING") {
        setBanner({ tone: "info", text: "Your payment page is already opening. Give it a few seconds, then try again if it doesn't appear." });
      } else {
        reportError(f.code === "NETWORK" ? "network" : "checkout_failed");
        setBanner({ tone: "warn", text: f.message });
      }
    } finally {
      pressing.current = false;
      setBusy(false);
    }
  };

  const changePlan = (id: PlanId, c: Cycle = cycle) => {
    if (id !== draft.plan || c !== draft.cycle) funnel("plan_selected", { plan: id, cycle: c });
    update({ plan: id, cycle: c });
  };

  if (!ready) return <div className="jn" aria-busy="true" style={{ minHeight: 480 }} />;

  /* ---------------------------------------------------------------- render */
  const when = draft.date && draft.time ? formatWhen(draft.date, draft.time) : "";
  const stepIndex = STEPS.indexOf(step);
  const homeLine = (() => {
    const home = homes.find((h) => h._id === draft.addressId);
    const a = home || draft.address;
    return a ? `${a.line1}${a.city ? `, ${a.city}` : ""}` : "";
  })();
  const regular = cycle === "annual" ? plan.annual * 100 : plan.monthly * 100;

  return (
    <div className="jn" data-join-step={step}>
      <ol className="jn-steps" aria-label="Steps">
        {STEPS.map((s, i) => (
          <li key={s} aria-current={s === step ? "step" : undefined} data-done={i < stepIndex ? "1" : undefined}>
            <span>{i + 1}</span> {STEP_LABEL[s]}
          </li>
        ))}
      </ol>

      <div className="jn-plan" data-join-plan={draft.plan}>
        <div>
          <b>{plan.name} membership</b>
          <span>
            {cycle === "annual" ? `${money(plan.annual)}/year` : `${money(plan.monthly)}/month`} · plus tax
          </span>
        </div>
        <button type="button" className="jn-textbtn" onClick={() => setChangingPlan((v) => !v)} aria-expanded={changingPlan} data-action="change-plan">
          {changingPlan ? "Done" : "Change"}
        </button>
      </div>
      {changingPlan ? (
        <div className="jn-planpick" role="group" aria-label="Plan">
          <div className="jn-cycle" role="group" aria-label="Billing">
            {(["monthly", "annual"] as Cycle[]).map((c) => (
              <button key={c} type="button" aria-pressed={cycle === c} onClick={() => changePlan(draft.plan, c)}>
                {c === "monthly" ? "Monthly" : "Annual (2 months free)"}
              </button>
            ))}
          </div>
          {CATALOG.map((p) => (
            <label key={p.id} className="jn-planopt">
              <input type="radio" name="jn-plan" checked={draft.plan === p.id} onChange={() => changePlan(p.id)} />
              <span>
                <b>{p.name}</b> {cycle === "annual" ? `${money(p.annual)}/year` : `${money(p.monthly)}/month`}
                <small>{p.pitch}</small>
              </span>
            </label>
          ))}
        </div>
      ) : null}

      {banner ? (
        <div className={`jn-banner jn-banner--${banner.tone}`} role="status" data-join-banner>
          <p>{banner.text}</p>
          {banner.action ? (
            <button type="button" className="jn-textbtn" onClick={banner.action.onClick}>
              {banner.action.label}
            </button>
          ) : null}
        </div>
      ) : null}

      {step === "visit" ? (
        <section aria-labelledby="jn-visit-title">
          <h1 className="jn-h1" id="jn-visit-title">
            Choose your first visit
          </h1>
          <p className="jn-sub">Pick an open time. We hold it for you while you finish. Each visit is up to 90 minutes of work.</p>
          <div className="jn-calendar">
            <SlotPicker
              date={draft.date}
              time={draft.time}
              held={draft.holdFor ? { date: draft.holdFor.split(" ")[0], time: draft.holdFor.split(" ")[1] } : null}
              onChange={(v) => {
                if (v.date !== draft.date || v.time !== draft.time) update({ date: v.date, time: v.time, timeTapped: false });
              }}
              onUserPick={(kind, v) => {
                // Only a person's own tap clears a message (the picker replacing a taken time must not hide why).
                setErrors({});
                if (kind === "time") {
                  update({ date: v.date, time: v.time, timeTapped: true });
                  funnel("time_chosen", { plan: draft.plan, cycle: draft.cycle, how: "tap" });
                }
              }}
              onNoOpenings={() => {
                setNoOpenings(true);
                reportError("no_availability", true);
              }}
              emptyNote={
                <div className="jn-empty" data-join-empty>
                  <p>
                    <b>No open times in the next few weeks.</b> We&rsquo;re fully booked right now. Call or text us and we&rsquo;ll find you a time, or check back soon - your plan choice is saved.
                  </p>
                  <a className="mh-btn jn-btn jn-btn--ghost" href="tel:+16315991363">
                    Call 631-599-1363
                  </a>
                </div>
              }
            />
          </div>
          {errors.when ? (
            <p className="jn-error" role="alert" data-join-error="when">
              {errors.when}
            </p>
          ) : null}
          <div className="jn-bar">
            <div className="jn-bar__sum">{when ? <b>{when}</b> : <span>Pick a time</span>}</div>
            <button type="button" className="jn-btn" onClick={continueVisit} disabled={busy || noOpenings || !draft.time} data-action="join-visit-continue">
              {busy ? "Holding…" : "Continue"}
            </button>
          </div>
        </section>
      ) : null}

      {step === "details" ? (
        <section aria-labelledby="jn-details-title" onFocusCapture={startDetails}>
          <h1 className="jn-h1" id="jn-details-title">
            Where and who
          </h1>
          <p className="jn-sub">
            First visit: <b>{when}</b>{" "}
            <button type="button" className="jn-textbtn" onClick={() => go("visit")}>
              Change
            </button>
          </p>

          <div className="bk-field">
            <span className="bk-label">Visit address</span>
            {isAuthenticated && homes.length && !useNewAddress ? (
              <div className="jn-homes" role="radiogroup" aria-label="Your homes">
                {homes.map((h) => (
                  <label key={h._id} className="jn-planopt">
                    <input type="radio" name="jn-home" checked={draft.addressId === h._id} onChange={() => update({ addressId: h._id, draftId: "", draftFor: "" })} />
                    <span>
                      <b>{h.line1}</b>
                      <small>
                        {h.city}, {h.zip}
                      </small>
                    </span>
                  </label>
                ))}
                <button type="button" className="jn-textbtn" onClick={() => { setUseNewAddress(true); update({ addressId: "" }); }}>
                  Use another address
                </button>
              </div>
            ) : (
              <AddressField
                value={typedAddress}
                onChange={(v) => {
                  setTypedAddress(v);
                  startDetails();
                  // Kept as it is entered, so a refresh or Back brings it back.
                  if (v?.line1 && v.city && v.zip) update({ address: { line1: v.line1, unit: v.unit, city: v.city, state: v.state || "NY", zip: v.zip, placeId: v.placeId, lat: v.lat, lng: v.lng }, addressId: "", draftId: "", draftFor: "" });
                }}
                onServiceArea={setArea}
                onPendingText={setAddressText}
                placeholder="Start typing your address"
              />
            )}
            {area === "outside" && !errors.address ? <p className="jn-error">We serve Nassau and Suffolk counties. That address is outside our area.</p> : null}
            {errors.address ? (
              <p className="jn-error" role="alert" data-join-error="address">
                {errors.address}
              </p>
            ) : null}
          </div>

          <label className="bk-field">
            <span className="bk-label">What should we start with?</span>
            <textarea
              className="bk-textarea bk-input"
              rows={3}
              value={draft.note}
              onChange={(e) => update({ note: e.target.value, draftId: "", draftFor: "" })}
              placeholder="e.g. Hang two shelves and fix a sticking door"
              maxLength={1000}
            />
            {errors.note ? (
              <span className="jn-error" role="alert" data-join-error="note">
                {errors.note}
              </span>
            ) : null}
          </label>

          {missing.name ? (
            <label className="bk-field">
              <span className="bk-label">Name</span>
              <input className="bk-input" autoComplete="name" value={draft.name} onChange={(e) => update({ name: e.target.value })} />
              {errors.name ? <span className="jn-error" role="alert">{errors.name}</span> : null}
            </label>
          ) : null}
          {missing.phone ? (
            <label className="bk-field">
              <span className="bk-label">Mobile</span>
              <input className="bk-input" type="tel" inputMode="tel" autoComplete="tel-national" value={draft.phone ? formatPhoneInput(draft.phone) : ""} onChange={(e) => update({ phone: digits(e.target.value).slice(0, 10) })} />
              {errors.phone ? <span className="jn-error" role="alert">{errors.phone}</span> : null}
            </label>
          ) : null}
          {missing.email ? (
            <label className="bk-field">
              <span className="bk-label">Email</span>
              <input className="bk-input" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} value={draft.email} onChange={(e) => update({ email: e.target.value })} />
              {errors.email ? <span className="jn-error" role="alert">{errors.email}</span> : null}
            </label>
          ) : null}

          {!isAuthenticated ? (
            <p className="jn-note">
              Next, confirm your mobile with a code to create your account. Already have one?{" "}
              <button type="button" className="jn-textbtn" onClick={signInInstead} data-action="join-signin">
                Sign in
              </button>
            </p>
          ) : null}

          <div className="jn-bar">
            <div className="jn-bar__sum">
              <b>{plan.name}</b> <span>{when}</span>
            </div>
            <button type="button" className="jn-btn" onClick={continueDetails} disabled={busy} data-action="join-details-continue">
              {isAuthenticated ? "Review" : "Continue"}
            </button>
          </div>
        </section>
      ) : null}

      {step === "review" ? (
        <section aria-labelledby="jn-review-title">
          <h1 className="jn-h1" id="jn-review-title">
            Review and pay
          </h1>

          <dl className="jn-summary" data-join-summary>
            <div>
              <dt>Plan</dt>
              <dd>
                {plan.name} membership, {cycle === "annual" ? "billed yearly" : "billed monthly"}
              </dd>
            </div>
            <div>
              <dt>Recurring price</dt>
              <dd data-join-recurring>{cycle === "annual" ? `${money(plan.annual)} a year` : `${money(plan.monthly)} a month`}</dd>
            </div>
            {chosenOffer ? (
              <div className="jn-summary__offer">
                <dt>Welcome offer</dt>
                <dd data-join-offer>
                  {offer.percentOff}% off your first {cycle === "annual" ? "year" : "month"}: {formatCents(chosenOffer.firstCents)} today
                  {offer.remainingMs > 0 ? <small> · offer ends in {Math.max(1, Math.ceil(offer.remainingMs / 60000))} min</small> : null}
                </dd>
              </div>
            ) : null}
            <div>
              <dt>Due today</dt>
              <dd data-join-due>
                {formatCents(chosenOffer ? chosenOffer.firstCents : regular)} <small>plus sales tax, shown on the payment page</small>
              </dd>
            </div>
            <div>
              <dt>First visit</dt>
              <dd>
                {when} · up to 90 minutes{" "}
                <button type="button" className="jn-textbtn" onClick={() => go("visit")}>
                  Change
                </button>
              </dd>
            </div>
            <div>
              <dt>Address</dt>
              <dd>
                {homeLine}{" "}
                <button type="button" className="jn-textbtn" onClick={() => go("details")}>
                  Change
                </button>
              </dd>
            </div>
          </dl>
          {draft.holdExpiresAt && !holdEnded ? (
            <p className="jn-note" data-join-hold>
              <HoldCountdown expiresAt={draft.holdExpiresAt} />
            </p>
          ) : null}
          {holdEnded ? (
            <div className="jn-banner jn-banner--warn" data-join-hold-ended>
              <p>Your held time ended. It may still be open.</p>
              <button type="button" className="jn-textbtn" onClick={reHold} disabled={busy}>
                Hold it again
              </button>
            </div>
          ) : null}
          <p className="jn-terms">{cycle === "annual" ? TERMS.annual : TERMS.monthly}</p>

          {serviceTextsOptIn ? <div className="jn-optin">{serviceTextsOptIn}</div> : null}
          <div className="jn-bar">
            <div className="jn-bar__sum">
              <b>{formatCents(chosenOffer ? chosenOffer.firstCents : regular)}</b> <span>+ tax today</span>
            </div>
            <button type="button" className="jn-btn" onClick={pay} disabled={busy} data-action="join-pay" aria-busy={busy}>
              {busy ? "Opening payment…" : "Continue to payment"}
            </button>
          </div>
          <p className="jn-fine">
            Secure payment by Stripe. By continuing you agree to the{" "}
            <Link href="/terms" target="_blank" className="jn-link">
              Terms
            </Link>
            .
          </p>
        </section>
      ) : null}
      {contactSheet}
    </div>
  );
}
