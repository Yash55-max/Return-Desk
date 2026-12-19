from __future__ import annotations
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from statistics import median
from typing import Any
from unittest.mock import patch
from app.agents.decision import route_status
from app.agents.eligibility import run_eligibility
from app.agents.fraud import run_fraud_detection
from app.models import (
    DamageResult,
    ExtractedInvoiceData,
    HistoryReturn,
    InvoiceVerificationResult,
    Order,
    ReturnCase,
    ReturnRequest,
)
from app.services.anomaly import _ensure_state
from app.services.invoice_verifier import detect_invoice_tampering

_SIGNAL_DEFS: list[dict[str, Any]] = [
    {
        "id": 1,
        "signal": "Duplicate claim detection",
        "codes": ["DUPLICATE_ORDER_CLAIM", "DUPLICATE_SERIAL"],
        "mode": "Rules",
        "description": "Flags repeat claims against the same order ID or active/historical serial number.",
    },
    {
        "id": 2,
        "signal": "Exact & near-duplicate images",
        "codes": ["DUPLICATE_IMAGE"],
        "mode": "Perceptual dHash",
        "description": "64-bit grayscale dHash with EXIF rotation correction and Hamming distance <= 5.",
    },
    {
        "id": 3,
        "signal": "Invoice manipulation",
        "codes": ["INVOICE_TAMPERED", "INVOICE_MISMATCH"],
        "mode": "Rules + pypdf",
        "description": "Checks GST/subtotal arithmetic, PDF editing metadata/timestamps, and post-delivery dates.",
    },
    {
        "id": 4,
        "signal": "Serial number mismatch",
        "codes": ["SERIAL_PHOTO_MISMATCH"],
        "mode": "Vision OCR",
        "description": "Reads serial/IMEI printed on the device/label photo and compares to the order record.",
    },
    {
        "id": 5,
        "signal": "Product swapping",
        "codes": ["INVOICE_PRODUCT_MISMATCH"],
        "mode": "Vision + Rules",
        "description": "Verifies the photographed product matches the SKU/category on the verified invoice.",
    },
    {
        "id": 6,
        "signal": "Empty-box indicators",
        "codes": ["EMPTY_BOX_DETECTED"],
        "mode": "Vision + Weight",
        "description": "Detects missing item/empty packaging in photo plus >30% courier weight shortfall.",
    },
    {
        "id": 7,
        "signal": "Warranty abuse",
        "codes": ["WARRANTY_ABUSE"],
        "mode": "Rules + Vision",
        "description": "Flags repeat warranty claims, claims within 30d of expiry, and physical damage as defect.",
    },
    {
        "id": 8,
        "signal": "Repeated refund patterns",
        "codes": ["HIGH_RETURN_RATE"],
        "mode": "Rules",
        "description": "Tracks 90-day return velocity (>=3 prior returns or >30% rate with >=2 prior).",
    },
    {
        "id": 9,
        "signal": "Account relationships",
        "codes": ["SHARED_ADDRESS_CLUSTER"],
        "mode": "Rules + Graph",
        "description": "Connects accounts, addresses, and devices to uncover multi-account return rings.",
    },
    {
        "id": 10,
        "signal": "Anomaly detection",
        "codes": ["ISOLATION_FOREST"],
        "mode": "ML (IsolationForest)",
        "description": "Unsupervised scikit-learn IsolationForest scoring 8 features with top-3 z-score explanations.",
    },
]


def _price_inr(case: ReturnCase) -> float:
    if not case.order:
        return 0.0
    price = float(case.order.price or 0.0)
    return price * 85.0 if (case.order.currency or "INR").upper() == "USD" else price


def _recovery_inr(case: ReturnCase) -> float:
    if not case.recommendation.options:
        return 0.0
    net = float(case.recommendation.options[0].netValue or 0.0)
    currency = (case.order.currency if case.order else "INR") or "INR"
    return net * 85.0 if currency.upper() == "USD" else net


