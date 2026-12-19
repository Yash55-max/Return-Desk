from __future__ import annotations
import base64
from datetime import datetime, timezone
import hashlib
import hmac
import json
import mimetypes
from pathlib import Path
from typing import Any, Literal, Optional
import httpx
from app.config import (
    DATA_DIR,
    FLIPKART_APP_ID,
    FLIPKART_APP_SECRET,
    FLIPKART_BASE_URL,
    FLIPKART_WEBHOOK_SECRET,
    ROOT_DIR,
    get_channel_mode,
)
from app.models import (
    ChannelSource,
    ChannelSyncInfo,
    Order,
    ReturnReason,
    ReturnRequest,
)

# 1x1 transparent PNG fallback when a live marketplace event includes no photo yet
_FALLBACK_PNG_DATA_URL = (
    "data:image/png;base64,"
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII="
)

_REASON_MAP: dict[str, ReturnReason] = {
    "DAMAGED_PRODUCT": "damaged",
    "DAMAGED": "damaged",
    "EMPTY_PACKAGE": "damaged",
    "MISSING_ITEM": "wrong_item",
    "WRONG_ITEM": "wrong_item",
    "WRONG_PRODUCT": "wrong_item",
    "DEFECTIVE_PRODUCT": "defective",
    "DEFECTIVE": "defective",
    "QUALITY_ISSUE": "defective",
    "WARRANTY": "warranty",
    "WARRANTY_CLAIM": "warranty",
    "CHANGED_MIND": "changed_mind",
    "NOT_NEEDED": "changed_mind",
    "REMORSE": "changed_mind",
}

_CATEGORY_SET = {"phones", "watches", "audio", "tablets", "hygiene", "accessories"}


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _file_to_data_url(rel_path: Optional[str]) -> Optional[str]:
    if not rel_path:
        return None
    full = (ROOT_DIR / rel_path).resolve()
    try:
        full.relative_to(ROOT_DIR.resolve())
    except ValueError:
        return None
    if not full.exists() or not full.is_file():
        return None
    mime, _ = mimetypes.guess_type(str(full))
    mime = mime or "image/png"
    b64 = base64.b64encode(full.read_bytes()).decode("ascii")
    return f"data:{mime};base64,{b64}"


def get_channel_status() -> dict[str, Any]:
    mode = get_channel_mode()
    return {
        "mode": mode,
        "provider": "flipkart_seller_api",
        "channels": ["flipkart", "shopsy", "own_store"],
        "credentialsConfigured": bool(FLIPKART_APP_ID and FLIPKART_APP_SECRET),
        "webhookSecretConfigured": bool(FLIPKART_WEBHOOK_SECRET),
        "baseUrl": FLIPKART_BASE_URL,
        "note": (
            "Live Flipkart Marketplace Seller API (includes Shopsy sellers)."
            if mode == "live"
            else "Fixture mode active (CHANNEL_MODE=fixture) — using realistic Flipkart/Shopsy return payloads."
        ),
    }


def verify_webhook_signature(raw_body: bytes, signature: Optional[str]) -> bool:
    if not FLIPKART_WEBHOOK_SECRET:
        return True
    if not signature:
        return False
    digest = hmac.new(
        FLIPKART_WEBHOOK_SECRET.encode("utf-8"),
        raw_body,
        hashlib.sha256,
    ).hexdigest()
    cleaned = signature.strip().removeprefix("sha256=")
    return hmac.compare_digest(digest.lower(), cleaned.lower())


async def get_access_token() -> tuple[str, Literal["fixture", "live"]]:
    """Obtain an OAuth2 access token from Flipkart Seller API (or fixture token)."""
    mode = get_channel_mode()
    if mode == "fixture":
        return "fixture-flipkart-oauth-token", "fixture"

    token_url = f"{FLIPKART_BASE_URL}/oauth-service/oauth/token"
    async with httpx.AsyncClient(timeout=20.0) as client:
        res = await client.get(
            token_url,
            params={"grant_type": "client_credentials", "scope": "Seller_Api"},
            auth=(FLIPKART_APP_ID, FLIPKART_APP_SECRET),
        )
        res.raise_for_status()
        payload = res.json()
        token = str(payload.get("access_token") or "").strip()
        if not token:
            raise RuntimeError("Flipkart OAuth token response did not include access_token.")
        return token, "live"


