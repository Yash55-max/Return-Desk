from __future__ import annotations
import json
import re
from app.config import get_ai_mode
from app.models import DamageResult, Order, ReturnRequest
from app.services.ai import generate_gemini_content
from app.services.db import get_mock_damage

_SYSTEM_PROMPT = """You are a warehouse returns quality inspector. Given product photos, the customer's written claim, and the expected parts list, return ONLY strict JSON matching:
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
- Output JSON only, no markdown fences or extra commentary."""


def _extract_json(raw: str) -> str:
    cleaned = re.sub(r"^```json\s*|\s*```$", "", raw.strip(), flags=re.IGNORECASE)
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start != -1 and end > start:
        return cleaned[start : end + 1]
    return cleaned


def _infer_key(req: ReturnRequest) -> str:
    if req.demoScenario:
        return req.demoScenario
    return "default"


async def run_damage_inspection(req: ReturnRequest, order: Order) -> DamageResult:
    mode = get_ai_mode()
    user_prompt = "\n".join(
        [
            f"Product: {order.product} ({order.category}, ${order.price})",
            f"Expected parts: {', '.join(order.expectedParts)}",
            f"Return reason: {req.reason}",
            f'Customer claim: "{req.description}"',
            "Inspect the attached return photo(s) carefully and return strict JSON.",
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

    mock = get_mock_damage(_infer_key(req))
    return DamageResult.model_validate(
        {
            **mock,
            "source": "mock_forced" if mode == "mock_forced" else "mock_fallback",
        }
    )
