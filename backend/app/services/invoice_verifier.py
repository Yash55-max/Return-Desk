from __future__ import annotations
import base64
from datetime import datetime, timedelta, timezone
from io import BytesIO
import json
import re
from typing import Optional
from pypdf import PdfReader
from app.models import (
    ExtractedInvoiceData,
    InvoiceFieldCheck,
    InvoiceVerificationResult,
    Order,
)
from app.services.ai import generate_gemini_content, parse_data_url
from app.services.db import find_order_by_id, find_order_by_invoice

_SYSTEM_PROMPT = """You are an invoice verification OCR extractor for a retail returns system.
Read the attached invoice (image or PDF) and extract ONLY strict JSON matching:
{
  "invoiceNumber": string | null,
  "orderId": string | null,
  "customerName": string | null,
  "serial": string | null,
  "product": string | null,
  "subtotal": number | null,
  "gstAmount": number | null,
  "gstRate": number | null,
  "totalAmount": number | null,
  "currency": "INR" | "USD",
  "purchaseDate": string | null
}
Rules:
- Extract EXACTLY what is printed on the document. Do NOT guess or invent values.
- For Indian rupee invoices (₹), convert Indian comma formats like ₹11,50,000.00 to numeric 1150000.00 and set currency="INR".
- For serial, extract either Serial no. or IMEI.
- Output purchaseDate as YYYY-MM-DD when readable.
- Output strict JSON only."""

_TAMPER_EDITORS = (
    "photoshop",
    "canva",
    "illustrator",
    "gimp",
    "inkscape",
    "libreoffice",
    "microsoft word",
    "ilovepdf",
    "sejda",
    "pdfescape",
    "foxit phantom",
    "acrobat pro",
    "snapseed",
    "picsart",
)


def _parse_pdf_date(raw: Optional[str]) -> Optional[datetime]:
    if not raw:
        return None
    m = re.search(r"(\d{4})(\d{2})(\d{2})(\d{2})?(\d{2})?(\d{2})?", str(raw))
    if not m:
        return None
    try:
        year, month, day = int(m.group(1)), int(m.group(2)), int(m.group(3))
        hour = int(m.group(4) or 0)
        minute = int(m.group(5) or 0)
        second = int(m.group(6) or 0)
        return datetime(year, month, day, hour, minute, second, tzinfo=timezone.utc)
    except ValueError:
        return None


def detect_invoice_tampering(
    extracted: ExtractedInvoiceData,
    order: Order,
    now: Optional[datetime] = None,
) -> list[str]:
    flags: list[str] = []
    now_utc = now or datetime.now(timezone.utc)

    # 1. GST / subtotal arithmetic check
    if extracted.totalAmount is not None:
        if extracted.totalAmount <= 0:
            flags.append(f"Invoice total ({extracted.totalAmount}) is zero or negative.")
        if extracted.subtotal is not None and extracted.gstAmount is not None:
            expected_total = float(extracted.subtotal) + float(extracted.gstAmount)
            if abs(expected_total - float(extracted.totalAmount)) > 1.0:
                flags.append(
                    f"GST arithmetic mismatch: subtotal ({extracted.subtotal:,.2f}) + GST ({extracted.gstAmount:,.2f}) = {expected_total:,.2f}, but total shows {extracted.totalAmount:,.2f}."
                )
        elif extracted.subtotal is not None and extracted.gstRate is not None:
            rate = float(extracted.gstRate)
            rate_frac = rate / 100.0 if rate > 1.0 else rate
            expected_total = float(extracted.subtotal) * (1.0 + rate_frac)
            if abs(expected_total - float(extracted.totalAmount)) > 1.5:
                flags.append(
                    f"GST rate arithmetic mismatch: subtotal ({extracted.subtotal:,.2f}) at {round(rate_frac * 100, 1)}% GST = {expected_total:,.2f}, but total shows {extracted.totalAmount:,.2f}."
                )

    # 2. PDF metadata editor & post-creation modification check
    meta_text = " ".join(
        str(x) for x in (extracted.pdfProducer, extracted.pdfCreator) if x
    ).lower()
    for editor in _TAMPER_EDITORS:
        if editor in meta_text:
            flags.append(
                f"PDF metadata indicates editing software ({extracted.pdfProducer or extracted.pdfCreator})."
            )
            break

    created_dt = _parse_pdf_date(extracted.pdfCreatedAt)
    modified_dt = _parse_pdf_date(extracted.pdfModifiedAt)
    if created_dt and modified_dt and (modified_dt - created_dt) > timedelta(days=1):
        flags.append(
            f"PDF modified ({modified_dt.strftime('%Y-%m-%d')}) after original creation ({created_dt.strftime('%Y-%m-%d')})."
        )

    # 3. Purchase/invoice date after delivery date or in the future
    if extracted.purchaseDate:
        try:
            pur_dt = datetime.strptime(extracted.purchaseDate[:10], "%Y-%m-%d").replace(tzinfo=timezone.utc)
            if pur_dt.date() > (now_utc.date() + timedelta(days=1)):
                flags.append(f"Invoice date ({extracted.purchaseDate}) is in the future.")
            if order.deliveryDate:
                del_dt = datetime.strptime(order.deliveryDate[:10], "%Y-%m-%d").replace(tzinfo=timezone.utc)
                if pur_dt.date() > del_dt.date():
                    flags.append(
                        f"Invoice date ({extracted.purchaseDate}) is after order delivery date ({order.deliveryDate})."
                    )
        except ValueError:
            pass

    return flags


