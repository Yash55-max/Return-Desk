from __future__ import annotations
import json
from typing import Optional
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
from psycopg_pool import ConnectionPool
from app.config import DATA_DIR, DATABASE_URL
from app.models import (
    Action,
    CaseStatus,
    ChannelSyncInfo,
    HistoryReturn,
    Order,
    PolicyReference,
    PolicyRule,
    ReturnCase,
    StaffDecision,
)

_MOCK_RESPONSES: dict = json.loads((DATA_DIR / "mock-responses.json").read_text())
_POOL: Optional[ConnectionPool] = None

SCHEMA_SQL = """
CREATE SEQUENCE IF NOT EXISTS return_case_seq START WITH 1001;
CREATE SEQUENCE IF NOT EXISTS customer_id_seq START WITH 301;
CREATE SEQUENCE IF NOT EXISTS user_id_seq START WITH 101;
CREATE SEQUENCE IF NOT EXISTS notification_id_seq START WITH 1;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('customer', 'retailer')),
  is_super_admin BOOLEAN NOT NULL DEFAULT FALSE,
  phone TEXT,
  customer_id TEXT UNIQUE,
  address TEXT,
  city TEXT,
  state TEXT,
  pincode TEXT,
  business_name TEXT,
  gstin TEXT,
  store_address TEXT,
  title TEXT,
  support_email TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);

CREATE TABLE IF NOT EXISTS retailer_orders (
  id TEXT PRIMARY KEY,
  invoice_number TEXT UNIQUE NOT NULL,
  customer_id TEXT NOT NULL,
  customer_name TEXT NOT NULL,
  customer_email TEXT NOT NULL,
  address_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  product TEXT NOT NULL,
  category TEXT NOT NULL,
  price NUMERIC(12, 2) NOT NULL,
  currency TEXT NOT NULL DEFAULT 'INR',
  purchase_date TEXT NOT NULL,
  delivery_date TEXT NOT NULL,
  serial TEXT NOT NULL,
  warranty_months INTEGER NOT NULL,
  expected_parts JSONB NOT NULL,
  total_orders_by_customer INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS policies (
  category TEXT PRIMARY KEY,
  payload JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS policy_references (
  key TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  source TEXT NOT NULL,
  url TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS statutory_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  payload JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS return_cases (
  id TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL,
  order_id TEXT REFERENCES retailer_orders(id),
  customer_id TEXT NOT NULL,
  status TEXT NOT NULL,
  payload JSONB NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_return_cases_customer_id ON return_cases(customer_id);
CREATE INDEX IF NOT EXISTS idx_return_cases_created_at ON return_cases(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_return_cases_status ON return_cases(status);

CREATE TABLE IF NOT EXISTS return_history (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  address_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  serial TEXT NOT NULL,
  date TEXT NOT NULL,
  product TEXT NOT NULL,
  image_hashes JSONB NOT NULL,
  reason TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS customer_notifications (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL,
  case_id TEXT,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  status TEXT,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_customer_notifications_cust
  ON customer_notifications(customer_id, created_at DESC);

CREATE TABLE IF NOT EXISTS invoice_records (
  invoice_number TEXT PRIMARY KEY,
  source_dataset TEXT NOT NULL,
  invoice_date TEXT NOT NULL,
  image_file TEXT,
  device_label TEXT NOT NULL,
  condition_or_category TEXT,
  subtotal NUMERIC(12, 2) NOT NULL DEFAULT 0,
  gst_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  total NUMERIC(12, 2) NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'INR',
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_invoice_records_dataset ON invoice_records(source_dataset);

ALTER TABLE users ADD COLUMN IF NOT EXISTS is_super_admin BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS edit_locks (
  resource_id TEXT PRIMARY KEY,
  locked_by_id TEXT NOT NULL,
  locked_by_name TEXT NOT NULL,
  locked_by_email TEXT NOT NULL,
  operation TEXT NOT NULL DEFAULT 'editing_case',
  locked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL
);
"""


def _get_pool() -> ConnectionPool:
    global _POOL
    if _POOL is None:
        if not DATABASE_URL:
            raise RuntimeError("DATABASE_URL is not configured in environment or .env.local")
        _POOL = ConnectionPool(conninfo=DATABASE_URL, min_size=1, max_size=10, open=True)
    return _POOL


