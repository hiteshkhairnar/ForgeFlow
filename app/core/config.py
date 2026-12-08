from functools import lru_cache
from typing import Literal
from urllib.parse import urlsplit

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "ForgeFlow"
    app_env: Literal["development", "testing", "production"] = "development"
    debug: bool = True

    database_url: str = (
        "postgresql+psycopg://forgeflow:forgeflow_dev@127.0.0.1:5433/forgeflow"
    )

    db_connect_timeout_seconds: int = Field(default=5, gt=0)
    db_statement_timeout_ms: int = Field(default=10000, gt=0)
    db_lock_timeout_ms: int = Field(default=5000, gt=0)

    cors_allowed_origins: str = (
        "http://localhost:5173,http://127.0.0.1:5173"
    )

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @field_validator("cors_allowed_origins")
    @classmethod
    def validate_cors_allowed_origins(cls, value):
        origins = [
            origin.strip()
            for origin in value.split(",")
            if origin.strip()
        ]

        for origin in origins:
            if origin == "*":
                raise ValueError(
                    "Wildcard CORS origins are not allowed"
                )

            try:
                parsed = urlsplit(origin)

                if parsed.port is not None and not 1 <= parsed.port <= 65535:
                    raise ValueError("Invalid CORS port")
            except ValueError as exc:
                raise ValueError(
                    f"Invalid CORS origin: {origin}"
                ) from exc

            if (
                parsed.scheme not in {"http", "https"}
                or not parsed.hostname
                or parsed.username is not None
                or parsed.password is not None
                or parsed.path
                or parsed.query
                or parsed.fragment
            ):
                raise ValueError(
                    f"Invalid CORS origin: {origin}"
                )

        return value

    @model_validator(mode="after")
    def validate_production_settings(self):
        if self.app_env == "production" and self.debug:
            raise ValueError("Debug mode must be disabled in production")

        return self

 
@lru_cache
def get_settings() -> Settings:
    return Settings()

