import OpenAI from "openai";

const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

// const PRIMARY_MODEL = "gpt-4.1";
const PRIMARY_MODEL = "gpt-4o-mini";
// const FALLBACK_MODEL = "gpt-4o-mini";
const FALLBACK_MODEL = "gpt-4o";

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

