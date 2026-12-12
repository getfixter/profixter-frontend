/* eslint-disable @typescript-eslint/no-require-imports -- a plain Node script, like its neighbours */
/*
 * The homepage booker and the steps it hands over to (mobile redesign,
 * 2026-12), in the browser against a mocked API.
 *
 *   node scripts/test_home_booking_ui.js [baseUrl] [screenshotDir]
 *
 * The mock answers as BackEnd routes/calendar.js, bookings.js and stripe.js
 * do. Nothing real is booked, charged or sent. NETWORK JAIL: every request
 * to a host other than localhost / 127.0.0.1 is aborted and fails the run.
 *
 * - Phones (360, 390, 430): headline, the calendar (days and times), the job
 *   field and "Continue booking" in the first screen; one h1; every control
 *   at least 44px; no sideways scroll; no Free Visit tab, no step header.
 * - The calendar: taken times visible, struck through, disabled; job
 *   shortcuts add text without erasing; Continue with no job explains why;
 *   nothing is held before Continue.
 * - Continue booking (signed out): holds the time, opens /book/handyman at
 *   "Step 2 of 5" (where) with the time, job and draft kept; the header's back
 *   chevron (no underlined Back links); no footer; the account step offers
 *   Create account and Sign in, both with next=/book/handyman.
 * - Signed in: the saved home is used, straight to Choose your service; the
 *   One-Time Visit and membership checkouts carry returnTo "handyman"; a member
 *   sees "Member visit · Included" and never a lead time.
 * - /book/handyman renders as a standalone page; /book/free (the retired Free
 *   Visit) redirects to it.
 * - Tablet and desktop: the booker fits, no sideways scroll.
 * - The floating Call button (customer pages): bottom-left, a 44px target,
 *   tel: the business line, clear of the chat button; hidden while typing,
 *   on the booking steps (/book/handyman) and on staff pages.
 *
 * Retired with the homepage tabs (2026-11-30 membership homepage, then the
 * 2026-12 redesign): the Free Visit | Book a Handyman switch, its swipes and
 * arrow keys, the Free Visit form and confirmation sheet on the homepage, and
 * "I Need a Handyman Instead" in place. The Free Visit form itself is covered
 * on /book/free by test_cx4_ui.js.
 */
const { chromium } = require("playwright");
const fs = require("fs");

const BASE = (process.argv[2] || "http://localhost:3000").replace(/\/$/, "");
const SHOTS = process.argv[3] || "";
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const SCHEDULE = ["08:00", "10:00", "13:00", "15:30"];
/* Customer-facing copy never names a member lead time (owner rule, 2026-12). */
const LEAD_WORDS = /7 days|seven days|days ahead|days out|days in advance/i;

