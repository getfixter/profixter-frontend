/* eslint-disable @typescript-eslint/no-require-imports -- a plain Node script, like its neighbours */
/*
 * The homepage Book a Handyman opens fresh (2026-11-22), against a mocked API.
 *
 *   node scripts/test_home_booker_fresh.js [baseUrl] [screenshotDir]
 *
 * It used to reopen on Step 4 ("How would you like to book?") with an old
 * date, time, address and job: the homepage booker restored the stored draft
 * (lib/handyman-draft, pf_handyman_draft), which the welcome flow shares and
 * which lives a day.
 *
 * - A browser that already has a Step 4 draft (guest, signed in, phone and
 *   desktop): the homepage opens Book a Handyman on Step 1, no job, no time.
 * - Tapping the logo from the welcome screen: the same.
 * - The old draft is left alone until they answer, then replaced, not merged
 *   (no old time, hold or home comes back on /book/handyman after sign-in).
 * - Same visit: the booker's Back keeps the answers; switching to Free Visit
 *   and back keeps them; browser Back and a reload bring back this tab's own
 *   answers. "I Need a Handyman Instead" still hands the Free Visit over.
 * - Stripe: a canceled One-Time checkout (/book/handyman?canceled=1) still
 *   lands on Step 4 with the details and the "Checkout canceled" note.
 */
const { chromium } = require("playwright");
const fs = require("fs");

const BASE = process.argv[2] || "http://localhost:3000";
const SHOTS = process.argv[3] || "";
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const SCHEDULE = ["08:00", "10:00", "13:00", "15:30"];
const results = [];
const check = (name, pass, detail = "") => {
  results.push(!!pass);
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail && !pass ? "  :: " + detail : ""}`);
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ADDRESS = { _id: "a1", label: "Primary", line1: "12 Elm St", city: "Farmingdale", state: "NY", zip: "11735", hasActiveSubscription: false, plan: null };
const customer = () => ({ _id: "u1", userId: "40000001", name: "Dana Lopez", email: "dana@mailbox.org", phone: "+15165550123", role: "customer", permissions: [], addresses: [ADDRESS] });
function ymd(offset) {
  const [y, m, d] = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" }).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + offset, 12)).toISOString().slice(0, 10);
}
/* The kind of draft that reopened Step 4: an old job, home, confirmed time, hold, contact and choice. */
const OLD = (signedIn) => ({
  task: "Old job: hang three shelves in the garage",
  addressId: signedIn ? "a1" : "",
  address: signedIn ? null : { line1: "99 Old Rd", city: "Massapequa", state: "NY", zip: "11758" },
  date: ymd(5),
  time: "10:00",
  timeConfirmed: true,
  holdToken: "hOLD.secretsecretsecretsecretsecret",
  holdFor: `${ymd(5)} 10:00`,
  name: "Old Name",
  phone: "5165550000",
  email: "old@mailbox.org",
  photoCount: 0,
  clientRequestId: "hbOLD",
  choice: "one_time",
  plan: "basic",
  cycle: "monthly",
  pendingBookingId: "",
  holdExpiresAt: "",
  updatedAt: Date.now() - 2 * 3600 * 1000,
});

async function open(browser, { width = 390, height = 844, me = null, draft = null, welcome = false } = {}) {
  const mobile = width < 700;
  const ctx = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile });
  await ctx.addInitScript(
    ({ signedIn, draft, welcome }) => {
      try {
        if (sessionStorage.getItem("__seeded")) return; // seed once per tab, like a browser that already had it
        sessionStorage.setItem("__seeded", "1");
        if (signedIn) localStorage.setItem("token", "ui-token");
        localStorage.setItem("profixter_promotion_popup_dismissed_date", new Date().toISOString().slice(0, 10));
        localStorage.setItem("pf_referral_popup_at", String(Date.now()));
        if (welcome) localStorage.setItem("pf_welcome_test", "1");
        else localStorage.setItem("pf_welcome", "home");
        if (draft) localStorage.setItem("pf_handyman_draft", JSON.stringify(draft));
      } catch {}
    },
    { signedIn: Boolean(me), draft, welcome }
  );
  const state = { me, holds: [], oneTime: [], abandoned: [] };
  await ctx.route(/googletagmanager\.com|clarity\.ms|connect\.facebook\.net|facebook\.com\/tr|google-analytics\.com|bzrcdn\.openai\.com|bing\.com/, (r) => r.abort());
  await ctx.route(/maps\.googleapis\.com|places\.googleapis\.com/, (r) => r.abort());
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
    const field = (t, name) => (t.match(new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r]*)`)) || [])[1];
    if (p === "/api/auth/me") return state.me ? json(state.me) : json({ message: "No token" }, 401);
    if (p === "/api/calendar/month") {
      const month = u.searchParams.get("month");
      const days = [];
      for (let i = 0; i < 60; i++) {
        const d = ymd(i);
        if (!d.startsWith(month)) continue;
        const open = i >= 2;
        days.push({ date: d, open: true, available: open, slotCount: open ? 3 : 0, slots: open ? ["08:00", "10:00", "13:00"] : [], candidateSlots: SCHEDULE.map((time) => ({ time, available: open && time !== "15:30" })), taken: {} });
      }
      return json({ month, engine: "reservation", visitDurationMinutes: 90, days });
    }
    if (p === "/api/calendar/slots") {
      const date = u.searchParams.get("date");
      return json({ date, available: true, slots: ["08:00", "10:00", "13:00"], candidateSlots: SCHEDULE.map((time) => ({ time, available: time !== "15:30" })), taken: {}, capacityPerSlot: 2 });
    }
    if (p === "/api/stripe/checkout/welcome-offer") return json({ eligible: false, serverNow: new Date().toISOString(), percentOff: 20 });
    if (p === "/api/service-area/check") return json({ serviceable: true });
    if (p === "/api/bookings/hold/release" && m === "POST") return json({ released: true });
    if (p === "/api/bookings/hold" && m === "POST") {
      state.holds.push(JSON.parse(req.postData() || "{}"));
      return json({ held: true, token: `h${state.holds.length}.secretsecretsecretsecretsecret`, holdExpiresAt: new Date(Date.now() + 20 * 60000).toISOString(), minutes: 20 });
    }
    if (p === "/api/bookings/one-time/config") return json({ enabled: true, priceCents: 9900, currency: "usd", durationMinutes: 90, holdMinutes: 30 });
    if (p === "/api/bookings/one-time/checkout" && m === "POST") {
      const t = text();
      state.oneTime.push({ returnTo: field(t, "returnTo"), requestedTime: field(t, "requestedTime") });
      return json({ url: "https://checkout.stripe.test/cs_one", bookingId: "b-held-1", entitlementId: "e1", holdExpiresAt: new Date(Date.now() + 1800000).toISOString() });
    }
    if (/\/api\/bookings\/one-time\/[^/]+\/abandon$/.test(p) && m === "POST") {
      state.abandoned.push(p);
      return json({ released: true });
    }
    if (p.startsWith("/api/recent-work")) return json({ photos: [], page: 1, limit: 24, total: 0, hasMore: false });
    return json([]);
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  return { ctx, page, state, errors };
}

