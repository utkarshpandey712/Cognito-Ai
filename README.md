# Cognito AI
See `docs/ARCHITECTURE.md` for the design and roadmap.

## Backend (Windows PowerShell, Python 3.12, Docker Desktop)
    copy .env.example .env
    docker compose up -d db redis            # PostgreSQL 16 + Redis 7
    cd backend
    py -3.12 -m venv .venv
    .\.venv\Scripts\Activate.ps1
    pip install -r requirements-dev.txt
    pytest -v                                # unit + integration tests (no Postgres/Redis needed)
    alembic upgrade head                     # creates all tables in PostgreSQL
    uvicorn app.main:app --reload --no-access-log

Check: http://localhost:8000/api/v1/health (liveness), /api/v1/health/ready (DB + Redis), /docs

Everything in Docker instead:  `docker compose up --build`  (runs migrations automatically)

## Try the chat engine (needs at least one API key in .env, then restart uvicorn)
    curl.exe http://localhost:8000/api/v1/models
    # pick a model ID from the output, put it in body.json:
    '{"provider":"openai","model":"PASTE_MODEL_ID","messages":[{"role":"user","content":"Say hello in 5 words"}]}' | Out-File body.json -Encoding ascii
    curl.exe -N -X POST http://localhost:8000/api/v1/chat/stream -H "Content-Type: application/json" --data "@body.json"

## Frontend (Node.js 20+)
    cd frontend
    npm install
    npm test
    npm run dev      # http://localhost:5173 (proxies /api to :8000)

## Creating a new migration after changing models
    alembic revision --autogenerate -m "describe change"
    # review the generated file, then:
    alembic upgrade head


## Phase 5 — Authentication (added)
- Email/password registration and login using Argon2 password hashing.
- Short-lived JWT access tokens; refresh tokens are random, stored only as SHA-256 hashes, rotated on refresh, and delivered in HttpOnly cookies.
- Logout revokes the refresh token; `/api/v1/auth/me` returns the authenticated user.
- Chat streaming now requires a valid bearer access token.
- Frontend has login/register screens and attempts a refresh-cookie session restore on reload.

### New setup note
Install the updated backend requirements (`pip install -r requirements-dev.txt`); `email-validator` is now required for email validation. Existing Phase 3/4 initial migration already includes `users` and `refresh_tokens`, so a fresh database needs `alembic upgrade head`. For a database already migrated to revision `0001`, no new migration is required for Phase 5.


## Phase 6–15 workspace features
This build adds per-account conversation persistence, user-approved memory, document extraction, Tavily research, Gemini image understanding, browser speech dictation, code review (without execution), basic admin metrics and account preferences. See `RUN_GUIDE_HINGLISH.md` for exact setup, route list, configuration and feature boundaries.