def init_db() -> None:
    pool = _get_pool()
    orders_raw = json.loads((DATA_DIR / "orders.json").read_text())
    policies_raw = json.loads((DATA_DIR / "policies.json").read_text())
    policy_refs_raw = json.loads((DATA_DIR / "policy_references.json").read_text())
    history_raw = json.loads((DATA_DIR / "history.json").read_text())

    with pool.connection() as conn:
        with conn.cursor() as cur:
            cur.execute(SCHEMA_SQL)

            # Idempotently seed retailer's authorized sales/invoice lookup DB
            for raw in orders_raw:
                o = Order.model_validate(raw)
                cur.execute(
                    """
                    INSERT INTO retailer_orders (
                      id, invoice_number, customer_id, customer_name, customer_email,
                      address_id, device_id, product, category, price, currency,
                      purchase_date, delivery_date, serial, warranty_months,
                      expected_parts, total_orders_by_customer
                    ) VALUES (
                      %s, %s, %s, %s, %s,
                      %s, %s, %s, %s, %s, %s,
                      %s, %s, %s, %s,
                      %s, %s
                    )
                    ON CONFLICT (id) DO NOTHING
                    """,
                    (
                        o.id, o.invoiceNumber, o.customerId, o.customerName, o.customerEmail,
                        o.addressId, o.deviceId, o.product, o.category, o.price, o.currency,
                        o.purchaseDate, o.deliveryDate, o.serial, o.warrantyMonths,
                        Jsonb(o.expectedParts), o.totalOrdersByCustomer,
                    ),
                )

            # Idempotently seed policies (upsert so policy updates sync cleanly)
            for raw in policies_raw:
                p = PolicyRule.model_validate(raw)
                cur.execute(
                    """
                    INSERT INTO policies (category, payload)
                    VALUES (%s, %s)
                    ON CONFLICT (category) DO UPDATE SET payload = EXCLUDED.payload
                    """,
                    (p.category, Jsonb(p.model_dump())),
                )

            # Idempotently seed policy references
            for key, raw_ref in policy_refs_raw.get("references", {}).items():
                ref = PolicyReference.model_validate(raw_ref)
                cur.execute(
                    """
                    INSERT INTO policy_references (key, title, source, url)
                    VALUES (%s, %s, %s, %s)
                    ON CONFLICT (key) DO UPDATE SET
                      title = EXCLUDED.title,
                      source = EXCLUDED.source,
                      url = EXCLUDED.url
                    """,
                    (key, ref.title, ref.source, ref.url),
                )

            # Idempotently seed statutory rules config
            stat_payload = {
                "grievanceAckHours": int(policy_refs_raw.get("grievanceAckHours", 48)),
                "grievanceResolveDays": int(policy_refs_raw.get("grievanceResolveDays", 30)),
                "statutoryNoRefusalReasons": list(
                    policy_refs_raw.get("statutoryNoRefusalReasons", ["defective", "damaged", "wrong_item"])
                ),
            }
            cur.execute(
                """
                INSERT INTO statutory_config (id, payload)
                VALUES (1, %s)
                ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload
                """,
                (Jsonb(stat_payload),),
            )

            # Optional history seed (empty by default — zero fake demo history)
            for raw in history_raw:
                h = HistoryReturn.model_validate(raw)
                cur.execute(
                    """
                    INSERT INTO return_history (
                      id, order_id, customer_id, address_id, device_id,
                      serial, date, product, image_hashes, reason
                    ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    ON CONFLICT (id) DO NOTHING
                    """,
                    (
                        h.id, h.orderId, h.customerId, h.addressId, h.deviceId,
                        h.serial, h.date, h.product, Jsonb(h.imageHashes), h.reason,
                    ),
                )
            # Idempotently seed demo accounts into users table (scrypt hashed)
            from app.services.auth import DEMO_ACCOUNTS, hash_password

            for acc in DEMO_ACCOUNTS:
                cur.execute(
                    """
                    INSERT INTO users (
                      id, email, password_hash, name, role, is_super_admin, customer_id, title, business_name
                    ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                    ON CONFLICT (email) DO UPDATE SET
                      is_super_admin = EXCLUDED.is_super_admin,
                      business_name = COALESCE(EXCLUDED.business_name, users.business_name),
                      title = COALESCE(EXCLUDED.title, users.title)
                    """,
                    (
                        acc["id"],
                        acc["email"].strip().lower(),
                        hash_password(acc["password"]),
                        acc["name"],
                        acc["role"],
                        bool(acc.get("isSuperAdmin", False)),
                        acc.get("customerId"),
                        acc.get("title"),
                        acc.get("businessName"),
                    ),
                )
        conn.commit()


