/**
 * The membership homepage's questions and answers. One list, read by the page
 * (MembershipHome) and by its FAQPage markup (app/page.tsx), so the two cannot
 * drift. Every answer restates something the system already does:
 *
 *  - month to month: Stripe subscriptions cancel at the period end
 *    (BackEnd routes/subscriptions.js, cancel_at_period_end); the Terms say a
 *    started period is not refunded;
 *  - pace: BackEnd routes/bookings.js allows 1 booked visit on Basic, 2 on the
 *    others; there is no monthly visit count;
 *  - lead time: member visits are booked at least 7 days ahead
 *    (BackEnd utils/bookingLeadTime MEMBER_VISIT_MIN_LEAD_DAYS); the first
 *    visit, chosen at checkout, is exempt (utils/membershipFirstVisit);
 *  - Priority Visits, Full Day, supplies: app/data/plan-benefits accuracy notes;
 *  - service area: Nassau and Suffolk (utils/serviceArea).
 */
export const MEMBERSHIP_FAQ: Array<{ q: string; a: string; link?: { href: string; label: string } }> = [
  {
    q: "What does month to month mean?",
    a: "There's no contract. You're billed each month, plus applicable sales tax, and you can cancel anytime in your account. Your plan stays active until the end of the month you've paid for; partial months aren't refunded.",
  },
  {
    q: "How many visits do I get?",
    a: "There's no monthly visit count. Book as often as you need: your plan sets how many visits you can have booked at the same time - one on Basic, up to two on Plus, Premium and Elite.",
  },
  {
    q: "How soon can I get a visit?",
    a: "You pick your first visit when you join, from the open times on the calendar. After that, you book each visit from the open times on the calendar. Premium and Elite include Priority Visits for jobs that can't wait, subject to availability.",
  },
  {
    q: "What if a job takes longer than 90 minutes?",
    a: "We can split the work into more than one visit, based on availability. Elite includes a Full Day each month, up to 8 hours, for bigger jobs.",
  },
  {
    q: "Are supplies included?",
    a: "Plus, Premium and Elite include small supplies: screws, anchors, caulk and sealant. Fixtures, appliances and project materials are quoted separately.",
  },
  {
    q: "What isn't included?",
    a: "Big remodels, structural work, large electrical or plumbing projects and appliance repairs aren't handyman visits. For those, see Projects.",
    link: { href: "/projects", label: "Larger projects" },
  },
  {
    q: "Where do you work?",
    a: "Nassau and Suffolk counties on Long Island.",
  },
  {
    q: "Can I reschedule?",
    a: "Yes. Please reschedule early so we can offer the time to another customer.",
  },
];
