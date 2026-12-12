import Header from "@/app/components/sections/Header";
import Footer from "@/app/components/sections/Footer";
import FAQSection from "@/app/components/sections/FAQSection";
import PlanCompare from "@/app/components/plans/PlanCompare";
import { membershipFaqJsonLd } from "@/app/data/membership-faq";
import { absoluteUrl } from "@/lib/seo";
import PlansViewTracker from "./PlansViewTracker";

/**
 * The definitive plan comparison (mobile redesign, 2026-12). Every "Plans",
 * "Compare plans" and plan link on the site lands here. Rendered on the
 * server (hourly), so all four plans, both prices and every benefit are in
 * the HTML. Choose starts the existing purchase path (/join); a member gets
 * Upgrade or Downgrade into My Account.
 */
export const revalidate = 3600;

const API = process.env.NEXT_PUBLIC_API_URL || "https://api.profixter.com";
async function visitPrice(path: string): Promise<number | null> {
  try {
    const r = await fetch(`${API}${path}`, { next: { revalidate: 3600 }, signal: AbortSignal.timeout(4000) });
    if (!r.ok) return null;
    const c = (await r.json()) as { enabled?: boolean; priceCents?: number };
    return c.enabled && c.priceCents ? c.priceCents / 100 : null;
  } catch {
    return null;
  }
}

export default async function MembershipPlansPage() {
  const [oneTimePrice, fullDayPrice] = await Promise.all([visitPrice("/api/bookings/one-time/config"), visitPrice("/api/bookings/full-day/config")]);
  return (
    <div className="min-h-screen overflow-x-clip bg-white">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(membershipFaqJsonLd(absoluteUrl("/membership/plans"), true)) }}
      />
      <PlansViewTracker />
      <div className="sticky top-0 z-50">
        <Header />
      </div>
      <main>
        <PlanCompare oneTimePrice={oneTimePrice} fullDayPrice={fullDayPrice} />
        <FAQSection hideCancellationUi />
      </main>
      <Footer />
    </div>
  );
}
