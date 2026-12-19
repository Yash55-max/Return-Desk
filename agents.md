# agents.md: Smart Returns & Refund Management Agent

> Instructions for the coding agent (Claude Code, Cursor, Copilot, etc.) building this project.
> **Hard constraint: a working, demo-able product in 60 minutes.** Optimise for a flawless 2-minute live demo, not completeness.

## 0. Goal

An AI agent that takes a product return/warranty request and runs it through five stages:

```
Intake -> Eligibility -> Damage Inspection -> Fraud Detection -> Decision + Staff Report
```

It outputs: eligibility verdict, damage analysis, fraud risk score with reasons, a recommended action
(**restock / refurbish / repair / resell / recycle**), and a plain-language report for staff review.
Staff can approve or override from a dashboard.

## 1. Ground rules for the coding agent

1. **Separated Next.js frontend + Python FastAPI backend.** `app/` and `frontend/` serve the UI and proxy `/api/*` via `next.config.ts` rewrites to FastAPI in `backend/app/` (single source of truth for API, auth, AI, and verification).
2. **Role-separated cookie auth + PostgreSQL 18 database.** HMAC-SHA256 signed HttpOnly cookies (`returndesk_session`) enforce separate **Customer** (`/customer/login`, `/customer`) and **Retailer** (`/retailer/login`, `/retailer`, `/retailer/cases/[id]`) portals. Backend persists all records in PostgreSQL (`DATABASE_URL`, via `psycopg` + `psycopg-pool`), auto-creating schema and idempotently seeding `retailer_orders`, `policies`, `policy_references`, and `statutory_config` on startup (`return_cases` starts empty — zero demo customer history).
3. **Invoice-first verification + rules for policy + math for fraud + LLM for vision & explanation.** Every return must upload a purchase invoice (`PDF`, `PNG`, `JPG`, or `TXT`) verified against the retailer DB before any downstream stage runs. Do not use an LLM where a deterministic rule works.
4. **Every AI call must have a deterministic fallback** so the app never dies on a network or API error.
5. **Keep files small.** Prefer clarity over abstraction. Comment only the non-obvious.
6. Verify builds (`npx tsc --noEmit && npm run build`) and live flows in the browser after changes.

## 2. Stack (actual tech stack used)

| Layer | Choice |
|---|---|
| Frontend framework | Next.js 15 (App Router, `next@^15.1.0`), React 19 (`react@^19.0.0`), TypeScript (`typescript@^5.7.2`) |
| Styling & theme | Tailwind CSS v4 (`tailwindcss@^4.0.0`, `@tailwindcss/postcss`), CSS variable light/dark theme (`@custom-variant dark`), `Public Sans` + `JetBrains Mono` (`next/font/google`) |
| Icons & charts | `lucide-react@^0.468.0`, `recharts@^2.15.0` (net-value recovery bar chart) |
| Backend framework | Python 3 + FastAPI (`fastapi>=0.115.0`), Uvicorn (`uvicorn[standard]>=0.32.0`), Pydantic v2 (`pydantic>=2.9.0`) |
| API proxy | Next.js `rewrites()` forwarding `/api/:path*` → `BACKEND_URL` (default `http://127.0.0.1:8000`) |
| AI (invoice OCR, vision & report) | Google Gemini REST API (`gemini-2.5-flash` via `httpx>=0.27.0` with `x-goog-api-key` header and automatic fallback; `@google/genai@^1.0.0` also present in Node deps) |
| Invoice parsing | `pypdf>=5.0.0` (PDF text extraction) + Gemini Vision OCR for image/scanned invoices |
| Image hashing | `Pillow>=11.0.0` (64-bit perceptual dHash, Hamming distance threshold `8`) in Python backend (`sharp@^0.33.5` also in Node deps from initial setup) |
| Auth & sessions | HMAC-SHA256 signed HttpOnly cookies (`returndesk_session`) using Python stdlib `hmac`/`hashlib` |
| Config & validation | `python-dotenv>=1.0.0` (loads root `.env.local`), Pydantic v2 models (`backend/app/models.py`), `zod@^3.24.1` on shared TS types/legacy layer |
| Database | PostgreSQL 18 (`psycopg[binary]>=3.2.0`, `psycopg-pool>=3.2.0`) — auto-migrated & seeded on FastAPI boot; local cluster at `~/.local/share/returndesk-pg` on `127.0.0.1:5433` |
| State & policy data | `retailer_orders`, `policies`, `policy_references`, `statutory_config`, `return_cases`, `return_history` tables (zero demo customer history; Amazon India, Flipkart, and Consumer Protection (E-Commerce) Rules, 2020) |
| Quality & verification | `eslint@^9.17.0` + `eslint-config-next`, `impeccable detect`, `agent-browser` |

