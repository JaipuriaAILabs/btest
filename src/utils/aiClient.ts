import OpenAI from "openai";

// Lazily create the client so a missing OPENAI_API_KEY fails at request time,
// not while `next build` collects page data.
let _client: OpenAI | null = null;
function getClient(): OpenAI {
  if (!_client) {
    _client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  }
  return _client;
}

const PRIMARY_MODEL = "gpt-4.1";

const FALLBACK_MODEL = "gpt-4.1-mini";

// API routes run with maxDuration = 60 (vercel.json). Budget both attempts so a
// slow primary can still leave room for the fallback inside the same invocation.
// The fallback IS the retry, so neither attempt retries internally.
const PRIMARY_TIMEOUT_MS = 25_000;
const FALLBACK_TIMEOUT_MS = 20_000;

export function extractText(resp: any): string {
  if (!resp) return "";
  if (resp.output_text) return resp.output_text;
  if (resp.output?.[0]?.content?.[0]?.text)
    return resp.output[0].content[0].text;
  if (resp.choices?.[0]?.message?.content)
    return resp.choices[0].message.content;
  return "";
}

type AIFailure = {
  model: string;
  status: number | null;
  code: string | null;
  type: string | null;
  message: string;
  ms: number;
};

/** Thrown when both models fail, carrying the real cause for the server logs. */
export class AIError extends Error {
  constructor(message: string, public readonly failures: AIFailure[]) {
    super(message);
    this.name = "AIError";
  }
}

function describe(model: string, error: any, ms: number): AIFailure {
  return {
    model,
    status: error?.status ?? null,
    code: error?.code ?? null,
    type: error?.type ?? null,
    message: error?.message ?? String(error),
    ms,
  };
}

// A fallback only helps when the failure is specific to the primary model or is
// a transient upstream problem. A bad key or a malformed payload fails the same
// way on the fallback, so fail fast instead of spending the budget twice.
function worthFallingBackTo(status: number | null): boolean {
  if (status === null) return true; // timeout or network error
  if (status === 401 || status === 403) return false; // key / permissions
  if (status === 400 || status === 422) return false; // malformed request
  return true; // 404 model unavailable, 408, 429 rate limit, 5xx upstream
}

async function callModel(
  model: string,
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  maxTokens: number,
  timeout: number
): Promise<string> {
  const response = await getClient().chat.completions.create(
    {
      model,
      messages,
      temperature: 0.7,
      max_tokens: maxTokens,
    },
    { timeout, maxRetries: 0 }
  );

  const text = extractText(response);
  // An empty completion is a failure, not a valid answer - let the caller fall
  // back rather than returning "" for a route to turn into an opaque 500.
  if (!text) {
    throw new Error(`${model} returned an empty completion`);
  }
  return text;
}

export async function runAI(
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  maxTokens: number = 1500
): Promise<string> {
  const failures: AIFailure[] = [];

  const primaryStart = Date.now();
  try {
    const text = await callModel(PRIMARY_MODEL, messages, maxTokens, PRIMARY_TIMEOUT_MS);
    console.log(`[AI] ${PRIMARY_MODEL} ok in ${Date.now() - primaryStart}ms`);
    return text;
  } catch (error: any) {
    const failure = describe(PRIMARY_MODEL, error, Date.now() - primaryStart);
    failures.push(failure);
    console.error("[AI] primary failed", failure);

    if (!worthFallingBackTo(failure.status)) {
      throw new AIError(
        `${PRIMARY_MODEL} failed with status ${failure.status} (${failure.code ?? "no code"}); not retryable on ${FALLBACK_MODEL}`,
        failures
      );
    }
  }

  const fallbackStart = Date.now();
  try {
    console.log(`[AI] falling back to ${FALLBACK_MODEL}`);
    const text = await callModel(FALLBACK_MODEL, messages, maxTokens, FALLBACK_TIMEOUT_MS);
    console.log(`[AI] ${FALLBACK_MODEL} ok in ${Date.now() - fallbackStart}ms`);
    return text;
  } catch (error: any) {
    const failure = describe(FALLBACK_MODEL, error, Date.now() - fallbackStart);
    failures.push(failure);
    console.error("[AI] fallback failed", failure);

    // Previously this threw the raw SDK error out of the catch block, so routes
    // reported "Internal server error" with no record of why either model failed.
    throw new AIError(
      `Both models failed: ${failures
        .map((f) => `${f.model} -> ${f.status ?? "no status"} ${f.message}`)
        .join(" | ")}`,
      failures
    );
  }
}


/*
import OpenAI from "openai";

const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

const PRIMARY_MODEL = "gpt-4.1-mini";

const FALLBACK_MODEL = "gpt-4.1";

export function extractText(resp: any): string {
  if (!resp) return "";
  if (resp.output_text) return resp.output_text;
  if (resp.output?.[0]?.content?.[0]?.text)
    return resp.output[0].content[0].text;
  if (resp.choices?.[0]?.message?.content)
    return resp.choices[0].message.content;
  return "";
}

export async function runAI(
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  maxTokens: number = 1500
): Promise<string> {
  try {
    const response = await client.chat.completions.create({
      model: PRIMARY_MODEL,
      // model: "gpt-4.1-mini",
      // model: "gpt-4o",
      // model: "gpt-4o-mini",
      messages,
      temperature: 0.7,
      max_tokens: maxTokens,
    });
    return extractText(response);
  } catch (error: any) {
    console.error("Primary model failed:", error?.message);
    console.log("Switching to fallback:", FALLBACK_MODEL);
    const fallback = await client.chat.completions.create({
      model: FALLBACK_MODEL,
      messages,
      temperature: 0.7,
      max_tokens: maxTokens,
    });
    return extractText(fallback);
  }
}
*/