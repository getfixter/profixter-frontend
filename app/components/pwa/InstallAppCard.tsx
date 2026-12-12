"use client";

import { useEffect, useState } from "react";
import {
  INSTALLED_KEY,
  OFFER_DISMISSED_KEY,
  getInstallPrompt,
  isIphoneSafari,
  isStandalone,
  readFlag,
  runInstallPrompt,
  startInstallCapture,
  subscribeInstallPrompt,
  writeFlag,
} from "@/lib/install-prompt";

/*
 * "Install Profixter", inline (mobile redesign, 2026-12): after a booking and
 * in My Account. Android (and desktop Chrome/Edge) opens the browser's own
 * install dialog; iPhone Safari gets the Add to Home Screen steps, because
 * Safari has no install prompt to open. Shown only where one of the two can
 * actually work, never once installed, and "Not now" hides it for good on
 * this device.
 */

type Mode = "prompt" | "ios" | null;

export default function InstallAppCard({ context }: { context: "account" | "booked" }) {
  const [mode, setMode] = useState<Mode>(null);
  const [hidden, setHidden] = useState(true);
  const [steps, setSteps] = useState(false);
  const [done, setDone] = useState("");

  // Escape closes the steps, like Got it.
  useEffect(() => {
    if (!steps) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSteps(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [steps]);

  useEffect(() => {
    startInstallCapture();
    const sync = () => {
      const installed = isStandalone() || readFlag(INSTALLED_KEY);
      setHidden(installed || readFlag(OFFER_DISMISSED_KEY));
      setMode(getInstallPrompt() ? "prompt" : isIphoneSafari() ? "ios" : null);
    };
    sync();
    return subscribeInstallPrompt(sync);
  }, []);

  if (done) {
    return (
      <p className="rounded-[10px] border border-[#D9E7D2] bg-[#F4F9F1] px-4 py-3 text-[13.5px] font-semibold text-[#1E4620]" role="status" data-install-card="done">
        {done}
      </p>
    );
  }
  if (hidden || !mode) return null;

  const dismiss = () => {
    writeFlag(OFFER_DISMISSED_KEY);
    setHidden(true);
    setSteps(false);
  };

  const install = async () => {
    if (mode === "ios") {
      setSteps(true);
      return;
    }
    const outcome = await runInstallPrompt();
    if (outcome === "accepted") setDone("Profixter is on your home screen.");
  };

  return (
    <section
      className="rounded-[12px] border border-[color:var(--ui-line,#E0E6F5)] bg-white p-4"
      aria-labelledby={`install-${context}`}
      data-install-card={mode}
    >
      <div className="flex items-start gap-3">
        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-[#0B1628] text-[15px] font-black text-white" aria-hidden="true">
          P
        </div>
        <div className="min-w-0 flex-1">
          <h2 id={`install-${context}`} className="text-[15px] font-semibold text-[color:var(--ui-ink,#0B1628)]">
            Install Profixter
          </h2>
          <p className="mt-0.5 text-[13px] leading-[1.45] text-[color:var(--ui-text-2,#5B6475)]">
            {context === "booked"
              ? "Check your visit and book the next one from your home screen."
              : "Your visits, plan and booking, one tap from your home screen."}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={install}
              className="min-h-[44px] rounded-[8px] bg-[#0B1628] px-4 text-[13.5px] font-semibold text-white"
              data-action="install-app"
            >
              {mode === "ios" ? "Add to Home Screen" : "Install"}
            </button>
            <button
              type="button"
              onClick={dismiss}
              className="min-h-[44px] rounded-[8px] px-3 text-[13.5px] font-semibold text-[color:var(--ui-text-2,#5B6475)]"
              data-action="install-not-now"
            >
              Not now
            </button>
          </div>
        </div>
      </div>

      {steps ? (
        <div
          className="fixed inset-0 z-[9999] flex items-end justify-center bg-slate-950/40 px-3 pb-3"
          role="dialog"
          aria-modal="true"
          aria-labelledby="install-steps"
          onClick={() => setSteps(false)}
          data-install-steps
        >
          <div className="w-full max-w-[420px] rounded-[10px] bg-white p-5" onClick={(e) => e.stopPropagation()}>
            <p id="install-steps" className="text-[17px] font-semibold text-slate-950">
              Add Profixter to your iPhone
            </p>
            <ol className="mt-4 grid gap-2.5">
              {[
                "Tap the Share button (the square with an arrow) at the bottom of Safari.",
                "Scroll down and tap Add to Home Screen.",
                "Tap Add.",
              ].map((step, i) => (
                <li key={step} className="flex items-center gap-3 rounded-[8px] bg-slate-50 p-3">
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[#0B1628] text-[12px] font-bold text-white">{i + 1}</span>
                  <span className="text-[14px] text-slate-800">{step}</span>
                </li>
              ))}
            </ol>
            <button type="button" onClick={() => setSteps(false)} autoFocus data-action="install-steps-done" className="mt-4 min-h-[44px] w-full rounded-[8px] bg-[#0B1628] text-[14px] font-semibold text-white">
              Got it
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