Setup & run (two terminals):

```bash
# 1. Python FastAPI backend (port 8000)
uv venv backend/.venv
uv pip install --python backend/.venv/bin/python -r backend/requirements.txt
backend/.venv/bin/uvicorn app.main:app --app-dir backend --reload --port 8000

# 2. Next.js frontend (port 3000)
npm install
npm run dev
```

`.env.local`:

```
DATABASE_URL=postgresql://returndesk:<password>@127.0.0.1:5433/returndesk
GEMINI_API_KEY=...
GEMINI_MODEL=gemini-2.5-flash
USE_MOCK_AI=false        # set true to force deterministic offline responses
BACKEND_URL=http://127.0.0.1:8000
SESSION_SECRET=...       # optional; random secret generated per boot if unset
```

## 3. Repo structure

```
app/                          # Next.js App Router entrypoints (proxies /api/* to FastAPI)
  layout.tsx                  # Fonts, anti-flash theme init script, TopNav
  page.tsx                    # Dual-portal launcher (Customer vs Retailer)
  customer/
    login/page.tsx            # Customer sign-in page
    page.tsx                  # Invoice-driven customer return portal & request history
  retailer/
    login/page.tsx            # Retailer staff sign-in page
    page.tsx                  # Staff triage queue (KPI strip, filter tabs, table)
    cases/[id]/page.tsx       # Case dossier: photo, dHash, policy checks, report, actions
  return/page.tsx             # Redirect -> /customer
  dashboard/page.tsx          # Redirect -> /retailer
  dashboard/[id]/page.tsx     # Redirect -> /retailer/cases/[id]
frontend/                     # UI layer (@frontend/*)
  components/                 # top-nav, theme-toggle, login-card, customer-portal, dashboard-client, case-detail-client, net-value-chart, markdown-report, status-badges
  lib/                        # api-server.ts, format.ts, scenarios.ts
  styles/globals.css          # Light & dark mode tokens (Tailwind v4)
backend/                      # Python FastAPI backend (@backend/* for shared TS types)
  requirements.txt
  app/
    main.py                   # FastAPI routes: /api/health, /api/auth/*, /api/invoices/verify, /api/returns/*, /api/status
    config.py                 # Env config loader (.env.local)
    models.py                 # Pydantic v2 schemas
    agents/
      intake.py               # Normalise request + compute dHash
      eligibility.py          # Amazon India, Flipkart & E-Commerce Rules 2020 rule engine
      damage.py               # Gemini Vision damage + product-vs-invoice check
      fraud.py                # Weighted fraud scoring + dHash duplicate & wrong-product flags
      decision.py             # Net-value calculator + Gemini markdown staff report
    services/
      invoice_verifier.py     # PDF/image/TXT invoice extraction & retailer DB verification gate
      ai.py                   # Gemini REST client (x-goog-api-key header + retry/fallback)
      auth.py                 # HMAC cookie auth & customer-safe projection
      db.py                   # In-memory store (empty case history + retailer invoice DB)
      hash.py                 # Pillow 64-bit dHash + Hamming distance
      pipeline.py             # Orchestrator: invoice gate -> 5 stages
  data/
    orders.json               # Retailer authorized invoice lookup DB (9 real GST invoices)
    policies.json             # Category return/warranty/DOA/statutory rules
    policy_references.json    # Authoritative policy & regulatory reference links
    history.json              # Past return records (empty by default)
    mock-responses.json       # Deterministic AI fallback outputs
  types.ts                    # Shared TypeScript contracts for frontend
docs/
  POLICY_REFERENCES.md        # Amazon India, Flipkart & E-Commerce Rules 2020 documentation
public/demo/                  # Sample product photos & generated invoice PNGs
```

