/**
 * Communications (/api/admin/comms/*): the shared text inbox, customer
 * history, manual and bulk texts. Types mirror BackEnd utils/comms/read.js and
 * routes/adminComms.js. Every permission is enforced on the server; the
 * `can` flags only decide what to show.
 */
import API from "@/lib/api";

const B = "/api/admin/comms";
const enc = encodeURIComponent;

export type Filter = "all" | "unread" | "needs_reply" | "mine" | "unassigned" | "archived" | "problems" | "unmatched";
export type Purpose = "service" | "marketing";
export type Channel = "sms" | "call" | "email" | "chat" | "note" | "system" | "booking";

export type ConversationRow = {
  id: string;
  name: string;
  phone: string;
  email: string;
  customerId: string | null;
  linkState: "linked" | "unknown" | "ambiguous";
  candidateCount: number;
  lineNumber: string;
  lastMessageAt: string | null;
  lastPreview: string;
  lastDirection: string;
  lastKind: string;
  lastChannel: string;
  unreadCount: number;
  needsReply: boolean;
  archived: boolean;
  assignedTo: string | null;
  assignedToName: string;
  deliveryProblem: boolean;
  channels: string[];
  importOnly: boolean;
  version: number;
};

export type Message = {
  id: string;
  conversationId: string | null;
  channel: Channel;
  channelLabel: string;
  direction: "inbound" | "outbound" | "internal";
  kind: string;
  body: string;
  subject: string;
  media: { index: number; name: string; contentType: string; available: boolean; external: boolean }[];
  metadataOnly: boolean;
  from: string;
  to: string;
  lineNumber: string;
  authorName: string;
  automationType: string;
  purpose: string;
  status: string;
  errorCode: string;
  errorMessage: string;
  segments: number;
  source: string;
  call: { durationSec: number; status: string; hasRecording: boolean } | null;
  retryable: boolean;
  occurredAt: string;
  /** Client-only: a message being sent from this screen. */
  pending?: boolean;
  localKey?: string;
};

export type TimelineItem = Message & { entry: "message" | "email_log" | "booking"; bookingNumber?: string };

export type CustomerPanel = {
  id: string;
  name: string;
  email: string;
  customerNumber: string;
  phones: { phone: string; label: string; optedOut: boolean }[];
  consent: {
    serviceTexts: "on" | "off" | "not_given";
    serviceSince: string | null;
    serviceSource: string;
    marketingTexts: "on" | "off" | "not_given" | "unconfirmed";
    marketingBasis: string;
    optedOut: boolean;
    optedOutAt: string | null;
  };
  memberships: { plan: string; status: string; cycle: string; renews: string | null; endsAt: string | null; address: string }[];
  bookings: { number: string; date: string; status: string; service: string; type: string }[];
  customerSince: string;
};

export type Line = { number: string; label: string; mms: boolean };
export type SendingState = { on: boolean; reason: string };
export type SavedReply = { id: string; title: string; body: string; purpose: Purpose };
export type Counts = { unread: number; needsReply: number; mine: number; problems: number; unmatched: number };

export type Bootstrap = {
  me: { id: string; name: string };
  can: { read: boolean; send: boolean; bulk: boolean; approve: boolean; settings: boolean };
  lines: Line[];
  sending: { manual: SendingState; bulk: SendingState };
  inboundAutoReply: "on" | "off";
  registration: { checkedAt?: string | null; campaignStatus?: string; usecase?: string; error?: string };
  savedReplies: SavedReply[];
  team: { id: string; name: string }[];
  segments: { key: string; label: string }[];
  counts: Counts;
  serverTime: string;
};

export type Eligibility = {
  eligible: boolean;
  reason: string;
  text: string;
  basis?: string;
  warnings: { code: string; text: string; requiresAck?: boolean }[];
  sending?: SendingState;
};

export type SearchResult = {
  customers: { id: string; name: string; email: string; phone: string; town: string; plan: string | null; blocked: boolean; conversationId: string | null }[];
  contacts: { conversationId: string; name: string; phone: string; linkState: string }[];
  messages: { messageId: string; conversationId: string | null; name: string; channel: string; snippet: string; occurredAt: string }[];
};

