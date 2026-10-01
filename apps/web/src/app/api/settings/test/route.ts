import { NextResponse } from "next/server";
import nodemailer from "nodemailer";
import { ImapFlow } from "imapflow";
import { loadSettings } from "@/lib/settings";

type TestRequest = {
  kind?: unknown;
  overrides?: Record<string, unknown>;
};

type SmtpConfig = { host: string; port: number; user: string; pass: string };
type ImapConfig = { host: string; port: number; user: string; pass: string };

function readOverride(input: Record<string, unknown> | undefined, stored: SmtpConfig): SmtpConfig {
  const src = input ?? {};
  return {
    host: typeof src.host === "string" ? src.host : stored.host,
    port: typeof src.port === "number" ? src.port : stored.port,
    user: typeof src.user === "string" ? src.user : stored.user,
    pass: typeof src.pass === "string" && src.pass !== "********" ? src.pass : stored.pass,
  };
}

async function testSmtp(config: SmtpConfig) {
  if (!config.host) return { ok: false, error: "SMTP host is not configured" };
  const transport = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.port === 465,
    auth: config.user ? { user: config.user, pass: config.pass } : undefined,
    tls: { rejectUnauthorized: false },
  });
  try {
    await transport.verify();
    return { ok: true, message: "SMTP connection OK" };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "SMTP verification failed" };
  } finally {
    transport.close();
  }
}

async function testImap(config: ImapConfig) {
  if (!config.host) return { ok: false, error: "IMAP host is not configured" };
  const client = new ImapFlow({
    host: config.host,
    port: config.port,
    secure: config.port === 993,
    auth: { user: config.user, pass: config.pass },
    tls: { rejectUnauthorized: false },
    logger: false,
  });
  try {
    await client.connect();
    const folders = await client.list();
    return { ok: true, folders: folders.length, message: `${folders.length} folders` };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "IMAP connection failed" };
  } finally {
    if (client.usable) await client.logout().catch(() => undefined);
  }
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as TestRequest | null;
  const kind = body?.kind;
  if (kind !== "smtp" && kind !== "imap") {
    return NextResponse.json({ error: "kind must be smtp or imap" }, { status: 422 });
  }

  const settings = await loadSettings();

  try {
    if (kind === "smtp") {
      const result = await testSmtp(
        readOverride(body?.overrides, {
          host: settings.smtp.host,
          port: settings.smtp.port,
          user: settings.smtp.user,
          pass: settings.smtp.pass,
        }),
      );
      return Response.json(result);
    }

    const result = await testImap(
      readOverride(body?.overrides, {
        host: settings.imap.host,
        port: settings.imap.port,
        user: settings.imap.user,
        pass: settings.imap.pass,
      }),
    );
    return Response.json(result);
  } catch (err) {
    console.error(`${kind} test failed`, err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Connection test crashed" },
      { status: 500 },
    );
  }
}
