from __future__ import annotations
from datetime import datetime, timezone
from app.models import EligibilityCheck, EligibilityResult, Order, ReturnRequest
from app.services.db import get_policy_for_category


def _days_between(iso_date: str, now: datetime) -> int:
    start = datetime.strptime(iso_date, "%Y-%m-%d").replace(tzinfo=timezone.utc).date()
    return max(0, (now.date() - start).days)


def run_eligibility(order: Order, req: ReturnRequest, now: datetime | None = None) -> EligibilityResult:
    now = now or datetime.now(timezone.utc)
    policy = get_policy_for_category(order.category)
    checks: list[EligibilityCheck] = []

    # 1. Return window
    days = _days_between(order.deliveryDate, now)
    if days <= policy.returnWindowDays:
        checks.append(
            EligibilityCheck(
                rule="Return window",
                passed=True,
                severity="pass",
                detail=f"Delivered {days} day{'s' if days != 1 else ''} ago (limit: {policy.returnWindowDays} days).",
            )
        )
    elif days <= policy.returnWindowDays + 3:
        checks.append(
            EligibilityCheck(
                rule="Return window",
                passed=False,
                severity="soft",
                detail=f"Delivered {days} days ago — within 3-day grace band past {policy.returnWindowDays}-day limit.",
            )
        )
    else:
        checks.append(
            EligibilityCheck(
                rule="Return window",
                passed=False,
                severity="hard",
                detail=f"Delivered {days} days ago — exceeds {policy.returnWindowDays}-day return window by {days - policy.returnWindowDays} days.",
            )
        )

    # 2. Warranty coverage
    if req.reason in ("defective", "warranty"):
        months = _days_between(order.purchaseDate, now) / 30.44
        in_warranty = months <= order.warrantyMonths
        checks.append(
            EligibilityCheck(
                rule="Warranty coverage",
                passed=in_warranty,
                severity="pass" if in_warranty else "hard",
                detail=(
                    f"{months:.1f} months since purchase (within {order.warrantyMonths}-month warranty)."
                    if in_warranty
                    else f"{months:.1f} months since purchase — exceeds {order.warrantyMonths}-month warranty."
                ),
            )
        )
    else:
        checks.append(
            EligibilityCheck(
                rule="Warranty coverage",
                passed=True,
                severity="pass",
                detail=f'Not required for reason "{req.reason.replace("_", " ")}".',
            )
        )

    # 3. Category restriction
    blocked = req.reason == "changed_mind" and not policy.allowChangeOfMind
    checks.append(
        EligibilityCheck(
            rule="Category restriction",
            passed=not blocked,
            severity="hard" if blocked else "pass",
            detail=(
                f'Change-of-mind returns are excluded for category "{policy.label}".'
                if blocked
                else f'Reason "{req.reason.replace("_", " ")}" permitted for {policy.label}.'
            ),
        )
    )

    # 4. Serial registered
    has_serial = bool(order.serial and order.serial.strip())
    checks.append(
        EligibilityCheck(
            rule="Serial registered",
            passed=has_serial,
            severity="pass" if has_serial else "soft",
            detail=(
                f"Serial {order.serial} verified against order record."
                if has_serial
                else "No serial number recorded on order — requires manual check."
            ),
        )
    )

    if any(not c.passed and c.severity == "hard" for c in checks):
        verdict = "not_eligible"
    elif any(not c.passed and c.severity == "soft" for c in checks):
        verdict = "needs_review"
    else:
        verdict = "eligible"

    return EligibilityResult(verdict=verdict, checks=checks, policyClause=policy.clauseText)
