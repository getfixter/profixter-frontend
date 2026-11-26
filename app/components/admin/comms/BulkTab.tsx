"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Button, ConfirmSheet, Sheet, StatusBadge, cx, useToast } from "@/app/components/admin/ui";
import {
  approveBulk,
  cancelBulk,
  confirmBulk,
  createBulk,
  fetchBulk,
  fetchBulkList,
  fetchBulkRecipients,
  formatPhone,
  fullTime,
  newKey,
  previewBulk,
  reasonOf,
  retryBulkFailures,
  searchComms,
  updateBulk,
  type Bootstrap,
  type BulkPreview,
  type BulkRecipient,
  type BulkSend,
  type Purpose,
} from "@/lib/admin/comms";

/**
 * Bulk texts. Compose → Preview (the audience is frozen; every exclusion is
 * shown with its reason) → Confirm, now or scheduled in New York time → the
 * owner approves when somebody else confirmed → live per-person results.
 * The confirmed number is a ceiling: nobody outside the previewed audience
 * can be texted.
 */
const NY = "America/New_York";

/** "2026-11-26T10:00" read as New York local time -> UTC ISO. */
export function nyLocalToUtc(local: string): string {
  const [d, t] = local.split("T");
  const [Y, M, D] = d.split("-").map(Number);
  const [h, m] = (t || "00:00").split(":").map(Number);
  const want = Date.UTC(Y, M - 1, D, h, m);
  let guess = want;
  for (let i = 0; i < 3; i++) {
    const p = Object.fromEntries(
      new Intl.DateTimeFormat("en-US", { timeZone: NY, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
        .formatToParts(new Date(guess))
        .map((x) => [x.type, x.value])
    );
    const shown = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour) % 24, Number(p.minute));
    guess += want - shown;
  }
  return new Date(guess).toISOString();
}

const STATUS: Record<BulkSend["status"], [string, "neutral" | "info" | "attention" | "success" | "problem"]> = {
  draft: ["Draft", "neutral"],
  previewed: ["Previewed", "info"],
  pending_approval: ["Waiting for owner approval", "attention"],
  scheduled: ["Scheduled", "info"],
  sending: ["Sending", "info"],
  completed: ["Completed", "success"],
  canceled: ["Canceled", "neutral"],
  halted: ["Halted: audience changed", "problem"],
};
const RECIPIENT_LABEL: Record<string, string> = {
  eligible: "Waiting",
  sending: "Sending",
  sent: "Accepted by Twilio",
  delivered: "Delivered",
  undelivered: "Not delivered",
  failed: "Failed",
  unknown: "Checking with Twilio",
  skipped: "Skipped at send time",
  canceled: "Canceled",
  excluded: "Excluded",
};

export default function BulkTab({ boot, preselected, onConsumePreselected }: { boot: Bootstrap; preselected: string[] | null; onConsumePreselected: () => void }) {
  const [list, setList] = useState<BulkSend[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [composer, setComposer] = useState<{ open: boolean; initialIds: string[] }>({ open: false, initialIds: [] });
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setList(await fetchBulkList());
    } catch (e) {
      setError(reasonOf(e, "Couldn't load bulk texts."));
    }
  }, []);
  useEffect(() => {
    // Started from a callback: the loader sets state when its request returns.
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);
  useEffect(() => {
    if (!preselected?.length) return;
    const t = setTimeout(() => {
      setComposer({ open: true, initialIds: preselected });
      onConsumePreselected();
    }, 0);
    return () => clearTimeout(t);
  }, [preselected, onConsumePreselected]);

  return (
    <div className="space-y-4 p-1" data-bulk-tab>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-[17px] font-semibold text-adm-ink">Bulk texts</h2>
          <p className="text-[13px] text-adm-text-2">Only customers with the right texting permission are included. You’ll see exactly who before anything is sent.</p>
        </div>
        <Button onClick={() => setComposer({ open: true, initialIds: [] })} data-bulk-new>
          New bulk text
        </Button>
      </div>
      {!boot.sending.bulk.on ? <p className="rounded-adm-sm bg-adm-attn-bg px-3 py-2 text-[13px] text-adm-ink" data-bulk-off>{boot.sending.bulk.reason}</p> : null}
      {error ? <p role="alert" className="text-adm-problem">{error}</p> : null}
      {!list ? (
        <p className="text-[14px] text-adm-text-2">Loading…</p>
      ) : !list.length ? (
        <p className="rounded-adm-md border border-dashed border-adm-line p-6 text-center text-[14px] text-adm-text-2">No bulk texts yet.</p>
      ) : (
        <ul className="divide-y divide-adm-line overflow-hidden rounded-adm-md border border-adm-line bg-adm-surface">
          {list.map((b) => (
            <li key={b.id}>
              <button type="button" className="flex min-h-[60px] w-full items-center gap-3 px-3 py-2 text-left" onClick={() => setOpenId(b.id)} data-bulk-row={b.id}>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-adm-ink">
                    {b.number} {b.name ? `· ${b.name}` : ""}
                  </span>
                  <span className="block truncate text-[12px] text-adm-text-2">
                    {b.purpose === "marketing" ? "Promotion" : "Service"} · {b.audience.label} · {b.confirmedCount || b.counts.eligible} people
                    {b.scheduledFor && ["scheduled", "pending_approval"].includes(b.status) ? ` · ${fullTime(b.scheduledFor)}` : ""}
                  </span>
                </span>
                <StatusBadge tone={STATUS[b.status][1]}>{STATUS[b.status][0]}</StatusBadge>
              </button>
            </li>
          ))}
        </ul>
      )}
      <Composer
        boot={boot}
        open={composer.open}
        initialIds={composer.initialIds}
        onClose={() => setComposer({ open: false, initialIds: [] })}
        onDone={(id) => {
          setComposer({ open: false, initialIds: [] });
          void load();
          setOpenId(id);
        }}
      />
      {openId ? <Detail boot={boot} id={openId} onClose={() => { setOpenId(null); void load(); }} /> : null}
    </div>
  );
}