export type BulkSend = {
  id: string;
  number: string;
  name: string;
  purpose: Purpose;
  lineNumber: string;
  body: string;
  audience: { type: "selected" | "segment"; segment: string; label: string; count: number };
  status: "draft" | "previewed" | "pending_approval" | "scheduled" | "sending" | "completed" | "canceled" | "halted";
  scheduledFor: string | null;
  snapshotAt: string | null;
  /** Fingerprint of exactly what was previewed (line, purpose, message, every recipient and their text). */
  snapshotHash: string;
  haltedReason: string;
  confirmedCount: number;
  counts: { total: number; eligible: number; excluded: number };
  exclusions: Record<string, number>;
  createdByName: string;
  approvedByName: string;
  confirmedAt: string | null;
  approvedAt: string | null;
  canceledAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  version: number;
  recipientCounts?: Record<string, number>;
};

export type BulkPreview = { bulk: BulkSend; samples: { name: string; body: string; segments: number }[]; maxSegments: number; exclusions: { reason: string; count: number; text: string }[] };
export type BulkRecipient = { id: string; customerId: string | null; name: string; phone: string; status: string; reason: string; body: string; retryOf: string | null; messageId: string | null; processedAt: string | null };

export type ImportRun = { source: "sms_mirror" | "twilio_messages" | "twilio_calls" | "ghl"; status: string; counts: Record<string, number>; earliestAt: string | null; latestAt: string | null; startedAt: string | null; finishedAt: string | null; lastError: string; heartbeatAt: string | null };
export type CommsSettings = {
  settings: { manualSendingEnabled: boolean; bulkSendingEnabled: boolean; inboundAutoReply: "on" | "off"; replyWithoutOptIn: boolean; ghlHistoryAutoImport: boolean; sendersRefreshedAt: string | null; registration: Bootstrap["registration"]; version: number };
  lines: (Line & { messagingServiceSid?: string; sms?: boolean })[];
  sending: { manual: SendingState; bulk: SendingState };
  imports: ImportRun[];
  ghlConfigured: boolean;
  health: { events: { type: string; count: number; last: string }[]; unknownSends: number; stuckBulk: number; staleImports: number; failedToday: number; lastInboundAt: string | null };
};

