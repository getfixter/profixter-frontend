"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Button, IconButton, Menu, cx, useToast } from "@/app/components/admin/ui";
import {
  addInternalNote,
  codeOf,
  fetchEligibility,
  fetchMessages,
  fetchThreadChanges,
  formatPhone,
  isOffline,
  newKey,
  noAnswer,
  reasonOf,
  retryMessage,
  sendText,
  uploadMedia,
  type Bootstrap,
  type ConversationRow,
  type Eligibility,
  type Message,
  type Purpose,
} from "@/lib/admin/comms";
import MessageItem from "./MessageItem";
import { AttachIcon, BackIcon, InfoIcon, MoreIcon, NoteIcon, SendIcon } from "./icons";

/**
 * A conversation: header, messages (older pages load as you scroll up), and
 * the composer. For a brand-new conversation (from New message or a customer
 * record) `draft` names the customer and number until the first send creates
 * the conversation.
 *
 * DRAFTS, KEYS AND DOUBLE SENDS. The typed text is saved per conversation
 * (sessionStorage) and survives switching threads and live updates. Each Send
 * press has an idempotency key that is kept until the server answers: a
 * network failure keeps both the text and the key, so pressing Send again can
 * only ever confirm the same message, never send a second one. The text is
 * cleared only after the server has accepted the send.
 */
type DraftTarget = { userId: string; phone: string; name: string };
type Props = {
  boot: Bootstrap;
  conversation: ConversationRow | null;
  draft?: DraftTarget | null;
  focusMessageId?: string | null;
  onBack: () => void;
  onToggleDetails: () => void;
  detailsOpen: boolean;
  onChanged: (row?: ConversationRow) => void;
  onCreated: (conversationId: string) => void;
  menuItems: { label: string; onSelect: () => void; tone?: "default" | "destructive"; hint?: string }[];
};

type DraftState = { body: string; key: string; purpose: Purpose };
const draftStoreKey = (id: string) => `cx-draft:${id}`;
function loadDraft(id: string): DraftState {
  try {
    const raw = sessionStorage.getItem(draftStoreKey(id));
    if (raw) {
      const d = JSON.parse(raw);
      if (typeof d.body === "string") return { body: d.body, key: d.key || newKey(), purpose: d.purpose === "marketing" ? "marketing" : "service" };
    }
  } catch {
    /* private mode: drafts live in memory only */
  }
  return { body: "", key: newKey(), purpose: "service" };
}
function saveDraft(id: string, d: DraftState) {
  try {
    if (d.body) sessionStorage.setItem(draftStoreKey(id), JSON.stringify(d));
    else sessionStorage.removeItem(draftStoreKey(id));
  } catch {
    /* ignore */
  }
}