## 4. Data contracts (`lib/types.ts`)

```ts
export type Eligibility = "eligible" | "not_eligible" | "needs_review";
export type Action = "restock" | "refurbish_resell" | "repair" | "recycle";

export interface ReturnRequest {
  orderId: string;
  customerId: string;
  reason: "damaged" | "defective" | "wrong_item" | "changed_mind" | "warranty";
  description: string;
  imageDataUrls: string[];       // base64 from upload
  invoiceNumber?: string;
}

export interface EligibilityResult {
  verdict: Eligibility;
  checks: { rule: string; passed: boolean; detail: string }[];
  policyClause: string;
}

export interface DamageResult {
  damageType: "none" | "crack" | "dent" | "scratch" | "water" | "burn" | "other";
  severity: number;              // 0-10
  missingParts: string[];
  descriptionMatchesImage: boolean;
  summary: string;
}

export interface FraudResult {
  riskScore: number;             // 0-100
  level: "low" | "medium" | "high";
  flags: { code: string; weight: number; detail: string }[];
}

export interface Recommendation {
  action: Action;
  options: { action: Action; netValue: number; note: string }[];  // all options, ranked
  confidence: number;            // 0-1
  report: string;                // LLM-written staff report (markdown)
}

export interface ReturnCase {
  id: string;
  createdAt: string;
  request: ReturnRequest;
  order?: Order;
  eligibility: EligibilityResult;
  damage: DamageResult;
  fraud: FraudResult;
  recommendation: Recommendation;
  status: "auto_approved" | "needs_review" | "held" | "rejected" | "staff_approved" | "staff_overridden";
  imageHashes: string[];
}
```

(`Order` = `{ id, customerId, customerName, product, category, price, purchaseDate, deliveryDate, serial, warrantyMonths, invoiceNumber }`.)

## 5. The five agents: spec

### 5.1 Intake (`agents/intake.ts`)
- Validate input with `zod`.
- Look up order by `orderId` in `orders.json`. If missing, fail with a clear message ("Order not found").
- Check `invoiceNumber` matches the order's invoice (mismatch becomes a fraud flag `INVOICE_MISMATCH`).
- Compute dHash for every uploaded image (`hash.ts`).
- Output: normalised `ReturnRequest` + `Order` + `imageHashes`.

### 5.2 Eligibility (`agents/eligibility.ts`), pure rules, no LLM
Load rules from `policies.json` by product category. Checks:
- **Return window:** `today - deliveryDate <= returnWindowDays`
- **Warranty:** if reason is `defective`/`warranty`, `today - purchaseDate <= warrantyMonths`
- **Category restrictions:** e.g. no change-of-mind returns on `hygiene` category
- **Serial registered:** serial exists on the order
- Verdict: all passed -> `eligible`; a hard rule failed -> `not_eligible`; soft failure (within 3 days of the window edge, etc.) -> `needs_review`. Always return the exact policy clause text.

### 5.3 Damage Inspection (`agents/damage.ts`), vision LLM
- Send images + customer description + the product's expected-parts checklist to the model.
- Prompt it to return **strict JSON** matching `DamageResult` (no prose). Validate with `zod`; on parse failure retry once, then use the mock fallback.
- Key behaviour: set `descriptionMatchesImage=false` when the customer claims damage the photo doesn't show.
- System prompt sketch:
  > You are a returns inspector. Given product photos, the customer's claim, and the expected parts list, return ONLY JSON: damageType, severity (0-10), missingParts[], descriptionMatchesImage, summary (max 25 words). Be conservative: don't invent damage you can't see.

### 5.4 Fraud Detection (`agents/fraud.ts`), rules + weighted score
Start at 0 and add weights, capped at 100. Every flag carries a human-readable reason.

