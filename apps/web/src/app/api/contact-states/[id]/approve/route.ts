import { NextResponse } from "next/server";

import { ReviewStateError, approveContactState } from "@/lib/review/transitions";

type Params = { params: Promise<{ id: string }> };

export async function POST(_req: Request, { params }: Params) {
  const { id } = await params;
  try {
    const contactState = await approveContactState(id);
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
