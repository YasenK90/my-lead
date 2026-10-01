import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { db } from "@/lib/db";
import { SETTINGS_DEFAULTS, type SettingsPayload } from "@/lib/settings-schema";
import { sendContactState } from "./send";
import type { MailInput } from "./smtp";

const NOW = new Date("2026-06-15T10:00:00Z");

let uid = "";
const createdLeadIds: string[] = [];
const createdCampaignIds: string[] = [];
const createdCsIds: string[] = [];
const createdSuppressionEmails: string[] = [];

function testSettings(overrides: Partial<SettingsPayload> = {}): SettingsPayload {
  return {
    ...SETTINGS_DEFAULTS,
    smtp: { host: "smtp.test", port: 1025, user: "", pass: "", from: "Outreach <bot@test.local>" },
    sending: {
      ...SETTINGS_DEFAULTS.sending,
      warmupDays: 0,
      businessHoursStart: 0,
      businessHoursEnd: 24,
    },
    footer: {
      name: "Acme Inc",
      address: "1 Main St, Berlin",
      unsubscribeBaseUrl: "https://go.test",
    },
    ...overrides,
  };
}

function makeMailer(): { mails: MailInput[]; sendImpl: (mail: MailInput) => Promise<void> } {
  const mails: MailInput[] = [];
  return {
    mails,
    sendImpl: async (mail) => {
      mails.push(mail);
    },
  };
}

async function seed(opts: {
  email?: string | null;
  state?: "APPROVED" | "DRAFTED";
  campaignStatus?: "ACTIVE" | "PAUSED";
  sendCapDaily?: number;
} = {}) {
  const seq = createdLeadIds.length;
  const company = await db.company.create({
    data: { name: `SendCo ${uid} ${seq}`, domain: `sendco-${uid}-${seq}.example` },
  });
  const lead = await db.lead.create({
    data: {
      companyId: company.id,
      name: "Jane Doe",
      stage: "SCORED",
      email: opts.email === undefined ? `jane-${uid}-${seq}@example.test` : opts.email,
    },
  });
  const campaign = await db.campaign.create({
    data: {
      name: `Send Campaign ${uid}`,
      subjectTemplate: "s",
      bodyTemplate: "b",
      status: opts.campaignStatus ?? "ACTIVE",
      sendCapDaily: opts.sendCapDaily ?? 20,
      warmup: undefined,
    },
  });
  const contactState = await db.contactState.create({
    data: {
      campaignId: campaign.id,
      leadId: lead.id,
      state: opts.state ?? "APPROVED",
      subject: "Hello Jane",
      body: "Body for Jane — {{unsubscribe_url}}",
      approvedAt: NOW,
      scheduledAt: new Date(NOW.getTime() - 60_000),
    },
  });
  createdLeadIds.push(lead.id);
  createdCampaignIds.push(campaign.id);
  createdCsIds.push(contactState.id);
  return { company, lead, campaign, contactState };
}

beforeEach(() => {
  uid = randomUUID().slice(0, 8);
});

afterEach(async () => {
  await db.emailMessage.deleteMany({ where: { contactStateId: { in: createdCsIds } } });
  await db.contactState.deleteMany({ where: { id: { in: createdCsIds } } });
  await db.campaign.deleteMany({ where: { id: { in: createdCampaignIds } } });
  await db.suppression.deleteMany({ where: { email: { in: createdSuppressionEmails } } });
  await db.lead.deleteMany({ where: { id: { in: createdLeadIds } } });
  await db.company.deleteMany({ where: { domain: { contains: `sendco-${uid}-` } } });
  createdLeadIds.length = 0;
  createdCampaignIds.length = 0;
  createdCsIds.length = 0;
  createdSuppressionEmails.length = 0;
});

