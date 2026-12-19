from __future__ import annotations
from dataclasses import dataclass
from app.models import Order, ReturnRequest
from app.services.db import find_order_by_id
from app.services.hash import compute_dhash_from_data_url


@dataclass
class IntakeOutput:
    request: ReturnRequest
    order: Order
    image_hashes: list[str]
    invoice_mismatch: bool


def run_intake(req: ReturnRequest) -> IntakeOutput:
    if not req.orderId:
        raise LookupError("Order not found: None")
    order = find_order_by_id(req.orderId)
    if not order:
        raise LookupError(f"Order not found: {req.orderId}")

    submitted_invoice = (req.invoiceNumber or "").strip()
    invoice_mismatch = (
        len(submitted_invoice) > 0
        and submitted_invoice.upper() != order.invoiceNumber.upper()
    )

    image_hashes: list[str] = []
    for data_url in req.imageDataUrls:
        try:
            image_hashes.append(compute_dhash_from_data_url(data_url))
        except Exception:
            image_hashes.append("0000000000000000")

    normalized = req.model_copy(
        update={
            "orderId": order.id,
            "customerId": req.customerId or order.customerId,
            "invoiceNumber": submitted_invoice or None,
        }
    )
    return IntakeOutput(
        request=normalized,
        order=order,
        image_hashes=image_hashes,
        invoice_mismatch=invoice_mismatch,
    )