def _extract_json(raw: str) -> dict:
    cleaned = re.sub(r"^```json\s*|\s*```$", "", raw.strip(), flags=re.IGNORECASE)
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start != -1 and end > start:
        cleaned = cleaned[start : end + 1]
    return json.loads(cleaned)


def _norm(val: Optional[str]) -> str:
    if not val:
        return ""
    return re.sub(r"\s+", " ", val.strip()).upper()


def _fmt_money(amount: float, currency: str) -> str:
    if currency.upper() == "INR":
        return f"₹{amount:,.2f}"
    return f"${amount:,.2f}"


def _parse_date(text: str) -> Optional[str]:
    iso = re.search(r"(\d{4}-\d{2}-\d{2})", text)
    if iso:
        return iso.group(1)
    dmy = re.search(r"(\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4})", text)
    if dmy:
        for fmt in ("%d %b %Y", "%d %B %Y"):
            try:
                return datetime.strptime(dmy.group(1), fmt).strftime("%Y-%m-%d")
            except ValueError:
                pass
    return None


def _parse_text_fields(text: str) -> ExtractedInvoiceData:
    # Support both INV-YYYY-NNNN(-NN) and short dataset IDs like INV-001
    inv_match = re.search(r"\b(INV-(?:\d{4}-)?\d+(?:-\d+)?)\b", text, re.IGNORECASE)
    ord_match = re.search(r"\b(ORD-\d+)\b", text, re.IGNORECASE)
    sn_match = re.search(r"(?:Serial\s*no\.?|IMEI)\s*:\s*([A-Z0-9-]+)", text, re.IGNORECASE)

    # Support Indian ₹ totals (e.g. ₹11,50,000.00) and USD $ totals
    currency = "INR" if ("₹" in text or "INR" in text or "Rupees" in text) else "USD"
    total_match = re.search(
        r"\bTotal\s*[:₹$]?\s*(?:₹|\$|Rs\.?)?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)",
        text,
        re.IGNORECASE,
    )
    if not total_match:
        total_match = re.search(
            r"(?:TOTAL(?:\s+PAID)?|AMOUNT\s+DUE|GRAND\s+TOTAL)\s*[:₹$]?\s*(?:₹|\$)?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)",
            text,
            re.IGNORECASE,
        )
    amount = float(total_match.group(1).replace(",", "")) if total_match else None

    subtotal_match = re.search(
        r"\bSub\s*-?\s*total\s*[:₹$]?\s*(?:₹|\$|Rs\.?)?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)",
        text,
        re.IGNORECASE,
    )
    subtotal = float(subtotal_match.group(1).replace(",", "")) if subtotal_match else None

    gst_match = re.search(
        r"\b(?:GST|CGST\s*\+\s*SGST|Tax)(?:\s*\(\s*\d+(?:\.\d+)?%\s*\))?\s*[:₹$]?\s*(?:₹|\$|Rs\.?)?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)",
        text,
        re.IGNORECASE,
    )
    gst_amount = float(gst_match.group(1).replace(",", "")) if gst_match else None

    gst_rate_match = re.search(r"\bGST\s*\(\s*(\d+(?:\.\d+)?)\s*%\s*\)", text, re.IGNORECASE)
    gst_rate = float(gst_rate_match.group(1)) / 100.0 if gst_rate_match else None

    # Extract product name from GST table row or line after "Phone: ..."
    product: Optional[str] = None
    prod_row = re.search(r"Taxable\s+value\s*\n\s*(.+?)\s+\d+\s+[₹$]", text, re.IGNORECASE)
    if prod_row:
        product = prod_row.group(1).strip()

    # Customer name (ignore literal placeholder "Customer name")
    customer_name: Optional[str] = None
    billed = re.search(r"(?:Billed\s+to|BILL\s+TO)\s*\n\s*([^\n]+)", text, re.IGNORECASE)
    if billed:
        candidate = billed.group(1).strip()
        if candidate.lower() != "customer name":
            customer_name = candidate

    return ExtractedInvoiceData(
        invoiceNumber=inv_match.group(1).upper() if inv_match else None,
        orderId=(ord_match.group(1).upper() if ord_match else (inv_match.group(1).upper() if inv_match else None)),
        serial=sn_match.group(1).upper() if sn_match else None,
        product=product,
        subtotal=subtotal,
        gstAmount=gst_amount,
        gstRate=gst_rate,
        totalAmount=amount,
        currency=currency,
        customerName=customer_name,
        purchaseDate=_parse_date(text),
    )