export default function Thread({ boot, conversation, draft = null, focusMessageId, onBack, onToggleDetails, detailsOpen, onChanged, onCreated, menuItems }: Props) {
  const toast = useToast();
  const convId = conversation?.id || "";
  const storeId = convId || (draft ? `new:${draft.userId}:${draft.phone}` : "none");
  const [items, setItems] = useState<Message[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(Boolean(convId));
  const [loadError, setLoadError] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  const bottomPinned = useRef(true);
  const restore = useRef<{ height: number; top: number } | null>(null);
  const token = useRef(new Date().toISOString());
  const [highlight, setHighlight] = useState<string | null>(focusMessageId || null);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLButtonElement>(null);

  /* ---------------- composer state ---------------- */
  const [mode, setMode] = useState<"text" | "note">("text");
  const [d, setD] = useState<DraftState>(() => loadDraft(storeId));
  const [line, setLine] = useState(conversation?.lineNumber || boot.lines[0]?.number || "");
  const [media, setMedia] = useState<{ id: string; name: string }[]>([]);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");
  const [elig, setElig] = useState<Eligibility | null>(null);
  const [ack, setAck] = useState(false);
  const [repliesOpen, setRepliesOpen] = useState(false);
  const repliesRef = useRef<HTMLButtonElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setD(loadDraft(storeId));
    setMedia([]);
    setSendError("");
    setAck(false);
    setMode("text");
    setLine(conversation?.lineNumber && boot.lines.some((l) => l.number === conversation.lineNumber) ? conversation.lineNumber : boot.lines[0]?.number || "");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset per conversation only
  }, [storeId]);
  useEffect(() => saveDraft(storeId, d), [storeId, d]);

  /* ---------------- messages ---------------- */
  const merge = useCallback((incoming: Message[]) => {
    if (!incoming.length) return;
    setItems((cur) => {
      const byId = new Map(cur.map((m) => [m.id, m]));
      for (const m of incoming) byId.set(m.id, m);
      return [...byId.values()].sort((a, b) => new Date(a.occurredAt).getTime() - new Date(b.occurredAt).getTime() || (a.id < b.id ? -1 : 1));
    });
  }, []);

  useEffect(() => {
    if (!convId) {
      setItems([]);
      setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);
    setLoadError("");
    setItems([]);
    bottomPinned.current = true;
    token.current = new Date().toISOString();
    fetchMessages(convId)
      .then((page) => {
        if (!alive) return;
        setItems(page.items.slice().reverse());
        setHasMore(page.hasMore);
      })
      .catch((e) => alive && setLoadError(isOffline(e) ? "You're offline. Messages will load when you're back online." : "Couldn't load this conversation."))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [convId]);

  // Live: status changes and new messages in this thread, every 3 seconds while visible.
  useEffect(() => {
    if (!convId) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        if (document.visibilityState === "visible") {
          const ch = await fetchThreadChanges(convId, token.current);
          if (stop) return;
          token.current = ch.token;
          merge(ch.items);
        }
      } catch {
        /* offline: the inbox shows the banner; retry next tick */
      }
      if (!stop) timer = setTimeout(tick, 3000);
    };
    timer = setTimeout(tick, 3000);
    const now = () => {
      clearTimeout(timer);
      void tick();
    };
    window.addEventListener("online", now);
    return () => {
      stop = true;
      clearTimeout(timer);
      window.removeEventListener("online", now);
    };
  }, [convId, merge]);

  const loadOlder = useCallback(async () => {
    if (!convId || !hasMore || !items.length) return;
    const el = listRef.current;
    if (el) restore.current = { height: el.scrollHeight, top: el.scrollTop };
    try {
      const page = await fetchMessages(convId, { before: items[0].id });
      setHasMore(page.hasMore);
      merge(page.items);
    } catch {
      restore.current = null;
    }
  }, [convId, hasMore, items, merge]);

  // Keep the reading position: pinned to the bottom for new messages, anchored when older ones load above.
  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el) return;
    if (restore.current) {
      el.scrollTop = el.scrollHeight - restore.current.height + restore.current.top;
      restore.current = null;
    } else if (highlight) {
      const target = el.querySelector(`[data-msg="${highlight}"]`);
      if (target) {
        (target as HTMLElement).scrollIntoView({ block: "center" });
        setTimeout(() => setHighlight(null), 2500);
      }
    } else if (bottomPinned.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [items, highlight]);

  // A searched message that is older than the first page: keep loading until it appears.
  useEffect(() => {
    if (highlight && !loading && items.length && hasMore && !items.some((m) => m.id === highlight)) void loadOlder();
  }, [highlight, items, hasMore, loading, loadOlder]);

  const onScroll = () => {
    const el = listRef.current;
    if (!el) return;
    bottomPinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    if (el.scrollTop < 120 && hasMore) void loadOlder();
  };

  /* ---------------- eligibility ---------------- */
  const target = useMemo(() => (convId ? { conversationId: convId } : draft ? { userId: draft.userId, phone: draft.phone } : null), [convId, draft]);
  useEffect(() => {
    if (!target || !boot.can.send) return;
    let alive = true;
    setElig(null);
    fetchEligibility({ ...target, purpose: d.purpose })
      .then((e) => alive && setElig(e))
      .catch(() => alive && setElig(null));
    return () => {
      alive = false;
    };
  }, [target, d.purpose, boot.can.send, items.length]);

  const lineInfo = boot.lines.find((l) => l.number === line);
  const needsAck = Boolean(elig?.warnings?.some((w) => w.requiresAck));
  const canText = boot.can.send && boot.sending.manual.on && Boolean(elig?.eligible) && Boolean(lineInfo) && (!needsAck || ack);
  const segments = Math.max(1, Math.ceil(d.body.length / (/^[\x00-\x7F]*$/.test(d.body) ? 153 : 67)));

  /* ---------------- send ---------------- */
  const doSend = async () => {
    if (sending) return;
    const text = d.body.trim();
    setSendError("");
    if (mode === "note") {
      if (!text || !convId) return;
      setSending(true);
      try {
        const note = await addInternalNote(convId, text, d.key);
        merge([note]);
        setD({ body: "", key: newKey(), purpose: d.purpose });
        bottomPinned.current = true;
        onChanged();
      } catch (e) {
        setSendError(isOffline(e) ? "You're offline. The note is kept; press Add note again when you're back." : reasonOf(e));
      } finally {
        setSending(false);
      }
      return;
    }
    if ((!text && !media.length) || !canText) return;
    setSending(true);
    const localKey = d.key;
    const pending: Message = {
      id: `pending-${localKey}`,
      conversationId: convId || null,
      channel: "sms",
      channelLabel: "",
      direction: "outbound",
      kind: "manual",
      body: text,
      subject: "",
      media: media.map((m, i) => ({ index: i, name: m.name, contentType: "image/jpeg", available: false, external: false })),
      metadataOnly: false,
      from: line,
      to: conversation?.phone || draft?.phone || "",
      lineNumber: line,
      authorName: boot.me.name,
      automationType: "",
      purpose: d.purpose,
      status: "sending",
      errorCode: "",
      errorMessage: "",
      segments,
      source: "Profixter",
      call: null,
      retryable: false,
      occurredAt: new Date().toISOString(),
      pending: true,
      localKey,
    };
    bottomPinned.current = true;
    setItems((cur) => [...cur.filter((m) => m.localKey !== localKey), pending]);
    try {
      const res = await sendText({
        ...(convId ? { conversationId: convId } : { userId: draft!.userId, toPhone: draft!.phone }),
        lineNumber: line,
        body: text,
        mediaIds: media.map((m) => m.id),
        purpose: d.purpose,
        idempotencyKey: localKey,
        quietHoursAck: ack,
      });
      setItems((cur) => cur.filter((m) => m.localKey !== localKey));
      merge([res.message]);
      setD({ body: "", key: newKey(), purpose: d.purpose });
      try {
        sessionStorage.removeItem(draftStoreKey(storeId));
      } catch {
        /* ignore */
      }
      setMedia([]);
      setAck(false);
      if (!convId) onCreated(res.conversationId);
      else onChanged();
      if (res.message.status === "failed") setSendError(res.message.errorMessage || "Twilio refused this text.");
    } catch (e) {
      setItems((cur) => cur.filter((m) => m.localKey !== localKey));
      if (noAnswer(e)) {
        // The server may or may not have it. Keep the text AND the key: pressing Send again only confirms the same message.
        setSendError("We couldn't confirm the send (connection problem). Your text is kept. Press Send again: it will not be sent twice.");
      } else {
        setSendError(reasonOf(e, "The text wasn't sent."));
        if (codeOf(e) !== "NEEDS_CONFIRMATION") setD((cur) => ({ ...cur, key: newKey() }));
        if (codeOf(e) === "PHONE_BELONGS_TO_OTHER") onChanged();
      }
    } finally {
      setSending(false);
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const coarse = typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;
    if (e.key === "Enter" && !e.shiftKey && !coarse && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void doSend();
    }
  };

  const onRetry = async (m: Message) => {
    try {
      const res = await retryMessage(m.id, newKey(), true);
      merge([res.message]);
      onChanged();
    } catch (e) {
      toast.show(reasonOf(e, "Couldn't retry."));
    }
  };

  const onPick = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    setSendError("");
    try {
      const up = await uploadMedia(file);
      setMedia((cur) => [...cur, { id: up.id, name: up.name }].slice(0, 5));
    } catch (e) {
      setSendError(reasonOf(e, "Couldn't attach that picture."));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  // Autosize the composer (up to ~6 lines).
  useLayoutEffect(() => {
    const t = textRef.current;
    if (!t) return;
    t.style.height = "auto";
    t.style.height = `${Math.min(t.scrollHeight, 160)}px`;
  }, [d.body, mode]);

  const title = conversation?.name || draft?.name || "";
  const phone = conversation?.phone || draft?.phone || "";
  const blockedReason = !boot.can.send
    ? "You can read this conversation but not reply."
    : !boot.sending.manual.on
      ? boot.sending.manual.reason
      : !boot.lines.length
        ? "No Profixter texting number is configured."
        : elig && !elig.eligible
          ? elig.text
          : "";

  return (
    <section className="cx-thread flex h-full min-h-0 flex-col bg-adm-bg" aria-label={`Conversation with ${title}`} data-thread={convId || "new"}>
      <header className="flex flex-none items-center gap-1 border-b border-adm-line bg-adm-surface px-1 py-1 sm:px-2">
        <IconButton label="Back to conversations" icon={<BackIcon />} onClick={onBack} className="cx-back" data-thread-back />
        <div className="min-w-0 flex-1 px-1">
          <h2 className="truncate text-[16px] font-semibold text-adm-ink" data-thread-title>
            {title}
          </h2>
          <p className="truncate text-[12px] text-adm-text-2">
            {phone ? formatPhone(phone) : conversation?.email || ""}
            {conversation?.linkState === "ambiguous" ? " · Several customers use this number" : conversation?.linkState === "unknown" ? " · Not linked to a customer" : ""}
            {conversation?.assignedToName ? ` · Assigned to ${conversation.assignedToName}` : ""}
          </p>
        </div>
        {conversation ? (
          <>
            <IconButton ref={menuRef} label="Conversation actions" icon={<MoreIcon />} onClick={() => setMenuOpen(true)} data-thread-menu />
            <Menu open={menuOpen} onClose={() => setMenuOpen(false)} anchorRef={menuRef} title="Conversation" items={menuItems.map((i) => ({ ...i, onSelect: () => { setMenuOpen(false); i.onSelect(); } }))} />
          </>
        ) : null}
        <IconButton label={detailsOpen ? "Hide customer details" : "Customer details"} icon={<InfoIcon />} onClick={onToggleDetails} aria-pressed={detailsOpen} data-details-toggle />
      </header>

      <div ref={listRef} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-2" data-thread-scroll>
        {hasMore ? <p className="py-2 text-center text-[12px] text-adm-text-2">Loading older messages…</p> : items.length ? <p className="py-2 text-center text-[12px] text-adm-text-2">Start of the history Profixter has for this contact.</p> : null}
        {loading ? <p className="p-6 text-center text-[14px] text-adm-text-2">Loading conversation…</p> : null}
        {loadError ? <p role="alert" className="m-3 rounded-adm-sm bg-adm-problem-bg px-3 py-2 text-[14px] text-adm-problem">{loadError}</p> : null}
        {!loading && !loadError && !items.length ? (
          <p className="p-6 text-center text-[14px] text-adm-text-2">{draft ? `No messages with ${draft.name} on this number yet.` : "No messages yet."}</p>
        ) : null}
        <ul aria-live="polite" aria-relevant="additions">
          {items.map((m) => (
            <MessageItem key={m.localKey || m.id} m={m} onRetry={boot.can.send ? onRetry : undefined} highlight={m.id === highlight} />
          ))}
        </ul>
      </div>

      {boot.can.send ? (
        <form
          className={cx("cx-composer flex-none border-t border-adm-line bg-adm-surface px-2 pb-2 pt-1.5", mode === "note" && "bg-adm-attn-bg")}
          onSubmit={(e) => {
            e.preventDefault();
            void doSend();
          }}
          data-composer
        >
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pb-1 text-[12px] text-adm-text-2">
            <div role="tablist" aria-label="Compose" className="inline-flex rounded-full bg-adm-sunk p-0.5">
              <button type="button" role="tab" aria-selected={mode === "text"} className={cx("rounded-full px-3 py-1 font-semibold", mode === "text" ? "bg-adm-surface text-adm-ink shadow-sm" : "text-adm-text-2")} onClick={() => setMode("text")} data-mode-text>
                Text
              </button>
              <button type="button" role="tab" aria-selected={mode === "note"} disabled={!convId} className={cx("rounded-full px-3 py-1 font-semibold", mode === "note" ? "bg-adm-surface text-adm-ink shadow-sm" : "text-adm-text-2")} onClick={() => setMode("note")} data-mode-note>
                Internal note
              </button>
            </div>
            {mode === "text" ? (
              <>
                <label className="inline-flex items-center gap-1">
                  <span>From</span>
                  {boot.lines.length > 1 ? (
                    <select value={line} onChange={(e) => setLine(e.target.value)} className="h-8 rounded-adm-sm border border-adm-line-2 bg-adm-surface px-1 text-[12px] text-adm-ink" data-line-select>
                      {boot.lines.map((l) => (
                        <option key={l.number} value={l.number}>
                          {formatPhone(l.number)}
                          {l.label ? ` · ${l.label}` : ""}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <b className="adm-num text-adm-ink" data-line-fixed>{lineInfo ? formatPhone(lineInfo.number) : "no number"}</b>
                  )}
                </label>
                <span>
                  To <b className="adm-num text-adm-ink" data-to>{formatPhone(phone)}</b>
                </span>
                <label className="inline-flex items-center gap-1">
                  <span className="sr-only">Purpose</span>
                  <select value={d.purpose} onChange={(e) => setD({ ...d, purpose: e.target.value as Purpose })} className="h-8 rounded-adm-sm border border-adm-line-2 bg-adm-surface px-1 text-[12px] text-adm-ink" data-purpose>
                    <option value="service">Service message</option>
                    <option value="marketing">Promotion</option>
                  </select>
                </label>
              </>
            ) : (
              <span className="inline-flex items-center gap-1 font-semibold text-adm-attn">
                <NoteIcon className="h-4 w-4" /> Only your team sees notes. Nothing is sent.
              </span>
            )}
          </div>

          {mode === "text" && blockedReason ? (
            <p className="mb-1 rounded-adm-sm bg-adm-sunk px-2 py-1.5 text-[13px] text-adm-ink" data-send-blocked>
              {blockedReason}
            </p>
          ) : null}
          {mode === "text" && elig?.eligible && elig.warnings.length ? (
            <div className="mb-1 space-y-1">
              {elig.warnings.map((w) => (
                <label key={w.code} className="flex items-start gap-2 rounded-adm-sm bg-adm-attn-bg px-2 py-1.5 text-[13px] text-adm-ink" data-warning={w.code}>
                  {w.requiresAck ? <input type="checkbox" className="mt-0.5 h-4 w-4" checked={ack} onChange={(e) => setAck(e.target.checked)} data-ack /> : null}
                  <span>{w.text}</span>
                </label>
              ))}
            </div>
          ) : null}
          {media.length ? (
            <ul className="mb-1 flex flex-wrap gap-1">
              {media.map((m) => (
                <li key={m.id} className="inline-flex items-center gap-1 rounded-full bg-adm-sunk px-2 py-0.5 text-[12px]">
                  {m.name}
                  <button type="button" aria-label={`Remove ${m.name}`} onClick={() => setMedia((cur) => cur.filter((x) => x.id !== m.id))} className="px-1 text-adm-text-2">
                    ×
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          {sendError ? (
            <p role="alert" className="mb-1 rounded-adm-sm bg-adm-problem-bg px-2 py-1.5 text-[13px] text-adm-problem" data-send-error>
              {sendError}
            </p>
          ) : null}

          <div className="flex items-end gap-1">
            {mode === "text" ? (
              <>
                <IconButton ref={repliesRef} label="Saved replies" icon={<span className="text-[15px] font-bold">“”</span>} onClick={() => setRepliesOpen(true)} data-saved-replies />
                <Menu
                  open={repliesOpen}
                  onClose={() => setRepliesOpen(false)}
                  anchorRef={repliesRef}
                  title="Saved replies"
                  items={
                    boot.savedReplies.length
                      ? boot.savedReplies.map((r) => ({ label: r.title, hint: r.body.slice(0, 70), onSelect: () => { setRepliesOpen(false); setD((cur) => ({ ...cur, body: cur.body ? `${cur.body}\n${r.body}` : r.body, purpose: r.purpose })); textRef.current?.focus(); } }))
                      : [{ label: "No saved replies yet", hint: "Add them in the Settings tab.", disabled: true }]
                  }
                />
                {lineInfo?.mms ? (
                  <>
                    <IconButton label="Attach a picture" icon={<AttachIcon />} onClick={() => fileRef.current?.click()} disabled={uploading || media.length >= 5} data-attach />
                    <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => void onPick(e.target.files?.[0])} data-file />
                  </>
                ) : null}
              </>
            ) : null}
            <label className="sr-only" htmlFor={`cx-text-${storeId}`}>
              {mode === "note" ? "Internal note" : "Message"}
            </label>
            <textarea
              id={`cx-text-${storeId}`}
              ref={textRef}
              rows={1}
              value={d.body}
              onChange={(e) => setD({ ...d, body: e.target.value })}
              onKeyDown={onKeyDown}
              placeholder={mode === "note" ? "Note for the team" : "Message"}
              className="min-h-[44px] flex-1 resize-none rounded-[20px] border border-adm-line-2 bg-adm-surface px-3 py-2.5 text-[16px] leading-[1.3] text-adm-ink focus:outline-none focus-visible:shadow-[var(--adm-focus)]"
              enterKeyHint="send"
              data-composer-input
            />
            <Button type="submit" busy={sending} disabled={sending || uploading || (mode === "text" ? !canText || (!d.body.trim() && !media.length) : !d.body.trim())} className="h-11 flex-none rounded-full" icon={mode === "text" ? <SendIcon className="h-5 w-5" /> : undefined} data-send>
              {mode === "note" ? "Add note" : "Send"}
            </Button>
          </div>
          {mode === "text" && d.body ? (
            <p className="px-1 pt-0.5 text-right text-[11px] text-adm-text-2" data-segments>
              {d.body.length} characters · {segments} {segments === 1 ? "segment" : "segments"}
              {d.purpose === "marketing" ? " · “Reply STOP to opt out.” is added" : ""}
            </p>
          ) : null}
        </form>
      ) : (
        <p className="flex-none border-t border-adm-line bg-adm-surface px-3 py-3 text-[13px] text-adm-text-2">You can read this conversation but not reply.</p>
      )}
    </section>
  );
}
