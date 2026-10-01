import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { ContactStage, LeadStage } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import {
  extractReplyTokens,
  normalizeMessageId,
  normalizeSubject,
  pollReplies,
  type InboundMessage,
  type ReplyLogEntry,
} from "./replies";

const NOW = new Date("2026-06-15T10:00:00Z");

let uid = "";
const createdLeadIds: string[] = [];
const createdCampaignIds: string[] = [];
const createdCsIds: string[] = [];

function inbound(overrides: Partial<InboundMessage> = {}): InboundMessage {
  return {
    uid: "1",
    sender: "",
    subject: "Re: Hello Jane",
    body: "Thanks — interested, send pricing.",
    messageId: `<reply-${uid}-1@test.local>`,
    inReplyTo: null,
    references: null,
    receivedAt: NOW,
    ...overrides,
  };
}

async function seed(opts: { state?: ContactStage; leadStage?: LeadStage } = {}) {
  const seq = createdLeadIds.length;
  const company = await db.company.create({
    data: { name: `ReplyCo ${uid} ${seq}`, domain: `replyco-${uid}-${seq}.example` },
  });
  const lead = await db.lead.create({
    data: {
      companyId: company.id,
      name: "Jane Doe",
      stage: opts.leadStage ?? "SENT",
      email: `jane-${uid}-${seq}@example.test`,
    },
  });
  const campaign = await db.campaign.create({
    data: {
      name: `Reply Campaign ${uid}`,
      subjectTemplate: "s",
      bodyTemplate: "b",
      status: "ACTIVE",
      sendCapDaily: 20,
    },
  });
  const contactState = await db.contactState.create({
    data: {
      campaignId: campaign.id,
      leadId: lead.id,
      state: opts.state ?? "SENT",
      subject: "Hello Jane",
      body: "Body for Jane",
      sentAt: NOW,
      scheduledAt: new Date(NOW.getTime() + 60_000),
    },
  });
  const outbound = await db.emailMessage.create({
    data: {
      contactStateId: contactState.id,
      direction: "OUTBOUND",
      status: "SENT",
      messageId: `<out-${uid}-${seq}@test.local>`,
      fromAddress: "Outreach <bot@test.local>",
      toAddress: lead.email,
      subject: "Hello Jane",
      body: "Body for Jane",
      sentAt: NOW,
    },
  });
  createdLeadIds.push(lead.id);
  createdCampaignIds.push(campaign.id);
  createdCsIds.push(contactState.id);
  return { company, lead, campaign, contactState, outbound };
}

beforeEach(() => {
  uid = randomUUID().slice(0, 8);
});

afterEach(async () => {
  await db.emailMessage.deleteMany({ where: { contactStateId: { in: createdCsIds } } });
  await db.contactState.deleteMany({ where: { id: { in: createdCsIds } } });
  await db.campaign.deleteMany({ where: { id: { in: createdCampaignIds } } });
  await db.lead.deleteMany({ where: { id: { in: createdLeadIds } } });
  await db.company.deleteMany({ where: { domain: { contains: `replyco-${uid}-` } } });
  createdLeadIds.length = 0;
  createdCampaignIds.length = 0;
  createdCsIds.length = 0;
});

function collector(): { logs: ReplyLogEntry[]; logger: (e: ReplyLogEntry) => void } {
  const logs: ReplyLogEntry[] = [];
  return { logs, logger: (e) => void logs.push(e) };
}

describe("header helpers", () => {
  it("normalizes message ids and reply-prefixed subjects", () => {
    expect(normalizeMessageId("<Abc.DEf@Mail.Test>")).toBe("abc.def@mail.test");
    expect(normalizeMessageId("plain-id@mail.test>")).toBe("plain-id@mail.test");
    expect(normalizeSubject("  Re: Fwd: Hello World ")).toBe("hello world");
    expect(normalizeSubject("RE:hello")).toBe("hello");
    expect(normalizeSubject("hello")).toBe("hello");
  });

  it("extracts tokens from In-Reply-To and References", () => {
    expect(
      extractReplyTokens({
        inReplyTo: "<one@mail.test>",
        references: "<two@mail.test> <three@mail.test>",
      }),
    ).toEqual(["one@mail.test", "two@mail.test", "three@mail.test"]);
    expect(extractReplyTokens({ inReplyTo: null, references: null })).toEqual([]);
  });
});