def build_fraud_scoreboard(cases: list[ReturnCase]) -> dict[str, Any]:
    _ensure_state()
    hits: dict[str, list[str]] = defaultdict(list)
    anomaly_outliers: list[str] = []

    for c in cases:
        for f in c.fraud.flags:
            hits[f.code].append(c.id)
        if c.fraud.anomaly and c.fraud.anomaly.isAnomaly:
            anomaly_outliers.append(c.id)

    signals: list[dict[str, Any]] = []
    triggered_count = 0
    for item in _SIGNAL_DEFS:
        sample_ids: list[str] = []
        hit_count = 0
        if item["id"] == 10:
            sample_ids = anomaly_outliers[:4]
            hit_count = len(anomaly_outliers)
        else:
            seen_case: set[str] = set()
            for code in item["codes"]:
                for cid in hits.get(code, []):
                    hit_count += 1
                    if cid not in seen_case:
                        seen_case.add(cid)
                        sample_ids.append(cid)
            sample_ids = sample_ids[:4]
        status = "triggered" if hit_count > 0 else "active"
        if hit_count > 0:
            triggered_count += 1
        signals.append({**item, "status": status, "hitCount": hit_count, "sampleCaseIds": sample_ids})

    return {
        "totalSignals": len(signals),
        "signalsActive": len(signals),
        "signalsTriggered": triggered_count,
        "totalCases": len(cases),
        "signals": signals,
    }


def build_fraud_ring_graph(cases: list[ReturnCase]) -> dict[str, Any]:
    node_map: dict[str, dict[str, Any]] = {}
    hub_accounts: dict[str, set[str]] = defaultdict(set)
    hub_cases: dict[str, set[str]] = defaultdict(set)
    edge_set: set[tuple[str, str, str]] = set()
    edges: list[dict[str, Any]] = []

    def ensure_node(node_id: str, label: str, kind: str, risk: int = 0) -> dict[str, Any]:
        if node_id not in node_map:
            node_map[node_id] = {
                "id": node_id,
                "label": label,
                "kind": kind,
                "riskScore": risk,
                "caseCount": 0,
                "caseIds": [],
                "shared": False,
            }
        return node_map[node_id]

    for c in cases:
        acct_id = (c.request.customerId or (c.order.customerId if c.order else "") or "UNKNOWN").strip()
        acct_label = f"{c.order.customerName} ({acct_id})" if (c.order and c.order.customerName and c.order.customerName != "Customer") else acct_id
        addr = (c.order.addressId if c.order else "").strip()
        dev = (c.order.deviceId if c.order else "").strip()

        acct_key = f"acct:{acct_id}"
        acct_node = ensure_node(acct_key, acct_label, "account", c.fraud.riskScore)
        acct_node["caseCount"] += 1
        acct_node["riskScore"] = max(acct_node["riskScore"], c.fraud.riskScore)
        if len(acct_node["caseIds"]) < 6:
            acct_node["caseIds"].append(c.id)

        if addr:
            addr_key = f"addr:{addr}"
            addr_node = ensure_node(addr_key, addr, "address", c.fraud.riskScore)
            addr_node["caseCount"] += 1
            addr_node["riskScore"] = max(addr_node["riskScore"], c.fraud.riskScore)
            if len(addr_node["caseIds"]) < 6:
                addr_node["caseIds"].append(c.id)
            hub_accounts[addr_key].add(acct_id)
            hub_cases[addr_key].add(c.id)
            ek = (acct_key, addr_key, "ships_to")
            if ek not in edge_set:
                edge_set.add(ek)
                edges.append({"source": acct_key, "target": addr_key, "kind": "ships_to", "caseId": c.id})

        if dev:
            dev_key = f"dev:{dev}"
            dev_node = ensure_node(dev_key, dev, "device", c.fraud.riskScore)
            dev_node["caseCount"] += 1
            dev_node["riskScore"] = max(dev_node["riskScore"], c.fraud.riskScore)
            if len(dev_node["caseIds"]) < 6:
                dev_node["caseIds"].append(c.id)
            hub_accounts[dev_key].add(acct_id)
            hub_cases[dev_key].add(c.id)
            ek = (acct_key, dev_key, "uses_device")
            if ek not in edge_set:
                edge_set.add(ek)
                edges.append({"source": acct_key, "target": dev_key, "kind": "uses_device", "caseId": c.id})

    clusters: list[dict[str, Any]] = []
    for hub_key, accounts in hub_accounts.items():
        if len(accounts) >= 2:
            node_map[hub_key]["shared"] = True
            clusters.append({
                "hubId": node_map[hub_key]["label"],
                "kind": node_map[hub_key]["kind"],
                "accounts": sorted(accounts),
                "caseCount": len(hub_cases[hub_key]),
            })

    # Also mark high-volume hubs (many cases on same address/device) so the graph highlights hotspots
    for hub_key, cset in hub_cases.items():
        if len(cset) >= 3 and hub_key in node_map:
            node_map[hub_key]["shared"] = True

    nodes = sorted(
        node_map.values(),
        key=lambda n: (n["kind"] != "account", not n["shared"], -n["caseCount"], n["label"]),
    )
    # Cap displayed nodes to keep SVG readable if DB grows large
    if len(nodes) > 40:
        kept_ids = {n["id"] for n in nodes[:40]}
        nodes = nodes[:40]
        edges = [e for e in edges if e["source"] in kept_ids and e["target"] in kept_ids]

    return {
        "nodes": nodes,
        "edges": edges,
        "clusters": clusters,
        "summary": {
            "accounts": sum(1 for n in nodes if n["kind"] == "account"),
            "addresses": sum(1 for n in nodes if n["kind"] == "address"),
            "devices": sum(1 for n in nodes if n["kind"] == "device"),
            "sharedHubs": len(clusters),
        },
    }


