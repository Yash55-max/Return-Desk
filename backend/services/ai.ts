import { GoogleGenAI } from "@google/genai";

export interface AiRuntimeStatus {
  mode: "live" | "mock_forced" | "mock_no_key";
  provider: "gemini";
  model: string;
  label: string;
}

export function getAiStatus(): AiRuntimeStatus {
  const model = process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";
  const forcedMock = process.env.USE_MOCK_AI?.toLowerCase() === "true";
  const hasKey = Boolean(process.env.GEMINI_API_KEY?.trim());

  if (forcedMock) {
    return {
      mode: "mock_forced",
      provider: "gemini",
      model,
      label: "Mock Fallback Active",
    };
  }
  if (!hasKey) {
    return {
      mode: "mock_no_key",
      provider: "gemini",
      model,
      label: "Gemini Fallback (No Key)",
    };
  }
  return {
    mode: "live",
    provider: "gemini",
    model,
    label: `Gemini Live · ${model}`,
  };
}

function getClient(): { ai: GoogleGenAI; model: string } | null {
  const status = getAiStatus();
  if (status.mode !== "live") return null;
  const apiKey = process.env.GEMINI_API_KEY!.trim();
  return {
    ai: new GoogleGenAI({ apiKey }),
    model: status.model,
  };
}

function parseDataUrl(dataUrl: string): { mimeType: string; data: string } | null {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) return null;
  return { mimeType: match[1], data: match[2] };
}

export async function generateVisionJson(params: {
  systemPrompt: string;
  userPrompt: string;
  imageDataUrls: string[];
}): Promise<{ text: string; source: "gemini" } | null> {
  const client = getClient();
  if (!client) return null;

  const parts: Array<
    | { text: string }
    | { inlineData: { mimeType: string; data: string } }
  > = [{ text: params.userPrompt }];

  for (const url of params.imageDataUrls.slice(0, 4)) {
    const parsed = parseDataUrl(url);
    if (parsed) {
      parts.push({ inlineData: parsed });
    }
  }

  try {
    const response = await client.ai.models.generateContent({
      model: client.model,
      contents: [{ role: "user", parts }],
      config: {
        systemInstruction: params.systemPrompt,
        responseMimeType: "application/json",
        temperature: 0.1,
      },
    });
    const text = response.text?.trim();
    if (!text) return null;
    return { text, source: "gemini" };
  } catch (err) {
    console.warn("[Gemini vision fallback]", err instanceof Error ? err.message : err);
    return null;
  }
}

export async function generateTextReport(params: {
  systemPrompt: string;
  userPrompt: string;
}): Promise<{ text: string; source: "gemini" } | null> {
  const client = getClient();
  if (!client) return null;

  try {
    const response = await client.ai.models.generateContent({
      model: client.model,
      contents: [{ role: "user", parts: [{ text: params.userPrompt }] }],
      config: {
        systemInstruction: params.systemPrompt,
        temperature: 0.2,
      },
    });
    const text = response.text?.trim();
    if (!text) return null;
    return { text, source: "gemini" };
  } catch (err) {
    console.warn("[Gemini report fallback]", err instanceof Error ? err.message : err);
    return null;
  }
}
