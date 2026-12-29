from __future__ import annotations
import json
import re
from typing import Optional
from app.config import get_ai_mode
from app.models import Order, ReturnRequest, VideoAnalysisResult
from app.services.ai import generate_gemini_content, parse_data_url

MAX_VIDEO_BASE64_BYTES = 28 * 1024 * 1024  # ~20 MB raw video per clip
_ALLOWED_VIDEO_MIMES = {
    "video/mp4",
    "video/webm",
    "video/quicktime",
    "video/ogg",
    "video/x-matroska",
    "video/3gpp",
    "video/mpeg",
}

_SYSTEM_PROMPT = """You are a senior e-commerce return fraud and AI-generated video forensics inspector.
Analyze the attached customer return / unboxing video proof against the invoice product and the customer's written claim.
Return ONLY strict JSON matching this schema:
{
  "productPresent": boolean,
  "unboxingContinuous": boolean,
  "matchesClaim": boolean,
  "productMatchesInvoice": boolean,
  "damageVisible": boolean,
  "detectedProduct": string | null,
  "detectedSerial": string | null,
  "aiGeneratedSuspected": boolean,
  "aiGeneratedConfidence": number (0.0 to 1.0),
  "aiArtifacts": string[],
  "tamperingIndicators": string[],
  "fraudRisk": "low" | "medium" | "high",
  "summary": string (max 35 words, plain simple English)
}

Forensic rules:
- Check for AI-generated / synthetic / deepfake video hallmarks: unnatural warping or morphing of hands/fingers/objects/box edges, garbled or shifting text/logos/serial numbers, impossible lighting or shadows, overly smooth plastic textures, flickering geometry, or physics glitches. Set aiGeneratedSuspected=true if credible synthetic cues appear, and list them clearly in aiArtifacts.
- Check for editing/tampering fraud: sudden jump cuts, splices, speed ramps, frozen/looped frames, pre-opened/resealed shipping tape, recording of another screen, or hands switching an item off-camera. Set unboxingContinuous=false and describe each cue in tamperingIndicators.
- Set productPresent=false if the box is empty, filled only with filler/paper/decoy objects, or the product is never shown clearly.
- Set productMatchesInvoice=false if the item shown is clearly a different brand/model/product category than the invoice product.
- Set matchesClaim=false if the video contradicts the customer's written damage/defect claim (for example, claims shattered screen but device looks undamaged).
- Set detectedSerial ONLY if a serial number or IMEI is clearly legible in the video; otherwise null.
- Set fraudRisk to "high" when AI generation, tampering/cuts, empty box, or product swap is detected; "medium" when minor concerns exist or video is too unclear to confirm; "low" when it looks genuine, continuous, and matches the claim.
- Be conservative and factual. Do not invent artifacts that are not visible.
- Output JSON only, no markdown fences or extra commentary."""


def _extract_json(raw: str) -> str:
    cleaned = re.sub(r"^```json\s*|\s*```$", "", raw.strip(), flags=re.IGNORECASE)
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start != -1 and end > start:
        return cleaned[start : end + 1]
    return cleaned


def _filter_valid_videos(video_data_urls: list[str]) -> tuple[list[str], list[str]]:
    valid: list[str] = []
    skipped: list[str] = []
    for idx, url in enumerate(video_data_urls[:2], start=1):
        parsed = parse_data_url(url)
        if not parsed:
            skipped.append(f"video #{idx} has invalid data URL format")
            continue
        mime_type, b64_data = parsed
        mime_norm = mime_type.strip().lower()
        if mime_norm not in _ALLOWED_VIDEO_MIMES and not mime_norm.startswith("video/"):
            skipped.append(f"video #{idx} has unsupported type ({mime_norm})")
            continue
        if len(b64_data) > MAX_VIDEO_BASE64_BYTES:
            skipped.append(f"video #{idx} exceeds 20 MB upload limit")
            continue
        valid.append(url)
    return valid, skipped


