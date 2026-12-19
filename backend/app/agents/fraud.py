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

HIGH_VALUE_THRESHOLD = 500.0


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
    existing_cases = [c for c in list_cases() if not c.synthetic]
    flags: list[FraudFlag] = []
    matched_info: MatchedImageInfo | None = None

    # 1. DUPLICATE_IMAGE (+40)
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
        if dup_dist is None:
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

    # 2. DUPLICATE_SERIAL (+35)
    for rec in history:
        if rec.serial == order.serial and rec.orderId != order.id:
            flags.append(
                FraudFlag(
                    code="DUPLICATE_SERIAL",
                    weight=35,
                    detail=f"Serial {order.serial} was previously returned under {rec.orderId} on {rec.date}.",
                )
            )
            break

    # 3. HIGH_RETURN_RATE (+20)
    recent = []
    for rec in history:
        dt = datetime.strptime(rec.date, "%Y-%m-%d").replace(tzinfo=timezone.utc)
        if rec.customerId == order.customerId and rec.orderId != order.id and (now - dt).days <= 90:
            recent.append(rec)
    total_with_this = len(recent) + 1
    rate = total_with_this / order.totalOrdersByCustomer if order.totalOrdersByCustomer > 0 else 0
    if len(recent) >= 3 or (len(recent) >= 2 and rate > 0.3):
        flags.append(
            FraudFlag(
                code="HIGH_RETURN_RATE",
                weight=20,
                detail=f"Customer has {len(recent)} prior return{'s' if len(recent) != 1 else ''} in 90 days ({round(rate * 100)}% of {order.totalOrdersByCustomer} orders including this request).",
            )
        )

    # 4. QUICK_RETURN_HIGH_VALUE (+10)
    delivery_dt = datetime.strptime(order.deliveryDate, "%Y-%m-%d").replace(tzinfo=timezone.utc)
    hours = (now - delivery_dt).total_seconds() / 3600.0
    if hours <= 36 and order.price > HIGH_VALUE_THRESHOLD:
        flags.append(
            FraudFlag(
                code="QUICK_RETURN_HIGH_VALUE",
                weight=10,
                detail=f"High-value item (${order.price:.0f} > ${HIGH_VALUE_THRESHOLD:.0f}) claimed within 24 hours of delivery ({order.deliveryDate}).",
            )
        )

    # 5. CLAIM_PHOTO_MISMATCH (+25)
    if not damage.descriptionMatchesImage:
        flags.append(
            FraudFlag(
                code="CLAIM_PHOTO_MISMATCH",
                weight=25,
                detail="Vision analysis found uploaded photo does not support the customer's written damage claim.",
            )
        )

    # 6. INVOICE_MISMATCH (+30)
    if invoice_mismatch:
        flags.append(
            FraudFlag(
                code="INVOICE_MISMATCH",
                weight=30,
                detail=f'Submitted invoice "{req.invoiceNumber}" does not match order invoice "{order.invoiceNumber}".',
            )
        )

    # 7. SHARED_ADDRESS_CLUSTER (+15)
    cluster = {order.customerId}
    for rec in history:
        if rec.addressId == order.addressId or rec.deviceId == order.deviceId:
            cluster.add(rec.customerId)
    if len(cluster) >= 3:
        flags.append(
            FraudFlag(
                code="SHARED_ADDRESS_CLUSTER",
                weight=15,
                detail=f"Address/device cluster ({order.addressId}) linked across {len(cluster)} distinct accounts with returns.",
            )
        )

    score = min(100, sum(f.weight for f in flags))
    level = "high" if score >= 60 else "medium" if score >= 30 else "low"
    return FraudResult(riskScore=score, level=level, flags=flags, matchedImageInfo=matched_info)
