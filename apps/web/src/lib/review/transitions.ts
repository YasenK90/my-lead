import type { ContactState } from "@/generated/prisma/client";
import { db } from "@/lib/db";

export class ReviewStateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReviewStateError";
  }
}

async function loadContactState(id: string): Promise<
  ContactState & { lead: { email: string | null } }
> {
  const cs = await db.contactState.findUnique({
    where: { id },
    include: { lead: { select: { email: true } } },
  });
  if (!cs) throw new Error(`contact state not found: ${id}`);
  return cs;
}

export async function approveContactState(id: string): Promise<ContactState> {
  const cs = await loadContactState(id);
  if (cs.state === "APPROVED") {
    throw new ReviewStateError("contact state is already approved");
  }
  if (cs.state !== "DRAFTED") {
    throw new ReviewStateError(`cannot approve a contact state in state ${cs.state}`);
  }
  if (cs.lead.email) {
    const suppression = await db.suppression.findUnique({
      where: { email: cs.lead.email },
    });
    if (suppression) {
      throw new ReviewStateError(
        `lead email is suppressed (${String(suppression.reason).toLowerCase()})`,
      );
    }
  }
  const now = new Date();
  return db.contactState.update({
    where: { id },
    data: { state: "APPROVED", approvedAt: now, scheduledAt: now },
  });
}

export async function rejectContactState(id: string, note: string): Promise<ContactState> {
  const cs = await loadContactState(id);
  if (cs.state !== "DRAFTED" && cs.state !== "APPROVED") {
    throw new ReviewStateError(`cannot reject a contact state in state ${cs.state}`);
  }
  return db.contactState.update({
    where: { id },
    data: {
      state: "DRAFTED",
      rejectReason: note,
      approvedAt: null,
      scheduledAt: null,
    },
  });
}

export async function editContactStateDraft(
  id: string,
  subject: string,
  body: string,
): Promise<ContactState> {
  const cs = await loadContactState(id);
  if (cs.state !== "DRAFTED") {
    throw new ReviewStateError(`cannot edit a contact state in state ${cs.state}`);
  }
  return db.contactState.update({ where: { id }, data: { subject, body } });
}
