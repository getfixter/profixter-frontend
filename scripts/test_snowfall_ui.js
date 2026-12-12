/* eslint-disable @typescript-eslint/no-require-imports -- a plain Node script, like the other scripts/ */
/*
 * Subtle winter snowfall (app/components/seasonal/Snowfall.tsx), in real
 * browsers against the LOCAL PREVIEW stack only (see test_membership_home_e2e.js
 * for how to start it). NETWORK JAIL: only the local servers are reachable.
 *
 *   node scripts/test_snowfall_ui.js http://127.0.0.1:3178 [shotsDir|-] [http://localhost:5078]
 *
 * Checks, on an Android-size phone (Chromium), an iPhone (WebKit) and desktop:
 *  - one overlay, the right number of flakes, moving, covering the viewport;
 *  - decoration only: aria-hidden, pointer-events none, below every header,
 *    bottom bar and dialog; taps on buttons and the calendar land on them;
 *  - scrolling and typing work with it on;
 *  - the SAME overlay survives a client-side navigation (no restart);
 *  - a booking walk (homepage -> plan -> calendar time -> job details) with
 *    the snow on the whole way;
 *  - nothing with reduced motion, on /admin or on the /event kiosk;
 *  - the cutoff: on at 11:59 PM March 19, 2027 New York time, off at
 *    12:00 AM March 20, and an open page switches off by itself.
 * Plus a unit check of lib/seasonal.ts across time zones and DST.
 */
const { chromium, webkit, devices } = require("playwright");
const fs = require("fs");
const path = require("path");
const ts = require("typescript");

const BASE = (process.argv[2] || "http://127.0.0.1:3178").replace(/\/$/, "");
const API = (process.argv[4] || "http://localhost:5078").replace(/\/$/, "");
const SHOTS = (process.argv[3] && process.argv[3] !== "-" && process.argv[3]) || path.join(process.cwd(), "shots", "snowfall");
fs.mkdirSync(SHOTS, { recursive: true });

let failures = 0;
function check(name, ok, detail = "") {
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  -> ${detail}` : ""}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* lib/seasonal.ts, transpiled in memory. */
function loadSeasonal() {
  const src = fs.readFileSync(path.join(__dirname, "..", "lib", "seasonal.ts"), "utf8");
  const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const m = { exports: {} };
  new Function("module", "exports", js)(m, m.exports);
  return m.exports;
}

function unit() {
  console.log("\n=== lib/seasonal.ts");
  const s = loadSeasonal();
  check("the cutoff lives in one constant: 2027-03-20, America/New_York", s.SNOW_LAST_DAY_EXCLUSIVE === "2027-03-20" && s.SNOW_TIME_ZONE === "America/New_York");
  const cases = [
    ["2026-12-11T15:00:00Z", true, "today"],
    ["2027-03-14T07:30:00Z", true, "the DST change morning (3:30 AM EDT Mar 14)"],
    ["2027-03-20T03:59:59Z", true, "11:59:59 PM EDT Mar 19 (already Mar 20 in UTC)"],
    ["2027-03-20T04:00:00Z", false, "12:00 AM EDT Mar 20"],
    ["2027-03-20T02:00:00+09:00", true, "a Tokyo visitor's Mar 20 is still Mar 19 in New York"],
    ["2027-06-01T12:00:00Z", false, "summer 2027"],
  ];
  for (const [iso, want, label] of cases) check(`isSnowSeason ${label} -> ${want}`, s.isSnowSeason(new Date(iso)) === want);
}

async function newCtx(browser, kind, extra = {}) {
  const base =
    kind === "android" ? devices["Pixel 7"] : kind === "iphone" ? devices["iPhone 13"] : { viewport: { width: 1440, height: 900 } };
  const ctx = await browser.newContext({ ...base, ...extra });
  const page = await ctx.newPage();
  const errors = [];
  await page.route((url) => !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(url.toString()), (r) => r.abort());
  page.on("pageerror", (e) => errors.push(String(e.message).slice(0, 160)));
  return { ctx, page, errors };
}

const snowInfo = (page) =>
  page.evaluate(() => {
    const el = document.querySelector(".pf-snow");
    if (!el) return null;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return {
      count: document.querySelectorAll(".pf-snow").length,
      flakes: el.querySelectorAll(".pf-snow__flake").length,
      ariaHidden: el.getAttribute("aria-hidden"),
      pe: cs.pointerEvents,
      z: Number(cs.zIndex),
      pos: cs.position,
      covers: r.left <= 1 && r.top <= 1 && Math.abs(r.width * 1 - innerWidth) <= 2 && Math.abs(r.height - innerHeight) <= 2,
      rect: [r.left, r.top, r.width, r.height, innerWidth, innerHeight].map(Math.round).join(","),
      flakeSize: (() => {
        const f = el.querySelector(".pf-snow__flake").getBoundingClientRect();
        return Math.round(f.width * 10) / 10;
      })(),
    };
  });

const flakeYs = (page) =>
  page.evaluate(() => [...document.querySelectorAll(".pf-snow__flake")].map((f) => Math.round(f.getBoundingClientRect().top)));

/* Every visible button/link/field in the viewport: the element at its centre is it (or inside it), never the snow. */
const tapsLandOnControls = (page) =>
  page.evaluate(() => {
    const bad = [];
    let n = 0;
    for (const el of document.querySelectorAll("button, a[href], input, textarea, select, [role=button]")) {
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4 || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === "hidden" || cs.display === "none") continue;
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
      const hit = document.elementFromPoint(x, y);
      if (!hit) continue;
      n++;
      if (hit.closest(".pf-snow")) bad.push((el.innerText || el.getAttribute("aria-label") || el.tagName).slice(0, 30));
    }
    return { n, bad };
  });

/* Fixed or sticky chrome (header, bottom bars, chat, call button) must stack above the snow (20). */
const chromeAboveSnow = (page) =>
  page.evaluate(() => {
    const low = [];
    for (const el of document.body.querySelectorAll("*")) {
      if (el.closest(".pf-snow")) continue;
      const cs = getComputedStyle(el);
      if (cs.position !== "fixed" && cs.position !== "sticky") continue;
      const r = el.getBoundingClientRect();
      if (r.width < 20 || r.height < 20 || cs.display === "none" || cs.visibility === "hidden") continue;
      if (!el.querySelector("button, a[href]") && !el.matches("button, a[href]")) continue;
      // The effective z-index is the nearest positioned ancestor-or-self that sets one.
      let z = NaN;
      for (let a = el; a && a !== document.body; a = a.parentElement) {
        const v = getComputedStyle(a).zIndex;
        if (v !== "auto") z = Math.max(Number.isNaN(z) ? -Infinity : z, Number(v));
      }
      if (!(z > 20)) low.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 40)} z=${z}`);
    }
    return low;
  });

