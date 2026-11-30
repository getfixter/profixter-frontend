import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import Wordmark from "@/app/components/ui/Wordmark";
import MembershipJoin from "@/app/components/join/MembershipJoin";
import "@/app/components/join/join.css";

/**
 * /join: the membership purchase path started by Choose plan on the homepage.
 * A personal checkout, not a landing page: noindex, and its canonical is the
 * homepage, where the plans are.
 */
export const metadata: Metadata = {
  title: { absolute: "Join Profixter | Handyman Membership" },
  description: "Choose your first visit and start your Profixter handyman membership.",
  alternates: { canonical: "/" },
  robots: { index: false, follow: true },
};

export default function JoinPage() {
  return (
    <div className="jn-page">
      <header className="jn-top">
        <div className="jn-top__in">
          <Link href="/" aria-label="Profixter home" className="jn-top__brand">
            <Wordmark title="Profixter" />
          </Link>
          <a href="tel:+16315991363">Questions? 631-599-1363</a>
        </div>
      </header>
      <Suspense fallback={<div className="jn" style={{ minHeight: 480 }} aria-busy="true" />}>
        <MembershipJoin />
      </Suspense>
    </div>
  );
}