async def extract_invoice_data(
    invoice_data_url: str,
    invoice_file_name: Optional[str] = None,
) -> tuple[ExtractedInvoiceData, str]:
    parsed = parse_data_url(invoice_data_url)
    if not parsed:
        return ExtractedInvoiceData(), "mock_fallback"

    mime_type, b64_data = parsed

    # 1. Plain text
    if mime_type.startswith("text/"):
        text = base64.b64decode(b64_data).decode("utf-8", errors="ignore")
        return _parse_text_fields(text), "pdf_text"

    # 2. PDF: extract text & metadata deterministically with pypdf
    if mime_type == "application/pdf":
        try:
            reader = PdfReader(BytesIO(base64.b64decode(b64_data)))
            meta = reader.metadata or {}
            pdf_meta = {
                "pdfProducer": str(meta.get("/Producer")) if meta.get("/Producer") else None,
                "pdfCreator": str(meta.get("/Creator")) if meta.get("/Creator") else None,
                "pdfCreatedAt": str(meta.get("/CreationDate")) if meta.get("/CreationDate") else None,
                "pdfModifiedAt": str(meta.get("/ModDate")) if meta.get("/ModDate") else None,
            }
            pdf_text = "\n".join((page.extract_text() or "") for page in reader.pages).strip()
            if len(pdf_text) > 20:
                extracted = _parse_text_fields(pdf_text).model_copy(update=pdf_meta)
                if extracted.invoiceNumber and extracted.totalAmount is not None:
                    return extracted, "pdf_text"
        except Exception:
            pass

    # 3. Images / scanned PDFs: live Gemini Vision OCR
    raw = await generate_gemini_content(
        system_prompt=_SYSTEM_PROMPT,
        user_prompt="Extract all invoice fields accurately as strict JSON.",
        media_data_urls=[invoice_data_url],
        json_mode=True,
        temperature=0.0,
    )
    if raw:
        try:
            return ExtractedInvoiceData.model_validate(_extract_json(raw)), "gemini"
        except Exception as exc:
            print(f"[Invoice OCR parse error] {exc}")

    return ExtractedInvoiceData(), "mock_fallback"