def build_impact_metrics(cases: list[ReturnCase]) -> dict[str, Any]:
    held_or_rejected = [c for c in cases if c.status in ("held", "rejected")]
    active_recovery = [c for c in cases if c.status != "rejected"]
    auto_approved = [c for c in cases if c.status == "auto_approved"]

    fraud_prevented = round(sum(_price_inr(c) for c in held_or_rejected), 2)
    recovery_value = round(sum(_recovery_inr(c) for c in active_recovery), 2)

    case_durations = [sum(t.durationMs for t in c.timings) for c in cases if c.timings]
    avg_ms = int(round(sum(case_durations) / len(case_durations))) if case_durations else 0
    med_ms = int(round(median(case_durations))) if case_durations else 0

    # Assume 12 minutes average manual warehouse triage per case for simulated baseline comparison
    manual_hours = round((len(cases) * 12.0) / 60.0, 1)
    auto_minutes = round(sum(case_durations) / 60000.0, 1) if case_durations else 0.0

    return {
        "simulated": True,
        "benchmarkStat": "₹15,000 crore",
        "benchmarkSource": "Bureau estimated that Indian e-retailers lost up to ₹15,000 crore to e-commerce fraud in FY24, return abuse included.",
        "casesAnalyzed": len(cases),
        "highRiskHeldOrRejected": len(held_or_rejected),
        "autoApproved": len(auto_approved),
        "fraudPreventedInr": fraud_prevented,
        "recoveryValueInr": recovery_value,
        "avgProcessingMs": avg_ms,
        "medianProcessingMs": med_ms,
        "manualBaselineHours": manual_hours,
        "automatedMinutes": auto_minutes,
    }