const results = [];
function check(name, pass, detail = "") {
  results.push(!!pass);
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail && !pass ? "  :: " + detail : ""}`);
}

const ADDRESS = { _id: "a1", label: "Primary", line1: "12 Elm St", city: "Farmingdale", state: "NY", zip: "11735", hasActiveSubscription: false, plan: null };
const customer = (over = {}) => ({ _id: "u1", userId: "40000001", name: "Dana Lopez", email: "dana@mailbox.org", phone: "+15165550123", phoneVerified: true, role: "customer", permissions: [], addresses: [ADDRESS], ...over });
function ymd(offset) {
  const [y, m, d] = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" }).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + offset, 12)).toISOString().slice(0, 10);
}

/*
 * Every request that is not the local site is aborted. The hosts below are
 * explicitly stubbed (aborted on purpose: maps, tag managers, pixels); any
 * other outside host is recorded and fails the run.
 */
const STUBBED = /(^|\.)(googleapis\.com|gstatic\.com|googletagmanager\.com|google-analytics\.com|clarity\.ms|facebook\.net|facebook\.com|openai\.com|doubleclick\.net)$/;
const outside = new Set();
const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//;

async function open(browser, { width, height, me = null }) {
  const mobile = width < 700;
  const ctx = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile });
  await ctx.addInitScript((signedIn) => {
    try {
      if (signedIn) localStorage.setItem("token", "ui-token");
      localStorage.setItem("profixter_promotion_popup_dismissed_date", new Date().toISOString().slice(0, 10));
    } catch {}
  }, Boolean(me));
  const state = { me, oneTime: [], memberships: [], firstVisitDrafts: [], bookings: [], holds: [], configAsks: 0, unexpected: [] };
  // The stand-in for Stripe's page (never a real host: the mock hands this URL out).
  await ctx.route("https://checkout.stripe.test/**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<h1>Stripe test checkout</h1>" }));
  await ctx.route(/\/api\//, async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "Authorization,Content-Type", "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS" };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const json = (body, status = 200) => route.fulfill({ status, contentType: "application/json", headers: cors, body: JSON.stringify(body) });
    const p = u.pathname;
    const m = req.method();
    const text = () => (req.postDataBuffer() || Buffer.alloc(0)).toString("latin1");
    const field = (t, name) => {
      const match = t.match(new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r]*)`));
      return match ? match[1] : undefined;
    };
    if (p === "/api/auth/me") return state.me ? json(state.me) : json({ message: "No token" }, 401);
    if (p === "/api/calendar/month") {
      const month = u.searchParams.get("month");
      const lead = u.searchParams.get("visit") === "membership" ? 7 : 2;
      const days = [];
      for (let i = 0; i < 60; i++) {
        const d = ymd(i);
        if (!d.startsWith(month)) continue;
        const open = i >= lead;
        days.push({ date: d, open: true, available: open, slotCount: open ? 3 : 0, slots: open ? ["08:00", "10:00", "13:00"] : [], candidateSlots: SCHEDULE.map((time) => ({ time, available: open && time !== "15:30" })), taken: {} });
      }
      return json({ month, engine: "reservation", visitDurationMinutes: 90, days });
    }
    if (p === "/api/calendar/slots") {
      const date = u.searchParams.get("date");
      const open = !(u.searchParams.get("visit") === "membership" && date < ymd(7));
      return json({ date, available: open, slots: open ? ["08:00", "10:00", "13:00"] : [], candidateSlots: SCHEDULE.map((time) => ({ time, available: open && time !== "15:30" })), taken: {}, capacityPerSlot: 2 });
    }
    if (p === "/api/stripe/checkout/welcome-offer") return json({ eligible: false, serverNow: new Date().toISOString(), percentOff: 20 });
    if (p === "/api/service-area/check") return json({ serviceable: true });
    if (p === "/api/bookings/hold/release" && m === "POST") return json({ released: true });
    if (p === "/api/bookings/hold" && m === "POST") {
      const body = JSON.parse(req.postData() || "{}");
      state.holds.push(body);
      return json({ held: true, token: `h${state.holds.length}.secretsecretsecretsecretsecret`, holdExpiresAt: new Date(Date.now() + 20 * 60000).toISOString(), minutes: 20 });
    }
    if (p === "/api/bookings/one-time/config") {
      state.configAsks += 1;
      return json({ enabled: true, priceCents: 9900, currency: "usd", durationMinutes: 90, holdMinutes: 30 });
    }
    if (p === "/api/bookings/full-day/config") return json({ enabled: true, priceCents: 49900, currency: "usd", approximateHours: 8, holdMinutes: 30 });
    if (p.startsWith("/api/bookings/full-day/eligibility")) return json({ includedAvailable: false, includedUsed: false });
    if (p === "/api/bookings/one-time/checkout" && m === "POST") {
      const t = text();
      state.oneTime.push({ addressId: field(t, "addressId"), returnTo: field(t, "returnTo"), clientRequestId: field(t, "clientRequestId"), requestedTime: field(t, "requestedTime"), holdToken: field(t, "holdToken") });
      return json({ url: "https://checkout.stripe.test/cs_one", bookingId: "b-held-1", entitlementId: "e1", holdExpiresAt: new Date(Date.now() + 1800000).toISOString() });
    }
    if (p === "/api/bookings/first-visit-draft" && m === "POST") {
      state.firstVisitDrafts.push({ addressId: field(text(), "addressId") });
      return json({ draftId: "fvd1" });
    }
    if (p === "/api/stripe/checkout/create-checkout-session" && m === "POST") {
      state.memberships.push(JSON.parse(req.postData() || "{}"));
      return json({ url: "https://checkout.stripe.test/cs_member", sessionId: "cs_member" });
    }
    if (p === "/api/bookings" && m === "POST") {
      state.bookings.push({ addressId: field(text(), "addressId") });
      return json({ message: "Booking created", booking: { bookingNumber: "12345678", status: "Pending" } });
    }
    if (p.startsWith("/api/recent-work")) return json({ photos: [], page: 1, limit: 24, total: 0, hasMore: false });
    if (m !== "GET" && !/\/api\/(track|funnel|events)/.test(p)) state.unexpected.push(`${m} ${p}`);
    return json([]);
  });
  // Last registered wins in Playwright: this guard runs first and lets only the local site (and the routes above) through.
  await ctx.route((url) => !LOCAL.test(url.toString()) && !url.toString().startsWith("https://checkout.stripe.test/") && !/\/api\//.test(new URL(url.toString()).pathname), (r) => {
    const host = new URL(r.request().url()).host;
    if (!STUBBED.test(host)) outside.add(host);
    return r.abort();
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  return { ctx, page, state, errors };
}

