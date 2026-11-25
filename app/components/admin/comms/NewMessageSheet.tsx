"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Sheet, cx } from "@/app/components/admin/ui";
import { fetchCustomerContact, formatPhone, reasonOf, searchComms, type CustomerPanel, type SearchResult } from "@/lib/admin/comms";

/**
 * New message: pick a customer from the database (whether or not they were
 * ever texted), then one of their numbers on record. Opens the existing
 * conversation for that number, or a new one ready to type in.
 */
export type StartTarget = { userId: string; phone: string; name: string; conversationId: string | null };

export default function NewMessageSheet({ open, onClose, onStart, presetUserId }: { open: boolean; onClose: () => void; onStart: (t: StartTarget) => void; presetUserId?: string | null }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<SearchResult["customers"]>([]);
  const [searching, setSearching] = useState(false);
  const [customer, setCustomer] = useState<CustomerPanel | null>(null);
  const [convs, setConvs] = useState<{ id: string; phone: string }[]>([]);
  const [phone, setPhone] = useState("");
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  /* The parent remounts this sheet each time it opens (key), so its state always starts empty. */
  const choose = useCallback(async (userId: string) => {
    setError("");
    try {
      const r = await fetchCustomerContact(userId);
      setCustomer(r.customer);
      setConvs(r.conversations);
      const firstOk = r.customer.phones.find((p) => !p.optedOut) || r.customer.phones[0];
      setPhone(firstOk?.phone || "");
    } catch (e) {
      setError(reasonOf(e, "Couldn’t open that customer."));
    }
  }, []);

  useEffect(() => {
    if (!open || !presetUserId) return;
    const t = setTimeout(() => void choose(presetUserId), 0);
    return () => clearTimeout(t);
  }, [open, presetUserId, choose]);

  useEffect(() => {
    const ctl = new AbortController();
    const short = q.trim().length < 2;
    const t = setTimeout(() => {
      if (short) {
        setHits([]);
        setSearching(false);
        return;
      }
      setSearching(true);
      searchComms(q, ctl.signal)
        .then((r) => setHits(r.customers))
        .catch(() => {})
        .finally(() => setSearching(false));
    }, short ? 0 : 250);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [q]);


  const existing = convs.find((c) => c.phone === phone);
  const start = () => {
    if (!customer || !phone) return;
    onStart({ userId: customer.id, phone, name: customer.name, conversationId: existing?.id || null });
    onClose();
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="New message"
      initialFocusRef={inputRef}
      data-sheet="comms-new"
      footer={
        customer ? (
          <>
            <Button variant="secondary" large onClick={() => setCustomer(null)}>
              Back
            </Button>
            <Button large onClick={start} disabled={!phone} data-new-start>
              {existing ? "Open conversation" : "Start conversation"}
            </Button>
          </>
        ) : undefined
      }
    >
      {!customer ? (
        <div className="space-y-3">
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            type="search"
            autoComplete="off"
            placeholder="Name, phone or email"
            aria-label="Find a customer"
            className="h-12 w-full rounded-adm-md border border-adm-line-2 bg-adm-surface px-3 text-[16px]"
            data-new-search
          />
          {searching ? <p className="text-[13px] text-adm-text-2">Searching…</p> : null}
          <ul className="divide-y divide-adm-line">
            {hits.map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => choose(c.id)} className="flex min-h-12 w-full items-center justify-between gap-2 px-1 py-2 text-left" data-new-hit={c.id}>
                  <span className="min-w-0">
                    <span className="block font-semibold text-adm-ink">{c.name}</span>
                    <span className="block truncate text-[12px] text-adm-text-2">
                      {[c.phone, c.email, c.town].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <span className="text-[12px] text-adm-text-2">{c.conversationId ? "Has a conversation" : "Never texted"}</span>
                </button>
              </li>
            ))}
          </ul>
          {q.trim().length >= 2 && !searching && !hits.length ? <p className="text-[14px] text-adm-text-2">No customer matches “{q}”.</p> : null}
          {error ? <p role="alert" className="text-[14px] text-adm-problem">{error}</p> : null}
        </div>
      ) : (
        <div className="space-y-3 text-[14px]">
          <p className="text-[16px] font-semibold text-adm-ink">{customer.name}</p>
          {customer.phones.length ? (
            <fieldset>
              <legend className="mb-1 text-[13px] font-semibold text-adm-text-2">Text which number?</legend>
              <ul className="divide-y divide-adm-line rounded-adm-sm border border-adm-line">
                {customer.phones.map((p) => (
                  <li key={p.phone}>
                    <label className={cx("flex min-h-12 cursor-pointer items-center gap-3 px-3 py-2", phone === p.phone && "bg-adm-sunk")}>
                      <input type="radio" name="new-phone" checked={phone === p.phone} onChange={() => setPhone(p.phone)} data-new-phone={p.phone} />
                      <span className="adm-num font-semibold">{formatPhone(p.phone)}</span>
                      <span className="text-[12px] text-adm-text-2">
                        {p.label}
                        {p.optedOut ? <b className="ml-1 text-adm-problem">· replied STOP</b> : null}
                        {convs.some((c) => c.phone === p.phone) ? " · conversation exists" : ""}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
          ) : (
            <p className="rounded-adm-sm bg-adm-sunk px-3 py-2">This customer has no phone number on record. Add one on their customer record first.</p>
          )}
          <p className="text-[12px] text-adm-text-2">You’ll choose the Profixter number and see whether this customer can be texted before sending.</p>
        </div>
      )}
    </Sheet>
  );
}
