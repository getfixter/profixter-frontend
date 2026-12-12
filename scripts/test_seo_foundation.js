/*
 * The search foundation, checked from the served HTML - what a crawler or an AI
 * retrieval system actually receives, before any JavaScript runs.
 *
 * Written for the October 2026 search implementation. It encodes the defects
 * that audit found so they cannot quietly come back:
 *
 *   - every sitemap URL is 200, indexable, and canonical to ITSELF
 *     (/membership/plans pointed at /membership; /gift pointed at /)
 *   - no page inherits the homepage canonical
 *   - all four plan prices, monthly AND annual, are in /membership/plans HTML
 *   - the One-Time price is in /book HTML, and /book has one consistent H1
 *   - sitemap lastmod is a real content date, not "now"; no expired promos
 *   - every JSON-LD block parses, and the business node carries the entity
 *     fields (legalName, address, hours, sameAs, license)
 *   - forbidden membership wording never appears ("unlimited", "no monthly
 *     visit limit", "active booking"), and the license is never attributed to
 *     New York State
 *   - published fallback prices match the live booking settings
 *   - the protected marketing tags are present exactly once and unchanged:
 *     one base-pixel init with the known pixel id, the GTM container, no new pixel
 *     events added by SEO pages
 *
 *   node scripts/test_seo_foundation.js [baseUrl]
 */
const BASE = (process.argv[2] || "http://localhost:3000").replace(/\/$/, "");
const SITE = "https://www.profixter.com";
// Local stacks pass their own API (never production from a test run): node scripts/test_seo_foundation.js <base> <api>
const API = (process.argv[3] || "https://api.profixter.com").replace(/\/$/, "");
/*
 * The pixel id is read from the one constant that defines it, never restated:
 * the backend guard (test_meta_pixel_guard) fails the build if the id or a
 * base-pixel init call appears anywhere else in application code.
 */
const PIXEL_ID = (require("fs").readFileSync(require("path").join(__dirname, "..", "lib", "meta-config.ts"), "utf8").match(/META_PIXEL_ID = "(\d+)"/) || [])[1];
const INIT_CALL = ["fbq(", "'init'"].join("");
const GTM_ID = "GTM-KFPSD2P6";

