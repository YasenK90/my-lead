import { randomUUID } from "node:crypto";

import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";

import { classifyReply } from "@/lib/ai/classify";
import { db } from "@/lib/db";
import { loadSettings } from "@/lib/settings";

export type ReplyLogEntry = {
  ts: string;
  level: "info" | "warn" | "error";
  msg: string;
};

export type InboundMessage = {
  uid?: string;
  sender: string;
  subject: string;
  body: string;
  messageId: string | null;
  inReplyTo: string | null;
  references: string | null;
  receivedAt: Date;
};

export type PollRepliesOptions = {
  fetchImpl?: () => Promise<InboundMessage[]>;
  markSeenImpl?: (uids: string[]) => Promise<void>;
  classifyImpl?: (input: {
    subject: string;
    body: string;
    sender: string;
    entityType?: string;
    entityId?: string;
  }) => Promise<string>;
  logger?: (entry: ReplyLogEntry) => void;
};

export type PollRepliesResult = {
  fetched: number;
  matched: number;
  ignored: number;
  duplicates: number;
  classified: number;
  logs: ReplyLogEntry[];
};

const FETCH_CAP = 50;

export function normalizeMessageId(value: string): string {
  return value.trim().replace(/^<+/, "").replace(/>+$/, "").toLowerCase();
}

export function normalizeSubject(subject: string): string {
  return subject
    .replace(/^(\s*(re|fwd?|aw|sv)\s*:\s*)+/i, "")
    .trim()
    .toLowerCase();
}

export function extractReplyTokens(msg: {
  inReplyTo: string | null;
  references: string | null;
}): string[] {
  const raw = [msg.inReplyTo, msg.references].filter(Boolean).join(" ");
  return raw
    .split(/\s+/)
    .map(normalizeMessageId)
    .filter(Boolean);
}

function defaultLogger(entry: ReplyLogEntry): void {
  console.log(JSON.stringify(entry));
}

async function fetchUnseenFromImap(): Promise<InboundMessage[]> {
  const { imap } = await loadSettings();
  if (!imap.host) return [];

  const client = new ImapFlow({
    host: imap.host,
    port: imap.port,
    secure: imap.port === 993,
    auth: imap.user ? { user: imap.user, pass: imap.pass } : undefined,
    tls: { rejectUnauthorized: false },
    logger: false,
  });
  await client.connect();
  try {
    const lock = await client.getMailboxLock("INBOX");
    try {
      const uids = await client.search({ seen: false }, { uid: true });
      const uidList: (number | string)[] = Array.from(uids ? uids : []).slice(0, FETCH_CAP);
      const out: InboundMessage[] = [];
      for (const uid of uidList) {
        const msg = await client.fetchOne(
          uid,
          { source: true, internalDate: true },
          { uid: true },
        );
        if (!msg || !msg.source) continue;
        const parsed = await simpleParser(msg.source);
        const references = parsed.references
          ? Array.isArray(parsed.references)
            ? parsed.references.join(" ")
            : parsed.references
          : null;
        const internalDate = msg.internalDate
          ? typeof msg.internalDate === "string"
            ? new Date(msg.internalDate)
            : msg.internalDate
          : null;
        out.push({
          uid: String(uid),
          sender: (parsed.from?.value[0]?.address ?? "").toLowerCase(),
          subject: parsed.subject ?? "",
          body: parsed.text ?? "",
          messageId: parsed.messageId ?? null,
          inReplyTo: parsed.inReplyTo ?? null,
          references,
          receivedAt: parsed.date ?? internalDate ?? new Date(),
        });
      }
      return out;
    } finally {
      lock.release();
    }
  } finally {
    await client.logout();
  }
}

async function defaultMarkSeen(uids: string[]): Promise<void> {
  if (uids.length === 0) return;
  const { imap } = await loadSettings();
  if (!imap.host) return;
  const client = new ImapFlow({
    host: imap.host,
    port: imap.port,
    secure: imap.port === 993,
    auth: imap.user ? { user: imap.user, pass: imap.pass } : undefined,
    tls: { rejectUnauthorized: false },
    logger: false,
  });
  await client.connect();
  try {
    const lock = await client.getMailboxLock("INBOX");
    try {
      for (const uid of uids) {
        await client.messageFlagsAdd(uid, ["\\Seen"], { uid: true });
      }
    } finally {
      lock.release();
    }
  } finally {
    await client.logout();
  }
}

type MatchedOutbound = {
  contactStateId: string;
  fromAddress: string | null;
  subject: string;
  toAddress: string | null;
  contactState: {
    id: string;
    state: string;
    scheduledAt: Date | null;
    lead: { id: string; stage: string; email: string | null };
  };
};

