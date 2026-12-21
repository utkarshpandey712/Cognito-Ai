"""Central configuration. All secrets come from environment variables only."""
from functools import lru_cache
from pathlib import Path

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# backend/app/core/config.py -> project root is 3 levels above this folder
_ROOT_ENV = Path(__file__).resolve().parents[3] / ".env"


class Settings(BaseSettings):
    # Later files override earlier ones: project-root .env, then backend/.env
    model_config = SettingsConfigDict(env_file=(_ROOT_ENV, ".env"), extra="ignore")

    app_name: str = "Cognito AI"
    environment: str = "development"
    log_level: str = "INFO"
    secret_key: str = Field(default="dev-only-insecure", min_length=8)
    cors_origins: str = "http://localhost:5173"

    database_url: str = "postgresql+asyncpg://cognito:cognito@localhost:5432/cognito"
    redis_url: str = "redis://localhost:6379/0"
    rate_limit_per_minute: int = 60

    access_token_minutes: int = 15
    refresh_token_days: int = 14

    openai_api_key: str = ""
    gemini_api_key: str = ""
    anthropic_api_key: str = ""
    tavily_api_key: str = ""

    # --- AI providers / chat engine ---
    openai_default_model: str = ""      # optional: used for fallback + auto-selection
    gemini_default_model: str = ""
    anthropic_default_model: str = ""
    fallback_providers: str = ""        # e.g. "gemini,anthropic" (needs that provider's *_DEFAULT_MODEL)
    max_output_tokens: int = 4096       # required by Anthropic; keep modest
    max_context_chars: int = 60000      # ~15k tokens of history sent per request
    chat_rate_limit_per_minute: int = 20
    models_cache_seconds: int = 600
    provider_read_timeout_seconds: int = 120
    # Phase 4 has no login yet. Anonymous chat is allowed in development only, unless set explicitly.
    allow_anonymous_chat: bool | None = None

    upload_dir: str = "./storage/uploads"
    max_upload_mb: int = 20

    @model_validator(mode="after")
    def _production_guard(self) -> "Settings":
        if self.environment == "production":
            if self.secret_key.startswith("dev-only") or len(self.secret_key) < 32:
                raise ValueError("SECRET_KEY must be a random value of 32+ characters in production")
        return self

    @property
    def is_production(self) -> bool:
        return self.environment == "production"

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def anonymous_chat_allowed(self) -> bool:
        return self.allow_anonymous_chat if self.allow_anonymous_chat is not None else not self.is_production

    @property
    def fallback_list(self) -> list[str]:
        return [p.strip().lower() for p in self.fallback_providers.split(",") if p.strip()]

    def default_model(self, provider: str) -> str:
        return {"openai": self.openai_default_model, "gemini": self.gemini_default_model,
                "anthropic": self.anthropic_default_model}.get(provider, "")

    @property
    def enabled_providers(self) -> list[str]:
        """Only providers with a configured key are reported as available."""
        pairs = {"openai": self.openai_api_key, "gemini": self.gemini_api_key,
                 "anthropic": self.anthropic_api_key}
        return [name for name, key in pairs.items() if key]


@lru_cache
def get_settings() -> Settings:
    return Settings()
