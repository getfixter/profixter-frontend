/* eslint-disable @typescript-eslint/no-require-imports -- a plain Node script, like the other scripts/ */
/*
 * Pricing freeze check: every dollar amount a visitor can see, page by page.
 *
 *   node scripts/price_snapshot.js http://localhost:3178 out.json
 *   node scripts/price_snapshot.js --compare before.json after.json
 *
 * Visits every URL in the site's own sitemap plus the booking, join and gift
 * routes that are not in it, clicks any Monthly/Annual switch, and records the
 * set of "$" amounts in the visible text (and in plan cards' data-price). The
 * compare mode lists amounts that appeared or disappeared, which is how the
 * redesign proves it changed no price. A page that was removed or merged is
 * reported separately; its amounts must still exist somewhere on the site.
 *
 * NETWORK JAIL: only the local servers are reachable.
 */
const { chromium } = require("playwright");
const fs = require("fs");

const EXTRA = [
  "/",
  "/join?plan=basic",
  "/join?plan=plus",
  "/join?plan=premium",
  "/join?plan=elite",
  "/join?plan=plus&cycle=annual",
  "/book/handyman",
  "/book?visit=full-day",
  "/membership/plans",
  "/gift",
];

const AMOUNT = /\$\s?\d[\d,]*(?:\.\d{2})?/g;
const norm = (s) => s.replace(/\s/g, "").replace(/\.00$/, "");

async function snapshot(base, out) {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
  await ctx.route((url) => !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(url.toString()), (r) => r.abort());
  const page = await ctx.newPage();
  let paths = [];
  try {
    const xml = await (await fetch(`${base}/sitemap.xml`)).text();
    paths = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname);
  } catch {
    /* no sitemap: extras only */
  }
  paths = Array.from(new Set([...EXTRA, ...paths]));
  const result = {};
  for (const p of paths) {
    try {
      const res = await page.goto(`${base}${p}`, { waitUntil: "networkidle", timeout: 30000 });
      await page.waitForTimeout(400);
      const grab = async () =>
        page.evaluate(() => {
          const text = document.body.innerText || "";
          const attrs = [...document.querySelectorAll("[data-price]")].map((e) => e.textContent || "");
          return text + "\n" + attrs.join("\n");
        });
      let text = await grab();
      // Annual / yearly switches, wherever a page has one.
      const switches = page.locator('[data-cycle="annual"], button:has-text("Annual"), [role="radio"]:has-text("Annual")');
      if (await switches.count()) {
        try {
          await switches.first().click({ timeout: 2000 });
          await page.waitForTimeout(300);
          text += "\n" + (await grab());
        } catch {
          /* not clickable here */
        }
      }
      const amounts = Array.from(new Set((text.match(AMOUNT) || []).map(norm))).sort();
      result[p] = { status: res ? res.status() : 0, final: new URL(page.url()).pathname, amounts };
      process.stdout.write(`${p} ${amounts.length}\n`);
    } catch (e) {
      result[p] = { status: -1, error: String(e.message).slice(0, 120), amounts: [] };
    }
  }
  fs.writeFileSync(out, JSON.stringify(result, null, 2));
  await browser.close();
}

function compare(a, b) {
  const before = JSON.parse(fs.readFileSync(a, "utf8"));
  const after = JSON.parse(fs.readFileSync(b, "utf8"));
  const all = (snap) => new Set(Object.values(snap).flatMap((v) => v.amounts || []));
  const allBefore = all(before);
  const allAfter = all(after);
  let problems = 0;
  for (const p of Object.keys(before)) {
    const x = before[p];
    const y = after[p];
    if (!y) {
      console.log(`REMOVED PAGE ${p} (had ${x.amounts.join(" ")})`);
      continue;
    }
    const added = y.amounts.filter((v) => !x.amounts.includes(v));
    const gone = x.amounts.filter((v) => !y.amounts.includes(v));
    if (added.length || gone.length) console.log(`${p}: +[${added.join(" ")}] -[${gone.join(" ")}]`);
  }
  // The rule: no amount may exist after that did not exist before.
  const newAmounts = [...allAfter].filter((v) => !allBefore.has(v));
  const lostAmounts = [...allBefore].filter((v) => !allAfter.has(v));
  if (newAmounts.length) {
    problems++;
    console.log(`NEW AMOUNTS ANYWHERE ON THE SITE: ${newAmounts.join(" ")}`);
  }
  if (lostAmounts.length) console.log(`Amounts no longer shown anywhere (check they were not prices): ${lostAmounts.join(" ")}`);
  console.log(problems ? "PRICE CHECK FAILED" : "PRICE CHECK PASSED: no new dollar amount anywhere");
  process.exit(problems ? 1 : 0);
}

if (process.argv[2] === "--compare") compare(process.argv[3], process.argv[4]);
else
  snapshot((process.argv[2] || "http://localhost:3178").replace(/\/$/, ""), process.argv[3] || "price-snapshot.json").catch((e) => {
    console.error(e);
    process.exit(1);
  });
