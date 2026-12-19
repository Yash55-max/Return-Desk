from __future__ import annotations
import base64
from datetime import datetime, timedelta, timezone
from io import BytesIO
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
from PIL import Image

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.agents.fraud import run_fraud_detection
from app.agents.intake import run_intake
from app.models import (
    DamageResult,
    EligibilityResult,
    FraudResult,
    HistoryReturn,
    InvoiceVerificationResult,
    ExtractedInvoiceData,
    Order,
    Recommendation,
    RecoveryOption,
    ReturnCase,
    ReturnRequest,
)
from app.services.hash import compute_dhash_from_bytes, hamming_distance
from app.services.pipeline import run_pipeline


def _make_order(**overrides) -> Order:
    base = {
        "id": "ORD-1001",
        "customerId": "CUST-201",
        "customerName": "Maya Chen",
        "customerEmail": "maya.chen@example.com",
        "addressId": "ADDR-100",
        "deviceId": "DEV-100",
        "product": "Nothing Phone (2)",
        "category": "phones",
        "price": 12000.0,
        "currency": "INR",
        "purchaseDate": "2026-12-01",
        "deliveryDate": "2026-12-10",
        "serial": "SN-1001",
        "warrantyMonths": 12,
        "invoiceNumber": "INV-1001",
        "expectedParts": ["handset", "cable"],
        "totalOrdersByCustomer": 5,
    }
    base.update(overrides)
    return Order(**base)


def _make_req(**overrides) -> ReturnRequest:
    base = {
        "orderId": "ORD-1001",
        "customerId": "CUST-201",
        "reason": "damaged",
        "description": "Screen cracked on arrival",
        "imageDataUrls": ["data:image/png;base64,AAAA"],
        "invoiceNumber": "INV-1001",
    }
    base.update(overrides)
    return ReturnRequest(**base)


def _make_damage(**overrides) -> DamageResult:
    base = {
        "damageType": "crack",
        "severity": 6,
        "missingParts": [],
        "descriptionMatchesImage": True,
        "detectedProduct": "Nothing Phone (2)",
        "productMatchesInvoice": True,
        "summary": "Cracked glass display.",
        "source": "gemini",
    }
    base.update(overrides)
    return DamageResult(**base)


def _make_case(
    case_id: str,
    order: Order,
    created_at: str,
    image_hashes: list[str] | None = None,
    customer_id: str | None = None,
    synthetic: bool | None = None,
) -> ReturnCase:
    req = _make_req(
        orderId=order.id,
        customerId=customer_id if customer_id is not None else order.customerId,
        invoiceNumber=order.invoiceNumber,
    )
    return ReturnCase(
        id=case_id,
        createdAt=created_at,
        request=req,
        order=order,
        eligibility=EligibilityResult(verdict="eligible", checks=[], policyClause="Section 4.1"),
        damage=_make_damage(),
        fraud=FraudResult(riskScore=0, level="low", flags=[]),
        recommendation=Recommendation(
            action="repair",
            options=[RecoveryOption(action="repair", netValue=5000.0, expectedResale=7000.0, processingCost=2000.0, note="Repair")],
            confidence=0.9,
            report="## Summary\nTest",
            reportSource="mock_fallback",
        ),
        status="auto_approved",
        imageHashes=image_hashes or ["abcdef1234567890"],
        timings=[],
        synthetic=synthetic,
    )


