---
version: 1
slug: "app-dashboard-page-tsx"
primary_target: "app/dashboard/page.tsx"
related_targets: ["app/page.tsx","app/return/page.tsx","app/dashboard/[id]/page.tsx"]
---

# Returns Triage Workbench Surface Brief

## Scope & Mode
Primary routes: `/`, `/return`, `/dashboard`, `/dashboard/[id]`.
Visitor mode: **Operate** (internal warehouse/returns-desk triage under overhead daylight, optimized for high-volume daily decisions and live 5-stage pipeline demos).

## Audience & Task
Warehouse specialists and returns leads triaging incoming claims, inspecting photos against claims, checking policy clauses and fraud flags, comparing recovery net values, and approving/overriding/escalating cases.

## Direction contract
- THESIS: A precision receiving-bay quality-control workbench that replaces generic SaaS card-soup with a structured hairline ledger, live 5-stage inspection rail, and unmistakable color-coded disposition signals.
- OWN-WORLD: Light daylight canvas (`#F5F6F8`) with crisp white inspection sheets (`#FFFFFF`), graphite structural hairlines (`#DFE3E8`), ink `#14181F` and muted `#525B69`, one disciplined cobalt accent (`#134E8E`), and strict semantic outcome tokens (low/pass `#157347`, medium/review `#B45309`, high/reject `#B91C1C`). Public Sans for UI/prose and JetBrains Mono strictly for order IDs, serials, dHash hex, invoices, and tabular amounts. Sharp `rounded-sm`/`rounded-md` geometry, flat crisp elevation, zero glassmorphism, zero gradient text, zero colored left-border card stripes.
- STORY: Operators immediately see queue volume, risk posture, and recovery value; jump into a case to inspect photo evidence beside deterministic eligibility checks, fraud weights, ranked net-value bars, and Gemini staff report; or submit a demo return and watch all five stages execute live.
- FIRST VIEWPORT: Clean top operational bar (brand mark, Return Portal, Triage Queue, AI engine status pill) over `/` overview and `/dashboard` triage workbench. On `/dashboard`: 4-column horizontal KPI ledger strip (separated by vertical hairlines, no floating box soup), filter toolbar (status tabs + search), and dense high-contrast triage table filling the viewport with row-click navigation to `/dashboard/[id]`. On `/return`: split intake form (with compact 5-scenario demo loader bar) alongside live 5-stage pipeline stepper and instant verdict sheet.
- FORM: Candidate 7 of 7 — Precision Metrology & Quality-Control Receiving Bay Workbench (seed key `4faa3090`, degraded roll with no challengers, `code-led`).
- FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance.
