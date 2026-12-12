import { permanentRedirect, redirect } from "next/navigation";

/**
 * /start was the welcome entry (2026-11-19 to 2026-12). The membership
 * homepage replaced it, so every /start link goes to the closest page that
 * still does its job, with its campaign tags kept:
 *
 *  - a canceled One-Time Visit checkout opened from the welcome flow
 *    (BackEnd cancel_url /start?canceled=1&booking_id=) -> Book a Handyman,
 *    which releases the booking and says nothing was charged;
 *  - a canceled membership checkout (/start?canceled=membership) -> the
 *    homepage plans, saying nothing was charged;
 *  - anything else (old links, ads, bookmarks) -> the homepage.
 */
type Search = Record<string, string | string[] | undefined>;

const KEEP = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "fbclid", "gclid", "gbraid", "wbraid", "oppref", "ref", "source"];

export default async function StartPage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const one = (k: string) => (Array.isArray(sp[k]) ? sp[k]?.[0] : sp[k]) || "";
  const bookingId = one("booking_id");
  if (one("canceled") === "1" && /^[a-f0-9]{24}$/i.test(bookingId)) {
    redirect(`/book/handyman?canceled=1&booking_id=${bookingId}`);
  }
  if (one("canceled") === "membership") redirect("/membership/plans?canceled=membership");
  const kept = new URLSearchParams();
  for (const k of KEEP) if (one(k)) kept.set(k, one(k).slice(0, 300));
  permanentRedirect(kept.toString() ? `/?${kept}` : "/");
}