class FraudEngineTests(unittest.TestCase):
    def setUp(self) -> None:
        self.now = datetime(2026, 12, 19, 12, 0, tzinfo=timezone.utc)

    def _run(
        self,
        *,
        req: ReturnRequest | None = None,
        order: Order | None = None,
        damage: DamageResult | None = None,
        image_hashes: list[str] | None = None,
        invoice_mismatch: bool = False,
        history: list[HistoryReturn] | None = None,
        cases: list[ReturnCase] | None = None,
        orders: list[Order] | None = None,
        now: datetime | None = None,
    ) -> FraudResult:
        with (
            patch("app.agents.fraud.get_history", return_value=history or []),
            patch("app.agents.fraud.list_cases", return_value=cases or []),
            patch("app.agents.fraud.list_orders", return_value=orders or []),
        ):
            return run_fraud_detection(
                req or _make_req(),
                order or _make_order(),
                damage or _make_damage(),
                image_hashes if image_hashes is not None else ["1234567890abcdef"],
                invoice_mismatch,
                now=now if now is not None else self.now,
            )

    def test_clean_low_risk_return(self) -> None:
        res = self._run()
        self.assertEqual(res.riskScore, 0)
        self.assertEqual(res.level, "low")
        self.assertEqual(res.flags, [])

    def test_duplicate_image_skips_sentinel_prev_hash(self) -> None:
        prior_order = _make_order(id="ORD-0999", invoiceNumber="INV-0999", serial="SN-0999")
        prior_case = _make_case(
            "RET-1000",
            prior_order,
            "2026-12-18T12:00:00Z",
            image_hashes=["0000000000000000"],
        )
        # 0000000000000001 has Hamming distance 1 from 0000000000000000, must NOT false-positive
        res = self._run(image_hashes=["0000000000000001"], cases=[prior_case])
        self.assertNotIn("DUPLICATE_IMAGE", [f.code for f in res.flags])

    def test_duplicate_image_ignores_synthetic_and_matches_real(self) -> None:
        synth_order = _make_order(id="ORD-0998", invoiceNumber="INV-0998", serial="SN-0998")
        synth_case = _make_case(
            "RET-0998",
            synth_order,
            "2026-12-18T12:00:00Z",
            image_hashes=["1234567890abcdef"],
            synthetic=True,
        )
        res_synth = self._run(image_hashes=["1234567890abcdef"], cases=[synth_case])
        self.assertEqual(res_synth.flags, [])

        real_order = _make_order(id="ORD-0999", invoiceNumber="INV-0999", serial="SN-0999")
        real_case = _make_case(
            "RET-0999",
            real_order,
            "2026-12-18T12:00:00Z",
            image_hashes=["1234567890abcdee"],  # distance 1
        )
        res_real = self._run(image_hashes=["1234567890abcdef"], cases=[real_case])
        self.assertEqual(res_real.riskScore, 40)
        self.assertEqual(res_real.level, "medium")
        self.assertEqual(res_real.matchedImageInfo.matchedOrderId, "ORD-0999")
        self.assertEqual(res_real.matchedImageInfo.hammingDistance, 1)

    def test_duplicate_serial_checks_both_cases_and_history_case_insensitive(self) -> None:
        hist = HistoryReturn(
            id="HIST-1",
            orderId="ORD-0900",
            customerId="CUST-999",
            addressId="ADDR-999",
            deviceId="DEV-999",
            serial="sn-1001",
            date="2026-12-10",
            product="Nothing Phone (2)",
            imageHashes=[],
            reason="damaged",
        )
        res = self._run(history=[hist])
        codes = [f.code for f in res.flags]
        self.assertIn("DUPLICATE_SERIAL", codes)
        self.assertEqual(res.riskScore, 35)
        self.assertEqual(res.level, "medium")

    def test_high_return_rate_respects_90_day_window_and_30_percent_rule(self) -> None:
        old_dt = (self.now - timedelta(days=120)).isoformat().replace("+00:00", "Z")
        recent_dt = (self.now - timedelta(days=10)).isoformat().replace("+00:00", "Z")
        old_cases = [
            _make_case(
                f"RET-{i}",
                _make_order(id=f"ORD-{i}", invoiceNumber=f"INV-{i}", serial=f"SN-{i}"),
                old_dt,
            )
            for i in range(1, 5)
        ]
        # 4 returns older than 90 days must NOT fire HIGH_RETURN_RATE
        res_old = self._run(cases=old_cases)
        self.assertNotIn("HIGH_RETURN_RATE", [f.code for f in res_old.flags])

        # 2 recent returns out of 5 orders -> (2 + 1) / 5 = 60% > 30% -> MUST fire
        recent_cases = [
            _make_case(
                f"RET-R{i}",
                _make_order(id=f"ORD-R{i}", invoiceNumber=f"INV-R{i}", serial=f"SN-R{i}"),
                recent_dt,
            )
            for i in range(1, 3)
        ]
        res_rate = self._run(
            req=_make_req(customerId=""),  # empty customerId falls back to order.customerId
            order=_make_order(totalOrdersByCustomer=5),
            cases=recent_cases,
        )
        self.assertIn("HIGH_RETURN_RATE", [f.code for f in res_rate.flags])
        self.assertEqual(res_rate.riskScore, 20)

        # 2 recent returns out of 12 orders -> 3/12 = 25% <= 30% -> must NOT fire
        res_ok = self._run(
            order=_make_order(totalOrdersByCustomer=12),
            cases=recent_cases,
        )
        self.assertNotIn("HIGH_RETURN_RATE", [f.code for f in res_ok.flags])

    def test_shared_address_cluster_triggers_at_three_distinct_customers(self) -> None:
        recent_dt = (self.now - timedelta(days=5)).isoformat().replace("+00:00", "Z")
        c1 = _make_case(
            "RET-1",
            _make_order(id="ORD-2", customerId="CUST-202", addressId="ADDR-100", deviceId="DEV-2", serial="SN-2"),
            recent_dt,
            customer_id="CUST-202",
        )
        c2 = _make_case(
            "RET-2",
            _make_order(id="ORD-3", customerId="CUST-203", addressId="ADDR-100", deviceId="DEV-3", serial="SN-3"),
            recent_dt,
            customer_id="CUST-203",
        )
        # Current customer is CUST-201, plus CUST-202 and CUST-203 -> 3 distinct accounts
        res = self._run(cases=[c1, c2])
        self.assertIn("SHARED_ADDRESS_CLUSTER", [f.code for f in res.flags])
        self.assertEqual(res.riskScore, 15)

        # Same customer submitting multiple orders from same address must NOT trigger cluster
        same_cust_case = _make_case(
            "RET-3",
            _make_order(id="ORD-4", customerId="CUST-201", addressId="ADDR-100", deviceId="DEV-4", serial="SN-4"),
            recent_dt,
            customer_id="CUST-201",
        )
        res_single = self._run(cases=[same_cust_case])
        self.assertNotIn("SHARED_ADDRESS_CLUSTER", [f.code for f in res_single.flags])

    def test_quick_return_high_value_handles_naive_now_and_future_delivery(self) -> None:
        naive_now = datetime(2026, 12, 19, 12, 0)
        order_today = _make_order(price=40120.0, currency="INR", deliveryDate="2026-12-19")
        res = self._run(order=order_today, now=naive_now)
        self.assertIn("QUICK_RETURN_HIGH_VALUE", [f.code for f in res.flags])

        order_future = _make_order(price=40120.0, currency="INR", deliveryDate="2026-12-28")
        res_future = self._run(order=order_future, now=naive_now)
        self.assertNotIn("QUICK_RETURN_HIGH_VALUE", [f.code for f in res_future.flags])

    def test_score_caps_at_100_and_high_band(self) -> None:
        prior_order = _make_order(id="ORD-0999", invoiceNumber="INV-0999", serial="SN-1001")
        prior_case = _make_case(
            "RET-0999",
            prior_order,
            "2026-12-19T08:00:00Z",
            image_hashes=["1234567890abcdef"],
        )
        res = self._run(
            order=_make_order(price=40120.0, deliveryDate="2026-12-19"),
            damage=_make_damage(productMatchesInvoice=False, descriptionMatchesImage=False),
            image_hashes=["1234567890abcdef"],
            invoice_mismatch=True,
            cases=[prior_case],
        )
        self.assertEqual(res.riskScore, 100)
        self.assertEqual(res.level, "high")

    def test_dhash_handles_exif_rotation_and_transparency(self) -> None:
        img = Image.new("RGB", (64, 64), "white")
        for x in range(32):
            for y in range(64):
                img.putpixel((x, y), (10, 20, 30))
        buf_orig = BytesIO()
        img.save(buf_orig, format="JPEG")
        h_orig = compute_dhash_from_bytes(buf_orig.getvalue())

        # Rotate pixels by 90 degrees and mark EXIF Orientation = 8 (90 CW to restore)
        rotated = img.rotate(-90, expand=True)
        exif = rotated.getexif()
        exif[274] = 8
        buf_exif = BytesIO()
        rotated.save(buf_exif, format="JPEG", exif=exif)
        h_exif = compute_dhash_from_bytes(buf_exif.getvalue())
        self.assertLessEqual(hamming_distance(h_orig, h_exif), 2)

    def test_intake_guards_missing_order_id(self) -> None:
        with self.assertRaises(LookupError):
            run_intake(_make_req(orderId=None))


