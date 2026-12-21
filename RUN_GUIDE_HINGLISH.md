# Cognito AI — VS Code Run Guide (Windows)

## Important: which ZIP should you use?
Use **cognito-ai-phase4.zip only**. Phase 4 is the latest cumulative version; do not extract all four ZIPs into the same folder or overwrite files randomly.

## What is implemented in Phase 4
- React + TypeScript + Vite chat dashboard with dark/light theme, chat history in this browser, pin/delete/search conversations.
- FastAPI backend and streaming chat responses.
- OpenAI, Gemini and Anthropic provider adapters, model catalogue and provider fallback.
- PostgreSQL/SQLAlchemy models and Alembic initial migration; Redis integration, health/readiness endpoints, rate limiting, logging and tests.

## Feature coverage in this build
- Phase 5: email/password registration and login, hashed passwords, short-lived access tokens and rotating HttpOnly refresh cookies. Google OAuth is not included.
- Phase 6: conversations and messages are stored per signed-in account; chat stream claims a local UUID and saves each turn.
- Phase 7: user-approved memory CRUD; enabled memories are added to the assistant context. No automatic memory extraction is performed.
- Phase 8: TXT/MD/CSV/JSON/PDF extraction and image understanding with Gemini. File contents are extracted and previewed; automatic retrieval-augmented chat over large document libraries is not included.
- Phase 9: Tavily web research with source URLs; requires `TAVILY_API_KEY`.
- Phase 10: browser speech-to-text dictation in the code helper where Web Speech API is supported. Dedicated live voice conversation and speech output are not included.
- Phase 11: Gemini image understanding endpoint. Image generation is not included.
- Phase 12: code explanation/review endpoint. It never executes submitted code; no remote code sandbox is included.
- Phase 13: basic admin overview counters, available only to accounts whose database role is `admin`.
- Phase 14: saved account preferences and memory controls in the workspace panel.
- Phase 15: safer defaults, upload size/type limits, ownership checks, secret separation and production config guard. Monitoring, backups, deployment automation and independent security review remain necessary.

## Software needed
- Windows 10/11
- VS Code
- Python **3.12**
- Node.js **20 or newer** (LTS recommended)
- Git (optional but recommended)
- Docker Desktop (recommended for PostgreSQL + Redis)
- One AI provider API key: OpenAI OR Gemini OR Anthropic. Keep it private; never paste it into frontend code or GitHub.

## Setup
1. Extract this ZIP. Open the extracted `CognitoAI-Phase4-Ready` folder in VS Code.
2. Open VS Code Terminal → PowerShell.
3. At project root, create environment file:
   `Copy-Item .env.example .env`
4. Open `.env`; add ONE key, for example `GEMINI_API_KEY=your_real_key_here`. Leave unused provider keys blank. Keep `ENVIRONMENT=development`.
5. Generate a local secret:
   `python -c "import secrets; print(secrets.token_urlsafe(48))"`
   Copy its output into `SECRET_KEY` in `.env`.
6. Start database services from project root (Docker Desktop must be running):
   `docker compose up -d db redis`
7. Backend terminal:
   `cd backend`
   `py -3.12 -m venv .venv`
   `.\.venv\Scripts\Activate.ps1`
   If PowerShell blocks activation, run this once in that terminal:
   `Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass`
   Then activate again.
   `python -m pip install --upgrade pip`
   `pip install -r requirements-dev.txt`
   `alembic upgrade head`
   `uvicorn app.main:app --reload`
8. Check backend:
   `http://localhost:8000/api/v1/health`
   `http://localhost:8000/api/v1/health/ready`
   `http://localhost:8000/docs`
9. Open a SECOND VS Code terminal for frontend:
   `cd frontend`
   `npm install`
   `npm run dev`
10. Open `http://localhost:5173`. Select the provider/model from the top menu and send a test message.

## Without Docker
The default database URL expects PostgreSQL and Redis. The easiest route is Docker Desktop. If you do not want Docker, you must separately install and configure PostgreSQL 16 and Redis 7, then ensure the credentials/ports match `.env`. SQLite alone is not a drop-in replacement for this configuration.

## Tests / production build
Backend terminal (inside `backend`, with venv active):
`pytest -v`
Frontend terminal (inside `frontend`):
`npm test`
`npm run build`

## Common problems
- `py` not found: install Python 3.12 and enable “Add Python to PATH”; reopen VS Code.
- `npm` not found: install Node.js 20+ and reopen VS Code.
- Database connection refused: ensure Docker Desktop is running and `docker compose up -d db redis` succeeded.
- No models shown: check provider key spelling in root `.env`, restart backend, and check `/api/v1/models`.
- Chat cannot reach server: backend must be running at port 8000; frontend at 5173.
- Do not commit `.env`, API keys, `.venv`, `node_modules`, or uploaded private files.

## Admin account setup (manual and deliberate)
New accounts are normal users by default. To grant administrator access to your own account, first register and then run this SQL against your local PostgreSQL database (replace the email with your own):

```sql
UPDATE users SET role = 'admin' WHERE email = 'your-email@example.com';
```

Never expose admin access to an account you do not control. The admin panel currently shows basic counts only.

## API routes added in this build
- `GET/POST /api/v1/conversations`, `GET/PATCH/DELETE /api/v1/conversations/{id}`
- `GET/POST /api/v1/memory`, `DELETE /api/v1/memory/{id}`
- `GET/PATCH /api/v1/settings`
- `GET/POST /api/v1/files` (multipart upload; TXT, MD, CSV, JSON, PDF)
- `POST /api/v1/research` (requires Tavily key)
- `POST /api/v1/image/understand` (Gemini vision)
- `POST /api/v1/code-assistant` (advisory only; does not execute code)
- `GET /api/v1/admin/overview` (admin role only)

## Current status
This update adds the Phase 6–15 feature foundations to the Phase 5 project. It is **not a finished ChatGPT-equivalent production service**: dedicated live voice, image generation, full RAG over uploaded files, code execution, billing, deployment automation, monitoring, backups and independent security testing are not included. Run the tests locally before using it beyond development.
