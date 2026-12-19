from __future__ import annotations
import json
from typing import Optional
from app.config import DATA_DIR
from app.models import (
    Action,
    CaseStatus,
    HistoryReturn,
    InvoiceFieldCheck,
    InvoiceVerificationResult,
    ExtractedInvoiceData,
    Order,
    PolicyRule,
    ReturnCase,
    StaffDecision,
)

_ORDERS: list[Order] = [
    Order.model_validate(x) for x in json.loads((DATA_DIR / "orders.json").read_text())
]
_POLICIES: list[PolicyRule] = [
    PolicyRule.model_validate(x) for x in json.loads((DATA_DIR / "policies.json").read_text())
]
_HISTORY: list[HistoryReturn] = [
    HistoryReturn.model_validate(x) for x in json.loads((DATA_DIR / "history.json").read_text())
]
_MOCK_RESPONSES: dict = json.loads((DATA_DIR / "mock-responses.json").read_text())


def _seed_invoice_ok(order: Order) -> InvoiceVerificationResult:
    return InvoiceVerificationResult(
        verified=True,
        source="mock_fallback",
        fileName=f"invoice-{order.id}.png",
        summary=f"Invoice {order.invoiceNumber} verified against retailer order {order.id}.",
        extracted=ExtractedInvoiceData(
            invoiceNumber=order.invoiceNumber,
            orderId=order.id,
            customerName=order.customerName,
            serial=order.serial,
            product=order.product,
            totalAmount=order.price,
            purchaseDate=order.purchaseDate,
        ),
        checks=[
            InvoiceFieldCheck(field="orderId", label="Order ID", expected=order.id, extracted=order.id, matched=True),
            InvoiceFieldCheck(field="invoiceNumber", label="Invoice number", expected=order.invoiceNumber, extracted=order.invoiceNumber, matched=True),
            InvoiceFieldCheck(field="totalAmount", label="Total paid", expected=f"${order.price:,.2f}", extracted=f"${order.price:,.2f}", matched=True),
            InvoiceFieldCheck(field="customerName", label="Customer name", expected=order.customerName, extracted=order.customerName, matched=True),
        ],
    )