async def run_video_inspection(
    req: ReturnRequest,
    order: Order,
) -> Optional[VideoAnalysisResult]:
    videos = req.videoDataUrls or []
    if not videos:
        return None

    valid_videos, skipped_notes = _filter_valid_videos(videos)
    if not valid_videos:
        return VideoAnalysisResult(
            videosAnalyzed=0,
            productPresent=True,
            unboxingContinuous=True,
            matchesClaim=True,
            productMatchesInvoice=True,
            damageVisible=False,
            aiGeneratedSuspected=False,
            aiGeneratedConfidence=0.0,
            aiArtifacts=[],
            tamperingIndicators=skipped_notes,
            fraudRisk="medium",
            summary="Uploaded video could not be read for AI checking. Please review manually.",
            source="mock_fallback",
        )

    mode = get_ai_mode()
    user_prompt = "\n".join(
        [
            f"Invoice product: {order.product} (category: {order.category})",
            f"Order ID: {order.id} | Expected serial/IMEI: {order.serial or 'N/A'}",
            f"Return reason: {req.reason}",
            f'Customer claim: "{req.description}"',
            "Inspect the attached video proof carefully for fraud, cuts/tampering, empty box, product mismatch, claim mismatch, and AI-generated video artifacts.",
        ]
    )

    if mode == "live":
        for _ in range(2):
            raw = await generate_gemini_content(
                system_prompt=_SYSTEM_PROMPT,
                user_prompt=user_prompt,
                media_data_urls=valid_videos,
                json_mode=True,
                temperature=0.1,
                timeout_seconds=90.0,
            )
            if not raw:
                break
            try:
                parsed = json.loads(_extract_json(raw))
                conf_raw = float(parsed.get("aiGeneratedConfidence", 0.0) or 0.0)
                if conf_raw > 1.0:
                    conf_raw = conf_raw / 100.0
                conf_clamped = max(0.0, min(1.0, round(conf_raw, 2)))
                ai_artifacts = [str(x) for x in (parsed.get("aiArtifacts") or []) if str(x).strip()][:6]
                tamper_indicators = [str(x) for x in (parsed.get("tamperingIndicators") or []) if str(x).strip()][:6]
                tamper_indicators.extend(skipped_notes)
                return VideoAnalysisResult.model_validate(
                    {
                        "videosAnalyzed": len(valid_videos),
                        "productPresent": bool(parsed.get("productPresent", True)),
                        "unboxingContinuous": bool(parsed.get("unboxingContinuous", True)),
                        "matchesClaim": bool(parsed.get("matchesClaim", True)),
                        "productMatchesInvoice": bool(parsed.get("productMatchesInvoice", True)),
                        "damageVisible": bool(parsed.get("damageVisible", False)),
                        "detectedProduct": parsed.get("detectedProduct"),
                        "detectedSerial": parsed.get("detectedSerial"),
                        "aiGeneratedSuspected": bool(parsed.get("aiGeneratedSuspected", False)),
                        "aiGeneratedConfidence": conf_clamped,
                        "aiArtifacts": ai_artifacts,
                        "tamperingIndicators": tamper_indicators,
                        "fraudRisk": parsed.get("fraudRisk") if parsed.get("fraudRisk") in ("low", "medium", "high") else "medium",
                        "summary": str(parsed.get("summary") or "Video proof reviewed by Gemini AI.").strip()[:280],
                        "source": "gemini",
                    }
                )
            except Exception as exc:
                print(f"[Video parse retry] {exc}")

    return VideoAnalysisResult(
        videosAnalyzed=len(valid_videos),
        productPresent=True,
        unboxingContinuous=True,
        matchesClaim=True,
        productMatchesInvoice=True,
        damageVisible=False,
        aiGeneratedSuspected=False,
        aiGeneratedConfidence=0.0,
        aiArtifacts=[],
        tamperingIndicators=skipped_notes,
        fraudRisk="medium" if mode == "live" else "low",
        summary=(
            "Backup video check used because Gemini AI did not respond. Please review the video manually."
            if mode == "live"
            else "Simulated video check completed (mock AI mode active)."
        ),
        source="mock_forced" if mode == "mock_forced" else "mock_fallback",
    )
