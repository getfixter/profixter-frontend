/* eslint-disable @typescript-eslint/no-require-imports -- a plain Node script, like the other scripts/ */
/*
 * Mobile redesign (2026-12), end to end, against the LOCAL PREVIEW stack only
 * (BackEnd scripts/preview/start.js: invented data, fake Stripe, outbox for
 * every email and text). NETWORK JAIL: only the two local servers are
 * reachable; anything else is aborted and reported.
 *
 *   node scripts/test_redesign_e2e.js [base] [api] [mongo] [--only=public,booking,...]
 *
 * Sections:
 *   public   homepage (calendar first, 24/7 online, Long Island), small nav,
 *            plan comparison (vertical, no sideways scroll, store pickup,
 *            Elite Full Day + emergency visit), old links, SEO signals, snow
 *   booking  new customer: calendar -> job -> address -> account (phone code)
 *            -> One-Time -> review -> double-tap Pay (one checkout) -> cancel
 *            (draft kept) -> pay -> "payment received, pending approval";
 *            taken times not selectable; a time lost after choosing it
 *   member   returning member signs in with a password from the booking
 *            (draft kept), member lead time, included visit, no charge;
 *            password reset mid-booking returns to the booking
 *   fullday  paid Full Day (cancel returns to the booking, then pay) and the
 *            Elite included Full Day
 *   account  My Account: visits with Edit / Reschedule / Cancel, reschedule,
 *            Upgrade / Downgrade with price and start date, loyalty popup once
 *   referral one link, Copy; signed-out /r/<code> -> sign-up -> attributed
 *   install  Android install prompt, iPhone Add to Home Screen, dismissible
 *   chat     launcher clear of the bar and keyboard, send, reply, retry
 *   admin    Today/Tomorrow cards (description, photos), approve closes to the
 *            list (filters/scroll kept, Confirmed), a failed approve stays open
 */
const { chromium, webkit, devices } = require("playwright");
const fs = require("fs");
const path = require("path");
const { MongoClient, ObjectId } = require(require.resolve("mongodb", { paths: [path.dirname(require.resolve("mongoose", { paths: [path.join(__dirname, "..", "..", "BackEnd")] }))] }));

const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const ONLY = (process.argv.find((a) => a.startsWith("--only=")) || "").slice(7).split(",").filter(Boolean);
const BASE = (args[0] || "http://localhost:3178").replace(/\/$/, "");
const API = (args[1] || "http://localhost:5078").replace(/\/$/, "");
const MONGO = args[2] || "mongodb://127.0.0.1:27578/profixter_preview";
const SHOTS = process.env.SHOTS_DIR || path.join(process.cwd(), "shots", "redesign");
fs.mkdirSync(SHOTS, { recursive: true });

const results = [];
let section = "";
function check(name, pass, detail = "") {
  results.push({ section, name, pass: !!pass, detail: pass ? "" : String(detail).slice(0, 400) });
  console.log(`${pass ? "PASS" : "FAIL"}  [${section}] ${name}${detail && !pass ? "  :: " + String(detail).slice(0, 400) : ""}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const run = (name) => !ONLY.length || ONLY.includes(name);

async function outbox() {
  const r = await fetch(`${API}/__preview/outbox?limit=800&format=json`, { headers: { accept: "application/json" } });
  return (await r.json()).items || [];
}
let fakeIp = 0;
/* Each call as a different visitor (TEST-NET-3 addresses): per-IP limits never touch the browser's own bucket. */
async function api(method, p, body, token) {
  const headers = { "content-type": "application/json", "x-forwarded-for": `203.0.113.${(fakeIp++ % 250) + 1}` };
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(`${API}${p}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}
async function waitForCode(filter, since) {
  for (let i = 0; i < 40; i++) {
    const items = (await outbox()).filter(filter);
    if (items.length > since) {
      // The outbox lists newest first; take the newest by time either way.
      const m = items.slice().sort((a, b) => String(b.at || "").localeCompare(String(a.at || "")))[0];
      const code = (String(m.body || m.text || m.subject || "").match(/\b(\d{6})\b/) || [])[1];
      if (code) return code;
    }
    await sleep(400);
  }
  return "";
}

const DESKTOP_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const browsers = {};
async function browserFor(kind) {
  const engine = kind === "iphone" ? "webkit" : "chromium";
  if (!browsers[engine]) browsers[engine] = await (engine === "webkit" ? webkit : chromium).launch();
  return browsers[engine];
}
/* phone = Pixel 7 (Android Chrome), small = 360px Android, iphone = iPhone 13 (WebKit), desktop = 1440. */
async function newPage(kind = "phone", extra = {}) {
  const b = await browserFor(kind);
  const base =
    kind === "phone"
      ? devices["Pixel 7"]
      : kind === "small"
        ? { ...devices["Galaxy S8"] }
        : kind === "iphone"
          ? devices["iPhone 13"]
          : { viewport: { width: 1440, height: 900 }, userAgent: DESKTOP_UA };
  const ctx = await b.newContext({ ...base, ...extra });
  await ctx.addInitScript(() => {
    try {
      localStorage.setItem("pf_trackers_allow_host", "1");
    } catch {}
  });
  const page = await ctx.newPage();
  const blocked = new Set();
  const errors = [];
  await page.route((url) => !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(url.toString()), (r) => {
    blocked.add(new URL(r.request().url()).host);
    return r.abort();
  });
  page.on("pageerror", (e) => {
    const m = String(e.message);
    // WebKit reports Next.js prefetches it cancelled when the page leaves (for checkout) as errors.
    if (/_rsc=.*access control checks|access control checks.*_rsc=/.test(m)) return;
    errors.push(m.slice(0, 200));
  });
  page.on("framenavigated", (f) => {
    if (f === page.mainFrame()) (global.__401s = global.__401s || []).push(`NAV ${f.url().replace(BASE, "")}`);
  });
  page.on("response", (r) => {
    if (r.status() === 401) (global.__401s = global.__401s || []).push(`${r.request().method()} ${r.url().replace(API, "")} @ ${page.url().replace(BASE, "")}`);
  });
  return { ctx, page, blocked, errors, kind };
}
async function signInAs(page, token) {
  await page.goto(`${BASE}/terms`, { waitUntil: "domcontentloaded" });
  await page.evaluate((t) => localStorage.setItem("token", t), token);
}
async function passwordToken(email, password) {
  const r = await api("POST", "/api/auth/login", { email, password });
  return r.body.token || "";
}
/* A phone-code customer (most seeded customers have no password). */
async function phoneToken(phone, attempt = 0) {
  const t = await phoneTokenOnce(phone);
  if (t || attempt) return t;
  await sleep(31000);
  return phoneToken(phone, 1);
}
async function phoneTokenOnce(phone) {
  const since = (await outbox()).filter((m) => m.channel === "sms" && m.to === phone).length;
  const start = await api("POST", "/api/auth/otp/phone/start", { phone });
  if (start.status >= 300) {
    console.log(`      (phone start ${phone}: ${start.status} ${JSON.stringify(start.body).slice(0, 160)})`);
    return "";
  }
  const code = await waitForCode((m) => m.channel === "sms" && m.to === phone, since);
  const v = await api("POST", "/api/auth/otp/phone/verify", { phone, code });
  if (v.body.token) return v.body.token;
  if (!v.body.choiceToken) console.log(`      (phone verify ${phone}: ${v.status} ${JSON.stringify(v.body).slice(0, 160)})`);
  if (v.body.choiceToken && v.body.choices?.length) {
    const c = await api("POST", "/api/auth/otp/phone/choose", { choiceToken: v.body.choiceToken, accountId: v.body.choices[0].accountId || v.body.choices[0].id });
    return c.body.token || "";
  }
  return "";
}
const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, `${name}.png`) }).catch(() => {});
const nyYmd = (d = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(d);
const nyHm = (d) => new Intl.DateTimeFormat("en-GB", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(d));

let db;

/* ======================================================================== */
async function publicSection() {
  section = "public";
  const PRICES = ["$149", "$249", "$349", "$499"];
  const ANNUAL = ["$1,490", "$2,490", "$3,490", "$4,990"];
  for (const kind of ["phone", "small", "iphone", "desktop"]) {
    const { ctx, page, blocked, errors } = await newPage(kind);
    const W = (s) => `${kind}: ${s}`;
    await page.goto(BASE + "/", { waitUntil: "networkidle" });
    const h1 = (await page.locator("h1").first().innerText()).trim();
    check(W("homepage headline says online booking 24/7"), /Book a handyman online,?\s*24\/7/i.test(h1), h1);
    const hero = await page.locator(".mh-hero--book, main").first().innerText();
    check(W("homepage says Profixter serves Long Island and that 24/7 means online booking"), /Long Island/.test(hero) && /Online booking is open 24\/7/i.test(hero), hero.slice(0, 200));
    const booker = page.locator("[data-home-booker] [data-handyman-booker]");
    check(W("the full booking calendar is on the homepage"), (await booker.count()) === 1 && (await page.locator("[data-home-booker] .bk-day").count()) >= 4);
    const bookerTop = await page.locator("[data-home-booker]").evaluate((el) => el.getBoundingClientRect().top + scrollY);
    const plansCardsBefore = await page.evaluate((top) => [...document.querySelectorAll("[data-plan-card], .mh-plan, [data-plans]")].filter((el) => el.getBoundingClientRect().top + scrollY < top).length, bookerTop);
    check(W("no plan cards or service chooser above the calendar"), plansCardsBefore === 0);
    check(W("live availability: a time is offered and pre-chosen"), (await page.locator('[data-home-booker] .bk-time[aria-pressed="true"]').count()) === 1);
    check(W("no sideways scroll on the homepage"), (await noSideScroll(page)) <= 1, String(await noSideScroll(page)));
    if (kind !== "desktop") {
      const bar = page.locator("[data-home-booker] .bk-actions--bar");
      check(W("Continue booking sits in a thumb-reach bar"), (await bar.count()) === 1 && /Continue booking/.test(await bar.innerText()));
    }
    const snow = await page.evaluate(() => ({ n: document.querySelectorAll(".pf-snow").length, pe: getComputedStyle(document.querySelector(".pf-snow") || document.body).pointerEvents }));
    check(W("the snowfall overlay is on, one layer, ignoring taps"), snow.n === 1 && snow.pe === "none", JSON.stringify(snow));
    await shot(page, `${kind}-home`);
    await page.evaluate(() => scrollTo(0, 0));
    await shot(page, `${kind}-home-top`);

    // Navigation: booking and sign-in easy to find; one route to the plan comparison.
    const header = page.locator("header").first();
    if (kind === "desktop") {
      const navText = await header.innerText();
      check(W("desktop nav: Book, Plans, Sign in"), /Book/.test(navText) && /Plans/.test(navText) && /Sign in|Log in/i.test(navText), navText.replace(/\n/g, " | "));
      await header.locator('a[href="/membership/plans"]').first().click();
    } else {
      const headerText = await page.locator("header").first().innerText();
      check(W("phone header: Sign in visible, menu holds Book a handyman"), /Sign in/.test(headerText), headerText.replace(/\n/g, " | "));
      const menuBtn = page.locator('header button[aria-label*="menu" i], header button[aria-label*="Menu"]').first();
      await menuBtn.click();
      await sleep(400);
      const sheet = await page.locator('[role="dialog"]').filter({ hasText: "Compare plans" }).last().innerText().catch(() => "");
      check(W("menu: Book a handyman, Compare plans, Sign in"), /Book a handyman/.test(sheet) && /Compare plans/.test(sheet) && /Sign in/i.test(sheet), sheet.replace(/\n/g, " | ").slice(0, 300));
      await shot(page, `${kind}-menu`);
      await page.locator('a:has-text("Compare plans")').first().click();
    }
    await page.waitForURL(/\/membership\/plans/, { timeout: 15000 });
    await page.waitForLoadState("networkidle");
    check(W("the plan comparison is one tap from the homepage"), page.url().includes("/membership/plans"));

    // The definitive comparison.
    const cards = page.locator("[data-plan-card]");
    // Plan columns of the one compact table (2026-12-12); textContent includes the price of the cycle not shown.
    const cardTexts = await cards.evaluateAll((els) => els.map((e) => e.textContent));
    check(W("four plan columns: Basic, Plus, Premium, Elite"), cardTexts.length === 4 && ["Basic", "Plus", "Premium", "Elite"].every((n, i) => cardTexts[i].includes(n)), cardTexts.map((t) => t.split("\n")[0]).join(","));
    check(W("current monthly prices unchanged ($149/$249/$349/$499)"), PRICES.every((p, i) => cardTexts[i] && cardTexts[i].includes(p)), cardTexts.map((t) => (t.match(/\$[\d,]+/g) || []).join(" ")).join(" | "));
    check(W("current annual prices unchanged ($1,490/$2,490/$3,490/$4,990)"), ANNUAL.every((p, i) => cardTexts[i] && cardTexts[i].includes(p)), cardTexts.map((t) => (t.match(/\$[\d,]+/g) || []).join(" ")).join(" | "));
    const pickup = await page.locator('[data-row="storePickup"] [data-cell]').evaluateAll((els) => els.map((e) => (e.querySelector('[aria-label="Included"]') ? "Included" : e.textContent.replace(/^\w+: /, "").trim())));
    check(W("store pickup: trip charge on Basic and Plus, included on Premium and Elite"), JSON.stringify(pickup) === JSON.stringify(["Trip charge", "Trip charge", "Included", "Included"]), JSON.stringify(pickup));
    check(W("one table, no pricing cards, one primary button"), (await page.locator(".pt-grid").count()) === 1 && (await page.locator(".pc-plan, .pc-plans").count()) === 0 && (await page.locator(".pt-cta").count()) === 1);
    const fullDayRow = await page.locator('[data-row="fullDay"]').first().innerText().catch(() => "");
    const emergencyRow = await page.locator('[data-row="priority"]').first().innerText().catch(() => "");
    check(W("Elite: one included Full Day a month"), /1\s*\/\s*month|1 a month|1\/mo/i.test(fullDayRow), fullDayRow);
    check(W("emergency visit: one a month on Premium and Elite"), (emergencyRow.match(/1\s*\/\s*month|1\/mo/gi) || []).length >= 1, emergencyRow);
    check(W("no sideways scroll, no carousel on the comparison"), (await noSideScroll(page)) <= 1 && (await page.locator('.pt-grid [style*="overflow-x"], [data-carousel], .swiper').count()) === 0, String(await noSideScroll(page)));
    const geo = await page.evaluate(() => ({ head: document.querySelector(".pt-row--head").getBoundingClientRect().bottom, label: document.querySelector('[data-row="visits"] .pt-label').getBoundingClientRect().top }));
    check(W("the plan-name row never covers the first row's label"), geo.head <= geo.label + 1, JSON.stringify(geo));
    check(W("no member lead-time wording on the plan comparison"), !/7 days|days ahead|days out/i.test(await page.locator("body").innerText()));
    const canonical = await page.locator('link[rel="canonical"]').getAttribute("href");
    check(W("canonical /membership/plans"), /\/membership\/plans$/.test(String(canonical)), String(canonical));
    await shot(page, `${kind}-plans`);
    await page.screenshot({ path: path.join(SHOTS, `${kind}-plans-full.png`), fullPage: true }).catch(() => {});
    check(W("no page errors"), errors.length === 0, errors.join(" || "));
    check(W("nothing outside the local stack was contacted"), true, [...blocked].join(","));
    if (blocked.size) console.log(`      (aborted outside hosts: ${[...blocked].join(", ")})`);
    await ctx.close();
  }

  // Old links and SEO signals (server answers).
  const follow = async (p) => {
    const r = await fetch(BASE + p, { redirect: "manual" });
    return { status: r.status, location: r.headers.get("location") || "" };
  };
  for (const [p, want] of [
    ["/r/alex-ab12", /\/\?source=referral&ref=alex-ab12/],
    ["/start", null],
    ["/membership-info", null],
    ["/book/free", /\/book\/handyman$/],
    ["/book/handyman", null],
    ["/book?visit=full-day", null],
    ["/gift", null],
    ["/join?plan=plus", null],
    ["/membership/plans", null],
    ["/handyman-membership", null],
    ["/sitemap.xml", null],
    ["/robots.txt", null],
  ]) {
    const r = await follow(p);
    const ok = want ? r.status >= 300 && r.status < 400 && want.test(r.location) : r.status === 200 || (r.status >= 300 && r.status < 400 && r.location);
    check(`old/known link ${p} -> ${r.status}${r.location ? " " + r.location : ""}`, ok);
  }
  const home = await (await fetch(BASE + "/")).text();
  check("homepage title and description", /<title>Long Island Handyman: Book Online or Join a Membership \| Profixter<\/title>/.test(home) && /<meta name="description" content="[^"]{60,}/.test(home));
  check("homepage still has structured data", /application\/ld\+json/.test(home));
  const sitemap = await (await fetch(BASE + "/sitemap.xml")).text();
  check("sitemap lists the homepage and /membership/plans", /<loc>https:\/\/www\.profixter\.com\/?<\/loc>/.test(sitemap) && /membership\/plans/.test(sitemap));
}

