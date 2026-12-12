import type { Metadata } from "next";
import { redirect } from "next/navigation";

export const metadata: Metadata = {
  robots: { index: false, follow: true },
};

/**
 * The Free Visit program was retired (2026-12). Old ads, postcards, SMS and
 * email links that still point here land on Book a Handyman instead.
 */
export default function FreeVisitPage() {
  redirect("/book/handyman");
}
