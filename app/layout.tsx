import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import Providers from "./providers";
import ScrollToTop from "./ScrollToTop";
import CustomerSiteMobileNav from "./components/CustomerSiteMobileNav";
import FloatingCallButton from "./components/FloatingCallButton";
import KeyboardAware from "./components/KeyboardAware";
import { PhoneRequiredGate } from "./components/auth/ContactCompletion";
import SupportChat from "./components/support/SupportChat";
import FixterStage from "./components/fixter/FixterStage";
import Snowfall from "./components/seasonal/Snowfall";
import { siteFontVariables } from "./site-fonts";
import "./fonts.css";
import "./globals.css";
import "./free-visit.css";
/* The Website 3.0 design system: tokens and ui-* components (see the file). */
import "./ui.css";
import "./ui-shell.css";
/* Last, so its phone-only rules sit after every other stylesheet. */
import "./mobile-scale.css";
import "./desktop-scale.css";
import "./pages.css";
/* Last: the one site-wide scale factor and its readable floor (compact pass). */
import "./site-scale.css";
import "./refine.css";
import { DEFAULT_OG_IMAGE, PROFIXTER_STRUCTURED_DATA, SITE_NAME, SITE_URL } from "@/lib/seo";
import { META_PIXEL_ID } from "@/lib/meta-config";
import AttributionCapture from "./components/AttributionCapture";
import ReferralClaim from "./components/referral/ReferralClaim";
import SiteReferralPopup from "./components/referral/SiteReferralPopup";
import PhoneClickTracker from "./components/PhoneClickTracker";
import MetaPageView from "./components/MetaPageView";
import ChatGPTPageView from "./components/ChatGPTPageView";
import { OAIQ_LOADER_SCRIPT } from "@/lib/chatgpt-ads-config";
import SurfaceMarker from "./components/SurfaceMarker";
import TrackerBoundary from "./components/TrackerBoundary";
import { TRACKER_GUARD, TRACKER_HOST_GUARD, TRACKER_TEST_FBEVENTS_PATH, TRACKER_TEST_GTM_PATH } from "@/lib/tracking-scope";
import { AUTH_PENDING_SCRIPT, IOS_VIEWPORT_SCRIPT, SURFACE_SCRIPT } from "@/lib/surface";

/*
 * The site's four typefaces, self-hosted (app/site-fonts.ts, app/fonts.css):
 *
 * - Geist (--font-geist-sans): the customer site's typeface (app/ui.css sets it
 *   on html[data-surface="site"]). The only preloaded face, latin subset.
 * - Geist Mono (--font-geist-mono): not preloaded. It appears in a few staff
 *   and code-like spots, never above the fold of a customer page, so it should
 *   not compete with the fonts that are. It still loads wherever it is used.
 * - Montserrat (--font-montserrat), 400 to 700: not preloaded. Since Website
 *   3.0 only the staff surfaces (admin, event kiosk) render in it, so customer
 *   pages should not download it first.
 * - Cormorant Garamond (--font-gift-display), 300 to 500 with italic: the
 *   display face, used ONLY on Digital Gift surfaces. Montserrat is the
 *   ProFixter voice and stays the voice everywhere else. A gift needs one
 *   register the geometric sans cannot reach: the occasion line and the
 *   handwritten-feeling personal message. High-contrast old-style at a large
 *   size is what makes those read as considered rather than as another
 *   heading. Not preloaded: six font files for a face used only on gift
 *   surfaces were being preloaded on every page of the site, ahead of the
 *   page's own content. Gift pages still get it; swap keeps the text visible
 *   while it arrives.
 */

