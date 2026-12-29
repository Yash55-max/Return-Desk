from __future__ import annotations
import asyncio
import json
import unittest
from unittest.mock import AsyncMock, patch

from app.agents.decision import route_status
from app.agents.fraud import run_fraud_detection
from app.agents.video import run_video_inspection
from app.models import (
    DamageResult,
    EligibilityResult,
    Order,
    ReturnRequest,
    VideoAnalysisResult,
)


def _sample_order() -> Order:
    return Order(
        id="ORD-VID-1",
        customerId="CUST-900",
        customerName="Test Buyer",
        customerEmail="buyer@example.com",
        addressId="ADDR-900",
        deviceId="DEV-900",
        product="iPhone 15 Pro",
        category="phones",
        price=120000.0,
        currency="INR",
        purchaseDate="2026-12-10",
        deliveryDate="2026-12-12",
        serial="SN-REAL-12345",
        warrantyMonths=12,
        invoiceNumber="INV-VID-001",
        expectedParts=["phone", "cable"],
        totalOrdersByCustomer=4,
    )


def _clean_damage() -> DamageResult:
    return DamageResult(
        damageType="crack",
        severity=5,
        missingParts=[],
        descriptionMatchesImage=True,
        productMatchesInvoice=True,
        productPresentInPhoto=True,
        boxLooksEmpty=False,
        summary="Visible screen crack.",
        source="gemini",
    )


class VideoDetectionTests(unittest.TestCase):
    def test_video_inspection_parses_gemini_ai_and_tamper_json(self):
        fake_json = json.dumps(
            {
                "productPresent": False,
                "unboxingContinuous": False,
                "matchesClaim": False,
                "productMatchesInvoice": False,
                "damageVisible": False,
                "detectedProduct": "Empty cardboard box",
                "detectedSerial": "SN-FAKE-99999",
                "aiGeneratedSuspected": True,
                "aiGeneratedConfidence": 0.88,
                "aiArtifacts": ["warped fingers near box edge", "flickering label text"],
                "tamperingIndicators": ["jump cut at 00:04"],
                "fraudRisk": "high",
                "summary": "Video shows jump cuts, empty box, and likely AI-generated artifacts.",
            }
        )
        req = ReturnRequest(
            customerId="CUST-900",
            reason="damaged",
            description="Screen arrived cracked",
            imageDataUrls=["data:image/png;base64,iVBORw0KGgo="],
            videoDataUrls=["data:video/mp4;base64,AAAAIGZ0eXBtcDQy"],
        )
        with patch("app.agents.video.get_ai_mode", return_value="live"), patch(
            "app.agents.video.generate_gemini_content",
            new=AsyncMock(return_value=fake_json),
        ):
            res = asyncio.run(run_video_inspection(req, _sample_order()))

        self.assertIsNotNone(res)
        assert res is not None
        self.assertEqual(res.source, "gemini")
        self.assertTrue(res.aiGeneratedSuspected)
        self.assertAlmostEqual(res.aiGeneratedConfidence, 0.88)
        self.assertFalse(res.unboxingContinuous)
        self.assertEqual(res.fraudRisk, "high")

        fraud = run_fraud_detection(
            req,
            _sample_order(),
            _clean_damage(),
            [],
            False,
            video_analysis=res,
        )
        codes = {f.code for f in fraud.flags}
        self.assertIn("VIDEO_AI_GENERATED", codes)
        self.assertIn("VIDEO_TAMPERED_OR_CUT", codes)
        self.assertIn("VIDEO_CLAIM_MISMATCH", codes)
        self.assertIn("EMPTY_BOX_DETECTED", codes)
        self.assertIn("SERIAL_PHOTO_MISMATCH", codes)
        self.assertEqual(fraud.level, "high")

    def test_video_inspection_rejects_non_video_mime(self):
        req = ReturnRequest(
            customerId="CUST-900",
            reason="damaged",
            description="Screen arrived cracked",
            imageDataUrls=["data:image/png;base64,iVBORw0KGgo="],
            videoDataUrls=["data:text/plain;base64,aGVsbG8="],
        )
        res = asyncio.run(run_video_inspection(req, _sample_order()))
        self.assertIsNotNone(res)
        assert res is not None
        self.assertEqual(res.videosAnalyzed, 0)
        self.assertEqual(res.source, "mock_fallback")
        self.assertTrue(res.tamperingIndicators)

    def test_route_status_reviews_mock_fallback_video(self):
        req = ReturnRequest(
            customerId="CUST-900",
            reason="damaged",
            description="Screen arrived cracked",
            imageDataUrls=["data:image/png;base64,iVBORw0KGgo="],
        )
        elig = EligibilityResult(verdict="eligible", checks=[], policyClause="Rule 6")
        vid = VideoAnalysisResult(
            videosAnalyzed=1,
            fraudRisk="medium",
            summary="Backup check used.",
            source="mock_fallback",
        )
        fraud = run_fraud_detection(
            req,
            _sample_order(),
            _clean_damage(),
            [],
            False,
            video_analysis=vid,
        )
        status = route_status(elig, fraud, _clean_damage(), video_analysis=vid)
        self.assertEqual(status, "needs_review")


if __name__ == "__main__":
    unittest.main()