async function surfaceRun(browserType, kind) {
  console.log(`\n=== ${kind}: the snow on customer pages`);
  const browser = await browserType.launch();
  const { ctx, page, errors } = await newCtx(browser, kind);
  const W = (n) => `${kind}: ${n}`;
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.locator(".pf-snow").waitFor({ state: "attached", timeout: 10000 });
  const info = await snowInfo(page);
  const wantFlakes = kind === "desktop" ? 14 : 8;
  check(W(`one overlay with ${wantFlakes} flakes`), info && info.count === 1 && info.flakes === wantFlakes, JSON.stringify(info));
  check(W("decoration only: aria-hidden, pointer-events none, fixed, z-index 20"), info && info.ariaHidden === "true" && info.pe === "none" && info.pos === "fixed" && info.z === 20, JSON.stringify(info));
  check(W("it covers the whole viewport despite the page zoom"), info && info.covers, info && info.rect);
  check(W("flakes are small (3-6 px)"), info && info.flakeSize >= 2.5 && info.flakeSize <= 6.5, String(info && info.flakeSize));
  const y1 = await flakeYs(page);
  await sleep(1500);
  const y2 = await flakeYs(page);
  const moved = y1.filter((y, i) => y2[i] !== y).length;
  check(W("the flakes drift (positions change over 1.5 s)"), moved >= Math.ceil(y1.length / 2), `${moved}/${y1.length}`);
  const taps = await tapsLandOnControls(page);
  check(W(`taps land on every visible control, never on the snow (${taps.n} checked)`), taps.n > 3 && taps.bad.length === 0, taps.bad.join(" | "));
  const low = await chromeAboveSnow(page);
  check(W("every fixed or sticky bar with a button stacks above the snow"), low.length === 0, low.join(" | "));
  await page.screenshot({ path: path.join(SHOTS, `${kind}-home.png`) });

  // Scrolling.
  const before = await page.evaluate(() => scrollY);
  if (kind === "desktop") await page.mouse.wheel(0, 900);
  else await page.evaluate(() => window.scrollBy(0, 900));
  await sleep(600);
  if (kind !== "desktop") {
    // A real touch-style drag on the phone (Chromium only has a CDP touch path).
    if (kind === "android") {
      const cdp = await ctx.newCDPSession(page);
      const y0 = await page.evaluate(() => scrollY);
      await cdp.send("Input.synthesizeScrollGesture", { x: 200, y: 600, yDistance: -500, speed: 1200 });
      await sleep(400);
      check(W("a finger swipe still scrolls the page"), (await page.evaluate(() => scrollY)) > y0 + 100);
    }
  }
  check(W("the page scrolls with the snow on"), (await page.evaluate(() => scrollY)) > before + 300);
  await page.screenshot({ path: path.join(SHOTS, `${kind}-home-scrolled.png`) });
  check(W("no page errors"), errors.length === 0, errors.join(" | "));
  await browser.close();
}