def load_fixture_returns() -> list[dict[str, Any]]:
    fixture_path = DATA_DIR / "flipkart_fixtures.json"
    if not fixture_path.exists():
        return []
    raw = json.loads(fixture_path.read_text())
    items = raw.get("returnItems") or raw.get("returns") or []
    return [dict(item) for item in items]


async def fetch_returns(since: Optional[str] = None) -> tuple[list[dict[str, Any]], Literal["fixture", "live"]]:
    """Fetch return items from Flipkart Marketplace Seller API (covers Flipkart & Shopsy)."""
    token, mode = await get_access_token()
    if mode == "fixture":
        return load_fixture_returns(), "fixture"

    url = f"{FLIPKART_BASE_URL}/sellers/v2/returns"
    params: dict[str, Any] = {}
    if since:
        params["modifiedAfter"] = since
    headers = {"Authorization": f"Bearer {token}", "Accept": "application/json"}
    async with httpx.AsyncClient(timeout=30.0) as client:
        res = await client.get(url, headers=headers, params=params)
        res.raise_for_status()
        payload = res.json()
        items = payload.get("returnItems") or payload.get("returns") or []
        return [dict(item) for item in items], "live"


def _resolve_channel(item: dict[str, Any]) -> ChannelSource:
    marketplace = str(item.get("marketplace") or item.get("channel") or "FLIPKART").strip().upper()
    if marketplace == "SHOPSY":
        return "shopsy"
    if marketplace in ("OWN_STORE", "DIRECT", "WEB"):
        return "own_store"
    return "flipkart"


def map_flipkart_return_to_order_and_request(item: dict[str, Any]) -> tuple[Order, ReturnRequest]:
    """Map a Flipkart / Shopsy Seller API return item into ReturnDesk Order & ReturnRequest."""
    channel = _resolve_channel(item)
    return_id = str(item.get("returnId") or item.get("id") or "").strip()
    order_id = str(item.get("orderId") or item.get("orderItemId") or return_id).strip()
    invoice_number = str(item.get("invoiceNumber") or f"FK-{order_id[-8:]}").strip()

    raw_reason = str(item.get("reason") or "DAMAGED_PRODUCT").strip().upper()
    reason: ReturnReason = _REASON_MAP.get(raw_reason, "damaged")

    sub_reason = str(item.get("subReason") or "").strip()
    comments = str(item.get("customerComments") or item.get("description") or "").strip()
    description = comments or (f"{raw_reason.replace('_', ' ').title()} ({sub_reason})" if sub_reason else raw_reason.replace("_", " ").title())
    if len(description) < 5:
        description = f"Marketplace return request: {description}"

    raw_cat = str(item.get("category") or "phones").strip().lower()
    category = raw_cat if raw_cat in _CATEGORY_SET else "phones"

    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    order_date = str(item.get("orderDate") or today)[:10]
    delivered_date = str(item.get("deliveredDate") or order_date)[:10]

    image_urls: list[str] = []
    if isinstance(item.get("imageDataUrls"), list):
        image_urls.extend(str(u) for u in item["imageDataUrls"] if u)
    if not image_urls and item.get("imagePath"):
        loaded = _file_to_data_url(str(item["imagePath"]))
        if loaded:
            image_urls.append(loaded)
    if not image_urls:
        image_urls.append(_FALLBACK_PNG_DATA_URL)

    order = Order(
        id=order_id,
        customerId=str(item.get("buyerId") or "CUST-201").strip(),
        customerName=str(item.get("buyerName") or f"{channel.title()} Buyer").strip(),
        customerEmail=str(item.get("buyerEmail") or "buyer@marketplace.local").strip(),
        addressId=str(item.get("shippingAddressId") or f"ADDR-{channel.upper()}").strip(),
        deviceId=str(item.get("deviceFingerprint") or f"DEV-{return_id}").strip(),
        product=str(item.get("productTitle") or item.get("sku") or order_id).strip(),
        category=category,  # type: ignore[arg-type]
        price=float(item.get("totalPrice") or item.get("price") or 0.0),
        currency=str(item.get("currency") or "INR").strip().upper(),
        purchaseDate=order_date,
        deliveryDate=delivered_date,
        serial=str(item.get("serialNumber") or item.get("imei") or "").strip(),
        warrantyMonths=int(item.get("warrantyMonths") or 12),
        invoiceNumber=invoice_number,
        expectedParts=list(item.get("expectedParts") or ["item", "original box"]),
        totalOrdersByCustomer=max(1, int(item.get("totalOrdersByCustomer") or 1)),
        expectedWeightGrams=float(item["expectedWeightGrams"]) if item.get("expectedWeightGrams") is not None else None,
        channel=channel,
    )

    demo_scenario = item.get("demoScenario")
    valid_scenarios = {"A", "B", "C", "D", "E", "F", "G", "H", "I", "J"}
    req = ReturnRequest(
        orderId=order.id,
        customerId=order.customerId,
        reason=reason,
        description=description[:1500],
        imageDataUrls=image_urls[:5],
        invoiceNumber=order.invoiceNumber,
        packageWeightGrams=float(item["packageWeightGrams"]) if item.get("packageWeightGrams") is not None else None,
        channel=channel,
        externalReturnId=return_id or None,
        demoScenario=demo_scenario if demo_scenario in valid_scenarios else None,
    )
    return order, req