def verify_extracted_against_order(
    order: Order,
    extracted: ExtractedInvoiceData,
    source: str,
    file_name: Optional[str] = None,
    submitted_invoice_number: Optional[str] = None,
) -> InvoiceVerificationResult:
    checks: list[InvoiceFieldCheck] = []
    cur = order.currency or extracted.currency or "INR"

    # 1. Invoice Number (required)
    checks.append(
        InvoiceFieldCheck(
            field="invoiceNumber",
            label="Invoice number",
            expected=order.invoiceNumber,
            extracted=extracted.invoiceNumber,
            matched=_norm(extracted.invoiceNumber) == _norm(order.invoiceNumber),
            required=True,
        )
    )

    # 2. Total Paid (required, ±0.5 tolerance for rounding)
    amt_ok = (
        extracted.totalAmount is not None
        and abs(float(extracted.totalAmount) - float(order.price)) <= 0.5
    )
    checks.append(
        InvoiceFieldCheck(
            field="totalAmount",
            label="Total paid",
            expected=_fmt_money(order.price, cur),
            extracted=_fmt_money(extracted.totalAmount, extracted.currency or cur) if extracted.totalAmount is not None else None,
            matched=amt_ok,
            required=True,
        )
    )

    # 3. Serial / IMEI (required when recorded on retailer order)
    sn_required = bool(order.serial and order.serial.strip())
    sn_ok = (not sn_required) or (_norm(extracted.serial) == _norm(order.serial))
    checks.append(
        InvoiceFieldCheck(
            field="serial",
            label="Serial / IMEI",
            expected=order.serial or "Not recorded",
            extracted=extracted.serial,
            matched=sn_ok,
            required=sn_required,
        )
    )

    # 4. Product description (required when present)
    exp_prod = _norm(order.product)
    ext_prod = _norm(extracted.product)
    prod_ok = bool(ext_prod) and (exp_prod in ext_prod or ext_prod in exp_prod)
    checks.append(
        InvoiceFieldCheck(
            field="product",
            label="Product",
            expected=order.product,
            extracted=extracted.product,
            matched=prod_ok,
            required=True,
        )
    )

    # 5. Optional manual typed invoice number cross-check
    if submitted_invoice_number and submitted_invoice_number.strip():
        if _norm(submitted_invoice_number) != _norm(order.invoiceNumber):
            checks.append(
                InvoiceFieldCheck(
                    field="submittedInvoiceNumber",
                    label="Entered invoice #",
                    expected=order.invoiceNumber,
                    extracted=submitted_invoice_number.strip(),
                    matched=False,
                    required=True,
                )
            )

    tamper_flags = detect_invoice_tampering(extracted, order)
    verified = all(c.matched for c in checks if c.required)
    failed = [c.label for c in checks if not c.matched]
    summary = (
        f"Invoice {order.invoiceNumber} verified against retailer DB ({order.product}, {_fmt_money(order.price, cur)})."
        if verified
        else f"Invoice verification failed for {order.invoiceNumber}. Mismatched: {', '.join(failed)}."
    )
    if verified and tamper_flags:
        summary += f" Tamper alerts ({len(tamper_flags)}): {tamper_flags[0]}"
    return InvoiceVerificationResult(
        verified=verified,
        source=source,  # type: ignore[arg-type]
        fileName=file_name,
        summary=summary,
        extracted=extracted,
        checks=checks,
        tamperFlags=tamper_flags,
    )


async def verify_uploaded_invoice_and_resolve_order(
    *,
    invoice_data_url: str,
    invoice_file_name: Optional[str] = None,
    submitted_order_id: Optional[str] = None,
    submitted_invoice_number: Optional[str] = None,
) -> tuple[Optional[Order], InvoiceVerificationResult]:
    extracted, source = await extract_invoice_data(invoice_data_url, invoice_file_name)

    # Resolve retailer DB order STRICTLY from uploaded invoice (fallback to submitted ID if given)
    order: Optional[Order] = None
    if extracted.invoiceNumber:
        order = find_order_by_invoice(extracted.invoiceNumber)
    if not order and extracted.orderId:
        order = find_order_by_id(extracted.orderId)
    if not order and submitted_order_id:
        order = find_order_by_id(submitted_order_id)

    if not order:
        return None, InvoiceVerificationResult(
            verified=False,
            source=source,  # type: ignore[arg-type]
            fileName=invoice_file_name,
            summary=(
                f"Invoice {extracted.invoiceNumber or '(unreadable)'} was not found in the retailer sales database."
            ),
            extracted=extracted,
            checks=[
                InvoiceFieldCheck(
                    field="invoiceNumber",
                    label="Retailer DB lookup",
                    expected="Registered invoice number",
                    extracted=extracted.invoiceNumber or "Not readable",
                    matched=False,
                    required=True,
                )
            ],
        )

    result = verify_extracted_against_order(
        order=order,
        extracted=extracted,
        source=source,
        file_name=invoice_file_name,
        submitted_invoice_number=submitted_invoice_number,
    )
    return order, result
