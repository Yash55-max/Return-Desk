from __future__ import annotations
import base64
import hashlib
import hmac
import json
import re
import secrets
import time
from typing import Optional
from app.config import SESSION_SECRET
from app.models import (
    CustomerRegisterPayload,
    RetailerRegisterPayload,
    ReturnCase,
    SessionUser,
    UserRole,
)

SESSION_COOKIE_NAME = "returndesk_session"

DEMO_ACCOUNTS: list[dict] = [
    {"id": "usr-cust-201", "email": "maya.chen@example.com", "password": "customer123", "name": "Maya Chen", "role": "customer", "customerId": "CUST-201"},
    {"id": "usr-cust-202", "email": "devon.b@example.com", "password": "customer123", "name": "Devon Brooks", "role": "customer", "customerId": "CUST-202"},
    {"id": "usr-cust-203", "email": "priya.nair@example.com", "password": "customer123", "name": "Priya Nair", "role": "customer", "customerId": "CUST-203"},
    {"id": "usr-cust-204", "email": "luis.ortega@example.com", "password": "customer123", "name": "Luis Ortega", "role": "customer", "customerId": "CUST-204"},
    {"id": "usr-cust-205", "email": "tyler.grant@example.com", "password": "customer123", "name": "Tyler Grant", "role": "customer", "customerId": "CUST-205"},
    {"id": "usr-ret-00", "email": "admin@returndesk.local", "password": "admin123", "name": "Ananya Rao", "role": "retailer", "title": "Super Admin · Platform Owner", "businessName": "ReturnDesk Platform", "isSuperAdmin": True},
    {"id": "usr-ret-101", "email": "retailer1@apexstore.in", "password": "retailer123", "name": "Vikram Mehta", "role": "retailer", "title": "Store Manager · Apex Electronics", "businessName": "Apex Electronics", "isSuperAdmin": False},
    {"id": "usr-ret-102", "email": "retailer2@urbangadgets.in", "password": "retailer123", "name": "Sneha Kapoor", "role": "retailer", "title": "Returns Lead · Urban Gadgets", "businessName": "Urban Gadgets", "isSuperAdmin": False},
    {"id": "usr-ret-103", "email": "retailer3@volttech.in", "password": "retailer123", "name": "Arjun Verma", "role": "retailer", "title": "Ops Head · VoltTech India", "businessName": "VoltTech India", "isSuperAdmin": False},
]

_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_GSTIN_RE = re.compile(r"^[0-9A-Z]{15}$")


class DuplicateEmailError(Exception):
    pass


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    dk = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=16384, r=8, p=1, dklen=32)
    return f"scrypt${salt.hex()}${dk.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        scheme, salt_hex, dk_hex = stored_hash.split("$", 2)
        if scheme != "scrypt":
            return False
        salt = bytes.fromhex(salt_hex)
        expected = bytes.fromhex(dk_hex)
        computed = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=16384, r=8, p=1, dklen=len(expected))
        return hmac.compare_digest(computed, expected)
    except Exception:
        return False


def _row_to_session_user(row: dict) -> SessionUser:
    return SessionUser(
        id=row["id"],
        email=row["email"],
        name=row["name"],
        role=row["role"],
        isSuperAdmin=bool(row.get("is_super_admin", False)),
        customerId=row.get("customer_id"),
        title=row.get("title"),
        phone=row.get("phone"),
        address=row.get("address"),
        city=row.get("city"),
        state=row.get("state"),
        pincode=row.get("pincode"),
        businessName=row.get("business_name"),
        gstin=row.get("gstin"),
        storeAddress=row.get("store_address"),
        supportEmail=row.get("support_email"),
    )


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


def _validate_email(email: str) -> str:
    normalized = email.strip().lower()
    if not _EMAIL_RE.match(normalized):
        raise ValueError("Please enter a valid email address.")
    return normalized


def _require_text(value: str, label: str, min_length: int) -> str:
    cleaned = value.strip()
    if len(cleaned) < min_length:
        raise ValueError(f"{label} must be at least {min_length} characters.")
    return cleaned