const shot = async (page, name) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }).catch(() => {});
};
const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const draftOf = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("pf_handyman_draft") || "{}"));
const stepOf = (page) => page.locator("[data-handyman-booker]").first().getAttribute("data-step");
async function waitStep(page, n) {
  await page.waitForFunction((want) => document.querySelector("[data-handyman-booker]")?.getAttribute("data-step") === String(want), n, { timeout: 15000 });
}
async function readyHome(page) {
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.locator("[data-home-booker] [data-handyman-booker]").waitFor({ timeout: 20000 });
  await page.locator("[data-home-booker] .bk-time[aria-pressed=true]").waitFor({ timeout: 15000 });
  await page.waitForTimeout(400);
}
async function fillAddress(page, { line1, city, zip }) {
  /*
   * The address lookup (Google Places) is aborted here, so the field falls back to
   * typed street / city / ZIP once it tries to load (first focus), or on
   * "Can't find your address?".
   */
  const street = page.locator('input[aria-label="Street address"]');
  if (!(await street.count())) {
    await page.locator("#pf-address").click().catch(() => {});
    await street.waitFor({ timeout: 5000 }).catch(() => {});
  }
  if (!(await street.count())) {
    await page.locator("#pf-address").fill(line1);
    await page.locator("[data-auth-fallback]").click();
  }
  await street.waitFor({ timeout: 10000 });
  // The switch to typed fields copies what was in the search box once: let it settle, then type (and re-type if it raced).
  await street.page().waitForTimeout(300);
  await street.fill(line1);
  if ((await street.inputValue()) !== line1) await street.fill(line1);
  await page.locator('input[aria-label="City"]').fill(city);
  await page.locator('input[aria-label="ZIP code"]').fill(zip);
  await page.locator('input[aria-label="ZIP code"]').blur();
}

