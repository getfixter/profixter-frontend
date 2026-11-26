"use client";

import { useCallback, useEffect, useState } from "react";
import { Button, ConfirmSheet, StatusBadge, useToast } from "@/app/components/admin/ui";
import {
  createSavedReply,
  deleteSavedReply,
  fetchSettings,
  formatPhone,
  fullTime,
  importAction,
  reasonOf,
  refreshSenders,
  saveSettings,
  type Bootstrap,
  type CommsSettings,
  type ImportRun,
  type Purpose,
} from "@/lib/admin/comms";

/**
 * Owner-only Communications settings. Every switch starts in the state
 * Profixter had before Communications existed (sending off, the inbound
 * "not monitored" auto-reply on, imports idle), so deploying changes nothing
 * a customer sees until the owner turns it on here.
 */
const IMPORT_TEXT: Record<ImportRun["source"], [string, string]> = {
  sms_mirror: ["Profixter automated texts", "Every reminder, confirmation and notice Profixter has recorded, shown in each customer's thread."],
  twilio_messages: ["Twilio message history", "Replies customers sent to (631) 888-6340 before this inbox existed (they were never saved), and older sends. Sign-in codes are never imported."],
  twilio_calls: ["Twilio call history", "Calls to and from Profixter's Twilio numbers (who and when; no recordings exist)."],
  ghl: ["GoHighLevel conversations", "Texts, calls, emails and chats from GoHighLevel (read-only). Matched to customers by phone or email; others wait under Unknown numbers."],
};

const EVENT_TEXT: Record<string, string> = {
  webhook_rejected: "Webhook calls refused (bad or missing Twilio signature)",
  inbound_record_failed: "Inbound texts that couldn't be saved",
  send_failed: "Texts Twilio refused",
  send_ambiguous: "Sends that timed out (checked with Twilio, never resent)",
  reconcile_error: "Twilio checks that failed",
  import_error: "History import errors",
  mirror_failed: "Automated texts that couldn't be shown in threads",
  inbound_media_failed: "Pictures that couldn't be saved",
  job_error: "Background job errors",
  link_revoked_number_reassigned: "Numbers that now belong to someone else (unlinked for review)",
  status_apply_failed: "Delivery updates that couldn't be applied",
};

