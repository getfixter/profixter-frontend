/*
 * "Install Profixter" (mobile redesign, 2026-12).
 *
 * Android Chrome fires `beforeinstallprompt` once, early, and only the page
 * that kept the event can open the real install dialog. This module keeps it
 * for the whole session, so the install offer after booking and in My Account
 * works even when the event arrived before they mounted. iPhone Safari has no
 * such event: it gets Add to Home Screen steps instead.
 */

export type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

export const INSTALLED_KEY = "profixter:pwa-installed";
/** The inline offer (account, after booking): dismissed for good, not per session. */
export const OFFER_DISMISSED_KEY = "profixter:pwa-offer-dismissed";

let deferred: BeforeInstallPromptEvent | null = null;
let started = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((fn) => fn());

export function startInstallCapture() {
  if (started || typeof window === "undefined") return;
  started = true;
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferred = event as BeforeInstallPromptEvent;
    notify();
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    try {
      window.localStorage.setItem(INSTALLED_KEY, "true");
    } catch {}
    notify();
  });
}

export function getInstallPrompt() {
  return deferred;
}

export function subscribeInstallPrompt(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Opens Android's install dialog. Returns the outcome, or null when there is nothing to open. */
export async function runInstallPrompt(): Promise<"accepted" | "dismissed" | null> {
  const event = deferred;
  if (!event) return null;
  try {
    await event.prompt();
    const choice = await event.userChoice;
    deferred = null;
    if (choice.outcome === "accepted") {
      try {
        window.localStorage.setItem(INSTALLED_KEY, "true");
      } catch {}
    }
    notify();
    return choice.outcome;
  } catch {
    deferred = null;
    notify();
    return "dismissed";
  }
}

export function isStandalone() {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function isIphoneSafari() {
  if (typeof window === "undefined") return false;
  const ua = window.navigator.userAgent || "";
  const ios = /iphone|ipad|ipod/i.test(ua) || (window.navigator.platform === "MacIntel" && window.navigator.maxTouchPoints > 1);
  return ios && /safari/i.test(ua) && !/crios|fxios|edgios|opios|mercury/i.test(ua);
}

export function readFlag(key: string, storage: "local" | "session" = "local") {
  try {
    return (storage === "local" ? window.localStorage : window.sessionStorage).getItem(key) === "true";
  } catch {
    return false;
  }
}

export function writeFlag(key: string, storage: "local" | "session" = "local") {
  try {
    (storage === "local" ? window.localStorage : window.sessionStorage).setItem(key, "true");
  } catch {}
}
