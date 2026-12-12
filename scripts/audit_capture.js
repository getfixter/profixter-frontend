/* eslint-disable @typescript-eslint/no-require-imports -- a plain Node script, like the other scripts/ */
/*
 * Design audit capture: phone (or desktop) viewport frames of every key customer
 * screen, signed out and signed in, plus menus and popups. LOCAL PREVIEW STACK
 * ONLY - the network is jailed to the site and API origins given.
 *
 *   node scripts/audit_capture.js <site> <api> <outDir> [phone|desktop|iphone]
 */
const { chromium, webkit, devices } = require("playwright");
const fs = require("fs");
const path = require("path");

const SITE = (process.argv[2] || "http://localhost:3178").replace(/\/$/, "");
const API = (process.argv[3] || "http://localhost:5078").replace(/\/$/, "");
const OUT = process.argv[4] || path.join(process.cwd(), "shots", "audit");
const KIND = process.argv[5] || "phone";
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function token(email, password) {
  const r = await fetch(`${API}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.77" }, body: JSON.stringify({ email, password }) });
  return (await r.json()).token || "";
}

(async () => {
  const engine = KIND === "iphone" ? webkit : chromium;
  const browser = await engine.launch();
  const ctxOpts = KIND === "desktop" ? { viewport: { width: 1440, height: 900 } } : KIND === "iphone" ? devices["iPhone 13"] : devices["Pixel 7"];
  const make = async (tok) => {
    const ctx = await browser.newContext(ctxOpts);
    await ctx.addInitScript((t) => {
      try {
        localStorage.setItem("pf_trackers_allow_host", "1");
        if (t) localStorage.setItem("token", t);
      } catch {}
    }, tok || "");
    const page = await ctx.newPage();
    await page.route((u) => !u.toString().startsWith(SITE) && !u.toString().startsWith(API), (r) => r.abort());
    return { ctx, page };
  };
  const frames = async (page, name, n = 2) => {
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await sleep(300);
    for (let i = 0; i < n; i++) {
      await page.screenshot({ path: path.join(OUT, `${name}-${i + 1}.png`) });
      const more = await page.evaluate(() => {
        const before = scrollY;
        window.scrollTo({ top: before + innerHeight * 0.85, behavior: "instant" });
        return scrollY > before;
      });
      if (!more) break;
      await sleep(350);
    }
  };
  const visit = async (page, url, name, n = 2) => {
    await page.goto(SITE + url, { waitUntil: "networkidle" }).catch(() => {});
    await sleep(900);
    await frames(page, name, n);
  };

  // Signed out.
  {
    const { ctx, page } = await make("");
    await visit(page, "/", "home", 4);
    await page.goto(SITE + "/", { waitUntil: "networkidle" });
    const menu = page.locator('header button[aria-label*="enu"]').first();
    if (await menu.isVisible().catch(() => false)) {
      await menu.click();
      await sleep(500);
      await page.screenshot({ path: path.join(OUT, "menu-1.png") });
      await page.keyboard.press("Escape");
    }
    await page.locator("#bk-task").fill("Fix two loose cabinet doors and a sticky drawer");
    await page.locator('[data-home-booker] [data-action="continue-booking"]').click();
    await page.waitForURL(/book\/handyman/);
    await sleep(1200);
    await frames(page, "book-2-where", 2);
    const manual = page.locator('button:has-text("Enter it manually"), button:has-text("Type it in"), .auth-fallback').first();
    if (!(await page.locator('input[aria-label="Street address"]').count()) && (await manual.count())) await manual.click();
    await page.locator('input[aria-label="Street address"]').fill("120 Wellwood Ave");
    await page.locator('input[aria-label="City"]').fill("Lindenhurst");
    await page.locator('input[aria-label="ZIP code"]').fill("11757");
    await page.locator('[data-action="continue-where"]').click();
    await sleep(1200);
    await frames(page, "book-3-account", 1);
    await page.locator('[data-action="create-account"]').click();
    await sleep(1500);
    await frames(page, "signup", 1);
    await visit(page, "/signin", "signin", 1);
    await page.locator('[data-action="password-signin"]').click().catch(() => {});
    await sleep(500);
    await page.screenshot({ path: path.join(OUT, "signin-password-1.png") });
    await visit(page, "/forgot-password", "forgot", 1);
    await visit(page, "/membership/plans", "plans", 4);
    await visit(page, "/join?plan=plus", "join", 2);
    await visit(page, "/gift", "gift", 2);
    await visit(page, "/services", "services", 2);
    await visit(page, "/locations", "locations", 1);
    await visit(page, "/about", "about", 1);
    await visit(page, "/tip", "tip", 1);
    await visit(page, "/book/free", "book-free", 2);
    // Chat open.
    await page.goto(SITE + "/", { waitUntil: "networkidle" });
    const chat = page.locator('button[aria-label="Questions? Chat with Profixter"]');
    if (await chat.count()) {
      await chat.click();
      await sleep(700);
      await page.screenshot({ path: path.join(OUT, "chat-1.png") });
    }
    await ctx.close();
  }

  // Signed in: member (customer01).
  {
    const tok = (await token("customer01@example.test", "preview-customer-1")) || (await token("customer01@example.test", "preview-customer-2"));
    const { ctx, page } = await make(tok);
    await visit(page, "/", "member-home", 2);
    await page.goto(SITE + "/", { waitUntil: "networkidle" });
    await page.locator("#bk-task").fill("Replace a bathroom faucet cartridge");
    await page.locator('[data-home-booker] [data-action="continue-booking"]').click();
    await page.waitForURL(/book\/handyman/);
    await sleep(2000);
    await frames(page, "member-book-a", 2);
    const cont = page.locator('[data-handyman-booker] [data-action="continue-booking"]');
    if (await cont.count()) {
      await cont.first().click();
      await sleep(1500);
    }
    await frames(page, "member-book-service", 2);
    const opt = page.locator('[data-option="member"]');
    if (await opt.count()) {
      await opt.click();
      await sleep(1500);
    }
    await frames(page, "member-book-review", 2);
    await visit(page, "/account", "account", 4);
    for (const tab of ["plan", "visits", "profile"]) await visit(page, `/account?tab=${tab}`, `account-${tab}`, 2);
    await page.goto(SITE + "/account", { waitUntil: "networkidle" });
    await sleep(800);
    const change = page.locator('[data-action="change-plan"]').first();
    if (await change.count()) {
      await change.click();
      await sleep(1200);
      await page.locator('[data-plan-option="premium"]').click().catch(() => {});
      await sleep(1500);
      await page.screenshot({ path: path.join(OUT, "sheet-change-plan-1.png") });
      await page.keyboard.press("Escape");
    }
    await page.goto(SITE + "/account", { waitUntil: "networkidle" });
    await sleep(800);
    const resched = page.locator('[data-action="reschedule-visit"]').first();
    if (await resched.count()) {
      await resched.click();
      await sleep(1800);
      await page.screenshot({ path: path.join(OUT, "sheet-reschedule-1.png") });
      await page.keyboard.press("Escape");
    }
    await visit(page, "/projects", "projects", 1);
    await ctx.close();
  }

  // Admin (owner): jobs.
  {
    const tok = await token("owner@preview.test", "preview-owner-1");
    const { ctx, page } = await make(tok);
    await visit(page, "/admin", "admin-home", 2);
    await visit(page, "/admin/jobs?view=tomorrow", "admin-jobs", 2);
    const row = page.locator("[data-job-row]").first();
    if (await row.count()) {
      await row.click();
      await sleep(1500);
      await page.screenshot({ path: path.join(OUT, "admin-job-1.png") });
    }
    if (process.env.AUDIT_ADMIN_ALL) {
      for (const [route, name] of [["/admin/customers", "admin-customers"], ["/admin/communications", "admin-messages"], ["/admin/schedule", "admin-schedule"], ["/admin/more", "admin-more"], ["/admin/overview", "admin-overview"], ["/admin/referrals", "admin-referrals"], ["/admin/projects", "admin-projects"], ["/admin/team", "admin-team"]]) {
        await visit(page, route, name, 1).catch((e) => console.log("skip", route, e.message.slice(0, 80)));
      }
    }
    await ctx.close();
  }
  await browser.close();
  console.log("captured to", OUT);
})();
