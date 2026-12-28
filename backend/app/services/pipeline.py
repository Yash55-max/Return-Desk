from __future__ import annotations
from datetime import datetime, timezone
import time
from typing import Optional
from app.agents.damage import run_damage_inspection
from app.agents.decision import run_decision
from app.agents.eligibility import run_eligibility
from app.agents.fraud import run_fraud_detection
from app.agents.intake import run_intake
from app.agents.video import run_video_inspection
from app.config import get_channel_mode
from app.models import (
    ChannelSyncInfo,
    InvoiceVerificationResult,
    Order,
    ReturnCase,
    ReturnRequest,
    StageTiming,
)
from app.services.db import allocate_case_id, save_case
from app.services.invoice_verifier import verify_uploaded_invoice_and_resolve_order


class InvoiceVerificationError(Exception):
    def __init__(self, result: InvoiceVerificationResult):
        super().__init__(result.summary)
        self.result = result


async def run_pipeline(
    req: ReturnRequest,
    verified_order: Optional[Order] = None,
) -> ReturnCase:
    timings: list[StageTiming] = []
    order: Optional[Order] = verified_order
    invoice_result: Optional[InvoiceVerificationResult] = None

    if verified_order is not None:
        order = verified_order
        timings.append(
            StageTiming(
                stage="invoice",
                label="Channel Sync",
                durationMs=0,
                outcome=f"{req.channel.title()} · {order.invoiceNumber}",
            )
        )
    else:
        if not req.invoiceDataUrl:
            raise InvoiceVerificationError(
                InvoiceVerificationResult(
                    verified=False,
                    source="mock_fallback",
                    fileName=req.invoiceFileName,
                    summary="Upload your purchase invoice (PDF, PNG, JPG, or TXT) to verify your order.",
                    extracted={},
                    checks=[],
                )
            )

        # Gate 0: Extract data FROM the uploaded invoice & verify against Retailer Sales DB
        t_inv = time.perf_counter()
        order, invoice_result = await verify_uploaded_invoice_and_resolve_order(
            invoice_data_url=req.invoiceDataUrl,
            invoice_file_name=req.invoiceFileName,
            submitted_order_id=req.orderId,
            submitted_invoice_number=req.invoiceNumber,
        )
        timings.append(
            StageTiming(
                stage="invoice",
                label="Invoice Match",
                durationMs=int((time.perf_counter() - t_inv) * 1000),
                outcome=f"Verified · {order.invoiceNumber}" if (order and invoice_result.verified) else "Verification failed",
            )
        )
        if not order or not invoice_result.verified:
            raise InvoiceVerificationError(invoice_result)

    # Preserve any caller-supplied orderId/invoiceNumber mismatch for fraud scoring
    submitted_order_mismatch = bool(
        req.orderId
        and req.orderId.strip().upper()
        not in {order.id.upper(), order.invoiceNumber.upper()}
    )
    enriched_req = req.model_copy(
        update={
            "orderId": order.id,
            "invoiceNumber": (req.invoiceNumber or "").strip() or order.invoiceNumber,
        }
    )

    # Stage 1: Intake & perceptual dHash
    t0 = time.perf_counter()
    intake = run_intake(enriched_req)
    # Preserve marketplace metadata not stored in retailer_orders columns (e.g., expectedWeightGrams, channel)
    if verified_order is not None:
        intake.order = intake.order.model_copy(
            update={
                "channel": verified_order.channel,
                "expectedWeightGrams": verified_order.expectedWeightGrams,
            }
        )
    timings.append(
        StageTiming(
            stage="intake",
            label="Intake & dHash",
            durationMs=int((time.perf_counter() - t0) * 1000),
            outcome=f"{intake.order.invoiceNumber} hashed",
        )
    )

    # Stage 2: Eligibility
    t1 = time.perf_counter()
    eligibility = run_eligibility(intake.order, intake.request)
    passed_count = sum(1 for c in eligibility.checks if c.passed)
    timings.append(
        StageTiming(
            stage="eligibility",
            label="Policy Rules",
            durationMs=int((time.perf_counter() - t1) * 1000),
            outcome=f"{eligibility.verdict.replace('_', ' ')} ({passed_count}/{len(eligibility.checks)})",
        )
    )

    # Stage 3: Gemini Vision Damage & Invoice-Product Match
    t2 = time.perf_counter()
    damage = await run_damage_inspection(intake.request, intake.order)
    prod_note = "product match" if damage.productMatchesInvoice else "WRONG PRODUCT"
    timings.append(
        StageTiming(
            stage="damage",
            label="Vision Inspection",
            durationMs=int((time.perf_counter() - t2) * 1000),
            outcome=f"{damage.damageType} · sev {damage.severity}/10 · {prod_note}",
        )
    )

    # Stage 3b: Gemini Video Proof Fraud & AI-Generated Detection (when videos attached)
    video_analysis = None
    if intake.request.videoDataUrls:
        t_vid = time.perf_counter()
        video_analysis = await run_video_inspection(intake.request, intake.order)
        if video_analysis is not None:
            ai_tag = "AI-SUSPECTED" if video_analysis.aiGeneratedSuspected else "AI-clear"
            timings.append(
                StageTiming(
                    stage="video",
                    label="Video AI Check",
                    durationMs=int((time.perf_counter() - t_vid) * 1000),
                    outcome=f"{video_analysis.fraudRisk} · {ai_tag} ({video_analysis.source})",
                )
            )

    # Stage 4: Fraud Detection
    t3 = time.perf_counter()
    fraud = run_fraud_detection(
        intake.request,
        intake.order,
        damage,
        intake.image_hashes,
        intake.invoice_mismatch or submitted_order_mismatch,
        invoice_verification=invoice_result,
        video_analysis=video_analysis,
    )
    timings.append(
        StageTiming(
            stage="fraud",
            label="Fraud Scoring",
            durationMs=int((time.perf_counter() - t3) * 1000),
            outcome=f"{fraud.level} · {fraud.riskScore}/100",
        )
    )

    # Stage 5: Decision & Staff Report
    t4 = time.perf_counter()
    recommendation, status = await run_decision(
        intake.request,
        intake.order,
        eligibility,
        damage,
        fraud,
        video_analysis=video_analysis,
    )
    sym = "₹" if order.currency == "INR" else "$"
    timings.append(
        StageTiming(
            stage="decision",
            label="Recovery & Report",
            durationMs=int((time.perf_counter() - t4) * 1000),
            outcome=f"{recommendation.action.replace('_', ' ')} · {sym}{recommendation.options[0].netValue:,.0f}",
        )
    )

    # Keep the real customer display name from the uploaded invoice when present
    if invoice_result and invoice_result.extracted.customerName:
        order = order.model_copy(update={"customerName": invoice_result.extracted.customerName})

    channel = req.channel or order.channel or "own_store"
    channel_sync: Optional[ChannelSyncInfo] = None
    if channel in ("flipkart", "shopsy"):
        channel_sync = ChannelSyncInfo(
            channel=channel,
            externalReturnId=req.externalReturnId,
            mode=get_channel_mode(),  # type: ignore[arg-type]
            lastAction="ingested",
            status="pending",
            detail=f"Imported from {channel.title()} Seller API ({get_channel_mode()} mode); awaiting staff decision push-back.",
            syncedAt=datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        )

    return_case = ReturnCase(
        id=allocate_case_id(),
        createdAt=datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        request=intake.request,
        order=order,
        invoiceVerification=invoice_result,
        eligibility=eligibility,
        damage=damage,
        videoAnalysis=video_analysis,
        fraud=fraud,
        recommendation=recommendation,
        status=status,
        imageHashes=intake.image_hashes,
        timings=timings,
        channel=channel,
        externalReturnId=req.externalReturnId,
        channelSync=channel_sync,
        retailerId=order.retailerId,
        retailerEmail=order.retailerEmail,
        storeName=order.storeName,
    )
    return save_case(return_case)
