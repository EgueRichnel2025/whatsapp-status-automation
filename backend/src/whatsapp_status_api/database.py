from __future__ import annotations

import psycopg
from psycopg_pool import ConnectionPool, PoolTimeout


def database_is_ready(pool: ConnectionPool | None) -> bool:
    if pool is None:
        return False

    try:
        with pool.connection(timeout=1.0) as connection:
            return connection.execute("SELECT 1").fetchone() == (1,)
    except PoolTimeout, psycopg.Error, OSError:
        # Never return database URLs or driver diagnostics to an HTTP client.
        return False
