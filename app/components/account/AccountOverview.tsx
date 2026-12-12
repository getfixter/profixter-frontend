"use client";

/**
 * My Account: what you can do next, then the account itself.
 *
 * WHAT THIS PAGE HAS TO ANSWER, IN THE FIRST FEW SECONDS
 *
 *   Am I a member, and what can I do right now.
 *
 * Every customer who signs in without somewhere else to go lands here
 * (useCompleteSignIn), including the brand-new account that has nothing but a
 * verified phone number. So the first screen is a short list of real ways in,
 * not a dashboard of empty states:
 *
 *   Not a member   the free first visit (only when it is on offer, below),
 *                  then Membership, One-Time Visit and Full Day as one list,
 *                  each with the one fact that decides it.
 *   Member         their plan and its benefits with Book a visit as the one
 *                  primary action, the next visit, and four quick actions
 *                  (book, Full Day, plan & Loyalty, visit history). Their
 *                  Fixter sits beside it.
 *
 * Gifting is the shared GiftCallout for both. Nothing asks for an address up
 * front: the home is added on demand (AddHomeSheet) by whichever booking or
 * checkout needs it, and the quiet "Add your home" card is optional.
 *
 * NOTHING HERE IS INVENTED.
 *
 * Plan benefits come from PLAN_DETAILS, the same table the marketing pages
 * and the upgrade prompt read. Prices are the same figures the homepage and
 * the header menu quote (lib/business.ts, PLAN_DETAILS). Membership state
 * comes from the subscriptions endpoint, with the per-address coverage map as
 * the fallback. The next visit, the booking allowance and free-first-visit
 * eligibility all come from /bookings/next — never guessed from "they have no
 * subscription".
 *
 * FREE VISIT WITHOUT A HOME. /bookings/next is per property, so an account
 * with no home cannot be asked. Such an account has never booked anything
 * (every booking is made against a home) and, when it also has no
 * subscription history, the free visit is offered: /book/free then asks for
 * the home and checks it with the server before anything is booked, and says
 * plainly if it is not available. A lapsed member never sees it.
 *
 * EVERY ACTION HERE GOES SOMEWHERE REAL. No dead buttons: each one is an
 * existing route or an existing API call, and the two that depend on Stripe
 * are hidden rather than shown broken when there is no subscription behind
 * them.
 */

import { formatPhoneInput } from "@/lib/auth2";
import { useCallback, useEffect, useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowRightStartOnRectangleIcon,
  ArrowsUpDownIcon,
  CalendarDaysIcon,
  ClockIcon,
  CreditCardIcon,
  EnvelopeIcon,
  IdentificationIcon,
  LockClosedIcon,
  PhoneIcon,
  PlusIcon,
  SparklesIcon,
  UserCircleIcon,
} from "@heroicons/react/24/outline";

import GiftCallout from "@/app/components/gift/GiftCallout";
import AccountReferrals from "@/app/components/referral/AccountReferrals";
import { buttonClass } from "@/app/components/ui/Button";
import ManagePlanModal from "./ManagePlanModal";
import BookingsSection from "./BookingsSection";
import ChangePlanSheet from "./ChangePlanSheet";
import InstallAppCard from "@/app/components/pwa/InstallAppCard";
import { AddHomeCard, NamePromptCard } from "./ProfilePrompts";
import { getPrimaryFixter } from "@/lib/fixter";
import { PUBLIC_CONTACT_MAILTO } from "@/lib/contact";
import { BUSINESS_PHONE_DISPLAY, BUSINESS_PHONE_E164 } from "@/lib/seo";
import { ONE_TIME_FALLBACK } from "@/lib/business";
import { BOOKING_LINKS } from "@/lib/site-architecture";
import { PLAN_DETAILS, type PlanType } from "@/lib/stripe-links";
import { getNextBooking, type NextBookingResponse } from "@/lib/booking-service";
import {
  createBillingPortalSession,
  getLoyaltyStatus,
  getMySubscriptions,
  getSubscriptionActionErrorMessage,
  needsPaymentRecovery,
  type LoyaltyStatus,
  type ManagedSubscription,
} from "@/lib/subscription-service";

import type { AccountAddress, AccountFormData, ActiveTab } from "./types";

/* -------------------------------------------------------------------------- */

const ACTIVE_STATUSES = ["active", "trialing"];

function isLive(subscription: ManagedSubscription | null | undefined) {
  return ACTIVE_STATUSES.includes(String(subscription?.status || "").toLowerCase());
}

