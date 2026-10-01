import { NextResponse } from "next/server";
import { z } from "zod";

import { ReviewStateError, rejectContactState } from "@/lib/review/transitions";

type Params = { params: Promise<{ id: string }> };

const rejectSchema = z.object({
  note: z.string().trim().min(1, "note is required").max(500),
});

export async function POST(request: Request, { params }: Params) {
  const { id } = await params;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const parsed = rejectSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "note required" },
      { status: 422 },
    );
  }

  try {
    const contactState = await rejectContactState(id, parsed.data.note);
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
