# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Next.js (App Router, TypeScript), Tailwind CSS, `lucide-react`, `sharp` (perceptual dHash duplicate detection), `zod`, `@google/genai` (Gemini vision damage analysis and staff report generation, configurable via `GEMINI_MODEL` and `GEMINI_API_KEY`), `recharts` (optional net-value bar chart). In-memory store on `globalThis` seeded from JSON files under `data/`. No auth, no external database.

## Users

Primary users are internal warehouse and returns-desk specialists performing high-volume daily triage of product return and warranty requests. Secondary audience is reviewers/stakeholders viewing the end-to-end 5-stage pipeline in a live demo.

## Product Purpose

Triage incoming product returns and warranty claims in seconds through a five-stage pipeline: **Intake -> Eligibility -> Damage Inspection -> Fraud Detection -> Decision + Staff Report**. Output an eligibility verdict, visual damage analysis, weighted fraud risk score with explicit reasons, a ranked net-value recovery action (`restock`, `refurbish_resell`, `repair`, `recycle`), and a concise markdown staff report so operators can approve, override, or escalate from the triage queue.

## Positioning

Deterministic rules handle policy and fraud scoring; statistical/perceptual image hashing (`sharp` dHash) catches reused photos; a multimodal Gemini vision model handles damage inspection and plain-language explanations. Every AI call has a deterministic mock fallback keyed by demo scenario so operations and demos never stall on network or API failures.

## Operating Context

Warehouse / returns-desk triage environment under bright overhead lighting, desktop-first (with usable mobile/tablet layouts). Operators scan dense queues of open cases, inspect product photos alongside customer claims, verify exact policy clauses and fraud weights, compare net recovery values across disposition options, and log approve/override/escalate decisions.

## Capabilities and Constraints

- Routes: `/` (overview / launcher into portal and triage queue), `/return` (return intake portal with demo-case loaders, multi-image upload, live 5-stage pipeline stepper, result view), `/dashboard` (staff triage queue with KPI summary strip and filterable table), `/dashboard/[id]` (case detail with uploaded evidence, 5-stage timeline, AI staff report, net-value recovery comparison chart, and approve/override/escalate actions).
- API: `POST /api/returns` (run pipeline, return created case), `GET /api/returns` (list cases), `GET /api/returns/[id]` (fetch case), `PATCH /api/returns/[id]` (update staff decision status and optional override action/note).
- Env config: `GEMINI_API_KEY`, `GEMINI_MODEL` (default `gemini-2.5-flash`), `USE_MOCK_AI` (`false` when key is configured; automatic deterministic fallback on missing key or API error).
- Constraints: single Next.js app, no auth, no external database, no model training, no Docker.

## Brand Commitments

Honors the spec's functional visual clarity: clean light theme, single accent color, unmistakable color-coded risk and status signals (green = low, amber = medium, red = high).

## Evidence on Hand

- Product specification: `agents.md`
- 5 seeded demo scenarios (A: genuine cracked phone, B: duplicate image fraud, C: expired headphones, D: claim-vs-photo mismatch, E: serial high-return-rate customer) with matching product images to be generated in `public/demo/`.
- Seed JSON data (`data/orders.json`, `data/policies.json`, `data/history.json`, `data/mock-responses.json`). All customer, order, and return records are synthetic demo data.

## Product Principles

1. **Rules for policy, math for fraud, AI for vision and prose.** Never let an LLM decide what a deterministic rule or weighted score can prove auditably.
2. **Explainability before automation.** Low-risk eligible claims auto-approve; medium/high-risk claims always route to a human with explicit flags, weights, and policy clauses.
3. **Graceful fallback always.** Missing API keys or network errors seamlessly fall back to deterministic mock responses and clearly indicate live vs. fallback provenance.
4. **High-volume scanability.** Queue triage favors tabular clarity, keyboard focus, crisp alignment, and unmistakable status/risk differentiation over decorative chrome.