(async () => {
  const browser = await chromium.launch();

  /* ============================== The first screen on a phone ============================== */
  for (const [w, h] of [[360, 740], [390, 844], [430, 932]]) {
    const { ctx, page, state, errors } = await open(browser, { width: w, height: h });
    await readyHome(page);
    const m = await page.evaluate(() => {
      const box = (s) => {
        const e = document.querySelector(s);
        return e ? e.getBoundingClientRect() : null;
      };
      const panel = document.querySelector("[data-home-booker]");
      // Inline text links (.bk-link, e.g. "More days") are measured on their own below.
      const controls = [...panel.querySelectorAll("button:not(.bk-link), textarea")].filter((e) => e.offsetParent && !e.closest(".bk-day--ghost"));
      const inView = (r) => r && r.top >= 0 && r.bottom <= innerHeight + 0.5;
      return {
        vh: innerHeight,
        title: inView(box("#mh-title")),
        days: inView(box("[data-home-booker] .bk-days")),
        times: box("[data-home-booker] .bk-times")?.top < innerHeight,
        bar: inView(box("[data-home-booker] [data-action='continue-booking']")),
        h1: document.querySelectorAll("h1").length,
        smallest: Math.min(...controls.map((e) => e.getBoundingClientRect().height)),
        smallestWhat: controls.map((e) => [e.getBoundingClientRect().height, (e.textContent || e.className).trim().slice(0, 20)]).sort((a, b) => a[0] - b[0])[0],
      };
    });
    const h1 = (await page.locator("h1").first().innerText()).trim();
    check(`${w}: the headline says online booking 24/7`, /Book a handyman online,?\s*24\/7/i.test(h1), h1);
    check(`${w}: headline, days and times in the first screen`, m.title && m.days && m.times, JSON.stringify(m));
    check(`${w}: Continue booking is on screen (thumb-reach bar)`, m.bar && /Continue booking/.test(await page.locator("[data-home-booker] [data-action='continue-booking']").innerText()));
    check(`${w}: one h1 on the page (the embedded booker brings none)`, m.h1 === 1, `h1=${m.h1}`);
    check(`${w}: every control in the booker at least 44px tall`, m.smallest >= 43.5, JSON.stringify(m.smallestWhat));
    check(`${w}: no sideways scroll`, await noSideScroll(page));
    check(`${w}: no Free Visit tab or link on the homepage`, (await page.locator("[data-home-tab]").count()) === 0 && (await page.locator('main a[href^="/book/free"]').count()) === 0);
    check(`${w}: the embedded booker has no step header or back button`, (await page.locator("[data-home-booker] .bk-eyebrow").count()) === 0 && (await page.locator("[data-home-booker] [data-action='back']").count()) === 0);
    check(`${w}: the booker loaded once`, state.configAsks === 1, String(state.configAsks));
    check(`${w}: nothing is held on arrival`, state.holds.length === 0);
    check(`${w}: no member lead-time wording on the homepage`, !LEAD_WORDS.test(await page.locator("body").innerText()));
    check(`${w}: no page errors`, errors.length === 0, errors.join(" | "));
    await shot(page, `home-${w}`);
    await ctx.close();
  }

  /* ============================== The calendar and the job ============================== */
  {
    const { ctx, page, state, errors } = await open(browser, { width: 390, height: 844 });
    await readyHome(page);
    const booker = page.locator("[data-home-booker]");
    check("the earliest open day and its earliest time are chosen for them", (await booker.locator(`.bk-day[data-day='${ymd(2)}'][aria-pressed=true]`).count()) === 1 && (await booker.locator(".bk-time[data-time='08:00'][aria-pressed=true]").count()) === 1);
    const taken = booker.locator(".bk-time[data-time='15:30']");
    check("a taken time is shown, struck through and disabled", (await taken.isDisabled()) && (await taken.getAttribute("data-available")) === "0" && (await taken.getAttribute("aria-label")) === "3:30 PM, unavailable" && /line-through/.test(await taken.evaluate((e) => getComputedStyle(e).textDecorationLine)));
    await booker.locator("[data-action='continue-booking']").click();
    await page.waitForTimeout(500);
    const invalid = await page.evaluate(() => ({ focused: document.activeElement?.id || "", msg: document.querySelector('[data-error-for="task"]')?.textContent || "" }));
    check("Continue with no job: the job field is focused, with the reason", invalid.focused === "bk-task" && /at least 3 words/.test(invalid.msg), JSON.stringify(invalid));
    check("nothing held while the job is missing", state.holds.length === 0);
    const task = page.locator("#bk-task");
    await booker.locator("[data-shortcut='Replace faucet']").click();
    check("a shortcut writes a useful description", (await task.inputValue()) === "Replace an existing faucet.");
    await booker.locator("[data-shortcut='Replace faucet']").click();
    check("tapping it again does not duplicate it", (await task.inputValue()) === "Replace an existing faucet." && (await booker.locator("[data-shortcut='Replace faucet'][aria-pressed=true]").count()) === 1);
    await task.fill("The kitchen one drips at night");
    await booker.locator("[data-shortcut='Fix door']").click();
    check("typed text survives, a shortcut adds its own line", (await task.inputValue()) === "The kitchen one drips at night\nFix a door that sticks or won't latch.", JSON.stringify(await task.inputValue()));
    check("calendar: no page errors", errors.length === 0, errors.join(" | "));
    await ctx.close();
  }

  /* ===================== Continue booking, signed out ===================== */
  {
    const { ctx, page, state, errors } = await open(browser, { width: 390, height: 844 });
    await readyHome(page);
    const booker = page.locator("[data-home-booker]");
    await booker.locator(".bk-time[data-time='13:00']").click();
    await booker.locator("[data-shortcut='Replace faucet']").click();
    await booker.locator("[data-action='continue-booking']").click();
    await page.waitForURL(/\/book\/handyman/, { timeout: 15000 });
    await waitStep(page, 2);
    check("Continue booking holds the chosen time", state.holds.length >= 1 && state.holds[0].requestedTime === "13:00", JSON.stringify(state.holds.map((x) => x.requestedTime)));
    const d1 = await draftOf(page);
    check("the day, time and job came along", d1.time === "13:00" && d1.date === ymd(2) && /Replace an existing faucet/.test(d1.task || "") && d1.timeConfirmed === true, JSON.stringify({ date: d1.date, time: d1.time, task: d1.task }));
    const head = page.locator("[data-handyman-booker] .bk-head");
    check("step 2 header: 'Step 2 of 5', 'Where is the job?', a back chevron", (await head.locator(".bk-eyebrow").textContent()).trim() === "Step 2 of 5" && /Where is the job\?/.test(await head.innerText()) && (await head.locator("button[data-action='back'][aria-label='Back'] svg").count()) === 1, (await head.innerText()).replace(/\n/g, " | "));
    check("no old 'Book a handyman ·' eyebrow and no underlined Back links", !/Book a handyman ·/.test(await page.locator("[data-handyman-booker]").innerText()) && (await page.locator("[data-handyman-booker] button.bk-link:text-is('Back'), [data-handyman-booker] a:text-is('Back')").count()) === 0);
    check("the held time is shown counting down", /\d+:\d\d/.test(await page.locator("[data-step-where] .bk-summary").innerText()));
    check("no footer on /book/handyman", (await page.locator("footer").count()) === 0);
    check("no Call button over the booking steps", (await page.locator("[data-call-button]").count()) === 0);
    await shot(page, "book-step2");
    await fillAddress(page, { line1: "21 Pine Rd", city: "Farmingdale", zip: "11735" });
    await page.locator("[data-action='continue-where']").click();
    await waitStep(page, 3);
    const s3 = await page.locator("[data-auth-step]").innerText();
    check("step 3: Create account, and 'Already have an account? Sign in'", (await page.locator("[data-action='create-account']").isVisible()) && /Already have an account\?/.test(s3) && (await page.locator("[data-action='sign-in']").isVisible()), s3.slice(0, 200));
    check("step 3 header says 'Step 3 of 5'", (await page.locator(".bk-head .bk-eyebrow").textContent()).trim() === "Step 3 of 5");
    await page.locator("[data-action='back']").click();
    await waitStep(page, 2);
    check("the back chevron returns to the address, which is kept", (await page.locator('input[aria-label="Street address"]').inputValue()) === "21 Pine Rd");
    await page.locator("[data-action='continue-where']").click();
    await waitStep(page, 3);
    await shot(page, "book-step3");
    await page.locator("[data-action='sign-in']").click();
    await page.waitForURL(/\/signin\?/, { timeout: 10000 });
    const url = new URL(page.url());
    check("Sign in: /signin with next=/book/handyman", url.pathname === "/signin" && url.searchParams.get("next") === "/book/handyman" && url.searchParams.get("intent") === "handyman", page.url());
    const d2 = await draftOf(page);
    check("the draft (job, address, held time) is saved for the trip", /Replace an existing faucet/.test(d2.task || "") && /21 Pine Rd/.test(JSON.stringify(d2.address || "")) && d2.time === "13:00" && Boolean(d2.holdToken));
    await page.goBack();
    await waitStep(page, 3).catch(() => {});
    await page.locator("[data-action='create-account']").click();
    await page.waitForURL(/\/signup\?/, { timeout: 10000 });
    check("Create account: /signup with next=/book/handyman", new URL(page.url()).searchParams.get("next") === "/book/handyman", page.url());
    check("signed out: no checkout was opened", state.oneTime.length === 0 && state.memberships.length === 0);
    check("signed out: no page errors", errors.length === 0, errors.join(" | "));
    await ctx.close();
  }

  /* ===================== Signed in: service, then checkout ===================== */
  for (const option of ["one_time", "membership"]) {
    const { ctx, page, state, errors } = await open(browser, { width: 390, height: 844, me: customer() });
    await readyHome(page);
    check(`signed in (${option}): no 'Sign in' hint under the homepage booker`, (await page.locator("[data-home-booker] [data-signin-hint]").count()) === 0);
    await page.locator("[data-home-booker] [data-shortcut='Patch drywall']").click();
    await page.locator("[data-home-booker] [data-action='continue-booking']").click();
    await page.waitForURL(/\/book\/handyman/, { timeout: 15000 });
    await waitStep(page, 4);
    const svc = await page.locator("[data-step-service]").innerText();
    check(`signed in (${option}): their saved home is used, straight to 'Step 4 of 5' Choose your service`, /12 Elm St/.test(svc) && (await page.locator(".bk-head .bk-eyebrow").textContent()).trim() === "Step 4 of 5" && /Choose your service/.test(await page.locator(".bk-head").innerText()), svc.slice(0, 200));
    check(`signed in (${option}): One-Time Visit ($99), Membership and Full Day ($499); no member option`, /One-Time Visit[\s\S]*\$99/.test(svc) && /Membership/.test(svc) && /Full Day[\s\S]*\$499/.test(svc) && (await page.locator("[data-option='member']").count()) === 0, svc.replace(/\n/g, " | "));
    await page.locator(`[data-option='${option}']`).click();
    await waitStep(page, 5);
    check(`signed in (${option}): 'Step 5 of 5' Review and pay`, (await page.locator(".bk-head .bk-eyebrow").textContent()).trim() === "Step 5 of 5" && /Review and pay/.test(await page.locator(".bk-head").innerText()));
    if (option === "membership") await page.locator("[data-plan='basic']").click();
    await shot(page, `book-review-${option}`);
    await page.locator("[data-action='book-handyman']").click();
    await page.waitForURL(/checkout\.stripe\.test/, { timeout: 10000 });
    if (option === "one_time") {
      const sent = state.oneTime[0] || {};
      check("One-Time Visit: one checkout, returns to /book/handyman, with a request id and the hold", state.oneTime.length === 1 && sent.returnTo === "handyman" && sent.addressId === "a1" && !!sent.clientRequestId && /^h\d+\./.test(sent.holdToken || ""), JSON.stringify(sent));
    } else {
      const sent = state.memberships[0] || {};
      check("Membership: the first visit is saved, then one checkout returning to /book/handyman, monthly", state.firstVisitDrafts.length === 1 && state.memberships.length === 1 && sent.returnTo === "handyman" && sent.billingCycle === "monthly" && sent.addressId === "a1" && sent.firstVisit?.draftId === "fvd1", JSON.stringify(sent));
    }
    check(`signed in (${option}): no page errors`, errors.length === 0, errors.join(" | "));
    await ctx.close();
  }

  /* ===================== A member: the included visit, never a lead time ===================== */
  {
    const member = customer({ addresses: [{ ...ADDRESS, hasActiveSubscription: true, plan: "plus" }] });
    const { ctx, page, state, errors } = await open(browser, { width: 390, height: 844, me: member });
    await readyHome(page);
    await page.locator("#bk-task").fill("Patch a hole in the hallway wall");
    await page.locator("[data-home-booker] [data-action='continue-booking']").click();
    await page.waitForURL(/\/book\/handyman/, { timeout: 15000 });
    // A time too soon for a member visit: the next open time is picked (step 1); a later one goes straight to the service.
    await page.waitForFunction(() => ["1", "4"].includes(document.querySelector("[data-handyman-booker]")?.getAttribute("data-step") || ""), null, { timeout: 15000 });
    if ((await stepOf(page)) === "1") {
      await page.locator("[data-handyman-booker] .bk-time[aria-pressed=true]").waitFor({ timeout: 10000 });
      check("member: a time too soon is replaced by the next open time, with no lead-time wording", !LEAD_WORDS.test(await page.locator("body").innerText()) && /next open time/.test(await page.locator(".bk-banner").first().innerText()));
      await page.locator("[data-handyman-booker] [data-action='continue-booking']").click();
      await waitStep(page, 4);
    }
    const svc = await page.locator("[data-step-service]").innerText();
    check("member: 'Member visit · Included' is the visit choice; no One-Time or new membership", /Member visit/.test(await page.locator("[data-option='member'] .bk-option-name").innerText()) && /Included/.test(await page.locator("[data-option='member'] .bk-option-price").innerText()) && (await page.locator("[data-option='one_time'], [data-option='membership']").count()) === 0, svc.replace(/\n/g, " | "));
    check("member: no lead-time wording on Choose your service", !LEAD_WORDS.test(svc));
    await page.locator("[data-option='member']").click();
    await waitStep(page, 5);
    check("member review: included, nothing to pay", /Included/i.test(await page.locator("[data-review]").innerText()) && /Book my visit/.test(await page.locator("[data-action='book-handyman']").innerText()));
    await page.locator("[data-action='book-handyman']").click();
    await page.locator("[data-handyman-done]").waitFor({ timeout: 10000 });
    check("member: booked with the included visit, no checkout", state.bookings.length === 1 && state.bookings[0].addressId === "a1" && state.oneTime.length === 0 && state.memberships.length === 0);
    check("member: no lead-time wording anywhere on the way", !LEAD_WORDS.test(await page.locator("body").innerText()));
    check("member: no page errors", errors.length === 0, errors.join(" | "));
    await ctx.close();
  }

  /* ============================ Standalone pages ============================ */
  {
    /* The Free Visit was retired (2026-12): /book/free lands on Book a Handyman and shows no Free Visit form. */
    const { ctx, page, errors } = await open(browser, { width: 390, height: 844 });
    await page.goto(`${BASE}/book/free`, { waitUntil: "networkidle" });
    await page.locator("[data-handyman-booker]").waitFor({ timeout: 20000 });
    check("/book/free redirects to /book/handyman", new URL(page.url()).pathname === "/book/handyman", page.url());
    check("/book/free: no Free Visit form or offer", (await page.locator("[data-free-visit-form]").count()) === 0 && !/free visit/i.test(await page.locator("main").innerText()));
    check("/book/free: no page errors", errors.length === 0, errors.join(" | "));
    await ctx.close();
  }
  for (const [path, sel] of [["/book/handyman", "[data-handyman-booker]"]]) {
    const { ctx, page, errors } = await open(browser, { width: 390, height: 844 });
    await page.goto(`${BASE}${path}`, { waitUntil: "networkidle" });
    await page.locator(sel).waitFor({ timeout: 20000 });
    check(`${path}: its own page, one h1, not the embedded layout`, (await page.locator("h1").count()) === 1 && (await page.locator(`${sel}.bk--embedded`).count()) === 0 && (await page.locator("[data-home-booker]").count()) === 0);
    if (path === "/book/handyman") {
      check("/book/handyman opens at 'Step 1 of 5' Pick a time, no back button yet", (await page.locator(".bk-head .bk-eyebrow").textContent()).trim() === "Step 1 of 5" && /Pick a time/.test(await page.locator("h1").innerText()) && (await page.locator("[data-action='back']").count()) === 0);
      check("/book/handyman: Continue (not Continue booking) on its own page", (await page.locator("[data-action='continue-booking']").innerText()).trim() === "Continue");
    }
    check(`${path}: no page errors`, errors.length === 0, errors.join(" | "));
    await ctx.close();
  }

  /* ============================ Tablet and desktop ============================ */
  for (const [w, h] of [[768, 1024], [1024, 768], [1440, 900], [1920, 1080], [2560, 1440]]) {
    const { ctx, page, errors } = await open(browser, { width: w, height: h });
    await readyHome(page);
    const m = await page.evaluate(() => {
      const r = document.querySelector("[data-home-booker]").getBoundingClientRect();
      const c = document.querySelector("[data-home-booker] [data-action='continue-booking']").getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, vw: innerWidth, vh: innerHeight, cont: c.bottom };
    });
    check(`${w}x${h}: the booker inside the page, starting in the first screen`, m.left >= 0 && m.right <= m.vw && m.top < m.vh, JSON.stringify(m));
    if (w >= 1440) check(`${w}x${h}: Continue booking in the first screen`, m.cont <= m.vh, `${Math.round(m.cont)} of ${m.vh}`);
    check(`${w}x${h}: no sideways scroll`, await noSideScroll(page));
    check(`${w}x${h}: no page errors`, errors.length === 0, errors.join(" | "));
    await shot(page, `desk-${w}`);
    await ctx.close();
  }

  /* ======================== The floating Call button ======================== */
  for (const [w, h, label] of [[360, 740, "Android"], [390, 844, "iPhone"], [820, 1180, "tablet"], [1440, 900, "desktop"]]) {
    for (const path of ["/", "/handyman-membership", "/membership/plans", "/signup"]) {
      const { ctx, page, errors } = await open(browser, { width: w, height: h });
      await page.goto(`${BASE}${path}`, { waitUntil: "networkidle" });
      await page.waitForTimeout(500);
      const m = await page.evaluate(() => {
        const a = document.querySelector("[data-call-button]");
        if (!a) return null;
        const r = a.getBoundingClientRect();
        const dot = a.querySelector(".pf-call__dot").getBoundingClientRect();
        const chat = document.querySelector("[data-support-chat] button");
        const c = chat ? chat.getBoundingClientRect() : null;
        return { href: a.getAttribute("href"), w: r.width, h: r.height, left: r.left, bottom: innerHeight - r.bottom, vw: innerWidth, dotW: dot.width, overlapsChat: c ? !(r.right <= c.left || c.right <= r.left || r.bottom <= c.top || c.bottom <= r.top) : false, position: getComputedStyle(a).position };
      });
      const ok = m && m.href === "tel:+16315991363" && m.position === "fixed" && m.w >= 43.5 && m.h >= 43.5 && m.left < 30 && m.bottom >= 0 && m.bottom < 140 && !m.overlapsChat && m.dotW <= (w >= 1024 ? 120 : 44);
      check(`call (${label} ${path}): small, bottom-left, 44px target, dials the business line, clear of the chat`, ok, JSON.stringify(m));
      const covers = [];
      for (const y of [0, 300, 700, 1200]) {
        await page.evaluate((top) => window.scrollTo({ top, behavior: "instant" }), y);
        await page.waitForTimeout(250);
        const c = await page.evaluate(() => {
          const a = document.querySelector("[data-call-button]");
          if (!a || getComputedStyle(a).visibility === "hidden") return "";
          const d = a.firstElementChild.getBoundingClientRect();
          const sel = "a[href], button, input, select, textarea, label, summary, [role='button'], [role='tab']";
          const hit = [[d.left + d.width / 2, d.top + d.height / 2], [d.left + 2, d.top + 2], [d.right - 2, d.bottom - 2]]
            .flatMap(([x, y]) => document.elementsFromPoint(x, y))
            .find((e) => !a.contains(e) && e.closest(sel) && !e.closest("[data-support-chat]"));
          return hit ? (hit.closest(sel).textContent || hit.tagName).trim().slice(0, 40) : "";
        });
        if (c) covers.push(`${y}: ${c}`);
      }
      check(`call (${label} ${path}): never visible over a button, link or field`, covers.length === 0, covers.join(" | "));
      await page.evaluate(() => window.scrollTo(0, 0));
      if (path === "/") await shot(page, `call-${label}`);
      check(`call (${label} ${path}): no page errors`, errors.length === 0, errors.join(" | "));
      await ctx.close();
    }
  }
  {
    const { ctx, page } = await open(browser, { width: 390, height: 844 });
    await readyHome(page);
    await page.locator("#bk-task").focus();
    await page.waitForTimeout(100);
    check("call: steps aside while the job is being typed", !(await page.locator("[data-call-button]").isVisible()));
    await page.locator("#bk-task").blur();
    await page.waitForTimeout(100);
    check("call: comes back when typing ends", await page.locator("[data-call-button]").isVisible());
    await page.goto(`${BASE}/event`, { waitUntil: "networkidle" });
    await page.waitForTimeout(500);
    check("call: not on staff pages (the event kiosk)", new URL(page.url()).pathname === "/event" && (await page.locator("[data-call-button]").count()) === 0, page.url());
    await ctx.close();
  }

  await browser.close();
  check("network jail: no request went to a host outside the local stack", outside.size === 0, [...outside].join(", "));
  const passed = results.filter(Boolean).length;
  console.log(`\n${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
