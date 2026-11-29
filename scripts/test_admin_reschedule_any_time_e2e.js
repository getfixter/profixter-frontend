/* eslint-disable @typescript-eslint/no-require-imports -- a plain Node script, like the other scripts/ */
/*
 * Reschedule "Any time" (2026-11-28), end to end in a real browser, against
 * the LOCAL PREVIEW stack only (BackEnd scripts/preview/start.js: invented
 * data, every outbound effect impossible). Phone and desktop.
 *
 *   node scripts/preview/start.js --reset --port 5077 --frontend http://localhost:3177   (BackEnd)
 *   NEXT_PUBLIC_API_URL=http://localhost:5077 npm run build && npx next start -p 3177        (FrontEnd)
 *   node scripts/test_admin_reschedule_any_time_e2e.js http://localhost:3177 http://localhost:5077
 *
 * For each width a preview member books a visit through the customer booking
 * endpoint, then the owner, in Admin:
 *   1. opens Reschedule: "Available spots" is the default;
 *   2. switches to Any time: the Fixter and 90 minutes are kept by default;
 *   3. picks a time over that Fixter's other visit: the conflict is listed and
 *      Save is disabled; the booking is untouched;
 *   4. picks a free time, which another visit then takes before Save: the
 *      server refuses, the conflict is shown, the booking is untouched;
 *   5. picks a custom evening minute and saves: the booking moves, keeps its
 *      Fixter, length and number, and shows "Custom time".
 *
 * NETWORK JAIL: only the two local servers are reachable; anything else is
 * aborted and listed. The API refuses to start against anything but local data.
 */
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

const BASE = (process.argv[2] || "http://localhost:3177").replace(/\/$/, "");
const API = (process.argv[3] || "http://localhost:5077").replace(/\/$/, "");
const SHOTS = process.env.SHOTS_DIR || path.join(process.cwd(), "shots", "any-time");
fs.mkdirSync(SHOTS, { recursive: true });

const results = [];
function check(name, pass, detail = "") {
  results.push({ name, pass: !!pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? "  :: " + detail : ""}`);
}

async function api(token, method, p, body) {
  const headers = { "content-type": "application/json" };
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(`${API}${p}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}
async function login(email, password) {
  const res = await api(null, "POST", "/api/auth/login", { email, password });
  if (!res.body.token) throw new Error(`login ${email}: ${res.status} ${JSON.stringify(res.body).slice(0, 200)}`);
  return res.body.token;
}
const ymdNY = (d) => new Date(d).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const hmNY = (d) => new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(d));
function addDays(ymd, n) {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const today = ymdNY(new Date());

/** A member visit through the customer endpoint (the customer calendar's own route). */
async function customerBooks(token, me, offset) {
  for (let d = offset; d < offset + 12; d += 1) {
    const day = addDays(today, d);
    for (const time of ["08:00", "10:00", "13:00", "11:00", "14:00", "09:00"]) {
      const form = new FormData();
      form.append("service", "Fix a squeaky door (Any time test)");
      form.append("note", "The front door squeaks (Any time test).");
      form.append("date", new Date(`${day}T${time}:00-05:00`).toISOString());
      form.append("requestedDate", day);
      form.append("requestedTime", time);
      form.append("addressId", String(me.addresses[0]._id));
      form.append("clientRequestId", `anytime-${Date.now()}-${Math.random().toString(36).slice(2)}`);
      const res = await fetch(`${API}/api/bookings`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: form });
      const body = await res.json().catch(() => ({}));
      if (res.status === 201 || res.status === 200) return body.booking || body;
    }
  }
  throw new Error("the member could not book any open time");
}

/** The first day from `from` on which this Fixter has nothing at time..time+minutes (the server's own check). */
async function freeDay(owner, techId, from, time, minutes, excludeId) {
  for (let i = 0; i < 40; i += 1) {
    const day = addDays(from, i);
    const sc = await api(owner, "GET", `/api/admin/visits/schedule-check?date=${day}&time=${time}&durationMinutes=${minutes}&excludeBookingId=${excludeId}`);
    const tech = (sc.body.technicians || []).find((t) => t.id === techId);
    if (tech && !tech.conflicts.length) return day;
  }
  throw new Error(`no free day for ${time}`);
}

async function job(owner, id) {
  return (await api(owner, "GET", `/api/admin/jobs/${id}`)).body.job;
}

/** Another active visit of this Fixter on that day, or one made for the test. */
async function otherVisitOf(owner, techId, excludeId) {
  const from = addDays(today, 1);
  const to = addDays(today, 30);
  const list = await api(owner, "GET", `/api/admin/jobs?view=range&from=${from}&to=${to}&limit=200`);
  const rows = (list.body.rows || []).filter(
    (r) => r.id !== excludeId && r.technician?.id === techId && ["Pending", "Confirmed"].includes(r.status) && r.type !== "full_day" && r.date
  );
  return rows[0] || null;
}

