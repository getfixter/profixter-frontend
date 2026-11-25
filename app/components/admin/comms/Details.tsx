"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Button, Sheet, StatusBadge, cx } from "@/app/components/admin/ui";
import { fetchTimeline, formatPhone, fullTime, linkConversation, reasonOf, searchComms, shortTime, type ConversationRow, type CustomerPanel, type TimelineItem } from "@/lib/admin/comms";
import MessageItem from "./MessageItem";

/**
 * The customer details panel beside (or, on phones, over) a conversation:
 * numbers, text consent and opt-out, memberships, recent bookings, a link to
 * the full customer record, and the full communication history.
 */
const CONSENT_TEXT: Record<string, [string, "success" | "neutral" | "attention" | "problem"]> = {
  on: ["On", "success"],
  off: ["Off (customer's choice)", "neutral"],
  not_given: ["Not given", "attention"],
  unconfirmed: ["Switched on, not confirmed", "attention"],
};

export function DetailsBody({
  conversation,
  customer,
  candidates,
  canLink,
  onLinked,
  onOpenTimeline,
}: {
  conversation: ConversationRow;
  customer: CustomerPanel | null;
  candidates: { id: string; name: string; email: string }[];
  canLink: boolean;
  onLinked: () => void;
  onOpenTimeline: () => void;
}) {
  const [linkOpen, setLinkOpen] = useState(false);
  if (!customer) {
    return (
      <div className="space-y-3 p-4" data-details-unlinked>
        <p className="text-[15px] font-semibold text-adm-ink">{conversation.linkState === "ambiguous" ? "Several customers use this number" : "Not linked to a customer"}</p>
        <p className="text-[14px] text-adm-text-2">
          {conversation.linkState === "ambiguous"
            ? "Profixter won't guess which customer this is. Choose the right one; nobody's history shows this conversation until you do."
            : "Messages from this number aren't on any customer's history yet. Link it once you know who it is."}
        </p>
        <p className="text-[13px] text-adm-text-2">{conversation.phone ? formatPhone(conversation.phone) : conversation.email}</p>
        {canLink ? (
          <Button onClick={() => setLinkOpen(true)} data-link-open>
            Link to a customer
          </Button>
        ) : null}
        <LinkSheet open={linkOpen} onClose={() => setLinkOpen(false)} conversation={conversation} candidates={candidates} onLinked={onLinked} />
      </div>
    );
  }
  const svc = CONSENT_TEXT[customer.consent.serviceTexts] || CONSENT_TEXT.not_given;
  const mkt = CONSENT_TEXT[customer.consent.marketingTexts] || CONSENT_TEXT.not_given;
  return (
    <div className="space-y-4 p-4 text-[14px]" data-details={customer.id}>
      <div>
        <p className="text-[17px] font-semibold text-adm-ink">{customer.name}</p>
        <p className="text-adm-text-2">{customer.email}</p>
        <Link href={`/admin/customers/${customer.id}`} className="mt-1 inline-block text-[14px] font-semibold text-adm-accent underline-offset-2 hover:underline" data-customer-link>
          Open customer record
        </Link>
      </div>
      <section aria-label="Phone numbers">
        <h3 className="text-[12px] font-semibold uppercase tracking-wide text-adm-text-2">Numbers on record</h3>
        <ul className="mt-1 space-y-1">
          {customer.phones.length ? (
            customer.phones.map((p) => (
              <li key={p.phone} className="flex items-center justify-between gap-2">
                <span className="adm-num">{formatPhone(p.phone)}</span>
                <span className="text-[12px] text-adm-text-2">
                  {p.label}
                  {p.optedOut ? <span className="ml-1 font-semibold text-adm-problem">· STOP</span> : null}
                </span>
              </li>
            ))
          ) : (
            <li className="text-adm-text-2">No phone number on record.</li>
          )}
        </ul>
      </section>
      <section aria-label="Text consent">
        <h3 className="text-[12px] font-semibold uppercase tracking-wide text-adm-text-2">Texting permission</h3>
        <dl className="mt-1 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <dt>Service texts</dt>
            <dd>
              <StatusBadge tone={svc[1]}>{svc[0]}</StatusBadge>
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt>Promotional texts</dt>
            <dd>
              <StatusBadge tone={mkt[1]}>{mkt[0]}</StatusBadge>
            </dd>
          </div>
          {customer.consent.optedOut ? <p className="rounded-adm-sm bg-adm-problem-bg px-2 py-1 text-[13px] text-adm-problem">Replied STOP{customer.consent.optedOutAt ? ` on ${fullTime(customer.consent.optedOutAt)}` : ""}. Nothing can be texted.</p> : null}
        </dl>
      </section>
      <section aria-label="Memberships">
        <h3 className="text-[12px] font-semibold uppercase tracking-wide text-adm-text-2">Membership</h3>
        {customer.memberships.length ? (
          <ul className="mt-1 space-y-1">
            {customer.memberships.map((m, i) => (
              <li key={i}>
                <span className="font-semibold capitalize">{m.plan || "Plan"}</span> <span className="text-adm-text-2">· {m.status}{m.cycle ? ` · ${m.cycle}` : ""}</span>
                {m.address ? <span className="block text-[12px] text-adm-text-2">{m.address}</span> : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-adm-text-2">No membership.</p>
        )}
      </section>
      <section aria-label="Recent bookings">
        <h3 className="text-[12px] font-semibold uppercase tracking-wide text-adm-text-2">Recent bookings</h3>
        {customer.bookings.length ? (
          <ul className="mt-1 space-y-1">
            {customer.bookings.map((b) => (
              <li key={b.number} className="flex justify-between gap-2">
                <span>
                  {b.number} <span className="text-adm-text-2">· {b.service}</span>
                </span>
                <span className="whitespace-nowrap text-[12px] text-adm-text-2">
                  {shortTime(b.date)} · {b.status}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-adm-text-2">No bookings.</p>
        )}
      </section>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={onOpenTimeline} data-timeline-open>
          Full communication history
        </Button>
      </div>
    </div>
  );
}

/** Link an unknown or ambiguous number to a customer (explicit, audited). */
export function LinkSheet({ open, onClose, conversation, candidates, onLinked }: { open: boolean; onClose: () => void; conversation: ConversationRow; candidates: { id: string; name: string; email: string }[]; onLinked: () => void }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<{ id: string; name: string; email: string; phone?: string }[]>([]);
  const [chosen, setChosen] = useState<string>("");
  const [history, setHistory] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (q.trim().length < 2) {
      setHits([]);
      return;
    }
    const ctl = new AbortController();
    const t = setTimeout(() => {
      searchComms(q, ctl.signal)
        .then((r) => setHits(r.customers))
        .catch(() => {});
    }, 250);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [q]);
  const list = [...candidates.map((c) => ({ ...c, phone: conversation.phone })), ...hits.filter((h) => !candidates.some((c) => c.id === h.id))];
  const link = async () => {
    if (!chosen) return;
    setBusy(true);
    setError("");
    try {
      await linkConversation(conversation.id, { userId: chosen, applyToHistory: history, replace: conversation.linkState === "linked" });
      onLinked();
      onClose();
    } catch (e) {
      setError(reasonOf(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet
      open={open}
      onClose={onClose}
      busy={busy}
      title="Link this number to a customer"
      data-sheet="comms-link"
      footer={
        <>
          <Button variant="secondary" large onClick={onClose}>
            Cancel
          </Button>
          <Button large onClick={link} disabled={!chosen} busy={busy} data-link-confirm>
            Link
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-[14px]">
        <p className="text-adm-text-2">
          {conversation.phone ? formatPhone(conversation.phone) : conversation.email}. Choose the customer explicitly; Profixter never links a shared number on its own.
        </p>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search customers by name, phone or email" className="h-11 w-full rounded-adm-sm border border-adm-line-2 bg-adm-surface px-3 text-[16px]" data-link-search aria-label="Search customers" />
        <ul className="divide-y divide-adm-line rounded-adm-sm border border-adm-line" role="radiogroup" aria-label="Customers">
          {list.length ? (
            list.map((c) => (
              <li key={c.id}>
                <label className={cx("flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2", chosen === c.id && "bg-adm-sunk")}>
                  <input type="radio" name="link-target" checked={chosen === c.id} onChange={() => setChosen(c.id)} data-link-option={c.id} />
                  <span className="min-w-0">
                    <span className="block font-semibold text-adm-ink">{c.name}</span>
                    <span className="block truncate text-[12px] text-adm-text-2">
                      {c.email}
                      {candidates.some((x) => x.id === c.id) ? " · uses this number" : ""}
                    </span>
                  </span>
                </label>
              </li>
            ))
          ) : (
            <li className="px-3 py-3 text-adm-text-2">Search to find the customer.</li>
          )}
        </ul>
        <label className="flex items-start gap-2">
          <input type="checkbox" checked={history} onChange={(e) => setHistory(e.target.checked)} className="mt-0.5 h-4 w-4" />
          <span>Put this conversation’s earlier messages on that customer’s history too.</span>
        </label>
        {error ? <p role="alert" className="rounded-adm-sm bg-adm-problem-bg px-3 py-2 text-adm-problem">{error}</p> : null}
      </div>
    </Sheet>
  );
}

const CHANNELS: { id: string; label: string }[] = [
  { id: "all", label: "All" },
  { id: "sms", label: "Texts" },
  { id: "call", label: "Calls" },
  { id: "email", label: "Email" },
  { id: "chat", label: "Other chats" },
  { id: "note", label: "Notes" },
  { id: "booking", label: "Bookings" },
];

/** The unified customer timeline: every source, filterable, older pages on demand. */
export function TimelineSheet({ open, onClose, customerId, name }: { open: boolean; onClose: () => void; customerId: string; name: string }) {
  const [channel, setChannel] = useState("all");
  const [items, setItems] = useState<TimelineItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [sources, setSources] = useState<{ source: string; first: string; count: number }[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(
    async (more: boolean) => {
      setLoading(true);
      setError("");
      try {
        const r = await fetchTimeline(customerId, { channel, ...(more && cursor ? { before: cursor } : {}) });
        setItems((cur) => (more ? [...cur, ...r.items.filter((x) => !cur.some((c) => c.id === x.id))] : r.items));
        setCursor(r.nextCursor);
        setSources(r.sources);
      } catch (e) {
        setError(reasonOf(e, "Couldn't load the history."));
      } finally {
        setLoading(false);
      }
    },
    [customerId, channel, cursor]
  );
  useEffect(() => {
    if (open) void load(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload on open and filter change only
  }, [open, channel, customerId]);
  return (
    <Sheet open={open} onClose={onClose} title={`History with ${name}`} size="full" width="wide" data-sheet="comms-timeline">
      <div className="space-y-3">
        <div role="group" aria-label="Channel" className="flex gap-1 overflow-x-auto pb-1">
          {CHANNELS.map((c) => (
            <button key={c.id} type="button" aria-pressed={channel === c.id} onClick={() => setChannel(c.id)} className="adm-chip" data-timeline-channel={c.id}>
              {c.label}
            </button>
          ))}
        </div>
        {sources.length ? (
          <p className="text-[12px] text-adm-text-2" data-timeline-sources>
            History on record:{" "}
            {sources.map((s, i) => (
              <span key={s.source}>
                {i ? "; " : ""}
                {s.source} since {new Date(s.first).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })} ({s.count})
              </span>
            ))}
            . Profixter’s own emails and bookings are included. Calls to 631-599-1363 appear only if their source is connected.
          </p>
        ) : null}
        {error ? <p role="alert" className="rounded-adm-sm bg-adm-problem-bg px-3 py-2 text-[14px] text-adm-problem">{error}</p> : null}
        <ul className="rounded-adm-md bg-adm-bg py-2" data-timeline>
          {items.map((m) => (
            <MessageItem key={m.id} m={m} />
          ))}
        </ul>
        {!items.length && !loading ? <p className="text-center text-[14px] text-adm-text-2">Nothing on record for this filter.</p> : null}
        {cursor ? (
          <div className="flex justify-center">
            <Button variant="secondary" onClick={() => load(true)} busy={loading} data-timeline-more>
              Load older history
            </Button>
          </div>
        ) : items.length ? (
          <p className="text-center text-[12px] text-adm-text-2">That’s everything Profixter has on record.</p>
        ) : null}
      </div>
    </Sheet>
  );
}