describe("sendContactState", () => {
  it("sends an APPROVED contact state: renders tokens + footer, persists SENT ledger, advances stages", async () => {
    const { lead, contactState } = await seed();
    const { mails, sendImpl } = makeMailer();

    const result = await sendContactState(contactState.id, {
      sendImpl,
      now: NOW,
      rand: () => 0.5,
      settings: testSettings(),
    });

    expect(result.sent).toBe(true);
    expect(result.messageId).toMatch(/^<[\da-f]+\.[\d]+@test\.local>$/);
    expect(mails).toHaveLength(1);
    expect(mails[0].to).toBe(lead.email);
    expect(mails[0].subject).toBe("Hello Jane");
    expect(mails[0].messageId).toBe(result.messageId);
    expect(mails[0].text).toContain("Body for Jane");
    expect(mails[0].text).toContain("Unsubscribe: https://go.test/api/unsubscribe?token=");
    expect(mails[0].text).not.toContain("{{unsubscribe_url}}");
    expect(mails[0].text).toContain("Acme Inc");
    expect(mails[0].text).toContain("1 Main St, Berlin");

    const ledger = await db.emailMessage.findUnique({ where: { id: result.emailMessageId! } });
    expect(ledger).toMatchObject({
      contactStateId: contactState.id,
      direction: "OUTBOUND",
      status: "SENT",
      messageId: result.messageId,
      subject: "Hello Jane",
    });
    expect(ledger?.sentAt).not.toBeNull();

    const fresh = await db.contactState.findUnique({ where: { id: contactState.id } });
    expect(fresh?.state).toBe("SENT");
    expect(fresh?.sentAt).not.toBeNull();
    expect(fresh?.scheduledAt!.getTime()).toBeGreaterThan(NOW.getTime());

    const freshLead = await db.lead.findUnique({ where: { id: lead.id } });
    expect(freshLead?.stage).toBe("SENT");
  });

  it("creates exactly one EmailMessage when the same contact state is sent twice", async () => {
    const { contactState } = await seed();
    const { sendImpl } = makeMailer();

    const first = await sendContactState(contactState.id, {
      sendImpl,
      now: NOW,
      settings: testSettings(),
    });
    const second = await sendContactState(contactState.id, {
      sendImpl,
      now: NOW,
      settings: testSettings(),
    });

    expect(first.sent).toBe(true);
    expect(second.sent).toBe(false);
    expect(second.reason).toBe("already_sent");
    const count = await db.emailMessage.count({ where: { contactStateId: contactState.id } });
    expect(count).toBe(1);
  });

  it("skips suppressed leads and moves the contact state to SUPPRESSED", async () => {
    const { lead, contactState } = await seed();
    const email = lead.email!;
    await db.suppression.create({ data: { email, reason: "UNSUBSCRIBED" } });
    createdSuppressionEmails.push(email);
    const { mails, sendImpl } = makeMailer();

    const result = await sendContactState(contactState.id, {
      sendImpl,
      now: NOW,
      settings: testSettings(),
    });

    expect(result).toMatchObject({ sent: false, reason: "suppressed" });
    expect(mails).toHaveLength(0);
    expect(await db.emailMessage.count({ where: { contactStateId: contactState.id } })).toBe(0);
    const fresh = await db.contactState.findUnique({ where: { id: contactState.id } });
    expect(fresh?.state).toBe("SUPPRESSED");
  });

  it("queues (does not send) the N+1th message once the daily cap is reached", async () => {
    const { campaign, contactState } = await seed({ sendCapDaily: 1 });
    const prior = await seed();
    await db.contactState.update({
      where: { id: prior.contactState.id },
      data: { campaignId: campaign.id },
    });
    await db.emailMessage.create({
      data: {
        contactStateId: prior.contactState.id,
        direction: "OUTBOUND",
        status: "SENT",
        messageId: `<prior-${uid}@test.local>`,
        subject: "prior",
        body: "prior",
        sentAt: NOW,
      },
    });
    const { mails, sendImpl } = makeMailer();

    const result = await sendContactState(contactState.id, {
      sendImpl,
      now: NOW,
      rand: () => 1,
      settings: testSettings(),
    });

    expect(result).toMatchObject({ sent: false, reason: "cap_reached" });
    expect(result.nextAttemptAt!.getTime()).toBeGreaterThan(NOW.getTime());
    expect(mails).toHaveLength(0);
    expect(await db.emailMessage.count({ where: { contactStateId: contactState.id } })).toBe(0);
    const fresh = await db.contactState.findUnique({ where: { id: contactState.id } });
    expect(fresh?.state).toBe("APPROVED");
  });

  it("does not send outside business hours and reschedules the attempt", async () => {
    const { contactState } = await seed();
    const { mails, sendImpl } = makeMailer();
    const evening = new Date("2026-06-15T20:00:00Z");

    const result = await sendContactState(contactState.id, {
      sendImpl,
      now: evening,
      rand: () => 0,
      settings: testSettings({
        sending: { ...SETTINGS_DEFAULTS.sending, warmupDays: 0, businessHoursStart: 9, businessHoursEnd: 17 },
      }),
    });

    expect(result).toMatchObject({ sent: false, reason: "outside_window" });
    expect(result.nextAttemptAt!.getTime()).toBeGreaterThan(evening.getTime());
    expect(mails).toHaveLength(0);
    const fresh = await db.contactState.findUnique({ where: { id: contactState.id } });
    expect(fresh?.state).toBe("APPROVED");
  });

  it("skips leads without an email address", async () => {
    const { contactState } = await seed({ email: null });
    const { sendImpl } = makeMailer();

    const result = await sendContactState(contactState.id, {
      sendImpl,
      now: NOW,
      settings: testSettings(),
    });

    expect(result).toMatchObject({ sent: false, reason: "no_email" });
  });

  it("refuses to send a contact state that was never approved", async () => {
    const { contactState } = await seed({ state: "DRAFTED" });
    const { sendImpl } = makeMailer();

    const result = await sendContactState(contactState.id, {
      sendImpl,
      now: NOW,
      settings: testSettings(),
    });

    expect(result).toMatchObject({ sent: false, reason: "bad_state" });
  });

  it("refuses inactive campaigns before touching SMTP", async () => {
    const { contactState } = await seed({ campaignStatus: "PAUSED" });
    const { sendImpl } = makeMailer();

    const result = await sendContactState(contactState.id, {
      sendImpl,
      now: NOW,
      settings: testSettings(),
    });

    expect(result).toMatchObject({ sent: false, reason: "campaign_inactive" });
  });

  it("reports unconfigured SMTP without calling the transport", async () => {
    const { contactState } = await seed();
    const { mails, sendImpl } = makeMailer();

    const result = await sendContactState(contactState.id, {
      sendImpl,
      now: NOW,
      settings: testSettings({ smtp: { host: "", port: 587, user: "", pass: "", from: "" } }),
    });

    expect(result).toMatchObject({ sent: false, reason: "smtp_not_configured" });
    expect(mails).toHaveLength(0);
  });

  it("marks the ledger FAILED on transport error, then reuses the same row on retry", async () => {
    const { contactState } = await seed();
    const failing: (mail: MailInput) => Promise<void> = async () => {
      throw new Error("connection refused");
    };

    const failed = await sendContactState(contactState.id, {
      sendImpl: failing,
      now: NOW,
      settings: testSettings(),
    });
    expect(failed.sent).toBe(false);
    expect(failed.error).toContain("connection refused");
    const afterFail = await db.emailMessage.findUnique({ where: { id: failed.emailMessageId! } });
    expect(afterFail).toMatchObject({ status: "FAILED", error: "connection refused" });

    const { mails, sendImpl } = makeMailer();
    const retried = await sendContactState(contactState.id, {
      sendImpl,
      now: NOW,
      settings: testSettings(),
    });

    expect(retried.sent).toBe(true);
    expect(retried.emailMessageId).toBe(failed.emailMessageId);
    expect(await db.emailMessage.count({ where: { contactStateId: contactState.id } })).toBe(1);
    expect(mails).toHaveLength(1);
    const afterRetry = await db.emailMessage.findUnique({ where: { id: retried.emailMessageId! } });
    expect(afterRetry?.status).toBe("SENT");
  });
});
