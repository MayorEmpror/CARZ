import { generateText } from "ai";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import type { z } from "zod";
import { getAppUrl } from "@/lib/urls";

const PRIMARY_VISION_MODEL =
  process.env.OPENROUTER_VISION_MODEL ??
  process.env.OPENROUTER_MODEL ??
  "openai/gpt-4.1-mini";

const FALLBACK_VISION_MODEL =
  process.env.OPENROUTER_FALLBACK_MODEL ?? "openai/gpt-4.1-nano";

const REQUEST_TIMEOUT_MS = 35_000;

export function getOpenRouterKey(): string | undefined {
  return process.env.OPENROUTER_API_KEY ?? process.env.OPENROUTER;
}

export function isValidImageInput(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 8_000_000) return false;
  if (/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function extractJsonObject(raw: string): unknown {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    throw new Error("Vision model did not return valid JSON.");
  }
  return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
}

export interface VisionJsonResult<T> {
  data: T;
  model: string;
}

/**
 * Shared OpenRouter vision helper used by both damage detection and
 * photo-based car listing autofill (one model configuration for both).
 */
export async function callVisionJson<TSchema extends z.ZodTypeAny>(params: {
  system: string;
  prompt: string;
  images: { label?: string; dataUrl: string }[];
  schema: TSchema;
  maxOutputTokens?: number;
}): Promise<VisionJsonResult<z.infer<TSchema>>> {
  const apiKey = getOpenRouterKey();
  if (!apiKey) {
    throw new Error("OpenRouter API key is not configured.");
  }

  const openrouter = createOpenRouter({ apiKey });
  const modelsToTry =
    FALLBACK_VISION_MODEL && FALLBACK_VISION_MODEL !== PRIMARY_VISION_MODEL
      ? [PRIMARY_VISION_MODEL, FALLBACK_VISION_MODEL]
      : [PRIMARY_VISION_MODEL];

  const contentParts: Array<
    { type: "text"; text: string } | { type: "image"; image: string }
  > = [{ type: "text", text: params.prompt }];

  for (const img of params.images) {
    if (img.label) {
      contentParts.push({ type: "text", text: `Image: ${img.label}` });
    }
    contentParts.push({ type: "image", image: img.dataUrl });
  }

  let lastError: unknown = null;

  for (const modelId of modelsToTry) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const result = await generateText({
        model: openrouter(modelId),
        system: params.system,
        messages: [{ role: "user", content: contentParts }],
        temperature: 0.15,
        maxOutputTokens: params.maxOutputTokens ?? 1200,
        abortSignal: controller.signal,
        headers: {
          "HTTP-Referer": getAppUrl(),
          "X-Title": "AutoLink Vision",
        },
      });

      const rawJson = extractJsonObject(result.text);
      const parsed = params.schema.safeParse(rawJson);
      if (!parsed.success) {
        throw new Error(`Invalid vision schema: ${parsed.error.message}`);
      }

      return { data: parsed.data, model: modelId };
    } catch (err) {
      lastError = err;
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("Vision model request failed.");
}