async function bookingWalk(browserType, kind) {
  console.log(`\n=== ${kind}: booking with the snow on`);
  const browser = await browserType.launch();
  const { page, errors } = await newCtx(browser, kind);
  const W = (n) => `${kind}: ${n}`;
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.locator(".pf-snow").waitFor({ state: "attached" });
  await page.evaluate(() => {
    document.querySelector(".pf-snow").__pfSame = 1;
  });
  // Mobile redesign (2026-12): the homepage IS the booking calendar.
  await page.locator("[data-home-booker] .bk-time[data-available='1']").first().waitFor({ timeout: 20000 });
  // Playwright refuses a click when another element would receive it, so these clicks also prove nothing covers the calendar.
  const days = page.locator("[data-home-booker] .bk-day:not([disabled])");
  if ((await days.count()) > 1) await days.nth(1).click();
  await page.locator("[data-home-booker] .bk-time[data-available='1']").first().waitFor({ timeout: 20000 });
  const t = page.locator("[data-home-booker] .bk-time[data-available='1']").first();
  const time = await t.getAttribute("data-time");
  await t.click();
  check(W("a homepage calendar day and time can be tapped with the snow on"), (await page.locator("[data-home-booker] .bk-time[aria-pressed='true']").getAttribute("data-time")) === time);
  const note = "Fix a sticking door and hang two shelves";
  await page.locator("#bk-task").click();
  await page.keyboard.type(note, { delay: 5 });
  check(W("typing the job description works with the snow on"), (await page.locator("#bk-task").inputValue()) === note);
  await page.locator("#bk-task").blur();
  const taps = await tapsLandOnControls(page);
  check(W(`calendar, job and Continue: taps land on the controls (${taps.n} checked)`), taps.bad.length === 0, taps.bad.join(" | "));
  const low = await chromeAboveSnow(page);
  check(W("the sticky Continue bar stacks above the snow"), low.length === 0, low.join(" | "));
  await page.screenshot({ path: path.join(SHOTS, `${kind}-home-calendar.png`) });
  // Continue booking (a client-side navigation to /book/handyman).
  await page.locator('[data-home-booker] [data-action="continue-booking"]').click();
  await page.waitForURL(/\/book\/handyman/);
  await page.locator("[data-step-where]").waitFor({ timeout: 20000 });
  check(W("the same overlay carried over to the booking (no restart)"), await page.evaluate(() => document.querySelector(".pf-snow")?.__pfSame === 1));
  const manual = page.locator('button:has-text("Enter it manually"), button:has-text("Type it in"), .auth-fallback').first();
  if (!(await page.locator('input[aria-label="Street address"]').count()) && (await manual.count())) await manual.click();
  await page.locator('input[aria-label="Street address"]').fill("120 Wellwood Ave");
  await page.locator('input[aria-label="City"]').fill("Lindenhurst");
  await page.locator('input[aria-label="ZIP code"]').fill("11757");
  check(W("typing the address works"), (await page.locator('input[aria-label="ZIP code"]').inputValue()) === "11757");
  const taps2 = await tapsLandOnControls(page);
  check(W(`address step: taps land on the fields (${taps2.n} checked)`), taps2.bad.length === 0, taps2.bad.join(" | "));
  await page.screenshot({ path: path.join(SHOTS, `${kind}-book-where.png`) });

  // The booker's first step too (a fresh start, so it opens on the calendar and job).
  await page.evaluate(() => localStorage.removeItem("pf_handyman_draft"));
  await page.goto(`${BASE}/book/handyman`, { waitUntil: "networkidle" });
  check(W("snow on the One-Time Visit booker"), (await page.locator(".pf-snow").count()) === 1);
  // Its first step is the job (the calendar follows a Google-verified address, unreachable in the jail).
  const chip = page.locator("[data-handyman-booker] .bk-chip").first();
  await chip.click();
  check(W("One-Time booker: a job chip can be tapped with the snow on"), (await chip.getAttribute("aria-pressed")) === "true");
  const box = page.locator("[data-handyman-booker] textarea").first();
  await box.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" and the hallway light flickers", { delay: 5 });
  check(W("One-Time booker: the job description takes typing"), (await box.inputValue()).includes("hallway light flickers"));
  const taps3 = await tapsLandOnControls(page);
  check(W(`One-Time booker: taps land on the controls (${taps3.n} checked)`), taps3.bad.length === 0, taps3.bad.join(" | "));
  await page.screenshot({ path: path.join(SHOTS, `${kind}-book-handyman.png`) });
  check(W("no page errors"), errors.length === 0, errors.join(" | "));
  await browser.close();
}

