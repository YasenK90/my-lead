import { NextResponse } from "next/server";
import { z } from "zod";

import { ReviewStateError, editContactStateDraft } from "@/lib/review/transitions";

type Params = { params: Promise<{ id: string }> };

const editSchema = z.object({
  subject: z.string().trim().min(1, "subject is required").max(300),
  body: z.string().min(1, "body is required").max(10000),
});

export async function PATCH(request: Request, { params }: Params) {
  const { id } = await params;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const parsed = editSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "invalid input" },
      { status: 422 },
    );
  }

  try {
    const contactState = await editContactStateDraft(id, parsed.data.subject, parsed.data.body);
    return Response.json({ contactState });
  } catch (err) {
    if (err instanceof ReviewStateError) {
      return NextResponse.json({ error: err.message }, { status: 409 });
    }
    if (err instanceof Error && err.message.startsWith("contact state not found")) {
      return NextResponse.json({ error: "Contact state not found" }, { status: 404 });
    }
    throw err;
  }
}