def _create_seed_cases() -> list[ReturnCase]:
    return [
        ReturnCase.model_validate(
            {
                "id": "RET-2041",
                "createdAt": "2026-12-19T04:12:00.000Z",
                "synthetic": True,
                "request": {
                    "orderId": "ORD-1041",
                    "customerId": "CUST-201",
                    "reason": "damaged",
                    "description": "Screen cracked after unboxing corner drop during transit. SIM pin missing from box.",
                    "imageDataUrls": ["/demo/phone-cracked.png"],
                    "invoiceNumber": "INV-2026-4101",
                    "invoiceFileName": "invoice-ORD-1041.png",
                    "demoScenario": "A",
                },
                "order": _ORDERS[0].model_dump(),
                "invoiceVerification": _seed_invoice_ok(_ORDERS[0]).model_dump(),
                "eligibility": {
                    "verdict": "eligible",
                    "checks": [
                        {"rule": "Return window", "passed": True, "severity": "pass", "detail": "Delivered 8 days ago (limit: 30 days)."},
                        {"rule": "Warranty coverage", "passed": True, "severity": "pass", "detail": 'Not required for reason "damaged".'},
                        {"rule": "Category restriction", "passed": True, "severity": "pass", "detail": 'Reason "damaged" permitted for Smartphones & Mobile Devices.'},
                        {"rule": "Serial registered", "passed": True, "severity": "pass", "detail": "Serial SN-APX9-88412 verified against order record."},
                    ],
                    "policyClause": _POLICIES[0].clauseText,
                },
                "damage": {
                    "damageType": "crack",
                    "severity": 6,
                    "missingParts": ["SIM ejector pin"],
                    "descriptionMatchesImage": True,
                    "summary": "Spiderweb fracture across front glass display; chassis intact, screen assembly replacement required.",
                    "source": "mock_fallback",
                },
                "fraud": {"riskScore": 0, "level": "low", "flags": []},
                "recommendation": {
                    "action": "repair",
                    "options": [
                        {"action": "repair", "expectedResale": 495.38, "processingCost": 155.84, "netValue": 339.54, "note": "Parts replacement restores certified refurbished value."},
                        {"action": "refurbish_resell", "expectedResale": 399.5, "processingCost": 142, "netValue": 257.5, "note": "Secondary-grade resale yields less than optimal path."},
                        {"action": "recycle", "expectedResale": 79.9, "processingCost": 10, "netValue": 69.9, "note": "Salvage value only — retain as fallback if unit fails QA."},
                        {"action": "restock", "expectedResale": 119.85, "processingCost": 95, "netValue": 24.85, "note": "Unsuitable as A-stock due to visible wear or damage."},
                    ],
                    "confidence": 0.93,
                    "report": _MOCK_RESPONSES["reports"]["A"],
                    "reportSource": "mock_fallback",
                },
                "status": "auto_approved",
                "imageHashes": ["87193870c1e3650f"],
                "timings": [
                    {"stage": "invoice", "label": "Invoice Match", "durationMs": 410, "outcome": "Verified · INV-2026-4101"},
                    {"stage": "intake", "label": "Intake & dHash", "durationMs": 84, "outcome": "ORD-1041 verified"},
                    {"stage": "eligibility", "label": "Policy Rules", "durationMs": 11, "outcome": "Eligible (4/4)"},
                    {"stage": "damage", "label": "Vision Inspection", "durationMs": 920, "outcome": "Crack · sev 6/10"},
                    {"stage": "fraud", "label": "Fraud Scoring", "durationMs": 28, "outcome": "Low · 0/100"},
                    {"stage": "decision", "label": "Recovery & Report", "durationMs": 540, "outcome": "Repair · $339.54"},
                ],
            }
        ),
        ReturnCase.model_validate(
            {
                "id": "RET-2042",
                "createdAt": "2026-12-19T05:04:00.000Z",
                "synthetic": True,
                "request": {
                    "orderId": "ORD-1042",
                    "customerId": "CUST-202",
                    "reason": "damaged",
                    "description": "Display arrived shattered right after delivery today.",
                    "imageDataUrls": ["/demo/phone-cracked-dup.png"],
                    "invoiceNumber": "INV-2026-9988",
                    "invoiceFileName": "invoice-ORD-1042.png",
                    "demoScenario": "B",
                },
                "order": _ORDERS[1].model_dump(),
                "invoiceVerification": _seed_invoice_ok(_ORDERS[1]).model_dump(),
                "eligibility": {
                    "verdict": "eligible",
                    "checks": [
                        {"rule": "Return window", "passed": True, "severity": "pass", "detail": "Delivered 0 days ago (limit: 30 days)."},
                        {"rule": "Warranty coverage", "passed": True, "severity": "pass", "detail": 'Not required for reason "damaged".'},
                        {"rule": "Category restriction", "passed": True, "severity": "pass", "detail": 'Reason "damaged" permitted for Smartphones & Mobile Devices.'},
                        {"rule": "Serial registered", "passed": True, "severity": "pass", "detail": "Serial SN-APX9-92104 verified against order record."},
                    ],
                    "policyClause": _POLICIES[0].clauseText,
                },
                "damage": {
                    "damageType": "crack",
                    "severity": 6,
                    "missingParts": [],
                    "descriptionMatchesImage": True,
                    "summary": "Spiderweb crack visible across front display; photo closely matches previously filed smartphone claim.",
                    "source": "mock_fallback",
                },
                "fraud": {
                    "riskScore": 95,
                    "level": "high",
                    "matchedImageInfo": {"matchedOrderId": "ORD-1041", "hammingDistance": 3},
                    "flags": [
                        {"code": "DUPLICATE_IMAGE", "weight": 40, "detail": "Perceptual dHash matched prior claim on ORD-1041 (Hamming distance 3 <= 8)."},
                        {"code": "INVOICE_MISMATCH", "weight": 30, "detail": 'Submitted invoice "INV-2026-9988" does not match order invoice "INV-2026-4102".'},
                        {"code": "SHARED_ADDRESS_CLUSTER", "weight": 15, "detail": "Address/device cluster (ADDR-881) linked across 4 distinct accounts with returns."},
                        {"code": "QUICK_RETURN_HIGH_VALUE", "weight": 10, "detail": "High-value item ($849 > $500) claimed within 24 hours of delivery (2026-12-19)."},
                    ],
                },
                "recommendation": {
                    "action": "repair",
                    "options": [
                        {"action": "repair", "expectedResale": 526.38, "processingCost": 153.84, "netValue": 372.54, "note": "Parts replacement restores certified refurbished value."},
                        {"action": "refurbish_resell", "expectedResale": 424.5, "processingCost": 128, "netValue": 296.5, "note": "Secondary-grade resale yields less than optimal path."},
                        {"action": "recycle", "expectedResale": 84.9, "processingCost": 10, "netValue": 74.9, "note": "Salvage value only — retain as fallback if unit fails QA."},
                        {"action": "restock", "expectedResale": 127.35, "processingCost": 83, "netValue": 44.35, "note": "Unsuitable as A-stock due to visible wear or damage."},
                    ],
                    "confidence": 0.91,
                    "report": _MOCK_RESPONSES["reports"]["B"],
                    "reportSource": "mock_fallback",
                },
                "status": "held",
                "imageHashes": ["07193870c1c3652f"],
                "timings": [
                    {"stage": "invoice", "label": "Invoice Match", "durationMs": 395, "outcome": "Verified · INV-2026-4102"},
                    {"stage": "intake", "label": "Intake & dHash", "durationMs": 92, "outcome": "Invoice field mismatch"},
                    {"stage": "eligibility", "label": "Policy Rules", "durationMs": 9, "outcome": "Eligible (4/4)"},
                    {"stage": "damage", "label": "Vision Inspection", "durationMs": 880, "outcome": "Crack · sev 6/10"},
                    {"stage": "fraud", "label": "Fraud Scoring", "durationMs": 31, "outcome": "High · 95/100"},
                    {"stage": "decision", "label": "Recovery & Report", "durationMs": 610, "outcome": "Held for review"},
                ],
            }
        ),
        ReturnCase.model_validate(
            {
                "id": "RET-2043",
                "createdAt": "2026-12-19T05:32:00.000Z",
                "synthetic": True,
                "request": {
                    "orderId": "ORD-1043",
                    "customerId": "CUST-203",
                    "reason": "changed_mind",
                    "description": "Decided to switch to a different brand, headphones barely used.",
                    "imageDataUrls": ["/demo/headphones-box.png"],
                    "invoiceNumber": "INV-2026-4103",
                    "invoiceFileName": "invoice-ORD-1043.png",
                    "demoScenario": "C",
                },
                "order": _ORDERS[2].model_dump(),
                "invoiceVerification": _seed_invoice_ok(_ORDERS[2]).model_dump(),
                "eligibility": {
                    "verdict": "not_eligible",
                    "checks": [
                        {"rule": "Return window", "passed": False, "severity": "hard", "detail": "Delivered 45 days ago — exceeds 30-day return window by 15 days."},
                        {"rule": "Warranty coverage", "passed": True, "severity": "pass", "detail": 'Not required for reason "changed mind".'},
                        {"rule": "Category restriction", "passed": True, "severity": "pass", "detail": 'Reason "changed mind" permitted for Audio & Headphones.'},
                        {"rule": "Serial registered", "passed": True, "severity": "pass", "detail": "Serial SN-SONQ-44108 verified against order record."},
                    ],
                    "policyClause": _POLICIES[1].clauseText,
                },
                "damage": {
                    "damageType": "none",
                    "severity": 0,
                    "missingParts": [],
                    "descriptionMatchesImage": True,
                    "summary": "Headphones and open box appear clean and intact with no visible structural damage.",
                    "source": "mock_fallback",
                },
                "fraud": {"riskScore": 0, "level": "low", "flags": []},
                "recommendation": {
                    "action": "restock",
                    "options": [
                        {"action": "restock", "expectedResale": 284.05, "processingCost": 26, "netValue": 258.05, "note": "Resalable open-box condition; minimal inspection cost."},
                        {"action": "refurbish_resell", "expectedResale": 254.15, "processingCost": 56, "netValue": 198.15, "note": "Secondary-grade resale yields less than optimal path."},
                        {"action": "repair", "expectedResale": 203.32, "processingCost": 59.86, "netValue": 143.46, "note": "Unnecessary bench repair for minor cosmetic condition."},
                        {"action": "recycle", "expectedResale": 29.9, "processingCost": 10, "netValue": 19.9, "note": "Salvage value only — retain as fallback if unit fails QA."},
                    ],
                    "confidence": 0.93,
                    "report": _MOCK_RESPONSES["reports"]["C"],
                    "reportSource": "mock_fallback",
                },
                "status": "rejected",
                "imageHashes": ["0d0d0e27e6f4e7ce"],
                "timings": [
                    {"stage": "invoice", "label": "Invoice Match", "durationMs": 380, "outcome": "Verified · INV-2026-4103"},
                    {"stage": "intake", "label": "Intake & dHash", "durationMs": 79, "outcome": "ORD-1043 verified"},
                    {"stage": "eligibility", "label": "Policy Rules", "durationMs": 8, "outcome": "Ineligible · day 45"},
                    {"stage": "damage", "label": "Vision Inspection", "durationMs": 760, "outcome": "None · sev 0/10"},
                    {"stage": "fraud", "label": "Fraud Scoring", "durationMs": 22, "outcome": "Low · 0/100"},
                    {"stage": "decision", "label": "Recovery & Report", "durationMs": 490, "outcome": "Rejected · policy"},
                ],
            }
        ),
    ]


