import { NextResponse, type NextRequest } from "next/server";

import { db } from "@/lib/db";
import { verifyUnsubscribeToken } from "@/lib/email/unsubscribe";

function confirmationPage(message: string, ok: boolean): NextResponse {
  const accent = ok ? "#059669" : "#dc2626";
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Unsubscribe</title>
</head>
<body style="margin:0;font-family:ui-sans-serif,system-ui,sans-serif;background:#fafafa;display:flex;min-height:100vh;align-items:center;justify-content:center">
  <main style="background:#fff;border:1px solid #e4e4e7;border-radius:12px;padding:32px 28px;max-width:420px;box-shadow:0 1px 3px rgba(0,0,0,.06)">
    <div style="width:10px;height:10px;border-radius:50%;background:${accent};margin-bottom:16px"></div>
    <h1 style="font-size:18px;margin:0 0 8px;color:#18181b">${ok ? "You have been unsubscribed" : "Link problem"}</h1>
    <p style="font-size:14px;line-height:1.6;color:#52525b;margin:0">${message}</p>
  </main>
</body>
</html>`;
  return new NextResponse(html, {
    status: ok ? 200 : 400,
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}

export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token") ?? "";
  const secret = process.env.UNSUBSCRIBE_SECRET || process.env.AUTH_SECRET || "";
  const leadId = verifyUnsubscribeToken(token, secret);
  if (!leadId) {
    return confirmationPage(
      "This unsubscribe link is invalid or has expired. No changes were made.",
      false,
    );
  }

  const lead = await db.lead.findUnique({ where: { id: leadId } });
  if (lead?.email) {
    await db.suppression.upsert({
      where: { email: lead.email },
      update: { reason: "UNSUBSCRIBED" },
      create: { email: lead.email, reason: "UNSUBSCRIBED" },
    });
    return confirmationPage(
      `${lead.email} will not receive any further messages from us.`,
      true,
    );
  }
  return confirmationPage("This address is already opted out of further messages.", true);
}