async def push_return_decision(
    *,
    return_id: str,
    channel: ChannelSource,
    action: Literal["approve", "reject", "complete"],
    note: Optional[str] = None,
) -> ChannelSyncInfo:
    """Push Approve / Reject / Complete decision back to Flipkart Seller API (or fixture ack)."""
    endpoint_map = {
        "approve": "/sellers/v2/returns/approve",
        "reject": "/sellers/v2/returns/reject",
        "complete": "/sellers/v2/returns/complete",
    }
    rel_endpoint = endpoint_map[action]
    now_iso = _now_iso()

    if channel == "own_store":
        return ChannelSyncInfo(
            channel=channel,
            externalReturnId=return_id,
            mode="fixture",
            lastAction=action,
            status="synced",
            detail="Own store case updated locally.",
            syncedAt=now_iso,
        )

    token, mode = await get_access_token()
    if mode == "fixture":
        return ChannelSyncInfo(
            channel=channel,
            externalReturnId=return_id,
            mode="fixture",
            lastAction=action,
            status="synced",
            endpoint=f"POST {rel_endpoint}",
            detail=(
                f"Fixture push-back acknowledged for {channel.title()} return {return_id} "
                f"({action})."
                + (f" Note: {note}" if note else "")
            ),
            syncedAt=now_iso,
        )

    body: dict[str, Any] = {
        "returns": [
            {
                "returnId": return_id,
                "comments": note or f"Processed via ReturnDesk ({action})",
            }
        ]
    }
    url = f"{FLIPKART_BASE_URL}{rel_endpoint}"
    headers = {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}
    try:
        async with httpx.AsyncClient(timeout=20.0) as client:
            res = await client.post(url, headers=headers, json=body)
            res.raise_for_status()
        return ChannelSyncInfo(
            channel=channel,
            externalReturnId=return_id,
            mode="live",
            lastAction=action,
            status="synced",
            endpoint=f"POST {rel_endpoint}",
            detail=f"Synced {action} to {channel.title()} Seller API ({res.status_code}).",
            syncedAt=now_iso,
        )
    except Exception as exc:
        return ChannelSyncInfo(
            channel=channel,
            externalReturnId=return_id,
            mode="live",
            lastAction=action,
            status="failed",
            endpoint=f"POST {rel_endpoint}",
            detail=f"Push-back failed ({type(exc).__name__}): {exc}",
            syncedAt=now_iso,
        )