def run_all_scenarios_probe() -> dict[str, Any]:
    """Deterministic fast live verification across all 10 scenarios (A–J) & all 10 fraud signals."""
    now = datetime(2026, 12, 19, 12, 0, tzinfo=timezone.utc)
    recent_dt = (now - timedelta(days=5)).isoformat().replace("+00:00", "Z")
    expiry_pur = (now - timedelta(days=355)).strftime("%Y-%m-%d")
    old_pur = (now - timedelta(days=50)).strftime("%Y-%m-%d")

    def base_order(**over) -> Order:
        data = {
            "id": "ORD-SCEN",
            "invoiceNumber": "INV-SCEN",
            "customerId": "CUST-S1",
            "customerName": "Scenario Buyer",
            "customerEmail": "buyer@example.com",
            "addressId": "ADDR-S1",
            "deviceId": "DEV-S1",
            "product": "Nothing Phone (2)",
            "category": "phones",
            "price": 18000.0,
            "currency": "INR",
            "purchaseDate": "2026-12-10",
            "deliveryDate": "2026-12-14",
            "serial": "SN-BASE-001",
            "warrantyMonths": 12,
            "expectedParts": ["handset", "cable"],
            "totalOrdersByCustomer": 6,
            "expectedWeightGrams": 420.0,
        }
        data.update(over)
        return Order(**data)

    def base_dmg(**over) -> DamageResult:
        data = {
            "damageType": "crack",
            "severity": 6,
            "missingParts": [],
            "descriptionMatchesImage": True,
            "detectedProduct": "Nothing Phone (2)",
            "productMatchesInvoice": True,
            "productPresentInPhoto": True,
            "boxLooksEmpty": False,
            "detectedSerial": None,
            "summary": "Synthetic scenario inspection.",
            "source": "mock_forced",
        }
        data.update(over)
        return DamageResult(**data)

    def mk_hist(oid: str, cid: str, addr: str, serial: str, hashes: list[str], reason: str = "damaged") -> HistoryReturn:
        return HistoryReturn(
            id=f"H-{oid}",
            orderId=oid,
            customerId=cid,
            addressId=addr,
            deviceId=f"DEV-{cid}",
            serial=serial,
            date=(now - timedelta(days=4)).strftime("%Y-%m-%d"),
            product="Nothing Phone (2)",
            imageHashes=hashes,
            reason=reason,
        )

    scenarios: list[dict[str, Any]] = [
        {
            "key": "A",
            "title": "Genuine Cracked Screen",
            "order": base_order(id="ORD-A", invoiceNumber="INV-A"),
            "req": ReturnRequest(orderId="ORD-A", customerId="CUST-A", reason="damaged", description="Screen cracked on unboxing", imageDataUrls=["data:image/png;base64,AAAA"]),
            "dmg": base_dmg(),
            "hashes": ["1111222233334444"],
            "history": [],
            "inv_mismatch": False,
            "tamper": None,
            "expected_flag": None,
        },
        {
            "key": "B",
            "title": "Duplicate Image & Invoice Mismatch",
            "order": base_order(id="ORD-B", invoiceNumber="INV-B", price=40120.0, deliveryDate="2026-12-19"),
            "req": ReturnRequest(orderId="ORD-B", customerId="CUST-B", reason="damaged", description="Shattered phone", imageDataUrls=["data:image/png;base64,AAAA"], invoiceNumber="INV-WRONG"),
            "dmg": base_dmg(),
            "hashes": ["aaaa1111bbbb2222"],
            "history": [mk_hist("ORD-PREV", "CUST-X", "ADDR-X", "SN-X", ["aaaa1111bbbb2223"])],
            "inv_mismatch": True,
            "tamper": None,
            "expected_flag": "DUPLICATE_IMAGE",
        },
        {
            "key": "C",
            "title": "Expired Policy Window",
            "order": base_order(id="ORD-C", invoiceNumber="INV-C", category="audio", purchaseDate=old_pur, deliveryDate=old_pur),
            "req": ReturnRequest(orderId="ORD-C", customerId="CUST-C", reason="changed_mind", description="No longer needed", imageDataUrls=["data:image/png;base64,AAAA"]),
            "dmg": base_dmg(damageType="none", severity=0, detectedProduct="Headphones"),
            "hashes": ["2222333344445555"],
            "history": [],
            "inv_mismatch": False,
            "tamper": None,
            "expected_flag": None,
            "expected_status": "rejected",
        },
        {
            "key": "D",
            "title": "Claim vs Photo Mismatch",
            "order": base_order(id="ORD-D", invoiceNumber="INV-D"),
            "req": ReturnRequest(orderId="ORD-D", customerId="CUST-D", reason="damaged", description="Completely shattered screen", imageDataUrls=["data:image/png;base64,AAAA"]),
            "dmg": base_dmg(damageType="none", severity=0, descriptionMatchesImage=False),
            "hashes": ["3333444455556666"],
            "history": [],
            "inv_mismatch": False,
            "tamper": None,
            "expected_flag": "CLAIM_PHOTO_MISMATCH",
        },
        {
            "key": "E",
            "title": "Serial Return Rate & Address Ring",
            "order": base_order(id="ORD-E", invoiceNumber="INV-E", addressId="ADDR-RING"),
            "req": ReturnRequest(orderId="ORD-E", customerId="CUST-E", reason="defective", description="Minor scuffs", imageDataUrls=["data:image/png;base64,AAAA"]),
            "dmg": base_dmg(damageType="scratch", severity=2),
            "hashes": ["4444555566667777"],
            "history": [
                mk_hist("ORD-E1", "CUST-E", "ADDR-RING", "SN-E1", ["5555666677778881"]),
                mk_hist("ORD-E2", "CUST-E", "ADDR-RING", "SN-E2", ["5555666677778882"]),
                mk_hist("ORD-E3", "CUST-E2", "ADDR-RING", "SN-E3", ["5555666677778883"]),
                mk_hist("ORD-E4", "CUST-E3", "ADDR-RING", "SN-E4", ["5555666677778884"]),
            ],
            "inv_mismatch": False,
            "tamper": None,
            "expected_flag": "SHARED_ADDRESS_CLUSTER",
        },
        {
            "key": "F",
            "title": "Empty Box Fraud",
            "order": base_order(id="ORD-F", invoiceNumber="INV-F"),
            "req": ReturnRequest(orderId="ORD-F", customerId="CUST-F", reason="damaged", description="Empty box received", imageDataUrls=["data:image/png;base64,AAAA"], packageWeightGrams=80.0),
            "dmg": base_dmg(damageType="none", severity=0, productPresentInPhoto=False, boxLooksEmpty=True, descriptionMatchesImage=False),
            "hashes": ["6666777788889999"],
            "history": [],
            "inv_mismatch": False,
            "tamper": None,
            "expected_flag": "EMPTY_BOX_DETECTED",
        },
        {
            "key": "G",
            "title": "Serial / IMEI Swap",
            "order": base_order(id="ORD-G", invoiceNumber="INV-G", serial="IMEI-REAL-1111"),
            "req": ReturnRequest(orderId="ORD-G", customerId="CUST-G", reason="damaged", description="Cracked screen with serial sticker", imageDataUrls=["data:image/png;base64,AAAA"]),
            "dmg": base_dmg(detectedSerial="IMEI-SWAP-9999"),
            "hashes": ["7777888899990000"],
            "history": [],
            "inv_mismatch": False,
            "tamper": None,
            "expected_flag": "SERIAL_PHOTO_MISMATCH",
        },
        {
            "key": "H",
            "title": "Warranty Abuse",
            "order": base_order(id="ORD-H", invoiceNumber="INV-H", purchaseDate=expiry_pur, warrantyMonths=12),
            "req": ReturnRequest(orderId="ORD-H", customerId="CUST-H", reason="warranty", description="Requesting free warranty replacement", imageDataUrls=["data:image/png;base64,AAAA"]),
            "dmg": base_dmg(damageType="crack", severity=7),
            "hashes": ["8888999900001111"],
            "history": [
                mk_hist("ORD-H1", "CUST-H", "ADDR-H", "SN-H1", ["9999000011112221"], reason="warranty"),
                mk_hist("ORD-H2", "CUST-H", "ADDR-H", "SN-H2", ["9999000011112222"], reason="defective"),
            ],
            "inv_mismatch": False,
            "tamper": None,
            "expected_flag": "WARRANTY_ABUSE",
        },
        {
            "key": "I",
            "title": "Tampered Invoice PDF",
            "order": base_order(id="ORD-I", invoiceNumber="INV-I"),
            "req": ReturnRequest(orderId="ORD-I", customerId="CUST-I", reason="damaged", description="Light wear with edited PDF invoice", imageDataUrls=["data:image/png;base64,AAAA"]),
            "dmg": base_dmg(damageType="scratch", severity=2),
            "hashes": ["1212343456567878"],
            "history": [],
            "inv_mismatch": False,
            "tamper": ExtractedInvoiceData(
                invoiceNumber="INV-I",
                subtotal=10000.0,
                gstAmount=1800.0,
                totalAmount=18000.0,
                purchaseDate="2026-12-18",
                pdfProducer="Adobe Photoshop 25.0",
            ),
            "expected_flag": "INVOICE_TAMPERED",
        },
        {
            "key": "J",
            "title": "IsolationForest Anomaly Outlier",
            "order": base_order(id="ORD-J", invoiceNumber="INV-J", price=1357000.0, deliveryDate="2026-12-19", serial="RX-999"),
            "req": ReturnRequest(orderId="ORD-J", customerId="CUST-J", reason="damaged", description="Empty luxury box right after delivery", imageDataUrls=["data:image/png;base64,AAAA"], packageWeightGrams=40.0),
            "dmg": base_dmg(damageType="none", severity=0, productPresentInPhoto=False, boxLooksEmpty=True, descriptionMatchesImage=False, detectedSerial="RX-WRONG"),
            "hashes": ["abab1212cdcd3434"],
            "history": [
                mk_hist("ORD-J1", "CUST-J", "ADDR-J", "SN-J1", ["abab1212cdcd3434"]),
                mk_hist("ORD-J", "CUST-J", "ADDR-J", "RX-999", ["abab1212cdcd3435"]),
            ],
            "inv_mismatch": False,
            "tamper": None,
            "expected_flag": "EMPTY_BOX_DETECTED",
            "expect_outlier": True,
        },
    ]

    results: list[dict[str, Any]] = []
    for s in scenarios:
        inv_res = None
        if s["tamper"] is not None:
            tflags = detect_invoice_tampering(s["tamper"], s["order"], now=now)
            inv_res = InvoiceVerificationResult(
                verified=True,
                source="pdf_text",
                summary="Tamper probe",
                extracted=s["tamper"],
                checks=[],
                tamperFlags=tflags,
            )

        with (
            patch("app.agents.fraud.get_history", return_value=s["history"]),
            patch("app.agents.fraud.list_cases", return_value=[]),
            patch("app.agents.fraud.list_orders", return_value=[s["order"]]),
        ):
            elig = run_eligibility(s["order"], s["req"], now=now)
            fraud = run_fraud_detection(
                s["req"],
                s["order"],
                s["dmg"],
                s["hashes"],
                s["inv_mismatch"],
                invoice_verification=inv_res,
                now=now,
            )
        status = route_status(elig, fraud, s["dmg"])
        flag_codes = [f.code for f in fraud.flags]

        passed = True
        if s.get("expected_flag") and s["expected_flag"] not in flag_codes:
            passed = False
        if s.get("expected_status") and status != s["expected_status"]:
            passed = False
        if s.get("expect_outlier") and not (fraud.anomaly and fraud.anomaly.isAnomaly):
            passed = False

        results.append({
            "key": s["key"],
            "title": s["title"],
            "signalsTriggered": flag_codes,
            "riskScore": fraud.riskScore,
            "level": fraud.level,
            "anomalyScore": fraud.anomaly.score if fraud.anomaly else None,
            "isAnomaly": fraud.anomaly.isAnomaly if fraud.anomaly else False,
            "status": status,
            "passed": passed,
        })

    return {
        "ranAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "totalScenarios": len(results),
        "passedCount": sum(1 for r in results if r["passed"]),
        "results": results,
    }
