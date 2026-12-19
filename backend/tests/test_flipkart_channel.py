from __future__ import annotations
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.channels.flipkart import (
    fetch_returns,
    get_access_token,
    get_channel_status,
    map_flipkart_return_to_order_and_request,
    push_return_decision,
    verify_webhook_signature,
)


class FlipkartChannelTests(unittest.IsolatedAsyncioTestCase):
    async def test_fixture_token_and_fetch(self) -> None:
        token, mode = await get_access_token()
        self.assertEqual(mode, "fixture")
        self.assertTrue(bool(token))

        items, fetch_mode = await fetch_returns()
        self.assertEqual(fetch_mode, "fixture")
        self.assertEqual(len(items), 3)
        marketplaces = {i["marketplace"] for i in items}
        self.assertEqual(marketplaces, {"FLIPKART", "SHOPSY"})

    def test_map_flipkart_and_shopsy_payload(self) -> None:
        items_status = get_channel_status()
        self.assertEqual(items_status["mode"], "fixture")

        shopsy_raw = {
            "returnId": "SHP-TEST-1",
            "orderId": "OD-TEST-1",
            "invoiceNumber": "SHP-INV-1",
            "marketplace": "SHOPSY",
            "reason": "EMPTY_PACKAGE",
            "customerComments": "Box had foam only, missing earbuds.",
            "productTitle": "boAt Airdopes 141",
            "category": "audio",
            "totalPrice": 1899.0,
            "orderDate": "2026-12-16",
            "deliveredDate": "2026-12-19",
            "serialNumber": "BT-001",
            "expectedWeightGrams": 240.0,
            "packageWeightGrams": 60.0,
        }
        order, req = map_flipkart_return_to_order_and_request(shopsy_raw)
        self.assertEqual(order.channel, "shopsy")
        self.assertEqual(req.channel, "shopsy")
        self.assertEqual(req.externalReturnId, "SHP-TEST-1")
        self.assertEqual(order.expectedWeightGrams, 240.0)
        self.assertEqual(req.packageWeightGrams, 60.0)
        self.assertEqual(req.reason, "damaged")

    async def test_push_back_approve_and_reject_fixture(self) -> None:
        res_ok = await push_return_decision(
            return_id="FK-RET-900101",
            channel="flipkart",
            action="approve",
            note="Verified crack",
        )
        self.assertEqual(res_ok.status, "synced")
        self.assertEqual(res_ok.endpoint, "POST /sellers/v2/returns/approve")
        self.assertEqual(res_ok.mode, "fixture")

        res_rej = await push_return_decision(
            return_id="SHP-RET-700202",
            channel="shopsy",
            action="reject",
            note="Empty box fraud",
        )
        self.assertEqual(res_rej.status, "synced")
        self.assertEqual(res_rej.endpoint, "POST /sellers/v2/returns/reject")

    def test_webhook_hmac_verification(self) -> None:
        with patch("app.channels.flipkart.FLIPKART_WEBHOOK_SECRET", ""):
            self.assertTrue(verify_webhook_signature(b"{}", None))

        with patch("app.channels.flipkart.FLIPKART_WEBHOOK_SECRET", "supersecret"):
            self.assertFalse(verify_webhook_signature(b'{"a":1}', None))
            import hashlib, hmac
            sig = hmac.new(b"supersecret", b'{"a":1}', hashlib.sha256).hexdigest()
            self.assertTrue(verify_webhook_signature(b'{"a":1}', sig))
            self.assertTrue(verify_webhook_signature(b'{"a":1}', f"sha256={sig}"))
            self.assertFalse(verify_webhook_signature(b'{"a":1}', "bad-sig"))


if __name__ == "__main__":
    unittest.main()
