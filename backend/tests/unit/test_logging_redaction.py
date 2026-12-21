from app.core.logging import redact


def test_redacts_api_keys_and_bearer():
    out = redact("key sk-ant-api03-abcdefghijklmnop1234 and Authorization: Bearer abc.def.ghi")
    assert "abcdefghijklmnop1234" not in out and "abc.def.ghi" not in out


def test_redacts_key_value_pairs():
    out = redact('password=hunter2 {"api_key": "AIzaSyA1234567890abcdefghij"} access_token=xyz')
    assert "hunter2" not in out and "xyz" not in out and "AIzaSyA1234567890abcdefghij" not in out


def test_leaves_normal_text_and_token_counts():
    s = "used tokens=120 max_tokens: 100 for chat"
    assert redact(s) == s
