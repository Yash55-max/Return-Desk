from __future__ import annotations
from io import BytesIO
from pathlib import Path
import sys
import unittest
from pypdf import PdfReader

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.models import (
    AnomalyFeature,
    AnomalyResult,
    DamageResult,
    EligibilityCheck,
    EligibilityResult,
    FraudFlag,
    FraudResult,
    MatchedImageInfo,
    Order,
    Recommendation,
    RecoveryOption,
    ReturnCase,
    ReturnRequest,
    StageTiming,
)
from app.services.evidence_pack import build_evidence_pack_pdf
from app.services.intelligence import (
    build_fraud_ring_graph,
    build_fraud_scoreboard,
    build_impact_metrics,
    run_all_scenarios_probe,
)


def _sample_case(case_id: str, cust: str, addr: str, dev: str, status: str = "held", price: float = 10000.0) -> ReturnCase:
    order = Order(
        id=f"ORD-{case_id}",
        invoiceNumber=f"INV-{case_id}",
        customerId=cust,
        customerName=f"Buyer {cust}",
        customerEmail=f"{cust}@example.com",
        addressId=addr,
        deviceId=dev,
        product="OnePlus Nord CE 4",
        category="phones",
        price=price,
        currency="INR",
        purchaseDate="2026-12-15",
        deliveryDate="2026-12-18",
        serial=f"SN-{case_id}",
        warrantyMonths=12,
        expectedParts=["handset", "charger"],
        totalOrdersByCustomer=3,
    )
    req = ReturnRequest(
        orderId=order.id,
        customerId=cust,
        reason="damaged",
        description="Screen cracked on unboxing.",
        imageDataUrls=["data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII="],
        invoiceNumber=order.invoiceNumber,
        channel="shopsy",
        externalReturnId=f"SHP-{case_id}",
    )
    return ReturnCase(
        id=case_id,
        createdAt="2026-12-19T10:00:00Z",
        request=req,
        order=order,
        eligibility=EligibilityResult(
            verdict="eligible",
            checks=[EligibilityCheck(rule="Return window", passed=True, severity="pass", detail="Within 7d")],
            policyClause="Rule 6",
        ),
        damage=DamageResult(
            damageType="crack",
            severity=7,
            missingParts=[],
            descriptionMatchesImage=True,
            productMatchesInvoice=True,
            productPresentInPhoto=True,
            boxLooksEmpty=False,
            summary="Cracked screen.",
            source="gemini",
        ),
        fraud=FraudResult(
            riskScore=65,
            level="high",
            flags=[FraudFlag(code="DUPLICATE_IMAGE", weight=40, detail="Matched ORD-OLD")],
            matchedImageInfo=MatchedImageInfo(matchedOrderId="ORD-OLD", hammingDistance=2),
            anomaly=AnomalyResult(
                score=82,
                isAnomaly=True,
                model="IsolationForest",
                topFeatures=[
                    AnomalyFeature(feature="prior_returns_90d", label="Prior returns (90d)", value=5.0, zScore=3.2, direction="high")
                ],
            ),
        ),
        recommendation=Recommendation(
            action="repair",
            options=[RecoveryOption(action="repair", netValue=4500.0, expectedResale=6500.0, processingCost=2000.0, note="Repair")],
            confidence=0.9,
            report="## Summary\nHold",
            reportSource="mock_fallback",
        ),
        status=status,  # type: ignore[arg-type]
        imageHashes=["1234567890abcdef"],
        timings=[StageTiming(stage="damage", label="Vision Inspection", durationMs=2400, outcome="crack 7/10")],
        channel="shopsy",
        externalReturnId=f"SHP-{case_id}",
    )


class IntelligenceAndPdfTests(unittest.TestCase):
    def test_scoreboard_graph_and_impact(self) -> None:
        cases = [
            _sample_case("RET-1", "CUST-1", "ADDR-RING", "DEV-SHARED", status="held", price=20000.0),
            _sample_case("RET-2", "CUST-2", "ADDR-RING", "DEV-SHARED", status="auto_approved", price=10000.0),
        ]
        board = build_fraud_scoreboard(cases)
        self.assertEqual(board["totalSignals"], 10)
        self.assertEqual(board["signalsActive"], 10)
        self.assertGreaterEqual(board["signalsTriggered"], 2)  # DUPLICATE_IMAGE + ISOLATION_FOREST

        graph = build_fraud_ring_graph(cases)
        self.assertEqual(graph["summary"]["accounts"], 2)
        self.assertEqual(graph["summary"]["sharedHubs"], 2)  # ADDR-RING & DEV-SHARED both shared

        impact = build_impact_metrics(cases)
        self.assertTrue(impact["simulated"])
        self.assertIn("15,000 crore", impact["benchmarkSource"])
        self.assertEqual(impact["fraudPreventedInr"], 20000.0)
        self.assertEqual(impact["recoveryValueInr"], 9000.0)

    def test_run_all_scenarios_probe_passes_all_ten(self) -> None:
        res = run_all_scenarios_probe()
        self.assertEqual(res["totalScenarios"], 10)
        self.assertEqual(res["passedCount"], 10, f"Failed scenarios: {[r for r in res['results'] if not r['passed']]}")

    def test_evidence_pack_pdf_generation(self) -> None:
        case = _sample_case("RET-PDF-1", "CUST-1", "ADDR-1", "DEV-1")
        pdf_bytes = build_evidence_pack_pdf(case)
        self.assertTrue(pdf_bytes.startswith(b"%PDF-"))
        self.assertGreater(len(pdf_bytes), 1500)

        reader = PdfReader(BytesIO(pdf_bytes))
        self.assertGreaterEqual(len(reader.pages), 1)
        text = "\n".join((p.extract_text() or "") for p in reader.pages)
        self.assertIn("RET-PDF-1", text)
        self.assertIn("1234567890abcdef", text)
        self.assertIn("DUPLICATE_IMAGE", text)
        self.assertIn("IsolationForest", text)
        self.assertIn("Shopsy", text)


if __name__ == "__main__":
    unittest.main()
