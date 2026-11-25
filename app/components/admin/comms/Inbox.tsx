"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Button, ConfirmSheet, Menu, SearchField, Sheet, cx, useToast } from "@/app/components/admin/ui";
import {
  assignConversation,
  bulkConversations,
  conversationAction,
  fetchConversation,
  formatPhone,
  markRead,
  reasonOf,
  searchComms,
  shortTime,
  unlinkConversation,
  type Bootstrap,
  type ConversationRow,
  type CustomerPanel,
  type Filter,
  type SearchResult,
} from "@/lib/admin/comms";
import { useInbox } from "./useInbox";
import Thread from "./Thread";
import { DetailsBody, LinkSheet, TimelineSheet } from "./Details";
import NewMessageSheet, { type StartTarget } from "./NewMessageSheet";
import { AlertIcon, BoltIcon, NoteIcon, PlusIcon } from "./icons";

/**
 * The shared inbox: search, filters, the conversation list, the open thread
 * and the customer panel.
 *
 * Desktop: list | thread | details (details collapsible). Phone: the list,
 * or the thread full width with a Back button; the details open as a sheet.
 * The open conversation lives in the URL (?c=), so Back, reload and a shared
 * link all land on the same thread.
 */
const FILTERS: { id: Filter; label: string; count?: keyof Bootstrap["counts"]; attention?: boolean }[] = [
  { id: "all", label: "All" },
  { id: "unread", label: "Unread", count: "unread", attention: true },
  { id: "needs_reply", label: "Needs reply", count: "needsReply", attention: true },
  { id: "mine", label: "Assigned to me", count: "mine" },
  { id: "unassigned", label: "Unassigned" },
  { id: "problems", label: "Delivery problems", count: "problems", attention: true },
  { id: "unmatched", label: "Unknown numbers", count: "unmatched" },
  { id: "archived", label: "Archived" },
];

