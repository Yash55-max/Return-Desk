from __future__ import annotations
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from typing import Optional
from fastapi import Cookie, FastAPI, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response as FastAPIResponse
from app.channels.flipkart import (
    fetch_returns as fetch_flipkart_returns,
    get_channel_status,
    map_flipkart_return_to_order_and_request,
    push_return_decision,
    verify_webhook_signature,
)
from app.config import COOKIE_SECURE, GEMINI_MODEL, get_ai_mode
from app.models import (
    ChannelSyncInfo,
    CustomerRegisterPayload,
    DecisionPatchPayload,
    InvoiceVerifyPayload,
    LockAcquirePayload,
    LoginPayload,
    NotificationsReadPayload,
    RetailerRegisterPayload,
    ReturnRequest,
    SessionUser,
    StaffDecision,
)
from app.services.anomaly import init_anomaly_detector
from app.services.auth import (
    SESSION_COOKIE_NAME,
    DuplicateEmailError,
    authenticate_user,
    create_session_token,
    register_customer,
    register_retailer,
    to_customer_summary,
    verify_session_token,
)
from app.services.db import (
    acquire_edit_lock,
    check_db_health,
    close_db,
    create_customer_notification,
    delete_case_by_id,
    find_case_by_external_return_id,
    get_case_by_id,
    get_edit_lock,
    init_db,
    list_cases,
    list_customer_notifications,
    list_edit_locks,
    list_users_public,
    mark_customer_notifications_read,
    release_edit_lock,
    update_case_channel_sync,
    update_case_decision,
    upsert_order,
)
from app.services.evidence_pack import build_evidence_pack_pdf
from app.services.intelligence import (
    build_fraud_ring_graph,
    build_fraud_scoreboard,
    build_impact_metrics,
    run_all_scenarios_probe,
)
from app.services.invoice_verifier import verify_uploaded_invoice_and_resolve_order
from app.services.pipeline import InvoiceVerificationError, run_pipeline
from app.services.rate_limit import client_ip, enforce_rate_limit


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    init_anomaly_detector()
    try:
        yield
    finally:
        close_db()


