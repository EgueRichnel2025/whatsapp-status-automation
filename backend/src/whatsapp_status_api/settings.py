from __future__ import annotations

import os
from dataclasses import dataclass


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

    @classmethod
    def from_env(cls) -> Settings:
        database_url = os.getenv("DATABASE_URL", "").strip() or None
        min_size = _positive_int("DB_POOL_MIN_SIZE", 1)
        max_size = _positive_int("DB_POOL_MAX_SIZE", 5)

        if min_size > max_size:
            raise ValueError("DB_POOL_MIN_SIZE cannot exceed DB_POOL_MAX_SIZE")

        return cls(
            database_url=database_url,
            db_pool_min_size=min_size,
            db_pool_max_size=max_size,
            app_env=os.getenv("APP_ENV", "development").strip() or "development",
        )
