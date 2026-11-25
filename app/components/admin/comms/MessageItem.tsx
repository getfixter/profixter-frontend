"use client";

import { useEffect, useState } from "react";
import { cx } from "@/app/components/admin/ui";
import { STATUS_LABEL, formatPhone, fullTime, mediaUrl, shortTime, type Message, type TimelineItem } from "@/lib/admin/comms";
import { AlertIcon, BoltIcon, CalendarIcon, ChatIcon, MailIcon, NoteIcon, PhoneIcon } from "./icons";

/**
 * One entry in a thread or timeline. Who it came from is always visible:
 * the customer (left), a person on the team (right, ink), automation (right,
 * light, bolt), an internal note (amber, "never sent"), other channels and
 * system events (centred). Delivery state is spelled out; "Accepted by
 * Twilio" is never shown as delivered.
 */
function Picture({ messageId, index, name, available }: { messageId: string; index: number; name: string; available: boolean }) {
  const [src, setSrc] = useState<string>("");
  useEffect(() => {
    if (!available) return;
    let url = "";
    let alive = true;
    mediaUrl(messageId, index)
      .then((u) => {
        url = u;
        if (alive) setSrc(u);
        else URL.revokeObjectURL(u);
      })
      .catch(() => {});
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [messageId, index, available]);
  if (!available) return <span className="block rounded-adm-sm border border-dashed border-current/30 px-2 py-1 text-[12px] opacity-80">{name}</span>;
  // eslint-disable-next-line @next/next/no-img-element -- a private blob URL, not an optimisable asset
  return src ? <img src={src} alt={name} className="mt-1 max-h-60 max-w-full rounded-adm-sm" /> : <span className="mt-1 block h-24 w-32 animate-pulse rounded-adm-sm bg-black/10" aria-label="Loading picture" />;
}

function channelIcon(m: Message | TimelineItem) {
  if (m.channel === "call") return <PhoneIcon className="h-4 w-4" />;
  if (m.channel === "email") return <MailIcon className="h-4 w-4" />;
  if (m.channel === "chat") return <ChatIcon className="h-4 w-4" />;
  if (m.channel === "note") return <NoteIcon className="h-4 w-4" />;
  if ((m as TimelineItem).entry === "booking") return <CalendarIcon className="h-4 w-4" />;
  return null;
}

export function whoLabel(m: Message | TimelineItem): string {
  if (m.channel === "note") return `Note by ${m.authorName || "the team"} · never sent`;
  if (m.direction === "inbound") return m.channelLabel ? `Customer · ${m.channelLabel}` : "Customer";
  if (m.kind === "automation") return m.authorName || "Automated";
  if (m.kind === "bulk") return `Bulk text · ${m.authorName || "the team"}`;
  if (m.kind === "manual") return m.authorName || "The team";
  return m.authorName || m.source || "";
}

export default function MessageItem({ m, onRetry, highlight }: { m: Message | TimelineItem; onRetry?: (m: Message) => void; highlight?: boolean }) {
  const isSystem = m.channel === "system" || (m as TimelineItem).entry === "booking";
  const isNote = m.channel === "note";
  const mine = m.direction === "outbound";
  const otherChannel = m.channel === "call" || m.channel === "email" || m.channel === "chat";
  const failed = m.status === "failed" || m.status === "undelivered" || m.status === "suppressed";
  const statusText = STATUS_LABEL[m.status] ?? m.status;

  if (isSystem) {
    return (
      <li className={cx("flex justify-center px-2 py-1", highlight && "cx-highlight")} data-msg={m.id} data-kind="system">
        <span className="inline-flex max-w-[90%] items-center gap-1.5 rounded-full bg-adm-sunk px-3 py-1 text-center text-[12px] text-adm-text-2">
          {channelIcon(m)}
          <span>{m.body}</span>
          <span className="adm-num opacity-70">· {shortTime(m.occurredAt)}</span>
        </span>
      </li>
    );
  }

  const bubble = isNote
    ? "bg-adm-attn-bg text-adm-ink border border-adm-attn/30"
    : !mine
      ? "bg-adm-surface text-adm-ink border border-adm-line"
      : m.kind === "automation"
        ? "bg-adm-sunk text-adm-ink border border-adm-line"
        : "bg-adm-ink text-white";

  return (
    <li className={cx("flex px-2 py-1", isNote ? "justify-center" : mine ? "justify-end" : "justify-start", highlight && "cx-highlight")} data-msg={m.id} data-kind={isNote ? "note" : m.direction === "inbound" ? "customer" : m.kind}>
      <div className={cx("max-w-[86%] sm:max-w-[72%]", isNote && "w-full sm:max-w-[80%]")}>
        <div className={cx("flex items-center gap-1 px-1 pb-0.5 text-[11px] text-adm-text-2", mine && !isNote ? "justify-end" : "justify-start")}>
          {m.kind === "automation" && <BoltIcon className="h-3.5 w-3.5" />}
          {(otherChannel || isNote) && channelIcon(m)}
          <span className="truncate">{whoLabel(m)}</span>
        </div>
        <div className={cx("whitespace-pre-wrap break-words rounded-[14px] px-3 py-2 text-[15px] leading-[1.35]", bubble, m.pending && "opacity-70")}>
          {m.subject ? <p className="mb-1 font-semibold">{m.subject}</p> : null}
          {m.channel === "call" ? (
            <p>
              {m.direction === "inbound" ? "Incoming call" : "Outgoing call"}
              {m.call?.durationSec ? ` · ${Math.floor(m.call.durationSec / 60)}m ${m.call.durationSec % 60}s` : ""}
              {m.call?.status ? ` · ${m.call.status}` : ""}
              {m.body && m.metadataOnly ? <span className="mt-1 block text-[13px] opacity-80">{m.body}</span> : null}
              {m.call?.hasRecording ? <span className="mt-1 block text-[12px] opacity-80">A recording is kept in {m.source}.</span> : null}
            </p>
          ) : m.body ? (
            m.body
          ) : m.metadataOnly ? (
            <span className="italic opacity-80">{m.source} shared only that this happened, not its content.</span>
          ) : null}
          {"media" in m && m.media?.length ? (
            <div className="mt-1 space-y-1">
              {m.media.map((x) => (
                <Picture key={x.index} messageId={m.id} index={x.index} name={x.name} available={x.available && !m.pending} />
              ))}
            </div>
          ) : null}
        </div>
        <div className={cx("flex flex-wrap items-center gap-x-1.5 px-1 pt-0.5 text-[11px]", mine && !isNote ? "justify-end" : "justify-start", failed ? "text-adm-problem" : "text-adm-text-2")}>
          <time dateTime={m.occurredAt} title={fullTime(m.occurredAt)} className="adm-num">
            {shortTime(m.occurredAt)}
          </time>
          {m.channel === "sms" && mine && statusText ? (
            <span data-status={m.status} className="inline-flex items-center gap-1">
              {failed && <AlertIcon className="h-3.5 w-3.5" />}· {m.pending ? "Sending…" : statusText}
            </span>
          ) : null}
          {m.lineNumber && m.channel === "sms" ? <span className="opacity-80">· {mine ? "from" : "to"} {formatPhone(m.lineNumber)}</span> : null}
          {m.source && m.source !== "Profixter" && m.source !== "Twilio" ? <span className="opacity-80">· {m.source}</span> : null}
        </div>
        {failed && m.errorMessage ? <p className={cx("px-1 text-[12px] text-adm-problem", mine && "text-right")}>{m.errorMessage}</p> : null}
        {m.status === "unknown" && m.errorMessage ? <p className={cx("px-1 text-[12px] text-adm-text-2", mine && "text-right")}>{m.errorMessage}</p> : null}
        {"retryable" in m && m.retryable && onRetry ? (
          <div className="flex justify-end px-1 pt-0.5">
            <button type="button" className="text-[13px] font-semibold text-adm-accent underline-offset-2 hover:underline" onClick={() => onRetry(m as Message)} data-retry={m.id}>
              Retry this text
            </button>
          </div>
        ) : null}
      </div>
    </li>
  );
}
