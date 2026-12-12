/* eslint-disable @typescript-eslint/no-require-imports -- a plain Node script, like the other scripts/ */
/*
 * The membership purchase path (2026-11-30, brought up to the 2026-12 mobile
 * redesign), end to end in a real browser against the LOCAL PREVIEW stack only
 * (BackEnd scripts/preview/start.js: invented data, fake Stripe, every
 * outbound effect impossible). Phone and desktop.
 *
 *   node scripts/preview/start.js --reset --port 5078 --mongo-port 27578 --frontend http://localhost:3178   (BackEnd)
 *   NEXT_PUBLIC_API_URL=http://localhost:5078 npm run build && npx next start -p 3178
 *   node scripts/test_membership_home_e2e.js http://localhost:3178 http://localhost:5078 mongodb://127.0.0.1:27578/profixter_preview
 *
 * Per width, a new homeowner: homepage (the booking calendar, no Free Visit)
 * -> Compare membership plans (/membership/plans, server-rendered prices)
 * -> Choose Plus -> taps a visit time -> Back and forward keep it -> an
 * address outside the area is refused -> refresh keeps everything ->
 * creates an account with a phone code (the preview outbox) -> review shows
 * plan, recurring price, discount, tax note and the visit -> double-tap Pay
 * opens one checkout -> Back from Stripe says nothing was charged -> a held
 * time that ran out can be held again -> pays (the preview's simulated
 * payment runs the real webhook) -> the confirmation shows the booked visit.
 * Then it checks the database: one Subscription (new_paid), one Booking at the
 * chosen time, and every funnel milestone exactly once on the browser's own
 * session. Plus: no availability, an already-covered home, and old links.
 *
 * NETWORK JAIL: only the two local servers are reachable; anything else is
 * aborted, and any host not explicitly stubbed (maps, tags, pixels) fails the run.
 *
 * Since the 2026-12 redesign the homepage no longer shows the plans or a
 * monthly/annual switch (the comparison shows both prices). The funnel's
 * plans_shown is recorded by /membership/plans and plan_selected by its Choose
 * buttons, once each per session.
 */
const { chromium, devices } = require("playwright");
const fs = require("fs");
const path = require("path");
const { MongoClient } = require(require.resolve("mongodb", { paths: [path.dirname(require.resolve("mongoose", { paths: [path.join(__dirname, "..", "..", "BackEnd")] }))] }));

const BASE = (process.argv[2] || "http://localhost:3178").replace(/\/$/, "");
const API = (process.argv[3] || "http://localhost:5078").replace(/\/$/, "");
const MONGO = process.argv[4] || "mongodb://127.0.0.1:27578/profixter_preview";
const SHOTS = process.env.SHOTS_DIR || path.join(process.cwd(), "shots", "membership-home");
fs.mkdirSync(SHOTS, { recursive: true });

