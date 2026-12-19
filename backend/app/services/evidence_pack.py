from __future__ import annotations
import base64
from datetime import datetime, timezone
from io import BytesIO
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import (
    Image as RLImage,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)
from PIL import Image as PILImage
from app.models import ReturnCase


def _fmt_money(amount: float, currency: str) -> str:
    prefix = "INR " if currency.upper() == "INR" else "USD "
    return f"{prefix}{amount:,.2f}"


def _decode_image_buf(data_url: str, max_px: tuple[int, int] = (460, 320)) -> BytesIO | None:
    try:
        if "," not in data_url:
            return None
        _, b64 = data_url.split(",", 1)
        raw = base64.b64decode(b64)
        with PILImage.open(BytesIO(raw)) as im:
            rgb = im.convert("RGB")
            rgb.thumbnail(max_px)
            out = BytesIO()
            rgb.save(out, format="JPEG", quality=85)
            out.seek(0)
            return out
    except Exception:
        return None


def _kv_table(rows: list[list[str]], col_widths: list[float]) -> Table:
    tbl = Table(rows, colWidths=col_widths)
    tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#17191C")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 8.5),
                ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#D4D8DF")),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F6F8FA")]),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("LEFTPADDING", (0, 0), (-1, -1), 6),
                ("RIGHTPADDING", (0, 0), (-1, -1), 6),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
            ]
        )
    )
    return tbl