def close_db() -> None:
    global _POOL
    if _POOL is not None:
        _POOL.close()
        _POOL = None


def check_db_health() -> tuple[bool, str]:
    try:
        with _get_pool().connection() as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT 1")
                cur.fetchone()
        return True, "postgresql"
    except Exception as exc:
        return False, f"error: {type(exc).__name__}"


def _row_to_order(row: dict) -> Order:
    return Order(
        id=row["id"],
        invoiceNumber=row["invoice_number"],
        customerId=row["customer_id"],
        customerName=row["customer_name"],
        customerEmail=row["customer_email"],
        addressId=row["address_id"],
        deviceId=row["device_id"],
        product=row["product"],
        category=row["category"],
        price=float(row["price"]),
        currency=row["currency"],
        purchaseDate=row["purchase_date"],
        deliveryDate=row["delivery_date"],
        serial=row["serial"],
        warrantyMonths=int(row["warranty_months"]),
        expectedParts=list(row["expected_parts"]),
        totalOrdersByCustomer=int(row["total_orders_by_customer"]),
    )


def list_orders() -> list[Order]:
    with _get_pool().connection() as conn:
        with conn.cursor(row_factory=dict_row) as cur:
            cur.execute("SELECT * FROM retailer_orders ORDER BY id ASC")
            return [_row_to_order(r) for r in cur.fetchall()]


