# Cognito AI – Architecture & Roadmap (Phase 1)

## 1. System architecture
```
Browser (React + TS + Tailwind)
   │  REST (JSON)  +  SSE (streamed tokens)
   ▼
Nginx (prod) ──► FastAPI (async)
                   ├─ auth        (Argon2, JWT access + rotating refresh cookie, Google OAuth)
                   ├─ chat engine (context builder, SSE streaming, stop, regenerate, edit)
                   ├─ providers   (BaseProvider → OpenAI | Gemini | Anthropic, fallback chain)
                   ├─ files       (validate → store → extract → chunk)
                   ├─ voice       (STT/TTS through provider APIs)
                   ├─ search      (Tavily/Brave API → fetch → summarize → real citations)
                   ├─ memory      (opt-in, user-approved, CRUD)
                   └─ admin       (role-gated analytics)
   ├─► PostgreSQL 16 (users, chats, messages, memories, files, usage_events)
   └─► Redis 7 (rate limits, stop-generation flags, cache)
```

## 2. Technology decisions
| Area | Choice | Why |
|---|---|---|
| Streaming | **SSE** (not WebSocket) | One-way token stream fits; works through proxies; stop = client abort + Redis flag. WebSocket reserved for realtime voice later. |
| ORM | SQLAlchemy 2.0 async + asyncpg + Alembic | Non-blocking, migrations required by spec |
| Passwords | Argon2id | Current best practice |
| Tokens | 15-min JWT access + 14-day rotating refresh in httpOnly cookie | Limits XSS/token theft impact |
| Providers | Abstract `BaseProvider` (`stream`, `list_models`, `supports_vision`) | New model = one new class |
| Frontend build | Vite + React 18 + TS | Fast, simple |
| State/data | Zustand + TanStack Query | Light, predictable |
| Markdown/code | react-markdown + rehype-highlight | Syntax highlighting, copy buttons |
| Files | pypdf, python-docx, openpyxl, pandas; magic-byte validation; UUID names; size caps | Safe extraction, no execution |
| Search | Tavily (swappable) | Real API; no key = feature shown as unavailable |
| Memory | Postgres rows (pgvector optional later) | User-controlled, auditable |
| Tests | pytest + httpx; Vitest + Testing Library | Per spec |

## 3. Folder structure
```
cognito-ai/
├─ backend/
│  ├─ app/
│  │  ├─ api/v1/        routes
│  │  ├─ core/          config, security, logging, rate limit
│  │  ├─ db/ (models/)  SQLAlchemy models, session
│  │  ├─ schemas/       Pydantic models
│  │  ├─ services/      chat, usage, etc.
│  │  ├─ providers/     openai / gemini / anthropic
│  │  ├─ auth/  files/  voice/  search/  memory/  admin/
│  │  └─ main.py
│  ├─ alembic/versions/  ├─ tests/{unit,integration}  ├─ Dockerfile
├─ frontend/src/{components/{chat,layout,admin,ui},pages,hooks,lib,store,styles,tests}
├─ deploy/nginx/  scripts/  storage/uploads/  docs/
├─ docker-compose.yml  .env.example
```

## 4. Security principles baked in
No hard-coded keys; providers without keys are reported unavailable; per-user query scoping on every table; rate limiting via Redis; strict upload validation; prompt-injection defence (retrieved web/file text is delimited as untrusted data, never as instructions); no server-side execution of generated code; log redaction.

## 5. Roadmap
1. Architecture + scaffold ✅ (this)
2. Frontend dashboard (dark/light, sidebar, chat UI)
3. FastAPI core (DB session, models, Alembic)
4. Providers + SSE streaming
5. Auth + PostgreSQL
6. History + memory
7. File intelligence
8. Code / image / voice / web research
9. Admin analytics
10. Tests, hardening, Docker prod, deploy docs

## 6. Open points
- Branding: your brief says "Cognito AI" but the sidebar spec says "NEXORA AI". I used **Cognito AI**; the name is a single config value. Note "Amazon Cognito" is a well-known AWS product, so consider a trademark check.
- Gemini/Anthropic/OpenAI model IDs change often; Phase 4 will fetch available models from each API instead of hardcoding.

## Phase 4 notes (AI providers & streaming)
- Providers use plain `httpx` against each vendor's REST API (no vendor SDKs): one shared connection pool, identical streaming/cancellation handling, small dependency surface.
- Model lists are fetched live from each provider and cached for 10 minutes; a requested model must appear in that list (also blocks path/URL injection through the model name).
- Fallback happens only if the primary provider fails *before* any text was sent, to a provider listed in `FALLBACK_PROVIDERS` that has a `*_DEFAULT_MODEL`. The UI is told via a `meta` event with `fallback: true`.
- **Stop generation = the browser aborts the request.** The server then closes the upstream connection and records the call as `cancelled`. (The Redis stop-flag from the Phase 1 plan is only needed once multiple workers/background jobs exist.)
- Usage is read from provider responses; if a provider reports none, a clearly flagged estimate (~4 chars/token) is used. Every call writes a `usage_events` row (best-effort; never blocks chat).
- Clients can only send `user`/`assistant` turns; the system prompt is server-side only.
- Phase 4 chat is **anonymous** (no accounts yet) and stateless: the browser sends the conversation each time. Phase 5 adds auth; Phase 6 moves history to the database.
- Known limit: no heartbeat during long silent "thinking" periods; reverse-proxy read timeouts are configured in Phase 10.