function initials(name: string) {
  const parts = name.replace(/[^\p{L}\s]/gu, " ").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "#";
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

function previewPrefix(r: ConversationRow) {
  if (r.lastChannel === "note") return <NoteIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" />;
  if (r.lastKind === "automation") return <BoltIcon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" />;
  if (r.lastDirection === "outbound") return <span className="text-adm-text-2">You: </span>;
  return null;
}

export default function Inbox({ boot, onBulkFromSelection }: { boot: Bootstrap; onBulkFromSelection: (customerIds: string[]) => void }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const toast = useToast();
  const selectedId = params.get("c") || "";
  const focusMessage = params.get("m") || "";
  const presetNew = params.get("new") || "";
  const [filter, setFilter] = useState<Filter>((params.get("f") as Filter) || "all");
  const [line, setLine] = useState("");
  const [channel, setChannel] = useState("");
  const inbox = useInbox({ filter, line, channel, meId: boot.me.id, initialCounts: boot.counts, serverTime: boot.serverTime });

  // Search
  const [q, setQ] = useState("");
  const [searchMode, setSearchMode] = useState(false);
  const [results, setResults] = useState<SearchResult | null>(null);
  const [searching, setSearching] = useState(false);
  useEffect(() => {
    if (q.trim().length < 2) {
      setResults(null);
      return;
    }
    const ctl = new AbortController();
    setSearching(true);
    const t = setTimeout(() => {
      searchComms(q, ctl.signal)
        .then(setResults)
        .catch(() => {})
        .finally(() => setSearching(false));
    }, 220);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [q]);

  // Open conversation
  const [detail, setDetail] = useState<{ conversation: ConversationRow; customer: CustomerPanel | null; candidates: { id: string; name: string; email: string }[] } | null>(null);
  const [draft, setDraft] = useState<{ userId: string; phone: string; name: string } | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(true);
  const [mobileDetails, setMobileDetails] = useState(false);
  const [timelineOpen, setTimelineOpen] = useState(false);
  const [newOpen, setNewOpen] = useState(Boolean(presetNew));
  const [presetUser, setPresetUser] = useState<string | null>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const assignAnchor = useRef<HTMLButtonElement>(null);

  const go = useCallback(
    (next: { c?: string | null; m?: string | null }) => {
      const sp = new URLSearchParams(params.toString());
      sp.delete("new");
      if (next.c) sp.set("c", next.c);
      else sp.delete("c");
      if (next.m) sp.set("m", next.m);
      else sp.delete("m");
      router.replace(`${pathname}?${sp.toString()}`, { scroll: false });
    },
    [params, pathname, router]
  );

  const loadDetail = useCallback(
    async (id: string) => {
      try {
        const d = await fetchConversation(id);
        setDetail(d);
        if (boot.can.send && d.conversation.unreadCount > 0) {
          const row = await markRead(id);
          inbox.upsert(row);
          setDetail((cur) => (cur && cur.conversation.id === id ? { ...cur, conversation: row } : cur));
        }
      } catch (e) {
        toast.show(reasonOf(e, "Couldn't open that conversation."));
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- inbox.upsert is stable per filter
    [boot.can.send, toast]
  );

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    setDraft(null);
    void loadDetail(selectedId);
  }, [selectedId, loadDetail]);

  // Keep the open conversation's header in step with live updates.
  useEffect(() => {
    if (!detail || !inbox.rows) return;
    const live = inbox.rows.find((r) => r.id === detail.conversation.id);
    if (live && live.version > detail.conversation.version) setDetail((cur) => (cur ? { ...cur, conversation: live } : cur));
    // A reply arrived in the open thread: it is being read right now.
    if (live && live.unreadCount > 0 && boot.can.send && document.visibilityState === "visible") {
      markRead(live.id).then(inbox.upsert).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- react to list changes only
  }, [inbox.rows]);

  const onStart = (t: StartTarget) => {
    if (t.conversationId) {
      go({ c: t.conversationId });
      return;
    }
    setDetail(null);
    setDraft({ userId: t.userId, phone: t.phone, name: t.name });
    go({ c: null });
  };

  // Selection and bulk inbox actions
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [allMatching, setAllMatching] = useState(false);
  const [bulkAssign, setBulkAssign] = useState(false);
  const [confirm, setConfirm] = useState<null | { action: string; label: string; userId?: string | null }>(null);
  const bulkAssignAnchor = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    setPicked(new Set());
    setAllMatching(false);
  }, [inbox.listKey]);
  const selectedCount = allMatching ? inbox.total ?? picked.size : picked.size;
  const toggle = (id: string) =>
    setPicked((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      setAllMatching(false);
      return next;
    });
  const runBulk = async (action: string, userId?: string | null) => {
    const body = allMatching ? { action, matching: { filter, line, channel }, expectedCount: inbox.total ?? 0, userId } : { action, ids: [...picked], expectedCount: picked.size, userId };
    try {
      const r = await bulkConversations(body);
      toast.show(`${r.updated} conversation${r.updated === 1 ? "" : "s"} updated.`);
      setPicked(new Set());
      setAllMatching(false);
      setSelecting(false);
      await inbox.reload();
    } catch (e) {
      toast.show(reasonOf(e));
      await inbox.reload();
    }
  };
  const selectedCustomers = useMemo(() => (inbox.rows || []).filter((r) => picked.has(r.id) && r.customerId).map((r) => r.customerId as string), [inbox.rows, picked]);

  // Conversation menu
  const act = async (fn: () => Promise<ConversationRow>, done: string) => {
    try {
      const row = await fn();
      inbox.upsert(row);
      setDetail((cur) => (cur ? { ...cur, conversation: row } : cur));
      toast.show(done);
    } catch (e) {
      toast.show(reasonOf(e));
    }
  };
  const conv = detail?.conversation || null;
  const menuItems = conv
    ? [
        ...(boot.can.send
          ? [
              { label: "Mark as unread", onSelect: () => act(() => conversationAction(conv.id, "unread"), "Marked unread.") },
              ...(conv.needsReply ? [{ label: "Mark as replied (no reply needed)", onSelect: () => act(() => conversationAction(conv.id, "done"), "No reply needed.") }] : []),
              conv.archived
                ? { label: "Reopen", onSelect: () => act(() => conversationAction(conv.id, "reopen"), "Reopened.") }
                : { label: "Archive", onSelect: () => act(() => conversationAction(conv.id, "archive"), "Archived. A new reply brings it back.") },
              { label: conv.assignedTo ? `Reassign (now ${conv.assignedToName})` : "Assign to…", onSelect: () => setAssignOpen(true) },
              { label: conv.linkState === "linked" ? "Link to a different customer" : "Link to a customer", onSelect: () => setLinkOpen(true) },
              ...(conv.linkState === "linked" ? [{ label: "Unlink customer", tone: "destructive" as const, onSelect: () => act(async () => (await unlinkConversation(conv.id)).conversation, "Unlinked.") }] : []),
            ]
          : []),
        ...(conv.customerId ? [{ label: "Full communication history", onSelect: () => setTimelineOpen(true) }] : []),
      ]
    : [];

  const threadOpen = Boolean(selectedId || draft);
  const showDetails = (conv || draft) && detailsOpen;

  /*
   * The inbox measures where it starts (below the header and tabs, which vary
   * by screen) and sizes itself to the rest of the viewport (admin.css .cx-inbox).
   */
  const rootRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const set = () => el.style.setProperty("--cx-top", `${Math.round(el.getBoundingClientRect().top + window.scrollY)}px`);
    set();
    // Again after layout settles (the tabs step aside on phones when a thread opens).
    const frame = requestAnimationFrame(set);
    window.addEventListener("resize", set);
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(set) : null;
    ro?.observe(document.body);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", set);
      ro?.disconnect();
    };
  }, [threadOpen]);

  const rowsToShow = inbox.rows;
  const listRef = useRef<HTMLDivElement>(null);
  const onListScroll = () => {
    const el = listRef.current;
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 300) void inbox.loadMore();
  };

  return (
    <div ref={rootRef} className={cx("cx-inbox", threadOpen && "cx-inbox--thread", showDetails && "cx-inbox--details")} data-inbox>
      {/* ------------------------------------------------------------ list pane */}
      <div className="cx-list flex min-h-0 flex-col border-adm-line bg-adm-surface lg:border-r" aria-label="Conversations">
        <div className="flex-none space-y-2 border-b border-adm-line p-2">
          <div className="flex items-center gap-2">
            <SearchField label="Find a customer, number, email or message" value={q} onChange={setQ} onSearchModeChange={setSearchMode} className="min-w-0 flex-1" data-inbox-search />
            {boot.can.send ? (
              <Button onClick={() => setNewOpen(true)} icon={<PlusIcon className="h-4 w-4" />} className="flex-none" data-new-message>
                New
              </Button>
            ) : null}
          </div>
          {!searchMode ? (
            <>
              <div role="group" aria-label="Filters" className="flex gap-1 overflow-x-auto pb-0.5" data-inbox-filters>
                {FILTERS.map((f) => {
                  const n = f.count ? inbox.counts[f.count] : undefined;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      aria-pressed={filter === f.id}
                      onClick={() => setFilter(f.id)}
                      className={cx("adm-chip flex-none", f.attention && n ? "adm-chip--attn" : "")}
                      data-filter={f.id}
                    >
                      <span>{f.label}</span>
                      {typeof n === "number" && n > 0 ? <span className="adm-num opacity-80">{n}</span> : null}
                    </button>
                  );
                })}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[13px]">
                {boot.lines.length > 1 ? (
                  <select value={line} onChange={(e) => setLine(e.target.value)} aria-label="Profixter number" className="h-9 rounded-adm-sm border border-adm-line-2 bg-adm-surface px-2" data-line-filter>
                    <option value="">All numbers</option>
                    {boot.lines.map((l) => (
                      <option key={l.number} value={l.number}>
                        {formatPhone(l.number)}
                      </option>
                    ))}
                  </select>
                ) : null}
                <select value={channel} onChange={(e) => setChannel(e.target.value)} aria-label="Channel" className="h-9 rounded-adm-sm border border-adm-line-2 bg-adm-surface px-2" data-channel-filter>
                  <option value="">All channels</option>
                  <option value="sms">Texts</option>
                  <option value="call">Calls</option>
                  <option value="email">Email</option>
                  <option value="chat">Other chats</option>
                </select>
                {boot.can.send ? (
                  <button type="button" className="ml-auto text-[13px] font-semibold text-adm-accent" onClick={() => { setSelecting((s) => !s); setPicked(new Set()); setAllMatching(false); }} data-select-toggle>
                    {selecting ? "Done" : "Select"}
                  </button>
                ) : null}
              </div>
            </>
          ) : null}
          {inbox.offline ? (
            <p role="status" className="rounded-adm-sm bg-adm-attn-bg px-2 py-1.5 text-[13px] text-adm-ink" data-offline>
              You’re offline. New messages will appear when the connection is back.
            </p>
          ) : null}
        </div>

        {selecting && (picked.size || allMatching) ? (
          <div className="flex flex-none flex-wrap items-center gap-2 border-b border-adm-line bg-adm-sunk px-2 py-2 text-[13px]" data-bulk-bar>
            <b className="adm-num" data-selected-count>
              {selectedCount} selected
            </b>
            {!allMatching && typeof inbox.total === "number" && inbox.total > picked.size ? (
              <button type="button" className="font-semibold text-adm-accent" onClick={() => setAllMatching(true)} data-select-all-matching>
                Select all {inbox.total} matching
              </button>
            ) : null}
            <span className="flex flex-wrap gap-1">
              <Button variant="secondary" onClick={() => setConfirm({ action: "read", label: "Mark as read" })} data-bulk-read>
                Read
              </Button>
              <Button variant="secondary" onClick={() => setConfirm({ action: "unread", label: "Mark as unread" })}>
                Unread
              </Button>
              {filter === "archived" ? (
                <Button variant="secondary" onClick={() => setConfirm({ action: "reopen", label: "Reopen" })}>
                  Reopen
                </Button>
              ) : (
                <Button variant="secondary" onClick={() => setConfirm({ action: "archive", label: "Archive" })} data-bulk-archive>
                  Archive
                </Button>
              )}
              <Button ref={bulkAssignAnchor} variant="secondary" onClick={() => setBulkAssign(true)} data-bulk-assign>
                Assign
              </Button>
              {boot.can.bulk && !allMatching && selectedCustomers.length ? (
                <Button variant="secondary" onClick={() => onBulkFromSelection(selectedCustomers)} data-bulk-text>
                  Bulk text ({selectedCustomers.length})
                </Button>
              ) : null}
            </span>
            <Menu
              open={bulkAssign}
              onClose={() => setBulkAssign(false)}
              anchorRef={bulkAssignAnchor}
              title="Assign to"
              items={[{ label: "Nobody (unassign)", onSelect: () => { setBulkAssign(false); setConfirm({ action: "assign", label: "Unassign", userId: null }); } }, ...boot.team.map((t) => ({ label: t.name, onSelect: () => { setBulkAssign(false); setConfirm({ action: "assign", label: `Assign to ${t.name}`, userId: t.id }); } }))]}
            />
          </div>
        ) : null}

        <div ref={listRef} onScroll={onListScroll} className="min-h-0 flex-1 overflow-y-auto overscroll-contain" data-inbox-list>
          {searchMode && q.trim().length >= 2 ? (
            <SearchResults
              results={results}
              searching={searching}
              q={q}
              canSend={boot.can.send}
              onOpen={(c, m) => {
                setQ("");
                go({ c, m: m || null });
              }}
              onText={(id) => {
                setQ("");
                setNewOpen(true);
                setPresetUser(id);
              }}
            />
          ) : inbox.error ? (
            <div className="p-4 text-center text-[14px] text-adm-problem">
              {inbox.error}{" "}
              <button type="button" className="font-semibold underline" onClick={() => inbox.reload()}>
                Try again
              </button>
            </div>
          ) : !rowsToShow ? (
            <ul aria-busy="true" className="space-y-2 p-3">
              {Array.from({ length: 7 }).map((_, i) => (
                <li key={i} className="h-14 animate-pulse rounded-adm-sm bg-adm-sunk" />
              ))}
            </ul>
          ) : !rowsToShow.length ? (
            <div className="p-6 text-center text-[14px] text-adm-text-2" data-inbox-empty>
              {filter === "all" ? "No conversations yet. Search for a customer above to start one." : "Nothing here right now."}
            </div>
          ) : (
            <ul role="listbox" aria-label="Conversations" aria-multiselectable={selecting} className="divide-y divide-adm-line">
              {rowsToShow.map((r) => (
                <ConversationItem key={r.id} r={r} active={r.id === selectedId} selecting={selecting} picked={allMatching || picked.has(r.id)} onToggle={() => toggle(r.id)} onOpen={() => go({ c: r.id })} />
              ))}
              {inbox.loadingMore ? <li className="p-3 text-center text-[12px] text-adm-text-2">Loading more…</li> : null}
            </ul>
          )}
        </div>
      </div>

      {/* ---------------------------------------------------------- thread pane */}
      <div className="cx-thread-pane min-h-0">
        {threadOpen && (conv || draft) ? (
          <Thread
            key={conv?.id || `draft:${draft?.userId}:${draft?.phone}`}
            boot={boot}
            conversation={conv}
            draft={draft}
            focusMessageId={focusMessage || null}
            onBack={() => {
              setDraft(null);
              go({ c: null });
            }}
            detailsOpen={detailsOpen}
            onToggleDetails={() => {
              if (window.matchMedia("(min-width: 1024px)").matches) setDetailsOpen((o) => !o);
              else setMobileDetails(true);
            }}
            onChanged={() => {
              void inbox.poll();
              if (conv) void loadDetail(conv.id);
            }}
            onCreated={(id) => {
              setDraft(null);
              go({ c: id });
              void inbox.reload();
            }}
            menuItems={menuItems}
          />
        ) : threadOpen ? (
          <p className="p-6 text-[14px] text-adm-text-2">Opening…</p>
        ) : (
          <div className="hidden h-full items-center justify-center p-8 text-center text-[15px] text-adm-text-2 lg:flex">
            <div>
              <p className="font-semibold text-adm-ink">Pick a conversation, or search for anyone.</p>
              <p className="mt-1">Type a name, a phone number or an email above, even for customers you’ve never texted.</p>
            </div>
          </div>
        )}
      </div>

      {/* --------------------------------------------------------- details pane */}
      {showDetails ? (
        <aside className="cx-details-pane min-h-0 overflow-y-auto border-l border-adm-line bg-adm-surface" aria-label="Customer details">
          {conv ? (
            <DetailsBody conversation={conv} customer={detail?.customer || null} candidates={detail?.candidates || []} canLink={boot.can.send} onLinked={() => { void loadDetail(conv.id); void inbox.poll(); }} onOpenTimeline={() => setTimelineOpen(true)} />
          ) : draft ? (
            <div className="p-4 text-[14px] text-adm-text-2">New conversation with {draft.name}.</div>
          ) : null}
        </aside>
      ) : null}

      {/* Phones: details as a sheet over the thread. */}
      <Sheet open={mobileDetails} onClose={() => setMobileDetails(false)} title={conv?.name || draft?.name || "Details"} size="full" data-sheet="comms-details">
        {conv ? (
          <DetailsBody conversation={conv} customer={detail?.customer || null} candidates={detail?.candidates || []} canLink={boot.can.send} onLinked={() => { void loadDetail(conv.id); void inbox.poll(); }} onOpenTimeline={() => { setMobileDetails(false); setTimelineOpen(true); }} />
        ) : null}
      </Sheet>

      {conv?.customerId ? <TimelineSheet open={timelineOpen} onClose={() => setTimelineOpen(false)} customerId={conv.customerId} name={conv.name} /> : null}
      {conv ? <LinkSheet open={linkOpen} onClose={() => setLinkOpen(false)} conversation={conv} candidates={detail?.candidates || []} onLinked={() => { void loadDetail(conv.id); void inbox.poll(); }} /> : null}
      <NewMessageSheet key={newOpen ? `open:${presetUser || presetNew}` : "closed"} open={newOpen} onClose={() => { setNewOpen(false); setPresetUser(null); }} onStart={onStart} presetUserId={presetUser || presetNew || null} />

      <Sheet open={assignOpen} onClose={() => setAssignOpen(false)} title="Assign conversation" data-sheet="comms-assign">
        <ul className="divide-y divide-adm-line">
          <li>
            <button type="button" ref={assignAnchor} className="min-h-12 w-full px-1 text-left" onClick={() => { setAssignOpen(false); if (conv) void act(() => assignConversation(conv.id, null), "Unassigned."); }}>
              Nobody (unassign)
            </button>
          </li>
          {boot.team.map((t) => (
            <li key={t.id}>
              <button type="button" className="min-h-12 w-full px-1 text-left" onClick={() => { setAssignOpen(false); if (conv) void act(() => assignConversation(conv.id, t.id), `Assigned to ${t.name}.`); }} data-assign-to={t.id}>
                {t.name}
                {t.id === boot.me.id ? " (me)" : ""}
              </button>
            </li>
          ))}
        </ul>
      </Sheet>

      <ConfirmSheet
        open={Boolean(confirm)}
        onClose={() => setConfirm(null)}
        title={confirm ? `${confirm.label}?` : ""}
        consequence={`This changes ${selectedCount} conversation${selectedCount === 1 ? "" : "s"}${allMatching ? " (every conversation matching this filter)" : ""}.`}
        confirmLabel={confirm ? `${confirm.label} · ${selectedCount}` : "Confirm"}
        onConfirm={async () => {
          if (confirm) await runBulk(confirm.action, confirm.userId);
        }}
      />
    </div>
  );
}

