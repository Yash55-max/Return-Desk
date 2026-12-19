import { z } from "zod";
import { generateVisionJson, getAiStatus } from "@backend/services/ai";
import { getMockDamage } from "@backend/services/db";
import type { DamageResult, Order, ReturnRequest } from "@backend/types";

const damageJsonSchema = z.object({
  damageType: z.enum(["none", "crack", "dent", "scratch", "water", "burn", "other"]),
  severity: z.number().min(0).max(10),
  missingParts: z.array(z.string()),
  descriptionMatchesImage: z.boolean(),
  summary: z.string().min(4).max(240),
});

const SYSTEM_PROMPT = `You are a warehouse returns quality inspector. Given product photos, the customer's written claim, and the expected parts list, return ONLY strict JSON matching:
{
  "damageType": "none" | "crack" | "dent" | "scratch" | "water" | "burn" | "other",
  "severity": number (0 to 10 integer),
  "missingParts": string[],
  "descriptionMatchesImage": boolean,
  "summary": string (max 25 words)
}
Rules:
- Be conservative: do not invent damage you cannot clearly see in the photo.
- Set descriptionMatchesImage=false when the customer claims damage (e.g. shattered, cracked, burned, water-damaged) that the photo does not show.
- Output JSON only, no markdown fences or extra commentary.`;

function extractJsonObject(raw: string): string {
  const cleaned = raw.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start !== -1 && end !== -1 && end > start) {
    return cleaned.slice(start, end + 1);
  }
  return cleaned;
}

function inferScenarioKey(req: ReturnRequest): "A" | "B" | "C" | "D" | "E" | "F" | "G" | "H" | "I" | "J" | "default" {
  if (req.demoScenario) return req.demoScenario;
  if (req.orderId === "ORD-1041") return "A";
  if (req.orderId === "ORD-1042") return "B";
  if (req.orderId === "ORD-1043") return "C";
  if (req.orderId === "ORD-1044") return "D";
  if (req.orderId === "ORD-1045") return "E";
  return "default";
}

export async function runDamageInspection(
  req: ReturnRequest,
  order: Order
): Promise<DamageResult> {
  const aiStatus = getAiStatus();
  const userPrompt = [
    `Product: ${order.product} (${order.category}, $${order.price})`,
    `Expected parts: ${order.expectedParts.join(", ")}`,
    `Return reason: ${req.reason}`,
    `Customer claim: "${req.description}"`,
    `Inspect the attached return photo(s) carefully and return strict JSON.`,
  ].join("\n");

  if (aiStatus.mode === "live") {
    // Attempt up to 2 times (retry once on JSON parse failure)
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await generateVisionJson({
        systemPrompt: SYSTEM_PROMPT,
        userPrompt,
        imageDataUrls: req.imageDataUrls,
      });
      if (!res) break;
      try {
        const parsed = damageJsonSchema.parse(JSON.parse(extractJsonObject(res.text)));
        return {
          ...parsed,
          severity: Math.round(parsed.severity),
          source: "gemini",
        };
      } catch (err) {
        console.warn(`[Damage parse attempt ${attempt + 1}]`, err);
      }
    }
  }

  const key = inferScenarioKey(req);
  const mock = getMockDamage(key);
  return {
    ...mock,
    source: aiStatus.mode === "mock_forced" ? "mock_forced" : "mock_fallback",
  };
}