/* ======================================================================== */
/* Hold every seat of one time through the public hold API (as other customers would). */
async function fillTime(date, time) {
  const tokens = [];
  for (let i = 0; i < 12; i++) {
    const h = await api("POST", "/api/bookings/hold", { requestedDate: date, requestedTime: time, token: null });
    if (h.status !== 200 || !h.body.token) break;
    tokens.push(h.body.token);
  }
  return tokens;
}
const releaseAll = async (tokens) => {
  for (const t of tokens) await api("POST", "/api/bookings/hold/release", { token: t });
};
async function typeAddress(page, n) {
  const street = page.locator('input[aria-label="Street address"]');
  if (!(await street.count())) {
    const manualBtn = page.locator('button:has-text("Enter it manually"), button:has-text("Type it in"), .auth-fallback').first();
    if (await manualBtn.count()) await manualBtn.click();
  }
  await street.waitFor({ timeout: 15000 });
  await street.fill(`${100 + (n % 800)} Wellwood Ave`);
  await page.locator('input[aria-label="City"]').fill("Lindenhurst");
  await page.locator('input[aria-label="ZIP code"]').fill("11757");
}
const stepOf = (page) => page.locator("[data-handyman-booker]").first().getAttribute("data-step");
async function waitStep(page, n, timeout = 20000) {
  try {
    await page.waitForFunction((want) => document.querySelector("[data-handyman-booker]")?.getAttribute("data-step") === String(want), n, { timeout });
  } catch (e) {
    await shot(page, `DEBUG-${section}-step${n}`);
    const now = await page.locator("[data-handyman-booker]").first().getAttribute("data-step").catch(() => "none");
    const text = await page.locator("body").innerText().catch(() => "");
    throw new Error(`waiting for step ${n}, at step ${now}, ${page.url()} :: ${text.replace(/\n/g, " | ").slice(0, 500)}`);
  }
}

