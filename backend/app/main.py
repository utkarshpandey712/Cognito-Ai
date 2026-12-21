from pathlib import Path
from dotenv import load_dotenv

for _parent in Path(__file__).resolve().parents:
    _env_file = _parent / ".env"
    if _env_file.exists():
        load_dotenv(_env_file, override=True)
        break


import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app import __version__
from app.api.v1.router import api_router
from app.core.config import get_settings
from app.core.errors import register_error_handlers
from app.core.logging import configure_logging
from app.core.middleware import RequestContextMiddleware
from app.core.http import close_http_client
from app.core.redis import close_redis
from app.db.session import dispose_engine
from app.providers.registry import reset_registry

log = logging.getLogger("app")


def _find_frontend_dist() -> Path | None:
    for parent in Path(__file__).resolve().parents:
        candidate = parent / "frontend" / "dist"
        if (candidate / "index.html").is_file():
            return candidate
    return None


@asynccontextmanager
async def lifespan(app: FastAPI):
    s = get_settings()
    log.info(
        "Starting %s v%s (%s); providers configured: %s",
        s.app_name,
        __version__,
        s.environment,
        ", ".join(s.enabled_providers) or "none",
    )
    yield
    reset_registry()
    await close_http_client()
    await close_redis()
    await dispose_engine()


def create_app() -> FastAPI:
    s = get_settings()
    configure_logging(s.log_level, json_logs=s.is_production)
    app = FastAPI(
        title=s.app_name,
        version=__version__,
        lifespan=lifespan,
        docs_url=None if s.is_production else "/docs",
        redoc_url=None,
        openapi_url=None if s.is_production else "/openapi.json",
    )
    # Added first => inner. RequestContext is added last => outermost, so every response gets headers.
    app.add_middleware(
        CORSMiddleware,
        allow_origins=s.cors_origin_list,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "X-Request-ID"],
        expose_headers=["X-Request-ID"],
    )
    app.add_middleware(RequestContextMiddleware)
    register_error_handlers(app)
    app.include_router(api_router)

    # Serve frontend build (React/Vite dist) on the same domain/server
    frontend_dist = _find_frontend_dist()
    if frontend_dist is not None:
        assets_dir = frontend_dist / "assets"
        if assets_dir.is_dir():
            app.mount(
                "/assets",
                StaticFiles(directory=assets_dir),
                name="frontend-assets",
            )

        index_file = frontend_dist / "index.html"
        dist_root = frontend_dist.resolve()

        @app.get("/{full_path:path}", include_in_schema=False)
        async def serve_spa(full_path: str):
            if full_path == "api" or full_path.startswith(
                ("api/", "docs", "redoc", "openapi.json")
            ):
                raise HTTPException(status_code=404, detail="Not found")

            target = (dist_root / full_path).resolve()
            if full_path and target.is_relative_to(dist_root) and target.is_file():
                return FileResponse(target)
            return FileResponse(index_file)

    return app


app = create_app()