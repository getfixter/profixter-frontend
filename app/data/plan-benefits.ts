import type { Plan } from "@/app/data/content";

type PlanName = Plan["name"];

/**
 * The seven rows, in one fixed order, for all four plans.
 *
 * WHY A MATRIX AND NOT A LADDER.
 *
 * The ladder showed only what each tier ADDED, which explained the structure
 * and destroyed the value: Premium is a hundred dollars more than Plus and
 * added exactly one line, so the more you paid the emptier the card looked.
 * "Everything in Plus" was an IOU that asked the reader to scroll up and
 * reassemble the total in their head, and nobody does that.
 *
 * So every plan now shows the SAME rows in the SAME positions, and only the
 * marks change. Switching from Plus to Premium leaves row 5 where it is and
 * turns it on, which is a thing you can watch happen. Rows switched on run
 * 3 / 4 / 5 / 7, so the box visibly fills as the price rises and Elite is the
 * only state with nothing greyed out.
 *
 * ACCURACY. Every row here is checked against what the system actually does:
 *
 *   pace      routes/bookings.js: `plan === "basic" ? 1 : plan ? 2 : 0`.
 *             Elite is 2, not 3. Never described as a monthly quantity - it is
 *             a pace, and "allowance"/"limit" wording is settled elsewhere.
 *   fullDay   utils/fullDayEntitlements.js grants one per MEMBERSHIP MONTH,
 *             annual members included. It said "per billing period", which
 *             gave an annual member one for the whole year; the entitlement
 *             now slices the year into months, so "/ month" is true on both
 *             cycles and needs no per-cycle wording here.
 *   priority  Has no backend entitlement or counter anywhere - it is delivered
 *             by scheduling. The copy is the whole definition of the benefit,
 *             which is exactly why it keeps "subject to availability". Shown
 *             as "Emergency visit" since 2026-12, one a month on Premium and
 *             Elite (Elite said two before; members who joined then are an
 *             open owner decision).
 *   supplies  Plus and above include small materials; fixtures, appliances and
 *             project materials are quoted separately.
 */
export type BenefitRow = {
  id: string;
  /** How the row reads for a plan that does NOT include it. */
  off: string;
  /**
   * How it reads for a plan that DOES. A string means every plan includes it;
   * a partial record means only the plans named include it, and the wording is
   * allowed to differ where the number itself differs.
   */
  on: string | Partial<Record<PlanName, string>>;
  /** A single short line, shown only when the row is on. Never an explanation. */
  detail?: string;
};

export const BENEFIT_ROWS: BenefitRow[] = [
  {
    id: "visits",
    /*
     * What a visit is for, not "any home task": appliance repair, whole-room
     * painting, panels and re-piping, renovations and multi-day work are not
     * handyman visits (lib/business NOT_HANDYMAN_WORK). The detail is the
     * everyday list from /membership.
     */
    off: "90-minute visits for small repairs",
    on: "90-minute visits for small repairs",
    detail: "Maintenance, mounting, fixtures, drywall, doors and caulking.",
  },
  {
    id: "team",
    off: "The same local team every time",
    on: "The same local team every time",
  },
  {
    id: "pace",
    off: "Book visits as you need them",
    on: {
      Basic: "Book 1 visit at a time",
      Plus: "Book up to 2 visits at a time",
      Premium: "Book up to 2 visits at a time",
      Elite: "Book up to 2 visits at a time",
    },
    detail: "As often as you need.",
  },
  {
    id: "supplies",
    off: "Small supplies included",
    on: {
      Plus: "Small supplies included",
      Premium: "Small supplies included",
      Elite: "Small supplies included",
    },
    detail: "Screws, anchors, caulk and sealant.",
  },
  {
    /*
     * Store pickup (2026-12). Premium and Elite include the trip to a
     * hardware store when a job needs parts; Basic and Plus pay a trip charge
     * for it. There is no store-pickup logic in the backend: the trip charge
     * is applied by the owner (Admin "Charge extra") and no amount is
     * published here, so nothing on the site names a new price.
     */
    id: "storePickup",
    off: "Store pickup: trip charge",
    on: {
      Premium: "Store pickup included",
      Elite: "Store pickup included",
    },
    detail: "A trip to the hardware store when the job needs parts.",
  },
  {
    id: "priority",
    off: "Emergency visit",
    on: {
      Premium: "1 Emergency visit / month",
      Elite: "1 Emergency visit / month",
    },
    detail: "When it can't wait. Subject to availability.",
  },
  {
    id: "fullDay",
    off: "A Full Day of work",
    on: { Elite: "1 Full Day / month" },
    detail: "Up to 8 hours for a bigger job.",
  },
  {
    id: "projects",
    off: "10% off larger projects",
    on: { Elite: "10% off larger projects" },
  },
];