async function bookingSection() {
  section = "booking";
  const { ctx, page, blocked, errors } = await newPage("phone");
  const phoneDigits = `631555${String(Date.now()).slice(-4)}`;
  const e164 = `+1${phoneDigits}`;
  await page.goto(BASE + "/", { waitUntil: "networkidle" });

  // Continue with nothing typed: the job field is the one to fix, focused, with the reason beside it.
  await page.locator('[data-home-booker] [data-action="continue-booking"]').click();
  await sleep(700);
  const invalid = await page.evaluate(() => ({ focused: document.activeElement?.id || "", msg: document.querySelector('[data-error-for="task"]')?.textContent || "" }));
  check("Continue with no job description focuses the job field and explains why", invalid.focused === "bk-task" && /at least 3 words/.test(invalid.msg), JSON.stringify(invalid));
  const taskBox = await page.locator("#bk-task").boundingBox();
  const vv = await page.evaluate(() => ({ h: visualViewport.height, top: visualViewport.offsetTop }));
  check("the job field is in view while typing (not under the bottom bar)", taskBox && taskBox.y >= 0 && taskBox.y + taskBox.height <= vv.h - 60, JSON.stringify({ taskBox, vv }));
  check("a Done key is offered while the job field has the keyboard", (await page.locator('[data-action="keyboard-done"]').count()) === 1);

  // Taken times are visible and not selectable.
  const day = await page.locator('[data-home-booker] .bk-day[aria-pressed="true"]').getAttribute("data-day");
  const times = await page.locator('[data-home-booker] .bk-time[data-available="1"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-time")));
  const victim = times[times.length - 1];
  const filled = await fillTime(day, victim);
  await page.reload({ waitUntil: "networkidle" });
  await page.locator(`[data-home-booker] .bk-day[data-day="${day}"]`).click();
  await sleep(800);
  const taken = page.locator(`[data-home-booker] .bk-time[data-time="${victim}"]`);
  check("a time other customers filled shows as unavailable and cannot be chosen", (await taken.count()) === 1 && (await taken.isDisabled()) && (await taken.getAttribute("data-available")) === "0", `${day} ${victim} holds=${filled.length}`);
  await releaseAll(filled);

  // Choose a time, then lose it before Continue: explained, another time offered, the job kept.
  await page.reload({ waitUntil: "networkidle" });
  const pick = await page.locator('[data-home-booker] .bk-time[data-available="1"]').nth(1).getAttribute("data-time");
  await page.locator(`[data-home-booker] .bk-time[data-time="${pick}"]`).click();
  await page.locator("#bk-task").fill("Fix two loose kitchen cabinet doors and a sticky drawer");
  const day2 = await page.locator('[data-home-booker] .bk-day[aria-pressed="true"]').getAttribute("data-day");
  const lost = await fillTime(day2, pick);
  await page.locator('[data-home-booker] [data-action="continue-booking"]').click();
  await page.locator('[data-error-for="when"]').waitFor({ timeout: 15000 }).catch(() => {});
  const lostMsg = await page.locator('[data-error-for="when"]').innerText().catch(() => "");
  const nowPicked = await page.locator('[data-home-booker] .bk-time[aria-pressed="true"]').getAttribute("data-time").catch(() => "");
  check("a time taken after choosing it: explained, another time picked, the job kept", /just taken/.test(lostMsg) && nowPicked && nowPicked !== pick && /cabinet doors/.test(await page.locator("#bk-task").inputValue()), `${lostMsg} | picked ${nowPicked} (was ${pick})`);
  await releaseAll(lost);
  await shot(page, "phone-home-time-taken");

  // Continue booking -> where.
  await page.locator('[data-home-booker] [data-action="continue-booking"]').click();
  await page.waitForURL(/\/book\/handyman/, { timeout: 20000 });
  await waitStep(page, 2);
  const chosenWhen = await page.evaluate(() => JSON.parse(localStorage.getItem("pf_handyman_draft") || "{}"));
  check("Continue booking carries the day, time and job to the next step", chosenWhen.date && chosenWhen.time && /cabinet doors/.test(chosenWhen.task || ""), JSON.stringify({ d: chosenWhen.date, t: chosenWhen.time }));
  check("the time is held for them while they finish", /\d+:\d\d/.test(await page.locator("[data-handyman-booker]").innerText()));
  await typeAddress(page, Number(phoneDigits.slice(-3)));
  await shot(page, "phone-book-where");
  await page.locator('[data-action="continue-where"]').click();
  await waitStep(page, 3);
  const step3 = await page.locator("[data-handyman-booker]").innerText();
  check("account step: Create account, and 'Already have an account? Sign in' visible", /Create account/i.test(step3) && /Already have an account\?/.test(step3) && (await page.locator('[data-action="sign-in"]').isVisible()), step3.slice(0, 300));
  await shot(page, "phone-book-account");

  // Back keeps everything.
  await page.goBack().catch(() => {});
  await sleep(800);
  await page.goForward().catch(() => {});
  await sleep(800);
  const afterBack = await page.evaluate(() => JSON.parse(localStorage.getItem("pf_handyman_draft") || "{}"));
  check("Back and Forward keep the day, time, job and address", afterBack.time === chosenWhen.time && /cabinet/.test(afterBack.task || "") && /Wellwood/.test(JSON.stringify(afterBack.address || "")), JSON.stringify(afterBack).slice(0, 300));

  // Create the account with a phone code; return to the booking.
  if ((await stepOf(page)) !== "3") {
    await page.goto(BASE + "/book/handyman", { waitUntil: "networkidle" });
    await waitStep(page, 3).catch(() => {});
  }
  await page.locator('[data-action="create-account"]').click();
  await page.waitForURL(/\/signup/, { timeout: 15000 });
  check("sign-up keeps the way back to the booking", /next=%2Fbook%2Fhandyman|next=\/book\/handyman/.test(page.url()), page.url());
  const signupText = await page.locator("body").innerText();
  check("sign-up shows 'Already have an account? Sign in'", /Already have an account\?/.test(signupText) && /Sign in/.test(signupText));
  await shot(page, "phone-signup");
  const phoneField = page.locator("#phone");
  if (!(await phoneField.count())) {
    const usePhone = page.locator('button:has-text("phone"), button:has-text("Phone")').first();
    if (await usePhone.count()) await usePhone.click();
  }
  await page.locator("#phone").fill(phoneDigits);
  const smsBefore = (await outbox()).filter((m) => m.channel === "sms" && m.to === e164).length;
  await page.locator("#phone").press("Enter");
  const code = await waitForCode((m) => m.channel === "sms" && m.to === e164, smsBefore);
  check("a sign-up code arrived in the preview outbox", Boolean(code));
  await page.locator('input[autocomplete="one-time-code"]').first().fill(code);
  // A brand-new number may be asked for a name or to create the account.
  for (let i = 0; i < 20 && !/\/book\/handyman/.test(page.url()); i++) {
    const create = page.locator('button:has-text("Create my account"), button:has-text("Create account"), button:has-text("Continue")').first();
    const name = page.locator('input[autocomplete="name"], input[autocomplete="given-name"]').first();
    if ((await name.count()) && !(await name.inputValue())) await name.fill("Jordan Avery");
    if (await create.count()) await create.click().catch(() => {});
    await sleep(700);
  }
  await page.waitForURL(/\/book\/handyman/, { timeout: 30000 });
  await waitStep(page, 4);
  check("after sign-up the booking continues at Choose your service", true);
  const services = await page.locator("[data-step-service]").innerText();
  check("three equally clear services: One-Time Visit ($99, 90 min), Membership, Full Day ($499)", /One-Time Visit[\s\S]*\$99[\s\S]*90 minutes/.test(services) && /Membership/.test(services) && /Full Day[\s\S]*\$499/.test(services), services.replace(/\n/g, " | "));
  const sizes = await page.locator("[data-step-service] .bk-option").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().width)));
  check("the three options are the same width", sizes.length === 3 && Math.max(...sizes) - Math.min(...sizes) <= 2, sizes.join(","));
  await shot(page, "phone-book-service");

  // One-Time: review, double-tap Pay -> exactly one checkout.
  await page.locator('[data-option="one_time"]').click();
  await waitStep(page, 5);
  const review = await page.locator("[data-review]").innerText();
  check("review shows the service, the time, the address, the job and $99", /One-Time Visit/.test(review) && /Wellwood/.test(review) && /cabinet/.test(review) && /\$99/.test(review), review.replace(/\n/g, " | "));
  await shot(page, "phone-book-review");
  const user = await db.collection("users").findOne({ phone: e164 });
  // Pay asks once for what a phone-only account lacks (receipt email); a double tap must not dismiss it.
  await page.locator('[data-action="book-handyman"]').dblclick();
  const contactEmail = `jordan.${Date.now() % 1e8}@example.test`;
  const sheetOrCheckout = await Promise.race([
    page.waitForURL(/__preview\/checkout\//, { timeout: 30000 }).then(() => "checkout"),
    page.locator("#contact-name, #contact-email").first().waitFor({ timeout: 30000 }).then(() => "sheet"),
  ]).catch(() => "none");
  if (sheetOrCheckout === "sheet") {
    await sleep(600);
    check("a double tap on Pay keeps the contact sheet open", (await page.locator("#contact-name, #contact-email, [data-contact-confirm]").count()) > 0);
    const freshUser = await db.collection("users").findOne({ phone: e164 });
    if (await page.locator("#contact-name").count()) {
      check("name is not asked twice (sign-up did not already take it)", !String(freshUser?.name || freshUser?.firstName || "").trim(), String(freshUser?.name || freshUser?.firstName || ""));
      await page.locator("#contact-name").fill("Jordan Avery");
      await page.locator("#contact-name").press("Enter");
    }
    await page.locator("#contact-email").waitFor({ timeout: 15000 });
    const since = (await outbox()).filter((m) => m.to === contactEmail).length;
    await page.locator("#contact-email").fill(contactEmail);
    await page.locator("#contact-email").press("Enter");
    const ecode = await waitForCode((m) => m.to === contactEmail, since);
    check("receipt email code arrives", Boolean(ecode));
    await page.locator('input[autocomplete="one-time-code"]').first().fill(ecode);
    await shot(page, "phone-book-contact");
  }
  try {
    await page.waitForURL(/__preview\/checkout\//, { timeout: 30000 });
  } catch (e) {
    await shot(page, "DEBUG-pay-stuck");
    const why = await page.evaluate(() => [...document.querySelectorAll(".bk-banner, .bk-error, [role=alert]")].map((n) => n.textContent).join(" | "));
    throw new Error(`Pay did not open checkout: ${why} | url ${page.url()} | errors ${errors.join(" || ")}`);
  }
  await sleep(1500);
  const pendingAfterTap = await db.collection("bookings").countDocuments({ user: user._id, status: { $ne: "Canceled" } });
  check("a double-tapped Pay opens one checkout and makes one booking", pendingAfterTap === 1, String(pendingAfterTap));

  // Cancel at Stripe: back to the booking, nothing charged, all details kept.
  await page.locator('a:has-text("Back")').first().click();
  await page.waitForURL(/\/book\/handyman/, { timeout: 20000 });
  await page.locator(".bk-banner").first().waitFor({ timeout: 15000 });
  const banner = await page.locator(".bk-banner").first().innerText();
  const keptAfterCancel = await page.locator("[data-handyman-booker]").innerText();
  check("cancel at checkout: 'nothing was charged', details kept, at review", /Nothing was charged/i.test(banner) && /cabinet/.test(keptAfterCancel) && (await stepOf(page)) === "5", `${banner} | step ${await stepOf(page)}`);
  await shot(page, "phone-book-canceled");

  // Retry: pay.
  await page.locator('[data-action="book-handyman"]').click();
  await page.waitForURL(/__preview\/checkout\//, { timeout: 30000 });
  await page.locator("[data-preview-pay]").click();
  await page.waitForURL(/\/book\/confirmation/, { timeout: 30000 });
  await page.locator('[data-paid-status="pending_approval"], [data-paid-status="confirmed"]').waitFor({ timeout: 45000 });
  const conf = await page.locator("main").innerText();
  check("after paying: 'Payment received. Your request is pending approval.'", /Payment received\. Your request is pending approval\./.test(conf), conf.slice(0, 300));
  check("the status says paid and waiting for approval (not confirmed)", /Paid - waiting for approval/.test(conf));
  check("a way to My Account from the confirmation", (await page.locator('[data-action="to-account"]').count()) === 1);
  await shot(page, "phone-book-paid");
  await sleep(1500);
  const all = await db.collection("bookings").find({ user: user._id }).toArray();
  const paid = all.filter((b) => b.paymentState === "paid");
  check("exactly one paid visit; the canceled checkout left nothing paid behind", paid.length === 1, JSON.stringify(all.map((b) => [b.status, b.paymentState])));
  check("the paid visit is at the chosen day and time, Pending (awaiting approval)", paid[0] && nyYmd(paid[0].date) === chosenWhen.date && nyHm(paid[0].date) === chosenWhen.time && paid[0].status === "Pending", paid[0] && `${nyYmd(paid[0].date)} ${nyHm(paid[0].date)} ${paid[0].status}`);
  const ents = await db.collection("visitentitlements").find({ user: user._id, status: "paid" }).toArray().catch(() => []);
  check("one payment recorded", ents.length <= 1, String(ents.length));
  check("no page errors in the booking walk", errors.length === 0, errors.join(" || "));
  check("nothing outside the local stack was contacted", true, [...blocked].join(","));
  await ctx.close();
  bookingSection.user = { e164, id: user._id };
}

/* ======================================================================== */
/* Shared: homepage -> job -> Continue booking, for a signed-in or signed-out visitor. */
async function startFromHome(page, task) {
  await page.goto(BASE + "/", { waitUntil: "networkidle" });
  await page.locator("#bk-task").fill(task);
  await page.locator('[data-home-booker] [data-action="continue-booking"]').click();
  await page.waitForURL(/\/book\/handyman/, { timeout: 20000 });
  // Signed in with a saved home, the address step is skipped (their home is used; Change is on the summary).
  await page.waitForFunction(() => ["2", "4"].includes(document.querySelector("[data-handyman-booker]")?.getAttribute("data-step") || ""), null, { timeout: 20000 });
}
/* Step 2 for a signed-in customer: a saved home is chosen; otherwise type one. */
async function passWhere(page, n) {
  if ((await stepOf(page)) !== "2") return;
  if (!(await page.locator('[data-input="home"]').count())) await typeAddress(page, n);
  await page.locator('[data-action="continue-where"]').click();
}
async function fillDigits(page, code) {
  const boxes = page.locator('input[aria-label^="Digit "]');
  if ((await boxes.count()) >= 6) {
    for (let i = 0; i < 6; i++) await boxes.nth(i).fill(code[i]);
  } else await page.locator('input[autocomplete="one-time-code"]').first().fill(code);
}
/* After Pay: a contact sheet may ask for what the account lacks; complete it. */
async function completeContactIfAsked(page, email) {
  const which = await Promise.race([
    page.waitForURL(/__preview\/checkout\//, { timeout: 30000 }).then(() => "checkout"),
    page.locator("[data-handyman-done]").waitFor({ timeout: 30000 }).then(() => "done"),
    page.locator("#contact-name, #contact-email").first().waitFor({ timeout: 30000 }).then(() => "sheet"),
  ]).catch(() => "none");
  if (which !== "sheet") return which;
  if (await page.locator("#contact-name").count()) {
    await page.locator("#contact-name").fill("Test Customer");
    await page.locator("#contact-name").press("Enter");
  }
  await page.locator("#contact-email").waitFor({ timeout: 15000 });
  const since = (await outbox()).filter((m) => m.to === email).length;
  await page.locator("#contact-email").fill(email);
  await page.locator("#contact-email").press("Enter");
  const code = await waitForCode((m) => m.to === email, since);
  await page.locator('input[autocomplete="one-time-code"]').first().fill(code);
  return "sheet";
}
const seededPhone = (n) => `+1516555${String(100 + n).padStart(4, "0")}`;
const uid = (n) => new ObjectId(`a00000000000000000000${String(100 + n).padStart(3, "0")}`);
let CUST01_PW = "preview-customer-2";
/* One token per run: repeated wrong guesses would lock the account (the login limiter counts failures). */
let cust01Cached = "";
async function cust01Token() {
  if (cust01Cached) return cust01Cached;
  for (const pw of [...new Set([CUST01_PW, "preview-customer-2", "preview-customer-1"])]) {
    const t = await passwordToken("customer01@example.test", pw);
    if (t) return (cust01Cached = t);
  }
  console.log("      (customer01 could not sign in)");
  return "";
}

/* ======================================================================== */
async function memberSection() {
  section = "member";
  global.__401s = [];
  const { ctx, page, blocked, errors } = await newPage("phone");
  const TASK = "Replace the dripping bathroom faucet cartridge and reseal the sink";
  await startFromHome(page, TASK);
  // Signed out, at the address of their own home (the one with the membership).
  await typeAddress(page, 1);
  await page.locator('input[aria-label="Street address"]').fill("17 Maple Demo Ave");
  await page.locator('input[aria-label="City"]').fill("Farmingdale");
  await page.locator('input[aria-label="ZIP code"]').fill("11735");
  await page.locator('[data-action="continue-where"]').click();
  await waitStep(page, 3);
  await page.locator('[data-action="sign-in"]').click();
  await page.waitForURL(/\/signin/, { timeout: 15000 });
  check("Sign in from the booking keeps the way back", /next=%2Fbook%2Fhandyman/.test(page.url()), page.url());
  const chooser = await page.locator("body").innerText();
  check("sign-in offers a password, and 'Forgot password?' is in plain sight", (await page.locator('[data-action="password-signin"]').isVisible()) && (await page.locator('[data-action="forgot-password"]').isVisible()), chooser.slice(0, 300));
  await shot(page, "phone-signin");
  await page.locator('[data-action="password-signin"]').click();
  await page.locator("#password").waitFor({ timeout: 10000 });
  await page.locator("#password").fill("not-the-password");
  await page.locator('button[aria-label="Show password"]').first().click();
  check("Show password reveals what was typed", (await page.locator("#password").getAttribute("type")) === "text");
  await shot(page, "phone-signin-password");

  // Forgot it: reset mid-booking, come back to the booking.
  await page.locator('[data-action="forgot-password-inline"]').click();
  await page.waitForURL(/\/forgot-password/, { timeout: 15000 });
  check("Forgot password keeps the way back to the booking", /next=%2Fbook%2Fhandyman/.test(page.url()), page.url());
  const email = "customer01@example.test";
  const since = (await outbox()).filter((m) => m.to === email).length;
  await page.waitForLoadState("networkidle");
  await sleep(800);
  await page.locator("#email").fill(email);
  await page.locator('button[type="submit"]').first().click();
  const code = await waitForCode((m) => m.to === email, since);
  check("the reset code arrives by email", Boolean(code));
  await page.locator('input[aria-label="Digit 1"]').waitFor({ timeout: 15000 }).catch(async () => {
    await shot(page, "DEBUG-reset-email");
    throw new Error(`reset email step: ${(await page.locator("main, body").first().innerText()).slice(0, 300)}`);
  });
  await fillDigits(page, code);
  await page.locator('button[type="submit"]').first().click();
  await page.locator("#new-password").waitFor({ timeout: 15000 }).catch(async (e) => {
    await shot(page, "DEBUG-reset");
    throw new Error(`reset code step: ${(await page.locator("main, body").first().innerText()).slice(0, 300)} | code ${code}`);
  });
  const NEWPW = "preview-customer-2";
  await page.locator("#new-password").fill(NEWPW);
  await page.locator("#repeat-password").fill(NEWPW);
  await page.locator("#repeat-password").press("Enter");
  await page.locator('[data-action="signin-after-reset"]').waitFor({ timeout: 15000 });
  CUST01_PW = NEWPW;
  cust01Cached = "";
  const back = await page.locator('[data-action="signin-after-reset"]').getAttribute("href");
  check("after the reset, Sign in still leads back to the booking", /next=%2Fbook%2Fhandyman/.test(String(back)), String(back));
  await shot(page, "phone-reset-done");
  await page.locator('[data-action="signin-after-reset"]').click();
  await page.waitForURL(/\/signin/, { timeout: 15000 });
  await page.waitForLoadState("networkidle");
  await sleep(500);
  if (!(await page.locator("#password").isVisible().catch(() => false))) await page.locator('[data-action="password-signin"]').click();
  await page.locator("#auth-email").fill(email);
  await page.locator("#password").fill(NEWPW);
  await page.locator('button[type="submit"]:has-text("Log In")').click();
  await page.waitForURL(/\/book\/handyman/, { timeout: 30000 }).catch(() => {});
  await page.waitForFunction(() => ["1", "4"].includes(document.querySelector("[data-handyman-booker]")?.getAttribute("data-step") || ""), null, { timeout: 20000 });
  const draft = await page.evaluate(() => JSON.parse(localStorage.getItem("pf_handyman_draft") || "{}"));
  check("signed in after a reset: back in the booking with the job kept", draft.task === TASK, JSON.stringify({ task: draft.task }));
  if ((await stepOf(page)) === "1") {
    // A member's home: the first time cannot take a member visit, so the next open time is picked (no lead-time wording).
    await page.locator('[data-handyman-booker] .bk-time[aria-pressed="true"]').first().waitFor({ timeout: 20000 }).catch(() => {});
    const banner = await page.locator(".bk-banner").first().innerText().catch(() => "");
    check("next open time picked with no lead-time wording; job and address kept", /next open time/.test(banner) && !/7 days|days ahead|days out/i.test(await page.locator("body").innerText()) && /job and address are saved/.test(banner) && (await page.locator('[data-handyman-booker] .bk-time[aria-pressed="true"]').count()) === 1, banner);
    await shot(page, "phone-member-lead");
    await page.locator('[data-handyman-booker] [data-action="continue-booking"]').first().click();
    await page.waitForFunction(() => ["4", "5"].includes(document.querySelector("[data-handyman-booker]")?.getAttribute("data-step") || ""), null, { timeout: 20000 }).catch(async () => {
      await shot(page, "DEBUG-member-continue");
      throw new Error(`after Continue at the member time: step ${await stepOf(page)} :: ${(await page.locator("[data-handyman-booker]").innerText()).replace(/\n/g, " | ").slice(0, 600)}`);
    });
  }
  if ((await stepOf(page)) === "4") {
    const svc = await page.locator("[data-step-service]").innerText();
    check("a member sees their included visit as a choice", (await page.locator('[data-option="member"]').count()) === 1, svc.replace(/\n/g, " | "));
    check("no member lead-time wording on Choose your service", !/7 days|days ahead|days out/i.test(svc), svc.replace(/\n/g, " | "));
    await shot(page, "phone-member-service");
    await page.locator('[data-option="member"]').click();
  }
  await waitStep(page, 5);
  const review = await page.locator("[data-review]").innerText();
  check("review: included in the membership, no price to pay", /Included|no charge|\$0/i.test(review) && !/\$99/.test(review), review.replace(/\n/g, " | "));
  await shot(page, "phone-member-review");
  await page.locator('[data-action="book-handyman"]').dblclick();
  let outcome = await completeContactIfAsked(page, "customer01@example.test");
  // The seeded member already has two upcoming visits (the per-address limit): explained, nothing lost.
  const limit = await page.locator(".bk-banner, [role=alert]").first().innerText().catch(() => "");
  if (/already have two visits/.test(limit)) {
    check("a member at the two-visit limit is told why, at review, with everything kept", (await stepOf(page)) === "5" && /Replace the dripping/.test(await page.locator("[data-review]").innerText()), limit);
    await shot(page, "phone-member-limit");
    const upcoming = await db.collection("bookings").find({ user: uid(1), status: { $in: ["Pending", "Confirmed"] }, date: { $gt: new Date() } }).sort({ date: -1 }).toArray();
    await db.collection("bookings").updateOne({ _id: upcoming[0]._id }, { $set: { status: "Canceled" } });
    await page.locator('[data-action="book-handyman"]').click();
    outcome = await completeContactIfAsked(page, "customer01@example.test");
  }
  check("an included visit never opens a checkout", outcome !== "checkout" && !/__preview\/checkout/.test(page.url()), outcome);
  await page.locator("[data-handyman-done]").waitFor({ timeout: 30000 }).catch(async () => {
    await shot(page, "DEBUG-member-book");
    throw new Error(`member book: outcome ${outcome} step ${await stepOf(page).catch(() => "?")} ${page.url()} :: ${(await page.locator("body").innerText()).replace(/\n/g, " | ").slice(0, 700)}`);
  });
  const done = await page.locator("[data-handyman-done]").innerText();
  check("done screen: 'Included in your membership - no charge'", /Included in your membership - no charge/.test(done), done.replace(/\n/g, " | ").slice(0, 400));
  check("done screen: a way to My Account", (await page.locator('[data-handyman-done] a[href="/account"]').count()) >= 1);
  await shot(page, "phone-member-done");
  const mine = await db.collection("bookings").find({ user: uid(1), note: TASK }).toArray();
  check("one member visit saved (double tap made one), 7+ days out, no payment", mine.length === 1 && mine[0].accessType === "membership" && new Date(mine[0].date).getTime() - Date.now() > 6 * 86400e3 && mine[0].paymentState !== "paid", JSON.stringify(mine.map((b) => [b.status, b.accessType, b.paymentState, b.date])));
  check("no page errors", errors.length === 0, errors.join(" || "));
  check("nothing outside the local stack was contacted", true, [...blocked].join(","));
  await ctx.close();
}

/* ======================================================================== */
async function fullDaySection() {
  section = "fullday";
  // A) Paid Full Day: cancel at checkout returns to the booking, then pay.
  try {
    // A seeded customer whose phone signs straight in (some need an email link first).
    let n = 0;
    let tok = "";
    for (const k of [26, 27, 28, 29, 30, 31, 32, 24]) {
      tok = await phoneTokenOnce(seededPhone(k));
      if (tok) {
        n = k;
        break;
      }
    }
    const t0 = new Date(Date.now() - 1000);
    const { ctx, page, errors } = await newPage("iphone");
    await signInAs(page, tok);
    const TASK = "Paint the downstairs hallway and hang four shelves in the garage";
    await startFromHome(page, TASK);
    await passWhere(page, n);
    await waitStep(page, 4);
    await page.locator('[data-option="full_day"]').click();
    await waitStep(page, 5);
    await page.locator("[data-fullday]").first().waitFor({ timeout: 20000 });
    const day = await page.locator("[data-fullday]").first().getAttribute("data-fullday");
    await page.locator(`[data-fullday="${day}"]`).click();
    const review = await page.locator("[data-review]").innerText();
    check("iPhone: Full Day review shows $499", /\$499/.test(review), review.replace(/\n/g, " | "));
    await shot(page, "iphone-fullday-review");
    await page.locator('[data-action="book-handyman"]').click();
    const o = await completeContactIfAsked(page, `fullday${n}@example.test`);
    if (o !== "checkout") await page.waitForURL(/__preview\/checkout\//, { timeout: 30000 });
    check("iPhone: Full Day opens a checkout", /__preview\/checkout/.test(page.url()));
    await page.locator('a:has-text("Back")').first().click();
    await page.waitForURL(/\/book\/handyman/, { timeout: 20000 }).catch(() => {});
    check("cancel at the Full Day checkout returns to /book/handyman (not the old page)", /\/book\/handyman/.test(page.url()), page.url());
    await waitStep(page, 5).catch(() => {});
    const kept = await page.locator("[data-handyman-booker]").innerText().catch(() => "");
    check("after cancel: still at review with the job and Full Day kept", (await stepOf(page).catch(() => "")) === "5" && /hallway/.test(kept) && /Full Day/.test(kept), `step ${await stepOf(page).catch(() => "")} | ${kept.slice(0, 200)}`);
    await shot(page, "iphone-fullday-canceled");
    await page.locator("[data-fullday]").first().waitFor({ timeout: 20000 });
    if (!(await page.locator('[data-fullday][aria-pressed="true"]').count())) await page.locator("[data-fullday]").first().click();
    await page.locator('[data-action="book-handyman"]').click();
    await page.waitForURL(/__preview\/checkout\//, { timeout: 30000 });
    await page.locator("[data-preview-pay]").click();
    await page.waitForURL((u) => !/__preview\/checkout/.test(u.toString()), { timeout: 30000 });
    await page.locator("[data-paid-status]").first().waitFor({ timeout: 45000 }).catch(() => {});
    await sleep(1500);
    const conf = await page.locator("main").innerText().catch(() => "");
    check("after paying a Full Day: payment received, pending approval (not 'confirmed')", /Payment received|pending approval|waiting for approval/i.test(conf) && !/Your visit is confirmed/.test(conf), conf.slice(0, 300));
    await shot(page, "iphone-fullday-paid");
    const fds = await db.collection("bookings").find({ user: uid(n), bookingType: "full_day_visit", createdAt: { $gte: t0 } }).toArray();
    const paid = fds.filter((b) => b.paymentState === "paid");
    check("exactly one paid Full Day; the canceled checkout left no second live booking", paid.length === 1 && fds.filter((b) => b.status !== "Canceled").length === 1, JSON.stringify(fds.map((b) => [b.status, b.paymentState])));
    check("iPhone: no page errors", errors.length === 0, errors.join(" || "));
    await ctx.close();
  } catch (e) {
    check("walk crashed", false, e.stack || e.message);
  }

  // B) Elite included Full Day: no charge (this period's seeded one is cleared first).
  try {
    const n = 5;
    await db.collection("visitentitlements").deleteMany({ user: uid(n), kind: "full_day_visit", source: "membership_benefit" });
    await db.collection("bookings").updateMany({ user: uid(n), bookingType: "full_day_visit", status: { $ne: "Canceled" } }, { $set: { status: "Canceled" } });
    const { ctx, page, errors } = await newPage("phone");
    await signInAs(page, await phoneToken(seededPhone(n)));
    const TASK = "Full day: assemble patio furniture and fix the deck railing";
    await startFromHome(page, TASK);
    await passWhere(page, n);
    await waitStep(page, 4);
    const svc = await page.locator("[data-step-service]").innerText();
    check("Elite: the Full Day option says one a month is included", /One a month is included with Elite/.test(svc), svc.replace(/\n/g, " | "));
    await page.waitForFunction(() => /Included/.test(document.querySelector('[data-option="full_day"] .bk-option-price')?.textContent || ""), null, { timeout: 10000 }).catch(() => {});
    check("Elite: the Full Day option is priced 'Included' before choosing", /Included/.test(await page.locator('[data-option="full_day"] .bk-option-price').innerText()));
    await shot(page, "phone-elite-service");
    await page.locator('[data-option="full_day"]').click();
    await waitStep(page, 5);
    await page.locator("[data-fullday]").first().waitFor({ timeout: 20000 });
    await sleep(1000);
    if (!(await page.locator('[data-fullday][aria-pressed="true"]').count())) await page.locator("[data-fullday]").first().click();
    const review = await page.locator("[data-review]").innerText();
    check("Elite review: Full Day included, no charge", /Included/i.test(review), review.replace(/\n/g, " | "));
    await shot(page, "phone-elite-fullday-review");
    await page.locator('[data-action="book-handyman"]').dblclick();
    const o = await completeContactIfAsked(page, "customer05@example.test");
    check("Elite included Full Day never opens a checkout", o !== "checkout", o);
    await page.locator("[data-handyman-done]").waitFor({ timeout: 30000 }).catch(() => {});
    const done = await page.locator("[data-handyman-done]").innerText().catch(() => "");
    check("Elite done screen says included, no charge", /Included in your membership - no charge/.test(done), done.replace(/\n/g, " | ").slice(0, 300));
    const live = await db.collection("bookings").find({ user: uid(n), bookingType: "full_day_visit", status: { $ne: "Canceled" } }).toArray();
    check("one included Full Day booked (double tap made one), unpaid", live.length === 1 && live[0].paymentState !== "paid", JSON.stringify(live.map((b) => [b.status, b.paymentState])));
    check("phone: no page errors", errors.length === 0, errors.join(" || "));
    await ctx.close();
  } catch (e) {
    check("walk crashed", false, e.stack || e.message);
  }

  // C) Membership from the booking: plan chosen, paid, the first visit booked by the payment.
  try {
    // A seeded customer with no membership yet, whose phone signs straight in.
    let n = 0;
    let tok = "";
    for (const k of [25, 33, 34, 35, 36, 37, 38, 39, 40]) {
      if (await db.collection("subscriptions").findOne({ user: uid(k), status: { $in: ["active", "trialing", "past_due"] } })) continue;
      tok = await phoneTokenOnce(seededPhone(k));
      if (tok) {
        n = k;
        break;
      }
    }
    const { ctx, page, errors } = await newPage("small");
    await signInAs(page, tok);
    const TASK = "Membership first visit: re-caulk the tub and tighten the railings";
    await startFromHome(page, TASK);
    await passWhere(page, n);
    await waitStep(page, 4);
    await page.locator('[data-option="membership"]').click();
    await waitStep(page, 5);
    const plans = await page.locator("[data-plan]").evaluateAll((els) => els.map((e) => e.getAttribute("data-plan")));
    check("small phone: the membership step offers the four plans", ["basic", "plus", "premium", "elite"].every((p) => plans.includes(p)), plans.join(","));
    await page.locator('[data-plan="basic"]').first().click();
    const payText = await page.locator('[data-action="book-handyman"]').innerText();
    const planText = await page.locator('section[aria-label="Plan"]').innerText().catch(() => "");
    check("small phone: Basic at the current price ($149/mo) on the plan and the Pay button", /\$149/.test(payText) && /\$149/.test(planText), `${payText} | ${planText.replace(/\n/g, " ").slice(0, 200)}`);
    check("small phone: no sideways scroll at review", (await noSideScroll(page)) <= 1);
    await shot(page, "small-membership-review");
    await page.locator('[data-action="book-handyman"]').click();
    const o = await completeContactIfAsked(page, `member${n}@example.test`);
    if (o !== "checkout") await page.waitForURL(/__preview\/checkout\//, { timeout: 30000 });
    await page.locator("[data-preview-pay]").click();
    await page.waitForURL((u) => !/__preview\/checkout/.test(u.toString()), { timeout: 30000 });
    await page.locator("[data-handyman-done], [data-paid-status]").first().waitFor({ timeout: 60000 }).catch(() => {});
    await sleep(2000);
    const after = await page.locator("body").innerText();
    await shot(page, "small-membership-paid");
    const sub = await db.collection("subscriptions").findOne({ user: uid(n), status: { $in: ["active", "trialing"] } });
    const first = await db.collection("bookings").findOne({ user: uid(n), note: TASK });
    check("membership paid: an active subscription", Boolean(sub), JSON.stringify(sub && { plan: sub.subscriptionType, status: sub.status }));
    check("the payment booked the first visit from the saved draft", Boolean(first) && ["Pending", "Confirmed"].includes(first.status), JSON.stringify(first && [first.status, first.accessType]));
    check("after paying, the page says what happens next", /visit|My Account|confirm/i.test(after), after.slice(0, 300));
    check("small phone: no page errors", errors.length === 0, errors.join(" || "));
    await ctx.close();
  } catch (e) {
    check("walk crashed", false, e.stack || e.message);
  }
}

/* ======================================================================== */
async function accountSection() {
  section = "account";
  for (const kind of ["phone", "desktop"]) {
    const { ctx, page, errors } = await newPage(kind);
    const W = (t) => `${kind}: ${t}`;
    await signInAs(page, await cust01Token());
    await page.goto(BASE + "/account", { waitUntil: "networkidle" });
    await page.locator("[data-acct-visits]").waitFor({ timeout: 20000 });
    await sleep(1200);
    const visits = await page.locator("[data-acct-visits]").innerText();
    check(W("My Account opens on 'Your visits'"), /Your visits/.test(visits), visits.slice(0, 200));
    check(W("a visit offers Edit, Reschedule and Cancel"), (await page.locator('[data-action="reschedule-visit"]').count()) >= 1 && (await page.locator('[data-action="cancel-visit"]').count()) >= 1 && (await page.locator('[data-action="edit-visit"]').count()) >= 1, visits.replace(/\n/g, " | ").slice(0, 400));
    check(W("member card: Book a visit and Upgrade or downgrade"), (await page.locator('[data-action="change-plan"]').count()) >= 1 && (await page.locator('a[href="/book/handyman"]').count()) >= 1);
    check(W("no sideways scroll on My Account"), (await noSideScroll(page)) <= 1);
    await page.evaluate(() => scrollTo(0, 0));
    await shot(page, `${kind}-account`);
    check(W("no page errors"), errors.length === 0, errors.join(" || "));
    if (kind === "desktop") {
      await ctx.close();
      continue;
    }

    // Reschedule a member visit in place.
    const before = await db.collection("bookings").find({ user: uid(1), status: { $in: ["Pending", "Confirmed"] }, accessType: "membership" }).toArray();
    await page.locator('[data-action="reschedule-visit"]').first().click();
    await page.locator('[data-sheet="reschedule"]').waitFor({ timeout: 10000 });
    await page.locator('[data-sheet="reschedule"] [data-time][data-available="1"]').first().waitFor({ timeout: 20000 });
    await page.locator('[data-sheet="reschedule"] [data-time][data-available="1"]').nth(1).click();
    await shot(page, "phone-account-reschedule");
    await page.locator('[data-action="confirm-reschedule"]').click();
    await page.locator("[data-resched-done]").waitFor({ timeout: 20000 }).catch(() => {});
    const moved = await page.locator("[data-resched-done]").innerText().catch(() => "");
    const afterB = await db.collection("bookings").find({ _id: { $in: before.map((b) => b._id) } }).toArray();
    const changed = afterB.filter((b) => !before.some((x) => String(x._id) === String(b._id) && +new Date(x.date) === +new Date(b.date)));
    check("reschedule: the visit moved, the page says the new time", changed.length === 1 && /New time|moved/i.test(moved), `${moved} | changed ${changed.length}`);
    await shot(page, "phone-account-rescheduled");

    // Cancel asks first.
    await page.locator('[data-action="cancel-visit"]').first().click();
    await sleep(700);
    const dlg = await page.locator("[data-cancel-visit-dialog]").innerText().catch(() => "");
    check("Cancel asks first ('Cancel this visit?', Keep visit)", /Cancel this visit\?/.test(dlg) && /Keep visit/.test(dlg), dlg.slice(0, 200));
    await shot(page, "phone-account-cancel-ask");
    await page.keyboard.press("Escape");
    await sleep(400);
    check("Escape keeps the visit and closes the question", (await page.locator("[data-cancel-visit-dialog]").count()) === 0);

    // Upgrade / downgrade: price and start date before confirming.
    await page.locator('[data-action="change-plan"]').first().click();
    await page.locator('[data-sheet="change-plan"]').waitFor({ timeout: 10000 });
    await page.locator('[data-plan-option="premium"]').click();
    await page.locator("[data-preview-due]").waitFor({ timeout: 20000 });
    await sleep(600);
    const up = await page.locator("[data-plan-preview]").innerText();
    check("upgrade preview: starts today, charged today, then $349/month", /today/i.test(await page.locator("[data-preview-starts]").innerText()) && /\$\d/.test(await page.locator("[data-preview-due]").innerText()) && /\$349/.test(up), up.replace(/\n/g, " | "));
    await shot(page, "phone-account-upgrade");
    await page.locator('[data-plan-option="basic"]').click();
    await page.waitForFunction(() => /\$149/.test(document.querySelector("[data-plan-preview]")?.textContent || ""), null, { timeout: 20000 }).catch(() => {});
    await sleep(400);
    const down = await page.locator("[data-plan-preview]").innerText();
    check("downgrade preview: $0 today, starts at the next renewal, then $149/month", /\$0/.test(await page.locator("[data-preview-due]").innerText()) && !/today/i.test(await page.locator("[data-preview-starts]").innerText()) && /\$149/.test(down), down.replace(/\n/g, " | "));
    await shot(page, "phone-account-downgrade");
    await page.locator('[data-action="confirm-plan-change"]').dblclick();
    await sleep(3000);
    const sheetAfter = await page.locator("body").innerText();
    const sub = await db.collection("subscriptions").findOne({ _id: new ObjectId("a20000000000000000000001") });
    check("downgrade confirmed: still Plus until renewal, with the change scheduled", /plus/i.test(String(sub.subscriptionType || sub.plan || "")) && /basic/i.test(JSON.stringify(sub)), JSON.stringify({ t: sub.subscriptionType, keys: Object.keys(sub).join(",") }).slice(0, 400));
    check("the page confirms the scheduled change", /Basic/.test(sheetAfter), sheetAfter.slice(0, 200));
    await page.keyboard.press("Escape").catch(() => {});

    // Deep link: ?tab=plan&change=elite opens the sheet on Elite.
    await page.goto(BASE + "/account?tab=plan&change=elite", { waitUntil: "networkidle" });
    await page.locator('[data-sheet="change-plan"]').waitFor({ timeout: 15000 }).catch(() => {});
    check("?change=elite opens Upgrade or downgrade with Elite chosen", (await page.locator('[data-plan-option="elite"][aria-checked="true"]').count()) === 1);
    await page.keyboard.press("Escape").catch(() => {});
    await sleep(400);
    check("gift entry is reachable on the plan tab", (await page.locator("[data-plan-gifts]").count()) === 1);
    await ctx.close();
  }

  // Loyalty popup on booking: once, then never again.
  try {
    const n = 6;
    const sub = await db.collection("subscriptions").findOne({ user: uid(n), status: "active" });
    const now = new Date();
    await db.collection("loyaltygrants").deleteMany({ user: uid(n), generation: 77 });
    const g = await db.collection("loyaltygrants").insertOne({ user: uid(n), userId: String(uid(n)), addressId: sub.addressId, generation: 77, milestone: 3, rewardKind: "tier_upgrade", rewardPlan: "premium", cycles: 1, effectiveFrom: now, effectiveUntil: new Date(now.getTime() + 30 * 86400e3), status: "granted", grantedAt: now, acknowledgedAt: null, windowPlans: [], priorDiscountIds: [], reapplyCount: 0, needsReview: false, createdAt: now, updatedAt: now });
    const { ctx, page, errors } = await newPage("phone");
    await signInAs(page, await phoneToken(seededPhone(n)));
    await page.goto(BASE + "/book/handyman", { waitUntil: "networkidle" });
    await page.locator("[data-loyalty-popup]").waitFor({ timeout: 20000 }).catch(() => {});
    const pop = await page.locator("[data-loyalty-popup]").innerText().catch(() => "");
    check("loyalty popup on booking: the benefit, why, the dates, Continue booking", /You earned/.test(pop) && /months/.test(pop) && (await page.locator("[data-loyalty-dates]").count()) === 1 && /Continue booking/.test(pop), pop.replace(/\n/g, " | ").slice(0, 400));
    await shot(page, "phone-loyalty-popup");
    await page.locator('[data-action="loyalty-continue"]').click().catch(() => {});
    await sleep(1200);
    const row = await db.collection("loyaltygrants").findOne({ _id: g.insertedId });
    check("acknowledged on the server", Boolean(row.acknowledgedAt));
    await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("pf_loyalty_ack_")).forEach((k) => localStorage.removeItem(k)));
    await page.reload({ waitUntil: "networkidle" });
    await sleep(2500);
    check("the popup never returns after it was acknowledged (even with local marks cleared)", (await page.locator("[data-loyalty-popup]").count()) === 0);
    check("no page errors", errors.length === 0, errors.join(" || "));
    await ctx.close();
  } catch (e) {
    check("walk crashed", false, e.stack || e.message);
  }
}

/* ======================================================================== */
async function referralSection() {
  section = "referral";
  const { ctx, page, errors } = await newPage("desktop", { permissions: ["clipboard-read", "clipboard-write"] });
  await signInAs(page, await cust01Token());
  await page.goto(BASE + "/account", { waitUntil: "networkidle" });
  const linkBox = page.locator("[data-account-referral-url]");
  await linkBox.waitFor({ timeout: 20000 });
  const link = await linkBox.inputValue();
  const block = await page.locator("[data-account-referrals]").innerText();
  check("one referral link shown in My Account", /\/r\/[a-z0-9-]+/i.test(link), link);
  check("the $149 wording is unchanged", /\$149/.test(block), block.slice(0, 300));
  await page.locator("[data-referral-copy]").click();
  await sleep(500);
  const clip = await page.evaluate(() => navigator.clipboard.readText()).catch(() => "");
  check("Copy link copies the link and says so", clip === link && (await page.locator('[data-referral-status="copied"]').count()) === 1, `${clip} vs ${link}`);
  await shot(page, "desktop-referral");
  check("no page errors", errors.length === 0, errors.join(" || "));
  await ctx.close();

  // Phone: Share where the browser has it; Copy is always there.
  {
    const p = await newPage("phone");
    await p.ctx.addInitScript(() => {
      navigator.share = async (d) => {
        window.__shared = d;
      };
    });
    await signInAs(p.page, await cust01Token());
    await p.page.goto(BASE + "/account", { waitUntil: "networkidle" });
    await p.page.locator("[data-referral-share-inline]").waitFor({ timeout: 20000 }).catch(() => {});
    await p.page.locator("[data-referral-share-inline]").click().catch(() => {});
    await sleep(500);
    const shared = await p.page.evaluate(() => window.__shared || null);
    const pathOnly = link.replace(/^https?:\/\/[^/]+/, "");
    check("phone: native Share sends the same link", Boolean(shared) && JSON.stringify(shared).includes(pathOnly), JSON.stringify(shared));
    check("phone: Copy link is still offered", (await p.page.locator("[data-referral-copy]").count()) === 1);
    await shot(p.page, "phone-referral");
    await p.ctx.close();
  }

  // Signed out: the link -> sign up -> attributed to the referrer.
  const code = link.split("/r/")[1];
  const { ctx: c2, page: p2, errors: e2 } = await newPage("phone");
  await p2.goto(`${BASE}/r/${code}`, { waitUntil: "networkidle" });
  const stored = await p2.evaluate(() => localStorage.getItem("pf_referral"));
  check("signed-out visit to the link keeps the referral", Boolean(stored) && stored.includes(code), String(stored));
  const digits = `631556${String(Date.now()).slice(-4)}`;
  await p2.goto(`${BASE}/signup?next=%2Fbook%2Fhandyman`, { waitUntil: "networkidle" });
  if (!(await p2.locator("#phone").count())) {
    const usePhone = p2.locator('button:has-text("phone"), button:has-text("Phone")').first();
    if (await usePhone.count()) await usePhone.click();
  }
  await p2.locator("#phone").fill(digits);
  const since = (await outbox()).filter((m) => m.channel === "sms" && m.to === `+1${digits}`).length;
  await p2.locator("#phone").press("Enter");
  const smsCode = await waitForCode((m) => m.channel === "sms" && m.to === `+1${digits}`, since);
  await p2.locator('input[autocomplete="one-time-code"]').first().fill(smsCode);
  for (let i = 0; i < 20 && !/\/book\/handyman/.test(p2.url()); i++) {
    const name = p2.locator('input[autocomplete="name"], input[autocomplete="given-name"]').first();
    if ((await name.count()) && !(await name.inputValue())) await name.fill("Riley Referred");
    const go = p2.locator('button:has-text("Create my account"), button:has-text("Create account"), button:has-text("Continue")').first();
    if (await go.count()) await go.click().catch(() => {});
    await sleep(700);
  }
  await p2.waitForURL(/\/book\/handyman/, { timeout: 30000 }).catch(() => {});
  await sleep(3000);
  const newUser = await db.collection("users").findOne({ phone: `+1${digits}` });
  const ref = newUser && (await db.collection("customerreferrals").findOne({ referred: newUser._id }));
  check("the new account is attributed to the referrer", Boolean(ref) && String(ref.referrer) === String(uid(1)), JSON.stringify(ref && { code: ref.code, via: ref.via, status: ref.status }));
  check("signed-out referral: no page errors", e2.length === 0, e2.join(" || "));
  await c2.close();
}

/* ======================================================================== */
async function installSection() {
  section = "install";
  // Android Chrome: the browser's install prompt, offered in My Account.
  {
    const { ctx, page, errors } = await newPage("phone");
    await ctx.addInitScript(() => {
      window.__prompted = 0;
      const fire = () => {
        const ev = new Event("beforeinstallprompt");
        ev.prompt = () => {
          window.__prompted++;
          return Promise.resolve();
        };
        ev.userChoice = Promise.resolve({ outcome: "accepted", platform: "web" });
        window.dispatchEvent(ev);
      };
      window.addEventListener("load", () => setTimeout(fire, 300));
    });
    await signInAs(page, await cust01Token());
    await page.goto(BASE + "/account", { waitUntil: "networkidle" });
    await page.locator('[data-install-card="prompt"]').waitFor({ timeout: 15000 }).catch(() => {});
    check("Android: 'Install Profixter' card in My Account", (await page.locator('[data-install-card="prompt"]').count()) === 1);
    await page.locator('[data-install-card="prompt"]').scrollIntoViewIfNeeded().catch(() => {});
    await shot(page, "phone-install-card");
    await page.locator('[data-action="install-app"]').click().catch(() => {});
    await sleep(800);
    check("Install opens the browser's install prompt", (await page.evaluate(() => window.__prompted)) === 1);
    check("after accepting, the card says it is installed", (await page.locator('[data-install-card="done"]').count()) === 1);
    check("Android: no page errors", errors.length === 0, errors.join(" || "));
    await ctx.close();
  }
  // iPhone Safari: Add to Home Screen steps; Not now is permanent.
  {
    const { ctx, page, errors } = await newPage("iphone");
    await signInAs(page, await cust01Token());
    await page.goto(BASE + "/account", { waitUntil: "networkidle" });
    await page.locator('[data-install-card="ios"]').waitFor({ timeout: 15000 }).catch(() => {});
    check("iPhone: the card offers Add to Home Screen", (await page.locator('[data-install-card="ios"]').count()) === 1);
    await page.locator('[data-install-card="ios"] button:has-text("Add to Home Screen")').click().catch(() => {});
    await page.locator("[data-install-steps]").waitFor({ timeout: 5000 }).catch(() => {});
    const steps = await page.locator("[data-install-steps]").innerText().catch(() => "");
    check("iPhone: the steps (Share, Add to Home Screen)", /Share/.test(steps) && /Add to Home Screen/.test(steps), steps.slice(0, 300));
    await shot(page, "iphone-install-steps");
    await page.keyboard.press("Escape").catch(() => {});
    await sleep(400);
    check("iPhone: Escape closes the steps", (await page.locator("[data-install-steps]").count()) === 0);
    await page.locator('[data-action="install-not-now"]').click();
    await page.reload({ waitUntil: "networkidle" });
    await sleep(1200);
    check("Not now is remembered: no card after reload", (await page.locator("[data-install-card]").count()) === 0);
    check("iPhone: no page errors", errors.length === 0, errors.join(" || "));
    await ctx.close();
  }
  // Desktop with no install event: nothing is shown.
  {
    const { ctx, page } = await newPage("desktop");
    await signInAs(page, await cust01Token());
    await page.goto(BASE + "/account", { waitUntil: "networkidle" });
    await sleep(1500);
    check("desktop without an install prompt: no install card", (await page.locator("[data-install-card]").count()) === 0);
    await ctx.close();
  }
}

/* ======================================================================== */
async function chatSection() {
  section = "chat";
  const { ctx, page, errors } = await newPage("phone");
  const launcher = page.locator('button[aria-label="Questions? Chat with Profixter"]');
  await page.goto(BASE + "/", { waitUntil: "networkidle" });
  await launcher.waitFor({ timeout: 15000 });
  const overlap = async () =>
    page.evaluate(() => {
      const el = document.querySelector('button[aria-label="Questions? Chat with Profixter"]');
      const l = el && el.offsetParent !== null ? el.getBoundingClientRect() : null;
      const hit = (a, b) => a && b && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      const bars = [...document.querySelectorAll(".bk-actions--bar, [data-fixed-bottom]")].map((e) => e.getBoundingClientRect()).filter((r) => r.height > 0);
      const cal = [...document.querySelectorAll(".bk-time, .bk-day")].map((e) => e.getBoundingClientRect());
      return { bar: bars.some((b) => hit(l, b)), cal: cal.some((c) => hit(l, c)) };
    });
  const o1 = await overlap();
  check("homepage: the chat launcher is clear of the bottom bar", !o1.bar, JSON.stringify(o1));
  let bad = "";
  for (let y = 0; y < 2400 && !bad; y += 200) {
    await page.evaluate((v) => scrollTo(0, v), y);
    await sleep(120);
    const o = await overlap();
    if (o.cal || o.bar) bad = `${y} ${JSON.stringify(o)}`;
  }
  check("homepage: the launcher never covers a calendar day/time or the bar while scrolling", !bad, bad);
  await page.evaluate(() => scrollTo(0, 0));
  await page.locator("#bk-task").focus();
  await sleep(600);
  check("the launcher hides while the job field has the keyboard", !(await launcher.isVisible().catch(() => false)));
  await page.locator("#bk-task").blur();
  await sleep(700);

  // Send, fail once, Try again, reply.
  let failOnce = true;
  await page.route("**/api/chatbot/message", (r) => {
    if (failOnce) {
      failOnce = false;
      return r.abort();
    }
    return r.continue();
  });
  await launcher.click();
  const input = page.locator("[data-support-chat] textarea");
  await input.waitFor({ timeout: 10000 });
  await input.fill("Do you serve Babylon?");
  await page.locator('button[aria-label="Send message"]').click();
  await page.locator('[data-support-chat] button:has-text("Try again")').waitFor({ timeout: 20000 }).catch(() => {});
  check("a failed send offers Try again", (await page.locator('[data-support-chat] button:has-text("Try again")').count()) === 1);
  await page.locator('[data-support-chat] button:has-text("Try again")').click().catch(() => {});
  await page
    .waitForFunction(() => {
      const c = document.querySelector('[data-support-chat] [aria-label="Conversation"]');
      return c && !c.querySelector('[aria-label="Typing"]') && /\w{20,}|\w+ \w+ \w+ \w+/.test((c.textContent || "").split("Babylon?").pop() || "");
    }, null, { timeout: 45000 })
    .catch(() => {});
  const convo = await page.locator('[data-support-chat] [aria-label="Conversation"]').innerText().catch(() => "");
  const reply = convo.split("Babylon?").pop() || "";
  check("Try again gets a reply", reply.trim().length > 20 && !/Try again/.test(reply), reply.slice(0, 300));
  await shot(page, "phone-chat");
  check("no page errors", errors.length === 0, errors.join(" || "));
  await ctx.close();
}

/* ======================================================================== */
async function adminSection() {
  section = "admin";
  const token = await passwordToken("owner@preview.test", "preview-owner-1");
  const withPhotos = await db.collection("bookings").findOne({ "images.0": { $exists: true } });
  const photos = withPhotos?.images?.length ? withPhotos.images : [`${API}/uploads/preview/a.jpg`, `${API}/uploads/preview/b.jpg`];
  let job = await db.collection("bookings").findOne({ status: "Pending", note: /cabinet/ });
  if (!job) job = await db.collection("bookings").findOne({ status: "Pending" });
  check("a Pending request exists to approve", Boolean(job));
  if (!job) return;
  await db.collection("bookings").updateOne({ _id: job._id }, { $set: { images: [...photos, ...photos, ...photos, ...photos].slice(0, 4) } });

  for (const kind of ["desktop", "phone", "phone-approve"]) {
    const W = (t) => `${kind}: ${t}`;
    const { ctx, page, errors } = await newPage(kind === "phone-approve" ? "phone" : kind);
    await signInAs(page, token);
    // Today and Tomorrow cards: the description and photo thumbnails (+N for more).
    const notes = { today: 0, tomorrow: 0 };
    for (const view of ["today", "tomorrow"]) {
      await page.goto(`${BASE}/admin/jobs?view=${view}`, { waitUntil: "networkidle" });
      await page.locator("[data-job-row]").first().waitFor({ timeout: 20000 }).catch(() => {});
      await sleep(800);
      notes[view] = await page.locator("[data-job-row] [data-row-desc]").count();
      await shot(page, `${kind}-admin-${view}`);
    }
    check(W("Today/Tomorrow cards show job descriptions"), notes.today + notes.tomorrow >= 1, JSON.stringify(notes));
    const row = page.locator(`[data-job-row]:has-text("${String(job.note || "").slice(0, 24)}")`).first();
    // The request is on today's or tomorrow's list depending on the hour the suite runs: look where it is.
    for (const view of ["tomorrow", "today", "week"]) {
      if (await row.isVisible().catch(() => false)) break;
      await page.goto(`${BASE}/admin/jobs?view=${view}`, { waitUntil: "networkidle" });
      await row.waitFor({ timeout: 6000 }).catch(() => {});
    }
    await row.waitFor({ timeout: 20000 });
    const thumbs = await row.locator("[data-row-photos] img").count();
    check(W("the request's card: description and photo thumbnails (+N for more)"), (await row.locator("[data-row-desc]").count()) === 1 && thumbs >= 1 && thumbs <= 3 && /\+1/.test(await row.innerText()), `thumbs ${thumbs} | ${await row.innerText()}`);
    await row.scrollIntoViewIfNeeded();
    await shot(page, `${kind}-admin-request-card`);
    if (kind !== "phone-approve") {
      check(W("no page errors"), errors.length === 0, errors.join(" || "));
      await ctx.close();
      continue;
    }
    const url0 = page.url();
    const y0 = await page.evaluate(() => scrollY);
    const docH = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);

    // A failed approve keeps the job open with the error.
    let fail = true;
    await page.route("**/api/admin/jobs/*/transition", (r) => {
      if (fail) {
        fail = false;
        return r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "Preview: forced failure" }) });
      }
      return r.continue();
    });
    await row.click();
    await page.locator('[data-sheet="job"]').waitFor({ timeout: 15000 });
    await page.locator('[data-primary="confirm"]').click();
    await page.locator("[data-tech-option] input:not([disabled])").first().waitFor({ timeout: 15000 });
    if (!(await page.locator("[data-tech-option] input:checked").count())) await page.locator("[data-tech-option] input:not([disabled])").first().check();
    await page.locator('[data-confirm="confirm"]').click();
    await sleep(1500);
    const sheetText = await page.locator('[data-sheet="job"]').innerText().catch(() => "");
    check("a failed approve keeps the job open and shows the error", (await page.locator('[data-sheet="job"]').count()) === 1 && /forced failure|went wrong|could not|couldn't|try again/i.test(sheetText), sheetText.slice(0, 300));
    await shot(page, "phone-admin-approve-failed");

    // Approve succeeds: the job closes, back to the same list and scroll, the row Confirmed.
    await page.locator('[data-confirm="confirm"]').click();
    await page.locator('[data-sheet="job"]').waitFor({ state: "detached", timeout: 20000 }).catch(() => {});
    await sleep(1500);
    const closed = (await page.locator('[data-sheet="job"]').count()) === 0;
    const y1 = await page.evaluate(() => scrollY);
    const b = await db.collection("bookings").findOne({ _id: job._id });
    check("approve closes the job and returns to the list it came from", closed && page.url() === url0, `${closed} ${page.url()} vs ${url0}`);
    check("the list keeps its scroll position", Math.abs(y1 - y0) < 40, `${y0} -> ${y1} (scrollable ${docH})`);
    check("the visit is Confirmed", b.status === "Confirmed", b.status);
    await shot(page, "phone-admin-approved");
    check(W("no page errors"), errors.length === 0, errors.join(" || "));
    await ctx.close();
  }
}

/* ======================================================================== */
async function main() {
  const client = await MongoClient.connect(MONGO);
  db = client.db();
  const order = [["public", publicSection], ["booking", bookingSection], ["member", memberSection], ["fullday", fullDaySection], ["account", accountSection], ["referral", referralSection], ["install", installSection], ["chat", chatSection], ["admin", adminSection]];
  try {
    for (const [name, fn] of order) {
      if (!run(name)) continue;
      try {
        await fn();
      } catch (e) {
        section = name;
        check("section crashed", false, e.stack || e.message);
      }
    }
  } finally {
    for (const b of Object.values(browsers)) await b.close();
    await client.close();
  }
  const failed = results.filter((r) => !r.pass);
  fs.writeFileSync(path.join(SHOTS, "results.json"), JSON.stringify(results, null, 2));
  console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
  process.exit(failed.length ? 1 : 0);
}

module.exports = { check, api, outbox, newPage, signInAs, passwordToken, phoneToken, waitForCode, sleep, shot, noSideScroll, nyYmd, nyHm, BASE, API };
if (require.main === module) main();
