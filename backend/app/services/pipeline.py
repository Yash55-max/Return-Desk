from __future__ import annotations
from datetime import datetime, timezone
import time
from app.agents.damage import run_damage_inspection
from app.agents.decision import run_decision
from app.agents.eligibility import run_eligibility
from app.agents.fraud import run_fraud_detection
from app.agents.intake import run_intake
from app.models import InvoiceVerificationResult, ReturnCase, ReturnRequest, StageTiming
from app.services.db import allocate_case_id, save_case
from app.services.invoice_verifier import verify_uploaded_invoice_and_resolve_order


class InvoiceVerificationError(Exception):
    def __init__(self, result: InvoiceVerificationResult):
        super().__init__(result.summary)
        self.result = result


async def run_pipeline(req: ReturnRequest) -> ReturnCase:
    timings: list[StageTiming] = []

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

    # Populate request orderId, invoiceNumber, and real customer name from verified invoice/order
    enriched_req = req.model_copy(
        update={
            "orderId": order.id,
            "invoiceNumber": order.invoiceNumber,
        }
    )

    # Stage 1: Intake & perceptual dHash
    t0 = time.perf_counter()
    intake = run_intake(enriched_req)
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

    # Stage 4: Fraud Detection
    t3 = time.perf_counter()
    fraud = run_fraud_detection(
        intake.request,
        intake.order,
        damage,
        intake.image_hashes,
        intake.invoice_mismatch,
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
    if invoice_result.extracted.customerName:
        order = order.model_copy(update={"customerName": invoice_result.extracted.customerName})

    return_case = ReturnCase(
        id=allocate_case_id(),
        createdAt=datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        request=intake.request,
        order=order,
        invoiceVerification=invoice_result,
        eligibility=eligibility,
        damage=damage,
        fraud=fraud,
        recommendation=recommendation,
        status=status,
        imageHashes=intake.image_hashes,
        timings=timings,
    )
    return save_case(return_case)
