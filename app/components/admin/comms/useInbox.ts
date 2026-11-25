"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { fetchChanges, fetchConversations, isOffline, type ConversationRow, type Counts, type Filter } from "@/lib/admin/comms";

/**
 * The inbox list, kept live.
 *
 * Polls /changes every 4 seconds while the page is visible (30 seconds while
 * hidden), immediately when the browser comes back online or the tab regains
 * focus. Changes are MERGED into the rows the screen already has, so the
 * selected conversation, the scroll position and any draft are never reset by
 * an update. A row that no longer belongs to the current filter (archived,
 * read under "Unread") stays where it is until the next full load, so a list
 * never jumps out from under a finger.
 */
const VISIBLE_MS = 4000;
const HIDDEN_MS = 30000;

function belongs(row: ConversationRow, filter: Filter, meId: string): boolean {
  if (filter === "archived") return row.archived;
  if (row.archived) return false;
  if (filter === "unmatched") return row.linkState !== "linked";
  if (row.importOnly && row.linkState !== "linked") return false;
  if (filter === "unread") return row.unreadCount > 0;
  if (filter === "needs_reply") return row.needsReply;
  if (filter === "mine") return row.assignedTo === meId;
  if (filter === "unassigned") return !row.assignedTo;
  if (filter === "problems") return row.deliveryProblem;
  return true;
}

const byRecent = (a: ConversationRow, b: ConversationRow) => new Date(b.lastMessageAt || 0).getTime() - new Date(a.lastMessageAt || 0).getTime();

export function useInbox({ filter, line, channel, meId, initialCounts, serverTime }: { filter: Filter; line: string; channel: string; meId: string; initialCounts: Counts; serverTime: string }) {
  const [rows, setRows] = useState<ConversationRow[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [total, setTotal] = useState<number | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [offline, setOffline] = useState(false);
  const [counts, setCounts] = useState<Counts>(initialCounts);
  const token = useRef(serverTime);
  const known = useRef(new Map<string, ConversationRow>());
  const listKey = `${filter}|${line}|${channel}`;
  const activeKey = useRef(listKey);
  const [arrivals, setArrivals] = useState(0);

  const load = useCallback(async () => {
    const key = `${filter}|${line}|${channel}`;
    activeKey.current = key;
    setError("");
    try {
      const page = await fetchConversations({ filter, line, channel });
      if (activeKey.current !== key) return;
      setRows(page.items);
      setCursor(page.nextCursor);
      setTotal(typeof page.total === "number" ? page.total : null);
      for (const r of page.items) known.current.set(r.id, r);
      setOffline(false);
    } catch (e) {
      if (activeKey.current !== key) return;
      if (isOffline(e)) setOffline(true);
      else setError("Couldn't load conversations.");
    }
  }, [filter, line, channel]);

  useEffect(() => {
    setRows(null);
    void load();
  }, [load]);

  const loadMore = useCallback(async () => {
    if (!cursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await fetchConversations({ filter, line, channel, cursor });
      setRows((cur) => {
        const seen = new Set((cur || []).map((r) => r.id));
        return [...(cur || []), ...page.items.filter((r) => !seen.has(r.id))];
      });
      setCursor(page.nextCursor);
    } catch {
      /* the next scroll retries */
    } finally {
      setLoadingMore(false);
    }
  }, [cursor, loadingMore, filter, line, channel]);

  /** Fold changed conversations into the list without disturbing it. */
  const merge = useCallback(
    (items: ConversationRow[]) => {
      if (!items.length) return;
      let newInbound = 0;
      setRows((cur) => {
        if (!cur) return cur;
        const next = [...cur];
        for (const item of items) {
          const prev = known.current.get(item.id);
          if (item.version <= (prev?.version ?? -1)) continue;
          if (prev && item.unreadCount > prev.unreadCount) newInbound += 1;
          known.current.set(item.id, item);
          const at = next.findIndex((r) => r.id === item.id);
          if (at >= 0) next[at] = item;
          else if (belongs(item, filter, meId) && (!line || item.lineNumber === line) && (!channel || item.channels.includes(channel))) next.push(item);
        }
        return next.sort(byRecent);
      });
      if (newInbound) setArrivals((n) => n + newInbound);
    },
    [filter, line, channel, meId]
  );

  const poll = useCallback(async () => {
    try {
      const ch = await fetchChanges(token.current);
      token.current = ch.token;
      setCounts(ch.counts);
      merge(ch.items);
      setOffline(false);
    } catch (e) {
      if (isOffline(e)) setOffline(true);
    }
  }, [merge]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let stopped = false;
    const tick = async () => {
      await poll();
      if (stopped) return;
      timer = setTimeout(tick, document.visibilityState === "visible" ? VISIBLE_MS : HIDDEN_MS);
    };
    timer = setTimeout(tick, VISIBLE_MS);
    const now = () => {
      if (timer) clearTimeout(timer);
      void tick();
    };
    const onVisible = () => document.visibilityState === "visible" && now();
    window.addEventListener("online", now);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      window.removeEventListener("online", now);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [poll]);

  /** Apply a row the screen already knows changed (after an action). */
  const upsert = useCallback((row: ConversationRow) => merge([row]), [merge]);
  const remove = useCallback((id: string) => setRows((cur) => (cur ? cur.filter((r) => r.id !== id) : cur)), []);

  return { rows, total, cursor, loadMore, loadingMore, error, offline, counts, reload: load, upsert, remove, poll, arrivals, listKey };
}
