import type { Metadata } from "next";
import Link from "next/link";
import Header from "@/app/components/sections/Header";
import Footer from "@/app/components/sections/Footer";
import { PUBLIC_CONTACT_EMAIL, PUBLIC_CONTACT_MAILTO } from "@/lib/contact";
import { absoluteUrl, DEFAULT_OG_IMAGE } from "@/lib/seo";

export const metadata: Metadata = {
  title: {
    absolute: "Privacy Policy | Profixter",
  },
  description:
    "Read how Profixter handles customer information, communication consent, SMS data, and privacy for our home services platform.",
  alternates: {
    canonical: "/privacy",
  },
  openGraph: {
    title: "Privacy Policy | Profixter",
    description:
      "How Profixter handles customer information, privacy, SMS consent, and communication data.",
    url: absoluteUrl("/privacy"),
    siteName: "Profixter",
    type: "website",
    images: [DEFAULT_OG_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    title: "Privacy Policy | Profixter",
    description:
      "How Profixter handles customer information, privacy, SMS consent, and communication data.",
    images: [DEFAULT_OG_IMAGE.url],
  },
};

export default function PrivacyPage() {
  return (
    <div className="min-h-screen bg-white text-[color:var(--ui-ink)]">
      <div className="sticky top-0 z-50">
        <Header />
      </div>
      <div
        className="ui-container ui-container--narrow pb-16 pt-8 sm:pb-20 sm:pt-12"
      >
        <h1 className="ui-display mb-3 text-center">
          Privacy Policy
        </h1>

        <p className="text-[15px] sm:text-base text-[color:var(--ui-text-2)] text-center mb-8 leading-relaxed">
          Effective Date: January 22, 2026 · Last updated: December 12, 2026 · Company:{" "}
          <span className="font-semibold">Premium Island Homes Inc.</span>, doing
          business as{" "}
          <span className="font-semibold">“Profixter”</span> and/or{" "}
          <span className="font-semibold">“Mr. Fixter”</span> (“we”, “us”, “our”).
        </p>

        {/* IMPORTANT SMS NOTICE */}
        <div className="mb-8 rounded-[8px] bg-[color:var(--ui-bg-soft)] border border-[color:var(--ui-line)] p-5">
          <p className="text-[15px] sm:text-base text-[color:var(--ui-text-2)] leading-relaxed">
            <span className="font-semibold">
              IMPORTANT NOTICE REGARDING TEXT MESSAGING DATA:
            </span>{" "}
            <span className="font-semibold">
              Mobile information and SMS consent will not be shared with third
              parties or affiliates for marketing or promotional purposes.
            </span>{" "}
            This includes phone numbers, opt-in records and consent records. Text
            messaging originator opt-in data and consent are kept strictly
            confidential and are used only to provide our direct services.
          </p>
        </div>

        <div className="space-y-8 text-[15px] sm:text-base text-[color:var(--ui-text-2)] leading-relaxed">
          <section>
            <h2 className="ui-h3 mb-3 !text-[19px] sm:!text-[21px]">
              1. Information We Collect
            </h2>
            <ul className="list-disc list-inside space-y-2">
              <li>Contact information (name, email, phone number)</li>
              <li>Service address, booking details, service notes</li>
              <li>
                Payment-related data handled by payment processors (we do not
                store full card numbers)
              </li>
              <li>
                Communications with us (SMS, email, support messages) and your
                communication preferences
              </li>
              <li>
                Opt-in/opt-out records and timestamps (for SMS/email consents, if
                you provide them)
              </li>
              <li>
                Technical data (IP address, browser/device info, and cookies and
                similar technologies for site functionality, security, usage
                analytics and advertising measurement, described in Section 5)
              </li>
            </ul>
          </section>

          <section>
            <h2 className="ui-h3 mb-3 !text-[19px] sm:!text-[21px]">
              2. How We Use Information
            </h2>
            <ul className="list-disc list-inside space-y-2">
              <li>Provide services, schedule visits, and manage your account</li>
              <li>Send appointment confirmations, reminders, and service updates</li>
              <li>Process payments and help prevent fraud</li>
              <li>Customer support and service improvement</li>
              <li>Measure and improve our advertising (see Section 5)</li>
              <li>
                Send marketing messages{" "}
                <span className="font-semibold">only if you opt in</span>
              </li>
              <li>
                Maintain records of your communication preferences and consent
              </li>
            </ul>
          </section>

          {/* SMS COMPLIANCE SECTION */}
          <section>
            <h2 className="ui-h3 mb-3 !text-[19px] sm:!text-[21px]">
              3. SMS Messaging &amp; Compliance
            </h2>
            <p>
              Text messages are optional. Creating a Profixter account asks for no
              SMS consent: if you sign up with your phone, we text you a one-time
              verification code that you request, and nothing else. Service texts
              are offered as an optional unticked box when you book and in your
              account settings; when you pay for a visit without an account, the
              line under the pay button tells you we may call or text you about
              that visit; and when you book by phone, our staff ask whether
              you agree to texts about your visits and record your answer.
              Marketing texts are a separate, optional choice that you turn on
              yourself, in your account settings or with the optional box on the
              screen where you add or change your mobile number, and are never a
              condition of anything. Both can be switched off in your account settings, or by
              replying STOP, at any time.
            </p>

            <ul className="list-disc list-inside space-y-2 mt-3">
              <li>
                <span className="font-semibold">Service messages (optional):</span>{" "}
                Appointment confirmations, reminders, scheduling updates and
                service notifications are sent only if you tick &ldquo;Text me about
                my ProFixter visits&rdquo; when you book, switch service texts on in
                your account settings, pay for a visit without an account under the
                line that says we may call or text you about that visit (those texts
                are about that visit only), or tell our staff on a call that you agree to texts
                about your visits. The box is never pre-ticked, it is never required
                to book, and service texts can be switched off in your account
                settings, or by replying STOP, at any time. Giving us a
                phone number is never by itself treated as consent to text you —
                we ask for a number so we can call you and so your Fixter can
                reach you at the door.
              </li>
              <li>
                <span className="font-semibold">
                  Marketing messages (separate optional opt-in):
                </span>{" "}
                Promotional texts are sent only if you tick the separate,
                optional marketing box in your account settings or on the screen
                where you add or change your mobile number (recorded only after you
                verify the number with its code), or confirm on the page we email
                you if you ask our staff for offers by text. It is unchecked by
                default, it is not the same box as the service one,
                ticking either never ticks the other, and a spoken yes on a call is
                never used for marketing texts. We keep timestamped records of opt-in and opt-out actions.
              </li>
              <li>
                <span className="font-semibold">If you decline marketing:</span> Nothing
                about your account, your bookings, your membership or your pricing
                changes. If you later switch service texts off, confirmations,
                reminders and receipts still reach you by email exactly as they
                otherwise would.
              </li>
              <li>
                <span className="font-semibold">Changing your mind:</span> Both
                choices can be turned on or off at any time in your account
                settings, independently of each other.
              </li>
              <li>
                <span className="font-semibold">Opt-Out:</span> Reply{" "}
                <span className="font-semibold">STOP</span> to cancel SMS at any
                time. You may receive a final confirmation message and no further
                messages will be sent unless you re-opt in.
              </li>
              <li>
                <span className="font-semibold">Help:</span> Reply{" "}
                <span className="font-semibold">HELP</span> for assistance or
                contact us at{" "}
                <a
                  href={PUBLIC_CONTACT_MAILTO}
                  className="text-[color:var(--ui-accent-ink)] underline underline-offset-2"
                >
                  {PUBLIC_CONTACT_EMAIL}
                </a>
                .
              </li>
              <li>
                <span className="font-semibold">Message &amp; Data Rates:</span>{" "}
                Standard message and data rates may apply. Message frequency
                varies based on your interactions.
              </li>
              <li>
                <span className="font-semibold">Carriers:</span> Carriers are not
                liable for delayed or undelivered messages.
              </li>
            </ul>

            <div className="mt-4 rounded-[8px] bg-[color:var(--ui-bg-soft)] border border-[color:var(--ui-line)] p-5">
              <p className="font-semibold">
                Mobile information and SMS consent will not be shared with third
                parties or affiliates for marketing or promotional purposes.
              </p>
              <p className="mt-3 font-semibold">
                No mobile information will be shared with third parties/affiliates
                for marketing/promotional purposes. Information sharing to
                subcontractors in support services, such as customer service is
                permitted. All other use case categories exclude text messaging
                originator opt-in data and consent; this information will not be
                shared with any third parties.
              </p>
            </div>
          </section>

          <section>
            <h2 className="ui-h3 mb-3 !text-[19px] sm:!text-[21px]">
              4. Information Sharing
            </h2>
            <p>
              We do not sell, rent, or trade your personal information. We may
              share limited information with trusted service providers that help
              us operate (for example, payment processing, messaging delivery,
              hosting, analytics) under confidentiality and security obligations,
              and with contractors/specialists when you request or approve
              additional work. We also allow the analytics and advertising
              partners described in Section 5 to collect information through our
              website.
            </p>

            <p className="mt-3">
  <span className="font-semibold">SMS data protection:</span> Text messaging
  originator opt-in data and consent records are excluded from every category
  above. They are not part of any marketing, analytics or partner disclosure.
</p>

<p className="mt-3 font-semibold">
  Mobile information and SMS consent will not be shared with third parties
  or affiliates for marketing or promotional purposes.
</p>

<p className="mt-3">
  We may use service providers, such as messaging platforms and
  telecommunications carriers, solely as necessary to deliver messages and
  operate the messaging service. They may not use this information for their
  own marketing or promotional purposes. We never sell, rent or trade
  mobile information or SMS consent records.
</p>
          </section>

          <section>
  <h2 className="ui-h3 mb-3 !text-[19px] sm:!text-[21px]">
    5. Cookies, Analytics and Advertising
  </h2>
  <p>
    We use cookies, pixels and similar technologies to run the site, keep it
    secure, understand how it is used, and measure and improve our
    advertising. These tools are not loaded on our staff tools or on
    single-use links such as payment, tip and document-signing pages.
  </p>
  <p className="mt-3">
    <span className="font-semibold">Analytics.</span> We use Google Analytics
    and Microsoft Clarity to understand how visitors use the site. They
    collect information such as the pages you view, how you scroll and click,
    your browser and device, and your approximate location from your IP
    address. Microsoft Clarity may record sessions on the site so we can see
    how pages work in practice. We also keep our own record of how a browser
    first found us (the landing page, referring site and ad tags on the link),
    tied to a random identifier.
  </p>
  <p className="mt-3">
    <span className="font-semibold">Advertising and measurement partners.</span>{" "}
    We work with Meta (Facebook and Instagram), Google and OpenAI (ChatGPT Ads)
    to measure the results of our advertising and to show ads to people who
    may be interested in our services. These partners collect information
    through cookies or similar identifiers on our website, such as the pages
    you view and actions you take: requesting a visit, creating an account,
    starting a membership, or paying for a visit, with the amount paid.
  </p>
  <ul className="mt-3 list-disc list-inside space-y-2">
    <li>
      <span className="font-semibold">Meta:</span> to match these actions to
      Meta accounts, we and Meta&apos;s pixel send Meta your email address, phone
      number, name, city, state and ZIP code in hashed (encoded) form, along
      with your IP address and browser information.
    </li>
    <li>
      <span className="font-semibold">Google:</span> Google&apos;s tag may detect
      the email address, phone number and address you enter in forms on our
      website and send them to Google in hashed form.
    </li>
    <li>
      <span className="font-semibold">OpenAI:</span> OpenAI&apos;s pixel may
      detect the email address, phone number and first and last name you enter
      in forms on our website and send them to OpenAI in hashed form, together
      with the country, city, state and ZIP code you enter. It sets its own
      first-party cookies to recognize a visit that came from a ChatGPT ad.
    </li>
  </ul>
  <p className="mt-3">
    Each partner uses this information under its own privacy policy. Text
    messaging originator opt-in data and SMS consent records are never shared
    with these partners.
  </p>
</section>

          <section>
            <h2 className="ui-h3 mb-3 !text-[19px] sm:!text-[21px]">
              6. Data Security
            </h2>
            <p>
              We use reasonable safeguards to protect information (such as access
              controls and secure service providers). No system is 100% secure,
              and we cannot guarantee absolute security.
            </p>
          </section>

          <section>
            <h2 className="ui-h3 mb-3 !text-[19px] sm:!text-[21px]">
              7. Your Choices
            </h2>
            <ul className="list-disc list-inside space-y-2">
              <li>You can opt out of SMS by replying STOP.</li>
              <li>
                You can opt out of marketing by using unsubscribe links in emails
                or contacting us.
              </li>
              <li>
                You can request updates or deletion of certain information by
                contacting us (subject to legal/operational requirements).
              </li>
              <li>
                You can block or delete cookies in your browser settings. Some
                site features may not work without them.
              </li>
              <li>
                If your browser sends a Global Privacy Control (GPC) signal, we
                do not load the ChatGPT Ads (OpenAI) pixel. Our other analytics
                and advertising tools (Meta, Google and Microsoft Clarity) do not
                currently respond to GPC. You can limit them with your
                browser&apos;s tracking protection or in each company&apos;s own ad
                settings: Meta (facebook.com/adpreferences), Google
                (adssettings.google.com, and the Google Analytics opt-out
                browser add-on) and Microsoft (account.microsoft.com/privacy).
              </li>
            </ul>
          </section>

          <section>
            <h2 className="ui-h3 mb-3 !text-[19px] sm:!text-[21px]">
              8. Third-Party Links
            </h2>
            <p>
              Our website may contain links to third-party websites. We are not
              responsible for their privacy practices. This policy applies only to
              information collected by us.
            </p>
          </section>

          <section>
            <h2 className="ui-h3 mb-3 !text-[19px] sm:!text-[21px]">
              9. Changes to This Policy
            </h2>
            <p>
              We may update this policy periodically. The latest version will
              always be available on our website with the effective date. For
              significant changes, we may notify you by email or by a notice on
              the website.
            </p>
          </section>

          <section>
            <h2 className="ui-h3 mb-3 !text-[19px] sm:!text-[21px]">10. Contact</h2>
            <p>
              Phone: <span className="font-semibold">631-599-1363</span>
              <br />
              Email:{" "}
              <a
                href={PUBLIC_CONTACT_MAILTO}
                className="text-[color:var(--ui-accent-ink)] underline underline-offset-2"
              >
                {PUBLIC_CONTACT_EMAIL}
              </a>
            </p>
          </section>

          <p className="text-[13px] sm:text-sm text-[color:var(--ui-text-3)] mt-7 text-center">
            Last Updated: January 22, 2026
          </p>

          {/*
            * A compliance page ends with the other compliance pages, not a CTA.
            *
            * This used to be a "Create Account" button. Selling from the bottom
            * of the privacy policy is a small thing that reads badly in exactly
            * one audience's eyes - the carrier reviewer checking whether our
            * SMS disclosures are a genuine legal notice or dressing on a
            * funnel. What a reader of this page actually wants next is the
            * neighbouring document, so that is what is here.
            */}
          <nav aria-label="Related legal documents" className="mt-7 flex flex-wrap justify-center gap-x-5 gap-y-2 text-[13px] sm:text-sm text-[color:var(--ui-text-3)]">
            <Link href="/terms" className="underline underline-offset-4 transition hover:text-[color:var(--ui-ink)]">
              Terms of Service
            </Link>
            <Link href="/communication-consent" className="underline underline-offset-4 transition hover:text-[color:var(--ui-ink)]">
              Communication Consent &amp; SMS Terms
            </Link>
            <Link href="/sms-consent-example" className="underline underline-offset-4 transition hover:text-[color:var(--ui-ink)]">
              How we collect SMS consent
            </Link>
          </nav>
        </div>
      </div>
      <Footer />
    </div>
  );
}
