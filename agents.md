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

1. **Single Next.js app (App Router, TypeScript).** Backend = Next.js route handlers. No separate server.
2. **No auth, no real database.** Use an in-memory store seeded from JSON (see `lib/db.ts`).
3. **Rules for policy, statistics for fraud, LLM for vision + explanation.** Do not use an LLM where a rule works.
4. **Every AI call must have a deterministic fallback** (canned response keyed by seed case) so the demo never dies on a network or API error.
5. **Build vertically:** get one case flowing end to end by minute 30, then polish.
6. **Do not** train models, add Docker, write tests, or add features not listed here.
7. Keep files small. Prefer clarity over abstraction. Comment only the non-obvious.
8. After each milestone, run `npm run dev` and verify in the browser before continuing.

## 2. Stack

| Layer | Choice |
|---|---|
| Framework | Next.js 14+ (App Router), TypeScript |
| UI | Tailwind CSS + shadcn/ui (or plain Tailwind), lucide-react icons |
| AI (vision + report) | Anthropic SDK (`@anthropic-ai/sdk`), model from `ANTHROPIC_MODEL` env var (default `claude-sonnet-5-5`) |
| Image hashing | `sharp` (dHash, perceptual duplicate detection) |
| State | In-memory store on `globalThis` (survives hot reload) |
| Charts (optional) | `recharts` for the risk gauge / stats |

Setup:

```bash
npx create-next-app@latest smart-returns --ts --tailwind --app --eslint --no-src-dir --import-alias "@/*"
cd smart-returns
npm i @anthropic-ai/sdk sharp lucide-react zod
```

`.env.local`:

```
ANTHROPIC_API_KEY=sk-ant-...
ANTHROPIC_MODEL=claude-sonnet-5-5
USE_MOCK_AI=false   # set true to force canned AI responses (demo safety net)
```

## 3. Repo structure

```
app/
  page.tsx                    # Landing + links to portal / dashboard
  return/page.tsx             # Customer return portal (form + upload)
  dashboard/page.tsx          # Staff dashboard (case list)
  dashboard/[id]/page.tsx     # Case detail: pipeline timeline + report + approve/override
  api/returns/route.ts        # POST: run full pipeline; GET: list cases
  api/returns/[id]/route.ts   # GET case; PATCH staff decision
lib/
  types.ts                    # All shared types (section 4)
  db.ts                       # In-memory store + seed loading
  pipeline.ts                 # Orchestrator: runs the 5 agents in order
  agents/
    intake.ts                 # Validate + normalise + order lookup
    eligibility.ts            # Rule engine
    damage.ts                 # Vision LLM damage analysis
    fraud.ts                  # Rules + scoring + image hashing
    decision.ts               # Net-value calculator + LLM report
  ai.ts                       # Anthropic client wrapper + mock fallback
  hash.ts                     # dHash + hamming distance
data/
  orders.json                 # Seed orders (customers, products, dates, serials)
  policies.json               # Return/warranty rules per category
  history.json                # Past returns (for fraud patterns + known image hashes)
  mock-responses.json         # Canned AI outputs per demo scenario
public/demo/                  # 4-5 demo product images (genuine, damaged, duplicate, stock)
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
