import type { Metadata } from "next";
import Header from "@/app/components/sections/Header";
import Footer from "@/app/components/sections/Footer";
import HomeShell from "@/app/components/membership-home/HomeShell";
import MembershipHome, { type HomeData, type HomeReview } from "@/app/components/membership-home/MembershipHome";
import { MEMBERSHIP_FAQ } from "@/lib/membership-faq";
import { absoluteUrl, DEFAULT_OG_IMAGE, SITE_NAME } from "@/lib/seo";

/**
 * The homepage: book a handyman (mobile redesign, 2026-12; before that the
 * membership front door).
 *
 * It replaced two landing experiences - the welcome screen that covered "/"
 * for new visitors (lib/welcome-entry, now retired; /start redirects here) and
 * the booking-panel homepage under it - with one server-rendered page that
 * leads with "Handyman Membership" and shows the four plans, with prices and
 * what each includes, before anyone creates an account. Choose plan starts
 * the purchase path at /join. One-Time Visit and Full Day keep their booking
 * paths, linked in the navigation and in a small section near the end. The
 * Free Visit program was retired (2026-12); /book/free redirects to
 * /book/handyman for the links that already point to it.
 *
 * Everything on the page is rendered on the server (ISR, hourly), so the H1,
 * the plan prices, the FAQ and the reviews are in the HTML.
 */
const TITLE = "Long Island Handyman: Book Online or Join a Membership | Profixter";
const DESCRIPTION =
  "Book a local handyman online 24/7 in Nassau and Suffolk. Pick a time, describe the job, then choose a One-Time Visit, a membership from $149/month, or a Full Day.";

export const revalidate = 3600;

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: "/" },
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    url: absoluteUrl("/"),
    siteName: SITE_NAME,
    type: "website",
    locale: "en_US",
    images: [DEFAULT_OG_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    title: TITLE,
    description: DESCRIPTION,
    images: [DEFAULT_OG_IMAGE.url],
  },
  /* Gridinsoft domain-ownership check; it only looks at the homepage. */
  other: {
    "gridinsoft-key": "y6sco6rdbtvl1pk3f4gtfitfqd5ovg3o57dhag4ludnhixov36qy0d1l2g3joz6f",
  },
};

const API = process.env.NEXT_PUBLIC_API_URL || "https://api.profixter.com";

async function getJson<T>(path: string): Promise<T | null> {
  try {
    const r = await fetch(`${API}${path}`, { next: { revalidate: 3600 }, signal: AbortSignal.timeout(4000) });
    return r.ok ? ((await r.json()) as T) : null;
  } catch {
    return null;
  }
}

/* A review as Google has it, shortened at a sentence end (never reworded) and signed with a first name and initial. */
function excerpt(text: string, max = 230) {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "));
  return end > 80 ? cut.slice(0, end + 1) : `${cut.replace(/\s+\S*$/, "")}…`;
}
function signature(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "Google reviewer";
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.` : parts[0];
}

async function loadHomeData(): Promise<HomeData> {
  type Reviews = { ok?: boolean; rating?: number; googleUrl?: string; reviews?: Array<{ author_name: string; rating: number; text: string }> };
  type Visit = { enabled?: boolean; priceCents?: number; allowedServices?: string[]; approximateHours?: number };
  const [reviews, oneTime, fullDay] = await Promise.all([
    getJson<Reviews>("/api/google/reviews"),
    getJson<Visit>("/api/bookings/one-time/config"),
    getJson<Visit>("/api/bookings/full-day/config"),
  ]);
  const picked: HomeReview[] = (reviews?.ok ? reviews.reviews || [] : [])
    .filter((r) => r.rating === 5 && r.text && r.text.trim().length >= 80)
    .slice(0, 3)
    .map((r) => ({ text: excerpt(r.text), by: signature(r.author_name) }));
  return {
    rating: reviews?.ok && reviews.rating ? Number(reviews.rating) : null,
    googleUrl: reviews?.ok ? reviews.googleUrl || null : null,
    reviews: picked,
    services: (oneTime?.allowedServices || []).slice(0, 16),
    oneTimePrice: oneTime?.enabled && oneTime.priceCents ? oneTime.priceCents / 100 : null,
    fullDayPrice: fullDay?.enabled && fullDay.priceCents ? fullDay.priceCents / 100 : null,
    fullDayHours: fullDay?.approximateHours || null,
  };
}

/* FAQPage markup for exactly the questions the page shows (one list, lib/membership-faq). */
const FAQ_JSON_LD = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: MEMBERSHIP_FAQ.map((item) => ({
    "@type": "Question",
    name: item.q,
    acceptedAnswer: { "@type": "Answer", text: item.a },
  })),
};

export default async function HomePage() {
  const data = await loadHomeData();
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(FAQ_JSON_LD) }} />
      <div className="min-h-screen bg-white">
        <div className="sticky top-0 z-50">
          <Header />
        </div>
        <HomeShell>
          <MembershipHome data={data} />
        </HomeShell>
        <div className="relative z-20">
          <Footer />
        </div>
      </div>
    </>
  );
}
