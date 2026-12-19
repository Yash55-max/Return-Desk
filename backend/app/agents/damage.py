from __future__ import annotations
import json
import re
from app.config import get_ai_mode
from app.models import DamageResult, Order, ReturnRequest
from app.services.ai import generate_gemini_content
from app.services.db import get_mock_damage

_SYSTEM_PROMPT = """You are a warehouse returns quality inspector. Given product photos, the invoice product name, the customer's written claim, and expected parts, return ONLY strict JSON:
{
  "damageType": "none" | "crack" | "dent" | "scratch" | "water" | "burn" | "other",
  "severity": number (0 to 10 integer),
  "missingParts": string[],
  "descriptionMatchesImage": boolean,
  "detectedProduct": string,
  "productMatchesInvoice": boolean,
  "productPresentInPhoto": boolean,
  "boxLooksEmpty": boolean,
  "detectedSerial": string | null,
  "summary": string (max 25 words)
}
Rules:
- Be conservative: do not invent damage you cannot clearly see in the photo.
- Set descriptionMatchesImage=false when the customer claims damage (e.g. shattered, cracked, broken) that the photo does not show.
- Set productMatchesInvoice=false when the photo clearly shows a different product type or brand than the invoice product (e.g. a phone photo for a watch invoice, or an Honor phone for a Rolex invoice). Close models of the same brand/family count as true.
- Set productPresentInPhoto=false and boxLooksEmpty=true when the photo shows only an empty box, packaging foam/filler, a closed sealed box with no item visible, or a decoy object (brick/soap/paper).
- Set detectedSerial to the exact Serial No. or IMEI ONLY when clearly legible on a sticker, device label, or screen; otherwise null.
- Output JSON only, no markdown fences or extra commentary."""


def _extract_json(raw: str) -> str:
    cleaned = re.sub(r"^```json\s*|\s*```$", "", raw.strip(), flags=re.IGNORECASE)
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start != -1 and end > start:
        return cleaned[start : end + 1]
    return cleaned


async def run_damage_inspection(req: ReturnRequest, order: Order) -> DamageResult:
    mode = get_ai_mode()
    user_prompt = "\n".join(
        [
            f"Invoice product: {order.product} (category: {order.category})",
            f"Expected parts: {', '.join(order.expectedParts)}",
            f"Return reason: {req.reason}",
            f'Customer claim: "{req.description}"',
            "Inspect the attached product photo(s) against both the invoice product and the customer claim.",
        ]
    )

    if mode == "live":
        for _ in range(2):
            raw = await generate_gemini_content(
                system_prompt=_SYSTEM_PROMPT,
                user_prompt=user_prompt,
                media_data_urls=req.imageDataUrls,
                json_mode=True,
                temperature=0.1,
            )
            if not raw:
                break
            try:
                parsed = json.loads(_extract_json(raw))
                parsed["severity"] = int(round(float(parsed.get("severity", 0))))
                return DamageResult.model_validate({**parsed, "source": "gemini"})
            except Exception as exc:
                print(f"[Damage parse retry] {exc}")

    mock = get_mock_damage(req.demoScenario or "default")
    return DamageResult.model_validate(
        {
            "productMatchesInvoice": True,
            "productPresentInPhoto": True,
            "boxLooksEmpty": False,
            "detectedSerial": None,
            **mock,
            "source": "mock_forced" if mode == "mock_forced" else "mock_fallback",
        }
    )
