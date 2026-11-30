import Link from "next/link";
import "./membership-home.css";
import PlanPicker from "./PlanPicker";
import { CATALOG, money } from "@/lib/membership-catalog";
import { MEMBERSHIP_FAQ } from "@/lib/membership-faq";

export type HomeReview = { text: string; by: string };
export type HomeData = {
  rating: number | null;
  googleUrl: string | null;
  reviews: HomeReview[];
  services: string[];
  oneTimePrice: number | null;
  fullDayPrice: number | null;
  fullDayHours: number | null;
};

const LOWEST = Math.min(...CATALOG.map((p) => p.monthly));

/**
 * The membership homepage body (server component). Order follows the
 * decision: what it is and what it costs (hero + plans, in the first screen),
 * whether people like it (real Google reviews, beside the plans), how visits
 * work, what a visit covers, the questions, then the two non-membership
 * options and one last Choose plan.
 *
 * Nothing here is invented: prices come from lib/membership-catalog, the
 * rating and reviews from Google (BackEnd /api/google/reviews), the task list
 * from the live One-Time Visit configuration, the visit prices from their own
 * live configuration. A section whose data could not be loaded is left out
 * rather than filled with a guess. No customer counts.
 */
export default function MembershipHome({ data }: { data: HomeData }) {
  return (
    <main className="mh" id="main">
      <section className="mh-hero" aria-labelledby="mh-title">
        <div className="mh-wrap">
          <span className="mh-eyebrow">
            <span className="mh-dot" aria-hidden="true" />
            Nassau &amp; Suffolk, Long Island
          </span>
          <h1 id="mh-title">Handyman Membership</h1>
          <p className="mh-hero__lede">
            A local handyman team for the small jobs around your home. One monthly price from {money(LOWEST)}. 90-minute visits, booked online, as often as you need.
          </p>
          <div className="mh-hero__row">
            <a href="#plans" className="mh-btn mh-btn--primary" data-action="hero-choose-plan">
              Choose plan
            </a>
            {data.rating ? (
              <a href="#reviews" className="mh-proof">
                <span className="mh-stars" aria-hidden="true">
                  ★★★★★
                </span>
                <span>
                  <b>{data.rating.toFixed(1)}</b> on Google
                </span>
              </a>
            ) : null}
          </div>
        </div>
      </section>

      <section className="mh-plans" id="plans" aria-labelledby="plans-title">
        <div className="mh-wrap">
          <PlanPicker />
        </div>
      </section>

      {data.reviews.length ? (
        <section className="mh-section mh-section--soft" id="reviews" aria-labelledby="reviews-title">
          <div className="mh-wrap">
            <h2 className="mh-h2" id="reviews-title">
              From our Google reviews
            </h2>
            <p className="mh-sub">
              {data.rating ? `Rated ${data.rating.toFixed(1)} out of 5 on Google. ` : ""}
              {data.googleUrl ? (
                <a className="mh-link" href={data.googleUrl} target="_blank" rel="noopener noreferrer">
                  Read them all
                </a>
              ) : null}
            </p>
            <div className="mh-reviews">
              {data.reviews.map((r) => (
                <figure className="mh-review" key={r.by + r.text.slice(0, 12)}>
                  <span className="mh-stars" aria-label="5 out of 5 stars">
                    ★★★★★
                  </span>
                  <blockquote>{r.text}</blockquote>
                  <figcaption>{r.by} · Google review</figcaption>
                </figure>
              ))}
            </div>
          </div>
        </section>
      ) : null}

      <section className="mh-section" id="how" aria-labelledby="how-title">
        <div className="mh-wrap">
          <h2 className="mh-h2" id="how-title">
            How visits work
          </h2>
          <ol className="mh-steps">
            <li>
              <h3>Choose a plan</h3>
              <p>Monthly or annual. You see the total with tax before you pay.</p>
            </li>
            <li>
              <h3>Pick your first visit</h3>
              <p>Choose an open time on the calendar while you join.</p>
            </li>
            <li>
              <h3>A Fixter comes</h3>
              <p>Up to 90 minutes of work per visit. Have your list ready.</p>
            </li>
            <li>
              <h3>Book the next one</h3>
              <p>From your account, as often as you need, at least 7 days ahead.</p>
            </li>
          </ol>
        </div>
      </section>

      <section className="mh-section mh-section--soft" aria-labelledby="work-title">
        <div className="mh-wrap mh-split">
          <div>
            <h2 className="mh-h2" id="work-title">
              What a visit covers
            </h2>
            <p className="mh-sub">Maintenance, mounting, fixtures, drywall, doors and caulking: the small jobs that pile up.</p>
            {data.services.length ? (
              <ul className="mh-chips" aria-label="Examples of visit tasks">
                {data.services.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            ) : null}
            <p className="mh-not">
              Not handyman visits: big remodels, structural work, large electrical or plumbing projects and appliance repairs.{" "}
              <Link className="mh-link" href="/projects">
                Larger projects
              </Link>
            </p>
          </div>
          <div>
            <h2 className="mh-h2">Questions</h2>
            <div className="mh-faq">
              {MEMBERSHIP_FAQ.map((item) => (
                <details key={item.q}>
                  <summary>{item.q}</summary>
                  <p>
                    {item.a}
                    {item.link ? (
                      <>
                        {" "}
                        <Link className="mh-link" href={item.link.href}>
                          {item.link.label}
                        </Link>
                      </>
                    ) : null}
                  </p>
                </details>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="mh-section" aria-labelledby="onejob-title">
        <div className="mh-wrap">
          <h2 className="mh-h2" id="onejob-title" style={{ fontSize: "clamp(20px, 1vw + 16px, 26px)" }}>
            Just one job?
          </h2>
          <div className="mh-onejob">
            <Link href="/book/handyman" data-action="one-time-visit">
              <span>
                <b>One-Time Visit</b>
                <span>One 90-minute visit, no membership.</span>
              </span>
              <b>{data.oneTimePrice ? money(data.oneTimePrice) : "See price"}</b>
            </Link>
            <Link href="/book?visit=full-day" data-action="full-day">
              <span>
                <b>Full Day</b>
                <span>{data.fullDayHours ? `About ${data.fullDayHours} hours in one day.` : "A full day of handyman work."}</span>
              </span>
              <b>{data.fullDayPrice ? money(data.fullDayPrice) : "See price"}</b>
            </Link>
          </div>
        </div>
      </section>

      <section className="mh-section" style={{ paddingTop: 0 }}>
        <div className="mh-wrap">
          <div className="mh-close">
            <div>
              <h2>Pick a plan. Choose your first visit.</h2>
              <p>Month to month. Serving Nassau and Suffolk.</p>
            </div>
            <a href="#plans" className="mh-btn mh-btn--primary" data-action="close-choose-plan">
              Choose plan
            </a>
          </div>
        </div>
      </section>
    </main>
  );
}
