# ReturnDesk — Smart Returns & Refund Management Agent

Five-stage returns inspection workbench (**Intake → Eligibility → Damage Inspection → Fraud Detection → Decision + Staff Report**) built with Next.js App Router, TypeScript, Tailwind CSS, `sharp` perceptual hashing (dHash), and **Google Gemini** (`@google/genai`) with deterministic mock fallbacks.

## Project structure

```text
app/                    # Next.js App Router routes & API route handlers
  customer/             # Customer login (/customer/login) & portal (/customer)
  retailer/             # Retailer login (/retailer/login), queue (/retailer), case detail (/retailer/cases/[id])
  api/                  # /api/auth/*, /api/returns/*, /api/status
frontend/               # UI layer (@frontend/*)
  components/           # Portals, login card, header, theme toggle, badges, charts
  lib/                  # Formatting & demo scenario helpers
  styles/globals.css    # Light/dark design tokens & Tailwind v4 setup
backend/                # Domain & AI layer (@backend/*)
  agents/               # intake, eligibility, damage (Gemini), fraud, decision
  services/             # ai (Gemini wrapper), auth (HMAC sessions), db, hash (dHash), pipeline
  data/                 # Seed orders, policies, history, mock fallbacks
  types.ts              # Shared TypeScript contracts
public/demo/            # Synthetic demo product photos
```

## Quick start

```bash
npm install
# Add GEMINI_API_KEY in .env.local (optional — automatic mock fallback works offline)
npm run dev
```

Open `http://localhost:3000` to pick a portal:
- **Customer Portal** (`/customer/login`, demo password `customer123`): e.g. `maya.chen@example.com`, `devon.b@example.com`
- **Retailer Portal** (`/retailer/login`, demo password `retailer123`): `ops@returndesk.local`, `lp@returndesk.local`

## Environment variables (`.env.local`)

- `GEMINI_API_KEY` — Google Gemini API key for live vision damage inspection and staff report generation.
- `GEMINI_MODEL` — defaults to `gemini-2.5-flash`.
- `USE_MOCK_AI` — set to `true` to force deterministic canned responses during offline demos.
