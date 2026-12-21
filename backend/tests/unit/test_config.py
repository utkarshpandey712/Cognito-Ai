import pytest
from pydantic import ValidationError

from app.core.config import Settings


def test_production_rejects_weak_secret():
    with pytest.raises(ValidationError):
        Settings(_env_file=None, environment="production", secret_key="dev-only-insecure")


def test_production_accepts_strong_secret():
    s = Settings(_env_file=None, environment="production", secret_key="x" * 40)
    assert s.is_production


def test_enabled_providers_only_with_keys():
    s = Settings(_env_file=None, openai_api_key="k", gemini_api_key="")
    assert s.enabled_providers == ["openai"]
