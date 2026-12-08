
import pytest
from pydantic import ValidationError

from app.core.config import Settings


def test_default_settings():
    settings = Settings(_env_file=None)

    assert settings.app_name == "ForgeFlow"
    assert settings.app_env == "development"
    assert settings.debug is True
    assert settings.db_connect_timeout_seconds == 5
    assert settings.db_statement_timeout_ms == 10000
    assert settings.db_lock_timeout_ms == 5000


def test_settings_accept_environment_overrides(monkeypatch):
    monkeypatch.setenv("APP_NAME", "ForgeFlow Test")
    monkeypatch.setenv("APP_ENV", "testing")
    monkeypatch.setenv("DEBUG", "false")

    settings = Settings(_env_file=None)

    assert settings.app_name == "ForgeFlow Test"
    assert settings.app_env == "testing"
    assert settings.debug is False


@pytest.mark.parametrize(
    "environment",
    ["development", "testing"],
)
def test_supported_non_production_environments(environment):
    settings = Settings(_env_file=None, app_env=environment)

    assert settings.app_env == environment


def test_production_environment_requires_debug_disabled():
    with pytest.raises(ValidationError, match="Debug mode must be disabled"):
        Settings(_env_file=None, app_env="production")


def test_production_environment_accepts_debug_disabled():
    settings = Settings(
        _env_file=None,
        app_env="production",
        debug=False,
    )

    assert settings.app_env == "production"
    assert settings.debug is False


def test_unsupported_environment_is_rejected():
    with pytest.raises(ValidationError):
        Settings(_env_file=None, app_env="staging")


@pytest.mark.parametrize(
    "timeout_field",
    [
        "db_connect_timeout_seconds",
        "db_statement_timeout_ms",
        "db_lock_timeout_ms",
    ],
)
@pytest.mark.parametrize("invalid_value", [0, -1])
def test_database_timeouts_reject_non_positive_values(
    timeout_field,
    invalid_value,
):
    with pytest.raises(ValidationError):
        Settings(_env_file=None, **{timeout_field: invalid_value})


@pytest.mark.parametrize(
    "origins",
    [
        "http://localhost:5173",
        "http://localhost:5173,http://127.0.0.1:5173",
    ],
)
def test_cors_origins_accept_explicit_origins(origins):
    settings = Settings(_env_file=None, cors_allowed_origins=origins)

    assert settings.cors_allowed_origins == origins

@pytest.mark.parametrize(
    "origin",
    [
        "*",
        "ftp://example.com",
        "not-a-url",
        "https://example.com/path",
        "https://example.com?query=1",
        "https://example.com#fragment",
        "https://example.com:invalid",
    ],
)
def test_invalid_cors_origins_are_rejected(origin):
    with pytest.raises(ValidationError):
        Settings(_env_file=None, cors_allowed_origins=origin)


def test_cors_origins_allow_multiple_explicit_domains():
    settings = Settings(
        _env_file=None,
        cors_allowed_origins=(
            "http://localhost:5173, https://example.com"
        ),
    )

    assert settings.cors_allowed_origins == (
        "http://localhost:5173, https://example.com"
    )