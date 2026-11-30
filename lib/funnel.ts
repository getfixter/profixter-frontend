/**
 * The membership funnel's first-party events (BackEnd routes/track.js POST
 * /api/track/event, models/FunnelEvent). Works whether or not GA4, Clarity or
 * Meta load: these go straight to our own API.
 *
 * SESSION. A random id kept in localStorage with the time of the last event;
 * after 30 minutes without activity the next event starts a new session. The
 * session remembers how it began - the landing page, the external referrer's
 * host, the campaign tags on that URL, and whether a click id was present
 * (never the id) - and which homepage version it saw. The site's anonymous
 * browser id (pf_vid) rides along so returning browsers can be told apart.
 *
 * PRIVACY. Events carry a name and, where it matters, a plan id, a billing
 * cycle, "tap"/"auto", or an error code from a fixed list. Never anything a
 * visitor typed, never contact details, an address or a job description.
 *
 * TESTS. Only the live site sends real events. Elsewhere nothing is sent,
 * unless the page opts in with localStorage pf_trackers_allow_host=1 or the
 * API is local (the repo's browser tests); those, and any automated browser,
 * are flagged t:1 and kept out of every report.
 */
import { currentVisitorId } from "@/lib/meta";
import { isProductionHost } from "@/lib/tracking-scope";

export const HOMEPAGE_VERSION = "membership-2026-12";

export type FunnelEventName =
  | "home_view"
  | "plans_shown"
  | "plan_selected"
  | "calendar_opened"
  | "time_chosen"
  | "visit_continue"
  | "details_started"
  | "details_completed"
  | "account_step"
  | "account_ready"
  | "review_shown"
  | "checkout_canceled"
  | "recoverable_error";

export type FunnelErrorCode =
  | "no_availability"
  | "slot_taken"
  | "hold_expired"
  | "address_outside"
  | "address_invalid"
  | "address_unverified"
  | "offer_ended"
  | "already_member"
  | "draft_invalid"
  | "checkout_failed"
  | "account_failed"
  | "network";

type Props = { plan?: string; cycle?: string; how?: "tap" | "picked" | "auto"; code?: FunnelErrorCode };

type Landing = {
  route?: string;
  referrer?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
  fbclid?: boolean;
  gclid?: boolean;
  gbraid?: boolean;
  wbraid?: boolean;
  oppref?: boolean;
  refSource?: string;
};

type Session = { sid: string; last: number; landing: Landing; hv: string | null; sent: string[] };

const KEY = "pf_fsess";
const IDLE_MS = 30 * 60 * 1000;
const API_BASE = process.env.NEXT_PUBLIC_API_URL || "";
const ONCE: Record<string, boolean> = {
  home_view: true,
  plans_shown: true,
  calendar_opened: true,
  time_chosen: true,
  visit_continue: true,
  details_started: true,
  details_completed: true,
  account_step: true,
  account_ready: true,
  review_shown: true,
};

function randomId(prefix: string) {
  try {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return prefix + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    return prefix + Math.random().toString(36).slice(2) + Date.now().toString(36);
  }
}

function mode(): { send: boolean; test: boolean } {
  if (typeof window === "undefined") return { send: false, test: false };
  const webdriver = Boolean((navigator as Navigator & { webdriver?: boolean }).webdriver);
  let optIn = false;
  try {
    optIn = window.localStorage.getItem("pf_trackers_allow_host") === "1";
  } catch {
    optIn = false;
  }
  const localApi = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(API_BASE);
  if (isProductionHost()) return webdriver && !optIn ? { send: false, test: true } : { send: true, test: webdriver };
  return { send: optIn || localApi, test: true };
}

function externalHost(ref: string): string | undefined {
  if (!ref) return undefined;
  try {
    const host = new URL(ref).hostname.replace(/^www\./, "").toLowerCase();
    if (!host || host === "localhost" || /(^|\.)profixter\.com$/.test(host) || host === window.location.hostname.replace(/^www\./, "")) return undefined;
    return host;
  } catch {
    return undefined;
  }
}

