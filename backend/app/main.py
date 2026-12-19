from __future__ import annotations
from datetime import datetime, timezone
from fastapi import Cookie, FastAPI, HTTPException, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from app.config import COOKIE_SECURE, GEMINI_MODEL, get_ai_mode
from app.models import (
    DecisionPatchPayload,
    InvoiceVerifyPayload,
    LoginPayload,
    ReturnRequest,
    SessionUser,
    StaffDecision,
)
from app.services.auth import (
    SESSION_COOKIE_NAME,
    authenticate_user,
    create_session_token,
    to_customer_summary,
    verify_session_token,
)
from app.services.db import (
    find_order_by_id,
    get_case_by_id,
    list_cases,
    list_orders,
    update_case_decision,
)
from app.services.invoice_verifier import verify_uploaded_invoice
from app.services.pipeline import InvoiceVerificationError, run_pipeline

app = FastAPI(
    title="ReturnDesk FastAPI Backend",
    version="2.0.0",
    description="Python FastAPI returns inspection, invoice verification, fraud detection, and disposition API.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://127.0.0.1:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _require_user(session_cookie: str | None) -> SessionUser:
    user = verify_session_token(session_cookie)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required")
    return user


@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "backend": "python-fastapi",
        "aiMode": get_ai_mode(),
        "model": GEMINI_MODEL,
    }


@app.post("/api/auth/login")
def login(payload: LoginPayload, response: Response):
    user = authenticate_user(payload.email, payload.password, payload.role)
    if not user:
        msg = (
            "Invalid customer credentials. Use a customer account to sign in here."
            if payload.role == "customer"
            else "Invalid retailer credentials. Use a staff operations account to sign in here."
        )
        return JSONResponse(status_code=401, content={"error": msg})

    token = create_session_token(user)
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=token,
        httponly=True,
        samesite="lax",
        secure=COOKIE_SECURE,
        path="/",
        max_age=60 * 60 * 12,
    )
    return {"user": user.model_dump()}


@app.post("/api/auth/logout")
def logout(response: Response):
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value="",
        httponly=True,
        samesite="lax",
        path="/",
        max_age=0,
    )
    return {"ok": True}


@app.get("/api/auth/session")
def session(returndesk_session: str | None = Cookie(default=None)):
    user = verify_session_token(returndesk_session)
    return {"user": user.model_dump() if user else None}


@app.get("/api/status")
def status(returndesk_session: str | None = Cookie(default=None)):
    user = _require_user(returndesk_session)
    orders = list_orders()
    if user.role == "customer":
        orders = [o for o in orders if o.customerId == user.customerId]
    return {"orders": [o.model_dump() for o in orders]}


@app.post("/api/invoices/verify")
async def verify_invoice(
    payload: InvoiceVerifyPayload,
    returndesk_session: str | None = Cookie(default=None),
):
    user = _require_user(returndesk_session)
    order = find_order_by_id(payload.orderId)
    if not order:
        return JSONResponse(status_code=404, content={"error": f"Order not found: {payload.orderId}"})
    if user.role == "customer" and order.customerId != user.customerId:
        return JSONResponse(
            status_code=403,
            content={"error": "You can only verify invoices for orders on your own account."},
        )

    result = await verify_uploaded_invoice(
        order=order,
        invoice_data_url=payload.invoiceDataUrl,
        invoice_file_name=payload.invoiceFileName,
        submitted_invoice_number=payload.invoiceNumber,
    )
    return JSONResponse(
        status_code=200 if result.verified else 422,
        content=result.model_dump(),
    )


@app.get("/api/returns")
def get_returns(returndesk_session: str | None = Cookie(default=None)):
    user = _require_user(returndesk_session)
    all_cases = list_cases()
    if user.role == "retailer":
        return {"cases": [c.model_dump() for c in all_cases]}
    own = [to_customer_summary(c) for c in all_cases if c.request.customerId == user.customerId]
    return {"cases": own}


@app.post("/api/returns")
async def create_return(
    payload: ReturnRequest,
    returndesk_session: str | None = Cookie(default=None),
):
    user = _require_user(returndesk_session)
    order = find_order_by_id(payload.orderId)
    if not order:
        return JSONResponse(status_code=404, content={"error": f"Order not found: {payload.orderId}"})

    if user.role == "customer":
        if order.customerId != user.customerId:
            return JSONResponse(
                status_code=403,
                content={"error": "You can only submit returns for orders on your own account."},
            )
        payload = payload.model_copy(update={"customerId": user.customerId or ""})

    try:
        created = await run_pipeline(payload, require_invoice=True)
    except InvoiceVerificationError as exc:
        return JSONResponse(
            status_code=422,
            content={
                "error": exc.result.summary,
                "code": "INVOICE_VERIFICATION_FAILED",
                "invoiceVerification": exc.result.model_dump(),
            },
        )
    except LookupError as exc:
        return JSONResponse(status_code=404, content={"error": str(exc)})

    return JSONResponse(
        status_code=201,
        content=to_customer_summary(created) if user.role == "customer" else created.model_dump(),
    )


@app.get("/api/returns/{case_id}")
def get_return_detail(
    case_id: str,
    returndesk_session: str | None = Cookie(default=None),
):
    user = _require_user(returndesk_session)
    found = get_case_by_id(case_id)
    if not found:
        return JSONResponse(status_code=404, content={"error": "Case not found"})
    if user.role == "customer":
        if found.request.customerId != user.customerId:
            return JSONResponse(status_code=403, content={"error": "Forbidden"})
        return to_customer_summary(found)
    return found.model_dump()


@app.patch("/api/returns/{case_id}")
def patch_return_decision(
    case_id: str,
    payload: DecisionPatchPayload,
    returndesk_session: str | None = Cookie(default=None),
):
    user = _require_user(returndesk_session)
    if user.role != "retailer":
        return JSONResponse(
            status_code=403,
            content={"error": "Only retailer staff can approve, override, or escalate cases."},
        )

    status_map = {
        "approve": "staff_approved",
        "override": "staff_overridden",
        "escalate": "held",
    }
    next_status = status_map[payload.decision]
    decision = StaffDecision(
        status=next_status,  # type: ignore[arg-type]
        action=payload.overrideAction if payload.decision == "override" else None,
        note=payload.note,
        decidedBy=payload.decidedBy or user.title or user.name,
        decidedAt=datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
    )
    updated = update_case_decision(
        case_id=case_id,
        status=next_status,  # type: ignore[arg-type]
        staff_decision=decision,
        override_action=payload.overrideAction if payload.decision == "override" else None,
    )
    if not updated:
        return JSONResponse(status_code=404, content={"error": "Case not found"})
    return updated.model_dump()