function ConversationItem({ r, active, selecting, picked, onToggle, onOpen }: { r: ConversationRow; active: boolean; selecting: boolean; picked: boolean; onToggle: () => void; onOpen: () => void }) {
  const unread = r.unreadCount > 0;
  return (
    <li role="option" aria-selected={active} className={cx("relative flex items-stretch", active && "bg-adm-sunk")} data-conversation={r.id} data-unread={unread || undefined}>
      {selecting ? (
        <label className="flex w-11 flex-none items-center justify-center">
          <input type="checkbox" checked={picked} onChange={onToggle} aria-label={`Select ${r.name}`} className="h-5 w-5" data-pick={r.id} />
        </label>
      ) : null}
      <button type="button" onClick={selecting ? onToggle : onOpen} className="flex min-h-[64px] min-w-0 flex-1 items-start gap-3 px-3 py-2.5 text-left focus-visible:shadow-[var(--adm-focus)] focus-visible:outline-none">
        <span className={cx("mt-0.5 flex h-10 w-10 flex-none items-center justify-center rounded-full text-[14px] font-semibold", r.linkState === "linked" ? "bg-adm-ink text-white" : "bg-adm-sunk text-adm-text-2")} aria-hidden="true">
          {r.linkState === "linked" ? initials(r.name) : "?"}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className={cx("min-w-0 flex-1 truncate text-[15px]", unread ? "font-bold text-adm-ink" : "font-semibold text-adm-ink")}>{r.name}</span>
            <time className={cx("adm-num flex-none text-[12px]", unread ? "font-semibold text-adm-accent" : "text-adm-text-2")} dateTime={r.lastMessageAt || undefined}>
              {shortTime(r.lastMessageAt)}
            </time>
          </span>
          <span className={cx("mt-0.5 block truncate text-[13px]", unread ? "text-adm-ink" : "text-adm-text-2")}>
            {previewPrefix(r)}
            {r.lastPreview || (r.phone ? formatPhone(r.phone) : "")}
          </span>
          <span className="mt-1 flex flex-wrap items-center gap-1 text-[11px]">
            {unread ? <span className="rounded-full bg-adm-accent px-1.5 py-0.5 font-semibold text-white" data-unread-badge>{r.unreadCount > 9 ? "9+" : r.unreadCount} new</span> : null}
            {r.needsReply ? <span className="rounded-full bg-adm-attn-bg px-1.5 py-0.5 font-semibold text-adm-attn">Needs reply</span> : null}
            {r.deliveryProblem ? (
              <span className="inline-flex items-center gap-0.5 rounded-full bg-adm-problem-bg px-1.5 py-0.5 font-semibold text-adm-problem">
                <AlertIcon className="h-3 w-3" />
                Not delivered
              </span>
            ) : null}
            {r.linkState === "ambiguous" ? <span className="rounded-full bg-adm-attn-bg px-1.5 py-0.5 text-adm-attn">Shared number</span> : r.linkState === "unknown" ? <span className="rounded-full bg-adm-sunk px-1.5 py-0.5 text-adm-text-2">Unknown number</span> : null}
            {r.assignedToName ? <span className="rounded-full bg-adm-sunk px-1.5 py-0.5 text-adm-text-2">{r.assignedToName}</span> : null}
            {r.archived ? <span className="rounded-full bg-adm-sunk px-1.5 py-0.5 text-adm-text-2">Archived</span> : null}
          </span>
        </span>
      </button>
    </li>
  );
}