app = FastAPI(
    title="ReturnDesk FastAPI Backend",
    version="2.2.0",
    description="Invoice-driven returns inspection, verification, fraud detection, and disposition API backed by PostgreSQL.",
    lifespan=lifespan,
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
    db_ok, db_status = check_db_health()
    return JSONResponse(
        status_code=200 if db_ok else 503,
        content={
            "status": "ok" if db_ok else "degraded",
            "backend": "python-fastapi",
            "database": db_status,
            "aiMode": get_ai_mode(),
            "model": GEMINI_MODEL,
        },
    )


def _set_session_cookie(response: Response, user: SessionUser) -> None:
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


@app.post("/api/auth/login")
def login(payload: LoginPayload, request: Request, response: Response):
    limited = enforce_rate_limit(
        bucket="auth_login",
        subject=client_ip(request),
        limit=10,
        window_seconds=60,
        label="sign in",
    )
    if limited:
        return limited
    user = authenticate_user(payload.email, payload.password, payload.role)
    if not user:
        msg = (
            "Invalid customer credentials. Use a customer account to sign in here."
            if payload.role == "customer"
            else "Invalid retailer credentials. Use a staff operations account to sign in here."
        )
        return JSONResponse(status_code=401, content={"error": msg})

    _set_session_cookie(response, user)
    return {"user": user.model_dump()}


@app.post("/api/auth/register/customer", status_code=201)
def register_customer_endpoint(payload: CustomerRegisterPayload, request: Request, response: Response):
    limited = enforce_rate_limit(
        bucket="auth_register",
        subject=client_ip(request),
        limit=5,
        window_seconds=60,
        label="account sign up",
    )
    if limited:
        return limited
    try:
        user = register_customer(payload)
    except DuplicateEmailError as exc:
        return JSONResponse(status_code=409, content={"error": str(exc)})
    except ValueError as exc:
        return JSONResponse(status_code=422, content={"error": str(exc)})
    _set_session_cookie(response, user)
    return {"user": user.model_dump()}


@app.post("/api/auth/register/retailer", status_code=201)
def register_retailer_endpoint(payload: RetailerRegisterPayload, request: Request, response: Response):
    limited = enforce_rate_limit(
        bucket="auth_register",
        subject=client_ip(request),
        limit=5,
        window_seconds=60,
        label="account sign up",
    )
    if limited:
        return limited
    try:
        user = register_retailer(payload)
    except DuplicateEmailError as exc:
        return JSONResponse(status_code=409, content={"error": str(exc)})
    except ValueError as exc:
        return JSONResponse(status_code=422, content={"error": str(exc)})
    _set_session_cookie(response, user)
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
    _require_user(returndesk_session)
    # Never leak retailer order catalog as customer order history
    return {"orders": []}


@app.post("/api/invoices/verify")
async def verify_invoice(
    payload: InvoiceVerifyPayload,
    request: Request,
    returndesk_session: str | None = Cookie(default=None),
):
    user = _require_user(returndesk_session)
    limited = enforce_rate_limit(
        bucket="invoice_verify",
        subject=user.id or client_ip(request),
        limit=15,
        window_seconds=60,
        label="invoice checks",
    )
    if limited:
        return limited
    _, result = await verify_uploaded_invoice_and_resolve_order(
        invoice_data_url=payload.invoiceDataUrl,
        invoice_file_name=payload.invoiceFileName,
        submitted_order_id=payload.orderId,
        submitted_invoice_number=payload.invoiceNumber,
    )
    return JSONResponse(
        status_code=200 if result.verified else 422,
        content=result.model_dump(),
    )


def _is_global_retailer(user: SessionUser) -> bool:
    return bool(user.isSuperAdmin)


def _notification_recipient(user: SessionUser) -> Optional[str]:
    if user.role == "customer":
        return user.customerId
    if user.role == "retailer":
        return user.id
    return None


@app.get("/api/returns")
def get_returns(returndesk_session: str | None = Cookie(default=None)):
    user = _require_user(returndesk_session)
    all_cases = list_cases()
    if user.role == "retailer":
        if _is_global_retailer(user):
            return {"cases": [c.model_dump() for c in all_cases]}
        scoped = [
            c.model_dump()
            for c in all_cases
            if (c.retailerId and c.retailerId == user.id)
            or (c.retailerEmail and c.retailerEmail.lower() == user.email.lower())
        ]
        return {"cases": scoped}
    own = [to_customer_summary(c) for c in all_cases if c.request.customerId == user.customerId]
    return {"cases": own}


@app.post("/api/returns")
async def create_return(
    payload: ReturnRequest,
    request: Request,
    returndesk_session: str | None = Cookie(default=None),
):
    user = _require_user(returndesk_session)
    limited = enforce_rate_limit(
        bucket="create_return",
        subject=user.id or client_ip(request),
        limit=10,
        window_seconds=60,
        label="new return requests",
    )
    if limited:
        return limited
    if user.role == "customer":
        payload = payload.model_copy(update={"customerId": user.customerId or ""})

    try:
        created = await run_pipeline(payload)
    except InvoiceVerificationError as exc:
        if user.role == "customer" and user.customerId:
            create_customer_notification(
                customer_id=user.customerId,
                case_id=None,
                kind="invoice_blocked",
                title="Invoice verification blocked",
                message=exc.result.summary,
                status="blocked",
            )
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

    summary = to_customer_summary(created)
    if created.request.customerId:
        store_tag = f" ({created.storeName})" if created.storeName else ""
        create_customer_notification(
            customer_id=created.request.customerId,
            case_id=created.id,
            kind="case_created",
            title=f"Return {created.id}{store_tag} · {created.status.replace('_', ' ')}",
            message=f"{summary['product']}: {summary['statusMessage']}",
            status=created.status,
        )
    if created.retailerId:
        create_customer_notification(
            customer_id=created.retailerId,
            case_id=created.id,
            kind="retailer_new_request",
            title=f"New return {created.id} · {created.status.replace('_', ' ')}",
            message=f"{summary['product']} from {created.order.customerName if created.order else created.request.customerId} — risk {created.fraud.riskScore}/100 ({created.fraud.level}).",
            status=created.status,
        )

    return JSONResponse(
        status_code=201,
        content=summary if user.role == "customer" else created.model_dump(),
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
    if user.role == "retailer" and not _is_global_retailer(user):
        owns = (found.retailerId and found.retailerId == user.id) or (
            found.retailerEmail and found.retailerEmail.lower() == user.email.lower()
        )
        if not owns:
            return JSONResponse(status_code=403, content={"error": "Forbidden"})
    return found.model_dump()


@app.patch("/api/returns/{case_id}")
async def patch_return_decision(
    case_id: str,
    payload: DecisionPatchPayload,
    request: Request,
    returndesk_session: str | None = Cookie(default=None),
):
    user = _require_user(returndesk_session)
    if user.role != "retailer":
        return JSONResponse(
            status_code=403,
            content={"error": "Only retailer staff can approve, reject, override, or escalate cases."},
        )
    limited = enforce_rate_limit(
        bucket="case_decision",
        subject=user.id or client_ip(request),
        limit=30,
        window_seconds=60,
        label="case updates",
    )
    if limited:
        return limited

    # Enforce DB hard lock if another retailer is actively editing this case
    existing_lock = get_edit_lock(case_id)
    if existing_lock and existing_lock["lockedById"] != user.id:
        return JSONResponse(
            status_code=423,
            content={
                "error": f"Case {case_id} is currently locked by {existing_lock['lockedByName']} until their edit completes.",
                "code": "RESOURCE_LOCKED",
                "lock": existing_lock,
            },
        )

    acquired, active_lock = acquire_edit_lock(
        resource_id=case_id,
        user_id=user.id,
        user_name=user.name,
        user_email=user.email,
        operation=f"decision:{payload.decision}",
        ttl_seconds=60,
    )
    if not acquired:
        return JSONResponse(
            status_code=423,
            content={
                "error": f"Case {case_id} is currently locked by {active_lock['lockedByName']} until their edit completes.",
                "code": "RESOURCE_LOCKED",
                "lock": active_lock,
            },
        )

    try:
        status_map = {
            "approve": "staff_approved",
            "reject": "rejected",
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

        # Close the loop: push Approve / Reject back to Flipkart / Shopsy Seller API
        if (
            updated.channel in ("flipkart", "shopsy")
            and updated.externalReturnId
            and payload.decision in ("approve", "reject")
        ):
            sync_info = await push_return_decision(
                return_id=updated.externalReturnId,
                channel=updated.channel,
                action=payload.decision,  # type: ignore[arg-type]
                note=payload.note,
            )
            synced_case = update_case_channel_sync(updated.id, sync_info)
            if synced_case:
                updated = synced_case

        cust_summary = to_customer_summary(updated)
        title_map = {
            "approve": f"Return {updated.id} · Refund Request Approved",
            "reject": f"Return {updated.id} · Refund Request Rejected",
            "override": f"Return {updated.id} · Staff overridden ({(payload.overrideAction or updated.recommendation.action).replace('_', ' ')})",
            "escalate": f"Return {updated.id} · Held for verification",
        }
        note_suffix = f" Note: {payload.note.strip()}" if payload.note and payload.note.strip() else ""
        msg_body = (
            f"{cust_summary['product']}: Great news! Your refund/return request has been approved by our returns desk. Follow your prepaid return instructions to send the item back.{note_suffix}"
            if payload.decision == "approve"
            else f"{cust_summary['product']}: {cust_summary['statusMessage']}{note_suffix}"
        )
        target_customer_id = updated.request.customerId or (updated.order.customerId if updated.order else "")
        if target_customer_id:
            create_customer_notification(
                customer_id=target_customer_id,
                case_id=updated.id,
                kind="status_updated",
                title=title_map[payload.decision],
                message=msg_body,
                status=updated.status,
            )
        return updated.model_dump()
    finally:
        release_edit_lock(case_id, user.id, force=False)


@app.get("/api/locks")
def get_all_locks(returndesk_session: str | None = Cookie(default=None)):
    user = _require_user(returndesk_session)
    if user.role != "retailer":
        return JSONResponse(status_code=403, content={"error": "Retailer access required"})
    return {"locks": list_edit_locks()}


@app.get("/api/returns/{case_id}/lock")
def get_case_lock(case_id: str, returndesk_session: str | None = Cookie(default=None)):
    user = _require_user(returndesk_session)
    if user.role != "retailer":
        return JSONResponse(status_code=403, content={"error": "Retailer access required"})
    return {"lock": get_edit_lock(case_id)}


@app.post("/api/returns/{case_id}/lock")
def acquire_case_lock(
    case_id: str,
    request: Request,
    payload: LockAcquirePayload | None = None,
    returndesk_session: str | None = Cookie(default=None),
):
    user = _require_user(returndesk_session)
    if user.role != "retailer":
        return JSONResponse(status_code=403, content={"error": "Retailer access required"})
    limited = enforce_rate_limit(
        bucket="case_lock",
        subject=user.id or client_ip(request),
        limit=30,
        window_seconds=60,
        label="edit lock requests",
    )
    if limited:
        return limited
    if not get_case_by_id(case_id):
        return JSONResponse(status_code=404, content={"error": "Case not found"})
    acquired, lock = acquire_edit_lock(
        resource_id=case_id,
        user_id=user.id,
        user_name=user.name,
        user_email=user.email,
        operation=payload.operation if payload else "editing_case",
        ttl_seconds=90,
    )
    if not acquired:
        return JSONResponse(
            status_code=423,
            content={
                "error": f"Case {case_id} is currently locked by {lock['lockedByName']} until their edit completes.",
                "lock": lock,
            },
        )
    return {"lock": lock}


@app.delete("/api/returns/{case_id}/lock")
def release_case_lock(case_id: str, returndesk_session: str | None = Cookie(default=None)):
    user = _require_user(returndesk_session)
    if user.role != "retailer":
        return JSONResponse(status_code=403, content={"error": "Retailer access required"})
    existing = get_edit_lock(case_id)
    if not existing:
        return {"released": False}
    if existing["lockedById"] != user.id and not user.isSuperAdmin:
        return JSONResponse(
            status_code=403,
            content={"error": f"Only {existing['lockedByName']} or a Super Admin can release this lock."},
        )
    released = release_edit_lock(case_id, user.id, force=bool(user.isSuperAdmin))
    return {"released": released}


@app.get("/api/admin/users")
def admin_list_users(returndesk_session: str | None = Cookie(default=None)):
    user = _require_user(returndesk_session)
    if user.role != "retailer" or not user.isSuperAdmin:
        return JSONResponse(status_code=403, content={"error": "Super Admin access required."})
    return {"users": list_users_public()}


@app.delete("/api/returns/{case_id}")
def admin_delete_case(case_id: str, returndesk_session: str | None = Cookie(default=None)):
    user = _require_user(returndesk_session)
    if user.role != "retailer" or not user.isSuperAdmin:
        return JSONResponse(status_code=403, content={"error": "Super Admin access required."})
    deleted = delete_case_by_id(case_id)
    if not deleted:
        return JSONResponse(status_code=404, content={"error": "Case not found"})
    return {"deleted": True, "caseId": case_id}


@app.get("/api/channels/status")
def channel_status():
    return get_channel_status()


@app.get("/api/intelligence/summary")
def intelligence_summary(returndesk_session: str | None = Cookie(default=None)):
    user = _require_user(returndesk_session)
    if user.role != "retailer":
        return JSONResponse(
            status_code=403,
            content={"error": "Only retailer staff can access Fraud Intelligence."},
        )
    all_cases = list_cases()
    return {
        "scoreboard": build_fraud_scoreboard(all_cases),
        "graph": build_fraud_ring_graph(all_cases),
        "impact": build_impact_metrics(all_cases),
    }


@app.post("/api/intelligence/run-scenarios")
def intelligence_run_scenarios(
    request: Request,
    returndesk_session: str | None = Cookie(default=None),
):
    user = _require_user(returndesk_session)
    if user.role != "retailer":
        return JSONResponse(
            status_code=403,
            content={"error": "Only retailer staff can run scenario checks."},
        )
    limited = enforce_rate_limit(
        bucket="run_scenarios",
        subject=user.id or client_ip(request),
        limit=6,
        window_seconds=60,
        label="scenario runs",
    )
    if limited:
        return limited
    return run_all_scenarios_probe()


@app.get("/api/returns/{case_id}/evidence-pack.pdf")
def download_evidence_pack(
    case_id: str,
    request: Request,
    returndesk_session: str | None = Cookie(default=None),
):
    user = _require_user(returndesk_session)
    if user.role != "retailer":
        return JSONResponse(
            status_code=403,
            content={"error": "Only retailer staff can download marketplace evidence packs."},
        )
    limited = enforce_rate_limit(
        bucket="evidence_pdf",
        subject=user.id or client_ip(request),
        limit=15,
        window_seconds=60,
        label="PDF downloads",
    )
    if limited:
        return limited
    found = get_case_by_id(case_id)
    if not found:
        return JSONResponse(status_code=404, content={"error": "Case not found"})
    pdf_bytes = build_evidence_pack_pdf(found)
    return FastAPIResponse(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="ReturnDesk-Evidence-{found.id}.pdf"'
        },
    )


@app.post("/api/channels/flipkart/sync")
async def sync_flipkart_returns(
    request: Request,
    returndesk_session: str | None = Cookie(default=None),
):
    user = _require_user(returndesk_session)
    if user.role != "retailer":
        return JSONResponse(
            status_code=403,
            content={"error": "Only retailer staff can sync marketplace returns."},
        )
    limited = enforce_rate_limit(
        bucket="channel_sync",
        subject=user.id or client_ip(request),
        limit=5,
        window_seconds=60,
        label="marketplace sync",
    )
    if limited:
        return limited

    items, mode = await fetch_flipkart_returns()
    synced_cases: list[dict] = []
    skipped_ids: list[str] = []

    for item in items:
        ext_id = str(item.get("returnId") or item.get("id") or "").strip()
        if ext_id and find_case_by_external_return_id(ext_id):
            skipped_ids.append(ext_id)
            continue

        order, req = map_flipkart_return_to_order_and_request(item)
        upsert_order(order)
        created = await run_pipeline(req, verified_order=order)
        summary = to_customer_summary(created)
        if created.request.customerId:
            create_customer_notification(
                customer_id=created.request.customerId,
                case_id=created.id,
                kind="case_created",
                title=f"Return {created.id} ({created.channel.title()}) · {created.status.replace('_', ' ')}",
                message=f"{summary['product']}: {summary['statusMessage']}",
                status=created.status,
            )
        synced_cases.append(created.model_dump())

    return {
        "mode": mode,
        "syncedCount": len(synced_cases),
        "skippedCount": len(skipped_ids),
        "skippedIds": skipped_ids,
        "cases": synced_cases,
    }


@app.post("/api/channels/flipkart/webhook")
async def flipkart_webhook(request: Request):
    limited = enforce_rate_limit(
        bucket="channel_webhook",
        subject=client_ip(request),
        limit=30,
        window_seconds=60,
        label="marketplace webhook",
    )
    if limited:
        return limited
    raw_body = await request.body()
    sig = request.headers.get("X-Flipkart-Signature") or request.headers.get("X-Webhook-Signature")
    if not verify_webhook_signature(raw_body, sig):
        return JSONResponse(status_code=401, content={"error": "Invalid webhook signature"})

    try:
        payload = await request.json()
    except Exception:
        return JSONResponse(status_code=400, content={"error": "Invalid JSON body"})

    event_type = str(payload.get("eventType") or payload.get("event") or "return_created").strip().lower()
    item = dict(payload.get("data") or payload.get("returnItem") or payload)
    ext_id = str(item.get("returnId") or item.get("id") or "").strip()

    if "complete" in event_type:
        existing = find_case_by_external_return_id(ext_id) if ext_id else None
        if not existing:
            return JSONResponse(status_code=200, content={"ok": True, "eventType": event_type, "matched": False})
        sync_info = ChannelSyncInfo(
            channel=existing.channel,
            externalReturnId=ext_id,
            mode=get_channel_status()["mode"],  # type: ignore[arg-type]
            lastAction="complete",
            status="synced",
            detail=f"Webhook confirmed {existing.channel.title()} return {ext_id} completed.",
            syncedAt=datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        )
        update_case_channel_sync(existing.id, sync_info)
        return {"ok": True, "eventType": event_type, "caseId": existing.id, "channelSync": sync_info.model_dump()}

    # Default: return_created -> run pipeline automatically
    if ext_id:
        existing = find_case_by_external_return_id(ext_id)
        if existing:
            return JSONResponse(
                status_code=200,
                content={"ok": True, "eventType": event_type, "duplicate": True, "caseId": existing.id},
            )

    order, req = map_flipkart_return_to_order_and_request(item)
    upsert_order(order)
    created = await run_pipeline(req, verified_order=order)
    summary = to_customer_summary(created)
    if created.request.customerId:
        create_customer_notification(
            customer_id=created.request.customerId,
            case_id=created.id,
            kind="case_created",
            title=f"Return {created.id} ({created.channel.title()}) · {created.status.replace('_', ' ')}",
            message=f"{summary['product']}: {summary['statusMessage']}",
            status=created.status,
        )
    return JSONResponse(
        status_code=201,
        content={
            "ok": True,
            "eventType": event_type,
            "caseId": created.id,
            "channel": created.channel,
            "externalReturnId": created.externalReturnId,
            "status": created.status,
            "riskScore": created.fraud.riskScore,
        },
    )


@app.get("/api/notifications")
def get_notifications(returndesk_session: str | None = Cookie(default=None)):
    user = _require_user(returndesk_session)
    recipient = _notification_recipient(user)
    if not recipient:
        return {"notifications": [], "unreadCount": 0}
    items = list_customer_notifications(recipient)
    unread = sum(1 for n in items if not n["isRead"])
    return {"notifications": items, "unreadCount": unread}


@app.post("/api/notifications/read")
def mark_notifications_read(
    payload: NotificationsReadPayload | None = None,
    returndesk_session: str | None = Cookie(default=None),
):
    user = _require_user(returndesk_session)
    recipient = _notification_recipient(user)
    if not recipient:
        return {"updated": 0}
    ids = payload.ids if payload else None
    updated = mark_customer_notifications_read(recipient, ids)
    return {"updated": updated}
