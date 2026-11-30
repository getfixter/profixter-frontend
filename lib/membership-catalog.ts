/**
 * The membership plans as the homepage and the /join purchase path show them.
 *
 * Built from the two sources that are already checked against the live system,
 * never retyped: prices from PLAN_DETAILS (lib/stripe-links, equal to the live
 * Stripe prices and BackEnd utils/subscriptionManagement PLAN_CATALOG -
 * $149 / $249 / $349 / $499 a month, annual exactly ten months), and what each
 * plan includes from BENEFIT_ROWS (app/data/plan-benefits, accuracy notes
 * there). Stripe charges the real price; changing a price here changes nothing
 * a customer pays, and price changes need the owner's approval anyway.
 */
import { PLAN_DETAILS } from "@/lib/stripe-links";
import { ANNUAL_MONTHS_CHARGED, BENEFIT_ROWS, benefitIncluded, benefitLabel } from "@/app/data/plan-benefits";

export type PlanId = "basic" | "plus" | "premium" | "elite";
export type Cycle = "monthly" | "annual";

export type CatalogPlan = {
  id: PlanId;
  name: "Basic" | "Plus" | "Premium" | "Elite";
  monthly: number;
  annual: number;
  /** One short line: who it is for. */
  pitch: string;
  /** Rows this plan includes, in the matrix order, with their one-line detail. */
  includes: Array<{ id: string; label: string; detail?: string }>;
  /** Rows it does not include (shown greyed on wide screens only). */
  excludes: string[];
};

const PITCH: Record<PlanId, string> = {
  basic: "Steady help, one visit at a time.",
  plus: "Two visits booked at once, small supplies included.",
  premium: "Adds a Priority Visit each month for jobs that can't wait.",
  elite: "Adds a Full Day each month for bigger jobs.",
};

export const PLAN_IDS: PlanId[] = ["basic", "plus", "premium", "elite"];

export const CATALOG: CatalogPlan[] = PLAN_DETAILS.map((p) => {
  const name = p.name as CatalogPlan["name"];
  return {
    id: p.id as PlanId,
    name,
    monthly: p.price,
    annual: p.price * ANNUAL_MONTHS_CHARGED,
    pitch: PITCH[p.id as PlanId],
    includes: BENEFIT_ROWS.filter((r) => benefitIncluded(r, name)).map((r) => ({ id: r.id, label: benefitLabel(r, name), detail: r.detail })),
    excludes: BENEFIT_ROWS.filter((r) => !benefitIncluded(r, name)).map((r) => r.off),
  };
});

export function planById(id: string | null | undefined): CatalogPlan | null {
  return CATALOG.find((p) => p.id === id) || null;
}

export function isPlanId(id: unknown): id is PlanId {
  return typeof id === "string" && (PLAN_IDS as string[]).includes(id);
}

export function isCycle(c: unknown): c is Cycle {
  return c === "monthly" || c === "annual";
}

export const money = (dollars: number) => `$${dollars.toLocaleString("en-US")}`;

/** "$249/month" or "$2,490/year". */
export function priceLabel(plan: CatalogPlan, cycle: Cycle) {
  return cycle === "annual" ? `${money(plan.annual)}/year` : `${money(plan.monthly)}/month`;
}

/** The plain terms under every price, from the published Terms (cancellation stops renewals; no partial-month refunds). */
export const TERMS = {
  monthly: "Billed monthly, plus applicable sales tax. Month to month: no contract. Cancel anytime in your account; your plan stays active to the end of the month you paid for.",
  annual: "Billed once a year, plus applicable sales tax. Pay for 10 months, get 12. Cancel anytime in your account; it won't renew.",
};

export { ANNUAL_MONTHS_CHARGED };
