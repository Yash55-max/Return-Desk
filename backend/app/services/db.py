from __future__ import annotations
import json
from typing import Optional
from app.config import DATA_DIR
from app.models import (
    Action,
    CaseStatus,
    HistoryReturn,
    Order,
    PolicyReference,
    PolicyRule,
    ReturnCase,
    StaffDecision,
)

# Retailer's authorized invoice/sales lookup DB (never exposed as customer order history)
_ORDERS: list[Order] = [
    Order.model_validate(x) for x in json.loads((DATA_DIR / "orders.json").read_text())
]
_POLICIES: list[PolicyRule] = [
    PolicyRule.model_validate(x) for x in json.loads((DATA_DIR / "policies.json").read_text())
]
_POLICY_REFS_RAW: dict = json.loads((DATA_DIR / "policy_references.json").read_text())
_POLICY_REFS: dict[str, PolicyReference] = {
    k: PolicyReference.model_validate(v)
    for k, v in _POLICY_REFS_RAW.get("references", {}).items()
}
_HISTORY: list[HistoryReturn] = [
    HistoryReturn.model_validate(x) for x in json.loads((DATA_DIR / "history.json").read_text())
]
_MOCK_RESPONSES: dict = json.loads((DATA_DIR / "mock-responses.json").read_text())

# Zero fake/demo history in any customer account or retailer queue on startup
_CASES: list[ReturnCase] = []
_NEXT_SEQ: int = 1001


def list_orders() -> list[Order]:
    return _ORDERS


def find_order_by_id(order_id: str) -> Optional[Order]:
    target = order_id.strip().upper()
    for o in _ORDERS:
        if o.id.upper() == target or o.invoiceNumber.upper() == target:
            return o
    return None


def find_order_by_invoice(invoice_number: str) -> Optional[Order]:
    target = invoice_number.strip().upper()
    for o in _ORDERS:
        if o.invoiceNumber.upper() == target:
            return o
    return None


def get_policy_for_category(category: str) -> PolicyRule:
    for p in _POLICIES:
        if p.category == category:
            return p
    return _POLICIES[0]


def get_policy_references(keys: list[str] | None = None) -> list[PolicyReference]:
    if not keys:
        return list(_POLICY_REFS.values())
    return [_POLICY_REFS[k] for k in keys if k in _POLICY_REFS]


def get_statutory_config() -> dict:
    return {
        "grievanceAckHours": int(_POLICY_REFS_RAW.get("grievanceAckHours", 48)),
        "grievanceResolveDays": int(_POLICY_REFS_RAW.get("grievanceResolveDays", 30)),
        "statutoryNoRefusalReasons": list(
            _POLICY_REFS_RAW.get("statutoryNoRefusalReasons", ["defective", "damaged", "wrong_item"])
        ),
    }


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
