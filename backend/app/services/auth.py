from __future__ import annotations
import base64
import hashlib
import hmac
import json
import time
from typing import Optional
from app.config import SESSION_SECRET
from app.models import ReturnCase, SessionUser, UserRole

SESSION_COOKIE_NAME = "returndesk_session"

_DEMO_ACCOUNTS: list[dict] = [
    {"id": "usr-cust-201", "email": "maya.chen@example.com", "password": "customer123", "name": "Maya Chen", "role": "customer", "customerId": "CUST-201"},
    {"id": "usr-cust-202", "email": "devon.b@example.com", "password": "customer123", "name": "Devon Brooks", "role": "customer", "customerId": "CUST-202"},
    {"id": "usr-cust-203", "email": "priya.nair@example.com", "password": "customer123", "name": "Priya Nair", "role": "customer", "customerId": "CUST-203"},
    {"id": "usr-cust-204", "email": "luis.ortega@example.com", "password": "customer123", "name": "Luis Ortega", "role": "customer", "customerId": "CUST-204"},
    {"id": "usr-cust-205", "email": "tyler.grant@example.com", "password": "customer123", "name": "Tyler Grant", "role": "customer", "customerId": "CUST-205"},
    {"id": "usr-ret-01", "email": "ops@returndesk.local", "password": "retailer123", "name": "Jordan Patel", "role": "retailer", "title": "Bay Lead · Desk 04"},
    {"id": "usr-ret-02", "email": "lp@returndesk.local", "password": "retailer123", "name": "Hannah Brooks", "role": "retailer", "title": "Loss Prevention Analyst"},
]


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64url_decode(text: str) -> bytes:
    pad = "=" * ((4 - len(text) % 4) % 4)
    return base64.urlsafe_b64decode(text + pad)


def _sign(payload_b64: str) -> str:
    digest = hmac.new(
        SESSION_SECRET.encode("utf-8"),
        payload_b64.encode("ascii"),
        hashlib.sha256,
    ).digest()
    return _b64url_encode(digest)


def create_session_token(user: SessionUser) -> str:
    exp = int(time.time() * 1000) + 12 * 60 * 60 * 1000
    payload = _b64url_encode(
        json.dumps({"user": user.model_dump(), "exp": exp}).encode("utf-8")
    )
    return f"{payload}.{_sign(payload)}"


def verify_session_token(token: Optional[str]) -> Optional[SessionUser]:
    if not token or "." not in token:
        return None
    payload, sig = token.split(".", 1)
    if not hmac.compare_digest(sig, _sign(payload)):
        return None
    try:
        data = json.loads(_b64url_decode(payload).decode("utf-8"))
        if not data.get("exp") or time.time() * 1000 > data["exp"]:
            return None
        return SessionUser.model_validate(data["user"])
    except Exception:
        return None


def authenticate_user(email: str, password: str, required_role: UserRole) -> Optional[SessionUser]:
    normalized = email.strip().lower()
    for acc in _DEMO_ACCOUNTS:
        if acc["email"] == normalized and acc["role"] == required_role:
            if hmac.compare_digest(acc["password"], password):
                return SessionUser(
                    id=acc["id"],
                    email=acc["email"],
                    name=acc["name"],
                    role=acc["role"],
                    customerId=acc.get("customerId"),
                    title=acc.get("title"),
                )
    return None


def to_customer_summary(c: ReturnCase) -> dict:
    if c.status in ("auto_approved", "staff_approved"):
        msg = "Approved. Follow your prepaid return instructions to send the item back."
    elif c.status == "needs_review":
        msg = "Under standard verification by our returns desk. We will update you shortly."
    elif c.status == "held":
        msg = "On hold pending additional verification from our support team."
    elif c.status == "rejected":
        msg = "Ineligible under the applicable return policy shown below."
    elif c.status == "staff_overridden":
        msg = "Reviewed and updated by our returns specialist team."
    else:
        msg = "Your return request has been received."

    return {
        "id": c.id,
        "createdAt": c.createdAt,
        "orderId": c.request.orderId,
        "product": c.order.product if c.order else c.request.orderId,
        "reason": c.request.reason,
        "description": c.request.description,
        "status": c.status,
        "statusMessage": msg,
        "eligibilityVerdict": c.eligibility.verdict,
        "policyClause": c.eligibility.policyClause,
        "damageSummary": c.damage.summary,
        "damageType": c.damage.damageType,
        "severity": c.damage.severity,
        "recommendedAction": c.recommendation.action,
        "imageDataUrls": c.request.imageDataUrls,
        "timings": [t.model_dump() for t in c.timings],
        "eligibilityChecks": [chk.model_dump() for chk in c.eligibility.checks],
        "resolutionMode": c.eligibility.resolutionMode,
        "statutoryProtectionApplied": c.eligibility.statutoryProtectionApplied,
        "grievanceAckHours": c.eligibility.grievanceAckHours,
        "grievanceResolveDays": c.eligibility.grievanceResolveDays,
        "policySources": [src.model_dump() for src in c.eligibility.policySources],
        "invoiceVerification": c.invoiceVerification.model_dump() if c.invoiceVerification else None,
    }