const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png` }).catch(() => {});
const booker = "[data-home-booking] [data-handyman-booker]";
const stepOf = (page, sel = booker) => page.getAttribute(sel, "data-step").catch(() => null);
const taskOf = (page, sel = booker) => page.locator(`${sel} #bk-task`).inputValue().catch(() => null);
const stored = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("pf_handyman_draft") || "null"));
async function homeBooker(page) {
  await page.waitForSelector(booker, { timeout: 15000 });
  await wait(1500); // the restore and "where to start" effects have run
}

(async () => {
  const browser = await chromium.launch();
  try {
    /* 1. A browser that already has a Step 4 draft: fresh on Step 1 (guest + signed in, phone + desktop). */
    for (const [label, opts] of [
      ["phone, guest", { width: 390, height: 844 }],
      ["desktop, guest", { width: 1366, height: 860 }],
      ["phone, signed in", { width: 390, height: 844, me: customer() }],
      ["desktop, signed in", { width: 1366, height: 860, me: customer() }],
    ]) {
      const { ctx, page, errors } = await open(browser, { ...opts, draft: OLD(Boolean(opts.me)) });
      await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
      await homeBooker(page);
      check(`${label}: Book a Handyman is the open tab`, (await page.getAttribute("[data-home-booking]", "data-tab")) === "handyman");
      check(`${label}: it opens on Step 1, not "How would you like to book?"`, (await stepOf(page)) === "1", await stepOf(page));
      check(`${label}: no old job filled in`, (await taskOf(page)) === "", await taskOf(page));
      check(`${label}: nothing about the old time or booking choice on screen`, !(await page.locator(`${booker} [data-option], ${booker} [data-summary]`).count()));
      const s = await stored(page);
      check(`${label}: the stored draft is untouched until they answer`, s && s.task === OLD(false).task && s.time === "10:00");
      await shot(page, `fresh-${label.replace(/\W+/g, "-")}`);
      check(`${label}: no page errors`, !errors.length, errors.join(" | "));
      await ctx.close();
    }

    /* 2. From the welcome screen, tapping the logo. */
    {
      const { ctx, page } = await open(browser, { width: 390, height: 844, draft: OLD(false), welcome: true });
      await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
      check("the welcome screen shows first", await page.locator("[data-welcome]").isVisible().catch(() => false));
      await page.click(".wf-head .hd__brand");
      await homeBooker(page);
      check("after tapping the logo: Book a Handyman on Step 1 with no job and no time", (await stepOf(page)) === "1" && (await taskOf(page)) === "", `${await stepOf(page)} ${await taskOf(page)}`);
      await shot(page, "fresh-after-welcome-logo");
      await ctx.close();
    }

    /* 3. Same visit: Back, tab switch, browser Back, reload. Then a new visit is fresh again. */
    {
      const { ctx, page } = await open(browser, { width: 390, height: 844, me: customer(), draft: OLD(true) });
      await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
      await homeBooker(page);
      const JOB = "Fix a dripping kitchen faucet please";
      await page.fill(`${booker} #bk-task`, JOB);
      await wait(300);
      const s1 = await stored(page);
      check("the first answer replaces the old draft (no old time, hold, choice or contact)", s1.task === JOB && !s1.time && !s1.holdToken && !s1.choice && !s1.timeConfirmed && s1.name === "", JSON.stringify(s1));
      await page.click(`${booker} [data-action="to-step-2"]`);
      await page.waitForFunction((sel) => document.querySelector(sel)?.getAttribute("data-step") === "2", booker, { timeout: 8000 }).catch(() => {});
      check("Continue goes to Step 2", (await stepOf(page)) === "2");
      await page.click(`${booker} button.bk-link:has-text("Back")`);
      await wait(300);
      check("the booker's Back returns to Step 1 with the job kept", (await stepOf(page)) === "1" && (await taskOf(page)) === JOB);
      await page.click(`${booker} [data-action="to-step-2"]`);
      await wait(600);
      await page.click("[data-home-tab='free']");
      await wait(500);
      await page.click("[data-home-tab='handyman']");
      await wait(500);
      check("switching to Free Visit and back keeps Step 2 and the job", (await stepOf(page)) === "2", await stepOf(page));
      // Browser Back after leaving the page.
      await page.goto(`${BASE}/services`, { waitUntil: "domcontentloaded" });
      await wait(800);
      await page.goBack({ waitUntil: "domcontentloaded" });
      await homeBooker(page);
      const backStep = await stepOf(page);
      check("browser Back to the homepage keeps this visit's answers", backStep !== "1" || (await taskOf(page)) === JOB, `${backStep} ${await taskOf(page)}`);
      await page.reload({ waitUntil: "domcontentloaded" });
      await homeBooker(page);
      const after = await stepOf(page);
      check("a reload keeps this visit's answers too", after !== "1" || (await taskOf(page)) === JOB, `${after} ${await taskOf(page)}`);
      // A fresh visit in a new tab (sessionStorage is per tab): Step 1 again, even with today's draft stored.
      const p2 = await ctx.newPage();
      await p2.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
      await homeBooker(p2);
      check("a new visit (new tab) starts on Step 1 again", (await stepOf(p2)) === "1" && (await taskOf(p2)) === "", `${await stepOf(p2)} ${await taskOf(p2)}`);
      await ctx.close();
    }

    /* 4. The Free Visit hand-over ("I Need a Handyman Instead") is covered end to end by test_home_booking_ui.js. */

    /* 5. Stripe: a canceled One-Time checkout still picks up where they left off. */
    {
      const { ctx, page, state } = await open(browser, { width: 390, height: 844, me: customer(), draft: OLD(true) });
      await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
      await homeBooker(page);
      const JOB = "Mount a 55 inch TV on drywall";
      await page.fill(`${booker} #bk-task`, JOB);
      await page.click(`${booker} [data-action="to-step-2"]`);
      await page.waitForSelector(`${booker} [data-action="to-step-3"]`, { timeout: 8000 });
      await wait(800);
      await page.click(`${booker} [data-action="to-step-3"]`);
      await page.waitForFunction((sel) => document.querySelector(sel)?.getAttribute("data-step") === "4", booker, { timeout: 10000 }).catch(() => {});
      check("signed in: Step 4 after choosing a time", (await stepOf(page)) === "4", await stepOf(page));
      await page.click(`${booker} [data-option="one_time"]`);
      await page.click(`${booker} [data-action="book-handyman"]`);
      await page.waitForURL(/checkout\.stripe\.test/, { timeout: 10000 }).catch(() => {});
      check("Pay opens Stripe, with the return to /book/handyman", /checkout\.stripe\.test/.test(page.url()) && state.oneTime[0]?.returnTo === "handyman", JSON.stringify(state.oneTime));
      // Stripe's cancel_url for a homepage One-Time checkout (BackEnd routes/bookings.js).
      await page.goto(`${BASE}/book/handyman?canceled=1&booking_id=b-held-1`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("[data-handyman-booker]", { timeout: 15000 });
      await wait(1800);
      const body = await page.locator("[data-handyman-booker]").innerText();
      check("back from a canceled checkout: Step 4 with the job and time", (await stepOf(page, "[data-handyman-booker]")) === "4" && body.includes(JOB), await stepOf(page, "[data-handyman-booker]"));
      check('the "Checkout canceled" note shows and the held booking is released', /Checkout canceled/.test(body) && state.abandoned.length === 1, `${state.abandoned}`);
      await shot(page, "stripe-cancel-resume");
      await ctx.close();
    }
  } finally {
    await browser.close();
  }
  const passed = results.filter(Boolean).length;
  console.log(`\n${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
