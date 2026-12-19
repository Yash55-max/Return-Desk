from __future__ import annotations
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
    FraudResult,
    Order,
    Recommendation,
    RecoveryOption,
    ReturnCase,
    ReturnRequest,
)
from app.services.auth import DEMO_ACCOUNTS


class CrossAccountAndAdminTests(unittest.TestCase):
    def test_super_admin_account_seeded(self) -> None:
        admins = [a for a in DEMO_ACCOUNTS if a.get("isSuperAdmin")]
        self.assertEqual(len(admins), 1)
        self.assertEqual(admins[0]["email"], "admin@returndesk.local")
        self.assertEqual(admins[0]["role"], "retailer")

    def test_cross_account_duplicate_image_flag(self) -> None:
        other_order = Order(
            id="ORD-OTHER",
            invoiceNumber="INV-OTHER",
            customerId="CUST-201",
            customerName="Maya Chen",
            customerEmail="maya.chen@example.com",
            addressId="ADDR-1",
            deviceId="DEV-1",
            product="Phone",
            category="phones",
            price=10000.0,
            currency="INR",
            purchaseDate="2026-12-10",
            deliveryDate="2026-12-14",
            serial="SN-1",
            warrantyMonths=12,
            expectedParts=["handset"],
            totalOrdersByCustomer=3,
        )
        existing_case = ReturnCase(
            id="RET-OLD",
            createdAt="2026-12-18T10:00:00Z",
            request=ReturnRequest(
                orderId="ORD-OTHER",
                customerId="CUST-201",
                reason="damaged",
                description="Cracked",
                imageDataUrls=["data:image/png;base64,AAAA"],
            ),
            order=other_order,
            eligibility=EligibilityResult(verdict="eligible", checks=[], policyClause="Rule"),
            damage=DamageResult(
                damageType="crack",
                severity=5,
                missingParts=[],
                descriptionMatchesImage=True,
                summary="Crack",
                source="gemini",
            ),
            fraud=FraudResult(riskScore=0, level="low", flags=[]),
            recommendation=Recommendation(
                action="repair",
                options=[RecoveryOption(action="repair", netValue=100.0, expectedResale=200.0, processingCost=100.0, note="n")],
                confidence=0.9,
                report="ok",
                reportSource="mock_forced",
            ),
            status="auto_approved",
            imageHashes=["1234567890abcdef"],
            timings=[],
        )

        new_order = other_order.model_copy(
            update={"id": "ORD-NEW", "invoiceNumber": "INV-NEW", "customerId": "CUST-202", "serial": "SN-2", "addressId": "ADDR-2", "deviceId": "DEV-2"}
        )
        new_req = ReturnRequest(
            orderId="ORD-NEW",
            customerId="CUST-202",
            reason="damaged",
            description="Cracked screen",
            imageDataUrls=["data:image/png;base64,AAAA"],
        )
        dmg = existing_case.damage

        with (
            patch("app.agents.fraud.get_history", return_value=[]),
            patch("app.agents.fraud.list_cases", return_value=[existing_case]),
            patch("app.agents.fraud.list_orders", return_value=[other_order, new_order]),
        ):
            res = run_fraud_detection(new_req, new_order, dmg, ["1234567890abcdef"], False)

        self.assertIsNotNone(res.matchedImageInfo)
        self.assertTrue(res.matchedImageInfo.crossAccount)
        self.assertEqual(res.matchedImageInfo.matchedCustomerId, "CUST-201")
        dup_flag = next(f for f in res.flags if f.code == "DUPLICATE_IMAGE")
        self.assertIn("Cross-account duplicate image", dup_flag.detail)
        self.assertIn("CUST-201", dup_flag.detail)


if __name__ == "__main__":
    unittest.main()