def upsert_order(order: Order) -> Order:
    with _get_pool().connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO retailer_orders (
                  id, invoice_number, customer_id, customer_name, customer_email,
                  address_id, device_id, product, category, price, currency,
                  purchase_date, delivery_date, serial, warranty_months,
                  expected_parts, total_orders_by_customer
                ) VALUES (
                  %s, %s, %s, %s, %s,
                  %s, %s, %s, %s, %s, %s,
                  %s, %s, %s, %s,
                  %s, %s
                )
                ON CONFLICT (id) DO UPDATE SET
                  product = EXCLUDED.product,
                  price = EXCLUDED.price,
                  delivery_date = EXCLUDED.delivery_date,
                  serial = EXCLUDED.serial
                """,
                (
                    order.id, order.invoiceNumber, order.customerId, order.customerName, order.customerEmail,
                    order.addressId, order.deviceId, order.product, order.category, order.price, order.currency,
                    order.purchaseDate, order.deliveryDate, order.serial, order.warrantyMonths,
                    Jsonb(order.expectedParts), order.totalOrdersByCustomer,
                ),
            )
        conn.commit()
    return order


def update_case_channel_sync(case_id: str, channel_sync: ChannelSyncInfo) -> Optional[ReturnCase]:
    with _get_pool().connection() as conn:
        with conn.cursor(row_factory=dict_row) as cur:
            cur.execute("SELECT payload FROM return_cases WHERE id = %s FOR UPDATE", (case_id,))
            row = cur.fetchone()
            if not row:
                return None
            existing = ReturnCase.model_validate(row["payload"])
            updated = existing.model_copy(update={"channelSync": channel_sync})
            cur.execute(
                "UPDATE return_cases SET payload = %s WHERE id = %s",
                (Jsonb(updated.model_dump()), case_id),
            )
        conn.commit()
    return updated


def find_case_by_external_return_id(external_return_id: str) -> Optional[ReturnCase]:
    target = external_return_id.strip()
    if not target:
        return None
    with _get_pool().connection() as conn:
        with conn.cursor(row_factory=dict_row) as cur:
            cur.execute(
                "SELECT payload FROM return_cases WHERE payload->>'externalReturnId' = %s LIMIT 1",
                (target,),
            )
            row = cur.fetchone()
            return ReturnCase.model_validate(row["payload"]) if row else None


def find_order_by_id(order_id: str) -> Optional[Order]:
    target = order_id.strip().upper()
    with _get_pool().connection() as conn:
        with conn.cursor(row_factory=dict_row) as cur:
            cur.execute(
                "SELECT * FROM retailer_orders WHERE UPPER(id) = %s OR UPPER(invoice_number) = %s LIMIT 1",
                (target, target),
            )
            row = cur.fetchone()
            return _row_to_order(row) if row else None


def find_order_by_invoice(invoice_number: str) -> Optional[Order]:
    target = invoice_number.strip().upper()
    with _get_pool().connection() as conn:
        with conn.cursor(row_factory=dict_row) as cur:
            cur.execute(
                "SELECT * FROM retailer_orders WHERE UPPER(invoice_number) = %s LIMIT 1",
                (target,),
            )
            row = cur.fetchone()
            return _row_to_order(row) if row else None


def get_policy_for_category(category: str) -> PolicyRule:
    with _get_pool().connection() as conn:
        with conn.cursor(row_factory=dict_row) as cur:
            cur.execute("SELECT payload FROM policies WHERE category = %s", (category,))
            row = cur.fetchone()
            if not row:
                cur.execute("SELECT payload FROM policies ORDER BY category ASC LIMIT 1")
                row = cur.fetchone()
            return PolicyRule.model_validate(row["payload"])


def get_policy_references(keys: list[str] | None = None) -> list[PolicyReference]:
    with _get_pool().connection() as conn:
        with conn.cursor(row_factory=dict_row) as cur:
            if not keys:
                cur.execute("SELECT title, source, url FROM policy_references ORDER BY key ASC")
                return [PolicyReference.model_validate(r) for r in cur.fetchall()]
            cur.execute(
                "SELECT key, title, source, url FROM policy_references WHERE key = ANY(%s)",
                (keys,),
            )
            found = {r["key"]: PolicyReference(title=r["title"], source=r["source"], url=r["url"]) for r in cur.fetchall()}
            return [found[k] for k in keys if k in found]


def get_statutory_config() -> dict:
    with _get_pool().connection() as conn:
        with conn.cursor(row_factory=dict_row) as cur:
            cur.execute("SELECT payload FROM statutory_config WHERE id = 1")
            row = cur.fetchone()
            if row:
                return dict(row["payload"])
    return {
        "grievanceAckHours": 48,
        "grievanceResolveDays": 30,
        "statutoryNoRefusalReasons": ["defective", "damaged", "wrong_item"],
    }


def get_history() -> list[HistoryReturn]:
    with _get_pool().connection() as conn:
        with conn.cursor(row_factory=dict_row) as cur:
            cur.execute("SELECT * FROM return_history ORDER BY date DESC")
            return [
                HistoryReturn(
                    id=r["id"],
                    orderId=r["order_id"],
                    customerId=r["customer_id"],
                    addressId=r["address_id"],
                    deviceId=r["device_id"],
                    serial=r["serial"],
                    date=r["date"],
                    product=r["product"],
                    imageHashes=list(r["image_hashes"]),
                    reason=r["reason"],
                )
                for r in cur.fetchall()
            ]


def list_cases() -> list[ReturnCase]:
    with _get_pool().connection() as conn:
        with conn.cursor(row_factory=dict_row) as cur:
            cur.execute("SELECT payload FROM return_cases ORDER BY created_at DESC")
            return [ReturnCase.model_validate(r["payload"]) for r in cur.fetchall()]


def get_case_by_id(case_id: str) -> Optional[ReturnCase]:
    with _get_pool().connection() as conn:
        with conn.cursor(row_factory=dict_row) as cur:
            cur.execute("SELECT payload FROM return_cases WHERE id = %s", (case_id,))
            row = cur.fetchone()
            return ReturnCase.model_validate(row["payload"]) if row else None


def allocate_case_id() -> str:
    with _get_pool().connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT nextval('return_case_seq')")
            seq = cur.fetchone()[0]
            return f"RET-{seq}"


def save_case(case: ReturnCase) -> ReturnCase:
    order_id = case.order.id if case.order else None
    with _get_pool().connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO return_cases (id, created_at, order_id, customer_id, status, payload)
                VALUES (%s, %s::timestamptz, %s, %s, %s, %s)
                """,
                (
                    case.id,
                    case.createdAt,
                    order_id,
                    case.request.customerId,
                    case.status,
                    Jsonb(case.model_dump()),
                ),
            )
        conn.commit()
    return case


