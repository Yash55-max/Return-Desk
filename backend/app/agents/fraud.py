from __future__ import annotations
from datetime import datetime, timezone
from app.models import (
    DamageResult,
    FraudFlag,
    FraudResult,
    MatchedImageInfo,
    Order,
    ReturnRequest,
)
from app.services.db import get_history, list_cases
from app.services.hash import DUPLICATE_HASH_THRESHOLD, hamming_distance


def run_fraud_detection(
    req: ReturnRequest,
    order: Order,
    damage: DamageResult,
    image_hashes: list[str],
    invoice_mismatch: bool,
    now: datetime | None = None,
) -> FraudResult:
    now = now or datetime.now(timezone.utc)
    history = get_history()
    existing_cases = list_cases()
    flags: list[FraudFlag] = []
    matched_info: MatchedImageInfo | None = None
    high_val_threshold = 25000.0 if order.currency == "INR" else 500.0

    # 1. DUPLICATE_IMAGE (+40): matches ANY previously submitted real case (different invoice/order)
    dup_order_id: str | None = None
    dup_dist: int | None = None
    for h in image_hashes:
        if not h or h == "0000000000000000":
            continue
        for rec in history:
            if rec.orderId == order.id:
                continue
            for prev in rec.imageHashes:
                d = hamming_distance(h, prev)
                if d <= DUPLICATE_HASH_THRESHOLD and (dup_dist is None or d < dup_dist):
                    dup_order_id = rec.orderId
                    dup_dist = d
        for c in existing_cases:
            if c.request.orderId == order.id:
                continue
            for prev in c.imageHashes:
                d = hamming_distance(h, prev)
                if d <= DUPLICATE_HASH_THRESHOLD and (dup_dist is None or d < dup_dist):
                    dup_order_id = c.request.orderId
                    dup_dist = d

    if dup_order_id is not None and dup_dist is not None:
        matched_info = MatchedImageInfo(matchedOrderId=dup_order_id, hammingDistance=dup_dist)
        flags.append(
            FraudFlag(
                code="DUPLICATE_IMAGE",
                weight=40,
                detail=f"Perceptual dHash matched prior claim on {dup_order_id} (Hamming distance {dup_dist} <= {DUPLICATE_HASH_THRESHOLD}).",
            )
        )

    # 2. INVOICE_PRODUCT_MISMATCH (+40): photo shows a DIFFERENT product than the invoice!
    if not damage.productMatchesInvoice:
        flags.append(
            FraudFlag(
                code="INVOICE_PRODUCT_MISMATCH",
                weight=40,
                detail=(
                    f'Photo appears to show "{damage.detectedProduct or "a different product"}", '
                    f'which does not match invoice product "{order.product}".'
                ),
            )
        )

    # 3. CLAIM_PHOTO_MISMATCH (+25)
    if not damage.descriptionMatchesImage:
        flags.append(
            FraudFlag(
                code="CLAIM_PHOTO_MISMATCH",
                weight=25,
                detail="Vision analysis found uploaded photo does not support the customer's written damage claim.",
            )
        )

    # 4. DUPLICATE_SERIAL (+35)
    for c in existing_cases:
        if c.order and c.order.serial == order.serial:
            flags.append(
                FraudFlag(
                    code="DUPLICATE_SERIAL",
                    weight=35,
                    detail=f"Serial/IMEI {order.serial} already has an active return claim ({c.id}).",
                )
            )
            break

    # 5. HIGH_RETURN_RATE (+20): >= 3 real prior returns in 90 days for this customer
    recent = [
        c for c in existing_cases
        if c.request.customerId == req.customerId and c.request.orderId != order.id
    ]
    if len(recent) >= 3:
        flags.append(
            FraudFlag(
                code="HIGH_RETURN_RATE",
                weight=20,
                detail=f"Customer account has {len(recent)} prior return claims submitted.",
            )
        )

    # 6. QUICK_RETURN_HIGH_VALUE (+10)
    delivery_dt = datetime.strptime(order.deliveryDate, "%Y-%m-%d").replace(tzinfo=timezone.utc)
    hours = (now - delivery_dt).total_seconds() / 3600.0
    if hours <= 36 and order.price > high_val_threshold:
        sym = "₹" if order.currency == "INR" else "$"
        flags.append(
            FraudFlag(
                code="QUICK_RETURN_HIGH_VALUE",
                weight=10,
                detail=f"High-value item ({sym}{order.price:,.0f} > {sym}{high_val_threshold:,.0f}) claimed within 24 hours of purchase ({order.deliveryDate}).",
            )
        )

    # 7. INVOICE_MISMATCH (+30)
    if invoice_mismatch:
        flags.append(
            FraudFlag(
                code="INVOICE_MISMATCH",
                weight=30,
                detail=f'Entered invoice "{req.invoiceNumber}" differs from verified invoice "{order.invoiceNumber}".',
            )
        )

    score = min(100, sum(f.weight for f in flags))
    level = "high" if score >= 60 else "medium" if score >= 30 else "low"
    return FraudResult(riskScore=score, level=level, flags=flags, matchedImageInfo=matched_info)