/* ================================================================ composer */

function Composer({ boot, open, initialIds, onClose, onDone }: { boot: Bootstrap; open: boolean; initialIds: string[]; onClose: () => void; onDone: (id: string) => void }) {
  const [step, setStep] = useState<"compose" | "preview">("compose");
  const [name, setName] = useState("");
  const [purpose, setPurpose] = useState<Purpose>("service");
  const [line, setLine] = useState(boot.lines[0]?.number || "");
  const [audienceType, setAudienceType] = useState<"segment" | "selected">("segment");
  const [segment, setSegment] = useState(boot.segments[0]?.key || "all");
  const [picked, setPicked] = useState<{ id: string; name: string }[]>([]);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<{ id: string; name: string; phone: string }[]>([]);
  const [body, setBody] = useState("");
  const [bulk, setBulk] = useState<BulkSend | null>(null);
  const [preview, setPreview] = useState<BulkPreview | null>(null);
  const [when, setWhen] = useState<"now" | "later">("now");
  const [at, setAt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmKey, setConfirmKey] = useState(newKey());

  useEffect(() => {
    if (!open) return;
    setStep("compose");
    setName("");
    setPurpose("service");
    setBody("");
    setBulk(null);
    setPreview(null);
    setError("");
    setWhen("now");
    setAt("");
    setConfirmKey(newKey());
    if (initialIds.length) {
      setAudienceType("selected");
      setPicked(initialIds.map((id) => ({ id, name: "Selected customer" })));
    } else {
      setAudienceType("segment");
      setPicked([]);
    }
  }, [open, initialIds]);

  useEffect(() => {
    if (q.trim().length < 2) {
      setHits([]);
      return;
    }
    const ctl = new AbortController();
    const t = setTimeout(() => searchComms(q, ctl.signal).then((r) => setHits(r.customers)).catch(() => {}), 220);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [q]);

  const audience = audienceType === "segment" ? { type: "segment" as const, segment } : { type: "selected" as const, userIds: picked.map((p) => p.id) };
  const ready = body.trim() && line && (audienceType === "segment" ? segment : picked.length);

  const toPreview = async () => {
    setBusy(true);
    setError("");
    try {
      const saved = bulk ? await updateBulk(bulk.id, { name, purpose, lineNumber: line, body, audience }) : await createBulk({ name, purpose, lineNumber: line, body, audience });
      setBulk(saved);
      const p = await previewBulk(saved.id);
      setPreview(p);
      setBulk(p.bulk);
      setStep("preview");
      setConfirmKey(newKey());
    } catch (e) {
      setError(reasonOf(e));
    } finally {
      setBusy(false);
    }
  };

  const doConfirm = async () => {
    if (!bulk || !preview) return;
    const scheduledFor = when === "later" && at ? nyLocalToUtc(at) : null;
    // The exact people and message on this screen (their fingerprint), not just how many.
    const done = await confirmBulk(bulk.id, { expectedEligible: preview.bulk.counts.eligible, expectedHash: preview.bulk.snapshotHash, scheduledFor, confirmKey });
    onDone(done.id);
  };

  const lineLabel = formatPhone(line);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      busy={busy}
      dirty={Boolean(body) && step === "compose"}
      size="full"
      width="wide"
      title={step === "compose" ? "New bulk text" : "Review before sending"}
      data-sheet="comms-bulk"
      footer={
        step === "compose" ? (
          <>
            <Button variant="secondary" large onClick={onClose}>
              Cancel
            </Button>
            <Button large onClick={toPreview} disabled={!ready} busy={busy} data-bulk-preview>
              Preview recipients
            </Button>
          </>
        ) : (
          <>
            <Button variant="secondary" large onClick={() => setStep("compose")}>
              Edit
            </Button>
            <Button large onClick={() => setConfirmOpen(true)} disabled={!preview?.bulk.counts.eligible || (when === "later" && !at) || !boot.sending.bulk.on} data-bulk-confirm-open>
              {when === "later" ? "Schedule" : "Send"} to {preview?.bulk.counts.eligible ?? 0}
            </Button>
          </>
        )
      }
    >
      {step === "compose" ? (
        <div className="space-y-4 text-[14px]">
          <label className="block">
            <span className="mb-1 block font-semibold">Name (only you see it)</span>
            <input value={name} onChange={(e) => setName(e.target.value)} className="h-11 w-full rounded-adm-sm border border-adm-line-2 px-3 text-[16px]" placeholder="e.g. Friday route in Huntington" data-bulk-name />
          </label>
          <fieldset>
            <legend className="mb-1 font-semibold">What kind of message is this?</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {(
                [
                  ["service", "Service message", "About their visits, membership or account. Goes only to customers who turned on service texts."],
                  ["marketing", "Promotion", "Offers and announcements. Goes only to customers with confirmed promotional-text consent, 11am-6pm. “Reply STOP to opt out.” is added."],
                ] as const
              ).map(([v, t, h]) => (
                <label key={v} className={cx("flex cursor-pointer gap-2 rounded-adm-md border p-3", purpose === v ? "border-adm-ink bg-adm-sunk" : "border-adm-line")}>
                  <input type="radio" name="bulk-purpose" checked={purpose === v} onChange={() => setPurpose(v)} data-bulk-purpose={v} />
                  <span>
                    <span className="block font-semibold">{t}</span>
                    <span className="block text-[12px] text-adm-text-2">{h}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <label className="block">
            <span className="mb-1 block font-semibold">Send from</span>
            {boot.lines.length > 1 ? (
              <select value={line} onChange={(e) => setLine(e.target.value)} className="h-11 w-full rounded-adm-sm border border-adm-line-2 px-2" data-bulk-line>
                {boot.lines.map((l) => (
                  <option key={l.number} value={l.number}>
                    {formatPhone(l.number)}
                    {l.label ? ` · ${l.label}` : ""}
                  </option>
                ))}
              </select>
            ) : (
              <span className="adm-num block font-semibold" data-bulk-line-fixed>{lineLabel || "No number configured"}</span>
            )}
          </label>
          <fieldset>
            <legend className="mb-1 font-semibold">Who gets it</legend>
            <div className="mb-2 inline-flex rounded-full bg-adm-sunk p-0.5">
              <button type="button" aria-pressed={audienceType === "segment"} className={cx("rounded-full px-3 py-1.5 font-semibold", audienceType === "segment" ? "bg-adm-surface shadow-sm" : "text-adm-text-2")} onClick={() => setAudienceType("segment")} data-bulk-audience="segment">
                A customer group
              </button>
              <button type="button" aria-pressed={audienceType === "selected"} className={cx("rounded-full px-3 py-1.5 font-semibold", audienceType === "selected" ? "bg-adm-surface shadow-sm" : "text-adm-text-2")} onClick={() => setAudienceType("selected")} data-bulk-audience="selected">
                Specific customers
              </button>
            </div>
            {audienceType === "segment" ? (
              <select value={segment} onChange={(e) => setSegment(e.target.value)} className="h-11 w-full rounded-adm-sm border border-adm-line-2 px-2" data-bulk-segment>
                {boot.segments.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </select>
            ) : (
              <div className="space-y-2">
                <input value={q} onChange={(e) => setQ(e.target.value)} className="h-11 w-full rounded-adm-sm border border-adm-line-2 px-3 text-[16px]" placeholder="Add customers by name, phone or email" aria-label="Add customers" data-bulk-search />
                {hits.length ? (
                  <ul className="max-h-48 divide-y divide-adm-line overflow-y-auto rounded-adm-sm border border-adm-line">
                    {hits.map((h) => (
                      <li key={h.id}>
                        <button type="button" disabled={picked.some((p) => p.id === h.id)} className="flex min-h-11 w-full items-center justify-between px-3 text-left disabled:opacity-50" onClick={() => setPicked((cur) => [...cur, { id: h.id, name: h.name }])} data-bulk-add={h.id}>
                          <span>{h.name}</span>
                          <span className="text-[12px] text-adm-text-2">{h.phone || "no phone"}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <p className="text-[13px] font-semibold" data-bulk-picked-count>
                  {picked.length} selected
                </p>
                {picked.length ? (
                  <ul className="flex flex-wrap gap-1">
                    {picked.slice(0, 60).map((p) => (
                      <li key={p.id} className="inline-flex items-center gap-1 rounded-full bg-adm-sunk px-2 py-0.5 text-[12px]">
                        {p.name}
                        <button type="button" aria-label={`Remove ${p.name}`} onClick={() => setPicked((cur) => cur.filter((x) => x.id !== p.id))}>
                          ×
                        </button>
                      </li>
                    ))}
                    {picked.length > 60 ? <li className="text-[12px] text-adm-text-2">and {picked.length - 60} more</li> : null}
                  </ul>
                ) : null}
              </div>
            )}
          </fieldset>
          <label className="block">
            <span className="mb-1 flex items-center justify-between font-semibold">
              <span>Message</span>
              <button type="button" className="text-[13px] font-semibold text-adm-accent" onClick={() => setBody((b) => `${b}{firstName}`)} data-bulk-insert-first>
                + First name
              </button>
            </span>
            <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={5} className="w-full rounded-adm-sm border border-adm-line-2 px-3 py-2 text-[16px]" placeholder="Hi {firstName}, …" data-bulk-body />
            <span className="mt-1 block text-[12px] text-adm-text-2">{body.length} characters. {"{firstName}"} becomes each customer’s first name (or “there”).</span>
          </label>
          {boot.savedReplies.length ? (
            <div className="flex flex-wrap gap-1">
              {boot.savedReplies.map((r) => (
                <button key={r.id} type="button" className="adm-chip" onClick={() => { setBody(r.body); setPurpose(r.purpose); }}>
                  {r.title}
                </button>
              ))}
            </div>
          ) : null}
          {error ? <p role="alert" className="rounded-adm-sm bg-adm-problem-bg px-3 py-2 text-adm-problem">{error}</p> : null}
        </div>
      ) : preview ? (
        <div className="space-y-4 text-[14px]" data-bulk-review>
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-adm-md border border-adm-line p-3">
              <p className="adm-num text-[22px] font-semibold" data-bulk-eligible>{preview.bulk.counts.eligible}</p>
              <p className="text-[12px] text-adm-text-2">will get it</p>
            </div>
            <div className="rounded-adm-md border border-adm-line p-3">
              <p className="adm-num text-[22px] font-semibold">{preview.bulk.counts.excluded}</p>
              <p className="text-[12px] text-adm-text-2">left out</p>
            </div>
            <div className="rounded-adm-md border border-adm-line p-3">
              <p className="adm-num text-[22px] font-semibold">{preview.maxSegments || 1}</p>
              <p className="text-[12px] text-adm-text-2">segment{preview.maxSegments === 1 ? "" : "s"} each</p>
            </div>
          </div>
          <p className="text-adm-text-2">
            From <b className="adm-num text-adm-ink">{lineLabel}</b> · {purpose === "marketing" ? "Promotion" : "Service message"} · {preview.bulk.audience.label}. About {preview.bulk.counts.eligible * (preview.maxSegments || 1)} segments in total; Twilio bills per segment.
          </p>
          {preview.exclusions.length ? (
            <section>
              <h3 className="mb-1 font-semibold">Left out, and why</h3>
              <ul className="divide-y divide-adm-line rounded-adm-sm border border-adm-line" data-bulk-exclusions>
                {preview.exclusions.map((x) => (
                  <li key={x.reason} className="flex justify-between gap-3 px-3 py-2" data-exclusion={x.reason}>
                    <span>{x.text}</span>
                    <b className="adm-num">{x.count}</b>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          <section>
            <h3 className="mb-1 font-semibold">How it will read</h3>
            <ul className="space-y-2">
              {preview.samples.map((s, i) => (
                <li key={i} className="rounded-adm-md bg-adm-sunk p-3" data-bulk-sample>
                  <p className="mb-1 text-[12px] text-adm-text-2">To {s.name}</p>
                  <p className="whitespace-pre-wrap">{s.body}</p>
                </li>
              ))}
            </ul>
          </section>
          <fieldset>
            <legend className="mb-1 font-semibold">When</legend>
            <label className="mr-4 inline-flex items-center gap-2">
              <input type="radio" checked={when === "now"} onChange={() => setWhen("now")} /> Now
            </label>
            <label className="inline-flex items-center gap-2">
              <input type="radio" checked={when === "later"} onChange={() => setWhen("later")} data-bulk-later /> Schedule (New York time)
            </label>
            {when === "later" ? <input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} className="mt-2 block h-11 rounded-adm-sm border border-adm-line-2 px-2" data-bulk-at /> : null}
            <p className="mt-1 text-[12px] text-adm-text-2">
              Texts go out only between {purpose === "marketing" ? "11am and 6pm" : "8am and 9pm"} New York time; outside that window they wait. Everyone’s permission is checked again just before their text.
            </p>
          </fieldset>
          {!boot.can.approve ? <p className="rounded-adm-sm bg-adm-attn-bg px-3 py-2">The owner approves bulk texts before they go out. Confirming sends it for approval.</p> : null}
          {!boot.sending.bulk.on ? <p className="rounded-adm-sm bg-adm-attn-bg px-3 py-2">{boot.sending.bulk.reason}</p> : null}
        </div>
      ) : null}
      <ConfirmSheet
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title={`${when === "later" ? "Schedule" : "Send"} this text to ${preview?.bulk.counts.eligible ?? 0} people?`}
        consequence={`From ${lineLabel}. ${when === "later" && at ? `Starts ${at.replace("T", " at ")} New York time. ` : ""}${boot.can.approve ? "" : "It waits for the owner's approval. "}Only the people in this preview can receive it.`}
        confirmLabel={boot.can.approve ? (when === "later" ? "Schedule" : "Send now") : "Send for approval"}
        onConfirm={doConfirm}
      />
    </Sheet>
  );
}

/* ================================================================== detail */

function Detail({ boot, id, onClose }: { boot: Bootstrap; id: string; onClose: () => void }) {
  const toast = useToast();
  const [bulk, setBulk] = useState<BulkSend | null>(null);
  const [rows, setRows] = useState<BulkRecipient[]>([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [next, setNext] = useState<string | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const load = useCallback(async () => {
    const b = await fetchBulk(id);
    setBulk(b);
    const r = await fetchBulkRecipients(id, statusFilter ? { status: statusFilter } : {});
    setRows(r.items);
    setNext(r.next);
  }, [id, statusFilter]);
  useEffect(() => {
    // Started from a callback: the loader sets state when its request returns.
    const t = setTimeout(() => void load().catch(() => {}), 0);
    return () => clearTimeout(t);
  }, [load]);
  useEffect(() => {
    if (!bulk || !["scheduled", "sending"].includes(bulk.status)) return;
    const t = setInterval(() => void load().catch(() => {}), 5000);
    return () => clearInterval(t);
  }, [bulk, load]);
  const counts = useMemo(() => bulk?.recipientCounts || {}, [bulk]);
  if (!bulk) return null;
  const failures = (counts.failed || 0) + (counts.undelivered || 0);
  return (
    <Sheet open onClose={onClose} title={`${bulk.number}${bulk.name ? ` · ${bulk.name}` : ""}`} size="full" width="wide" data-sheet="comms-bulk-detail">
      <div className="space-y-4 text-[14px]" data-bulk-detail={bulk.id}>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge tone={STATUS[bulk.status][1]}>{STATUS[bulk.status][0]}</StatusBadge>
          <span className="text-adm-text-2">
            {bulk.purpose === "marketing" ? "Promotion" : "Service"} · from <span className="adm-num">{formatPhone(bulk.lineNumber)}</span> · {bulk.audience.label}
          </span>
        </div>
        {bulk.status === "halted" ? <p role="alert" className="rounded-adm-sm bg-adm-problem-bg px-3 py-2 text-adm-problem" data-bulk-halted>{bulk.haltedReason}</p> : null}
        <p className="whitespace-pre-wrap rounded-adm-md bg-adm-sunk p-3">{bulk.body}</p>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-[13px] sm:grid-cols-3">
          <div>
            <dt className="text-adm-text-2">Confirmed audience</dt>
            <dd className="adm-num font-semibold">{bulk.confirmedCount}</dd>
          </div>
          <div>
            <dt className="text-adm-text-2">Created by</dt>
            <dd>{bulk.createdByName}</dd>
          </div>
          <div>
            <dt className="text-adm-text-2">Approved by</dt>
            <dd>{bulk.approvedByName || "Not yet"}</dd>
          </div>
          {bulk.scheduledFor ? (
            <div>
              <dt className="text-adm-text-2">Starts</dt>
              <dd>{fullTime(bulk.scheduledFor)}</dd>
            </div>
          ) : null}
          {bulk.completedAt ? (
            <div>
              <dt className="text-adm-text-2">Finished</dt>
              <dd>{fullTime(bulk.completedAt)}</dd>
            </div>
          ) : null}
        </dl>
        <div className="flex flex-wrap gap-1" role="group" aria-label="Filter recipients" data-bulk-counts>
          <button type="button" className="adm-chip" aria-pressed={!statusFilter} onClick={() => setStatusFilter("")}>
            All
          </button>
          {Object.entries(counts).map(([s, n]) => (
            <button key={s} type="button" className="adm-chip" aria-pressed={statusFilter === s} onClick={() => setStatusFilter(s)} data-recipient-filter={s}>
              {RECIPIENT_LABEL[s] || s} <span className="adm-num opacity-80">{n}</span>
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          {bulk.status === "pending_approval" && boot.can.approve ? (
            <Button
              onClick={async () => {
                try {
                  await approveBulk(bulk.id, bulk.snapshotHash);
                  toast.show("Approved. It goes out on schedule.");
                  await load();
                } catch (e) {
                  toast.show(reasonOf(e));
                }
              }}
              data-bulk-approve
            >
              Approve and send
            </Button>
          ) : null}
          {["draft", "previewed", "pending_approval", "scheduled", "sending"].includes(bulk.status) ? (
            <Button variant="danger" onClick={() => setCancelOpen(true)} data-bulk-cancel>
              Cancel bulk text
            </Button>
          ) : null}
          {failures && ["completed", "sending"].includes(bulk.status) ? (
            <Button
              variant="secondary"
              onClick={async () => {
                try {
                  const r = await retryBulkFailures(bulk.id);
                  toast.show(r.created ? `Retrying ${r.created} failed text${r.created === 1 ? "" : "s"}.` : "Every failure has already been retried.");
                  await load();
                } catch (e) {
                  toast.show(reasonOf(e));
                }
              }}
              data-bulk-retry
            >
              Retry {failures} failed
            </Button>
          ) : null}
        </div>
        <ul className="divide-y divide-adm-line rounded-adm-md border border-adm-line" data-bulk-recipients>
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-baseline justify-between gap-2 px-3 py-2" data-recipient={r.status}>
              <span className="min-w-0">
                <span className="font-semibold">{r.name}</span> <span className="adm-num text-[12px] text-adm-text-2">{r.phone ? formatPhone(r.phone) : ""}</span>
                {r.retryOf ? <span className="ml-1 text-[12px] text-adm-text-2">(retry)</span> : null}
                {r.reason ? <span className="block text-[12px] text-adm-text-2">{r.reason}</span> : null}
              </span>
              <span className={cx("text-[12px] font-semibold", ["failed", "undelivered"].includes(r.status) ? "text-adm-problem" : r.status === "delivered" ? "text-adm-ok" : "text-adm-text-2")}>{RECIPIENT_LABEL[r.status] || r.status}</span>
            </li>
          ))}
          {!rows.length ? <li className="px-3 py-3 text-adm-text-2">No recipients in this view.</li> : null}
        </ul>
        {next ? (
          <Button
            variant="secondary"
            onClick={async () => {
              const r = await fetchBulkRecipients(id, { ...(statusFilter ? { status: statusFilter } : {}), after: next });
              setRows((cur) => [...cur, ...r.items]);
              setNext(r.next);
            }}
          >
            Show more
          </Button>
        ) : null}
      </div>
      <ConfirmSheet
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title="Cancel this bulk text?"
        consequence="Everyone who hasn't been sent their text yet is canceled. Texts already handed to Twilio may still be delivered."
        confirmLabel="Cancel bulk text"
        tone="danger"
        onConfirm={async () => {
          const r = await cancelBulk(bulk.id);
          toast.show(`Canceled. ${r.canceled} text${r.canceled === 1 ? "" : "s"} will not be sent.`);
          await load();
        }}
      />
    </Sheet>
  );
}
