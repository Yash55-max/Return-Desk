# ReturnDesk — Smart Returns & Refund Management Agent

Five-stage returns inspection workbench with **mandatory invoice verification**, powered by a **Python FastAPI** backend (`backend/app/`) and a **Next.js App Router** frontend (`app/` + `frontend/`), using **Google Gemini** (`gemini-2.5-flash`) for invoice OCR, damage vision inspection, and staff reports with deterministic fallbacks.

## Project structure

```text
backend/                # Python FastAPI backend (port 8000)
  app/
    main.py             # FastAPI endpoints (/api/health, /api/auth/*, /api/invoices/verify, /api/returns/*)
    config.py           # Loads .env.local (GEMINI_API_KEY, GEMINI_MODEL, USE_MOCK_AI)
    models.py           # Pydantic v2 schemas
    agents/             # intake.py, eligibility.py, damage.py, fraud.py, decision.py
    services/           # invoice_verifier.py, ai.py, auth.py, db.py, hash.py (Pillow dHash), pipeline.py
  data/                 # Seed retailer orders, policies, history, mock fallbacks
  requirements.txt      # fastapi, uvicorn, pydantic, pillow, httpx, python-dotenv, pypdf
app/                    # Next.js App Router pages (proxies /api/* to FastAPI)
frontend/               # UI components, helpers, light/dark styles
public/demo/            # Sample product photos & matching/mismatched invoice PNGs
```

## Quick start (two terminals)

### 0. Ensure PostgreSQL is running (local cluster on port 5433)
```bash
/usr/lib/postgresql/18/bin/pg_ctl -D ~/.local/share/returndesk-pg -l ~/.local/share/returndesk-pg/postgres.log start
```

### 1. Start the Python FastAPI backend
```bash
uv venv backend/.venv
uv pip install --python backend/.venv/bin/python -r backend/requirements.txt
backend/.venv/bin/uvicorn app.main:app --app-dir backend --reload --port 8000
```

### 2. Start the Next.js frontend
```bash
npm install
npm run dev
```

Open `http://localhost:3000`:
- **Customer Portal** (`/customer/login`, demo password `customer123`): e.g. `maya.chen@example.com` (includes one-click matching sample & mismatched invoice test buttons)
- **Retailer Portal** (`/retailer/login`, demo password `retailer123`): `ops@returndesk.local`, `lp@returndesk.local`
- **FastAPI Docs:** `http://127.0.0.1:8000/docs`

## Environment variables (`.env.local`)

- `DATABASE_URL` — PostgreSQL connection URI (configured for `postgresql://returndesk:...@127.0.0.1:5433/returndesk`).
- `GEMINI_API_KEY` — Google Gemini API key for live invoice OCR, damage vision inspection, and staff reports.
- `GEMINI_MODEL` — defaults to `gemini-2.5-flash`.
- `USE_MOCK_AI` — set to `true` to force deterministic offline responses.
- `BACKEND_URL` — optional Next.js proxy target (default `http://127.0.0.1:8000`).