const results = [];
function check(name, pass, detail) {
  results.push({ name, pass: !!pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? "  :: " + detail : ""}`);
}

async function get(path) {
  const res = await fetch(BASE + path, { redirect: "manual", headers: { "User-Agent": "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)" } });
  const text = res.status === 200 ? await res.text() : "";
  return { status: res.status, location: res.headers.get("location"), html: text };
}

const attr = (html, re) => (html.match(re) || [])[1] || null;
const canonicalOf = (html) => attr(html, /<link rel="canonical" href="([^"]+)"/);
const robotsOf = (html) => attr(html, /<meta name="robots" content="([^"]+)"/);
const titleOf = (html) => attr(html, /<title>([^<]*)<\/title>/);
const h1s = (html) => [...html.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/g)].map((m) => m[1].replace(/<[^>]+>/g, "").trim());
const visibleText = (html) =>
  html
    .replace(/<!-- -->/g, "")
    .replace(/<script[\s\S]*?<\/script>/g, " ")
    .replace(/<style[\s\S]*?<\/style>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/\s+/g, " ");
const jsonLd = (html) =>
  [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map((m) => {
    try {
      return { ok: true, data: JSON.parse(m[1]) };
    } catch (e) {
      return { ok: false, error: String(e) };
    }
  });
const toPath = (url) => url.replace(SITE, "") || "/";

(async () => {
  /* ---------------- sitemap ---------------- */
  const sm = await get("/sitemap.xml");
  const urls = [...sm.html.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  const lastmods = [...sm.html.matchAll(/<lastmod>([^<]+)<\/lastmod>/g)].map((m) => m[1].slice(0, 10));
  check("sitemap lists pages", urls.length > 40, `${urls.length} URLs`);
  const rawLastmods = [...sm.html.matchAll(/<lastmod>([^<]+)<\/lastmod>/g)].map((m) => m[1]);
  const distinctDates = new Set(lastmods);
  /* "now" carries a time of day; a content date is midnight UTC. */
  const timestamped = rawLastmods.filter((v) => !/T00:00:00(\.000)?Z$/.test(v) && v.length > 10);
  check("sitemap lastmod is real content dates, not 'now'", distinctDates.size > 3 && timestamped.length === 0, `${distinctDates.size} distinct dates, ${timestamped.length} timestamped`);
  check("expired /july4 promotion is out of the sitemap", !urls.some((u) => u.endsWith("/july4")));
  for (const must of ["/membership/plans", "/handyman-membership", "/gift", "/guides", "/guides/handyman-for-small-jobs", "/locations/massapequa"]) {
    check(`sitemap includes ${must}`, urls.includes(SITE + must));
  }
  check("retired Free Visit (/book/free) is out of the sitemap", !urls.includes(SITE + "/book/free"));

  /* ---------------- every sitemap URL ---------------- */
  const pages = {};
  const titles = new Map();
  let ldErrors = 0;
  let selfCanonical = 0;
  for (const url of urls) {
    const path = toPath(url);
    const page = await get(path);
    pages[path] = page;
    const canonical = canonicalOf(page.html);
    const robots = robotsOf(page.html) || "";
    const ok = page.status === 200 && canonical === url && !/noindex/.test(robots);
    if (ok) selfCanonical += 1;
    else check(`sitemap page is 200, indexable, self-canonical: ${path}`, false, `status ${page.status}, canonical ${canonical}, robots ${robots}`);
    const title = titleOf(page.html);
    if (title) titles.set(title, [...(titles.get(title) || []), path]);
    for (const block of jsonLd(page.html)) if (!block.ok) ldErrors += 1;
    const pageH1s = h1s(page.html);
    if (pageH1s.length !== 1) check(`exactly one H1: ${path}`, false, `${pageH1s.length}: ${pageH1s.join(" | ").slice(0, 120)}`);
  }
  check("every sitemap page is 200, indexable and canonical to itself", selfCanonical === urls.length, `${selfCanonical}/${urls.length}`);
  const dupTitles = [...titles.entries()].filter(([, paths]) => paths.length > 1);
  check("no duplicate titles across sitemap pages", dupTitles.length === 0, dupTitles.map(([t, p]) => `${t} -> ${p.join(", ")}`).join("; "));
  check("every JSON-LD block parses", ldErrors === 0, `${ldErrors} errors`);
  const multiH1 = Object.entries(pages).filter(([, p]) => h1s(p.html).length !== 1).length;
  check("every sitemap page has exactly one H1", multiH1 === 0, `${multiH1} pages differ`);

  /* ---------------- discovery: IndexNow key, ordinary-intent pages ---------------- */
  {
    const key = "fcb86454c853bca4a1bc07419213d129";
    const keyRes = await get(`/${key}.txt`);
    const keyBody = keyRes.status === 200 ? (await (await fetch(BASE + `/${key}.txt`)).text()).trim() : "";
    check("IndexNow key file is served and contains exactly the key", keyBody === key, `status ${keyRes.status}`);
    for (const slug of ["faucet-replacement", "toilet-repair", "ceiling-fan-installation", "garbage-disposal-replacement", "shelf-and-curtain-rod-installation"]) {
      check(`sitemap includes /services/${slug}`, urls.includes(`${SITE}/services/${slug}`));
    }
    const homeTitle = titleOf(pages["/"].html) || "";
    check("homepage title leads with ordinary handyman intent and keeps the membership", /^Long Island Handyman/.test(homeTitle) && /Membership/.test(homeTitle), homeTitle);
  }

  /* ---------------- titles, images, plumbing intent (phase 3) ---------------- */
  {
    /* Bing Site Scan flags titles over 70 characters; keep every sitemap page under it. */
    const long = Object.entries(pages)
      .map(([path, p]) => [path, (titleOf(p.html) || "").replace(/&amp;/g, "&").replace(/&#x27;/g, "'")])
      .filter(([, t]) => t.length > 70);
    check("every sitemap page title is 70 characters or fewer", long.length === 0, long.map(([p, t]) => `${p} (${t.length})`).join(", "));
    check("sitemap includes /services/handyman-plumbing", urls.includes(`${SITE}/services/handyman-plumbing`));
    /*
     * What We Do (2026-10-30): /recent-work's gallery is before/after pairs,
     * most of them illustrative examples rather than photographs of real jobs.
     * They are still published as captioned ImageObjects, but an illustrative
     * one must say so in its caption and the gallery must call itself examples;
     * and the sitemap image list (which presents real job photos) must never
     * carry one. Sitemap images are required only while the feed has real,
     * captioned, non-illustrative photos.
     */
    const gallery = jsonLd(pages["/recent-work"].html).find((b) => b.ok && b.data["@type"] === "ImageGallery");
    const media = gallery ? gallery.data.associatedMedia || [] : [];
    check("/recent-work publishes captioned ImageObjects", media.length > 0 && media.every((m) => m.caption && m.contentUrl), `${media.length} images`);
    const illustrativeMedia = media.filter((m) => /^Illustrative example/i.test(m.caption || ""));
    check(
      "/recent-work labels illustrative examples as examples, never as real jobs",
      illustrativeMedia.length === 0 || /illustrative/i.test(`${gallery.data.name} ${gallery.data.description}`),
      `${illustrativeMedia.length} illustrative`
    );
    const sitemapImages = [...sm.html.matchAll(/<image:loc>([^<]+)<\/image:loc>/g)].map((m) => m[1].replace(/&amp;/g, "&"));
    check("sitemap image list carries no illustrative examples", illustrativeMedia.every((m) => !sitemapImages.includes(m.contentUrl)));
    let realPhotos = -1;
    try {
      const feed = await (await fetch(`${API}/api/recent-work?limit=48`)).json();
      realPhotos = (feed.photos || []).filter((p) => p.caption && p.imageUrl && !p.illustrative).length;
    } catch {
      /* Feed unreachable from here: fall back to requiring images, as before. */
    }
    check("sitemap lists Recent Work images while real job photos are published", realPhotos === 0 || /<image:image>/.test(sm.html), `${realPhotos} real photos in the feed`);
  }

  /* ---------------- no inherited homepage canonical ---------------- */
  for (const path of ["/signup", "/gift", "/guides"]) {
    const page = pages[path] || (await get(path));
    const canonical = canonicalOf(page.html);
    check(`${path} does not canonicalize to the homepage`, canonical !== SITE && canonical !== `${SITE}/`, String(canonical));
  }

  /* ---------------- plans: all prices in the HTML ---------------- */
  const plansText = visibleText(pages["/membership/plans"].html);
  for (const price of ["$149", "$249", "$349", "$499", "$1,490", "$2,490", "$3,490", "$4,990"]) {
    check(`/membership/plans HTML states ${price}`, plansText.includes(price));
  }
  check("/membership/plans has its own title", /Plans/.test(titleOf(pages["/membership/plans"].html) || ""), titleOf(pages["/membership/plans"].html));

  /* ---------------- book ---------------- */
  const bookHtml = pages["/book"].html;
  check("/book HTML states the One-Time price", visibleText(bookHtml).includes("$99"));
  check("/book H1 is the hub heading the live page also uses", h1s(bookHtml)[0] === "Book a Profixter handyman visit", h1s(bookHtml).join(" | "));

  /* ---------------- gift ---------------- */
  const giftHtml = pages["/gift"].html;
  check("/gift is server-rendered with real content", visibleText(giftHtml).length > 1500 && /How a gift membership works/.test(giftHtml), `${visibleText(giftHtml).length} chars`);

  /* ---------------- structured data: the business node ---------------- */
  const home = pages["/"].html;
  const graph = jsonLd(home).flatMap((b) => (b.ok && b.data["@graph"] ? b.data["@graph"] : []));
  const business = graph.find((node) => String(node["@id"] || "").endsWith("/#business"));
  check("business node exists", !!business);
  if (business) {
    check("business: legalName", business.legalName === "Premium Island Homes Inc.");
    check("business: address locality, no street", business.address && business.address.addressLocality === "Lindenhurst" && !business.address.streetAddress);
    check("business: opening hours", Array.isArray(business.openingHoursSpecification) && business.openingHoursSpecification.length > 0);
    check("business: sameAs includes the Google profile", (business.sameAs || []).some((u) => u.includes("maps.google.com")));
    /* HI-71484 is held by the founder personally; it is named on the page, not attached to the entity. */
    check("business: no license credential attached to the company entity", !business.hasCredential);
    check("business: sameAs does not list the old Instagram (bio still says unlimited)", !(business.sameAs || []).some((u) => /instagram/.test(u)));
    check("business: no self-serving aggregateRating", !business.aggregateRating);
  }
  const breadcrumbPages = ["/guides/handyman-for-small-jobs", "/locations/lindenhurst", "/services/tv-mounting", "/handyman-membership"];
  for (const path of breadcrumbPages) {
    const has = jsonLd((pages[path] || (await get(path))).html).some((b) => b.ok && b.data["@type"] === "BreadcrumbList");
    check(`BreadcrumbList on ${path}`, has);
  }

  /* ---------------- wording rules ---------------- */
  const forbidden = [
    [/unlimited visits/i, "unlimited visits"],
    [/no monthly visit limit/i, "no monthly visit limit"],
    [/active booking|active appointment/i, "active booking"],
    [/NY State Licensed|New York State Dept|NYS Department of State|NY HIC/i, "license attributed to New York State"],
    [/licensed in (both )?Nassau/i, "licensed in Nassau"],
    /* The number never stands alone or under a state name: it is a Suffolk County license. */
    [/\bNY Licensed\b|(?<!County )\bLicensed (#\s*)?HI-71484/i, "license number without Suffolk County"],
    [/\b(first|only) handyman membership\b/i, "first/only claim"],
    /* Removed in the final accuracy pass: not public policy, or not verifiable. */
    [/at least a week|week ahead|week out/i, "lead-time policy"],
    [/no (separate )?trip fees?/i, "no-trip-fee claim"],
    [/same (prices )?across Nassau and Suffolk/i, "same-price claim"],
    [/households/i, "households (the data counts customer accounts)"],
  ];
  for (const [re, label] of forbidden) {
    const hits = Object.entries(pages).filter(([, p]) => re.test(visibleText(p.html))).map(([path]) => path);
    check(`no "${label}" in any sitemap page`, hits.length === 0, hits.join(", "));
  }

  /*
   * Plumbing and electrical handyman work is in scope (owner-confirmed). The
   * guides must not steer customers away from it with trade-caution language.
   * Pre-existing service-page copy is out of scope for this rule and unchanged.
   */
  {
    const caution = /licensed (electrician|plumber|trade)|whether a plumber|ask whether .* (plumber|electrician)/i;
    const hits = Object.entries(pages)
      .filter(([path]) => path.startsWith("/guides"))
      .filter(([, p]) => caution.test(visibleText(p.html)))
      .map(([path]) => path);
    check("guides carry no plumbing/electrical caution language", hits.length === 0, hits.join(", "));
  }

  /* ---------------- live prices match the published fallbacks ---------------- */
  try {
    const oneTime = await (await fetch(`${API}/api/bookings/one-time/config`)).json();
    const fullDay = await (await fetch(`${API}/api/bookings/full-day/config`)).json();
    check("live One-Time price is $99 / 90 minutes (lib/business.ts fallback)", oneTime.priceCents === 9900 && oneTime.durationMinutes === 90, `${oneTime.priceCents} / ${oneTime.durationMinutes}`);
    check("live Full Day price is $499 (lib/business.ts fallback)", fullDay.priceCents === 49900, String(fullDay.priceCents));
  } catch (error) {
    check("live booking settings reachable", false, String(error));
  }

  /* ---------------- protected marketing tags ---------------- */
  /*
   * The pixel and GTM snippets are compared byte for byte with what production
   * serves today. (Each appears twice in the raw HTML - once as the script
   * element, once inside React's serialized payload - on production too, so the
   * check counts script ELEMENTS, not string matches.)
   */
  const pixelScript = (html) => attr(html, /<script id="meta-pixel">([\s\S]*?)<\/script>/);
  /*
   * The GTM snippet only exists in React's serialized payload, which Next
   * streams as several self.__next_f.push chunks. Where a chunk boundary falls
   * inside the snippet (it does on the homepage), the raw match carried the
   * boundary's markup and no other page could ever equal it. The chunks are
   * joined back into one stream before matching.
   */
  const joinFlight = (html) => html.replace(/"\]\)<\/script><script>self\.__next_f\.push\(\[1,"/g, "");
  const gtmSnippet = (html) => attr(joinFlight(html), /(\(function\(w,d,s,l,i\)[\s\S]*?'GTM-KFPSD2P6'\);)/);
  const prodHome = await (await fetch(SITE + "/")).text();
  const prodPixel = pixelScript(prodHome);
  const prodGtm = gtmSnippet(prodHome);
  for (const path of ["/", "/membership/plans", "/guides/handyman-for-small-jobs", "/locations/massapequa", "/gift", "/book", "/handyman-membership"]) {
    const html = (pages[path] || (await get(path))).html;
    const elements = (html.match(/<script id="meta-pixel">/g) || []).length;
    check(`${path}: one Meta Pixel script, identical to production`, elements === 1 && pixelScript(html) === prodPixel && html.includes(`${INIT_CALL}, '${PIXEL_ID}')`), `${elements} elements`);
    check(`${path}: GTM snippet identical to production`, !!prodGtm && gtmSnippet(html) === prodGtm);
    check(`${path}: noscript pixel and GTM iframe present`, html.includes(`facebook.com/tr?id=${PIXEL_ID}`) && html.includes(`ns.html?id=${GTM_ID}`));
  }

  /* ---------------- town pages without real work stay out of the index ---------------- */
  for (const path of ["/locations/copiague", "/locations/islip"]) {
    const page = await get(path);
    check(`${path} reachable but noindex, and not in the sitemap`, page.status === 200 && /noindex/.test(robotsOf(page.html) || "") && !urls.includes(SITE + path));
  }

  /* ---------------- redirects ---------------- */
  for (const [path, status] of [["/services/subscription", 308], ["/services/home-improvement", 308], ["/on-demand", 308], ["/membership-info", 308]]) {
    const res = await get(path);
    check(`${path} redirects permanently`, res.status === status, `${res.status} -> ${res.location}`);
  }
  for (const path of ["/landing", "/landing-b"]) {
    const res = await get(`${path}?utm_source=fb&utm_campaign=1234567`);
    check(`${path} ad landing redirect unchanged (307, keeps query)`, res.status === 307 && /utm_campaign=1234567/.test(res.location || ""), `${res.status} -> ${res.location}`);
  }

  /* ---------------- funnel CTAs on service and town pages ----------------
   * A bare /book is Book Fixter - the plan picker for a non-member - so every
   * link that says "One-Time" must carry ?visit=additional, and Book a Handyman
   * (/book/handyman) comes before it. The retired Free Visit (/book/free) is
   * linked nowhere. (The header's plain "Book" link is navigation and
   * rightly opens /book.)
   */
  {
    const anchors = (html) =>
      [...html.matchAll(/<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)].map((m) => ({
        href: m[1].replace(/&amp;/g, "&"),
        text: m[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(),
      }));
    const ctaProblems = (html) => {
      /*
       * The page's own CTAs, not the site header: since Website 3.0 the header
       * nav carries a "One-Time" entry (correctly ?visit=additional) on every
       * page, ahead of any page content.
       */
      const links = anchors(html.replace(/<header[\s\S]*?<\/header>/, ""));
      const free = links.findIndex((a) => a.href === "/book/handyman");
      const retired = links.filter((a) => a.href.startsWith("/book/free")).length;
      const oneTime = links.filter((a) => /one-time/i.test(a.text));
      const firstOneTime = links.findIndex((a) => /one-time/i.test(a.text));
      const wrong = oneTime.filter((a) => a.href !== "/book?visit=additional").map((a) => `${a.text} -> ${a.href}`);
      return { free, retired, firstOneTime, wrong, oneTimeCount: oneTime.length };
    };
    const servicePaths = urls.map(toPath).filter((p) => /^\/services\/[^/]+$/.test(p));
    const bad = [];
    for (const path of servicePaths) {
      const r = ctaProblems(pages[path].html);
      if (r.free < 0 || r.retired || !r.oneTimeCount || r.free > r.firstOneTime || r.wrong.length) bad.push(`${path} (handyman ${r.free}, free-visit links ${r.retired}, one-time ${r.firstOneTime}, wrong ${r.wrong.join("; ")})`);
    }
    check(`every service page leads with Book a Handyman, never links the Free Visit, and its One-Time links open ?visit=additional (${servicePaths.length} pages)`, servicePaths.length > 5 && bad.length === 0, bad.join(", "));
    const hub = ctaProblems(pages["/services"].html);
    check("/services hub: leads with Book a Handyman, no Free Visit link; no One-Time link to a bare /book", hub.free >= 0 && !hub.retired && hub.wrong.length === 0, hub.wrong.join("; "));
    const town = ctaProblems(pages["/locations/massapequa"].html);
    check("town page: Book a Handyman offered before One-Time, no Free Visit link", town.free >= 0 && !town.retired && town.free < town.firstOneTime && town.wrong.length === 0, `${town.free} / ${town.firstOneTime}`);
  }

  /* ---------------- homepage FAQPage, one viewport tag ---------------- */
  {
    const faq = jsonLd(pages["/"].html).find((b) => b.ok && b.data["@type"] === "FAQPage");
    const questions = faq ? faq.data.mainEntity || [] : [];
    const text = visibleText(pages["/"].html);
    const unseen = questions.filter((q) => !text.includes(q.name.replace(/&/g, "&")) || !text.includes(q.acceptedAnswer.text.slice(0, 40)));
    check("homepage FAQPage markup lists the questions the page shows", questions.length >= 5 && unseen.length === 0, `${questions.length} questions, ${unseen.length} not visible: ${unseen.map((q) => q.name).join(" | ")}`);
    for (const path of ["/", "/handyman-membership", "/services/tv-mounting", "/membership/plans"]) {
      const count = (pages[path].html.match(/<meta name="viewport"/g) || []).length;
      check(`${path}: exactly one viewport meta tag`, count === 1, `${count}`);
    }
  }

  /* ---------------- phone layout width ----------------
   * A mobile browser widens its layout viewport to fit anything that escapes
   * the page width, and then everything renders zoomed out and taps miss. The
   * comparison table's screen-reader labels once did exactly that (459px at
   * 390px). Measured as innerWidth in a real mobile context, because
   * scrollWidth - innerWidth reads 0 once the viewport has already grown.
   */
  {
    const { chromium } = require("playwright");
    const browser = await chromium.launch();
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
    });
    const page = await ctx.newPage();
    const wide = [];
    const phonePaths = ["/", "/membership/plans", "/handyman-membership", "/book", "/gift", "/recent-work", "/guides", "/locations", ...urls.map(toPath).filter((p) => p.startsWith("/guides/") || p.startsWith("/locations/") || p.startsWith("/services/"))];
    for (const path of [...new Set(phonePaths)]) {
      await page.goto(BASE + path, { waitUntil: "networkidle" }).catch(() => {});
      const width = await page.evaluate(() => window.innerWidth);
      if (width !== 390) wide.push(`${path}=${width}`);
    }
    check("every checked page keeps a 390px layout on a phone (nothing escapes the page width)", wide.length === 0, wide.join(", "));
    await browser.close();
  }

  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