def update_case_decision(
    case_id: str,
    status: CaseStatus,
    staff_decision: StaffDecision,
    override_action: Optional[Action] = None,
) -> Optional[ReturnCase]:
    with _get_pool().connection() as conn:
        with conn.cursor(row_factory=dict_row) as cur:
            cur.execute("SELECT payload FROM return_cases WHERE id = %s FOR UPDATE", (case_id,))
            row = cur.fetchone()
            if not row:
                return None
            existing = ReturnCase.model_validate(row["payload"])
            rec = existing.recommendation.model_copy(
                update={"action": override_action} if override_action else {}
            )
            updated = existing.model_copy(
                update={
                    "status": status,
                    "staffDecision": staff_decision,
                    "recommendation": rec,
                }
            )
            cur.execute(
                "UPDATE return_cases SET status = %s, payload = %s WHERE id = %s",
                (status, Jsonb(updated.model_dump()), case_id),
            )
        conn.commit()
    return updated


def get_mock_damage(key: str) -> dict:
    return dict(_MOCK_RESPONSES["damage"].get(key) or _MOCK_RESPONSES["damage"]["default"])


def get_mock_report(key: str) -> Optional[str]:
    return _MOCK_RESPONSES["reports"].get(key)


def get_user_row_by_email(email: str) -> Optional[dict]:
    normalized = email.strip().lower()
    with _get_pool().connection() as conn:
        with conn.cursor(row_factory=dict_row) as cur:
            cur.execute("SELECT * FROM users WHERE LOWER(email) = %s LIMIT 1", (normalized,))
            row = cur.fetchone()
            return dict(row) if row else None


def insert_customer_user(
    *,
    email: str,
    password_hash: str,
    name: str,
    phone: str,
    address: str,
    city: str,
    state: str,
    pincode: str,
) -> dict:
    normalized = email.strip().lower()
    with _get_pool().connection() as conn:
        with conn.cursor(row_factory=dict_row) as cur:
            cur.execute("SELECT nextval('customer_id_seq') AS cust_seq, nextval('user_id_seq') AS user_seq")
            seq_row = cur.fetchone()
            cust_seq, user_seq = seq_row["cust_seq"], seq_row["user_seq"]
            user_id = f"usr-cust-{user_seq}"
            customer_id = f"CUST-{cust_seq}"
            cur.execute(
                """
                INSERT INTO users (
                  id, email, password_hash, name, role, phone,
                  customer_id, address, city, state, pincode
                ) VALUES (
                  %s, %s, %s, %s, 'customer', %s,
                  %s, %s, %s, %s, %s
                )
                RETURNING *
                """,
                (
                    user_id,
                    normalized,
                    password_hash,
                    name.strip(),
                    phone.strip(),
                    customer_id,
                    address.strip(),
                    city.strip(),
                    state.strip(),
                    pincode.strip(),
                ),
            )
            row = cur.fetchone()
        conn.commit()
    return dict(row)


def list_users_public() -> list[dict]:
    with _get_pool().connection() as conn:
        with conn.cursor(row_factory=dict_row) as cur:
            cur.execute(
                """
                SELECT id, email, name, role, is_super_admin, customer_id, title, business_name, created_at
                FROM users
                ORDER BY role DESC, is_super_admin DESC, created_at ASC
                """
            )
            out = []
            for r in cur.fetchall():
                created = r["created_at"]
                out.append({
                    "id": r["id"],
                    "email": r["email"],
                    "name": r["name"],
                    "role": r["role"],
                    "isSuperAdmin": bool(r["is_super_admin"]),
                    "customerId": r["customer_id"],
                    "title": r["title"],
                    "businessName": r["business_name"],
                    "createdAt": created.isoformat().replace("+00:00", "Z") if hasattr(created, "isoformat") else str(created),
                })
            return out