const STUBBED = /(^|\.)(googleapis\.com|gstatic\.com|googletagmanager\.com|google-analytics\.com|clarity\.ms|facebook\.net|facebook\.com|openai\.com|doubleclick\.net)$/;
const outside = new Set();
const results = [];
function check(name, pass, detail = "") {
  results.push({ name, pass: !!pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail && !pass ? "  :: " + detail : ""}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function outboxSms(to) {
  const r = await fetch(`${API}/__preview/outbox?limit=500`, { headers: { accept: "application/json" } });
  return ((await r.json()).items || []).filter((m) => m.channel === "sms" && (!to || m.to === to));
}
async function api(method, p, body, token) {
  const headers = { "content-type": "application/json" };
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(`${API}${p}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

async function newPage(browser, kind) {
  // A real desktop Chrome agent: Playwright's default says "HeadlessChrome", which the API drops as a bot (by design).
  const DESKTOP_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
  const ctx = await browser.newContext(kind === "phone" ? { ...devices["iPhone 13"] } : { viewport: { width: 1366, height: 860 }, userAgent: DESKTOP_UA });
  // The repo's tracker opt-in: first-party funnel events go to the local API, flagged as test.
  await ctx.addInitScript(() => {
    try {
      localStorage.setItem("pf_trackers_allow_host", "1");
    } catch {
      /* ignore */
    }
  });
  const page = await ctx.newPage();
  const blocked = [];
  const errors = [];
  await page.route((url) => !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(url.toString()), (r) => {
    const host = new URL(r.request().url()).host;
    blocked.push(host);
    if (!STUBBED.test(host)) outside.add(host);
    return r.abort();
  });
  page.on("pageerror", (e) => errors.push(String(e.message).slice(0, 160)));
  return { ctx, page, blocked, errors };
}

async function sidOf(page) {
  return page.evaluate(() => {
    try {
      return JSON.parse(localStorage.getItem("pf_fsess") || "{}").sid || null;
    } catch {
      return null;
    }
  });
}

async function runPurchase(browser, db, kind, phoneDigits) {
  console.log(`\n=== ${kind}: a new homeowner buys Plus with their first visit`);
  const { ctx, page, errors } = await newPage(browser, kind);
  const W = (n) => `${kind}: ${n}`;

  // Homepage: book first; the plans are one link away.
  const res = await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  check(W("homepage answers 200"), res.status() === 200);
  const html = await (await fetch(`${BASE}/`)).text();
  check(W("server HTML has one H1 \"Book a handyman online, 24/7\""), (html.match(/<h1[\s>]/g) || []).length === 1 && /<h1[^>]*>Book a handyman online, 24\/7<\/h1>/.test(html.replace(/<\/?span[^>]*>/g, "").replace(/>\s+/g, ">").replace(/\s+</g, "<")));
  check(W("the booking calendar is the homepage's first thing"), (await page.locator("[data-home-booker] [data-handyman-booker] .bk-day").count()) >= 4);
  check(W("no Free Visit on the homepage or in its header"), !/book\/free|Free Visit|free visit/i.test(await page.locator("main.mh, header").first().innerText()) && (await page.locator('a[href="/book/free"]').count()) === 0);
  check(W("no member lead-time wording on the homepage"), !/7 days|seven days|days ahead|days out/i.test(await page.locator("body").innerText()));
  const sid = await sidOf(page);
  check(W("a funnel session exists"), /^s_[0-9a-f]{32}$/.test(String(sid)), String(sid));
  await page.locator('a[data-action="compare-plans"]').first().click();
  await page.waitForURL(/\/membership\/plans/);
  await page.locator('[data-plan-card="plus"]').waitFor();
  const plansHtml = await (await fetch(`${BASE}/membership/plans`)).text();
  check(W("the plan comparison's server HTML has all four monthly and annual prices"), ["$149", "$249", "$349", "$499", "$1,490", "$2,490", "$3,490", "$4,990"].every((p) => plansHtml.includes(p)));
  // One compact table with a Monthly/Annual switch (2026-12-12): monthly first, annual one tap away.
  check(W("monthly shown first; the switch shows annual"), (await page.locator('[data-price="plus"]').innerText()).includes("249") && (await page.locator('[data-cycle="annual"]').count()) === 1);
  await page.locator('[data-cycle="annual"]').click();
  check(W("annual: $2,490/yr for Plus"), (await page.locator('[data-annual-price="plus"]').innerText()).includes("2,490"));
  await page.locator('[data-cycle="monthly"]').click();
  check(W("One-Time Visit and Full Day keep their booking path (/book/handyman)"), (await page.locator('a[data-action="book-one-time"][href="/book/handyman"]').count()) === 1 && (await page.locator('a[data-action="book-full-day"][href="/book/handyman"]').count()) === 1);
  await page.locator('[data-plan-card="plus"]').scrollIntoViewIfNeeded();
  await sleep(700);
  await page.screenshot({ path: path.join(SHOTS, `${kind}-plans.png`) });
  check(W("the same funnel session continues on the plans page"), (await sidOf(page)) === sid);

  // Choose Plus
  await page.locator('a[data-action="choose-plan"][data-plan="plus"]').click();
  await page.waitForURL(/\/join/);
  await page.locator('[data-join-step="visit"]').waitFor();
  check(W("/join opens on the first visit with Plus at $249/month"), /Plus membership/.test(await page.locator("[data-join-plan]").innerText()) && /\$249\/month/.test(await page.locator("[data-join-plan]").innerText()));
  check(W("the next action is in reach (sticky bar visible in the first screen)"), await page.locator('[data-action="join-visit-continue"]').isVisible());
  // Wait for the calendar, then tap a time that is not the preselected one.
  await page.locator(".bk-time[data-available='1']").first().waitFor({ timeout: 20000 });
  const times = page.locator(".bk-time[data-available='1']");
  const pick = (await times.count()) > 1 ? times.nth(1) : times.first();
  const chosenTime = await pick.getAttribute("data-time");
  await pick.click();
  const chosenDay = await page.locator(".bk-day[aria-pressed='true']").getAttribute("data-day");
  await page.screenshot({ path: path.join(SHOTS, `${kind}-join-visit.png`) });
  await page.locator('[data-action="join-visit-continue"]').click();
  await page.locator('[data-join-step="details"]').waitFor();

  // Back keeps the chosen time; forward again.
  await page.goBack();
  await page.locator('[data-join-step="visit"]').waitFor();
  check(W("browser Back returns to the visit with the same time"), (await page.locator(".bk-time[aria-pressed='true']").getAttribute("data-time")) === chosenTime);
  await page.locator('[data-action="join-visit-continue"]').click();
  await page.locator('[data-join-step="details"]').waitFor();

  // An address outside Nassau and Suffolk.
  await page.locator('input[aria-label="Street address"]').fill("350 5th Ave");
  await page.locator('input[aria-label="City"]').fill("New York");
  await page.locator('input[aria-label="ZIP code"]').fill("10118");
  await page.locator("textarea").fill("Hang two shelves and fix a sticking door");
  await page.locator('input[autocomplete="name"]').fill("Jordan Avery");
  await page.locator('input[type="tel"]').fill(phoneDigits);
  await page.locator('input[type="email"]').fill(`jordan.${kind}.${phoneDigits}@example.test`);
  await sleep(1200);
  await page.locator('[data-action="join-details-continue"]').click();
  await sleep(500);
  const outsideText = await page.locator('[data-join-step="details"]').innerText();
  check(W("an address outside the service area is refused with a clear reason"), /outside our area|Nassau and Suffolk/.test(outsideText) && page.url().includes("/join"));

  // A real Suffolk address; refresh keeps everything.
  await page.locator('input[aria-label="Street address"]').fill(`${100 + (Number(phoneDigits.slice(-3)) % 800)} Wellwood Ave`);
  await page.locator('input[aria-label="City"]').fill("Lindenhurst");
  await page.locator('input[aria-label="ZIP code"]').fill("11757");
  await sleep(1200);
  await page.reload({ waitUntil: "networkidle" });
  await page.locator('[data-join-step="details"]').waitFor();
  check(W("refresh keeps the address, the job note and the contact details"), (await page.locator('input[aria-label="ZIP code"]').inputValue()) === "11757" && (await page.locator("textarea").inputValue()).includes("shelves") && (await page.locator('input[autocomplete="name"]').inputValue()) === "Jordan Avery");
  await page.screenshot({ path: path.join(SHOTS, `${kind}-join-details.png`) });
  await page.locator('[data-action="join-details-continue"]').click();

  // Account: phone code from the preview outbox.
  await page.waitForURL(/\/signup/);
  check(W("sign-up opens on the mobile step with the number filled in"), (await page.locator("#phone").inputValue()).replace(/\D/g, "").endsWith(phoneDigits));
  const e164 = `+1${phoneDigits}`;
  const before = (await outboxSms(e164)).length;
  await page.locator("#phone").press("Enter");
  let code = "";
  for (let i = 0; i < 30 && !code; i++) {
    await sleep(500);
    const msgs = await outboxSms(e164);
    if (msgs.length > before) code = (String(msgs[msgs.length - 1].body).match(/\b(\d{6})\b/) || [])[1] || "";
  }
  check(W("a sign-in code was 'sent' to the preview outbox"), Boolean(code));
  await page.locator('input[autocomplete="one-time-code"]').fill(code);
  await page.waitForURL(/\/join\?step=review/, { timeout: 30000 });
  await page.locator('[data-join-step="review"]').waitFor({ timeout: 20000 });
  await page.locator("[data-join-due]").waitFor();
  await sleep(1500);
  const summary = await page.locator("[data-join-summary]").innerText();
  check(W("review: plan, recurring $249 a month, tax note, the visit and the address"), /Plus membership/.test(summary) && /\$249 a month/.test(summary) && /sales tax/.test(summary) && /up to 90 minutes/.test(summary) && /Wellwood Ave/.test(summary), summary.replace(/\n/g, " | "));
  check(W("a new account sees the 20% welcome offer in the summary"), /Welcome offer[\s\S]*\$199\.20/.test(summary), summary.replace(/\n/g, " | "));
  const holdShown = await page.locator("[data-join-hold]").isVisible();
  if (!holdShown) console.log("DEBUG hold:", await page.evaluate(() => { const d = JSON.parse(localStorage.getItem("pf_join") || "{}"); return JSON.stringify({ t: d.holdToken && d.holdToken.slice(0, 8), f: d.holdFor, e: d.holdExpiresAt, date: d.date, time: d.time }); }), "now", new Date().toISOString());
  check(W("the held time is counting down"), holdShown);
  await page.screenshot({ path: path.join(SHOTS, `${kind}-join-review.png`) });

  // Double tap: one checkout.
  const payBtn = page.locator('[data-action="join-pay"]');
  await payBtn.dblclick();
  try {
    await page.waitForURL(/__preview\/checkout\//, { timeout: 30000 });
  } catch (e) {
    await page.screenshot({ path: path.join(SHOTS, `${kind}-pay-stuck.png`) });
    const banner = await page.locator("[data-join-banner]").innerText().catch(() => "");
    const dialog = await page.locator('[role="dialog"]').innerText().catch(() => "");
    throw new Error(`pay did not open checkout; url=${page.url()} banner=${banner} dialog=${dialog.slice(0, 300)}`);
  }
  const startedRows = await db.collection("funnelevents").find({ sid, name: "checkout_started" }).toArray();
  check(W("a double-tapped Pay opens exactly one Stripe checkout"), startedRows.length === 1, String(startedRows.length));

  // Back from Stripe.
  await page.locator('a:has-text("Back")').click();
  await page.waitForURL(/\/join\?step=review/);
  await page.locator("[data-join-banner]").waitFor();
  if (!(await page.locator("[data-join-summary]").count())) {
    await page.screenshot({ path: path.join(SHOTS, `${kind}-cancel-return.png`) });
    console.log("DEBUG step:", await page.locator("[data-join-step]").getAttribute("data-join-step"), "| url:", page.url(), "| draft:", await page.evaluate(() => localStorage.getItem("pf_join")));
  }
  check(W("back from Stripe: nothing was charged, everything kept"), /nothing was charged/.test(await page.locator("[data-join-banner]").innerText()) && /Plus membership/.test(await page.locator("[data-join-summary]").innerText()));

  // A held time that ran out: hold it again.
  await page.evaluate(() => {
    const d = JSON.parse(localStorage.getItem("pf_join") || "{}");
    d.holdExpiresAt = new Date(Date.now() - 60000).toISOString();
    localStorage.setItem("pf_join", JSON.stringify(d));
  });
  await page.reload({ waitUntil: "networkidle" });
  await page.locator("[data-join-hold-ended]").waitFor({ timeout: 10000 });
  await page.locator('[data-join-hold-ended] button').click();
  await page.locator("[data-join-hold]").waitFor({ timeout: 10000 });
  check(W("an expired hold says so and can be held again"), true);

  // Pay for real (preview): the simulated payment runs the real webhook handlers.
  await page.locator('[data-action="join-pay"]').click();
  await page.waitForURL(/__preview\/checkout\//, { timeout: 30000 });
  await page.locator("[data-preview-pay]").click();
  await page.waitForURL(/\/confirmationpage\?session_id=.*next=join/, { timeout: 30000 });
  await page.locator('[data-join-first-visit="booked"], [data-join-first-visit="rebooked"]').waitFor({ timeout: 45000 });
  const confirmation = await page.locator("main").innerText();
  check(W("confirmation shows the membership and the booked first visit"), /Your Membership is active/.test(confirmation) && /Your first visit/.test(confirmation));
  await page.screenshot({ path: path.join(SHOTS, `${kind}-confirmation.png`) });
  const leftDraft = await page.evaluate(() => localStorage.getItem("pf_join"));
  check(W("the purchase path's saved choices are cleared after payment"), leftDraft === null);
  await sleep(1500);

  // The database agrees.
  const user = await db.collection("users").findOne({ phone: e164 });
  const subs = user ? await db.collection("subscriptions").find({ user: user._id }).toArray() : [];
  /*
   * The local stack is test activity (the browser session is flagged t:1, so the
   * checkout carries pf_test): the verdict is "test", which keeps it out of the
   * report, Meta and the proof endpoints. new_paid itself is proven by BackEnd
   * scripts/test_membership_funnel.js.
   */
  check(W("exactly one membership, Plus monthly, verified on this session (as test activity, kept out of reporting)"), subs.length === 1 && subs[0].subscriptionType === "plus" && subs[0].acquisition?.kind === "test" && subs[0].acquisition?.funnelSessionId === sid, JSON.stringify(subs.map((s) => [s.subscriptionType, s.acquisition])));
  const bookings = user ? await db.collection("bookings").find({ user: user._id }).toArray() : [];
  const ny = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(d));
  check(W("exactly one first visit, at the chosen day and time"), bookings.length === 1 && ny(bookings[0].date).replace(",", "") === `${chosenDay} ${chosenTime}`, JSON.stringify(bookings.map((b) => ny(b.date))) + ` want ${chosenDay} ${chosenTime}`);
  const events = await db.collection("funnelevents").find({ sid }).sort({ at: 1 }).toArray();
  const count = (n, f = () => true) => events.filter((e) => e.name === n && f(e)).length;
  const once = ["home_view", "calendar_opened", "time_chosen", "visit_continue", "details_started", "details_completed", "account_step", "account_ready", "review_shown", "first_visit_confirmed"];
  const wrong = once.filter((n) => count(n) !== 1);
  check(W("each milestone appears exactly once on this session"), wrong.length === 0, wrong.map((n) => `${n}=${count(n)}`).join(", "));
  check(W("the plans page records plans_shown once and Choose Plus records plan_selected (plan plus) once"), count("plans_shown") === 1 && count("plan_selected", (e) => e.plan === "plus") === 1, `plans_shown=${count("plans_shown")} plan_selected=${count("plan_selected")}`);
  check(W("time_chosen is an explicit tap; visit_continue says the time was picked"), count("time_chosen", (e) => e.how === "tap") === 1 && count("visit_continue", (e) => e.how === "picked") === 1);
  check(W("checkouts: two pages started, one canceled return"), count("checkout_started") === 2 && count("checkout_canceled") === 1);
  check(W("membership_paid once on this session, verdict test (local stack)"), count("membership_paid", (e) => e.kind === "test") === 1 && count("membership_paid") === 1);
  const proof = await fetch(`${API}/api/track/last-purchase-by-session?session_id=${encodeURIComponent(new URL(page.url()).searchParams.get("session_id") || "")}`);
  check(W("a test payment is never offered to the browser as a conversion (proof answers 404)"), proof.status === 404, String(proof.status));
  check(W("recoverable errors recorded with their codes"), count("recoverable_error", (e) => e.code === "address_outside") >= 1 && count("recoverable_error", (e) => e.code === "hold_expired") === 1);
  check(W(`device recorded as ${kind === "phone" ? "mobile" : "desktop"}`), events.filter((e) => e.origin === "browser").every((e) => e.device === (kind === "phone" ? "mobile" : "desktop")));
  check(W("every row is flagged test (local stack) and carries nothing typed"), events.every((e) => e.test === true) && !JSON.stringify(events).match(/Jordan|Wellwood|shelves|example\.test/));
  check(W("no page errors"), errors.length === 0, errors.join(" | "));
  await ctx.close();
}

async function runRecovery(browser, db) {
  console.log("\n=== recovery cases and old links");
  // No availability (the calendar answers with no open days).
  {
    const { ctx, page } = await newPage(browser, "phone");
    await page.route(/\/api\/calendar\/month/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ days: [] }) }));
    await page.goto(`${BASE}/join?plan=basic&cycle=monthly`, { waitUntil: "networkidle" });
    await page.locator("[data-join-empty]").waitFor({ timeout: 15000 });
    check("no availability: says so, offers a call, and Continue is disabled", /No open times/.test(await page.locator("[data-join-empty]").innerText()) && (await page.locator('[data-action="join-visit-continue"]').isDisabled()));
    await sleep(800);
    const sid = await sidOf(page);
    const n = await db.collection("funnelevents").countDocuments({ sid, name: "recoverable_error", code: "no_availability" });
    check("no availability is recorded once", n === 1, String(n));
    await ctx.close();
  }
  // Someone else takes the chosen time first.
  {
    const { ctx, page } = await newPage(browser, "desktop");
    await page.goto(`${BASE}/join?plan=premium&cycle=annual`, { waitUntil: "networkidle" });
    await page.locator(".bk-time[aria-pressed='true']").waitFor({ timeout: 20000 });
    const day = await page.locator(".bk-day[aria-pressed='true']").getAttribute("data-day");
    const time = await page.locator(".bk-time[aria-pressed='true']").getAttribute("data-time");
    // Fill every seat at that time (a time can have more than one Fixter free).
    const tokens = [];
    let taken = { status: 0, body: {} };
    for (let i = 0; i < 12; i++) {
      const h = await api("POST", "/api/bookings/hold", { requestedDate: day, requestedTime: time, token: null });
      if (h.status !== 200) break;
      taken = h;
      tokens.push(h.body.token);
    }
    await page.locator('[data-action="join-visit-continue"]').click();
    await page.locator('[data-join-error="when"]').waitFor({ timeout: 10000 });
    check("a time taken by someone else first: says so and keeps the plan", taken.status === 200 && /just taken/.test(await page.locator('[data-join-error="when"]').innerText()) && /Premium/.test(await page.locator("[data-join-plan]").innerText()) && /\$3,490\/year/.test(await page.locator("[data-join-plan]").innerText()));
    for (const t of tokens) await api("POST", "/api/bookings/hold/release", { token: t });
    await ctx.close();
  }
  // An existing member signs in and tries to buy for a home that is already covered.
  {
    const { ctx, page } = await newPage(browser, "desktop");
    let login = await api("POST", "/api/auth/login", { email: "customer01@example.test", password: "preview-customer-1" });
    // test_redesign_e2e resets this password mid-run; a preview that ran it has the new one.
    if (!login.body.token) login = await api("POST", "/api/auth/login", { email: "customer01@example.test", password: "preview-customer-2" });
    const token = login.body.token;
    const me = await api("GET", "/api/auth/me", undefined, token);
    const covered = (me.body.user?.addresses || me.body.addresses || []).find((a) => a.hasActiveSubscription);
    if (!covered) {
      check("existing member: a covered home exists in the preview data", false, "no covered home");
    } else {
      await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
      await page.evaluate((t) => localStorage.setItem("token", t), token);
      await page.goto(`${BASE}/join?plan=basic&cycle=monthly`, { waitUntil: "networkidle" });
      await page.locator(".bk-time[aria-pressed='true']").waitFor({ timeout: 20000 });
      await page.locator('[data-action="join-visit-continue"]').click();
      await page.locator('[data-join-step="details"]').waitFor();
      await page.locator(`input[name="jn-home"]`).first().waitFor();
      const radios = page.locator('input[name="jn-home"]');
      const labels = await page.locator(".jn-homes label").allInnerTexts();
      const idx = labels.findIndex((t) => t.includes(covered.line1));
      await radios.nth(Math.max(0, idx)).check();
      await page.locator("textarea").fill("Replace a light fixture in the hallway");
      await page.locator('[data-action="join-details-continue"]').click();
      await page.locator('[data-join-step="review"]').waitFor({ timeout: 15000 });
      await page.locator('[data-action="join-pay"]').click();
      await page.locator("[data-join-banner]").waitFor({ timeout: 20000 });
      check("an already-covered home: no checkout, told to book from the account", /already has a membership/.test(await page.locator("[data-join-banner]").innerText()) && page.url().includes("/join"));
    }
    await ctx.close();
  }
  // The owner's report: the API and the Admin panel.
  {
    const owner = await api("POST", "/api/auth/login", { email: "owner@preview.test", password: "preview-owner-1" });
    const rep = await api("GET", "/api/admin/overview/membership-funnel?days=7", undefined, owner.body.token);
    // Complete New York days only: today's (test) activity is not in the window; test exclusion itself is proven by BackEnd test_membership_funnel.
    check("the 7-day report answers: complete days, definitions, no test purchase counted", rep.status === 200 && rep.body.window?.days === 7 && rep.body.totals?.newPaid === 0 && Boolean(rep.body.definitions?.newPaid) && Array.isArray(rep.body.cohort), JSON.stringify(rep.body.window || rep.body).slice(0, 200));
    const rep14 = await api("GET", "/api/admin/overview/membership-funnel?days=14", undefined, owner.body.token);
    check("the 14-day report answers", rep14.status === 200 && rep14.body.window?.days === 14);
    const anon = await api("GET", "/api/admin/overview/membership-funnel?days=7");
    check("the report needs a signed-in owner or Overview permission", anon.status === 401);
    const { ctx, page } = await newPage(browser, "desktop");
    await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
    await page.evaluate((t) => localStorage.setItem("token", t), owner.body.token);
    await page.goto(`${BASE}/admin/overview`, { waitUntil: "networkidle" });
    await page.locator("[data-membership-funnel] [data-funnel-total='newPaid']").waitFor({ timeout: 30000 });
    await page.locator("[data-membership-funnel]").scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(SHOTS, "admin-membership-funnel.png") });
    await page.locator("[data-funnel-days='14']").click();
    await page.waitForTimeout(1500);
    check("Admin Overview shows the Membership funnel with a 7 / 14 day switch", /Last 14 days/.test(await page.locator("[data-membership-funnel]").innerText()) && (await page.locator("[data-funnel-cohort]").count()) === 1);
    await ctx.close();
  }
  // Old links.
  const head = async (p) => {
    const r = await fetch(`${BASE}${p}`, { redirect: "manual" });
    return { status: r.status, location: r.headers.get("location") || "" };
  };
  const s1 = await head("/start?utm_source=ig&utm_medium=paid");
  check("/start goes to the homepage, campaign tags kept", [307, 308].includes(s1.status) && /\/\?utm_source=ig&utm_medium=paid$/.test(s1.location), JSON.stringify(s1));
  const s2 = await head("/start?canceled=1&booking_id=6b05e6496df11f0b4a28936a");
  check("a canceled One-Time checkout from the old welcome flow goes to Book a Handyman", /\/book\/handyman\?canceled=1&booking_id=6b05e6496df11f0b4a28936a$/.test(s2.location), JSON.stringify(s2));
  const s3 = await head("/start?canceled=membership");
  check("a canceled membership checkout from the old welcome flow goes to the plan comparison", /\/membership\/plans\?canceled=membership$/.test(s3.location), JSON.stringify(s3));
  const l = await head("/landing?utm_source=fb");
  check("/landing still goes to the homepage with its tags", [307, 308].includes(l.status) && /\/\?utm_source=fb/.test(l.location), JSON.stringify(l));
  const r = await head("/r/ABC123");
  check("a referral link still reaches the homepage with its code", /source=referral&ref=ABC123/.test(r.location), JSON.stringify(r));
  const plans = await fetch(`${BASE}/membership/plans`);
  const plansHtml = await plans.text();
  check("/membership/plans works and is its own canonical page again (2026-12)", plans.status === 200 && /rel="canonical" href="https:\/\/www\.profixter\.com\/membership\/plans"/.test(plansHtml));
  const free = await head("/book/free?source=event");
  check("/book/free (Free Visit retired) redirects to Book a Handyman", free.status >= 300 && free.status < 400 && /\/book\/handyman$/.test(free.location), JSON.stringify(free));
  const join = await (await fetch(`${BASE}/join`)).text();
  check("/join is not indexed", /<meta name="robots" content="noindex, follow"/.test(join));
  const sitemap = await (await fetch(`${BASE}/sitemap.xml`)).text();
  check("the sitemap lists the homepage and /membership/plans", /<loc>https:\/\/www\.profixter\.com<\/loc>|<loc>https:\/\/www\.profixter\.com\/<\/loc>/.test(sitemap) && /membership\/plans</.test(sitemap));
  const home = await (await fetch(`${BASE}/`)).text();
  check("homepage title, description and FAQ markup", /<title>Long Island Handyman: Book Online or Join a Membership \| Profixter<\/title>/.test(home) && /name="description" content="Book a local handyman online 24\/7 in Nassau and Suffolk/.test(home) && /"@type":"FAQPage"/.test(home));
}

(async () => {
  const mongo = new MongoClient(MONGO, { directConnection: true });
  await mongo.connect();
  const db = mongo.db();
  const browser = await chromium.launch();
  try {
    const stamp = String(Date.now()).slice(-3);
    await runPurchase(browser, db, "phone", `631555${String(700 + Number(stamp) % 100).padStart(4, "0")}`);
    await runPurchase(browser, db, "desktop", `631555${String(800 + Number(stamp) % 100).padStart(4, "0")}`);
    await runRecovery(browser, db);
  } catch (error) {
    check("the run finished", false, error.stack?.split("\n").slice(0, 4).join(" | "));
  } finally {
    await browser.close();
    await mongo.close();
  }
  check("network jail: no request went to a host outside the local stack", outside.size === 0, [...outside].join(", "));
  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
  process.exit(failed.length ? 1 : 0);
})();
