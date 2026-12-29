from __future__ import annotations
import asyncio
import re
from typing import Optional
import httpx
from app.config import GEMINI_API_KEY, GEMINI_MODEL, get_ai_mode

_DATA_URL_RE = re.compile(r"^data:([^;]+);base64,(.+)$", re.DOTALL)


def parse_data_url(data_url: str) -> Optional[tuple[str, str]]:
    match = _DATA_URL_RE.match(data_url.strip())
    if not match:
        return None
    return match.group(1), match.group(2)


async def generate_gemini_content(
    *,
    system_prompt: str,
    user_prompt: str,
    media_data_urls: Optional[list[str]] = None,
    json_mode: bool = False,
    temperature: float = 0.1,
    timeout_seconds: float = 45.0,
) -> Optional[str]:
    if get_ai_mode() != "live":
        return None

    parts: list[dict] = [{"text": user_prompt}]
    for url in (media_data_urls or [])[:4]:
        parsed = parse_data_url(url)
        if parsed:
            mime_type, data = parsed
            parts.append({"inlineData": {"mimeType": mime_type, "data": data}})

    body: dict = {
        "systemInstruction": {"parts": [{"text": system_prompt}]},
        "contents": [{"role": "user", "parts": parts}],
        "generationConfig": {"temperature": temperature},
    }
    if json_mode:
        body["generationConfig"]["responseMimeType"] = "application/json"

    endpoint = f"https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_MODEL}:generateContent"
    headers = {"x-goog-api-key": GEMINI_API_KEY, "Content-Type": "application/json"}

    for attempt in range(3):
        try:
            async with httpx.AsyncClient(timeout=timeout_seconds) as client:
                res = await client.post(endpoint, headers=headers, json=body)
                if res.status_code in (429, 503) and attempt < 2:
                    retry_after = res.headers.get("Retry-After")
                    try:
                        wait_s = min(10.0, float(retry_after)) if retry_after else (2.0 if attempt == 0 else 5.0)
                    except ValueError:
                        wait_s = 2.0 if attempt == 0 else 5.0
                    await asyncio.sleep(wait_s)
                    continue
                res.raise_for_status()
                payload = res.json()
                candidates = payload.get("candidates") or []
                if not candidates:
                    return None
                out_parts = (candidates[0].get("content") or {}).get("parts") or []
                text = "".join(p.get("text", "") for p in out_parts).strip()
                return text or None
        except httpx.HTTPStatusError as exc:
            status = exc.response.status_code
            if status in (429, 503) and attempt < 2:
                await asyncio.sleep(2.0 if attempt == 0 else 5.0)
                continue
            print(f"[Gemini fallback] HTTPStatusError({status})")
            return None
        except Exception as exc:
            if attempt < 2:
                await asyncio.sleep(1.5 if attempt == 0 else 3.0)
                continue
            print(f"[Gemini fallback] {type(exc).__name__}")
            return None
    return None