def build_evidence_pack_pdf(case: ReturnCase) -> bytes:
    buf = BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=14 * mm,
        rightMargin=14 * mm,
        topMargin=14 * mm,
        bottomMargin=14 * mm,
        title=f"ReturnDesk Evidence Pack - {case.id}",
    )
    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "RDTitle",
        parent=styles["Heading1"],
        fontSize=16,
        textColor=colors.HexColor("#17191C"),
        spaceAfter=2,
    )
    sub_style = ParagraphStyle(
        "RDSub",
        parent=styles["Normal"],
        fontSize=8.5,
        textColor=colors.HexColor("#5B6472"),
        spaceAfter=10,
    )
    sec_style = ParagraphStyle(
        "RDSec",
        parent=styles["Heading2"],
        fontSize=11,
        textColor=colors.HexColor("#17191C"),
        spaceBefore=10,
        spaceAfter=4,
    )
    body_style = ParagraphStyle(
        "RDBody",
        parent=styles["Normal"],
        fontSize=8.5,
        leading=12,
        textColor=colors.HexColor("#22262C"),
    )

    currency = (case.order.currency if case.order else "INR") or "INR"
    channel_label = (case.channel or "own_store").replace("_", " ").title()
    gen_ts = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    usable_w = A4[0] - 28 * mm

    story: list = []
    story.append(Paragraph(f"ReturnDesk Marketplace Evidence Pack · {case.id}", title_style))
    story.append(
        Paragraph(
            f"Channel: {channel_label} | External Return ID: {case.externalReturnId or 'N/A'} | "
            f"Status: {case.status.replace('_', ' ').upper()} | Risk: {case.fraud.riskScore}/100 ({case.fraud.level.upper()}) | "
            f"Generated: {gen_ts}",
            sub_style,
        )
    )

    # 1. Order & Claim Summary
    story.append(Paragraph("1. Order & Claim Summary", sec_style))
    order_rows = [
        ["Field", "Value", "Field", "Value"],
        [
            "Order ID",
            case.request.orderId or "N/A",
            "Invoice #",
            case.order.invoiceNumber if case.order else (case.request.invoiceNumber or "N/A"),
        ],
        [
            "Product",
            case.order.product if case.order else "N/A",
            "Order Value",
            _fmt_money(case.order.price, currency) if case.order else "N/A",
        ],
        [
            "Customer",
            f"{case.order.customerName if case.order else ''} ({case.request.customerId})",
            "Serial / IMEI",
            (case.order.serial if case.order and case.order.serial else "Not recorded"),
        ],
        [
            "Delivery Date",
            case.order.deliveryDate if case.order else "N/A",
            "Return Reason",
            case.request.reason.replace("_", " ").title(),
        ],
        [
            "Channel Sync",
            f"{case.channelSync.status} ({case.channelSync.lastAction or 'ingested'})" if case.channelSync else "Own store",
            "Address / Device",
            f"{case.order.addressId if case.order else 'N/A'} / {case.order.deviceId if case.order else 'N/A'}",
        ],
    ]
    story.append(_kv_table(order_rows, [28 * mm, 63 * mm, 30 * mm, usable_w - 121 * mm]))
    story.append(Spacer(1, 4))
    story.append(Paragraph(f"<b>Customer claim:</b> {case.request.description}", body_style))

    # 2. Evidence Photos & Perceptual Hash Match
    story.append(Paragraph("2. Visual Evidence & Perceptual dHash Match", sec_style))
    photo_rows = [["Evidence", "Perceptual dHash", "Duplicate Match"]]
    for idx, src in enumerate(case.request.imageDataUrls[:3]):
        dhash = case.imageHashes[idx] if idx < len(case.imageHashes) else "N/A"
        match_txt = (
            f"MATCH{' (CROSS-ACCOUNT: ' + str(case.fraud.matchedImageInfo.matchedCustomerId) + ')' if case.fraud.matchedImageInfo.crossAccount else ''}: "
            f"{case.fraud.matchedImageInfo.matchedOrderId} (Hamming {case.fraud.matchedImageInfo.hammingDistance})"
            if case.fraud.matchedImageInfo
            else "No near-duplicate match"
        )
        img_buf = _decode_image_buf(src, max_px=(240, 150))
        img_cell = RLImage(img_buf, width=42 * mm, height=28 * mm, kind="proportional") if img_buf else Paragraph("Photo unavailable", body_style)
        photo_rows.append([img_cell, dhash, match_txt])
    story.append(_kv_table(photo_rows, [48 * mm, 52 * mm, usable_w - 100 * mm]))
    story.append(Spacer(1, 4))
    story.append(
        Paragraph(
            f"<b>Vision inspection ({case.damage.source}):</b> {case.damage.damageType} · Severity {case.damage.severity}/10 · "
            f"Claim matches photo: {'Yes' if case.damage.descriptionMatchesImage else 'No'} · "
            f"Product matches invoice: {'Yes' if case.damage.productMatchesInvoice else 'No'} · "
            f"Box/item present: {'No (EMPTY BOX)' if (not case.damage.productPresentInPhoto or case.damage.boxLooksEmpty) else 'Yes'} · "
            f"Photo serial/IMEI: {case.damage.detectedSerial or 'Not legible'}. "
            f"{case.damage.summary}",
            body_style,
        )
    )

    # 3. Invoice Verification & Tamper Screening
    story.append(Paragraph("3. Invoice Verification & Tamper Checks", sec_style))
    if case.invoiceVerification:
        inv_rows = [["Field", "Retailer DB", "Invoice Extracted", "Match"]]
        for chk in case.invoiceVerification.checks:
            inv_rows.append([
                chk.label,
                str(chk.expected),
                str(chk.extracted or "Not found"),
                "PASS" if chk.matched else "FAIL",
            ])
        story.append(_kv_table(inv_rows, [36 * mm, 56 * mm, 56 * mm, usable_w - 148 * mm]))
        if case.invoiceVerification.tamperFlags:
            story.append(Spacer(1, 3))
            story.append(
                Paragraph(
                    "<b>Tamper Alerts:</b> " + "; ".join(case.invoiceVerification.tamperFlags),
                    ParagraphStyle("RDTamper", parent=body_style, textColor=colors.HexColor("#B42318")),
                )
            )
    else:
        story.append(Paragraph("Order verified directly via Marketplace Seller API channel sync.", body_style))

    # 4. Fraud Signals & ML Anomaly Score
    story.append(Paragraph("4. Fraud Signals & ML Anomaly Score", sec_style))
    if case.fraud.flags:
        f_rows = [["Flag Code", "Weight", "Detail"]]
        for fl in case.fraud.flags:
            f_rows.append([fl.code, f"+{fl.weight}", Paragraph(fl.detail, body_style)])
        story.append(_kv_table(f_rows, [48 * mm, 18 * mm, usable_w - 66 * mm]))
    else:
        story.append(Paragraph("No rule-based fraud flags triggered (0/100).", body_style))

    if case.fraud.anomaly:
        top_txt = ", ".join(
            f"{ft.label}={ft.value} ({ft.zScore:+.2f}s)" for ft in case.fraud.anomaly.topFeatures
        )
        story.append(Spacer(1, 3))
        story.append(
            Paragraph(
                f"<b>{case.fraud.anomaly.model} anomaly score:</b> {case.fraud.anomaly.score}/100 "
                f"({'OUTLIER' if case.fraud.anomaly.isAnomaly else 'Normal'}) · Top contributing features: {top_txt}",
                body_style,
            )
        )

    # 5. Processing Timeline & Staff Decision
    story.append(Paragraph("5. Processing Timeline & Disposition Decision", sec_style))
    t_rows = [["Stage", "Outcome", "Duration"]]
    for tm in case.timings:
        t_rows.append([tm.label, tm.outcome, f"{tm.durationMs} ms"])
    story.append(_kv_table(t_rows, [40 * mm, usable_w - 66 * mm, 26 * mm]))
    story.append(Spacer(1, 4))
    best_opt = case.recommendation.options[0] if case.recommendation.options else None
    rec_txt = (
        f"Recommended action: {case.recommendation.action.replace('_', ' ').title()} "
        f"(Est. net recovery: {_fmt_money(best_opt.netValue, currency)})"
        if best_opt
        else case.recommendation.action
    )
    decision_txt = (
        f"Staff decision: {case.staffDecision.status.replace('_', ' ').title()} by {case.staffDecision.decidedBy} "
        f"on {case.staffDecision.decidedAt}. Note: {case.staffDecision.note or 'None'}"
        if case.staffDecision
        else "Staff decision: Pending review."
    )
    story.append(Paragraph(f"<b>{rec_txt}</b><br/>{decision_txt}", body_style))

    doc.build(story)
    return buf.getvalue()