_CASES: list[ReturnCase] = _create_seed_cases()
_NEXT_SEQ: int = 2044


def list_orders() -> list[Order]:
    return _ORDERS


def find_order_by_id(order_id: str) -> Optional[Order]:
    target = order_id.strip().upper()
    for o in _ORDERS:
        if o.id.upper() == target:
            return o
    return None


def get_policy_for_category(category: str) -> PolicyRule:
    for p in _POLICIES:
        if p.category == category:
            return p
    return _POLICIES[0]


def get_history() -> list[HistoryReturn]:
    return _HISTORY


def list_cases() -> list[ReturnCase]:
    return sorted(_CASES, key=lambda c: c.createdAt, reverse=True)


def get_case_by_id(case_id: str) -> Optional[ReturnCase]:
    for c in _CASES:
        if c.id == case_id:
            return c
    return None


def allocate_case_id() -> str:
    global _NEXT_SEQ
    cid = f"RET-{_NEXT_SEQ}"
    _NEXT_SEQ += 1
    return cid


def save_case(case: ReturnCase) -> ReturnCase:
    _CASES.insert(0, case)
    return case


def update_case_decision(
    case_id: str,
    status: CaseStatus,
    staff_decision: StaffDecision,
    override_action: Optional[Action] = None,
) -> Optional[ReturnCase]:
    for idx, existing in enumerate(_CASES):
        if existing.id == case_id:
            rec = existing.recommendation.model_copy(
                update={"action": override_action} if override_action else {}
            )
            updated = existing.model_copy(
                update={
                    "status": status,
                    "staffDecision": staff_decision,
                    "recommendation": rec,
                }
            )
            _CASES[idx] = updated
            return updated
    return None


def get_mock_damage(key: str) -> dict:
    return dict(_MOCK_RESPONSES["damage"].get(key) or _MOCK_RESPONSES["damage"]["default"])


def get_mock_report(key: str) -> Optional[str]:
    return _MOCK_RESPONSES["reports"].get(key)