function planKeyOf(value: unknown): PlanType | null {
  const key = String(value || "").trim().toLowerCase();
  return (["basic", "plus", "premium", "elite"] as string[]).includes(key)
    ? (key as PlanType)
    : null;
}

function addressLine(address: AccountAddress | null | undefined) {
  if (!address) return "";
  return [address.line1, address.city, address.state, address.zip]
    .filter((part) => String(part || "").trim())
    .join(", ");
}

/**
 * Monthly or annual, in the customer's words.
 *
 * Stripe's own vocabulary — interval, current_period_end, price nickname —
 * is not what somebody wants to read about their own membership.
 */
function billingLine(subscription: ManagedSubscription | null) {
  if (!subscription) return "";
  const cycle = String(
    (subscription as { billingCycle?: string }).billingCycle || ""
  ).toLowerCase();
  if (cycle === "annual" || cycle === "yearly") return "Billed yearly";
  if (cycle === "monthly") return "Billed monthly";
  return "";
}

/* The lowest monthly plan price, the same "From $149/mo" the header menu quotes. */
const FROM_PRICE = Math.min(...PLAN_DETAILS.map((p) => p.price));

function Chevron() {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none">
      <path d="m9 18 6-6-6-6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Skeleton() {
  return (
    <div className="acct-stack" aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading your account</span>
      {[0, 1, 2].map((i) => (
        <div key={i} className="acct-card">
          <div className="acct-skeleton" style={{ width: 160 }} />
          <div className="acct-skeleton mt-3" style={{ maxWidth: 380 }} />
          <div className="acct-skeleton mt-2" style={{ width: "60%", maxWidth: 260 }} />
        </div>
      ))}
    </div>
  );
}

/** One way in: name and one line on the left, the deciding fact on the right. */


/* -------------------------------------------------------------------------- */

