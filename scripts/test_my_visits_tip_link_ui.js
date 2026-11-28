/* eslint-disable @typescript-eslint/no-require-imports -- a plain Node script, like the other scripts/ */
/*
 * My Visits "Leave a tip" (2026-11-27), in a real browser.
 *
 * The button on a completed visit used to be the old static Stripe Payment
 * Link, whose payments never reach the website's Tips view (a customer's $50
 * tip went missing that way on 2026-11-25). It must now be the attributed
 * Profixter link the server issued for that visit, and the bare Profixter
 * /tip page when the server gave none. Never buy.stripe.com.
 *
 *   npx next start -p 3116      (after TURBOPACK_ROOT=... npm run build)
 *   node scripts/test_my_visits_tip_link_ui.js http://localhost:3116
 *
 * FULL NETWORK JAIL: every URL with /api/ in its path, on any host
 * (api.profixter.com included), is answered here; everything else that is not
 * the local server is aborted and must stay empty. Fake people only.
 */
const { chromium } = require("playwright");

const BASE = (process.argv[2] || "http://localhost:3116").replace(/\/$/, "");
const CUSTOMER = { _id: "c1", userId: "PF-C1", name: "Gwen Example", email: "gwen@example.test", phone: "5550100", role: "customer", addresses: [] };
const SIGNED = "https://www.profixter.com/tip?t=sealed-token-for-v2";
const BOOKINGS = [
  { _id: "v1", bookingNumber: "1001", date: "2026-11-24T13:00:00.000Z", status: "Completed", service: "Membership visit", address: "1 Test Street", tipUrl: SIGNED },
  { _id: "v2", bookingNumber: "1002", date: "2026-11-25T20:30:00.000Z", status: "Completed", service: "Membership visit", address: "1 Test Street" },
  { _id: "v3", bookingNumber: "1003", date: "2026-11-26T20:30:00.000Z", status: "Completed", service: "Membership visit", address: "1 Test Street", tipUrl: "https://buy.stripe.com/eVq8wO3W98O03NL3ASawo00" },
];

const results = [];
function check(name, pass, detail = "") {
  results.push({ name, pass: !!pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? "  :: " + detail : ""}`);
}

(async () => {
  const browser = await chromium.launch();
  const blocked = [];
  for (const width of [390, 1280]) {
    console.log(`\n--- My Visits at ${width}px ---`);
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, isMobile: width < 700, hasTouch: width < 700 });
    await ctx.addInitScript(() => localStorage.setItem("token", "ui-token"));
    await ctx.route("**/*", (route) => {
      const req = route.request();
      const u = new URL(req.url());
      const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "Authorization,Content-Type", "access-control-allow-methods": "GET,PUT,POST,OPTIONS" };
      if (u.pathname.includes("/api/")) {
        if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
        const json = (body) => route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify(body) });
        if (u.pathname === "/api/auth/me") return json(CUSTOMER);
        if (u.pathname === "/api/bookings") return json(BOOKINGS);
        return json([]);
      }
      if (u.origin === BASE) return route.continue();
      blocked.push(u.origin + u.pathname);
      return route.abort();
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${BASE}/book#your-visits`, { waitUntil: "networkidle" });
    await page.waitForTimeout(1500);
    // The list opens on Active; completed visits are under Completed.
    await page.locator("#your-visits button", { hasText: /^Completed/ }).first().click();
    await page.waitForTimeout(400);
    const links = page.locator("[data-tip-link=account]");
    const hrefs = await links.evaluateAll((els) => els.map((el) => el.getAttribute("href")));
    check("every completed visit offers Leave a tip", hrefs.length === 3, JSON.stringify(hrefs));
    check("the server's attributed link is used as is", hrefs.includes(SIGNED), JSON.stringify(hrefs));
    check("no server link falls back to the Profixter tip page", hrefs.filter((h) => h === "/tip").length === 2, JSON.stringify(hrefs));
    check("no tip button points at Stripe", !hrefs.some((h) => /stripe\.com/.test(String(h))), JSON.stringify(hrefs));
    check("no page errors", errors.length === 0, errors.join("; "));
    await ctx.close();
  }
  await browser.close();
  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed${blocked.length ? `; ${blocked.length} external requests aborted` : ""}`);
  process.exit(failed.length ? 1 : 0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
