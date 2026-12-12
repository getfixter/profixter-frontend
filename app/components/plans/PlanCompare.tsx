import Link from "next/link";
import { plans } from "@/app/data/content";
import { ANNUAL_MONTHS_CHARGED, COMPARE_ROWS, NOT_INCLUDED } from "@/app/data/plan-benefits";
import PlanCompareCta from "./PlanCompareCta";
import "./plan-compare.css";

const money = (n: number) => `$${n.toLocaleString("en-US")}`;

/**
 * The definitive plan comparison (mobile redesign, 2026-12), server-rendered
 * so every price and benefit is in the HTML.
 *
 * Phone first: the four plans sit side by side in a 2x2 grid (no carousel),
 * and every practical difference is one row - its name on a line of its own,
 * then four short cells - so the whole comparison fits the width of a phone
 * and reads top to bottom. Monthly and annual prices are both shown, no
 * toggle. Prices come from the same plan data checkout uses; nothing here
 * changes them (pricing freeze).
 */
export default function PlanCompare({ oneTimePrice, fullDayPrice }: { oneTimePrice?: number | null; fullDayPrice?: number | null }) {
  return (
    <div className="pc">
      <header className="pc-head">
        <h1>Compare membership plans</h1>
        <p>Month to month, cancel anytime. Prices are before tax. Annual: pay for {ANNUAL_MONTHS_CHARGED} months, get 12.</p>
      </header>

      <div className="pc-plans">
        {plans.map((p) => {
          const id = p.name.toLowerCase();
          return (
            <article className="pc-plan" key={id} data-plan-card={id}>
              <h2>{p.displayName}</h2>
              <p className="pc-price" data-price={id}>
                {money(p.price)}
                <small>/mo</small>
              </p>
              <p className="pc-annual" data-annual-price={id}>
                or {money(p.price * ANNUAL_MONTHS_CHARGED)}/yr
              </p>
              <PlanCompareCta plan={id} name={p.displayName} />
            </article>
          );
        })}
      </div>

      <section className="pc-matrix" aria-label="What each plan includes">
        <div className="pc-colheads" aria-hidden="true">
          {plans.map((p) => (
            <span key={p.name}>{p.displayName}</span>
          ))}
        </div>
        {COMPARE_ROWS.map((row) => (
          <div className="pc-row" key={row.id} data-row={row.id}>
            <h3 className="pc-row__label">
              {row.label}
              {row.note ? <small>{row.note}</small> : null}
            </h3>
            <ul className="pc-cells">
              {plans.map((p) => {
                const v = row.cells[p.name];
                const off = v === NOT_INCLUDED;
                return (
                  <li key={p.name} data-off={off ? "1" : undefined} data-cell={`${row.id}:${p.name.toLowerCase()}`}>
                    <span className="pc-sr">{p.displayName}: </span>
                    {off ? <span aria-label="Not included">{NOT_INCLUDED}</span> : v}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </section>

      <section className="pc-other" aria-labelledby="pc-other-title">
        <h2 id="pc-other-title">Not ready for a membership?</h2>
        <ul>
          <li>
            <Link href="/book/handyman" data-action="book-one-time">
              <b>One-Time Visit</b>
              <span>Up to 90 minutes of labor, one visit.</span>
              {oneTimePrice ? <em>{money(oneTimePrice)}</em> : null}
            </Link>
          </li>
          <li>
            <Link href="/book/handyman" data-action="book-full-day">
              <b>Full Day</b>
              <span>One Fixter for about 8 hours.</span>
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
