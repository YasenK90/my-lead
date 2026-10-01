import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { db } from "@/lib/db";
import {
  ReviewStateError,
  approveContactState,
  editContactStateDraft,
  rejectContactState,
} from "./transitions";

let uid = "";
const createdLeadIds: string[] = [];
const createdCampaignIds: string[] = [];

async function seedDraft() {
  const company = await db.company.create({
    data: { name: `ReviewCo ${uid}`, domain: `reviewco-${uid}.example` },
  });
  const lead = await db.lead.create({
    data: {
      companyId: company.id,
      name: "Jane Doe",
      stage: "SCORED",
      email: `jane-${uid}@example.test`,
    },
  });
  const campaign = await db.campaign.create({
    data: {
      name: `Review ${uid}`,
      subjectTemplate: "s",
      bodyTemplate: "b",
    },
  });
  const contactState = await db.contactState.create({
    data: {
      campaignId: campaign.id,
      leadId: lead.id,
      state: "DRAFTED",
      subject: "Original subject",
      body: "Original body",
    },
  });
  createdLeadIds.push(lead.id);
  createdCampaignIds.push(campaign.id);
  return { company, lead, campaign, contactState };
}

beforeEach(() => {
  uid = randomUUID().slice(0, 8);
});

afterEach(async () => {
  await db.suppression.deleteMany({ where: { email: { endsWith: `-${uid}@example.test` } } });
  await db.contactState.deleteMany({ where: { campaignId: { in: createdCampaignIds } } });
  await db.campaign.deleteMany({ where: { id: { in: createdCampaignIds } } });
  await db.lead.deleteMany({ where: { id: { in: createdLeadIds } } });
  await db.company.deleteMany({ where: { domain: { endsWith: `${uid}.example` } } });
  createdLeadIds.length = 0;
  createdCampaignIds.length = 0;
});

describe("review state transitions (AC5)", () => {
  it("runs the full draft → edit → approve lifecycle", async () => {
    const { contactState } = await seedDraft();

    const edited = await editContactStateDraft(contactState.id, "Edited subject", "Edited body");
    expect(edited.subject).toBe("Edited subject");
    expect(edited.body).toBe("Edited body");
    expect(edited.state).toBe("DRAFTED");

    const approved = await approveContactState(contactState.id);
    expect(approved.state).toBe("APPROVED");
    expect(approved.approvedAt).not.toBeNull();
    expect(approved.scheduledAt).not.toBeNull();
  });

  it("cannot approve the same ContactState twice", async () => {
    const { contactState } = await seedDraft();
    await approveContactState(contactState.id);

    await expect(approveContactState(contactState.id)).rejects.toMatchObject({
      name: "ReviewStateError",
      message: "contact state is already approved",
    });
  });

  it("cannot approve a suppressed lead", async () => {
    const { lead, contactState } = await seedDraft();
    await db.suppression.create({
      data: { email: lead.email!, reason: "UNSUBSCRIBED" },
    });

    await expect(approveContactState(contactState.id)).rejects.toMatchObject({
      name: "ReviewStateError",
    });

    const persisted = await db.contactState.findUnique({ where: { id: contactState.id } });
    expect(persisted?.state).toBe("DRAFTED");
    expect(persisted?.approvedAt).toBeNull();
  });

  it("cannot approve a ContactState without a draft", async () => {
    const { campaign } = await seedDraft();
    const otherLead = await db.lead.create({
      data: {
        name: "Undrafted Lead",
        stage: "SCORED",
        email: `queued-${uid}@example.test`,
      },
    });
    createdLeadIds.push(otherLead.id);
    const queued = await db.contactState.create({
      data: { campaignId: campaign.id, leadId: otherLead.id, state: "QUEUED" },
    });

    await expect(approveContactState(queued.id)).rejects.toBeInstanceOf(ReviewStateError);
  });

  it("reject returns to DRAFTED with the note and clears approval timestamps", async () => {
    const { contactState } = await seedDraft();
    const approved = await approveContactState(contactState.id);

    const rejected = await rejectContactState(approved.id, "tone is too salesy");
    expect(rejected.state).toBe("DRAFTED");
    expect(rejected.rejectReason).toBe("tone is too salesy");
    expect(rejected.approvedAt).toBeNull();
    expect(rejected.scheduledAt).toBeNull();
  });

  it("cannot edit a ContactState that is not DRAFTED", async () => {
    const { contactState } = await seedDraft();
    const approved = await approveContactState(contactState.id);

    await expect(
      editContactStateDraft(approved.id, "hijack", "hijack"),
    ).rejects.toMatchObject({ name: "ReviewStateError" });

    const persisted = await db.contactState.findUnique({ where: { id: contactState.id } });
    expect(persisted?.subject).toBe("Original subject");
  });
});