export default function SettingsTab({ boot, onChanged }: { boot: Bootstrap; onChanged: () => void }) {
  const toast = useToast();
  const [s, setS] = useState<CommsSettings | null>(null);
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState<null | { title: string; consequence: string; label: string; run: () => Promise<void> }>(null);
  const [replyTitle, setReplyTitle] = useState("");
  const [replyBody, setReplyBody] = useState("");
  const [replyPurpose, setReplyPurpose] = useState<Purpose>("service");

  const load = useCallback(async () => {
    try {
      setS(await fetchSettings());
      setError("");
    } catch (e) {
      setError(reasonOf(e, "Couldn't load settings."));
    }
  }, []);
  useEffect(() => {
    // Started from a callback: the loader sets state when its request returns.
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);
  useEffect(() => {
    if (!s?.imports.some((i) => i.status === "running")) return;
    const t = setInterval(() => void load(), 5000);
    return () => clearInterval(t);
  }, [s, load]);

  const change = (patch: Parameters<typeof saveSettings>[0], title: string, consequence: string, label: string) =>
    setConfirm({
      title,
      consequence,
      label,
      run: async () => {
        await saveSettings({ ...patch, version: s?.settings.version });
        toast.show("Saved.");
        await load();
        onChanged();
      },
    });

  if (error) return <p role="alert" className="text-adm-problem">{error}</p>;
  if (!s) return <p className="text-[14px] text-adm-text-2">Loading settings…</p>;
  const st = s.settings;
  return (
    <div className="space-y-6 text-[14px]" data-comms-settings>
      <section className="space-y-3 rounded-adm-md border border-adm-line bg-adm-surface p-4">
        <h2 className="text-[16px] font-semibold">Sending</h2>
        <Toggle
          label="Manual texts from Communications"
          on={st.manualSendingEnabled}
          detail={st.manualSendingEnabled ? "Your team can text customers one-to-one." : "Off: nobody can send from the inbox yet. Turn on after the live test."}
          onToggle={() => change({ manualSendingEnabled: !st.manualSendingEnabled }, st.manualSendingEnabled ? "Turn off manual texts?" : "Turn on manual texts?", st.manualSendingEnabled ? "Nobody will be able to send from the inbox. Replies still arrive." : "Anyone with the Conversations section can text customers who may be texted.", st.manualSendingEnabled ? "Turn off" : "Turn on")}
          data="manual"
        />
        <Toggle
          label="Bulk texts"
          on={st.bulkSendingEnabled}
          detail={st.bulkSendingEnabled ? "Approved bulk texts go out." : "Off: bulk texts can be prepared and previewed, but nothing goes out."}
          onToggle={() => change({ bulkSendingEnabled: !st.bulkSendingEnabled }, st.bulkSendingEnabled ? "Turn off bulk texts?" : "Turn on bulk texts?", st.bulkSendingEnabled ? "Scheduled bulk texts pause; nothing is canceled." : "Approved and scheduled bulk texts start going out.", st.bulkSendingEnabled ? "Turn off" : "Turn on")}
          data="bulk"
        />
        <Toggle
          label="“Not monitored” auto-reply to incoming texts"
          on={st.inboundAutoReply === "on"}
          detail={st.inboundAutoReply === "on" ? "On (as before): anyone who texts (631) 888-6340 is told the number isn't monitored and to call 631-599-1363, once a day. Turn off once your team answers here." : "Off: incoming texts are answered by your team from this inbox."}
          onToggle={() => change({ inboundAutoReply: st.inboundAutoReply === "on" ? "off" : "on" }, st.inboundAutoReply === "on" ? "Stop the 'not monitored' auto-reply?" : "Turn the auto-reply back on?", st.inboundAutoReply === "on" ? "Customers who text will no longer be told the number isn't monitored. Make sure someone watches this inbox." : "Customers who text will again be told to call 631-599-1363.", st.inboundAutoReply === "on" ? "Stop auto-reply" : "Turn on")}
          data="autoreply"
        />
        <Toggle
          label="Reply to people who texted first without opting in"
          on={st.replyWithoutOptIn}
          detail={st.replyWithoutOptIn ? "On: your team can reply (service messages only, one-to-one) to anyone who texted Profixter in the last 30 days." : "Off: only customers who turned on service texts can be texted. Profixter's texting registration (A2P campaign) describes consent from the sign-up form and account settings only."}
          onToggle={() => change({ replyWithoutOptIn: !st.replyWithoutOptIn }, st.replyWithoutOptIn ? "Stop replies to people without an opt-in?" : "Allow replies to people who texted first?", st.replyWithoutOptIn ? "Only customers who turned on service texts can be texted." : "Turn this on once the texting registration describes two-way customer care. Promotions and bulk texts still need an opt-in.", st.replyWithoutOptIn ? "Turn off" : "Turn on")}
          data="reply-without-optin"
        />
        {[s.sending.manual, s.sending.bulk].some((x) => !x.on && /server/.test(x.reason)) ? <p className="text-[13px] text-adm-problem">{s.sending.manual.reason}</p> : null}
      </section>

      <section className="space-y-3 rounded-adm-md border border-adm-line bg-adm-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[16px] font-semibold">Profixter texting numbers</h2>
          <Button
            variant="secondary"
            onClick={async () => {
              try {
                const r = await refreshSenders();
                toast.show(`Found ${r.lines.length} number${r.lines.length === 1 ? "" : "s"}. Registration: ${r.registration.campaignStatus || "unknown"}.`);
                await load();
                onChanged();
              } catch (e) {
                toast.show(reasonOf(e));
              }
            }}
            data-refresh-senders
          >
            Check with Twilio
          </Button>
        </div>
        <ul className="divide-y divide-adm-line rounded-adm-sm border border-adm-line">
          {s.lines.map((l) => (
            <li key={l.number} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
              <span className="adm-num font-semibold">{formatPhone(l.number)}</span>
              <span className="text-[12px] text-adm-text-2">{[l.label, l.mms ? "texts and pictures" : "texts only", "via the Profixter Messaging Service"].filter(Boolean).join(" · ")}</span>
            </li>
          ))}
          {!s.lines.length ? <li className="px-3 py-2 text-adm-problem">No texting number is configured.</li> : null}
        </ul>
        <p className="text-[13px] text-adm-text-2">
          Texting registration (A2P 10DLC):{" "}
          {st.registration?.campaignStatus ? (
            <b className="text-adm-ink">
              {st.registration.campaignStatus}
              {st.registration.usecase ? ` · ${st.registration.usecase.replace(/_/g, " ").toLowerCase()}` : ""}
            </b>
          ) : (
            "not checked yet"
          )}
          {st.registration?.checkedAt ? ` · checked ${fullTime(st.registration.checkedAt)}` : ""}. Replies to this number arrive here. Phone verification codes use a separate Twilio Verify service and are never shown.
        </p>
      </section>

      <section className="space-y-3 rounded-adm-md border border-adm-line bg-adm-surface p-4">
        <h2 className="text-[16px] font-semibold">History imports</h2>
        <p className="text-[13px] text-adm-text-2">Each import reads its source page by page, saves its place, and can be paused and resumed. Re-running never duplicates anything. Nothing is sent or changed in the source.</p>
        <ul className="space-y-2">
          {s.imports.map((r) => (
            <li key={r.source} className="rounded-adm-sm border border-adm-line p-3" data-import={r.source}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold">{IMPORT_TEXT[r.source][0]}</span>
                <StatusBadge tone={r.status === "running" ? "info" : r.status === "done" ? "success" : r.status === "failed" ? "problem" : "neutral"}>{r.status === "idle" ? "Not started" : r.status}</StatusBadge>
              </div>
              <p className="mt-1 text-[12px] text-adm-text-2">{IMPORT_TEXT[r.source][1]}</p>
              {r.counts?.fetched ? (
                <p className="adm-num mt-1 text-[12px]">
                  {r.counts.fetched} read · {r.counts.inserted || 0} added · {r.counts.duplicates || 0} already here · {r.counts.skipped || 0} skipped
                  {r.source === "ghl" || r.source === "twilio_messages" ? ` · ${r.counts.matched || 0} matched to customers · ${r.counts.unmatched || 0} unknown` : ""}
                  {r.counts.errors ? ` · ${r.counts.errors} errors` : ""}
                </p>
              ) : null}
              {r.earliestAt ? <p className="mt-0.5 text-[12px] text-adm-text-2">History from {fullTime(r.earliestAt)} to {fullTime(r.latestAt)}</p> : null}
              {r.lastError ? <p className="mt-0.5 text-[12px] text-adm-problem">Last error: {r.lastError}</p> : null}
              <div className="mt-2 flex flex-wrap gap-2">
                {r.status === "running" ? (
                  <Button variant="secondary" onClick={async () => { await importAction(r.source, "pause"); await load(); }}>
                    Pause
                  </Button>
                ) : (
                  <Button
                    variant="secondary"
                    disabled={r.source === "ghl" && !s.ghlConfigured}
                    onClick={() => setConfirm({ title: `${r.status === "idle" ? "Start" : "Resume"} ${IMPORT_TEXT[r.source][0]}?`, consequence: "It runs in the background, a page at a time. It reads only; nothing is sent or changed in the source.", label: r.status === "idle" ? "Start import" : "Resume", run: async () => { await importAction(r.source, "start"); await load(); } })}
                    data-import-start={r.source}
                  >
                    {r.status === "idle" ? "Start" : r.status === "done" ? "Run again" : "Resume"}
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
        <Toggle
          label="Keep GoHighLevel history flowing"
          on={st.ghlHistoryAutoImport}
          detail={s.ghlConfigured ? (st.ghlHistoryAutoImport ? "Every 10 minutes, new GoHighLevel activity is read in (read-only)." : "Off: GoHighLevel history updates only when you run the import.") : "GoHighLevel isn't connected on the server."}
          onToggle={() => change({ ghlHistoryAutoImport: !st.ghlHistoryAutoImport }, st.ghlHistoryAutoImport ? "Stop GoHighLevel updates?" : "Keep GoHighLevel history flowing?", "Read-only: Profixter never sends, tags or changes anything in GoHighLevel.", st.ghlHistoryAutoImport ? "Stop" : "Turn on")}
          data="ghl"
          disabled={!s.ghlConfigured}
        />
      </section>

      <section className="space-y-2 rounded-adm-md border border-adm-line bg-adm-surface p-4" data-comms-health>
        <h2 className="text-[16px] font-semibold">Health (last 24 hours)</h2>
        <ul className="space-y-1 text-[13px]">
          <li>Last incoming text: {s.health.lastInboundAt ? fullTime(s.health.lastInboundAt) : "none yet"}</li>
          <li className={s.health.failedToday ? "text-adm-problem" : ""}>Texts that failed: {s.health.failedToday}</li>
          <li className={s.health.unknownSends ? "text-adm-attn" : ""}>Sends being checked with Twilio: {s.health.unknownSends}</li>
          <li className={s.health.stuckBulk ? "text-adm-problem" : ""}>Bulk texts that look stuck: {s.health.stuckBulk}</li>
          <li className={s.health.staleImports ? "text-adm-problem" : ""}>Imports that stopped reporting: {s.health.staleImports}</li>
          {s.health.events.map((e) => (
            <li key={e.type} className="text-adm-text-2">
              {EVENT_TEXT[e.type] || e.type}: {e.count} (last {fullTime(e.last)})
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-3 rounded-adm-md border border-adm-line bg-adm-surface p-4" data-saved-replies-settings>
        <h2 className="text-[16px] font-semibold">Saved replies</h2>
        <ul className="divide-y divide-adm-line rounded-adm-sm border border-adm-line">
          {boot.savedReplies.map((r) => (
            <li key={r.id} className="flex items-start justify-between gap-2 px-3 py-2">
              <span className="min-w-0">
                <span className="block font-semibold">
                  {r.title} <span className="text-[12px] font-normal text-adm-text-2">· {r.purpose === "marketing" ? "Promotion" : "Service"}</span>
                </span>
                <span className="block whitespace-pre-wrap text-[13px] text-adm-text-2">{r.body}</span>
              </span>
              <Button variant="tertiary" onClick={async () => { await deleteSavedReply(r.id); onChanged(); }}>
                Remove
              </Button>
            </li>
          ))}
          {!boot.savedReplies.length ? <li className="px-3 py-2 text-adm-text-2">None yet.</li> : null}
        </ul>
        <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
          <input value={replyTitle} onChange={(e) => setReplyTitle(e.target.value)} placeholder="Title (e.g. On our way)" className="h-11 rounded-adm-sm border border-adm-line-2 px-3 text-[16px]" data-reply-title />
          <select value={replyPurpose} onChange={(e) => setReplyPurpose(e.target.value as Purpose)} className="h-11 rounded-adm-sm border border-adm-line-2 px-2">
            <option value="service">Service</option>
            <option value="marketing">Promotion</option>
          </select>
          <textarea value={replyBody} onChange={(e) => setReplyBody(e.target.value)} rows={3} placeholder="Text of the reply" className="rounded-adm-sm border border-adm-line-2 px-3 py-2 text-[16px] sm:col-span-2" data-reply-body />
          <Button
            disabled={!replyTitle.trim() || !replyBody.trim()}
            onClick={async () => {
              try {
                await createSavedReply({ title: replyTitle, body: replyBody, purpose: replyPurpose });
                setReplyTitle("");
                setReplyBody("");
                onChanged();
              } catch (e) {
                toast.show(reasonOf(e));
              }
            }}
            data-reply-save
          >
            Save reply
          </Button>
        </div>
      </section>

      <ConfirmSheet
        open={Boolean(confirm)}
        onClose={() => setConfirm(null)}
        title={confirm?.title || ""}
        consequence={confirm?.consequence || ""}
        confirmLabel={confirm?.label || "Confirm"}
        onConfirm={async () => {
          if (confirm) await confirm.run();
        }}
      />
    </div>
  );
}

function Toggle({ label, on, detail, onToggle, data, disabled }: { label: string; on: boolean; detail: string; onToggle: () => void; data: string; disabled?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="font-semibold">{label}</p>
        <p className="text-[13px] text-adm-text-2">{detail}</p>
      </div>
      <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={onToggle} className={`relative h-7 w-12 flex-none rounded-full transition-colors disabled:opacity-40 ${on ? "bg-adm-ok" : "bg-adm-line-2"}`} data-toggle={data}>
        <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-transform ${on ? "translate-x-[22px]" : "translate-x-0.5"}`} />
      </button>
    </div>
  );
}
