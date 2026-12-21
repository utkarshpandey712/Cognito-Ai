import uuid

import pytest
from pydantic import ValidationError

from app.auth.security import (
    create_access_token, decode_access_token, hash_password,
    hash_refresh_token, new_refresh_token, verify_password,
)
from app.core.config import Settings
from app.schemas.auth import RegisterRequest


def test_password_hash_verifies_and_is_not_plaintext():
    encoded = hash_password("correct horse battery staple")
    assert encoded != "correct horse battery staple"
    assert verify_password("correct horse battery staple", encoded)
    assert not verify_password("wrong password", encoded)


def test_refresh_token_is_random_and_hashed():
    token = new_refresh_token()
    assert len(token) > 40
    assert hash_refresh_token(token) != token
    assert hash_refresh_token(token) == hash_refresh_token(token)


def test_access_token_round_trip():
    settings = Settings(secret_key="test-secret-key-long-enough")
    user_id = uuid.uuid4()
    token = create_access_token(user_id, settings)
    assert decode_access_token(token, settings) == user_id


def test_registration_requires_strong_password():
    with pytest.raises(ValidationError):
        RegisterRequest(email="person@example.com", password="short", display_name="Person")
