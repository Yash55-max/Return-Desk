from __future__ import annotations
import json
from typing import Optional
from app.config import get_ai_mode
from app.models import (
    CaseStatus,
    DamageResult,
    EligibilityResult,
    FraudResult,
    Order,
    Recommendation,
    RecoveryOption,
    ReturnRequest,
    VideoAnalysisResult,
)
from app.services.ai import generate_gemini_content
from app.services.db import get_mock_report

_REPORT_SYSTEM_PROMPT = """You are a warehouse returns operations analyst writing a concise triage brief for staff.
Write clean Markdown under 150 words using EXACTLY these five level-2 headings:
## Summary
## Evidence
## Recommended Action
## Risk Notes
## Suggested Next Step

Be factual, cite exact order IDs, fraud codes, weights, policy clauses, and dollar figures provided. Never invent facts."""


def _rc(v: float) -> float:
    return round(v, 2)


def compute_recovery_options(order: Order, damage: DamageResult) -> list[RecoveryOption]:
    price = order.price
    sev = damage.severity
    missing = len(damage.missingParts)
    logistics = 18.0

    restock_resale = price * 0.95 if sev <= 1 else price * 0.45 if sev <= 4 else price * 0.15
    restock_cost = logistics + missing * 12 + (8 if sev <= 1 else 65)

    refurb_resale = (
        price * 0.85 if sev <= 1 else price * 0.72 if sev <= 4 else price * 0.50 if sev <= 7 else price * 0.25
    )
    refurb_cost = logistics + missing * 8 + (price * 0.06 if sev <= 4 else 110)

    repair_resale = price * 0.68 if sev <= 4 else price * 0.62 if sev <= 7 else price * 0.35
    repair_cost = logistics + missing * 10 + price * (0.16 if 5 <= sev <= 7 else 0.42 if sev > 7 else 0.18)

    recycle_resale = price * 0.10
    recycle_cost = 10.0

    opts = [
        RecoveryOption(
            action="restock",
            expectedResale=_rc(restock_resale),
            processingCost=_rc(restock_cost),
            netValue=_rc(restock_resale - restock_cost),
            note="Resalable open-box condition; minimal inspection cost." if sev <= 1 else "Unsuitable as A-stock due to visible wear or damage.",
        ),
        RecoveryOption(
            action="refurbish_resell",
            expectedResale=_rc(refurb_resale),
            processingCost=_rc(refurb_cost),
            netValue=_rc(refurb_resale - refurb_cost),
            note="Cosmetic buffing and repacking recovers ~72% resale value." if 2 <= sev <= 4 else "Secondary-grade resale yields less than optimal path.",
        ),
        RecoveryOption(
            action="repair",
            expectedResale=_rc(repair_resale),
            processingCost=_rc(repair_cost),
            netValue=_rc(repair_resale - repair_cost),
            note=(
                "Parts replacement restores certified refurbished value."
                if 5 <= sev <= 7
                else "Repair cost exceeds likely post-repair market value."
                if sev > 7
                else "Unnecessary bench repair for minor cosmetic condition."
            ),
        ),
        RecoveryOption(
            action="recycle",
            expectedResale=_rc(recycle_resale),
            processingCost=_rc(recycle_cost),
            netValue=_rc(recycle_resale - recycle_cost),
            note="Severe damage makes component salvage the highest net return." if sev >= 8 else "Salvage value only — retain as fallback if unit fails QA.",
        ),
    ]
    return sorted(opts, key=lambda o: o.netValue, reverse=True)


def route_status(
    eligibility: EligibilityResult,
    fraud: FraudResult,
    damage: DamageResult,
    video_analysis: Optional[VideoAnalysisResult] = None,
) -> CaseStatus:
    if eligibility.verdict == "not_eligible":
        return "rejected"
    if fraud.level == "high":
        return "held"
    video_needs_review = bool(
        video_analysis is not None
        and (
            video_analysis.source == "mock_fallback"
            or video_analysis.aiGeneratedSuspected
            or not video_analysis.unboxingContinuous
            or not video_analysis.matchesClaim
            or not video_analysis.productMatchesInvoice
            or not video_analysis.productPresent
        )
    )
    if (
        fraud.level == "medium"
        or eligibility.verdict == "needs_review"
        or damage.source == "mock_fallback"
        or not damage.descriptionMatchesImage
        or not damage.productMatchesInvoice
        or video_needs_review
    ):
        return "needs_review"
    return "auto_approved"