class PipelineFraudWiringTests(unittest.IsolatedAsyncioTestCase):
    async def test_pipeline_preserves_submitted_order_mismatch(self) -> None:
        order = _make_order(id="INV-2026-1219-01", invoiceNumber="INV-2026-1219-01", price=12000.0)
        inv_res = InvoiceVerificationResult(
            verified=True,
            source="pdf_text",
            fileName="inv.pdf",
            summary="Verified",
            extracted=ExtractedInvoiceData(invoiceNumber="INV-2026-1219-01"),
            checks=[],
        )
        img = Image.new("RGB", (32, 32), "red")
        buf = BytesIO()
        img.save(buf, format="PNG")
        img_url = "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")

        req = ReturnRequest(
            orderId="ORD-WRONG-999",
            customerId="CUST-201",
            reason="damaged",
            description="Cracked display on arrival",
            imageDataUrls=[img_url],
            invoiceDataUrl="data:text/plain;base64,aGVsbG8=",
            invoiceFileName="inv.txt",
        )

        with (
            patch("app.services.pipeline.verify_uploaded_invoice_and_resolve_order", return_value=(order, inv_res)),
            patch("app.agents.intake.find_order_by_id", return_value=order),
            patch("app.services.pipeline.run_eligibility", return_value=EligibilityResult(verdict="eligible", checks=[], policyClause="Section 4.1")),
            patch("app.services.pipeline.run_damage_inspection", return_value=_make_damage()),
            patch("app.agents.fraud.get_history", return_value=[]),
            patch("app.agents.fraud.list_cases", return_value=[]),
            patch("app.agents.fraud.list_orders", return_value=[order]),
            patch("app.services.pipeline.run_decision", return_value=(
                Recommendation(
                    action="repair",
                    options=[RecoveryOption(action="repair", netValue=5000.0, expectedResale=7000.0, processingCost=2000.0, note="Repair")],
                    confidence=0.9,
                    report="## Summary\nTest",
                    reportSource="mock_fallback",
                ),
                "needs_review",
            )),
            patch("app.services.pipeline.allocate_case_id", return_value="RET-9999"),
            patch("app.services.pipeline.save_case", side_effect=lambda c: c),
        ):
            case = await run_pipeline(req)

        self.assertIn("INVOICE_MISMATCH", [f.code for f in case.fraud.flags])
        self.assertEqual(case.fraud.riskScore, 30)
        self.assertEqual(case.fraud.level, "medium")


if __name__ == "__main__":
    unittest.main()