/*
 * The viewport, declared the way Next expects.
 *
 * It used to be a literal <meta name="viewport"> in <head>. Next also emits
 * its own default viewport tag whenever the layout exports none, so every page
 * shipped two. Declared here, Next renders exactly one, and a page that
 * exports its own viewport (/event sets a darker theme color) overrides these
 * values instead of adding a second tag.
 */
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  /*
   * Android Chrome shrinks the page for the keyboard instead of laying it
   * over the page, so fixed bars, 100dvh sheets and the focused field all stay
   * above it (app/components/KeyboardAware.tsx covers iPhone, which ignores this).
   */
  interactiveWidget: "resizes-content",
  themeColor: "#0B1628",
};

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  applicationName: SITE_NAME,
  title: {
    default: "Handyman Membership for Long Island Homes | Profixter",
    template: "%s | Profixter",
  },
  description:
    "A handyman membership for the repairs, installations and small jobs around your home. Free visit to go over your to-do list, across Nassau and Suffolk.",
  /*
   * No canonical here. A canonical in the root layout is inherited by every
   * page that does not set its own, which made /gift, /signup and others point
   * at the homepage. Each indexable page now declares its own; see app/page.tsx.
   */
  keywords: [
    "Profixter",
    "Long Island handyman",
    "handyman membership",
    "handyman subscription",
    "home maintenance membership",
    "Nassau County handyman",
    "Suffolk County handyman",
    "home project estimates",
  ],
  openGraph: {
    title: "Handyman Membership for Long Island Homes | Profixter",
    description:
      "A handyman membership for the repairs, installations and small jobs around your home. Free visit to go over your to-do list, across Nassau and Suffolk.",
    url: SITE_URL,
    siteName: SITE_NAME,
    type: "website",
    locale: "en_US",
    images: [DEFAULT_OG_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    title: "Handyman Membership for Long Island Homes | Profixter",
    description:
      "A handyman membership for the repairs, installations and small jobs around your home. Free visit to go over your to-do list, across Nassau and Suffolk.",
    images: [DEFAULT_OG_IMAGE.url],
  },
  robots: {
    index: true,
    follow: true,
  },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/favicon-32.png", type: "image/png", sizes: "32x32" },
      { url: "/favicon-16.png", type: "image/png", sizes: "16x16" },
      { url: "/icon.png", type: "image/png", sizes: "512x512" },
      { url: "/manifest-icon-192.png", type: "image/png", sizes: "192x192" },
      { url: "/manifest-icon-512.png", type: "image/png", sizes: "512x512" },
    ],
    shortcut: "/favicon.ico",
    apple: [
      { url: "/apple-icon.png", type: "image/png", sizes: "180x180" },
    ],
  },
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    title: "Profixter",
    statusBarStyle: "black-translucent",
  },
  category: "home services",
  creator: SITE_NAME,
  publisher: SITE_NAME,
  /*
   * Search Console and Bing Webmaster Tools ownership, read from the
   * environment so the tokens are not hard-coded and nothing renders until one
   * is set. Google is ALREADY verified for the domain through a DNS TXT record
   * in Cloudflare, which is the preferred method and needs nothing here; these
   * exist for Bing (msvalidate.01) and as a fallback.
   */
  verification: {
    ...(process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION
      ? { google: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION }
      : {}),
    ...(process.env.NEXT_PUBLIC_BING_SITE_VERIFICATION
      ? { other: { "msvalidate.01": process.env.NEXT_PUBLIC_BING_SITE_VERIFICATION } }
      : {}),
  },
  formatDetection: {
    telephone: true,
    address: false,
    email: true,
  },
};

/*
 * The one pixel, named in code rather than in an env var.
 *
 * This read NEXT_PUBLIC_FB_PIXEL_ID, which is exactly how the wrong pixel came
 * to be live for months: the value was set once in a dashboard, nobody read it
 * again, and the page gave no sign it was wrong. A pixel id is a public
 * identifier - it ships in the page source regardless - so config bought no
 * secrecy and cost the ability to review a change. One constant, imported from
 * the module every event also goes through, means the browser and the server
 * cannot disagree about which dataset they are writing to.
 */