async function offCases(browserType, kind) {
  console.log(`\n=== ${kind}: where the snow must NOT show`);
  const browser = await browserType.launch();
  const W = (n) => `${kind}: ${n}`;

  const rm = await newCtx(browser, kind, { reducedMotion: "reduce" });
  await rm.page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await sleep(800);
  check(W("reduced motion: no snow at all"), (await rm.page.locator(".pf-snow").count()) === 0);
  await rm.page.screenshot({ path: path.join(SHOTS, `${kind}-reduced-motion.png`) });
  // Switching the preference on while a page is open removes it too.
  const live = await newCtx(browser, kind);
  await live.page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await live.page.locator(".pf-snow").waitFor({ state: "attached" });
  await live.page.emulateMedia({ reducedMotion: "reduce" });
  await sleep(500);
  check(W("turning reduced motion on removes the snow from an open page"), (await live.page.locator(".pf-snow").count()) === 0);

  // Signed out, /admin sends you to the customer /signin page (snow is right there), so sign in as the preview owner.
  const login = await fetch(`${API}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "owner@preview.test", password: "preview-owner-1" }) });
  const { token } = await login.json();
  check(W("preview owner signs in"), Boolean(token));
  await live.page.evaluate((t) => localStorage.setItem("token", t), token);
  for (const p of ["/admin", "/event"]) {
    await live.page.emulateMedia({ reducedMotion: "no-preference" });
    await live.page.goto(`${BASE}${p}`, { waitUntil: "networkidle" });
    await sleep(800);
    const where = new URL(live.page.url()).pathname;
    check(W(`no snow on the staff page ${p}`), where.startsWith(p) && (await live.page.locator(".pf-snow").count()) === 0, where);
  }

  // The date cutoff, with a fake clock (CSS animations do not use it).
  const at = async (iso) => {
    const c = await newCtx(browser, kind);
    await c.page.clock.install({ time: new Date(iso) });
    await c.page.goto(`${BASE}/`, { waitUntil: "networkidle" });
    await sleep(800);
    return c;
  };
  let c = await at("2027-03-19T23:59:00-04:00");
  check(W("11:59 PM March 19, 2027 (New York): snow on"), (await c.page.locator(".pf-snow").count()) === 1);
  // Left open past midnight: the 15-minute recheck switches it off.
  await c.page.clock.runFor(16 * 60 * 1000);
  await sleep(500);
  check(W("the same open page switches off by itself after midnight"), (await c.page.locator(".pf-snow").count()) === 0);
  c = await at("2027-03-20T00:00:30-04:00");
  check(W("12:00 AM March 20, 2027 (New York): no snow"), (await c.page.locator(".pf-snow").count()) === 0);
  await c.page.screenshot({ path: path.join(SHOTS, `${kind}-after-cutoff.png`) });
  c = await at("2027-03-20T04:30:00+09:00"); // Mar 19, 3:30 PM in New York
  check(W("a visitor whose own clock reads March 20 still gets snow while it is March 19 in New York"), (await c.page.locator(".pf-snow").count()) === 1);
  await browser.close();
}

(async () => {
  unit();
  await surfaceRun(chromium, "android");
  await surfaceRun(webkit, "iphone");
  await surfaceRun(chromium, "desktop");
  await bookingWalk(chromium, "android");
  await bookingWalk(webkit, "iphone");
  await bookingWalk(chromium, "desktop");
  await offCases(chromium, "android");
  await offCases(webkit, "iphone");
  await offCases(chromium, "desktop");
  console.log(`\n${failures ? `${failures} FAILED` : "ALL PASSED"} - screenshots in ${SHOTS}`);
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
