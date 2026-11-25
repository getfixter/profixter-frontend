/* eslint-disable @typescript-eslint/no-require-imports -- a plain Node script, like the other scripts/ */
/*
 * Communications against the REAL backend (the local preview stack): the
 * owner's daily workflow on a phone and on a desktop.
 *
 *   BackEnd:  node scripts/preview/start.js --reset --port 5066 --mongo-port 27566 --frontend http://localhost:3150
 *   FrontEnd: NEXT_PUBLIC_API_URL=http://localhost:5066 npm run build && npx next start -p 3150
 *   node scripts/smoke_comms_preview.js http://localhost:3150 http://localhost:5066
 *
 * Jail: only the two local origins are allowed. Texts go to the preview
 * outbox (faked Twilio); customer replies and delivery updates are simulated
 * through the preview-only /__preview/sms endpoints. Nothing leaves the machine.
 */
const { chromium, devices } = require("playwright");
const fs = require("fs");
const path = require("path");

const WEB = (process.argv[2] || "http://localhost:3150").replace(/\/$/, "");
const API = (process.argv[3] || "http://localhost:5066").replace(/\/$/, "");
const SHOTS = process.env.SHOTS_DIR || path.join(__dirname, "..", "..", "reports", "shots", "communications");
fs.mkdirSync(SHOTS, { recursive: true });