export function benefitIncluded(row: BenefitRow, plan: PlanName): boolean {
  return typeof row.on === "string" ? true : Boolean(row.on[plan]);
}

export function benefitLabel(row: BenefitRow, plan: PlanName): string {
  if (typeof row.on === "string") return row.on;
  return row.on[plan] || row.off;
}

/**
 * Annual billing charges ten months and runs for twelve. The live Stripe annual
 * prices are exactly ten times the monthly ones ($1,490 / $2,490 / $3,490 /
 * $4,990). PlansSection and the structured data keep their own copy of the same
 * constant for historical reasons; this is the one new code should use.
 */
export const ANNUAL_MONTHS_CHARGED = 10;

export function annualPrice(plan: Plan): number {
  return plan.price * ANNUAL_MONTHS_CHARGED;
}

/**
 * The definitive comparison (/membership/plans, mobile redesign 2026-12): one
 * row per practical difference, one short cell per plan, so all four plans
 * fit a phone's width side by side with no sideways scrolling. Same facts as
 * BENEFIT_ROWS above (each cell is checked against the system the same way).
 */
export type CompareRow = { id: string; label: string; note?: string; cells: Record<PlanName, string> };
const ALL = (v: string): Record<PlanName, string> => ({ Basic: v, Plus: v, Premium: v, Elite: v });
export const NOT_INCLUDED = "—";
export const COMPARE_ROWS: CompareRow[] = [
  { id: "visits", label: "Visit length", note: "Labor for small repairs, mounting, fixtures, drywall, doors and caulking.", cells: ALL("90 min") },
  { id: "pace", label: "Visits booked at a time", note: "Book as often as you need.", cells: { Basic: "1", Plus: "2", Premium: "2", Elite: "2" } },
  { id: "supplies", label: "Small supplies", note: "Screws, anchors, caulk and sealant.", cells: { Basic: NOT_INCLUDED, Plus: "Included", Premium: "Included", Elite: "Included" } },
  { id: "storePickup", label: "Store pickup", note: "A trip to the hardware store when the job needs parts.", cells: { Basic: "Trip charge", Plus: "Trip charge", Premium: "Included", Elite: "Included" } },
  { id: "priority", label: "Emergency visit", note: "A Priority Visit for something that can't wait. Subject to availability.", cells: { Basic: NOT_INCLUDED, Plus: NOT_INCLUDED, Premium: "1 / month", Elite: "1 / month" } },
  { id: "fullDay", label: "Full Day", note: "One Fixter for up to 8 hours on a bigger list.", cells: { Basic: NOT_INCLUDED, Plus: NOT_INCLUDED, Premium: NOT_INCLUDED, Elite: "1 / month" } },
  { id: "projects", label: "Larger projects", cells: { Basic: NOT_INCLUDED, Plus: NOT_INCLUDED, Premium: NOT_INCLUDED, Elite: "10% off" } },
  { id: "team", label: "Same local team", cells: ALL("Yes") },
];
