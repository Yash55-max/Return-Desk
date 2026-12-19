from __future__ import annotations
from datetime import datetime, timedelta, timezone
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.agents.fraud import run_fraud_detection
from app.models import (
    DamageResult,
    EligibilityResult,
    ExtractedInvoiceData,
    FraudResult,
    InvoiceVerificationResult,
    Order,
    Recommendation,
    RecoveryOption,
    ReturnCase,
    ReturnRequest,
)
from app.services.anomaly import init_anomaly_detector, score_return_anomaly
from app.services.invoice_verifier import _parse_text_fields, detect_invoice_tampering


def _order(**over) -> Order:
    base = {
        "id": "INV-2026-1219-02",
        "customerId": "CUST-201",
        "customerName": "Maya Chen",
        "customerEmail": "maya.chen@example.com",
        "addressId": "ADDR-1",
        "deviceId": "DEV-1",
        "product": "Nothing Phone (2)",
        "category": "phones",
        "price": 12000.0,
        "currency": "INR",
        "purchaseDate": "2026-12-01",
        "deliveryDate": "2026-12-10",
        "serial": "IMEI-1234-5678",
        "warrantyMonths": 12,
        "invoiceNumber": "INV-2026-1219-02",
        "expectedParts": ["handset", "cable"],
        "totalOrdersByCustomer": 5,
        "expectedWeightGrams": 420.0,
    }
    base.update(over)
    return Order(**base)


def _req(**over) -> ReturnRequest:
    base = {
        "orderId": "INV-2026-1219-02",
        "customerId": "CUST-201",
        "reason": "damaged",
        "description": "Screen arrived damaged",
        "imageDataUrls": ["data:image/png;base64,AAAA"],
        "invoiceNumber": "INV-2026-1219-02",
    }
    base.update(over)
    return ReturnRequest(**base)


def _dmg(**over) -> DamageResult:
    base = {
        "damageType": "crack",
        "severity": 5,
        "missingParts": [],
        "descriptionMatchesImage": True,
        "detectedProduct": "Nothing Phone (2)",
        "productMatchesInvoice": True,
        "productPresentInPhoto": True,
        "boxLooksEmpty": False,
        "detectedSerial": None,
        "summary": "Cracked glass.",
        "source": "gemini",
    }
    base.update(over)
    return DamageResult(**base)


def _case(case_id: str, order: Order, reason: str = "damaged", created_at: str = "2026-12-12T10:00:00Z") -> ReturnCase:
    return ReturnCase(
        id=case_id,
        createdAt=created_at,
        request=_req(orderId=order.id, invoiceNumber=order.invoiceNumber, reason=reason),
        order=order,
        eligibility=EligibilityResult(verdict="eligible", checks=[], policyClause="Rule"),
        damage=_dmg(),
        fraud=FraudResult(riskScore=0, level="low", flags=[]),
        recommendation=Recommendation(
            action="repair",
            options=[RecoveryOption(action="repair", netValue=100.0, expectedResale=200.0, processingCost=100.0, note="n")],
            confidence=0.9,
            report="## Summary\nOk",
            reportSource="mock_fallback",
        ),
        status="auto_approved",
        imageHashes=["abcdef1234567890"],
        timings=[],
    )


