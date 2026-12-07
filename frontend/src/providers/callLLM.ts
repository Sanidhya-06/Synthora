import type { ProviderId, Role } from "../contract/constants.ts";
import { AppError, type ErrorCode } from "../contract/errors.ts";

export type LLMMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

export type LLMResponse = {
  text: string;
  provider: ProviderId;
  model: string;
  tokensIn: number;
  tokensOut: number;
  traceId: string;
};

export type ProviderConfig = {
  gemini: { apiKey: string; baseUrl: string; model: string };
  groq: { apiKey: string; baseUrl: string; model: string };
  timeoutMs?: number;
  maxTokens?: number;
};

type ProviderResult = Omit<LLMResponse, "traceId">;
type JsonObject = Record<string, unknown>;
type FetchFunction = typeof fetch;
type Logger = (entry: string) => void;

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null;
}

function getChatCompletionsUrl(baseUrl: string): string {
  const normalizedBase = baseUrl.replace(/\/+$/, "");
  return normalizedBase.endsWith("/chat/completions")
    ? normalizedBase
    : `${normalizedBase}/chat/completions`;
}

function getAbortError(signal: AbortSignal): AppError {
  const reason = signal.reason;
  if (reason instanceof Error && reason.name === "TimeoutError") {
    return new AppError("TIMEOUT", "The provider request timed out.", undefined, reason);
  }
  return new AppError("CANCELLED", "The provider request was cancelled.", undefined, reason);
}

function readText(payload: unknown): string | undefined {
  if (!isObject(payload)) return undefined;

  const choices = payload.choices;
  if (Array.isArray(choices) && isObject(choices[0])) {
    const message = choices[0].message;
    if (isObject(message) && typeof message.content === "string") return message.content;
  }

  const candidates = payload.candidates;
  if (Array.isArray(candidates) && isObject(candidates[0])) {
    const content = candidates[0].content;
    if (isObject(content) && Array.isArray(content.parts)) {
      const text = content.parts
        .filter((part): part is JsonObject => isObject(part) && typeof part.text === "string")
        .map((part) => part.text)
        .join("");
      if (text) return text;
    }
  }

  return undefined;
}

function readUsage(payload: unknown): { tokensIn: number; tokensOut: number } {
  if (!isObject(payload)) return { tokensIn: 0, tokensOut: 0 };

  const usage = isObject(payload.usage) ? payload.usage : undefined;
  const metadata = isObject(payload.usageMetadata) ? payload.usageMetadata : undefined;
  const tokensIn = usage?.prompt_tokens ?? metadata?.promptTokenCount;
  const tokensOut = usage?.completion_tokens ?? metadata?.candidatesTokenCount;

  // Zero is an explicit unavailable-usage sentinel, not an estimated token count.
  return {
    tokensIn: typeof tokensIn === "number" ? tokensIn : 0,
    tokensOut: typeof tokensOut === "number" ? tokensOut : 0,
  };
}

function providerHttpError(provider: "gemini" | "groq", status: number): AppError {
  const code: ErrorCode = status === 408 || status === 504 ? "TIMEOUT" : "PROVIDER_ERROR";
  return new AppError(code, `${provider === "gemini" ? "Gemini" : "Groq"} returned HTTP ${status}.`, {
    provider,
    status,
  });
}

async function requestProvider(
  provider: "gemini" | "groq",
  config: ProviderConfig["gemini"],
  messages: LLMMessage[],
  signal: AbortSignal,
  fetcher: FetchFunction,
  maxTokens?: number,
): Promise<ProviderResult> {
  if (!config.apiKey) {
    throw new AppError("PROVIDER_ERROR", `${provider === "gemini" ? "Gemini" : "Groq"} API credentials are not configured.`, {
      provider,
    });
  }
  if (!config.model) {
    throw new AppError("PROVIDER_ERROR", `${provider === "gemini" ? "Gemini" : "Groq"} model is not configured.`, {
      provider,
    });
  }

  let response: Response;
  try {
    response = await fetcher(getChatCompletionsUrl(config.baseUrl), {
      method: "POST",
      signal,
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: config.model,
        ...(maxTokens === undefined ? {} : { max_tokens: maxTokens }),
        messages,
      }),
    });
  } catch (error) {
    if (signal.aborted) throw getAbortError(signal);
    throw new AppError("PROVIDER_ERROR", `${provider === "gemini" ? "Gemini" : "Groq"} request failed.`, {
      provider,
    }, error);
  }

  if (!response.ok) throw providerHttpError(provider, response.status);

  let payload: unknown;
  try {
    payload = await response.json() as unknown;
  } catch (error) {
    throw new AppError("PROVIDER_ERROR", `${provider === "gemini" ? "Gemini" : "Groq"} returned an invalid response.`, {
      provider,
    }, error);
  }

  const text = readText(payload);
  if (text === undefined || text.length === 0) {
    throw new AppError("PROVIDER_ERROR", `${provider === "gemini" ? "Gemini" : "Groq"} returned no generated text.`, {
      provider,
    });
  }

  return { text, provider, model: config.model, ...readUsage(payload) };
}

