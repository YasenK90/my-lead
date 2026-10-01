import { randomBytes } from "node:crypto";

import { db } from "@/lib/db";
import { loadSettings, type SettingsPayload } from "@/lib/settings";
import { renderForSend } from "./render";
import { createSmtpSender, type SendMailFn } from "./smtp";
import {
  canSendNow,
  effectiveDailyCap,
  jitteredDelayMs,
  withinBusinessHours,
  type SendingSettings,
} from "./throttle";
import { signUnsubscribeToken } from "./unsubscribe";

export type SendSkipReason =
  | "not_found"
  | "bad_state"
  | "already_sent"
  | "campaign_inactive"
  | "no_email"
  | "suppressed"
  | "outside_window"
  | "cap_reached"
  | "not_due"
  | "smtp_not_configured";

export type SendResult = {
  sent: boolean;
  reason?: SendSkipReason;
  error?: string;
  emailMessageId?: string;
  messageId?: string;
  nextAttemptAt?: Date;
};

export type SendOptions = {
  sendImpl?: SendMailFn;
  now?: Date;
  rand?: () => number;
  settings?: SettingsPayload;
};

function unsubscribeSecret(): string {
  const secret = process.env.UNSUBSCRIBE_SECRET || process.env.AUTH_SECRET || "";
  if (!secret) throw new Error("UNSUBSCRIBE_SECRET or AUTH_SECRET must be set to send");
  return secret;
}

function makeMessageId(fromAddress: string): string {
  const angleMatch = fromAddress.match(/<([^>]+)>/);
  const cleaned = angleMatch ? angleMatch[1] : fromAddress;
  const at = cleaned.lastIndexOf("@");
  const domain = at > -1 ? cleaned.slice(at + 1) : "localhost";
  return `<${randomBytes(16).toString("hex")}.${Date.now()}@${domain}>`;
}

function startOfUtcDay(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

async function postpone(
  contactStateId: string,
  sending: SendingSettings,
  now: Date,
  rand: () => number,
): Promise<Date> {
  const nextAttemptAt = new Date(now.getTime() + jitteredDelayMs(sending, rand));
  await db.contactState.update({
    where: { id: contactStateId },
    data: { scheduledAt: nextAttemptAt },
  });
  return nextAttemptAt;
}

export async function sendContactState(
  contactStateId: string,
  opts: SendOptions = {},
): Promise<SendResult> {
  const now = opts.now ?? new Date();
  const rand = opts.rand ?? Math.random;

  const cs = await db.contactState.findUnique({
    where: { id: contactStateId },
    include: { campaign: true, lead: true },
  });
  if (!cs) return { sent: false, reason: "not_found" };

  if (cs.lead.email) {
    const suppressed = await db.suppression.findUnique({ where: { email: cs.lead.email } });
    if (suppressed) {
      await db.contactState.update({
        where: { id: cs.id },
        data: { state: "SUPPRESSED", approvedAt: null, scheduledAt: null },
      });
      return { sent: false, reason: "suppressed" };
    }
  }

  const outbound = await db.emailMessage.findFirst({
    where: { contactStateId: cs.id, direction: "OUTBOUND" },
    orderBy: { createdAt: "desc" },
  });

  const terminalOutbound =
    outbound &&
    (outbound.status === "SENT" || outbound.status === "PENDING" || outbound.status === "BOUNCED");

  if (cs.state !== "APPROVED" && cs.state !== "SCHEDULED") {
    if (terminalOutbound && outbound.status !== "BOUNCED") {
      return { sent: false, reason: "already_sent", emailMessageId: outbound.id };
    }
    return { sent: false, reason: "bad_state" };
  }
  if (terminalOutbound) {
    if (outbound.status === "BOUNCED") return { sent: false, reason: "bad_state" };
    return { sent: false, reason: "already_sent", emailMessageId: outbound.id };
  }

  if (cs.campaign.status !== "ACTIVE") {
    return { sent: false, reason: "campaign_inactive" };
  }
  if (!cs.lead.email) {
    return { sent: false, reason: "no_email" };
  }

  const settings = opts.settings ?? (await loadSettings());
  const { sending } = settings;
  if (!settings.smtp.host) {
    return { sent: false, reason: "smtp_not_configured" };
  }

  if (!withinBusinessHours(now, sending.businessHoursStart, sending.businessHoursEnd)) {
    const nextAttemptAt = await postpone(cs.id, sending, now, rand);
    return { sent: false, reason: "outside_window", nextAttemptAt };
  }

  const sentToday = await db.emailMessage.count({
    where: {
      direction: "OUTBOUND",
      status: "SENT",
      sentAt: { gte: startOfUtcDay(now) },
      contactState: { campaignId: cs.campaignId },
    },
  });
  const cap = effectiveDailyCap(cs.campaign, sending, now);
  if (!canSendNow(sentToday, cap)) {
    const nextAttemptAt = await postpone(cs.id, sending, now, rand);
    return { sent: false, reason: "cap_reached", nextAttemptAt };
  }

  if (cs.scheduledAt && cs.scheduledAt.getTime() > now.getTime()) {
    return { sent: false, reason: "not_due", nextAttemptAt: cs.scheduledAt };
  }

  const unsubscribeToken = signUnsubscribeToken(cs.lead.id, unsubscribeSecret(), now.getTime());
  const base = settings.footer.unsubscribeBaseUrl.replace(/\/+$/, "");
  const unsubscribeUrl = base
    ? `${base}/api/unsubscribe?token=${encodeURIComponent(unsubscribeToken)}`
    : "";
  const rendered = renderForSend(
    cs.subject ?? "",
    cs.body ?? "",
    { unsubscribeUrl, unsubscribeToken },
    settings.footer,
  );
  const from = settings.smtp.from || settings.smtp.user;
  const messageId = makeMessageId(from);

  const ledger = outbound
    ? await db.emailMessage.update({
        where: { id: outbound.id },
        data: {
          status: "PENDING",
          messageId,
          subject: rendered.subject,
          body: rendered.body,
          fromAddress: from,
          toAddress: cs.lead.email,
        },
      })
    : await db.emailMessage.create({
        data: {
          contactStateId: cs.id,
          direction: "OUTBOUND",
          status: "PENDING",
          messageId,
          subject: rendered.subject,
          body: rendered.body,
          fromAddress: from,
          toAddress: cs.lead.email,
        },
      });

  const send = opts.sendImpl ?? createSmtpSender(settings.smtp);
  try {
    await send({
      from,
      to: cs.lead.email,
      subject: rendered.subject,
      text: rendered.body,
      messageId,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await db.emailMessage.update({
      where: { id: ledger.id },
      data: { status: "FAILED", error: message.slice(0, 500) },
    });
    return { sent: false, error: message, emailMessageId: ledger.id, messageId };
  }

  await db.emailMessage.update({
    where: { id: ledger.id },
    data: { status: "SENT", sentAt: now, error: null },
  });

  const nextAttemptAt = new Date(now.getTime() + jitteredDelayMs(sending, rand));
  await db.contactState.update({
    where: { id: cs.id },
    data: { state: "SENT", sentAt: now, scheduledAt: nextAttemptAt },
  });
  if (cs.lead.stage === "SCORED" || cs.lead.stage === "READY") {
    await db.lead.update({ where: { id: cs.leadId }, data: { stage: "SENT" } });
  }

  return {
    sent: true,
    emailMessageId: ledger.id,
    messageId,
    nextAttemptAt,
  };
}