class FraudGapTests(unittest.TestCase):
    def setUp(self) -> None:
        self.now = datetime(2026, 12, 19, 12, 0, tzinfo=timezone.utc)
        init_anomaly_detector()

    def _run(self, *, req=None, order=None, dmg=None, inv_res=None, cases=None, history=None, hashes=None):
        with (
            patch("app.agents.fraud.get_history", return_value=history or []),
            patch("app.agents.fraud.list_cases", return_value=cases or []),
            patch("app.agents.fraud.list_orders", return_value=[]),
        ):
            return run_fraud_detection(
                req or _req(),
                order or _order(),
                dmg or _dmg(),
                hashes or ["1234567890abcdef"],
                False,
                invoice_verification=inv_res,
                now=self.now,
            )

    def test_empty_box_vision_and_weight(self) -> None:
        res_vision = self._run(dmg=_dmg(productPresentInPhoto=False, boxLooksEmpty=True))
        codes = [f.code for f in res_vision.flags]
        self.assertIn("EMPTY_BOX_DETECTED", codes)
        self.assertGreaterEqual(res_vision.riskScore, 45)

        res_weight = self._run(req=_req(packageWeightGrams=100.0), order=_order(expectedWeightGrams=420.0))
        self.assertIn("EMPTY_BOX_DETECTED", [f.code for f in res_weight.flags])
        self.assertIn("weight", [f for f in res_weight.flags if f.code == "EMPTY_BOX_DETECTED"][0].detail)

    def test_serial_photo_mismatch(self) -> None:
        res_mismatch = self._run(dmg=_dmg(detectedSerial="IMEI-9999-0000"))
        self.assertIn("SERIAL_PHOTO_MISMATCH", [f.code for f in res_mismatch.flags])

        res_match = self._run(dmg=_dmg(detectedSerial="imei12345678"))
        self.assertNotIn("SERIAL_PHOTO_MISMATCH", [f.code for f in res_match.flags])

    def test_duplicate_same_order_claim(self) -> None:
        existing = _case("RET-1001", _order(serial="OTHER-SN"))
        res = self._run(cases=[existing])
        self.assertIn("DUPLICATE_ORDER_CLAIM", [f.code for f in res.flags])

    def test_warranty_abuse_all_three_triggers(self) -> None:
        pur_date = (self.now - timedelta(days=355)).strftime("%Y-%m-%d")
        old_cases = [
            _case("RET-W1", _order(id="ORD-W1", invoiceNumber="INV-W1", serial="SN-W1"), reason="warranty"),
            _case("RET-W2", _order(id="ORD-W2", invoiceNumber="INV-W2", serial="SN-W2"), reason="defective"),
        ]
        res = self._run(
            req=_req(reason="warranty"),
            order=_order(purchaseDate=pur_date, warrantyMonths=12),
            dmg=_dmg(damageType="crack", severity=7),
            cases=old_cases,
        )
        flag = next(f for f in res.flags if f.code == "WARRANTY_ABUSE")
        self.assertIn("prior warranty", flag.detail)
        self.assertIn("before warranty expiry", flag.detail)
        self.assertIn("physical/accidental damage", flag.detail)

    def test_invoice_tampering_checks_and_flag(self) -> None:
        ext = ExtractedInvoiceData(
            invoiceNumber="INV-2026-1219-02",
            subtotal=10000.0,
            gstAmount=1800.0,
            totalAmount=15000.0,  # should be 11800!
            purchaseDate="2026-12-15",  # after delivery 2026-12-10!
            pdfProducer="Adobe Photoshop 25.0",
            pdfCreatedAt="D:20261201100000Z",
            pdfModifiedAt="D:20261212100000Z",
        )
        tampers = detect_invoice_tampering(ext, _order(), now=self.now)
        self.assertEqual(len(tampers), 4)
        inv_res = InvoiceVerificationResult(
            verified=True,
            source="pdf_text",
            summary="Verified with tamper warnings",
            extracted=ext,
            checks=[],
            tamperFlags=tampers,
        )
        res = self._run(inv_res=inv_res)
        self.assertIn("INVOICE_TAMPERED", [f.code for f in res.flags])

    def test_short_invoice_number_regex(self) -> None:
        parsed = _parse_text_fields("INVOICE: INV-001\nSubtotal: ₹500.00\nGST (18%): ₹90.00\nTotal: ₹590.00\n")
        self.assertEqual(parsed.invoiceNumber, "INV-001")
        self.assertEqual(parsed.subtotal, 500.0)
        self.assertEqual(parsed.gstAmount, 90.0)
        self.assertEqual(parsed.totalAmount, 590.0)

    def test_isolation_forest_normal_vs_outlier(self) -> None:
        normal = score_return_anomaly(
            order_price_inr=12000.0,
            hours_since_delivery=120.0,
            prior_returns_90d=0,
            return_rate=0.10,
            damage_severity=4,
            min_image_hamming_distance=35,
            missing_parts_count=0,
            hard_mismatch_count=0,
        )
        outlier = score_return_anomaly(
            order_price_inr=1357000.0,
            hours_since_delivery=1.0,
            prior_returns_90d=8,
            return_rate=0.95,
            damage_severity=0,
            min_image_hamming_distance=0,
            missing_parts_count=4,
            hard_mismatch_count=3,
        )
        self.assertFalse(normal.isAnomaly)
        self.assertTrue(outlier.isAnomaly)
        self.assertGreater(outlier.score, normal.score)
        self.assertEqual(len(outlier.topFeatures), 3)

    def test_fraud_result_includes_explainable_anomaly(self) -> None:
        res = self._run(
            order=_order(price=1357000.0, deliveryDate="2026-12-19"),
            dmg=_dmg(productPresentInPhoto=False, boxLooksEmpty=True, detectedSerial="WRONG-SN", descriptionMatchesImage=False),
            hashes=["1234567890abcdef"],
        )
        self.assertIsNotNone(res.anomaly)
        self.assertEqual(res.anomaly.model, "IsolationForest")
        self.assertTrue(res.anomaly.isAnomaly)
        self.assertEqual(len(res.anomaly.topFeatures), 3)


if __name__ == "__main__":
    unittest.main()
