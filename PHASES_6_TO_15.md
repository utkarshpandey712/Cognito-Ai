# COGNITO AI — Phases 6 to 15

This is an incremental extension of the Phase 5 authenticated project. It adds usable feature foundations while documenting what is deliberately not included.

| Phase | Feature | Included in this build |
|---|---|---|
| 6 | Persistent chat history | Conversations/messages stored per account; frontend restores server conversations |
| 7 | User memory | Explicit memory save/list/delete; approved memories are added to chat context |
| 8 | Documents | Upload and text extraction for TXT, MD, CSV, JSON, PDF; upload size limit |
| 9 | Web research | Tavily search results with source URLs |
| 10 | Voice | Browser speech-to-text dictation in the code helper on supported browsers |
| 11 | Image understanding | Gemini image analysis endpoint |
| 12 | Code assistant | Gemini code explanation/review; no execution of user code |
| 13 | Admin | Basic counts endpoint, admin-role protected |
| 14 | Settings | Per-account preferences and memory enabled flag |
| 15 | Hardening | Auth checks, per-user ownership checks, upload allowlist/limits, rate limits, production secret guard |

## Required environment variables

- `GEMINI_API_KEY` — required for Gemini chat, image understanding and code helper.
- `TAVILY_API_KEY` — optional; required for web research.
- `SECRET_KEY` — use a random value of at least 32 characters for production.
- `UPLOAD_DIR` and `MAX_UPLOAD_MB` — configure local upload storage and size limit.

## Important boundaries

- Document extraction is implemented; a full vector database / RAG pipeline over many files is not.
- Browser dictation is implemented; a continuous live voice agent and text-to-speech conversation are not.
- Image understanding is implemented; image generation is not.
- Code assistance is advisory and does not run code. No arbitrary code execution or sandbox is provided.
- Admin reporting is basic. There is no billing, subscription management or user moderation console.
- Production use still needs deployment configuration, HTTPS, managed secrets, backups, monitoring, security review and end-to-end testing.