def _fallback_report(
    order: Order,
    eligibility: EligibilityResult,
    damage: DamageResult,
    fraud: FraudResult,
    best: RecoveryOption,
    status: CaseStatus,
    video_analysis: Optional[VideoAnalysisResult] = None,
) -> str:
    sym = "₹" if order.currency == "INR" else "$"
    flag_lines = (
        "\n".join(f"- `{f.code}` (+{f.weight}): {f.detail}" for f in fraud.flags)
        if fraud.flags
        else "- No fraud flags triggered."
    )
    next_step = (
        (
            "Issue replacement/return authorization and queue item for assigned processing bay."
            if eligibility.resolutionMode == "replacement_only"
            else "Generate return label and queue item for assigned processing bay."
        )
        if status == "auto_approved"
        else (
            f"Notify customer with cited policy clause. Note grievance SLA under E-Commerce Rules, 2020: "
            f"acknowledge disputes within {eligibility.grievanceAckHours}h and resolve within "
            f"{eligibility.grievanceResolveDays} days (National Consumer Helpline: consumerhelpline.gov.in)."
        )
        if status == "rejected"
        else (
            f"Complete human verification before releasing replacement/refund "
            f"(grievance SLA: {eligibility.grievanceAckHours}h ack / {eligibility.grievanceResolveDays}d resolve)."
        )
    )
    resolution_text = eligibility.resolutionMode.replace("_", " ")
    statutory_note = (
        " Statutory Rule 6 protection applies (defective/damaged/wrong item)."
        if eligibility.statutoryProtectionApplied
        else ""
    )
    return "\n".join(
        [
            "## Summary",
            f"Invoice `{order.invoiceNumber}` ({order.product}, {sym}{order.price:,.2f}) routed to **{status.replace('_', ' ')}**. Eligibility: **{eligibility.verdict.replace('_', ' ')}** ({resolution_text}).{statutory_note}",
            "",
            "## Evidence",
            f"- Vision inspection: {damage.damageType} (severity **{damage.severity}/10**), claim matches photo: **{'Yes' if damage.descriptionMatchesImage else 'No'}**, product matches invoice: **{'Yes' if damage.productMatchesInvoice else 'No'}**.",
            f"- {damage.summary}",
            *(
                [
                    f"- Video AI check ({video_analysis.source}): risk **{video_analysis.fraudRisk}**, AI-generated suspected: **{'Yes' if video_analysis.aiGeneratedSuspected else 'No'}** ({int(round(video_analysis.aiGeneratedConfidence * 100))}%), continuous unboxing: **{'Yes' if video_analysis.unboxingContinuous else 'No'}**. {video_analysis.summary}"
                ]
                if video_analysis is not None
                else []
            ),
            flag_lines,
            "",
            "## Recommended Action",
            f"**{best.action.replace('_', ' ')}** yields estimated net recovery of **{sym}{best.netValue:,.2f}**. {best.note}",
            "",
            "## Risk Notes",
            (
                f"Fraud score **{fraud.riskScore}/100 ({fraud.level})**"
                + (
                    f" · IsolationForest anomaly **{fraud.anomaly.score}/100** "
                    f"({'outlier' if fraud.anomaly.isAnomaly else 'normal'}; top: "
                    + ", ".join(f"{ft.label}" for ft in fraud.anomaly.topFeatures[:2])
                    + "). "
                    if fraud.anomaly
                    else ". "
                )
                + f"Policy reference: {eligibility.policyClause}"
            ),
            "",
            "## Suggested Next Step",
            next_step,
        ]
    )


async def run_decision(
    req: ReturnRequest,
    order: Order,
    eligibility: EligibilityResult,
    damage: DamageResult,
    fraud: FraudResult,
    video_analysis: Optional[VideoAnalysisResult] = None,
) -> tuple[Recommendation, CaseStatus]:
    options = compute_recovery_options(order, damage)
    best = options[0]
    status = route_status(eligibility, fraud, damage, video_analysis=video_analysis)
    confidence = 0.91 if fraud.level == "high" else 0.93 if (damage.descriptionMatchesImage and eligibility.verdict == "eligible") else 0.78

    mode = get_ai_mode()
    report: str | None = None
    report_source = "mock_fallback"

    if mode == "live":
        prompt = json.dumps(
            {
                "order": {
                    "id": order.id,
                    "product": order.product,
                    "price": order.price,
                    "serial": order.serial,
                    "invoiceNumber": order.invoiceNumber,
                    "deliveryDate": order.deliveryDate,
                },
                "reason": req.reason,
                "description": req.description,
                "routedStatus": status,
                "eligibility": eligibility.model_dump(),
                "damage": damage.model_dump(),
                "videoAnalysis": video_analysis.model_dump() if video_analysis else None,
                "fraud": fraud.model_dump(),
                "recommendedAction": best.model_dump(),
                "rankedOptions": [o.model_dump() for o in options],
            },
            indent=2,
        )
        raw = await generate_gemini_content(
            system_prompt=_REPORT_SYSTEM_PROMPT,
            user_prompt=prompt,
            json_mode=False,
            temperature=0.2,
        )
        if raw:
            report = raw
            report_source = "gemini"

    if not report:
        report = (
            (get_mock_report(req.demoScenario) if req.demoScenario else None)
            or _fallback_report(order, eligibility, damage, fraud, best, status, video_analysis=video_analysis)
        )
        report_source = "mock_forced" if mode == "mock_forced" else "mock_fallback"

    rec = Recommendation(
        action=best.action,
        options=options,
        confidence=confidence,
        report=report,
        reportSource=report_source,  # type: ignore[arg-type]
    )
    return rec, status