/**
 * Provider-layer entry point used by the server proxy. It keeps provider credentials
 * server-side and falls back to Groq for transient Gemini failures.
 */
export async function callConfiguredProviders(
  role: Role,
  messages: LLMMessage[],
  traceId: string,
  config: ProviderConfig,
  signal?: AbortSignal,
  fetcher: FetchFunction = fetch,
  logger: Logger = (entry) => console.info(entry),
): Promise<LLMResponse> {
  const timeoutSignal = AbortSignal.timeout(config.timeoutMs ?? 120_000);
  const requestSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
  const startedAt = Date.now();

  let result: ProviderResult;
  try {
    result = await requestProvider("gemini", config.gemini, messages, requestSignal, fetcher, config.maxTokens);
  } catch (error) {
    if (requestSignal.aborted) throw getAbortError(requestSignal);
    const isGeminiError = error instanceof AppError && error.details?.provider === "gemini";
    const status = isGeminiError ? error.details?.status : undefined;
    const transientUpstreamError = status === 429 || status === 503;
    const missingGeminiCredentials = status === undefined
      && !config.gemini.apiKey
      && Boolean(config.groq.apiKey);
    if (!isGeminiError || (!transientUpstreamError && !missingGeminiCredentials)) {
      throw error;
    }

    const primaryError = error;
    try {
      result = await requestProvider("groq", config.groq, messages, requestSignal, fetcher, config.maxTokens);
    } catch (fallbackError) {
      if (requestSignal.aborted) throw getAbortError(requestSignal);
      const fallback = fallbackError instanceof AppError
        ? { code: fallbackError.code, message: fallbackError.message, details: fallbackError.details }
        : { message: "Groq request failed." };
      throw new AppError("PROVIDER_ERROR", "Gemini failed and Groq fallback failed.", {
        primary: { code: primaryError.code, message: primaryError.message, details: primaryError.details },
        fallback,
      }, primaryError);
    }
  }

  const response: LLMResponse = { ...result, traceId };
  logger(JSON.stringify({
    provider: response.provider,
    model: response.model,
    role,
    tokensIn: response.tokensIn,
    tokensOut: response.tokensOut,
    latencyMs: Date.now() - startedAt,
    traceId,
  }));
  return response;
}

function createTraceId(): string {
  return globalThis.crypto.randomUUID();
}

/** Shared provider-independent interface for planner, coder, and validator. */
export async function callLLM(
  role: Role,
  messages: LLMMessage[],
  signal?: AbortSignal,
): Promise<LLMResponse> {
  const traceId = createTraceId();
  let response: Response;
  try {
    response = await fetch("/api/llm", {
      method: "POST",
      signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role, messages, traceId }),
    });
  } catch (error) {
    if (signal?.aborted) throw getAbortError(signal);
    throw new AppError("PROVIDER_ERROR", "The LLM provider service could not be reached.", undefined, error);
  }

  let payload: unknown;
  try {
    payload = await response.json() as unknown;
  } catch (error) {
    throw new AppError("PROVIDER_ERROR", "The LLM provider service returned an invalid response.", undefined, error);
  }

  if (!response.ok) {
    const errorPayload = isObject(payload) && isObject(payload.error) ? payload.error : undefined;
    const code = typeof errorPayload?.code === "string" ? errorPayload.code as ErrorCode : "PROVIDER_ERROR";
    const message = typeof errorPayload?.message === "string"
      ? errorPayload.message
      : "The LLM provider service failed.";
    const details = isObject(errorPayload?.details) ? errorPayload.details : undefined;
    throw new AppError(code, message, details);
  }

  if (!isObject(payload)
    || typeof payload.text !== "string"
    || (payload.provider !== "gemini" && payload.provider !== "groq")
    || typeof payload.model !== "string"
    || typeof payload.tokensIn !== "number"
    || typeof payload.tokensOut !== "number"
    || typeof payload.traceId !== "string") {
    throw new AppError("PROVIDER_ERROR", "The LLM provider service returned an invalid response.");
  }

  return payload as unknown as LLMResponse;
}
