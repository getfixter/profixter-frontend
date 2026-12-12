import Link from "next/link";
import { plans } from "@/app/data/content";
import PlanTable from "./PlanTable";
import "./plan-compare.css";

const money = (n: number) => `$${n.toLocaleString("en-US")}`;

/**
 * The definitive plan comparison (compact table, 2026-12-12), server-rendered
 * so every price and benefit is in the HTML.
 *
 * One table does everything: the four plan columns carry the name and price
 * and are the plan picker, a Monthly/Annual switch changes the prices in
 * place, each benefit is one row of checks and short values, and one button
 * starts the selected plan. No cards, no repeated names, prices or buttons.
 * Prices come from the same plan data checkout uses (pricing freeze).
 */
export default function PlanCompare({ oneTimePrice, fullDayPrice }: { oneTimePrice?: number | null; fullDayPrice?: number | null }) {
  const lite = plans.map((p) => ({ id: p.name.toLowerCase(), name: p.displayName, price: p.price }));
  return (
    <div className="pc">
      <header className="pc-head">
        <h1>Membership plans</h1>
        <p>Labor for small repairs, by the same local team.</p>
      </header>

      <PlanTable plans={lite} />

      <section className="pc-other" aria-labelledby="pc-other-title">
        <h2 id="pc-other-title">Not ready for a membership?</h2>
        <ul>
          <li>
            <Link href="/book/handyman" data-action="book-one-time">
              <b>One-Time Visit</b>
              <span>Up to 90 minutes of labor</span>
              {oneTimePrice ? <em>{money(oneTimePrice)}</em> : null}
            </Link>
          </li>
          <li>
            <Link href="/book/handyman" data-action="book-full-day">
              <b>Full Day</b>
              <span>One Fixter for about 8 hours</span>
              {fullDayPrice ? <em>{money(fullDayPrice)}</em> : null}
            </Link>
          </li>
        </ul>
        <p className="pc-small">
          <Link href="/handyman-membership">How a membership works</Link>
          <Link href="/gift">Gift a membership</Link>
        </p>
      </section>
    </div>
  );
}