async function findOutboundMatch(msg: InboundMessage): Promise<MatchedOutbound | null> {
  const tokens = extractReplyTokens(msg);
  if (tokens.length > 0) {
    const or = tokens.flatMap((t) => [{ messageId: t }, { messageId: `<${t}>` }]);
    const byHeader = await db.emailMessage.findFirst({
      where: { direction: "OUTBOUND", OR: or },
      orderBy: { createdAt: "desc" },
      include: {
        contactState: { include: { lead: { select: { id: true, stage: true, email: true } } } },
      },
    });
    if (byHeader) return byHeader;
  }

  const normalized = normalizeSubject(msg.subject);
  if (!normalized || !msg.sender) return null;

  const candidates = await db.emailMessage.findMany({
    where: { direction: "OUTBOUND" },
    orderBy: { createdAt: "desc" },
    take: 200,
    include: {
      contactState: { include: { lead: { select: { id: true, stage: true, email: true } } } },
    },
  });
  const hit = candidates.find(
    (c) =>
      normalizeSubject(c.subject) === normalized &&
      ((c.toAddress ?? c.contactState.lead.email) ?? "").toLowerCase() === msg.sender,
  );
  return hit ?? null;
}

export async function pollReplies(
  opts: PollRepliesOptions = {},
): Promise<PollRepliesResult> {
  const log = (level: ReplyLogEntry["level"], msg: string): void => {
    const entry: ReplyLogEntry = { ts: new Date().toISOString(), level, msg };
    result.logs.push(entry);
    (opts.logger ?? defaultLogger)(entry);
  };
  const result: PollRepliesResult = {
    fetched: 0,
    matched: 0,
    ignored: 0,
    duplicates: 0,
    classified: 0,
    logs: [],
  };
  const classify = opts.classifyImpl ?? classifyReply;

  let messages: InboundMessage[];
  try {
    messages = opts.fetchImpl
      ? await opts.fetchImpl()
      : await fetchUnseenFromImap();
  } catch (err) {
    log("error", `reply fetch failed: ${err instanceof Error ? err.message : String(err)}`);
    return result;
  }
  result.fetched = messages.length;

  const markSeen = opts.markSeenImpl ?? defaultMarkSeen;
  const seenUids: string[] = [];

  const sorted = [...messages].sort(
    (a, b) => a.receivedAt.getTime() - b.receivedAt.getTime(),
  );

  for (const msg of sorted) {
    try {
      const rawId = msg.messageId ?? null;
      if (rawId) {
        const existing = await db.emailMessage.findUnique({
          where: { messageId: rawId },
          select: { id: true },
        });
        if (existing) {
          result.duplicates += 1;
          if (msg.uid) seenUids.push(msg.uid);
          continue;
        }
      }

      const match = await findOutboundMatch(msg);
      if (!match) {
        result.ignored += 1;
        log(
          "warn",
          `unknown sender ${msg.sender || "(no from address)"} ignored (subject: ${msg.subject})`,
        );
        if (msg.uid) seenUids.push(msg.uid);
        continue;
      }

      const cs = match.contactState;
      const inbound = await db.$transaction(async (tx) => {
        const created = await tx.emailMessage.create({
          data: {
            contactStateId: cs.id,
            direction: "INBOUND",
            messageId: rawId ?? `no-msgid-${msg.sender}-${msg.receivedAt.getTime()}-${randomUUID()}@replies.local`,
            inReplyTo: msg.inReplyTo,
            referencesHeader: msg.references,
            fromAddress: msg.sender || null,
            toAddress: match.fromAddress,
            subject: msg.subject,
            body: msg.body,
            status: "RECEIVED",
            receivedAt: msg.receivedAt,
          },
        });
        // Suppression (unsubscribe/bounce) wins over REPLIED: a reply never
        // un-suppresses a contact, but the inbound message is still recorded.
        if (cs.state !== "SUPPRESSED" && cs.state !== "REPLIED") {
          await tx.contactState.update({
            where: { id: cs.id },
            data: { state: "REPLIED", scheduledAt: null },
          });
        }
        if (cs.lead.stage === "SENT" || cs.lead.stage === "REPLIED") {
          await tx.lead.update({
            where: { id: cs.lead.id },
            data: { stage: "REPLIED" },
          });
        }
        return created;
      });
      result.matched += 1;
      log("info", `reply matched contactState=${cs.id} message=${inbound.id}`);
      if (msg.uid) seenUids.push(msg.uid);

      try {
        const label = await classify({
          subject: msg.subject,
          body: msg.body,
          sender: msg.sender,
          entityType: "Lead",
          entityId: cs.lead.id,
        });
        await db.emailMessage.update({
          where: { id: inbound.id },
          data: { classification: label },
        });
        result.classified += 1;
        log("info", `reply classified as ${label} for message=${inbound.id}`);
      } catch (err) {
        // Classification is best-effort: the reply is already persisted and
        // sending is already paused; a failed AiRun row records the error.
        log(
          "warn",
          `classify failed for message ${inbound.id}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    } catch (err) {
      log(
        "error",
        `reply processing failed for ${msg.sender}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  try {
    await markSeen(seenUids);
  } catch (err) {
    log("warn", `mark seen failed: ${err instanceof Error ? err.message : String(err)}`);
  }

  return result;
}
