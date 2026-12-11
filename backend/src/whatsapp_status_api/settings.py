from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path


def _positive_int(name: str, default: int) -> int:
    raw_value = os.getenv(name, str(default))
    try:
        value = int(raw_value)
    except ValueError as exc:
        raise ValueError(f"{name} must be an integer") from exc

    if value < 1:
        raise ValueError(f"{name} must be greater than zero")
    return value


@dataclass(frozen=True, slots=True)
class Settings:
    database_url: str | None
    db_pool_min_size: int
    db_pool_max_size: int
    app_env: str
    auth_issuer: str | None = None
    auth_audience: str | None = None
    auth_jwks_url: str | None = None
    auth_clock_skew_seconds: int = 30
    media_storage_dir: Path = Path.home() / ".local" / "share" / "trame" / "media"

    @property
    def auth_is_configured(self) -> bool:
        return bool(self.auth_issuer and self.auth_audience and self.auth_jwks_url)

    @classmethod
    def from_env(cls) -> Settings:
        database_url = os.getenv("DATABASE_URL", "").strip() or None
        min_size = _positive_int("DB_POOL_MIN_SIZE", 1)
        max_size = _positive_int("DB_POOL_MAX_SIZE", 5)
        clock_skew = int(os.getenv("AUTH_CLOCK_SKEW_SECONDS", "30"))

        if min_size > max_size:
            raise ValueError("DB_POOL_MIN_SIZE cannot exceed DB_POOL_MAX_SIZE")
        if clock_skew < 0 or clock_skew > 300:
            raise ValueError("AUTH_CLOCK_SKEW_SECONDS must be between 0 and 300")

        return cls(
            database_url=database_url,
            db_pool_min_size=min_size,
            db_pool_max_size=max_size,
            app_env=os.getenv("APP_ENV", "development").strip() or "development",
            auth_issuer=os.getenv("AUTH_ISSUER", "").strip() or None,
            auth_audience=os.getenv("AUTH_AUDIENCE", "").strip() or None,
            auth_jwks_url=os.getenv("AUTH_JWKS_URL", "").strip() or None,
            auth_clock_skew_seconds=clock_skew,
            media_storage_dir=Path(
                os.getenv(
                    "MEDIA_STORAGE_DIR",
                    str(Path.home() / ".local" / "share" / "trame" / "media"),
                )
            ).expanduser(),
        )