| Flag code | Trigger | Weight |
|---|---|---|
| `DUPLICATE_IMAGE` | dHash hamming distance <= 5 vs any hash in `history.json` or existing cases | 40 |
| `DUPLICATE_SERIAL` | serial already returned/claimed before | 35 |
| `HIGH_RETURN_RATE` | customer returned > 30% of orders / >= 3 returns in 90 days | 20 |
| `QUICK_RETURN_HIGH_VALUE` | returned within 24h of delivery and price > threshold | 10 |
| `CLAIM_PHOTO_MISMATCH` | `descriptionMatchesImage === false` | 25 |
| `INVOICE_MISMATCH` | invoice number differs from order | 30 |
| `SHARED_ADDRESS_CLUSTER` | same address/device across >= 3 customers with returns | 15 |

Levels: `0-29 low`, `30-59 medium`, `60-100 high`.

### 5.5 Decision + Report (`agents/decision.ts`)
1. **Net-value calculator (deterministic):** for each action compute
   `netValue = expectedResalePrice - (repairCost + refurbCost + logisticsCost)`
   using severity-based multipliers (example table):
   - severity 0-1 -> restock (resale 95% of price, cost low)
   - severity 2-4 -> refurbish_resell (resale 70%)
   - severity 5-7 -> repair (resale 55%, repair cost 20% of price)
   - severity 8-10 or missing critical parts -> recycle (salvage 10%)
   Pick the max `netValue`; return all options ranked.
2. **Status routing:** fraud `low` + eligible -> `auto_approved`; `medium` or `needs_review` -> `needs_review`; `high` -> `held`; `not_eligible` -> `rejected`.
3. **LLM report:** feed all structured results to the model, ask for a short staff report: *Summary, Evidence, Recommended action, Risk notes, Suggested next step* (max ~150 words, markdown). Mock fallback available.

## 6. Orchestrator (`lib/pipeline.ts`)

```ts
export async function runPipeline(req: ReturnRequest): Promise<ReturnCase> {
  const { order, imageHashes } = await intake(req);
  const eligibility = eligibilityCheck(order, req);
  const damage = await inspectDamage(req, order);           // parallelisable
  const fraud = await detectFraud(req, order, damage, imageHashes);
  const recommendation = await decide(order, eligibility, damage, fraud);
  return saveCase({ /* ...assemble ReturnCase */ });
}
```

`POST /api/returns` calls `runPipeline` and returns the case JSON.

## 7. UI spec

**Customer portal (`/return`)**
- Form: order ID (dropdown of seeded orders for speed), reason, description, image upload (multi), invoice number.
- "Submit return" shows a **live pipeline stepper**: 5 steps lighting up with a spinner then a tick as results arrive. This is the main "wow"; fake the step timing (400-800 ms each) if the API returns everything at once.
- Result screen: verdict badge, damage summary, recommended action.

**Staff dashboard (`/dashboard`)**
- Table of cases: ID, customer, product, status badge (colour-coded), risk score pill, recommended action.
- Top stat cards: total cases, auto-approved, held for review, estimated recovery value (sum of net values).

**Case detail (`/dashboard/[id]`)**
- Left: uploaded images with detected damage summary.
- Middle: pipeline timeline with each stage's output (eligibility checks list, fraud flags with weights).
- Right: AI staff report + net-value comparison bar chart for the 4 actions + **Approve / Override (with dropdown) / Escalate** buttons (PATCH the status).

Design: clean, light theme, one accent colour, large readable badges. Green = low, amber = medium, red = high risk.

## 8. Seed data and demo scenarios

Create **5 orders** and matching demo images in `public/demo/`:

