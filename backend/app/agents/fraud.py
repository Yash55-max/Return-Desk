from __future__ import annotations
from datetime import datetime, timedelta, timezone
import re
from typing import Optional
from app.models import (
    DamageResult,
    FraudFlag,
    FraudResult,
    InvoiceVerificationResult,
    MatchedImageInfo,
    Order,
    ReturnRequest,
    VideoAnalysisResult,
)
from app.services.anomaly import score_return_anomaly
from app.services.db import get_history, list_cases, list_orders
from app.services.hash import DUPLICATE_HASH_THRESHOLD, hamming_distance

_SENTINEL_HASH = "0000000000000000"


def _norm_serial(value: Optional[str]) -> str:
    if not value:
        return ""
    return re.sub(r"[^A-Z0-9]", "", value.strip().upper())


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _parse_datetime(value: str | None) -> datetime | None:
    if not value:
        return None
    raw = value.strip()
    if not raw:
        return None
    try:
        if len(raw) == 10:
            return datetime.strptime(raw, "%Y-%m-%d").replace(tzinfo=timezone.utc)
        normalized = raw[:-1] + "+00:00" if raw.endswith("Z") else raw
        return _ensure_utc(datetime.fromisoformat(normalized))
    except ValueError:
        return None


def _customer_order_count(customer_id: str, order: Order) -> int:
    db_count = 0
    if customer_id:
        try:
            db_count = sum(
                1 for o in list_orders() if (o.customerId or "").strip() == customer_id
            )
        except Exception:
            db_count = 0
    return max(order.totalOrdersByCustomer, db_count, 1)