/** A key for one Send press. Reused if the same press is retried (network blip), so the server sends it once. */
export function newKey(): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c?.randomUUID) return `k${c.randomUUID().replace(/-/g, "")}`;
  return `k${Date.now().toString(36)}${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
}

/** The server's plain-English reason, or a fallback. */
export function reasonOf(error: unknown, fallback = "That didn't work. Try again."): string {
  return (error as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;
}
export function codeOf(error: unknown): string {
  return (error as { response?: { data?: { code?: string } } })?.response?.data?.code || "";
}
/** No answer at all (offline, timeout, dropped connection): the outcome of a send is unknown. */
export function noAnswer(error: unknown): boolean {
  return !(error as { response?: unknown })?.response;
}
export function isOffline(error: unknown): boolean {
  const e = error as { response?: unknown; code?: string; message?: string };
  return !e?.response && (e?.code === "ERR_NETWORK" || /network/i.test(String(e?.message || "")));
}

export const fetchBootstrap = async (signal?: AbortSignal): Promise<Bootstrap> => (await API.get(`${B}/bootstrap`, { signal })).data;
export const fetchConversations = async (p: { filter: Filter; line?: string; channel?: string; cursor?: string }, signal?: AbortSignal): Promise<{ items: ConversationRow[]; nextCursor: string | null; total?: number }> =>
  (await API.get(`${B}/conversations`, { signal, params: { filter: p.filter, ...(p.line ? { line: p.line } : {}), ...(p.channel ? { channel: p.channel } : {}), ...(p.cursor ? { cursor: p.cursor } : {}) } })).data;
export const fetchChanges = async (since: string, signal?: AbortSignal): Promise<{ items: ConversationRow[]; token: string; counts: Counts; serverTime: string }> =>
  (await API.get(`${B}/changes`, { signal, params: { since } })).data;
export const searchComms = async (q: string, signal?: AbortSignal): Promise<SearchResult> => (await API.get(`${B}/search`, { signal, params: { q } })).data;
export const fetchConversation = async (id: string, signal?: AbortSignal): Promise<{ conversation: ConversationRow; customer: CustomerPanel | null; candidates: { id: string; name: string; email: string }[] }> =>
  (await API.get(`${B}/conversations/${enc(id)}`, { signal })).data;
export const fetchMessages = async (id: string, p: { before?: string; after?: string } = {}, signal?: AbortSignal): Promise<{ items: Message[]; hasMore: boolean }> =>
  (await API.get(`${B}/conversations/${enc(id)}/messages`, { signal, params: p })).data;
export const fetchThreadChanges = async (id: string, since: string, signal?: AbortSignal): Promise<{ items: Message[]; token: string }> =>
  (await API.get(`${B}/conversations/${enc(id)}/changes`, { signal, params: { since } })).data;
export const markRead = async (id: string) => (await API.post(`${B}/conversations/${enc(id)}/read`, {})).data.conversation as ConversationRow;
export const conversationAction = async (id: string, action: "unread" | "archive" | "reopen" | "done") => (await API.post(`${B}/conversations/${enc(id)}/${action}`, {})).data.conversation as ConversationRow;
export const assignConversation = async (id: string, userId: string | null) => (await API.post(`${B}/conversations/${enc(id)}/assign`, { userId })).data.conversation as ConversationRow;
export const bulkConversations = async (body: { action: string; ids?: string[]; matching?: { filter: Filter; line?: string; channel?: string }; expectedCount: number; userId?: string | null }) =>
  (await API.post(`${B}/conversations/bulk`, body)).data as { updated: number };
export const linkConversation = async (id: string, body: { userId: string; applyToHistory?: boolean; replace?: boolean }) => (await API.post(`${B}/conversations/${enc(id)}/link`, body)).data;
export const unlinkConversation = async (id: string) => (await API.post(`${B}/conversations/${enc(id)}/unlink`, {})).data;
export const addInternalNote = async (id: string, body: string, idempotencyKey: string) => (await API.post(`${B}/conversations/${enc(id)}/notes`, { body, idempotencyKey })).data.message as Message;
export const fetchEligibility = async (p: { conversationId?: string; userId?: string; phone?: string; purpose: Purpose }, signal?: AbortSignal): Promise<Eligibility> =>
  (await API.get(`${B}/eligibility`, { signal, params: p })).data;
export const fetchCustomerContact = async (userId: string, signal?: AbortSignal): Promise<{ customer: CustomerPanel; conversations: { id: string; phone: string; lineNumber: string; lastMessageAt: string | null }[] }> =>
  (await API.get(`${B}/customers/${enc(userId)}/contact`, { signal })).data;
export const sendText = async (body: {
  conversationId?: string;
  userId?: string;
  toPhone?: string;
  lineNumber: string;
  body: string;
  mediaIds?: string[];
  purpose: Purpose;
  idempotencyKey: string;
  quietHoursAck?: boolean;
}): Promise<{ message: Message; conversationId: string; duplicate: boolean }> => (await API.post(`${B}/send`, body, { timeout: 45000 })).data;
export const retryMessage = async (id: string, idempotencyKey: string, quietHoursAck = false): Promise<{ message: Message }> =>
  (await API.post(`${B}/messages/${enc(id)}/retry`, { idempotencyKey, quietHoursAck })).data;
export const uploadMedia = async (file: File): Promise<{ id: string; name: string; size: number }> => {
  const form = new FormData();
  form.append("file", file);
  return (await API.post(`${B}/media`, form, { headers: { "Content-Type": "multipart/form-data" }, timeout: 60000 })).data;
};
export const mediaUrl = async (messageId: string, index: number): Promise<string> => {
  const res = await API.get(`${B}/messages/${enc(messageId)}/media/${index}`, { responseType: "blob" });
  return URL.createObjectURL(res.data as Blob);
};
export const fetchTimeline = async (userId: string, p: { channel?: string; before?: string }, signal?: AbortSignal): Promise<{ items: TimelineItem[]; nextCursor: string | null; sources: { source: string; first: string; count: number }[] }> =>
  (await API.get(`${B}/customers/${enc(userId)}/timeline`, { signal, params: p })).data;
export const createSavedReply = async (body: { title: string; body: string; purpose: Purpose }) => (await API.post(`${B}/saved-replies`, body)).data.reply as SavedReply;
export const deleteSavedReply = async (id: string) => (await API.delete(`${B}/saved-replies/${enc(id)}`)).data;

export const fetchBulkList = async (signal?: AbortSignal): Promise<BulkSend[]> => (await API.get(`${B}/bulk`, { signal })).data.items;
export const fetchBulk = async (id: string, signal?: AbortSignal): Promise<BulkSend> => (await API.get(`${B}/bulk/${enc(id)}`, { signal })).data.bulk;
export const createBulk = async (body: { name?: string; purpose: Purpose; lineNumber: string; body: string; audience: { type: "selected" | "segment"; userIds?: string[]; segment?: string } }): Promise<BulkSend> =>
  (await API.post(`${B}/bulk`, body)).data.bulk;
export const updateBulk = async (id: string, body: Partial<{ name: string; purpose: Purpose; lineNumber: string; body: string; audience: { type: "selected" | "segment"; userIds?: string[]; segment?: string } }>): Promise<BulkSend> =>
  (await API.put(`${B}/bulk/${enc(id)}`, body)).data.bulk;
export const previewBulk = async (id: string): Promise<BulkPreview> => (await API.post(`${B}/bulk/${enc(id)}/preview`, {}, { timeout: 120000 })).data;
export const confirmBulk = async (id: string, body: { expectedEligible: number; expectedHash: string; scheduledFor?: string | null; confirmKey: string }): Promise<BulkSend> => (await API.post(`${B}/bulk/${enc(id)}/confirm`, body)).data.bulk;
/** Approves exactly the recipients and message shown (their fingerprint), nothing else. */
export const approveBulk = async (id: string, expectedHash: string): Promise<BulkSend> => (await API.post(`${B}/bulk/${enc(id)}/approve`, { expectedHash })).data.bulk;
export const cancelBulk = async (id: string): Promise<{ bulk: BulkSend; canceled: number }> => (await API.post(`${B}/bulk/${enc(id)}/cancel`, {})).data;
export const retryBulkFailures = async (id: string): Promise<{ created: number }> => (await API.post(`${B}/bulk/${enc(id)}/retry-failed`, {})).data;
export const fetchBulkRecipients = async (id: string, p: { status?: string; after?: string } = {}, signal?: AbortSignal): Promise<{ items: BulkRecipient[]; next: string | null }> =>
  (await API.get(`${B}/bulk/${enc(id)}/recipients`, { signal, params: p })).data;

export const fetchSettings = async (signal?: AbortSignal): Promise<CommsSettings> => (await API.get(`${B}/settings`, { signal })).data;
export const saveSettings = async (body: Partial<{ manualSendingEnabled: boolean; bulkSendingEnabled: boolean; inboundAutoReply: "on" | "off"; replyWithoutOptIn: boolean; ghlHistoryAutoImport: boolean }> & { version?: number }) => (await API.put(`${B}/settings`, body)).data;
export const refreshSenders = async () => (await API.post(`${B}/settings/refresh-senders`, {})).data as { lines: Line[]; registration: Bootstrap["registration"] };
export const importAction = async (source: ImportRun["source"], action: "start" | "pause" | "reset") => (await API.post(`${B}/imports/${source}/${action}`, {})).data;

/* ------------------------------------------------------------- display */

export function formatPhone(p: string): string {
  const d = String(p || "").replace(/\D/g, "");
  const n = d.length === 11 && d.startsWith("1") ? d.slice(1) : d;
  return n.length === 10 ? `(${n.slice(0, 3)}) ${n.slice(3, 6)}-${n.slice(6)}` : p;
}

const NY = "America/New_York";
export function shortTime(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const now = new Date();
  const day = (x: Date) => x.toLocaleDateString("en-US", { timeZone: NY });
  if (day(d) === day(now)) return d.toLocaleTimeString("en-US", { timeZone: NY, hour: "numeric", minute: "2-digit" });
  const diff = (now.getTime() - d.getTime()) / 864e5;
  if (diff < 6) return d.toLocaleDateString("en-US", { timeZone: NY, weekday: "short" });
  return d.toLocaleDateString("en-US", { timeZone: NY, month: "short", day: "numeric", ...(d.getFullYear() !== now.getFullYear() ? { year: "2-digit" } : {}) });
}
export function fullTime(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString("en-US", { timeZone: NY, weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}

/** What the customer-facing status means, in words an owner uses. */
export const STATUS_LABEL: Record<string, string> = {
  sending: "Sending…",
  queued: "Accepted by Twilio",
  scheduled: "Scheduled",
  sent: "Sent to carrier",
  delivered: "Delivered",
  undelivered: "Not delivered",
  failed: "Failed",
  unknown: "Checking with Twilio…",
  received: "Received",
  suppressed: "Not sent",
  canceled: "Canceled",
  read: "Read",
  logged: "",
};