| # | Scenario | Expected result |
|---|---|---|
| A | Genuine: phone with cracked screen, within window, new customer | Eligible, damage `crack` sev ~6, fraud low, **repair**, auto-approved |
| B | Duplicate: same cracked-screen image (slightly cropped or re-saved) on a different order | `DUPLICATE_IMAGE` fires, risk high, **held** |
| C | Expired: headphones returned 45 days after delivery (30-day window) | **Not eligible**, policy clause shown |
| D | Mismatch: customer says "arrived shattered", photo shows an intact product | `CLAIM_PHOTO_MISMATCH`, medium risk, needs review |
| E | Serial abuser: customer with 4 returns in 60 days | `HIGH_RETURN_RATE`, medium/high risk |

Pre-seed `history.json` with the hash of scenario A's image so B triggers instantly, and put 3 past returns for the customer in E.
Add one **"Load demo case"** button per scenario on `/return` that pre-fills the form (saves typing during the demo).

## 9. Time-boxed plan (60 minutes)

| Time | Milestone | Done when |
|---|---|---|
| 0-8 min | **Scaffold**: create app, install deps, `types.ts`, `db.ts`, seed JSON files | `npm run dev` runs; seed data loads |
| 8-20 min | **Backend agents**: intake, eligibility, fraud (+ `hash.ts`), decision calculator | Call each via a scratch route and get correct JSON |
| 20-30 min | **AI agents**: `ai.ts`, damage (vision JSON), report generation, mock fallback, `pipeline.ts`, `POST /api/returns` | Scenario A returns a full case through curl/Postman |
| 30-42 min | **Customer portal**: form, demo-case buttons, live pipeline stepper, result card | Submit scenario A from the browser, see the result |
| 42-52 min | **Staff dashboard + case detail**: table, stats, report, approve/override | Open a case, press Approve, status updates |
| 52-58 min | **Demo rehearsal**: run scenarios A-D in order, fix breakages only | All four run cleanly twice |
| 58-60 min | **Freeze**: `USE_MOCK_AI` fallback ready, tabs open, start the demo | No more code changes |

**If you are running behind:** cut in this order: (1) charts, (2) scenario E, (3) staff override dropdown, (4) real LLM report (use the mock). Never cut the pipeline stepper, the duplicate-image catch, or the staff report.

## 10. Demo script for judges (about 2 minutes)

1. **Hook (10s):** "Retailers lose money to fraudulent returns and can't decide what to do with returned goods. Our agent handles both in seconds."
2. **Scenario A (30s):** genuine cracked-phone return. Show the stepper, eligibility checks, damage analysis, low risk, **recommendation: Repair, net value shown**.
3. **Scenario B (25s):** resubmit the same photo under another order. **Duplicate caught, risk 80+, refund held.** "Humans never see this unless it matters."
4. **Scenario C (15s):** expired return. Instant rejection with the exact policy clause.
5. **Dashboard (30s):** open the held case, show the AI staff report and fraud reasons, click **Approve/Override**. "The AI recommends, a human decides on risky cases."
6. **Close (10s):** "Rules for policy, ML signals for fraud, vision LLM for damage, and every decision is explainable and auditable."

## 11. Definition of done

- [ ] Scenarios A, B, C, D run end to end from the UI with correct outcomes
- [ ] Pipeline stepper animates; each stage's output is visible on the case page
- [ ] Staff can approve/override and the status changes in the dashboard
- [ ] App works with `USE_MOCK_AI=true` (no internet) and with real AI
- [ ] No unhandled errors in the console during the demo flow
- [ ] README has run instructions (3 lines)

## 12. Judge Q&A cheat-sheet

- **Why not an LLM for everything?** Policy needs deterministic, auditable rules; fraud needs repeatable scoring; the LLM is used where it is strongest: reading images and explaining decisions.
- **False positives?** Only low-risk, eligible cases are auto-approved; medium and high always reach a human, and every score comes with reasons.
- **Training data?** The prototype uses rules and a pretrained vision model, so it needs no training data. Staff decisions are logged as labels to train an anomaly model (Isolation Forest/XGBoost) in the next phase.
- **Scalability?** Swap `policies.json` for a retailer's rules, move the in-memory store to PostgreSQL, add a queue for image processing.
- **Privacy?** Minimal personal data, images stored encrypted in production, and no customer is auto-rejected on an AI score alone.