def delete_case_by_id(case_id: str) -> bool:
    with _get_pool().connection() as conn:
        with conn.cursor() as cur:
            cur.execute("DELETE FROM edit_locks WHERE resource_id = %s", (case_id,))
            cur.execute("DELETE FROM customer_notifications WHERE case_id = %s", (case_id,))
            cur.execute("DELETE FROM return_cases WHERE id = %s", (case_id,))
            deleted = cur.rowcount > 0
        conn.commit()
    return deleted


def _row_to_lock(row: dict) -> dict:
    return {
        "resourceId": row["resource_id"],
        "lockedById": row["locked_by_id"],
        "lockedByName": row["locked_by_name"],
        "lockedByEmail": row["locked_by_email"],
        "operation": row["operation"],
        "lockedAt": row["locked_at"].isoformat().replace("+00:00", "Z"),
        "expiresAt": row["expires_at"].isoformat().replace("+00:00", "Z"),
    }


def get_edit_lock(resource_id: str) -> Optional[dict]:
    with _get_pool().connection() as conn:
        with conn.cursor(row_factory=dict_row) as cur:
            cur.execute("DELETE FROM edit_locks WHERE expires_at < NOW()")
            cur.execute("SELECT * FROM edit_locks WHERE resource_id = %s LIMIT 1", (resource_id,))
            row = cur.fetchone()
        conn.commit()
    return _row_to_lock(dict(row)) if row else None


def list_edit_locks() -> list[dict]:
    with _get_pool().connection() as conn:
        with conn.cursor(row_factory=dict_row) as cur:
            cur.execute("DELETE FROM edit_locks WHERE expires_at < NOW()")
            cur.execute("SELECT * FROM edit_locks ORDER BY locked_at DESC")
            rows = cur.fetchall()
        conn.commit()
    return [_row_to_lock(dict(r)) for r in rows]


def acquire_edit_lock(
    *,
    resource_id: str,
    user_id: str,
    user_name: str,
    user_email: str,
    operation: str = "editing_case",
    ttl_seconds: int = 90,
) -> tuple[bool, dict]:
    """Atomically acquire or renew a DB hard lock. Returns (acquired, active_lock)."""
    with _get_pool().connection() as conn:
        with conn.cursor(row_factory=dict_row) as cur:
            cur.execute(
                """
                INSERT INTO edit_locks (
                  resource_id, locked_by_id, locked_by_name, locked_by_email, operation, locked_at, expires_at
                ) VALUES (
                  %s, %s, %s, %s, %s, NOW(), NOW() + (%s || ' seconds')::interval
                )
                ON CONFLICT (resource_id) DO UPDATE SET
                  locked_by_id = EXCLUDED.locked_by_id,
                  locked_by_name = EXCLUDED.locked_by_name,
                  locked_by_email = EXCLUDED.locked_by_email,
                  operation = EXCLUDED.operation,
                  locked_at = NOW(),
                  expires_at = NOW() + (%s || ' seconds')::interval
                WHERE edit_locks.expires_at < NOW() OR edit_locks.locked_by_id = EXCLUDED.locked_by_id
                RETURNING *
                """,
                (resource_id, user_id, user_name, user_email, operation, str(ttl_seconds), str(ttl_seconds)),
            )
            row = cur.fetchone()
            if row:
                conn.commit()
                return True, _row_to_lock(dict(row))
            cur.execute("SELECT * FROM edit_locks WHERE resource_id = %s LIMIT 1", (resource_id,))
            holder = cur.fetchone()
        conn.commit()
    return False, _row_to_lock(dict(holder))


def release_edit_lock(resource_id: str, user_id: str, force: bool = False) -> bool:
    with _get_pool().connection() as conn:
        with conn.cursor() as cur:
            if force:
                cur.execute("DELETE FROM edit_locks WHERE resource_id = %s", (resource_id,))
            else:
                cur.execute(
                    "DELETE FROM edit_locks WHERE resource_id = %s AND locked_by_id = %s",
                    (resource_id, user_id),
                )
            deleted = cur.rowcount > 0
        conn.commit()
    return deleted


