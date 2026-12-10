from uuid import UUID

from fastapi.testclient import TestClient

from whatsapp_status_api.main import create_app
from whatsapp_status_api.settings import Settings


def make_client() -> TestClient:
    return TestClient(
        create_app(
            Settings(
                database_url=None,
                db_pool_min_size=1,
                db_pool_max_size=2,
                app_env="test",
            )
        )
    )


def test_liveness_reports_service_is_alive() -> None:
    with make_client() as client:
        response = client.get("/health/live")

    assert response.status_code == 200
    assert response.json() == {
        "status": "ok",
        "service": "whatsapp-status-api",
    }


def test_readiness_fails_closed_without_database_configuration() -> None:
    with make_client() as client:
        response = client.get("/health/ready")

    assert response.status_code == 503
    assert response.json() == {
        "status": "not_ready",
        "database": "unavailable",
    }


def test_valid_correlation_id_is_propagated() -> None:
    correlation_id = "8b7d7f2e-1111-4111-8111-111111111111"
    with make_client() as client:
        response = client.get(
            "/health/live",
            headers={"X-Correlation-ID": correlation_id},
        )

    assert response.headers["X-Correlation-ID"] == correlation_id


def test_invalid_correlation_id_is_replaced() -> None:
    with make_client() as client:
        response = client.get(
            "/health/live",
            headers={"X-Correlation-ID": "not-a-uuid"},
        )

    response_id = response.headers["X-Correlation-ID"]
    assert str(UUID(response_id)) == response_id
    assert response_id != "not-a-uuid"