(async () => {
  const owner = await login("owner@preview.test", "preview-owner-1");
  const member = await login("customer01@example.test", "preview-customer-1");
  const me = (await api(member, "GET", "/api/auth/me")).body;
  if (!me?.addresses?.length) throw new Error("the preview member has no address");
  // A member may hold two upcoming visits per home: the member cancels their seeded ones first (preview data only).
  const mine = (await api(member, "GET", "/api/bookings")).body;
  for (const b of Array.isArray(mine) ? mine : mine.bookings || []) {
    if (["Pending", "Confirmed"].includes(b.status) && new Date(b.date) > new Date()) await api(member, "POST", `/api/bookings/${b._id}/cancel`, {});
  }

  const browser = await chromium.launch();
  const blocked = [];
  let offset = 8;
  const moved = [];
  for (const [label, viewport] of [
    ["phone", { width: 390, height: 844 }],
    ["desktop", { width: 1280, height: 900 }],
  ]) {
    console.log(`\n--- ${label} (${viewport.width}px) ---`);
    const created = await customerBooks(member, me, offset);
    offset += 2;
    const found = await api(owner, "POST", "/api/admin/jobs/search", { q: created.bookingNumber });
    const bookingId = (found.body.groups || []).flatMap((g) => g.rows).find((r) => r.bookingNumber === created.bookingNumber)?.id;
    if (!bookingId) throw new Error(`booking #${created.bookingNumber} not found in Admin`);
    let before = await job(owner, bookingId);
    check(`${label}: the member's calendar booking is a normal visit`, before && !before.customSchedule && before.technician?.id, JSON.stringify({ when: before?.date, tech: before?.technician?.name }));
    const techId = before.technician.id;
    const other = await otherVisitOf(owner, techId, bookingId);
    check(`${label}: the same Fixter has another visit to collide with`, !!other, other ? `#${other.bookingNumber} ${other.date}` : "none");

    const ctx = await browser.newContext({ viewport, isMobile: viewport.width < 700, hasTouch: viewport.width < 700 });
    await ctx.addInitScript((t) => localStorage.setItem("token", t), owner);
    await ctx.route("**/*", (route) => {
      const u = new URL(route.request().url());
      if (u.origin === BASE || u.origin === API || u.origin === BASE.replace("localhost", "127.0.0.1")) return route.continue();
      blocked.push(u.origin + u.pathname);
      return route.abort();
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${BASE}/admin/jobs/${bookingId}`, { waitUntil: "networkidle" });
    await page.locator("[data-job-more]").first().click();
    await page.getByRole("menuitem", { name: "Reschedule" }).click();
    const step = page.locator("[data-step=reschedule]");
    await step.waitFor();
    check(`${label}: Available spots is the default`, (await step.getAttribute("data-time-mode")) === "spots");
    await page.screenshot({ path: path.join(SHOTS, `${label}-1-available-spots.png`) });

    await page.locator("[data-time-mode-option=any_time]").click();
    check(`${label}: Any time opens the picker`, (await step.getAttribute("data-time-mode")) === "any_time" && (await page.locator("[data-any-time]").count()) === 1);
    await page.locator(`[data-technician="${techId}"]`).waitFor({ timeout: 15000 });
    const radio = page.locator(`[data-technician="${techId}"] input[type=radio]`);
    check(`${label}: the current Fixter is kept`, await radio.isChecked());
    check(`${label}: 90 minutes is kept`, (await page.locator("[data-input=duration]").inputValue()) === "90");

    // 3. Over the Fixter's other visit.
    const otherDay = ymdNY(other.date);
    const otherHM = hmNY(new Date(new Date(other.date).getTime() + 15 * 60000));
    await page.locator("[data-reschedule-date]").fill(otherDay);
    await page.locator("[data-input=manual-time]").fill(otherHM);
    await page.locator(`[data-technician="${techId}"] input[type=radio]`).check();
    await page.locator("[data-conflict]").waitFor({ timeout: 15000 });
    const conflictText = await page.locator("[data-conflict]").innerText();
    check(`${label}: a conflicting time lists the Fixter's visit`, conflictText.includes(`#${other.bookingNumber}`), conflictText.replace(/\s+/g, " ").slice(0, 160));
    check(`${label}: no double-booking is offered`, (await page.locator("[data-input=allow-double]").count()) === 0 && (await page.locator("[data-conflict-keep]").count()) === 1);
    const save = page.locator("[data-confirm=reschedule]");
    check(`${label}: Save is disabled over a conflict`, await save.isDisabled(), await save.innerText());
    await page.locator("[data-conflict]").scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(SHOTS, `${label}-2-conflict.png`) });
    let now = await job(owner, bookingId);
    check(`${label}: the booking is untouched after the conflict`, now.date === before.date && now.technician?.id === techId && !now.customSchedule && now.updatedAt === before.updatedAt);

    // 4. A free time that another visit takes before Save: the server refuses.
    const raceDay = await freeDay(owner, techId, addDays(ymdNY(before.date), 1), "20:00", 70, bookingId);
    await page.locator("[data-reschedule-date]").fill(raceDay);
    await page.locator("[data-input=manual-time]").fill("20:10");
    await page.locator(`[data-technician="${techId}"] input[type=radio]`).check();
    await page.waitForFunction(() => {
      const b = document.querySelector("[data-confirm=reschedule]");
      return b && !b.disabled;
    }, null, { timeout: 15000 });
    // The Fixter's other visit is moved there by someone else first.
    const thiefJob = await job(owner, other.id);
    const taken = await api(owner, "POST", `/api/admin/jobs/${thiefJob.id}/reschedule`, {
      timeMode: "any_time",
      date: raceDay,
      time: "20:00",
      durationMinutes: 60,
      assignedFixterId: techId,
      expectedUpdatedAt: thiefJob.updatedAt,
      idempotencyKey: `race-${Date.now()}`,
      notifyCustomer: false,
    });
    check(`${label}: (setup) another visit takes 20:00-21:00 for that Fixter`, taken.status === 200, JSON.stringify(taken.body).slice(0, 160));
    await save.click();
    await page.locator("[data-conflict]").waitFor({ timeout: 15000 });
    const raceText = (await step.innerText()).replace(/\s+/g, " ");
    check(`${label}: the server refuses and shows what is in the way`, raceText.includes(`#${thiefJob.bookingNumber}`) && /Nothing was changed/.test(raceText), raceText.slice(0, 220));
    await page.screenshot({ path: path.join(SHOTS, `${label}-3-server-conflict.png`) });
    now = await job(owner, bookingId);
    check(`${label}: the booking is still at its original time and Fixter`, now.date === before.date && now.technician?.id === techId && !now.customSchedule);

    // 5. A free custom minute: saved.
    const newDay = await freeDay(owner, techId, addDays(raceDay, 1), "18:37", 90, bookingId);
    await page.locator("[data-reschedule-date]").fill(newDay);
    await page.locator("[data-input=manual-time]").fill("18:37");
    await page.locator(`[data-technician="${techId}"] input[type=radio]`).check();
    await page.waitForFunction(() => {
      const b = document.querySelector("[data-confirm=reschedule]");
      return b && !b.disabled;
    }, null, { timeout: 15000 });
    check(`${label}: an evening time is labelled outside public hours`, (await page.locator("[data-outside-hours]").count()) === 1);
    check(`${label}: the earlier refusal is cleared once a new time is picked`, !/Nothing was changed/.test(await step.innerText()));
    await page.screenshot({ path: path.join(SHOTS, `${label}-4-free-time.png`) });
    await save.click();
    await page.getByText(/^Moved to/).first().waitFor({ timeout: 15000 });
    const done = (await page.locator("body").innerText()).replace(/\s+/g, " ");
    check(`${label}: the result says where it moved`, /Moved to .*6:37/.test(done), done.match(/Moved to[^.]{0,80}/)?.[0] || "");
    await page.screenshot({ path: path.join(SHOTS, `${label}-5-moved.png`) });
    const after = await job(owner, bookingId);
    check(
      `${label}: moved to ${newDay} 18:37 with the same Fixter and 90 minutes`,
      ymdNY(after.date) === newDay && hmNY(after.date) === "18:37" && after.technician?.id === techId && after.customSchedule?.durationMinutes === 90,
      JSON.stringify({ date: after.date, tech: after.technician?.name, custom: after.customSchedule })
    );
    check(`${label}: the same booking (number and customer kept)`, after.bookingNumber === before.bookingNumber && after.customer?.name === before.customer?.name);
    moved.push(after.bookingNumber);
    await page.goto(`${BASE}/admin/jobs/${bookingId}`, { waitUntil: "networkidle" });
    await page.locator("[data-custom-time-chip]").waitFor({ timeout: 15000 });
    check(`${label}: the job's time carries a Custom time label`, (await page.locator("[data-job-when]").innerText()).includes("6:37"));
    await page.getByRole("button", { name: /Booking details/ }).click();
    await page.locator("[data-custom-time]").waitFor({ timeout: 15000 });
    check(`${label}: the job shows its custom time`, /90 min, set in Admin · outside public hours/.test(await page.locator("[data-custom-time]").innerText()));
    await page.screenshot({ path: path.join(SHOTS, `${label}-6-job.png`) });
    check(`${label}: no page errors`, errors.length === 0, errors.join("; "));
    await ctx.close();
  }
  await browser.close();
  const outbox = (await api(owner, "GET", "/__preview/outbox?format=json")).body;
  const items = Array.isArray(outbox) ? outbox : outbox.items || [];
  for (const number of moved) {
    const notices = items.filter((m) => m.channel === "email" && /has a new time/.test(m.subject || "") && (m.subject || "").includes(number));
    check(`#${number}: the normal reschedule email went once (preview outbox)`, notices.length === 1, notices.map((m) => m.subject).join(" | "));
  }
  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed${blocked.length ? `; ${blocked.length} outside requests aborted: ${[...new Set(blocked)].slice(0, 5).join(", ")}` : "; no outside requests"}`);
  process.exit(failed.length ? 1 : 0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
