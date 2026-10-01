import { afterEach, describe, expect, it } from "vitest";

import { db } from "@/lib/db";
import { classifyReply } from "./classify";
import type { Provider } from "./providers";
import { InvalidAiOutputError } from "./run";
import { ClassifyOutputSchema, REPLY_LABELS } from "./schemas";

type Scripted = Provider & { calls: number };

function scriptedProvider(responses: string[]): Scripted {
  let index = 0;
  const provider: Scripted = {
    name: "openai",
    calls: 0,
    async chat() {
      const text = responses[Math.min(index, responses.length - 1)];
      index += 1;
      provider.calls += 1;
      return { text, tokensIn: 40, tokensOut: 20 };
    },
  };
  return provider;
}

const INPUT = {
  subject: "Re: Quick question",
  body: "Sure, send over a pricing deck and let's set up a call Thursday.",
  sender: "jane@example.test",
};

afterEach(async () => {
  await db.aiRun.deleteMany({ where: { task: "classify" } });
});

describe("classifyReply", () => {
  it("returns the label from a valid structured response and records a SUCCEEDED AiRun", async () => {
    const provider = scriptedProvider([
      JSON.stringify({ label: "interested", reason: "wants pricing and a call" }),
    ]);

    const label = await classifyReply(INPUT, { providerImpl: provider });

    expect(REPLY_LABELS).toContain(label);
    expect(label).toBe("interested");
    expect(provider.calls).toBe(1);

    const run = await db.aiRun.findFirst({
      where: { task: "classify" },
      orderBy: { createdAt: "desc" },
    });
    expect(run?.status).toBe("SUCCEEDED");
    expect(run?.entityType).toBe("EmailMessage");
  });

  it("retries after an invalid structured response", async () => {
    const provider = scriptedProvider([
      "this is not json at all",
      JSON.stringify({ label: "auto_reply", reason: "out of office" }),
    ]);

    const label = await classifyReply(INPUT, { providerImpl: provider });

    expect(label).toBe("auto_reply");
    expect(provider.calls).toBe(2);
  });

  it("throws InvalidAiOutputError when every attempt is invalid", async () => {
    const provider = scriptedProvider(["garbage", "still garbage"]);

    await expect(classifyReply(INPUT, { providerImpl: provider })).rejects.toBeInstanceOf(
      InvalidAiOutputError,
    );
    expect(provider.calls).toBe(2);

    const run = await db.aiRun.findFirst({
      where: { task: "classify" },
      orderBy: { createdAt: "desc" },
    });
    expect(run?.status).toBe("FAILED");
    expect(run?.error).toContain("invalid structured output");
  });

  it("rejects labels outside the enum", () => {
    const schema = ClassifyOutputSchema;
    expect(schema.safeParse({ label: "curious", reason: "x" }).success).toBe(false);
    for (const label of REPLY_LABELS) {
      expect(schema.safeParse({ label, reason: "ok" }).success).toBe(true);
    }
  });
});
