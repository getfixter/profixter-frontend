import Link from "next/link";
import { Suspense } from "react";
import "./membership-home.css";
import HomeBooker from "./HomeBooker";
import { money } from "@/lib/membership-catalog";
import { PLAN_DETAILS } from "@/lib/stripe-links";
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

/**
 * The homepage body (server component). Mobile redesign, 2026-12: the page is
 * for booking. The first screen is the headline, one line on where we work,
 * and the real booking calendar (the same component and live availability as
 * the rest of booking, app/components/booking4); "Continue booking" carries
 * the time and the job to /book/handyman. Plans are one link away, on the
 * definitive comparison (/membership/plans), never in the way of booking.
 *
 * Below the booker, for people who want to read first: the three services in
 * a line each, real Google reviews, what a visit covers, the questions.
 * Nothing invented: prices from their live configuration, reviews from Google.
 */
export default function MembershipHome({ data }: { data: HomeData }) {
  return (
    <main className="mh" id="main">
      <section className="mh-hero mh-hero--book" aria-labelledby="mh-title">
        <div className="mh-wrap mh-bookgrid">
          <div className="mh-bookcopy">
            <h1 id="mh-title">Book a handyman online, 24/7</h1>
            <p className="mh-hero__lede">
              Serving homes across Long Island, in Nassau and Suffolk. Online booking is open 24/7.
            </p>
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
          <div className="mh-bookcard" id="book" data-home-booker>
            <Suspense fallback={<div className="mh-bookcard__ghost" aria-busy="true" />}>
              <HomeBooker />
            </Suspense>
          </div>
        </div>
      </section>

      <section className="mh-section mh-section--tight" aria-labelledby="ways-title">
        <div className="mh-wrap">
          <h2 className="mh-h2" id="ways-title">
            Three ways to book
          </h2>
          <p className="mh-sub">Pick your time first. You choose the service after that.</p>
          <div className="mh-onejob mh-ways">
            <div>
              <span>
                <b>One-Time Visit</b>
                <span>One visit with up to 90 minutes of labor. No membership.</span>
              </span>
              <b>{data.oneTimePrice ? money(data.oneTimePrice) : ""}</b>
            </div>
            <div>
              <span>
                <b>Membership</b>
                <span>90-minute visits as often as you need, labor included. Month to month.</span>
              </span>
              <b>from {money(Math.min(...PLAN_DETAILS.map((p) => p.price)))}/mo</b>
            </div>
            <div>
              <span>
                <b>Full Day</b>
                <span>{data.fullDayHours ? `One Fixter for about ${data.fullDayHours} hours.` : "A full day of handyman work."}</span>
              </span>
              <b>{data.fullDayPrice ? money(data.fullDayPrice) : ""}</b>
            </div>
          </div>
          <p className="mh-sub">
            <Link className="mh-link" href="/membership/plans" data-action="compare-plans">
              Compare membership plans
            </Link>
          </p>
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

      <section className="mh-section" style={{ paddingTop: 0 }}>
        <div className="mh-wrap">
          <div className="mh-close">
            <div>
              <h2>Ready when you are.</h2>
              <p>Book online any time. Serving Nassau and Suffolk.</p>
            </div>
            <a href="#book" className="mh-btn mh-btn--primary" data-action="close-book">
              Book a handyman
            </a>
          </div>
        </div>
      </section>
    </main>
  );
}
