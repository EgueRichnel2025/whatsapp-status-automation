from __future__ import annotations

from contextlib import contextmanager
from datetime import UTC, datetime
from uuid import UUID

from fastapi.testclient import TestClient

from whatsapp_status_api.dependencies import (
    CurrentUser,
    get_current_user,
)
from whatsapp_status_api.main import create_app
from whatsapp_status_api.settings import Settings

USER = CurrentUser(
    id=UUID("11111111-1111-4111-8111-111111111111"),
    auth_subject="content-test-user",
    email="content@example.test",
    display_name="Content Tester",
    status="active",
)
TENANT_ID = UUID("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa")
CONTENT_ID = UUID("dddddddd-dddd-4ddd-8ddd-dddddddddddd")
NOW = datetime(2026, 12, 11, 9, 0, tzinfo=UTC)


class Result:
    def __init__(self, row=None, rows=None):
        self.row = row
        self.rows = rows or []

    def fetchone(self):
        return self.row

    def fetchall(self):
        return self.rows


class FakeContentConnection:
    def __init__(
        self,
        role: str = "owner",
        member: bool = True,
        tenant_status: str = "active",
        update_visible: bool = True,
    ):
        self.role = role
        self.member = member
        self.tenant_status = tenant_status
        self.update_visible = update_visible
        self.statements: list[tuple[str, tuple]] = []

    @contextmanager
    def transaction(self):
        yield

    def execute(self, query: str, params: tuple = ()):
        normalized = " ".join(query.split())
        self.statements.append((normalized, params))
        if "FROM public.tenant_memberships AS tm" in normalized:
            return Result(row=(self.role, self.tenant_status) if self.member else None)
        if normalized.startswith("SELECT count(*)"):
            return Result(row=(0,))
        if "FROM public.content_items" in normalized:
            return Result(rows=[])
        if normalized.startswith("INSERT INTO public.content_items"):
            return Result(row=(CONTENT_ID, "Menu du jour", "Riz et poulet", "draft", NOW, NOW))
        if normalized.startswith("UPDATE public.content_items"):
            row = (CONTENT_ID, "Menu du jour", "Riz et poulet", "active", NOW, NOW)
            return Result(row=row if self.update_visible else None)
        return Result(row=(None,))


class FakePool:
    def __init__(self, connection):
        self.fake_connection = connection

    @contextmanager
    def connection(self, timeout: float):
        assert timeout == 3.0
        yield self.fake_connection


def make_client(connection: FakeContentConnection):
    app = create_app(
        Settings(
            database_url=None,
            db_pool_min_size=1,
            db_pool_max_size=2,
            app_env="test",
        )
    )
    app.dependency_overrides[get_current_user] = lambda: USER
    return TestClient(app), connection


def test_tenant_membership_is_checked_before_tenant_context_is_set():
    connection = FakeContentConnection(member=False)
    client, _ = make_client(connection)
    with client:
        client.app.state.db_pool = FakePool(connection)
        response = client.get(f"/v1/tenants/{TENANT_ID}/contents")

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "TENANT_NOT_FOUND"
    executed_sql = [query for query, _ in connection.statements]
    assert not any("set_config('app.tenant_id'" in query for query in executed_sql)
    assert not any("FROM public.content_items" in query for query in executed_sql)


def test_active_member_receives_only_the_tenant_scoped_library():
    connection = FakeContentConnection(member=True)
    client, _ = make_client(connection)
    with client:
        client.app.state.db_pool = FakePool(connection)
        response = client.get(f"/v1/tenants/{TENANT_ID}/contents?status=draft&q=menu")

    assert response.status_code == 200
    assert response.json() == {"items": [], "total": 0, "limit": 24, "offset": 0}
    statements = [query for query, _ in connection.statements]
    tenant_context_index = next(
        index for index, query in enumerate(statements) if "set_config('app.tenant_id'" in query
    )
    content_query_index = next(
        index for index, query in enumerate(statements) if "FROM public.content_items" in query
    )
    assert tenant_context_index < content_query_index


def test_viewer_cannot_create_content():
    connection = FakeContentConnection(role="viewer")
    client, _ = make_client(connection)
    with client:
        client.app.state.db_pool = FakePool(connection)
        response = client.post(
            f"/v1/tenants/{TENANT_ID}/contents",
            json={"title": "Menu du jour", "text_body": "Riz et poulet"},
        )

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "CONTENT_WRITE_FORBIDDEN"
    assert not any(
        query.startswith("INSERT INTO public.content_items") for query, _ in connection.statements
    )


def test_owner_can_create_a_text_draft():
    connection = FakeContentConnection(role="owner")
    client, _ = make_client(connection)
    with client:
        client.app.state.db_pool = FakePool(connection)
        response = client.post(
            f"/v1/tenants/{TENANT_ID}/contents",
            json={"title": "Menu du jour", "text_body": "Riz et poulet"},
        )

    assert response.status_code == 201
    assert response.json()["content_id"] == str(CONTENT_ID)
    assert response.json()["status"] == "draft"


def test_editor_can_update_content_state():
    connection = FakeContentConnection(role="editor")
    client, _ = make_client(connection)
    with client:
        client.app.state.db_pool = FakePool(connection)
        response = client.patch(
            f"/v1/tenants/{TENANT_ID}/contents/{CONTENT_ID}",
            json={"status": "active"},
        )

    assert response.status_code == 200
    assert response.json()["status"] == "active"


def test_invalid_text_draft_is_rejected_before_database_write():
    connection = FakeContentConnection()
    client, _ = make_client(connection)
    with client:
        client.app.state.db_pool = FakePool(connection)
        response = client.post(
            f"/v1/tenants/{TENANT_ID}/contents",
            json={"title": "Menu du jour", "text_body": "   "},
        )

    assert response.status_code == 422
    assert not any(
        query.startswith("INSERT INTO public.content_items") for query, _ in connection.statements
    )


def test_suspended_tenant_is_not_accessible():
    connection = FakeContentConnection(tenant_status="suspended")
    client, _ = make_client(connection)
    with client:
        client.app.state.db_pool = FakePool(connection)
        response = client.get(f"/v1/tenants/{TENANT_ID}/contents")

    assert response.status_code == 404
    assert not any("set_config('app.tenant_id'" in query for query, _ in connection.statements)
    assert not any("FROM public.content_items" in query for query, _ in connection.statements)


def test_viewer_cannot_update_content():
    connection = FakeContentConnection(role="viewer")
    client, _ = make_client(connection)
    with client:
        client.app.state.db_pool = FakePool(connection)
        response = client.patch(
            f"/v1/tenants/{TENANT_ID}/contents/{CONTENT_ID}",
            json={"status": "archived"},
        )

    assert response.status_code == 403
    assert not any(
        query.startswith("UPDATE public.content_items") for query, _ in connection.statements
    )


def test_update_is_scoped_to_the_verified_tenant():
    connection = FakeContentConnection(update_visible=False)
    client, _ = make_client(connection)
    with client:
        client.app.state.db_pool = FakePool(connection)
        response = client.patch(
            f"/v1/tenants/{TENANT_ID}/contents/{CONTENT_ID}",
            json={"status": "archived"},
        )

    assert response.status_code == 404
    update = next(
        (query, params)
        for query, params in connection.statements
        if query.startswith("UPDATE public.content_items")
    )
    assert "WHERE tenant_id = %s AND id = %s" in update[0]
    assert update[1][-2:] == (str(TENANT_ID), str(CONTENT_ID))