def authenticate_user(email: str, password: str, required_role: UserRole) -> Optional[SessionUser]:
    from app.services.db import get_user_row_by_email

    normalized = email.strip().lower()
    row = get_user_row_by_email(normalized)
    if not row or row["role"] != required_role:
        return None
    if not verify_password(password, row["password_hash"]):
        return None
    return _row_to_session_user(row)


def register_customer(payload: CustomerRegisterPayload) -> SessionUser:
    from psycopg.errors import UniqueViolation
    from app.services.db import get_user_row_by_email, insert_customer_user

    email = _validate_email(payload.email)
    name = _require_text(payload.name, "Full name", 2)
    phone = _require_text(payload.phone, "Phone number", 7)
    address = _require_text(payload.address, "Address", 5)
    city = _require_text(payload.city, "City", 2)
    state = _require_text(payload.state, "State", 2)
    pincode = _require_text(payload.pincode, "PIN / Postal code", 4)
    if get_user_row_by_email(email):
        raise DuplicateEmailError("An account with this email already exists.")
    try:
        row = insert_customer_user(
            email=email,
            password_hash=hash_password(payload.password),
            name=name,
            phone=phone,
            address=address,
            city=city,
            state=state,
            pincode=pincode,
        )
    except UniqueViolation as exc:
        raise DuplicateEmailError("An account with this email already exists.") from exc
    return _row_to_session_user(row)


def register_retailer(payload: RetailerRegisterPayload) -> SessionUser:
    from psycopg.errors import UniqueViolation
    from app.services.db import get_user_row_by_email, insert_retailer_user

    email = _validate_email(payload.email)
    name = _require_text(payload.name, "Primary contact name", 2)
    phone = _require_text(payload.phone, "Phone number", 7)
    business_name = _require_text(payload.businessName, "Business / Store name", 2)
    title = _require_text(payload.title, "Role / Job title", 2)
    store_address = _require_text(payload.storeAddress, "Store / Warehouse address", 5)
    city = _require_text(payload.city, "City", 2)
    state = _require_text(payload.state, "State", 2)
    pincode = _require_text(payload.pincode, "PIN / Postal code", 4)
    support_email = None
    if payload.supportEmail and payload.supportEmail.strip():
        support_email = _validate_email(payload.supportEmail)

    gstin = payload.gstin.strip().upper() if payload.gstin and payload.gstin.strip() else None
    if gstin and not _GSTIN_RE.match(gstin):
        raise ValueError("GSTIN must be 15 alphanumeric characters.")

    if get_user_row_by_email(email):
        raise DuplicateEmailError("An account with this email already exists.")
    try:
        row = insert_retailer_user(
            email=email,
            password_hash=hash_password(payload.password),
            name=name,
            phone=phone,
            business_name=business_name,
            title=title,
            gstin=gstin,
            store_address=store_address,
            city=city,
            state=state,
            pincode=pincode,
            support_email=support_email,
        )
    except UniqueViolation as exc:
        raise DuplicateEmailError("An account with this email already exists.") from exc
    return _row_to_session_user(row)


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
        "staffNote": c.staffDecision.note if c.staffDecision else None,
        "staffDecidedAt": c.staffDecision.decidedAt if c.staffDecision else None,
        "storeName": c.storeName or (c.order.storeName if c.order else None) or "ReturnDesk Store",
        "retailerEmail": c.retailerEmail or (c.order.retailerEmail if c.order else None),
        "videoCount": len(c.request.videoDataUrls or []),
        "videoSummary": c.videoAnalysis.summary if c.videoAnalysis else None,
        "videoRisk": c.videoAnalysis.fraudRisk if c.videoAnalysis else None,
        "videoAiSuspected": c.videoAnalysis.aiGeneratedSuspected if c.videoAnalysis else False,
        "videoSource": c.videoAnalysis.source if c.videoAnalysis else None,
    }