def _row_to_notification(row: dict) -> dict:
    created = row["created_at"]
    return {
        "id": row["id"],
        "customerId": row["customer_id"],
        "caseId": row["case_id"],
        "kind": row["kind"],
        "title": row["title"],
        "message": row["message"],
        "status": row["status"],
        "isRead": bool(row["is_read"]),
        "createdAt": created.isoformat().replace("+00:00", "Z") if hasattr(created, "isoformat") else str(created),
    }


def create_customer_notification(
    *,
    customer_id: str,
    title: str,
    message: str,
    kind: str = "status_updated",
    case_id: Optional[str] = None,
    status: Optional[str] = None,
) -> dict:
    with _get_pool().connection() as conn:
        with conn.cursor(row_factory=dict_row) as cur:
            cur.execute("SELECT nextval('notification_id_seq') AS notif_seq")
            seq = cur.fetchone()["notif_seq"]
            notif_id = f"NTF-{seq}"
            cur.execute(
                """
                INSERT INTO customer_notifications (
                  id, customer_id, case_id, kind, title, message, status
                ) VALUES (%s, %s, %s, %s, %s, %s, %s)
                RETURNING *
                """,
                (notif_id, customer_id, case_id, kind, title, message, status),
            )
            row = cur.fetchone()
        conn.commit()
    return _row_to_notification(dict(row))


def list_customer_notifications(customer_id: str, limit: int = 50) -> list[dict]:
    with _get_pool().connection() as conn:
        with conn.cursor(row_factory=dict_row) as cur:
            cur.execute(
                """
                SELECT * FROM customer_notifications
                WHERE customer_id = %s
                ORDER BY created_at DESC, LENGTH(id) DESC, id DESC
                LIMIT %s
                """,
                (customer_id, limit),
            )
            return [_row_to_notification(dict(r)) for r in cur.fetchall()]


def mark_customer_notifications_read(
    customer_id: str,
    notification_ids: Optional[list[str]] = None,
) -> int:
    with _get_pool().connection() as conn:
        with conn.cursor() as cur:
            if notification_ids:
                cur.execute(
                    """
                    UPDATE customer_notifications
                    SET is_read = TRUE
                    WHERE customer_id = %s AND id = ANY(%s) AND is_read = FALSE
                    """,
                    (customer_id, notification_ids),
                )
            else:
                cur.execute(
                    """
                    UPDATE customer_notifications
                    SET is_read = TRUE
                    WHERE customer_id = %s AND is_read = FALSE
                    """,
                    (customer_id,),
                )
            updated = cur.rowcount
        conn.commit()
    return updated


def insert_retailer_user(
    *,
    email: str,
    password_hash: str,
    name: str,
    phone: str,
    business_name: str,
    title: str,
    gstin: Optional[str],
    store_address: str,
    city: str,
    state: str,
    pincode: str,
    support_email: Optional[str],
) -> dict:
    normalized = email.strip().lower()
    with _get_pool().connection() as conn:
        with conn.cursor(row_factory=dict_row) as cur:
            cur.execute("SELECT nextval('user_id_seq') AS user_seq")
            user_seq = cur.fetchone()["user_seq"]
            user_id = f"usr-ret-{user_seq}"
            cur.execute(
                """
                INSERT INTO users (
                  id, email, password_hash, name, role, phone,
                  business_name, title, gstin, store_address,
                  city, state, pincode, support_email
                ) VALUES (
                  %s, %s, %s, %s, 'retailer', %s,
                  %s, %s, %s, %s,
                  %s, %s, %s, %s
                )
                RETURNING *
                """,
                (
                    user_id,
                    normalized,
                    password_hash,
                    name.strip(),
                    phone.strip(),
                    business_name.strip(),
                    title.strip(),
                    gstin.strip().upper() if gstin and gstin.strip() else None,
                    store_address.strip(),
                    city.strip(),
                    state.strip(),
                    pincode.strip(),
                    support_email.strip().lower() if support_email and support_email.strip() else None,
                ),
            )
            row = cur.fetchone()
        conn.commit()
    return dict(row)
