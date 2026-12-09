# FHN Smeta Yoxlama (Kapital Bank)

Production estimate checker: React SPA on Vercel, FastAPI on Render, Supabase Auth + Postgres + Storage.

## Architecture

- **Frontend** (`frontend/`): Vite + React. Supabase Auth for sessions. Calls the API with the user JWT.
- **Backend** (`backend/`): FastAPI. Verifies Supabase JWTs, parses uploads, optional OpenAI matching, scoring, multi-format reports.
- **Supabase**: Auth users, `profiles` / `estimates` / `estimate_lines` / `reference_prices` / `audit_logs`, private `estimates` storage bucket.

## Admin bootstrap

- Email: `admin@kapitalbank.az`
- Temporary password: `Admin123!` (forced reset on first login when `must_reset` is true)
- Only admins can create more users from **Users & Permissions**.

## Local frontend

```bash
cd frontend
cp .env.example .env   # set VITE_SUPABASE_* and VITE_API_URL
npm install
npm run dev
```

Without `VITE_API_URL`, the app falls back to the original client-only IndexedDB store.

## Local API

```bash
cd backend
cp .env.example .env   # set SUPABASE_URL, anon key, service role key, JWT secret, optional OPENAI_API_KEY
py -3 -m pip install -r requirements.txt
py -3 -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

Parser smoke test (no Supabase required):

```bash
cd backend
py -3 scripts/test_parsing.py
```

Seed / reset admin password (needs service role):

```bash
cd backend
py -3 scripts/seed_admin.py
```

## Deploy

- **Frontend**: Vercel (repo root or `frontend/`). Set `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_API_URL`.
- **API**: Render Blueprint (`render.yaml`) builds `backend/Dockerfile`. Bind is `0.0.0.0:$PORT`. Set secret env vars in the dashboard.

## Supported uploads

CSV, TXT, XLSX, XLSM, legacy XLS, PDF (tables + text; OCR when Tesseract is present), DOCX.

## Reports / templates

CSV, Excel, PDF, Word for blank templates and completed check reports.