let passed = 0;
let failed = 0;
const check = (name, ok, extra = "") => {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !extra ? "" : `\n      ${extra}`}`);
};
const req = async (method, p, token, body) => {
  const r = await fetch(`${API}${p}`, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const outboxSms = async () => (await (await fetch(`${API}/__preview/outbox?limit=500`)).json()).items.filter((m) => m.channel === "sms");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const owner = (await req("POST", "/api/auth/login", null, { email: "owner@preview.test", password: "preview-owner-1" })).body.token;
  if (!owner) throw new Error("owner login failed");
  // The owner switches texting on (it is off until they do), with the "not monitored" auto-reply off.
  const st = await req("PUT", "/api/admin/comms/settings", owner, { manualSendingEnabled: true, bulkSendingEnabled: true, inboundAutoReply: "off" });
  check("Owner turns manual and bulk texting on (both start off)", st.status === 200, JSON.stringify(st.body));

  const blocked = [];
  const browser = await chromium.launch();
  async function open(viewport, mobile = false) {
    const ctx = await browser.newContext(mobile ? { ...devices["iPhone 13"], viewport } : { viewport });
    await ctx.addInitScript((t) => localStorage.setItem("token", t), owner);
    await ctx.route("**/*", (route) => {
      const u = route.request().url();
      if (u.startsWith(WEB) || u.startsWith(API) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue();
      blocked.push(u);
      return route.abort();
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e.message || e)));
    return { ctx, page, errors };
  }

  /* ============================================================== phone */
  const P = await open({ width: 390, height: 844 }, true);
  const page = P.page;
  await page.goto(`${WEB}/admin/communications`, { waitUntil: "domcontentloaded" });
  await page.locator("[data-inbox]").waitFor({ timeout: 30000 });
  check("Phone: Communications is in the bottom bar", await page.locator(".adm-bottomnav a[href='/admin/communications']").isVisible());
  const box = await page.locator("[data-inbox]").boundingBox();
  check("Phone: the inbox fills the screen above the tab bar (no page scroll needed)", box && box.y + box.height <= 844 - 50 + 2, JSON.stringify(box));
  await page.screenshot({ path: path.join(SHOTS, "phone-inbox-empty-390x844.png") });

  // 1. Find a customer who was never texted, by partial name.
  await page.locator("[data-inbox-search] input, input[type=search]").first().fill("Customer 03");
  await page.locator("[data-search-customer]").first().waitFor({ timeout: 15000 });
  check("Search finds a customer by partial name, even never texted", (await page.locator("[data-search-results]").innerText()).includes("Test Customer 03"));
  await page.locator("input[type=search]").first().fill("516-555-0103");
  await page.waitForTimeout(800);
  check("Search finds the same customer by phone written with dashes", (await page.locator("[data-search-results]").innerText()).includes("Test Customer 03"));
  await page.screenshot({ path: path.join(SHOTS, "phone-search-390x844.png") });

  // 3. Start a text from search: pick their number, see both numbers, send once.
  await page.locator("[data-search-text]").first().click();
  await page.locator("[data-sheet=comms-new] [data-new-phone]").first().waitFor({ timeout: 15000 });
  await page.locator("[data-new-start]").click();
  await page.locator("[data-composer]").waitFor({ timeout: 15000 });
  const to = await page.locator("[data-to]").innerText();
  const from = await page.locator("[data-line-fixed]").innerText();
  check("Composer shows the customer's number and the Profixter sender before sending", /\(516\) 555-0103/.test(to) && /\(555\) 010-0000/.test(from), `${to} / ${from}`);
  const before = (await outboxSms()).length;
  await page.locator("[data-composer-input]").fill("Hi, this is Profixter. Your Fixter can come Tuesday at 10. Does that work?");
  await page.locator("[data-composer-input]").focus();
  await page.waitForTimeout(300);
  const comp = await page.locator("[data-composer]").boundingBox();
  check("Phone: the composer stays on screen while typing", comp && comp.y + comp.height <= 844 + 1, JSON.stringify(comp));
  await page.screenshot({ path: path.join(SHOTS, "phone-compose-390x844.png") });
  await page.locator("[data-send]").dblclick();
  await page.locator("[data-thread] [data-status]").last().waitFor({ timeout: 20000 });
  await page.waitForURL(/[?&]c=/, { timeout: 10000 }).catch(() => {});
  await sleep(500);
  const sent = (await outboxSms()).slice(0, (await outboxSms()).length - before);
  check("Double-tap Send produces exactly one text, from the chosen Profixter number", sent.length === 1 && sent[0].to === "+15165550103" && sent[0].from === "+15550100000", JSON.stringify(sent.map((s) => [s.to, s.from])));
  const st1 = await page.locator("[data-thread] [data-status]").last().getAttribute("data-status");
  // Twilio answers "accepted" (the preview's fake says "sent"): either way, nobody claims delivery yet.
  check("Accepted by Twilio is not shown as delivered", ["queued", "sent"].includes(st1), st1);
  // The carrier confirms delivery.
  await req("POST", "/__preview/sms/status", null, { sid: sent[0].sid, status: "delivered" });
  await page.locator("[data-thread] [data-status=delivered]").waitFor({ timeout: 15000 }).catch(() => {});
  check("The delivery result appears without a reload", (await page.locator("[data-thread] [data-status=delivered]").count()) === 1);

  // 4. The customer replies: same thread, live.
  await req("POST", "/__preview/sms/inbound", null, { from: "+15165550103", body: "Tuesday at 10 works, thanks!" });
  await page.locator("[data-thread] [data-kind=customer]").waitFor({ timeout: 15000 }).catch(() => {});
  check("The customer's reply appears in the same thread without refreshing", (await page.locator("[data-thread]").innerText()).includes("Tuesday at 10 works"));
  await page.screenshot({ path: path.join(SHOTS, "phone-thread-390x844.png") });
  const comp2 = await page.locator("[data-composer]").boundingBox();
  const nav = await page.locator(".adm-bottomnav").boundingBox();
  check("Phone: the composer sits right above the tab bar (no wasted gap)", comp2 && nav && Math.abs(nav.y - (comp2.y + comp2.height)) <= 12, JSON.stringify({ comp2, nav }));

  // Back to the list; a reply from another customer shows up unread, live.
  await page.locator("[data-thread-back]").click();
  await page.locator("[data-inbox-list]").waitFor();
  await req("POST", "/__preview/sms/inbound", null, { from: "+15165550104", body: "Can someone look at my leaking faucet?" });
  await page.locator("[data-conversation][data-unread]").first().waitFor({ timeout: 15000 }).catch(() => {});
  check("A new reply appears in the list as unread without refreshing", (await page.locator("[data-conversation][data-unread]").count()) >= 1 && (await page.locator("[data-inbox-list]").innerText()).includes("leaking faucet"));
  await page.screenshot({ path: path.join(SHOTS, "phone-inbox-unread-390x844.png") });
  await page.locator("[data-conversation][data-unread]").first().click();
  await page.locator("[data-thread]").waitFor();
  await page.waitForTimeout(1500);
  const unreadAfter = (await req("GET", "/api/admin/comms/conversations?filter=unread", owner)).body.items.filter((c) => c.phone === "+15165550104").length;
  check("Opening the conversation marks it read", unreadAfter === 0);

  // 6. Note, assign, archive, reopen from the thread menu.
  await page.locator("[data-mode-note]").click();
  await page.locator("[data-composer-input]").fill("Sent to Mike for a quote.");
  await page.locator("[data-send]").click();
  await page.locator("[data-thread] [data-kind=note]").waitFor({ timeout: 10000 });
  check("An internal note is added (and labelled never sent)", (await page.locator("[data-thread] [data-kind=note]").innerText()).includes("never sent"));
  await page.locator("[data-thread-menu]").click();
  await page.getByText("Assign to…", { exact: false }).click();
  await page.locator("[data-sheet=comms-assign] [data-assign-to]").first().click();
  await page.waitForTimeout(800);
  check("The conversation is assigned", /Assigned to/.test(await page.locator("[data-thread] header").innerText()));
  await page.locator("[data-thread-menu]").click();
  await page.getByText("Archive", { exact: true }).click();
  await page.waitForTimeout(800);
  const archived = (await req("GET", "/api/admin/comms/conversations?filter=archived", owner)).body.items.some((c) => c.phone === "+15165550104");
  check("The conversation is archived", archived);
  await req("POST", "/__preview/sms/inbound", null, { from: "+15165550104", body: "Also the bathroom fan." });
  const back = (await req("GET", "/api/admin/comms/conversations?filter=all", owner)).body.items.find((c) => c.phone === "+15165550104");
  check("A new reply brings the archived conversation back", back && !back.archived && back.unreadCount >= 1);

  // A customer who turned service texts off: the real reason, no Send.
  await page.locator("[data-thread-back]").click();
  await page.locator("input[type=search]").first().fill("Customer 07");
  await page.locator("[data-search-text]").first().click();
  await page.locator("[data-new-start]").click();
  await page.locator("[data-send-blocked]").waitFor({ timeout: 15000 });
  check("Texting someone who turned service texts off shows the real reason and no Send", /turned service texts off/.test(await page.locator("[data-send-blocked]").innerText()) && (await page.locator("[data-send]").isDisabled()));
  await page.locator("[data-thread-back]").click();

  // 5. An unknown number: shows up, then linked explicitly.
  await req("POST", "/__preview/sms/inbound", null, { from: "+16315559876", body: "Hi, it's Tess from the open house" });
  await page.locator("[data-filter=unmatched]").click();
  await page.locator("[data-inbox-list]").getByText("Tess from the open house").waitFor({ timeout: 15000 });
  check("A text from an unknown number appears under Unknown numbers", true);
  await page.locator("[data-inbox-list] [data-conversation]").first().click();
  await page.locator("[data-details-toggle]").click();
  await page.locator("[data-sheet=comms-details] [data-link-open]").click();
  await page.locator("[data-link-search]").fill("Customer 06");
  const option = page.locator("[data-sheet=comms-link] label", { hasText: "Test Customer 06" }).locator("[data-link-option]");
  await option.waitFor({ timeout: 10000 });
  await option.check();
  await page.locator("[data-link-confirm]").click();
  await page.waitForTimeout(1500);
  const linked = (await req("GET", "/api/admin/comms/conversations?filter=all", owner)).body.items.find((c) => c.phone === "+16315559876");
  check("The unknown number is linked to the chosen customer only after an explicit choice", linked && linked.linkState === "linked" && /Customer 06/.test(linked.name));
  await page.keyboard.press("Escape");

  // Search message history and open the matching message.
  await page.locator("[data-thread-back]").click().catch(() => {});
  await page.locator("[data-filter=all]").click().catch(() => {});
  await page.locator("input[type=search]").first().fill("faucet");
  await page.locator("[data-search-message]").first().waitFor({ timeout: 15000 });
  await page.locator("[data-search-message]").first().click();
  await page.locator("[data-thread]").waitFor();
  await page.waitForTimeout(800);
  check("Message search opens the thread at the matching message", (await page.locator(".cx-highlight").count()) >= 1 || (await page.locator("[data-thread]").innerText()).includes("leaking faucet"));
  check("No page errors on the phone", P.errors.length === 0, P.errors.join(" | "));
  await P.ctx.close();

  /* ============================================================ desktop */
  const D = await open({ width: 1440, height: 900 });
  // Import Profixter's automated-text history so threads show automation (owner, Settings).
  await D.page.goto(`${WEB}/admin/communications?tab=settings`, { waitUntil: "domcontentloaded" });
  await D.page.locator("[data-comms-settings]").waitFor({ timeout: 30000 });
  await D.page.locator("[data-import-start=sms_mirror]").click();
  await D.page.getByRole("button", { name: "Start import" }).click();
  for (let i = 0; i < 30; i++) {
    const s = (await req("GET", "/api/admin/comms/settings", owner)).body.imports.find((x) => x.source === "sms_mirror");
    if (s?.status === "done") break;
    await sleep(3000);
  }
  const mirror = (await req("GET", "/api/admin/comms/settings", owner)).body.imports.find((x) => x.source === "sms_mirror");
  check("Owner imports Profixter's automated-text history (resumable job finishes)", mirror.status === "done" && mirror.counts.inserted > 0, JSON.stringify(mirror));
  await D.page.screenshot({ path: path.join(SHOTS, "desktop-settings-1440x900.png"), fullPage: false });

  await D.page.goto(`${WEB}/admin/communications`, { waitUntil: "domcontentloaded" });
  await D.page.locator("[data-inbox-list] [data-conversation]").first().waitFor({ timeout: 30000 });
  await D.page.locator("[data-inbox-list]").getByText("Test Customer 03").first().click();
  await D.page.locator("[data-details]").waitFor({ timeout: 15000 });
  check("Desktop: list, thread and customer details side by side", (await D.page.locator(".cx-list").isVisible()) && (await D.page.locator("[data-thread]").isVisible()) && (await D.page.locator("[data-details]").isVisible()));
  await D.page.screenshot({ path: path.join(SHOTS, "desktop-inbox-1440x900.png") });

  // 2. Full history with source labels and older entries.
  await D.page.locator("[data-timeline-open]").click();
  await D.page.locator("[data-timeline] li").first().waitFor({ timeout: 15000 });
  const tl = await D.page.locator("[data-sheet=comms-timeline]").innerText();
  check("Customer history shows texts with source labels and the range on record", /History on record/.test(tl) && (/Automated/.test(tl) || /Profixter/.test(tl)));
  await D.page.locator("[data-timeline-channel=sms]").click();
  await D.page.waitForTimeout(800);
  await D.page.screenshot({ path: path.join(SHOTS, "desktop-history-1440x900.png") });
  await D.page.keyboard.press("Escape");

  // 7-8. Bulk: select, preview the exact audience and exclusions, confirm, results.
  await D.page.goto(`${WEB}/admin/communications?tab=bulk`, { waitUntil: "domcontentloaded" });
  await D.page.locator("[data-bulk-new]").click();
  await D.page.locator("[data-bulk-audience=selected]").click();
  for (const q of ["Customer 01", "Customer 02", "Customer 07"]) {
    await D.page.locator("[data-bulk-search]").fill(q);
    await D.page.locator("[data-bulk-add]").first().waitFor({ timeout: 10000 });
    await D.page.locator("[data-bulk-add]").first().click();
  }
  await D.page.locator("[data-bulk-body]").fill("Hi {firstName}, we have openings Friday. Reply to book.");
  await D.page.locator("[data-bulk-preview]").click();
  await D.page.locator("[data-bulk-review]").waitFor({ timeout: 30000 });
  const eligible = Number(await D.page.locator("[data-bulk-eligible]").innerText());
  const excl = await D.page.locator("[data-bulk-exclusions]").innerText().catch(() => "");
  check("Bulk preview shows the exact audience, exclusions with reasons, and personalised text", eligible === 2 && /turned service texts off/.test(excl) && /Hi Test, we have openings Friday/.test(await D.page.locator("[data-bulk-sample]").first().innerText()), `eligible=${eligible} excl=${excl}`);
  await D.page.screenshot({ path: path.join(SHOTS, "desktop-bulk-preview-1440x900.png") });
  await D.page.locator("[data-bulk-later]").check();
  const later = new Date(Date.now() + 3 * 3600e3);
  const pad = (n) => String(n).padStart(2, "0");
  const ny = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(later);
  const g = Object.fromEntries(ny.map((x) => [x.type, x.value]));
  await D.page.locator("[data-bulk-at]").fill(`${g.year}-${g.month}-${g.day}T${pad(Number(g.hour) % 24)}:${g.minute}`);
  await D.page.locator("[data-bulk-confirm-open]").click();
  await D.page.getByRole("button", { name: "Schedule" }).last().click();
  await D.page.locator("[data-bulk-detail]").waitFor({ timeout: 20000 });
  check("A bulk text is scheduled for later in New York time", /Scheduled/.test(await D.page.locator("[data-bulk-detail]").innerText()));
  // 8. Cancel pending sends: nothing goes out.
  const outBefore = (await outboxSms()).length;
  await D.page.locator("[data-bulk-cancel]").click();
  await D.page.getByRole("button", { name: "Cancel bulk text" }).last().click();
  await D.page.waitForTimeout(1500);
  check("Canceling a scheduled bulk text cancels every pending recipient", /Canceled/.test(await D.page.locator("[data-bulk-detail]").innerText()) && (await outboxSms()).length === outBefore);
  await D.page.screenshot({ path: path.join(SHOTS, "desktop-bulk-canceled-1440x900.png") });
  check("No page errors on the desktop", D.errors.length === 0, D.errors.join(" | "));
  await D.ctx.close();

  // The jail aborts everything else; the site's analytics tags are the only thing it should meet.
  const unexpected = blocked.filter((u) => !/^https:\/\/(www\.googletagmanager\.com|connect\.facebook\.net|www\.google-analytics\.com|bat\.bing\.com|analytics\.tiktok\.com|ct\.pinterest\.com|static\.ads-twitter\.com|cdn\.oaistatic\.com|chatgpt\.com)\//.test(u));
  check("Nothing left the two local origins (only analytics tags were attempted, and blocked)", unexpected.length === 0, unexpected.slice(0, 5).join(", "));
  await browser.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