describe("pollReplies", () => {
  it("matches In-Reply-To, persists inbound, pauses sending, advances stages, classifies", async () => {
    const { lead, contactState, outbound } = await seed();
    const seen: string[][] = [];
    const { logs, logger } = collector();

    const result = await pollReplies({
      fetchImpl: async () => [
        inbound({
          sender: lead.email!,
          inReplyTo: outbound.messageId,
          messageId: `<reply-${uid}-a@test.local>`,
        }),
      ],
      markSeenImpl: async (uids) => void seen.push(uids),
      classifyImpl: async () => "interested",
      logger,
    });

    expect(result).toMatchObject({ fetched: 1, matched: 1, ignored: 0, classified: 1 });
    expect(seen).toEqual([["1"]]);

    const inboundRow = await db.emailMessage.findFirst({
      where: { contactStateId: contactState.id, direction: "INBOUND" },
    });
    expect(inboundRow).toMatchObject({
      status: "RECEIVED",
      fromAddress: lead.email,
      toAddress: "Outreach <bot@test.local>",
      classification: "interested",
      subject: "Re: Hello Jane",
    });
    expect(inboundRow?.receivedAt?.toISOString()).toBe(NOW.toISOString());

    const freshCs = await db.contactState.findUnique({ where: { id: contactState.id } });
    expect(freshCs?.state).toBe("REPLIED");
    expect(freshCs?.scheduledAt).toBeNull();

    const freshLead = await db.lead.findUnique({ where: { id: lead.id } });
    expect(freshLead?.stage).toBe("REPLIED");

    expect(logs.some((l) => l.msg.includes("reply matched"))).toBe(true);
    expect(logs.some((l) => l.msg.includes("interested"))).toBe(true);
  });

  it("falls back to normalized subject + sender when headers are missing", async () => {
    const { lead, contactState } = await seed();

    const result = await pollReplies({
      fetchImpl: async () => [
        inbound({
          sender: lead.email!,
          subject: "RE: Fwd: hello jane",
          messageId: `<reply-${uid}-b@test.local>`,
          inReplyTo: null,
          references: null,
        }),
      ],
      markSeenImpl: async () => undefined,
      classifyImpl: async () => "not_interested",
    });

    expect(result.matched).toBe(1);
    const freshCs = await db.contactState.findUnique({ where: { id: contactState.id } });
    expect(freshCs?.state).toBe("REPLIED");
  });

  it("matches via References header alone", async () => {
    const { lead, contactState, outbound } = await seed();

    const result = await pollReplies({
      fetchImpl: async () => [
        inbound({
          sender: lead.email!,
          inReplyTo: null,
          references: `<other@mail.test> ${outbound.messageId}`,
          messageId: `<reply-${uid}-c@test.local>`,
        }),
      ],
      markSeenImpl: async () => undefined,
      classifyImpl: async () => "other",
    });

    expect(result.matched).toBe(1);
    const freshCs = await db.contactState.findUnique({ where: { id: contactState.id } });
    expect(freshCs?.state).toBe("REPLIED");
  });

  it("ignores and logs an unknown sender without changing state", async () => {
    const { lead, contactState } = await seed();
    const { logs, logger } = collector();

    const result = await pollReplies({
      fetchImpl: async () => [
        inbound({
          sender: "stranger@elsewhere.test",
          messageId: `<reply-${uid}-d@test.local>`,
        }),
      ],
      markSeenImpl: async () => undefined,
      classifyImpl: async () => "other",
      logger,
    });

    expect(result).toMatchObject({ matched: 0, ignored: 1, classified: 0 });
    const warn = logs.find((l) => l.level === "warn");
    expect(warn?.msg).toContain("stranger@elsewhere.test");
    expect(warn?.msg).toContain("ignored");

    const rows = await db.emailMessage.count({
      where: { contactStateId: contactState.id, direction: "INBOUND" },
    });
    expect(rows).toBe(0);
    const freshCs = await db.contactState.findUnique({ where: { id: contactState.id } });
    expect(freshCs?.state).toBe("SENT");
    const freshLead = await db.lead.findUnique({ where: { id: lead.id } });
    expect(freshLead?.stage).toBe("SENT");
  });

  it("dedupes a message that was already persisted", async () => {
    const { lead } = await seed();
    const msg = inbound({
      sender: lead.email!,
      messageId: `<reply-${uid}-e@test.local>`,
    });

    const first = await pollReplies({
      fetchImpl: async () => [msg],
      markSeenImpl: async () => undefined,
      classifyImpl: async () => "interested",
    });
    const second = await pollReplies({
      fetchImpl: async () => [msg],
      markSeenImpl: async () => undefined,
      classifyImpl: async () => "interested",
    });

    expect(first.matched).toBe(1);
    expect(second).toMatchObject({ matched: 0, duplicates: 1 });
  });

  it("keeps SUPPRESSED state when an unsubscribed contact replies", async () => {
    const { lead, contactState } = await seed({ state: "SUPPRESSED" });

    const result = await pollReplies({
      fetchImpl: async () => [
        inbound({
          sender: lead.email!,
          messageId: `<reply-${uid}-f@test.local>`,
        }),
      ],
      markSeenImpl: async () => undefined,
      classifyImpl: async () => "other",
    });

    expect(result.matched).toBe(1);
    const freshCs = await db.contactState.findUnique({ where: { id: contactState.id } });
    expect(freshCs?.state).toBe("SUPPRESSED");
    const rows = await db.emailMessage.count({
      where: { contactStateId: contactState.id, direction: "INBOUND" },
    });
    expect(rows).toBe(1);
  });

  it("persists the reply and pauses even when classification fails", async () => {
    const { lead, contactState } = await seed();
    const { logs, logger } = collector();

    const result = await pollReplies({
      fetchImpl: async () => [
        inbound({
          sender: lead.email!,
          messageId: `<reply-${uid}-g@test.local>`,
        }),
      ],
      markSeenImpl: async () => undefined,
      classifyImpl: async () => {
        throw new Error("anthropic: API key not configured");
      },
      logger,
    });

    expect(result).toMatchObject({ matched: 1, classified: 0 });
    const inboundRow = await db.emailMessage.findFirst({
      where: { contactStateId: contactState.id, direction: "INBOUND" },
    });
    expect(inboundRow).not.toBeNull();
    expect(inboundRow?.classification).toBeNull();
    const freshCs = await db.contactState.findUnique({ where: { id: contactState.id } });
    expect(freshCs?.state).toBe("REPLIED");
    expect(logs.some((l) => l.level === "warn" && l.msg.includes("classify failed"))).toBe(true);
  });

  it("does not downgrade a QUALIFIED lead", async () => {
    const { lead, contactState } = await seed({ leadStage: "QUALIFIED" });

    const result = await pollReplies({
      fetchImpl: async () => [
        inbound({
          sender: lead.email!,
          messageId: `<reply-${uid}-h@test.local>`,
        }),
      ],
      markSeenImpl: async () => undefined,
      classifyImpl: async () => "interested",
    });

    expect(result.matched).toBe(1);
    const freshLead = await db.lead.findUnique({ where: { id: lead.id } });
    expect(freshLead?.stage).toBe("QUALIFIED");
    const freshCs = await db.contactState.findUnique({ where: { id: contactState.id } });
    expect(freshCs?.state).toBe("REPLIED");
  });

  it("logs a fetch failure and returns without matching", async () => {
    const { logs, logger } = collector();

    const result = await pollReplies({
      fetchImpl: async () => {
        throw new Error("IMAP connection refused");
      },
      logger,
    });

    expect(result).toMatchObject({ fetched: 0, matched: 0 });
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ level: "error" });
    expect(logs[0].msg).toContain("IMAP connection refused");
  });

  it("returns zero counts for an empty fetch", async () => {
    const { logs, logger } = collector();
    const result = await pollReplies({ fetchImpl: async () => [], logger });
    expect(result).toMatchObject({ fetched: 0, matched: 0, logs: [] });
    expect(logs).toHaveLength(0);
  });
});
