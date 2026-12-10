from contextlib import contextmanager

from whatsapp_status_api.database import database_is_ready


class FakeResult:
    def fetchone(self) -> tuple[int]:
        return (1,)


class FakeConnection:
    def execute(self, query: str) -> FakeResult:
        assert query == "SELECT 1"
        return FakeResult()


class ReadyPool:
    @contextmanager
    def connection(self, timeout: float):
        assert timeout == 1.0
        yield FakeConnection()


class UnavailablePool:
    @contextmanager
    def connection(self, timeout: float):
        raise OSError("simulated database outage")
        yield  # pragma: no cover


def test_database_is_ready_when_select_one_succeeds() -> None:
    assert database_is_ready(ReadyPool())  # type: ignore[arg-type]


def test_database_is_not_ready_without_a_pool() -> None:
    assert not database_is_ready(None)


def test_database_is_not_ready_when_connection_fails() -> None:
    assert not database_is_ready(UnavailablePool())  # type: ignore[arg-type]