export default function AccountOverview({
  formData,
  onSwitchTab,
  onLogout,
}: {
  formData: AccountFormData;
  onSwitchTab: (tab: ActiveTab) => void;
  onLogout: () => void;
}) {
  const addresses = useMemo<AccountAddress[]>(
    () => (formData.addresses || []) as AccountAddress[],
    [formData.addresses]
  );

  const [subscriptions, setSubscriptions] = useState<ManagedSubscription[]>([]);
  const [managePlanOpen, setManagePlanOpen] = useState(false);
  const [managePlanLoyalty, setManagePlanLoyalty] = useState<LoyaltyStatus | null>(null);
  const [next, setNext] = useState<NextBookingResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [portalBusy, setPortalBusy] = useState(false);
  const [portalError, setPortalError] = useState("");
  const [changePlanOpen, setChangePlanOpen] = useState(false);
  const [planNotice, setPlanNotice] = useState("");

  /*
   * Which property this page is about.
   *
   * DERIVED, not synchronised. State holds only an explicit choice; the
   * fallback is computed. Mirroring the default into state through an
   * effect is the pattern the React Compiler rejects, and it also gives a
   * first render where the two disagree.
   *
   * Order: the property with cover, then the account default, then the
   * first. A customer with one property never sees the switcher at all.
   */
  const [chosenAddressId, setChosenAddressId] = useState<string | null>(null);
  const defaultAddressId = useMemo(() => {
    if (!addresses.length) return "";
    const preferred =
      addresses.find((a) => a.hasActiveSubscription) ||
      addresses.find((a) => String(a._id) === String(formData.defaultAddressId)) ||
      addresses[0];
    return String(preferred._id);
  }, [addresses, formData.defaultAddressId]);
  const addressId = chosenAddressId ?? defaultAddressId;

  const address = useMemo(
    () => addresses.find((a) => String(a._id) === String(addressId)) || null,
    [addresses, addressId]
  );

  useEffect(() => {
    let alive = true;
    (async () => {
      const [subs, nextBooking] = await Promise.all([
        getMySubscriptions().catch(() => ({ subscriptions: [] })),
        addressId ? getNextBooking(addressId).catch(() => null) : Promise.resolve(null),
      ]);
      if (!alive) return;
      setSubscriptions(subs.subscriptions || []);
      setNext(nextBooking);
      setLoading(false);
    })();
    return () => {
      alive = false;
    };
  }, [addressId]);

  /* The subscription covering the property being viewed, if any. */
  const subscription = useMemo(() => {
    const live = subscriptions.filter(isLive);
    return (
      live.find((s) => String(s.addressId || "") === String(addressId)) ||
      /* A legacy subscription with no address still covers the default one. */
      live.find((s) => !s.addressId) ||
      null
    );
  }, [subscriptions, addressId]);

  /*
   * Membership is decided by the SERVER's coverage flag first, because it is
   * the same answer every other members-only surface uses. The subscription
   * row is what fills in the detail; a gift grants cover without one.
   */
  const covered = Boolean(address?.hasActiveSubscription) || isLive(subscription);
  const planKey =
    planKeyOf(subscription?.subscriptionType) || planKeyOf(address?.plan) || null;
  const plan = planKey ? PLAN_DETAILS.find((p) => p.id === planKey) || null : null;
  const viaGift = covered && !isLive(subscription);

  /*
   * A failed renewal Stripe is still retrying: the membership has not ended,
   * and the way back is to pay, not to buy again (2026-10-30).
   */
  const paymentAttention = !covered && subscriptions.some((s) => needsPaymentRecovery(s));

  /* A former member: they had one, and it is over. */
  const lapsed =
    !covered &&
    !paymentAttention &&
    subscriptions.some((s) =>
      ["canceled", "cancelled", "expired"].includes(String(s.status || "").toLowerCase())
    );

  /*
   * The free first visit, ONLY when the server says this property is
   * genuinely eligible - or, for an account with no home yet, when nothing
   * on the account rules it out (see the header). Never inferred from "not a
   * member" alone.
   */
  const freeVisitForHome = Boolean(next?.freeFirstVisitAvailable) && next?.introVisitServiceable !== false;
  const freeVisitBeforeHome = !addresses.length && !covered && subscriptions.length === 0;
  const freeVisit = !covered && (address ? freeVisitForHome : freeVisitBeforeHome);
  const outsideArea = Boolean(address) && !covered && next?.introVisitServiceable === false;

  /*
   * Manage Plan now opens OUR summary first, and creating the Stripe session is
   * deferred until the member actually chooses to continue.
   *
   * That ordering is the point. A portal session is a real Stripe object with a
   * live URL, and minting one for somebody who glances at the modal and closes
   * it is waste with no upside. It also means the modal genuinely costs nothing
   * to dismiss, which is what separates it from a retention gate.
   */
  const openManagePlan = useCallback(async () => {
    setPortalError("");
    setManagePlanOpen(true);

    const targetAddressId = subscription?.addressId || addressId || null;
    if (!targetAddressId) return;

    try {
      const status = await getLoyaltyStatus(String(targetAddressId));
      setManagePlanLoyalty(status);
    } catch {
      /*
       * A missing Loyalty panel is a smaller failure than a blocked Manage
       * Plan. The modal still opens, still summarises the membership, and
       * Continue still works.
       */
      setManagePlanLoyalty(null);
    }
  }, [subscription, addressId]);

  const continueToPortal = useCallback(async () => {
    setPortalBusy(true);
    setPortalError("");
    try {
      const { url } = await createBillingPortalSession({
        addressId: subscription?.addressId || addressId || undefined,
      });
      window.location.href = url;
    } catch (err: unknown) {
      /*
       * Shown in place rather than through alert(). A portal that cannot
       * open is a state this page has to survive, not an interruption.
       */
      setPortalError(getSubscriptionActionErrorMessage(err));
      setPortalBusy(false);
    }
  }, [subscription, addressId]);

  const firstName = (formData.name || "").trim().split(/\s+/)[0] || "";
  /* Registration 2.0: a customer may have only a phone, or only an email. */
  const contactLine = (formData.email || "").trim() || formatPhoneInput(String(formData.phone || ""));

  if (loading) return <Skeleton />;

  const fixter = getPrimaryFixter();

  return (
    <div className="acct-grid">
      <div className="acct-stack">
        {/* ─────────────────────────── Greeting ─────────────────────────── */}
        <header className="acct-hello">
          <div className="min-w-0">
            <h1 className="acct-hello__title">{firstName ? `Hello, ${firstName}` : "Welcome to Profixter"}</h1>
            <p className="acct-hello__meta">
              {[contactLine, addresses.length > 1 || covered ? "" : addressLine(address)].filter(Boolean).join(" · ") ||
                "Your account"}
            </p>
          </div>

          {/*
            Property context. Only drawn when there is a genuine choice to
            make — a selector with one option is furniture, not a control.
          */}
          {addresses.length > 1 ? (
            <div className="w-full min-w-0 sm:w-[300px]">
              <label htmlFor="acct-property" className="acct-label">
                Viewing property
              </label>
              <select
                id="acct-property"
                value={addressId}
                onChange={(e) => {
                  setChosenAddressId(e.target.value);
                  setLoading(true);
                }}
                className="acct-select"
              >
                {addresses.map((a) => (
                  <option key={String(a._id)} value={String(a._id)}>
                    {a.line1}
                    {a.hasActiveSubscription ? " · Member" : ""}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
        </header>

        <NamePromptCard />

        {covered ? (
          <>
            {/* ───────────────────────── Membership ───────────────────────── */}
            <section className="acct-card" aria-labelledby="acct-plan" data-acct-state="member">
              <h2 id="acct-plan" className="acct-card__title">
                {plan ? `${plan.name} Membership` : "Membership"}
              </h2>
              <p className="acct-meta">
                <span className="acct-status">Active</span>
                {viaGift ? <span>Gift membership</span> : billingLine(subscription) ? <span>{billingLine(subscription)}</span> : null}
                {address ? <span className="break-words">{address.line1}</span> : null}
              </p>

              {/*
                The allowance, only when the server actually told us. A
                "0 of 0" line invented from missing data reads as a fault.
                (The benefit list lives on the plan page: here it was the
                same three lines on every visit.)
              */}
              {typeof next?.bookingLimit === "number" && next.bookingLimit > 0 ? (
                <p className="acct-allowance" data-allowance>
                  <CalendarDaysIcon aria-hidden="true" />
                  {next.activeCount || 0} of {next.bookingLimit} {next.bookingLimit === 1 ? "visit" : "visits"} booked
                </p>
              ) : null}

              <Link href="/book/handyman" className={buttonClass({ variant: "primary", block: true })} data-action="acct-book">
                <PlusIcon aria-hidden="true" className="h-5 w-5" />
                Book a visit
              </Link>

              {/* Everything else about the plan, one tap each, icon first. */}
              <div className="acct-quick" role="group" aria-label="Membership">
                {/* Mobile redesign (2026-12): price and start date shown before anything changes. */}
                {isLive(subscription) && subscription?.stripeManaged && !subscription?.cancelAtPeriodEnd ? (
                  <button
                    type="button"
                    onClick={() => {
                      setPlanNotice("");
                      setChangePlanOpen(true);
                    }}
                    className="acct-quick__btn"
                    data-action="change-plan"
                  >
                    <ArrowsUpDownIcon aria-hidden="true" />
                    <span>Change plan</span>
                  </button>
                ) : null}
                {/*
                  Billing goes to OUR summary first and then the Stripe portal:
                  card, invoices, cancel. Only when a real subscription sits
                  behind it - a gift has no billing to manage.
                */}
                {isLive(subscription) ? (
                  <button type="button" onClick={openManagePlan} className="acct-quick__btn" data-action="billing">
                    <CreditCardIcon aria-hidden="true" />
                    <span>Billing</span>
                  </button>
                ) : null}
                <button type="button" onClick={() => onSwitchTab("plan")} className="acct-quick__btn" data-action="plan-details">
                  <SparklesIcon aria-hidden="true" />
                  <span>Loyalty</span>
                </button>
              </div>

              {planNotice ? (
                <p role="status" className="acct-note" data-plan-notice>
                  {planNotice}
                </p>
              ) : null}

              {viaGift ? (
                <p className="ui-small mt-3">
                  This membership was a gift, so there is nothing to bill and nothing to cancel.
                </p>
              ) : null}

              {portalError ? (
                <p role="alert" className="acct-error">
                  {portalError} You can still manage your membership from{" "}
                  <button type="button" onClick={() => onSwitchTab("plan")} className="font-semibold underline underline-offset-2">
                    Membership details
                  </button>
                  .
                </p>
              ) : null}
            </section>

            {/* ───────────── Visits: edit, reschedule, cancel (mobile redesign) ───────────── */}
            <section className="acct-card" aria-labelledby="acct-visits" data-acct-visits>
              <BookingsSection variant="account" />
            </section>
          </>
        ) : (
          <>
            {/* ───────────── Not a member: the ways in, plainly ───────────── */}
            {freeVisit ? (
              <section className="acct-card acct-offer" aria-labelledby="acct-free" data-acct-state="free-visit">
                <div className="min-w-0">
                  <p className="ui-eyebrow ui-eyebrow--accent">Free Visit</p>
                  <h2 id="acct-free" className="acct-card__title mt-1">
                    Let&rsquo;s take a look at your to-do list.
                  </h2>
                  <p className="acct-card__text">
                    We&rsquo;ll visit your home, go over your list and help you find the right Profixter service. Free, no card needed.
                    {!address ? " We'll check your address when you book." : ""}
                  </p>
                </div>
                <Link href={BOOKING_LINKS.freeVisit.href} className={buttonClass({ variant: "accent" })}>
                  Book your free visit
                </Link>
              </section>
            ) : null}

            {paymentAttention ? (
              <section className="acct-card" aria-labelledby="acct-attention" data-acct-state="payment-attention">
                <h2 id="acct-attention" className="acct-card__title">
                  Your membership payment needs attention
                </h2>
                <p className="acct-card__text">
                  We could not process your renewal. Your membership has not ended, but booking new visits is paused
                  until the payment goes through. There is no need to buy a new membership.
                </p>
                <div className="acct-card__actions">
                  <Link href="/account?tab=plan" className={buttonClass({ variant: "primary" })}>
                    Update payment
                  </Link>
                </div>
              </section>
            ) : null}

            {lapsed ? (
              <section className="acct-card" aria-labelledby="acct-lapsed" data-acct-state="lapsed">
                <h2 id="acct-lapsed" className="acct-card__title">
                  Your membership has ended
                </h2>
                <p className="acct-card__text">
                  You can start again whenever you like — the same plans, at the same prices.
                </p>
                <div className="acct-card__actions">
                  <Link href={BOOKING_LINKS.memberships.href} className={buttonClass({ variant: "primary" })}>
                    See Membership Plans
                  </Link>
                </div>
              </section>
            ) : null}

            {outsideArea ? (
              <p className="acct-note !mt-0" role="status">
                We&rsquo;re not in your area yet. Profixter serves Nassau and Suffolk counties on Long Island.
              </p>
            ) : null}

            <section className="acct-card" aria-labelledby="acct-plan" data-acct-state="customer">
              <h2 id="acct-plan" className="acct-card__title">
                {freeVisit ? "Or book a handyman" : "Book a handyman"}
              </h2>
              <p className="acct-card__text">
                Pick a time, tell us the job, then choose One-Time Visit (${ONE_TIME_FALLBACK.priceDollars}), a membership (from $
                {FROM_PRICE}/mo) or a Full Day.
              </p>
              <div className="acct-card__actions">
                <Link href="/book/handyman" className={buttonClass({ variant: "primary" })} data-action="acct-book">
                  Book a handyman
                </Link>
                <Link href={BOOKING_LINKS.memberships.href} className={buttonClass({ variant: "ghost" })} data-action="compare-plans">
                  Compare membership plans
                </Link>
              </div>
            </section>

            <section className="acct-card" aria-labelledby="acct-visits" data-acct-visits>
              <BookingsSection variant="account" />
            </section>

            <AddHomeCard hasHome={addresses.length > 0} />
          </>
        )}

        {/*
          Gifting, through the SHARED component rather than a second version
          written here. Keeping the account and the homepage on one component
          is what stops them drifting into selling slightly different products.
        */}
        {/*
          Referrals (2026-11-20): any signed-in customer, member or not. The
          card opens the referral popup and lists what the link has earned.
        */}
        <InstallAppCard context="account" />

        <AccountReferrals
          defaultName={String(formData.name || "")}
          defaultAddress={address ? { line1: address.line1, unit: (address as { unit?: string }).unit, city: address.city, state: address.state, zip: address.zip } : null}
        />

        <GiftCallout variant="bar" audience={covered ? "member" : "public"} headingId="acct-gift" />

        {/* ───────────────────────── Account tools ──────────────────────── */}
        <section className="acct-card acct-card--flush" aria-labelledby="acct-tools">
          <h2 id="acct-tools" className="acct-section-title px-[18px] pt-4 sm:px-6">
            Account
          </h2>
          <ul className="acct-list mt-1">
            {[
              {
                label: "Personal information",
                hint: "Name, contact, homes, messages",
                icon: UserCircleIcon,
                onClick: () => onSwitchTab("personal"),
              },
              { label: "Visit history", hint: "Past and upcoming", icon: ClockIcon, href: "/book#your-visits" },
              {
                label: covered ? "Membership details" : "Membership",
                hint: covered ? "Plan, renewal, cancel" : "Plans, gifts you sent or received",
                icon: IdentificationIcon,
                onClick: () => onSwitchTab("plan"),
              },
              /*
                Billing and invoices are the same destination, because invoice
                history lives inside the Stripe portal and there is no separate
                receipts page to send anybody to. Only offered when there is a
                subscription behind it.
              */
              /* A member reaches billing from the Billing tile on the plan card. */
              ...(isLive(subscription) && !covered
                ? [
                    {
                      label: "Billing & invoices",
                      hint: "Card, receipts",
                      icon: CreditCardIcon,
                      /*
                       * The same door as Manage Plan, so there is one path to
                       * Stripe and one place a portal session is created.
                       */
                      onClick: openManagePlan,
                    },
                  ]
                : []),
              { label: "Password & security", hint: "Password, delete account", icon: LockClosedIcon, onClick: () => onSwitchTab("password") },
            ].map((item) => {
              const Icon = item.icon;
              const inner = (
                <>
                  <Icon aria-hidden="true" className="acct-row__icon" />
                  <span className="min-w-0 flex-1">
                    <span className="acct-row__label">{item.label}</span>
                    <span className="acct-row__hint">{item.hint}</span>
                  </span>
                  <span className="acct-row__chev">
                    <Chevron />
                  </span>
                </>
              );
              return (
                <li key={item.label}>
                  {"href" in item && item.href ? (
                    <Link href={item.href} className="acct-row">
                      {inner}
                    </Link>
                  ) : (
                    <button type="button" onClick={item.onClick} className="acct-row">
                      {inner}
                    </button>
                  )}
                </li>
              );
            })}
            <li>
              <button type="button" onClick={onLogout} className="acct-row acct-row--danger">
                <ArrowRightStartOnRectangleIcon aria-hidden="true" className="acct-row__icon" />
                <span className="acct-row__label">Log out</span>
              </button>
            </li>
          </ul>
        </section>

        {/*
          Manage Plan opens here first. Nothing about Stripe is created until the
          member presses Continue, so closing this costs nothing and creates
          nothing.
        */}
        {changePlanOpen && subscription ? (
          <ChangePlanSheet
            subscription={subscription}
            onClose={() => setChangePlanOpen(false)}
            onChanged={(next, message) => {
              setSubscriptions((current) => current.map((s) => (s._id === next._id ? next : s)));
              setPlanNotice(message);
              setChangePlanOpen(false);
            }}
          />
        ) : null}

        <ManagePlanModal
          open={managePlanOpen}
          subscription={subscription}
          loyalty={managePlanLoyalty}
          busy={portalBusy}
          error={portalError}
          onContinue={continueToPortal}
          onClose={() => {
            setManagePlanOpen(false);
            setPortalError("");
          }}
        />
      </div>

      {/*
        The column beside the main one on a wide screen, and simply the end of
        the page on a narrow one. Useful, never the reason somebody came.
      */}
      <aside className="acct-stack" aria-label="Help and your Fixter">
        {covered ? (
          <section className="acct-card" aria-labelledby="acct-fixter">
            <h2 id="acct-fixter" className="acct-label">
              Your Fixter
            </h2>
            {/*
              Same record as the booking page - getPrimaryFixter - so there is
              one source for who the Fixter is. The number is DISPLAYED and not
              linked, which is the existing decision in lib/fixter: booking
              stays in the system rather than drifting out one call at a time.
            */}
            <div className="mt-2 flex items-center gap-3">
              <Image
                src={fixter.photoSrc}
                alt=""
                width={48}
                height={48}
                className="h-12 w-12 shrink-0 rounded-full object-cover"
                style={{ objectPosition: fixter.photoPosition }}
              />
              <div className="min-w-0">
                <p className="text-[15px] font-semibold text-[color:var(--ui-ink)]">{fixter.firstName}</p>
                <p className="ui-small">Your primary Fixter</p>
                <p className="ui-num text-[14px] font-medium text-[color:var(--ui-text-2)]">{fixter.phoneDisplay}</p>
              </div>
            </div>
          </section>
        ) : null}

        <section className="acct-card" aria-labelledby="acct-help">
          <h2 id="acct-help" className="acct-label">
            Need help?
          </h2>
          <div className="acct-quick acct-quick--2 mt-2">
            <a href={`tel:${BUSINESS_PHONE_E164}`} className="acct-quick__btn" data-action="call-office">
              <PhoneIcon aria-hidden="true" />
              <span>{BUSINESS_PHONE_DISPLAY}</span>
            </a>
            <a href={PUBLIC_CONTACT_MAILTO} className="acct-quick__btn" data-action="email-office">
              <EnvelopeIcon aria-hidden="true" />
              <span>Email us</span>
            </a>
          </div>
        </section>
      </aside>
    </div>
  );
}