def run_fraud_detection(
    req: ReturnRequest,
    order: Order,
    damage: DamageResult,
    image_hashes: list[str],
    invoice_mismatch: bool,
    invoice_verification: Optional[InvoiceVerificationResult] = None,
    now: datetime | None = None,
    video_analysis: Optional[VideoAnalysisResult] = None,
) -> FraudResult:
    now_utc = _ensure_utc(now) if now else datetime.now(timezone.utc)
    history = get_history()
    existing_cases = [c for c in list_cases() if not c.synthetic]
    flags: list[FraudFlag] = []
    matched_info: MatchedImageInfo | None = None

    order_id_norm = (order.id or "").strip().upper()
    customer_id = (req.customerId or order.customerId or "").strip()
    currency = (order.currency or "INR").strip().upper()
    high_val_threshold = 25000.0 if currency == "INR" else 500.0

    # 1. DUPLICATE_IMAGE (+40): matches prior return photo on a different order (including across DIFFERENT users!)
    dup_order_id: str | None = None
    dup_dist: int | None = None
    dup_customer_id: str | None = None
    min_ham_dist: int = 64
    for h in image_hashes:
        if not h or h == _SENTINEL_HASH:
            continue
        for rec in history:
            if (rec.orderId or "").strip().upper() == order_id_norm:
                continue
            for prev in rec.imageHashes:
                if not prev or prev == _SENTINEL_HASH:
                    continue
                d = hamming_distance(h, prev)
                min_ham_dist = min(min_ham_dist, d)
                if d <= DUPLICATE_HASH_THRESHOLD and (dup_dist is None or d < dup_dist):
                    dup_order_id = rec.orderId
                    dup_dist = d
                    dup_customer_id = (rec.customerId or "").strip() or None
        for c in existing_cases:
            c_order_id = (c.order.id if c.order else c.request.orderId) or c.id
            if c_order_id.strip().upper() == order_id_norm:
                continue
            c_cust_id = (c.request.customerId or (c.order.customerId if c.order else "") or "").strip() or None
            for prev in c.imageHashes:
                if not prev or prev == _SENTINEL_HASH:
                    continue
                d = hamming_distance(h, prev)
                min_ham_dist = min(min_ham_dist, d)
                if d <= DUPLICATE_HASH_THRESHOLD and (dup_dist is None or d < dup_dist):
                    dup_order_id = c_order_id
                    dup_dist = d
                    dup_customer_id = c_cust_id

    if dup_order_id is not None and dup_dist is not None:
        cross_account = bool(dup_customer_id and customer_id and dup_customer_id != customer_id)
        matched_info = MatchedImageInfo(
            matchedOrderId=dup_order_id,
            hammingDistance=dup_dist,
            matchedCustomerId=dup_customer_id,
            crossAccount=cross_account,
        )
        dup_detail = (
            f"Cross-account duplicate image detected! Perceptual dHash matched a different user "
            f"({dup_customer_id}) on {dup_order_id} (Hamming distance {dup_dist} <= {DUPLICATE_HASH_THRESHOLD})."
            if cross_account
            else f"Perceptual dHash matched prior claim on {dup_order_id} (Hamming distance {dup_dist} <= {DUPLICATE_HASH_THRESHOLD})."
        )
        flags.append(
            FraudFlag(
                code="DUPLICATE_IMAGE",
                weight=40,
                detail=dup_detail,
            )
        )

    # 1b. DUPLICATE_ORDER_CLAIM (+35): repeat claim against the exact same order ID
    dup_same_order = next(
        (
            c.id
            for c in existing_cases
            if ((c.order.id if c.order else c.request.orderId) or "").strip().upper() == order_id_norm
        ),
        None,
    )
    if not dup_same_order:
        dup_same_order = next(
            (rec.id for rec in history if (rec.orderId or "").strip().upper() == order_id_norm),
            None,
        )
    if dup_same_order and order_id_norm:
        flags.append(
            FraudFlag(
                code="DUPLICATE_ORDER_CLAIM",
                weight=35,
                detail=f"Order {order.id} already has an existing return claim ({dup_same_order}).",
            )
        )

    # 2. INVOICE_PRODUCT_MISMATCH (+40): photo shows a different product than the invoice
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

    # 3b. EMPTY_BOX_DETECTED (+45): vision detects missing/empty box or significant package weight shortfall
    empty_reasons: list[str] = []
    if not damage.productPresentInPhoto or damage.boxLooksEmpty:
        empty_reasons.append("vision inspection indicates empty box or product missing from photo")
    if (
        order.expectedWeightGrams
        and req.packageWeightGrams is not None
        and order.expectedWeightGrams > 0
        and req.packageWeightGrams < order.expectedWeightGrams * 0.70
    ):
        empty_reasons.append(
            f"package weight ({req.packageWeightGrams:.0f}g) is >30% below expected ({order.expectedWeightGrams:.0f}g)"
        )
    if empty_reasons:
        flags.append(
            FraudFlag(
                code="EMPTY_BOX_DETECTED",
                weight=45,
                detail=f"Empty-box indicator: {'; '.join(empty_reasons)}.",
            )
        )

    # 3c. SERIAL_PHOTO_MISMATCH (+40): serial/IMEI read from photo differs from retailer order record
    order_serial_norm = _norm_serial(order.serial)
    photo_serial_norm = _norm_serial(damage.detectedSerial)
    if order_serial_norm and photo_serial_norm and order_serial_norm != photo_serial_norm:
        flags.append(
            FraudFlag(
                code="SERIAL_PHOTO_MISMATCH",
                weight=40,
                detail=(
                    f'Serial/IMEI read from photo ("{damage.detectedSerial}") does not match '
                    f'order record ("{order.serial}").'
                ),
            )
        )

    # 4. DUPLICATE_SERIAL (+35): check both active/prior cases and historical returns
    order_serial = (order.serial or "").strip().upper()
    if order_serial:
        serial_detail: str | None = None
        for c in existing_cases:
            if c.order and (c.order.serial or "").strip().upper() == order_serial:
                serial_detail = f"Serial/IMEI {order.serial} already has an active return claim ({c.id})."
                break
        if not serial_detail:
            for rec in history:
                if (rec.serial or "").strip().upper() == order_serial:
                    serial_detail = f"Serial/IMEI {order.serial} was previously returned under {rec.orderId} on {rec.date}."
                    break
        if serial_detail:
            flags.append(
                FraudFlag(
                    code="DUPLICATE_SERIAL",
                    weight=35,
                    detail=serial_detail,
                )
            )

    # 5. HIGH_RETURN_RATE (+20): >= 3 prior returns in 90 days or > 30% return rate (with >= 2 prior)
    prior_count = 0
    return_rate = 0.0
    if customer_id:
        cutoff_90 = now_utc - timedelta(days=90)
        recent_order_ids: set[str] = set()
        for rec in history:
            if (rec.customerId or "").strip() != customer_id:
                continue
            rec_oid = (rec.orderId or "").strip().upper()
            if not rec_oid or rec_oid == order_id_norm:
                continue
            rec_dt = _parse_datetime(rec.date)
            if rec_dt and rec_dt >= cutoff_90:
                recent_order_ids.add(rec_oid)
        for c in existing_cases:
            c_cust = (c.request.customerId or (c.order.customerId if c.order else "") or "").strip()
            if c_cust != customer_id:
                continue
            c_oid = ((c.order.id if c.order else c.request.orderId) or c.id).strip().upper()
            if c_oid == order_id_norm:
                continue
            c_dt = _parse_datetime(c.createdAt)
            if c_dt and c_dt >= cutoff_90:
                recent_order_ids.add(c_oid)

        prior_count = len(recent_order_ids)
        total_orders = _customer_order_count(customer_id, order)
        return_rate = (prior_count + 1) / total_orders
        if prior_count >= 3 or (prior_count >= 2 and return_rate > 0.30):
            flags.append(
                FraudFlag(
                    code="HIGH_RETURN_RATE",
                    weight=20,
                    detail=(
                        f"Customer account has {prior_count} prior return claim(s) in 90 days "
                        f"({round(return_rate * 100)}% of {total_orders} orders including this request)."
                    ),
                )
            )

    # 5b. WARRANTY_ABUSE (+25): repeat warranty claims, claim near expiry, or physical damage claimed as defect/warranty
    warranty_reasons: list[str] = []
    if customer_id and req.reason in ("warranty", "defective"):
        cutoff_365 = now_utc - timedelta(days=365)
        prior_warranty = 0
        for rec in history:
            if (rec.customerId or "").strip() == customer_id and rec.reason in ("warranty", "defective"):
                rec_dt = _parse_datetime(rec.date)
                if rec_dt and rec_dt >= cutoff_365:
                    prior_warranty += 1
        for c in existing_cases:
            c_cust = (c.request.customerId or (c.order.customerId if c.order else "") or "").strip()
            if c_cust == customer_id and c.request.reason in ("warranty", "defective"):
                c_dt = _parse_datetime(c.createdAt)
                if c_dt and c_dt >= cutoff_365:
                    prior_warranty += 1
        if prior_warranty >= 2:
            warranty_reasons.append(f"{prior_warranty} prior warranty/defect claims in 12 months")

    if req.reason in ("warranty", "defective"):
        pur_dt = _parse_datetime(order.purchaseDate)
        if pur_dt and order.warrantyMonths > 0:
            expiry_dt = pur_dt + timedelta(days=int(round(order.warrantyMonths * 30.44)))
            days_left = (expiry_dt.date() - now_utc.date()).days
            if 0 <= days_left <= 30:
                warranty_reasons.append(f"claim filed {days_left} day(s) before warranty expiry")

        if damage.damageType in ("crack", "dent", "water", "burn") and damage.severity >= 4:
            warranty_reasons.append(
                f"physical/accidental damage ({damage.damageType}, severity {damage.severity}/10) claimed under {req.reason}"
            )

    if warranty_reasons:
        flags.append(
            FraudFlag(
                code="WARRANTY_ABUSE",
                weight=25,
                detail=f"Warranty abuse indicator: {'; '.join(warranty_reasons)}.",
            )
        )

    # 6. QUICK_RETURN_HIGH_VALUE (+10)
    delivery_dt = _parse_datetime(order.deliveryDate)
    hours_since_delivery = 72.0
    if delivery_dt is not None:
        hours_since_delivery = (now_utc - delivery_dt).total_seconds() / 3600.0
        if -24.0 <= hours_since_delivery <= 36.0 and order.price > high_val_threshold:
            sym = "₹" if currency == "INR" else "$"
            flags.append(
                FraudFlag(
                    code="QUICK_RETURN_HIGH_VALUE",
                    weight=10,
                    detail=f"High-value item ({sym}{order.price:,.0f} > {sym}{high_val_threshold:,.0f}) claimed within 24 hours of delivery ({order.deliveryDate}).",
                )
            )

    # 7. INVOICE_MISMATCH (+30)
    if invoice_mismatch:
        entered = (req.invoiceNumber or req.orderId or "").strip() or "(none)"
        flags.append(
            FraudFlag(
                code="INVOICE_MISMATCH",
                weight=30,
                detail=f'Entered invoice "{entered}" differs from verified invoice "{order.invoiceNumber}".',
            )
        )

    # 7b. INVOICE_TAMPERED (+35): GST/total math error, PDF editor metadata, or purchase date after delivery
    tamper_flags = list(invoice_verification.tamperFlags) if invoice_verification else []
    if tamper_flags:
        flags.append(
            FraudFlag(
                code="INVOICE_TAMPERED",
                weight=35,
                detail=f"Invoice tamper check(s) failed: {'; '.join(tamper_flags)}",
            )
        )

    # 8. SHARED_ADDRESS_CLUSTER (+15): same address/device across >= 3 distinct accounts with returns
    order_addr = (order.addressId or "").strip()
    order_dev = (order.deviceId or "").strip()
    if order_addr or order_dev:
        cluster_customers: set[str] = set()
        if customer_id:
            cluster_customers.add(customer_id)
        for rec in history:
            if (order_addr and (rec.addressId or "").strip() == order_addr) or (
                order_dev and (rec.deviceId or "").strip() == order_dev
            ):
                if rec.customerId and rec.customerId.strip():
                    cluster_customers.add(rec.customerId.strip())
        for c in existing_cases:
            if not c.order:
                continue
            if (order_addr and (c.order.addressId or "").strip() == order_addr) or (
                order_dev and (c.order.deviceId or "").strip() == order_dev
            ):
                cid = (c.request.customerId or c.order.customerId or "").strip()
                if cid:
                    cluster_customers.add(cid)
        if len(cluster_customers) >= 3:
            cluster_label = order_addr or order_dev
            flags.append(
                FraudFlag(
                    code="SHARED_ADDRESS_CLUSTER",
                    weight=15,
                    detail=f"Address/device cluster ({cluster_label}) linked across {len(cluster_customers)} distinct accounts with returns.",
                )
            )

    # 8b. Video Proof Fraud & AI-Generated Detection flags (from Gemini video forensics)
    if video_analysis is not None:
        if video_analysis.aiGeneratedSuspected:
            conf_pct = int(round(video_analysis.aiGeneratedConfidence * 100))
            artifacts_note = (
                f" Clues: {'; '.join(video_analysis.aiArtifacts[:3])}."
                if video_analysis.aiArtifacts
                else ""
            )
            flags.append(
                FraudFlag(
                    code="VIDEO_AI_GENERATED",
                    weight=40,
                    detail=f"Video proof looks AI-generated or synthetic ({conf_pct}% confidence).{artifacts_note}",
                )
            )

        if not video_analysis.unboxingContinuous or video_analysis.tamperingIndicators:
            tamper_note = (
                "; ".join(video_analysis.tamperingIndicators[:3])
                if video_analysis.tamperingIndicators
                else "suspicious jump cuts or non-continuous unboxing"
            )
            flags.append(
                FraudFlag(
                    code="VIDEO_TAMPERED_OR_CUT",
                    weight=35,
                    detail=f"Video tampering indicator: {tamper_note}.",
                )
            )

        if not video_analysis.matchesClaim or not video_analysis.productMatchesInvoice:
            mismatch_parts: list[str] = []
            if not video_analysis.matchesClaim:
                mismatch_parts.append("video does not match customer's claim")
            if not video_analysis.productMatchesInvoice:
                mismatch_parts.append(
                    f'video shows "{video_analysis.detectedProduct or "a different product"}" instead of "{order.product}"'
                )
            flags.append(
                FraudFlag(
                    code="VIDEO_CLAIM_MISMATCH",
                    weight=30,
                    detail=f"Video mismatch: {'; '.join(mismatch_parts)}.",
                )
            )

        if not video_analysis.productPresent and not any(f.code == "EMPTY_BOX_DETECTED" for f in flags):
            flags.append(
                FraudFlag(
                    code="EMPTY_BOX_DETECTED",
                    weight=45,
                    detail="Empty-box indicator: product is not visible in the uploaded video proof.",
                )
            )

        vid_serial_norm = _norm_serial(video_analysis.detectedSerial)
        if (
            order_serial_norm
            and vid_serial_norm
            and order_serial_norm != vid_serial_norm
            and not any(f.code == "SERIAL_PHOTO_MISMATCH" for f in flags)
        ):
            flags.append(
                FraudFlag(
                    code="SERIAL_PHOTO_MISMATCH",
                    weight=40,
                    detail=(
                        f'Serial/IMEI read from video ("{video_analysis.detectedSerial}") does not match '
                        f'order record ("{order.serial}").'
                    ),
                )
            )

    # 9. Explainable Isolation Forest Anomaly Score (advisory — rules remain primary decision)
    price_inr = order.price * 85.0 if currency == "USD" else order.price
    hard_mismatch_count = sum(
        1
        for flag_code in (
            "INVOICE_PRODUCT_MISMATCH",
            "CLAIM_PHOTO_MISMATCH",
            "EMPTY_BOX_DETECTED",
            "SERIAL_PHOTO_MISMATCH",
            "INVOICE_TAMPERED",
            "INVOICE_MISMATCH",
            "VIDEO_AI_GENERATED",
            "VIDEO_TAMPERED_OR_CUT",
            "VIDEO_CLAIM_MISMATCH",
        )
        if any(f.code == flag_code for f in flags)
    )
    anomaly = score_return_anomaly(
        order_price_inr=price_inr,
        hours_since_delivery=max(0.0, hours_since_delivery),
        prior_returns_90d=prior_count,
        return_rate=return_rate,
        damage_severity=damage.severity,
        min_image_hamming_distance=min_ham_dist,
        missing_parts_count=len(damage.missingParts),
        hard_mismatch_count=hard_mismatch_count,
    )

    score = min(100, sum(f.weight for f in flags))
    level = "high" if score >= 60 else "medium" if score >= 30 else "low"
    return FraudResult(
        riskScore=score,
        level=level,
        flags=flags,
        matchedImageInfo=matched_info,
        anomaly=anomaly,
    )
