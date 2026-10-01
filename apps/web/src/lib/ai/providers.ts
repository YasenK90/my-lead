import type { ProviderName } from "@/lib/ai/pricing";

export type ChatRequest = {
  apiKey: string;
  model: string;
  prompt: string;
  system?: string;
  maxTokens: number;
};

export type ChatResult = {
  text: string;
  tokensIn: number;
  tokensOut: number;
};

export interface Provider {
  readonly name: ProviderName;
  chat(req: ChatRequest): Promise<ChatResult>;
}

export class ProviderError extends Error {
  constructor(
    public readonly provider: ProviderName,
    message: string,
  ) {
    super(`${provider}: ${message}`);
    this.name = "ProviderError";
  }
}

const TIMEOUT_MS = 60_000;

async function postJson(
  provider: ProviderName,
  url: string,
  headers: Record<string, string>,
  body: unknown,
): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    throw new ProviderError(provider, `request failed: ${reason}`);
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new ProviderError(provider, `HTTP ${res.status}: ${text.slice(0, 300)}`);
  }
  return res.json();
}

function requireKey(provider: ProviderName, apiKey: string): string {
  if (!apiKey.trim()) {
    throw new ProviderError(provider, "API key not configured (Settings -> AI provider keys)");
  }
  return apiKey;
}

function baseUrl(envVar: string, fallback: string): string {
  const raw = process.env[envVar];
  return raw && raw.trim() ? raw.trim().replace(/\/+$/, "") : fallback;
}

const openai: Provider = {
  name: "openai",
  async chat(req) {
    const body = (await postJson(
      "openai",
      `${baseUrl("OPENAI_BASE_URL", "https://api.openai.com/v1")}/chat/completions`,
      { Authorization: `Bearer ${requireKey("openai", req.apiKey)}` },
      {
        model: req.model,
        messages: [
          ...(req.system ? [{ role: "system", content: req.system }] : []),
          { role: "user", content: req.prompt },
        ],
        max_completion_tokens: req.maxTokens,
      },
    )) as {
      choices?: { message?: { content?: string } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const text = body.choices?.[0]?.message?.content;
    if (!text) {
      throw new ProviderError("openai", "response missing choices[0].message.content");
    }
    return {
      text,
      tokensIn: body.usage?.prompt_tokens ?? 0,
      tokensOut: body.usage?.completion_tokens ?? 0,
    };
  },
};

const anthropic: Provider = {
  name: "anthropic",
  async chat(req) {
    const body = (await postJson(
      "anthropic",
      `${baseUrl("ANTHROPIC_BASE_URL", "https://api.anthropic.com")}/v1/messages`,
      {
        "x-api-key": requireKey("anthropic", req.apiKey),
        "anthropic-version": "2023-06-01",
      },
      {
        model: req.model,
        max_tokens: req.maxTokens,
        ...(req.system ? { system: req.system } : {}),
        messages: [{ role: "user", content: req.prompt }],
      },
    )) as {
      content?: { type: string; text?: string }[];
      usage?: { input_tokens?: number; output_tokens?: number };
    };
    const text = body.content
      ?.filter((block) => block.type === "text")
      .map((block) => block.text ?? "")
      .join("");
    if (!text) {
      throw new ProviderError("anthropic", "response missing text content blocks");
    }
    return {
      text,
      tokensIn: body.usage?.input_tokens ?? 0,
      tokensOut: body.usage?.output_tokens ?? 0,
    };
  },
};

const google: Provider = {
  name: "google",
  async chat(req) {
    const modelPath = req.model.startsWith("models/") ? req.model : `models/${req.model}`;
    const body = (await postJson(
      "google",
      `${baseUrl("GOOGLE_BASE_URL", "https://generativelanguage.googleapis.com")}/v1beta/${modelPath}:generateContent`,
      { "x-goog-api-key": requireKey("google", req.apiKey) },
      {
        ...(req.system ? { systemInstruction: { parts: [{ text: req.system }] } } : {}),
        contents: [{ role: "user", parts: [{ text: req.prompt }] }],
        generationConfig: { maxOutputTokens: req.maxTokens },
      },
    )) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
    };
    const text = body.candidates?.[0]?.content?.parts
      ?.map((part) => part.text ?? "")
      .join("");
    if (!text) {
      throw new ProviderError("google", "response missing candidates[0].content parts");
    }
    return {
      text,
      tokensIn: body.usageMetadata?.promptTokenCount ?? 0,
      tokensOut: body.usageMetadata?.candidatesTokenCount ?? 0,
    };
  },
};

const ADAPTERS: Record<ProviderName, Provider> = {
  openai,
  anthropic,
  google,
};

export function getProvider(name: ProviderName): Provider {
  return ADAPTERS[name];
}