const FB_PIXEL_ID = META_PIXEL_ID;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={siteFontVariables}
      data-surface="site"
      suppressHydrationWarning
    >
      <head>
        {/* Customer page or staff tool, decided before paint - see lib/surface.ts. */}
        <script dangerouslySetInnerHTML={{ __html: SURFACE_SCRIPT }} />
        {/* iOS: no zoom-in on focused fields at the compact scale - see lib/surface.ts. */}
        <script dangerouslySetInnerHTML={{ __html: IOS_VIEWPORT_SCRIPT }} />
        {/* Homepage with a saved session: no visitor-page flash - see lib/surface.ts. */}
        <script dangerouslySetInnerHTML={{ __html: AUTH_PENDING_SCRIPT }} />
        {/* The welcome entry that covered "/" for new visitors was retired 2026-12 (the membership homepage replaced it; /start redirects). */}
        {/* Title and status bar style come from metadata.appleWebApp, so /admin can set its own. */}
        <meta name="apple-mobile-web-app-capable" content="yes" />
        {/*
          A plain script tag rather than next/script.

          With strategy="beforeInteractive" this markup never reached the
          served HTML as a script of its own: Next queued it into __next_s and
          injected it from JavaScript after hydration. Google does render, so
          it was reachable, but the site-wide business node - the one carrying
          the name, the phone number and the logo - was the only structured
          data on the site that depended on rendering to be seen at all. Every
          other page in app/ already emits its JSON-LD exactly like this.
        */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(PROFIXTER_STRUCTURED_DATA) }}
        />
        {/*
          Google Tag Manager, a plain head script like the pixel below, so the
          tracker-free guard (lib/tracking-scope.ts) runs before anything loads:
          /admin and the token pages (/sign, /pay, /tip, /gift/claim) never fetch it,
          and neither does any host but profixter.com (TRACKER_HOST_GUARD).
        */}
        <script
          id="gtm-head"
          dangerouslySetInnerHTML={{
            __html: `(function(w,d,s,l,i){${TRACKER_GUARD}${TRACKER_HOST_GUARD}w.__pfTrackers=1;w[l]=w[l]||[];w[l].push({'gtm.start':
new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=pfProd?
'https://www.googletagmanager.com/gtm.js?id='+i+dl:'${TRACKER_TEST_GTM_PATH}';f.parentNode.insertBefore(j,f);
})(window,document,'script','dataLayer','GTM-KFPSD2P6');`,
          }}
        />

        {/*
          Exactly one fbq('init') exists in this codebase, and it is here.
          The guard that used to wrap this block tested an env var that is now a
          constant, so it could only ever be true; a second init - from a GTM
          tag, say - would quietly send every event to two datasets, which is the
          failure this file is arranged to make impossible.

          A plain script tag in <head>, for the same reason as the JSON-LD above:
          next/script sat outside <head> and only injected the snippet after
          hydration, so it was missing from the served HTML.

          disablePushState turns off fbevents.js's own history listener, which
          fires a PageView on every pushState. MetaPageView fires the route-change
          PageViews instead; with both on, every client navigation counted twice.
          allowDuplicatePageViews is the other half: with the listener off,
          fbevents.js treats every later PageView as a repeat of the first page
          and silently drops it - verified on production, where route changes
          sent nothing until this was set.
        */}
        <script
          id="meta-pixel"
          dangerouslySetInnerHTML={{
            __html: `(function(){${TRACKER_GUARD}${TRACKER_HOST_GUARD}
              !function(f,b,e,v,n,t,s)
              {if(f.fbq)return;f.__pfTrackers=1;n=f.fbq=function(){n.callMethod?
              n.callMethod.apply(n,arguments):n.queue.push(arguments)};
              if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
              n.queue=[];t=b.createElement(e);t.async=!0;
              t.src=v;s=b.getElementsByTagName(e)[0];
              s.parentNode.insertBefore(t,s)}(window, document,'script',
              pfProd?'https://connect.facebook.net/en_US/fbevents.js':'${TRACKER_TEST_FBEVENTS_PATH}');
              fbq.disablePushState = true;
              fbq.allowDuplicatePageViews = true;
              fbq('init', '${FB_PIXEL_ID}');
              fbq('track', 'PageView');
            })();`,
          }}
        />
        <noscript>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            height="1"
            width="1"
            style={{ display: "none" }}
            src={`https://www.facebook.com/tr?id=${FB_PIXEL_ID}&ev=PageView&noscript=1`}
            alt=""
          />
        </noscript>

        {/*
          ChatGPT Ads measurement pixel (lib/chatgpt-ads-config.ts). A plain head
          script like GTM and Meta above, with its own guard so it never loads on
          /admin, the token pages, the kiosk or the setup/password pages. It
          sends the first page_viewed; ChatGPTPageView sends the rest, and the
          conversions come from lib/chatgpt-ads.ts. Debug only in `next dev`.
        */}
        <script id="oaiq-pixel" dangerouslySetInnerHTML={{ __html: OAIQ_LOADER_SCRIPT }} />
      </head>

      <body className="antialiased">
        <noscript>
          <iframe
            src="https://www.googletagmanager.com/ns.html?id=GTM-KFPSD2P6"
            height="0"
            width="0"
            style={{ display: "none", visibility: "hidden" }}
          />
        </noscript>

        <ScrollToTop />
        <SurfaceMarker />
        {/* /admin and the token pages never run trackers, even after a client-side navigation. */}
        <TrackerBoundary />

        {/*
          Suspense because useSearchParams opts a subtree into client rendering,
          and without a boundary that would deopt every static page in the app
          into dynamic rendering. The fallback is nothing, which is exactly what
          this component renders anyway.
        */}
        <Suspense fallback={null}>
          <AttributionCapture />
        </Suspense>
        <PhoneClickTracker />
        <MetaPageView />
        <ChatGPTPageView />

        <Providers>
          {children}
          {/*
            The 3D marketing world. One mount for the whole site, and it renders
            nothing at all unless the route is on its own allow-list — see the
            note in FixterStage about why that list is an allow-list.
          */}
          <FixterStage />
          {/* Light winter snow until March 20, 2027 (lib/seasonal.ts); decoration only, ignores every tap. */}
          <Snowfall />
          <CustomerSiteMobileNav />
          {/* The floating customer-support assistant; it decides for itself where it shows. */}
          <SupportChat />
          {/* Its mirror on the left: one tap to call (customer pages only). */}
          <FloatingCallButton />
          {/* A new account verifies a mobile number before anything else (customer pages only). */}
          <PhoneRequiredGate />
          <KeyboardAware />
          {/* A friend's referral link, recorded for a signed-in account (lib/referral). */}
          <ReferralClaim />
          {/* "Get up to $149 per referral" for everyone on the public site, once per browser (2026-11-20). */}
          <SiteReferralPopup />
        </Providers>
      </body>
    </html>
  );
}