function SearchResults({ results, searching, q, canSend, onOpen, onText }: { results: SearchResult | null; searching: boolean; q: string; canSend: boolean; onOpen: (conversationId: string, messageId?: string) => void; onText: (userId: string) => void }) {
  if (!results) return <p className="p-4 text-[14px] text-adm-text-2">{searching ? "Searching…" : ""}</p>;
  const empty = !results.customers.length && !results.contacts.length && !results.messages.length;
  return (
    <div className="space-y-3 p-2" data-search-results>
      {empty ? <p className="p-3 text-[14px] text-adm-text-2">Nothing matches “{q}”.</p> : null}
      {results.customers.length ? (
        <section>
          <h3 className="px-1 text-[12px] font-semibold uppercase tracking-wide text-adm-text-2">Customers</h3>
          <ul className="divide-y divide-adm-line">
            {results.customers.map((c) => (
              <li key={c.id} className="flex items-center gap-2 py-2" data-search-customer={c.id}>
                <span className="min-w-0 flex-1 px-1">
                  <span className="block truncate font-semibold text-adm-ink">{c.name}</span>
                  <span className="block truncate text-[12px] text-adm-text-2">{[c.phone, c.email, c.town, c.plan ? `${c.plan} member` : ""].filter(Boolean).join(" · ")}</span>
                </span>
                {c.conversationId ? (
                  <Button variant="secondary" onClick={() => onOpen(c.conversationId as string)} data-search-open>
                    Open
                  </Button>
                ) : null}
                {canSend ? (
                  <Button variant={c.conversationId ? "tertiary" : "secondary"} onClick={() => onText(c.id)} data-search-text>
                    Text
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {results.contacts.length ? (
        <section>
          <h3 className="px-1 text-[12px] font-semibold uppercase tracking-wide text-adm-text-2">Other numbers and contacts</h3>
          <ul className="divide-y divide-adm-line">
            {results.contacts.map((c) => (
              <li key={c.conversationId}>
                <button type="button" className="flex min-h-12 w-full items-center justify-between px-1 text-left" onClick={() => onOpen(c.conversationId)} data-search-contact={c.conversationId}>
                  <span className="truncate font-semibold">{c.name}</span>
                  <span className="text-[12px] text-adm-text-2">{c.linkState === "ambiguous" ? "Shared number" : "Not linked"}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {results.messages.length ? (
        <section>
          <h3 className="px-1 text-[12px] font-semibold uppercase tracking-wide text-adm-text-2">Messages</h3>
          <ul className="divide-y divide-adm-line">
            {results.messages.map((m) => (
              <li key={m.messageId}>
                <button type="button" disabled={!m.conversationId} className="block min-h-12 w-full px-1 py-2 text-left" onClick={() => m.conversationId && onOpen(m.conversationId, m.messageId)} data-search-message={m.messageId}>
                  <span className="flex justify-between gap-2">
                    <span className="truncate font-semibold">{m.name}</span>
                    <span className="adm-num text-[12px] text-adm-text-2">{shortTime(m.occurredAt)}</span>
                  </span>
                  <span className="block truncate text-[13px] text-adm-text-2">{m.snippet}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
