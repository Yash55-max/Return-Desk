from __future__ import annotations
from datetime import datetime, timezone
from app.models import EligibilityCheck, EligibilityResult, Order, ReturnRequest
from app.services.db import (
    get_policy_for_category,
    get_policy_references,
    get_statutory_config,
)


def _days_between(iso_date: str, now: datetime) -> int:
    start = datetime.strptime(iso_date, "%Y-%m-%d").replace(tzinfo=timezone.utc).date()
    return max(0, (now.date() - start).days)


def _hours_between(iso_date: str, now: datetime) -> float:
    start = datetime.strptime(iso_date, "%Y-%m-%d").replace(tzinfo=timezone.utc)
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)
    return max(0.0, (now - start).total_seconds() / 3600.0)


def run_eligibility(order: Order, req: ReturnRequest, now: datetime | None = None) -> EligibilityResult:
    now = now or datetime.now(timezone.utc)
    policy = get_policy_for_category(order.category)
    statutory = get_statutory_config()
    no_refusal_reasons = set(statutory["statutoryNoRefusalReasons"])
    policy_sources = get_policy_references(policy.sourceKeys)
    checks: list[EligibilityCheck] = []

    days = _days_between(order.deliveryDate, now)
    hours = _hours_between(order.deliveryDate, now)
    months_since_purchase = _days_between(order.purchaseDate, now) / 30.44
    in_warranty = months_since_purchase <= order.warrantyMonths
    amazon_days = policy.amazonWindowDays or policy.returnWindowDays
    flipkart_days = policy.flipkartWindowDays or policy.returnWindowDays
    statutory_protected = req.reason in no_refusal_reasons

    # 1. Return / replacement window (Amazon India & Flipkart benchmark)
    if days <= flipkart_days:
        checks.append(
            EligibilityCheck(
                rule="Return window",
                passed=True,
                severity="pass",
                source="Amazon India & Flipkart",
                detail=(
                    f"Delivered {days} day{'s' if days != 1 else ''} ago — within both "
                    f"Flipkart ({flipkart_days}d) and Amazon India ({amazon_days}d) windows."
                ),
            )
        )
    elif days <= policy.returnWindowDays:
        checks.append(
            EligibilityCheck(
                rule="Return window",
                passed=True,
                severity="pass",
                source="Amazon India & Flipkart",
                detail=(
                    f"Delivered {days} days ago — within Amazon India window ({amazon_days}d); "
                    f"past Flipkart's {flipkart_days}-day window."
                ),
            )
        )
    elif days <= policy.returnWindowDays + 3:
        checks.append(
            EligibilityCheck(
                rule="Return window",
                passed=False,
                severity="soft",
                source="Amazon India & Flipkart",
                detail=(
                    f"Delivered {days} days ago — within 3-day grace band past "
                    f"{policy.returnWindowDays}-day limit (Flipkart {flipkart_days}d / Amazon {amazon_days}d)."
                ),
            )
        )
    elif req.reason in ("defective", "warranty") and in_warranty:
        checks.append(
            EligibilityCheck(
                rule="Return window",
                passed=False,
                severity="soft",
                source="E-Commerce Rules, 2020 (Rule 6)",
                detail=(
                    f"Delivered {days} days ago — past {policy.returnWindowDays}-day platform window, "
                    f"but within {order.warrantyMonths}-month warranty; route to brand warranty/service center "
                    "instead of outright refusal."
                ),
            )
        )
    else:
        checks.append(
            EligibilityCheck(
                rule="Return window",
                passed=False,
                severity="hard",
                source="Amazon India & Flipkart",
                detail=(
                    f"Delivered {days} days ago — exceeds {policy.returnWindowDays}-day return window "
                    f"(Flipkart {flipkart_days}d / Amazon {amazon_days}d) by {days - policy.returnWindowDays} days."
                ),
            )
        )

    # 2. Statutory consumer protection (Consumer Protection (E-Commerce) Rules, 2020 — Rule 6)
    if statutory_protected:
        checks.append(
            EligibilityCheck(
                rule="Statutory protection (Rule 6)",
                passed=True,
                severity="pass",
                source="E-Commerce Rules, 2020",
                detail=(
                    f'Reason "{req.reason.replace("_", " ")}" is protected under Rule 6: sellers cannot '
                    "unfairly refuse returns/refunds for defective, damaged, or wrong/misdescribed items "
                    "(subject to invoice and physical verification)."
                ),
            )
        )
    else:
        checks.append(
            EligibilityCheck(
                rule="Statutory protection (Rule 6)",
                passed=True,
                severity="pass",
                source="E-Commerce Rules, 2020",
                detail=(
                    f'Reason "{req.reason.replace("_", " ")}" is governed by platform/seller policy '
                    "rather than statutory defect non-refusal protection."
                ),
            )
        )

    # 3. Warranty coverage
    if req.reason in ("defective", "warranty"):
        checks.append(
            EligibilityCheck(
                rule="Warranty coverage",
                passed=in_warranty,
                severity="pass" if in_warranty else "hard",
                source="Amazon India & Flipkart",
                detail=(
                    f"{months_since_purchase:.1f} months since purchase (within {order.warrantyMonths}-month warranty)."
                    if in_warranty
                    else f"{months_since_purchase:.1f} months since purchase — exceeds {order.warrantyMonths}-month warranty."
                ),
            )
        )
    else:
        checks.append(
            EligibilityCheck(
                rule="Warranty coverage",
                passed=True,
                severity="pass",
                source="Internal Policy",
                detail=f'Not required for reason "{req.reason.replace("_", " ")}".',
            )
        )

    # 4. Category & change-of-mind restriction (Amazon India & Flipkart)
    blocked = req.reason == "changed_mind" and not policy.allowChangeOfMind
    checks.append(
        EligibilityCheck(
            rule="Category restriction",
            passed=not blocked,
            severity="hard" if blocked else "pass",
            source="Amazon India & Flipkart",
            detail=(
                f'Change-of-mind returns are excluded for "{policy.label}" under '
                "Amazon India & Flipkart replacement-only / non-returnable category rules."
                if blocked
                else f'Reason "{req.reason.replace("_", " ")}" permitted for {policy.label}.'
            ),
        )
    )

    # 5. Damage / DOA reporting window (Flipkart 48-hour & Open Box Delivery rule)
    dmg_window_hrs = policy.damageReportWindowHours
    if req.reason == "damaged" and dmg_window_hrs:
        obd_note = (
            " Open Box Delivery items require rejecting physical damage on the spot or providing unboxing proof."
            if policy.openBoxDeliveryEligible
            else ""
        )
        if hours <= dmg_window_hrs:
            checks.append(
                EligibilityCheck(
                    rule="48h damage / DOA window",
                    passed=True,
                    severity="pass",
                    source="Flipkart Policy",
                    detail=(
                        f"Reported ~{hours:.0f}h after delivery date (within {dmg_window_hrs}h DOA/damage window)."
                        f"{obd_note}"
                    ),
                )
            )
        else:
            checks.append(
                EligibilityCheck(
                    rule="48h damage / DOA window",
                    passed=False,
                    severity="soft",
                    source="Flipkart Policy",
                    detail=(
                        f"Reported ~{hours:.0f}h after delivery date — past Flipkart's {dmg_window_hrs}h "
                        f"visible-damage reporting guideline. Request unboxing proof before approval.{obd_note}"
                    ),
                )
            )
    else:
        checks.append(
            EligibilityCheck(
                rule="48h damage / DOA window",
                passed=True,
                severity="pass",
                source="Flipkart Policy",
                detail=f'Not applicable for reason "{req.reason.replace("_", " ")}".',
            )
        )

    # 6. Service-center verification (Amazon India & Flipkart major-brand electronics rule)
    if policy.requiresServiceCenterCheck and req.reason in ("defective", "warranty"):
        checks.append(
            EligibilityCheck(
                rule="Service center verification",
                passed=False,
                severity="soft",
                source="Amazon India & Flipkart",
                detail=(
                    f"{policy.label} functional defects require troubleshooting or an authorized "
                    "brand service-center job sheet before replacement/refund."
                ),
            )
        )

    # 7. Resolution mode (replacement-only vs return/refund)
    res_label = (
        "Replacement only (refund issued only if replacement is out of stock)"
        if policy.resolutionMode == "replacement_only"
        else "Return or replacement eligible (unused, original packaging & tags)"
    )
    checks.append(
        EligibilityCheck(
            rule="Resolution mode",
            passed=True,
            severity="pass",
            source="Amazon India & Flipkart",
            detail=f"{res_label}.",
        )
    )

    # 8. Serial / IMEI & pre-handover readiness
    has_serial = bool(order.serial and order.serial.strip())
    reset_note = (
        " Factory reset & disable screen lock/iCloud/Google account before handover."
        if policy.requiresDeviceReset
        else ""
    )
    checks.append(
        EligibilityCheck(
            rule="Serial registered",
            passed=has_serial,
            severity="pass" if has_serial else "soft",
            source="Amazon India & Flipkart",
            detail=(
                f"Serial/IMEI {order.serial} verified against order record.{reset_note}"
                if has_serial
                else f"No serial/IMEI number recorded on order — requires manual check.{reset_note}"
            ),
        )
    )

    if any(not c.passed and c.severity == "hard" for c in checks):
        verdict = "not_eligible"
    elif any(not c.passed and c.severity == "soft" for c in checks):
        verdict = "needs_review"
    else:
        verdict = "eligible"

    return EligibilityResult(
        verdict=verdict,
        checks=checks,
        policyClause=policy.clauseText,
        resolutionMode=policy.resolutionMode,
        statutoryProtectionApplied=statutory_protected,
        grievanceAckHours=statutory["grievanceAckHours"],
        grievanceResolveDays=statutory["grievanceResolveDays"],
        policySources=policy_sources,
    )