function landingNow(): Landing {
  const p = new URLSearchParams(window.location.search);
  const get = (k: string) => (p.get(k) || "").slice(0, 150) || undefined;
  const source = (p.get("source") || "").toLowerCase();
  return {
    route: window.location.pathname,
    referrer: externalHost(document.referrer),
    utmSource: get("utm_source"),
    utmMedium: get("utm_medium"),
    utmCampaign: get("utm_campaign"),
    utmContent: get("utm_content"),
    utmTerm: get("utm_term"),
    fbclid: p.has("fbclid") || undefined,
    gclid: p.has("gclid") || undefined,
    gbraid: p.has("gbraid") || undefined,
    wbraid: p.has("wbraid") || undefined,
    oppref: p.has("oppref") || undefined,
    refSource: ["event", "qr", "referral"].includes(source) ? source : undefined,
  };
}

function readSession(): Session | null {
  try {
    const raw = window.localStorage.getItem(KEY);
    const s = raw ? (JSON.parse(raw) as Session) : null;
    return s && /^[A-Za-z0-9_-]{12,64}$/.test(s.sid) && Date.now() - s.last < IDLE_MS ? s : null;
  } catch {
    return null;
  }
}

let memory: Session | null = null;
function session(): Session {
  const stored = readSession() || (memory && Date.now() - memory.last < IDLE_MS ? memory : null);
  const s: Session = stored || { sid: randomId("s_"), last: Date.now(), landing: landingNow(), hv: null, sent: [] };
  memory = s;
  return s;
}
function save(s: Session) {
  s.last = Date.now();
  memory = s;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* blocked storage: the in-memory session still works for this page */
  }
}

/** For a checkout: the session id and homepage version the server puts on the Stripe session (pf_*). */
export function funnelContext(): { sid: string; vid: string; hv: string; t?: 1 } | undefined {
  if (typeof window === "undefined") return undefined;
  const m = mode();
  if (!m.send) return undefined;
  const s = session();
  save(s);
  return { sid: s.sid, vid: currentVisitorId(), hv: s.hv || "", ...(m.test ? { t: 1 as const } : {}) };
}

type Queued = { name: FunnelEventName; at: string; route: string; eid?: string } & Props;
let queue: Queued[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let signedIn: boolean | null = null;

/** Tell the funnel whether the visitor is signed in (shown in the report, never who). */
export function setFunnelSignedIn(value: boolean) {
  signedIn = value;
}

function flush() {
  if (timer) clearTimeout(timer);
  timer = null;
  if (!queue.length) return;
  const m = mode();
  if (!m.send) {
    queue = [];
    return;
  }
  const s = session();
  const events = queue.splice(0, 20);
  const body = JSON.stringify({
    sid: s.sid,
    vid: currentVisitorId(),
    hv: s.hv,
    landing: s.landing,
    signedIn,
    gpc: Boolean((navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl),
    touch: typeof navigator !== "undefined" && navigator.maxTouchPoints > 1,
    ...(m.test ? { t: 1 } : {}),
    events,
  });
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  try {
    const token = window.localStorage.getItem("token");
    if (token) headers.Authorization = `Bearer ${token}`;
  } catch {
    /* anonymous */
  }
  void fetch(`${API_BASE}/api/track/event`, { method: "POST", headers, body, keepalive: true, credentials: "omit" }).catch(() => undefined);
  if (queue.length) flush();
}

let pagehideBound = false;

/**
 * Record a funnel milestone. Once-per-session events are sent once however
 * often this is called; plan_selected once per plan and cycle; errors and
 * cancellations every time.
 */
export function funnel(name: FunnelEventName, props: Props = {}) {
  try {
    if (typeof window === "undefined") return;
    if (!mode().send) return;
    const s = session();
    if (name === "home_view") s.hv = HOMEPAGE_VERSION;
    const onceKey = ONCE[name] ? name : name === "plan_selected" ? `${name}:${props.plan}:${props.cycle || "-"}` : "";
    if (onceKey && s.sent.includes(onceKey)) {
      save(s);
      return;
    }
    if (onceKey) s.sent = [...s.sent, onceKey].slice(-40);
    save(s);
    queue.push({
      name,
      at: new Date().toISOString(),
      route: window.location.pathname,
      ...(onceKey ? {} : { eid: randomId("e_") }),
      ...props,
    });
    if (!pagehideBound) {
      pagehideBound = true;
      window.addEventListener("pagehide", flush);
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") flush();
      });
    }
    if (!timer) timer = setTimeout(flush, 400);
  } catch {
    /* measurement never breaks the page */
  }
}

/** Send anything queued now (before a full-page navigation such as Stripe). */
export function flushFunnel() {
  flush();
}
