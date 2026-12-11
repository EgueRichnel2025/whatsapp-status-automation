from __future__ import annotations

from typing import Annotated
from uuid import UUID, uuid4

import psycopg
from fastapi import APIRouter, Depends, File, Form, Query, Request, UploadFile, status
from fastapi.responses import FileResponse
from psycopg import errors
from psycopg_pool import PoolTimeout

from whatsapp_status_api.dependencies import (
    APIError,
    CurrentUser,
    TenantContext,
    get_current_user,
    get_tenant_context,
)
from whatsapp_status_api.media_storage import (
    MAX_MEDIA_UPLOAD_BYTES,
    MediaValidationError,
    resolve_private_media,
    store_private_media,
    validate_media,
)
from whatsapp_status_api.schemas import (
    ContentCreateRequest,
    ContentListResponse,
    ContentResponse,
    ContentStatus,
    ContentUpdateRequest,
    CurrentUserResponse,
    TenantCreateRequest,
    TenantResponse,
)

router = APIRouter(prefix="/v1", tags=["product"])


def _set_user_context(connection, user: CurrentUser) -> None:
    connection.execute(
        "SELECT set_config('app.user_id', %s, true)",
        (str(user.id),),
    )
    connection.execute(
        "SELECT set_config('app.auth_subject', %s, true)",
        (user.auth_subject,),
    )


def _content_response(row) -> ContentResponse:
    return ContentResponse(
        content_id=row[0],
        title=row[1] or "Sans titre",
        text_body=row[2],
        status=str(row[3]),
        created_at=row[4],
        updated_at=row[5],
        media_asset_id=row[6] if len(row) > 6 else None,
        media_mime_type=row[7] if len(row) > 7 else None,
        media_filename=row[8] if len(row) > 8 else None,
    )


def _require_editor(context: TenantContext) -> None:
    if context.role not in {"owner", "admin", "editor"}:
        raise APIError(
            403,
            "CONTENT_WRITE_FORBIDDEN",
            "You do not have permission to modify content in this workspace.",
        )


@router.get("/me", response_model=CurrentUserResponse, operation_id="getCurrentUser")
def get_me(user: CurrentUser = Depends(get_current_user)) -> CurrentUserResponse:
    return CurrentUserResponse(
        user_id=user.id,
        email=user.email,
        display_name=user.display_name,
        status=user.status,
    )


@router.get("/tenants", response_model=list[TenantResponse], operation_id="listMyTenants")
def list_my_tenants(
    request: Request,
    user: CurrentUser = Depends(get_current_user),
) -> list[TenantResponse]:
    pool = getattr(request.app.state, "db_pool", None)
    if pool is None:
        raise APIError(
            503,
            "DATABASE_UNAVAILABLE",
            "The database is not configured.",
            retryable=True,
        )

    try:
        with pool.connection(timeout=3.0) as connection:
            with connection.transaction():
                _set_user_context(connection, user)
                rows = connection.execute(
                    """
                    SELECT t.id, t.slug, t.name, t.default_timezone, tm.role, t.status
                    FROM public.tenant_memberships AS tm
                    JOIN public.tenants AS t ON t.id = tm.tenant_id
                    WHERE tm.user_id = %s
                      AND tm.status = 'active'
                    ORDER BY tm.created_at, t.name
                    """,
                    (str(user.id),),
                ).fetchall()
    except PoolTimeout, psycopg.Error, OSError:
        raise APIError(
            503,
            "DATABASE_UNAVAILABLE",
            "Business accounts could not be loaded.",
            retryable=True,
        ) from None

    return [
        TenantResponse(
            tenant_id=row[0],
            slug=row[1],
            name=row[2],
            timezone=row[3],
            role=str(row[4]),
            status=str(row[5]),
        )
        for row in rows
    ]


@router.post(
    "/tenants",
    response_model=TenantResponse,
    status_code=status.HTTP_201_CREATED,
    operation_id="createTenant",
)
def create_tenant(
    payload: TenantCreateRequest,
    request: Request,
    user: CurrentUser = Depends(get_current_user),
) -> TenantResponse:
    pool = getattr(request.app.state, "db_pool", None)
    if pool is None:
        raise APIError(
            503,
            "DATABASE_UNAVAILABLE",
            "The database is not configured.",
            retryable=True,
        )

    try:
        with pool.connection(timeout=3.0) as connection:
            with connection.transaction():
                _set_user_context(connection, user)
                row = connection.execute(
                    """
                    SELECT new_tenant_id, tenant_slug, tenant_name,
                           tenant_timezone, membership_role
                    FROM public.create_tenant_for_current_user(%s, %s, %s)
                    """,
                    (payload.slug, payload.name, payload.timezone),
                ).fetchone()
    except errors.UniqueViolation:
        raise APIError(409, "TENANT_SLUG_TAKEN", "This business slug is already in use.") from None
    except errors.InsufficientPrivilege:
        raise APIError(
            403,
            "TENANT_CREATION_FORBIDDEN",
            "This account cannot create a business.",
        ) from None
    except errors.InvalidParameterValue:
        raise APIError(422, "INVALID_TENANT", "The business details are invalid.") from None
    except PoolTimeout, psycopg.Error, OSError:
        raise APIError(
            503,
            "DATABASE_UNAVAILABLE",
            "The business account could not be created.",
            retryable=True,
        ) from None

    if row is None:
        raise APIError(500, "TENANT_CREATION_FAILED", "The business account could not be created.")

    return TenantResponse(
        tenant_id=row[0],
        slug=row[1],
        name=row[2],
        timezone=row[3],
        role=str(row[4]),
        status="active",
    )


@router.get(
    "/tenants/{tenant_id}/contents",
    response_model=ContentListResponse,
    operation_id="listTenantContents",
)
def list_tenant_contents(
    context: Annotated[TenantContext, Depends(get_tenant_context)],
    content_status: Annotated[ContentStatus | None, Query(alias="status")] = None,
    q: Annotated[str | None, Query(min_length=1, max_length=120)] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 24,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> ContentListResponse:
    conditions = ["c.tenant_id = %s"]
    params: list[object] = [str(context.tenant_id)]
    if content_status:
        conditions.append("c.status = %s")
        params.append(content_status)
    if q:
        conditions.append("(c.title ILIKE %s OR c.text_body ILIKE %s)")
        pattern = f"%{q.strip()}%"
        params.extend([pattern, pattern])
    where_clause = " AND ".join(conditions)

    try:
        total = context.connection.execute(
            f"SELECT count(*) FROM public.content_items AS c WHERE {where_clause}",
            tuple(params),
        ).fetchone()[0]
        rows = context.connection.execute(
            f"""
            SELECT c.id, c.title, c.text_body, c.status, c.created_at, c.updated_at,
                   m.id, m.mime_type, m.original_filename
            FROM public.content_items AS c
            LEFT JOIN public.media_assets AS m
              ON m.tenant_id = c.tenant_id
             AND m.id = c.media_asset_id
             AND m.status = 'ready'
            WHERE {where_clause}
            ORDER BY c.updated_at DESC, c.id DESC
            LIMIT %s OFFSET %s
            """,
            (*params, limit, offset),
        ).fetchall()
    except PoolTimeout, psycopg.Error, OSError:
        raise APIError(
            503,
            "CONTENT_UNAVAILABLE",
            "The content library could not be loaded.",
            retryable=True,
        ) from None

    return ContentListResponse(
        items=[_content_response(row) for row in rows],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.post(
    "/tenants/{tenant_id}/contents",
    response_model=ContentResponse,
    status_code=status.HTTP_201_CREATED,
    operation_id="createTenantContent",
)
def create_tenant_content(
    payload: ContentCreateRequest,
    context: Annotated[TenantContext, Depends(get_tenant_context)],
) -> ContentResponse:
    _require_editor(context)
    try:
        row = context.connection.execute(
            """
            INSERT INTO public.content_items (
                tenant_id, created_by_user_id, updated_by_user_id,
                title, text_body, status
            )
            VALUES (%s, %s, %s, %s, %s, 'draft')
            RETURNING id, title, text_body, status, created_at, updated_at
            """,
            (
                str(context.tenant_id),
                str(context.user.id),
                str(context.user.id),
                payload.title,
                payload.text_body,
            ),
        ).fetchone()
    except PoolTimeout, psycopg.Error, OSError:
        raise APIError(
            503,
            "CONTENT_CREATE_FAILED",
            "The draft could not be saved.",
            retryable=True,
        ) from None

    if row is None:
        raise APIError(500, "CONTENT_CREATE_FAILED", "The draft could not be saved.")
    return _content_response(row)


@router.post(
    "/tenants/{tenant_id}/contents/with-media",
    response_model=ContentResponse,
    status_code=status.HTTP_201_CREATED,
    operation_id="createTenantContentWithMedia",
)
async def create_tenant_content_with_media(
    request: Request,
    context: Annotated[TenantContext, Depends(get_tenant_context)],
    title: Annotated[str, Form(min_length=1, max_length=120)],
    file: UploadFile = File(...),
    text_body: Annotated[str, Form(max_length=10_000)] = "",
) -> ContentResponse:
    _require_editor(context)
    cleaned_title = title.strip()
    cleaned_text = text_body.strip()
    if not cleaned_title:
        raise APIError(422, "INVALID_CONTENT_TITLE", "A content title is required.")

    try:
        data = await file.read(MAX_MEDIA_UPLOAD_BYTES + 1)
    finally:
        await file.close()

    try:
        mime_type = validate_media(data, file.content_type)
    except MediaValidationError as exc:
        raise APIError(exc.status_code, "INVALID_MEDIA_FILE", str(exc)) from None

    media_id = uuid4()
    try:
        stored = store_private_media(
            request.app.state.settings.media_storage_dir,
            context.tenant_id,
            media_id,
            file.filename,
            mime_type,
            data,
        )
    except OSError:
        raise APIError(
            503,
            "MEDIA_STORAGE_UNAVAILABLE",
            "The media file could not be stored locally.",
            retryable=True,
        ) from None

    context.rollback_cleanup_paths.append(stored.path)

    try:
        context.connection.execute(
            """
            INSERT INTO public.media_assets (
                id, tenant_id, created_by_user_id, storage_provider, storage_bucket,
                storage_key, original_filename, mime_type, size_bytes, sha256_hex, status
            )
            VALUES (%s, %s, %s, 'local_filesystem', 'private-media',
                    %s, %s, %s, %s, %s, 'ready')
            """,
            (
                str(media_id),
                str(context.tenant_id),
                str(context.user.id),
                stored.storage_key,
                stored.original_filename,
                stored.mime_type,
                stored.size_bytes,
                stored.sha256_hex,
            ),
        )
        context.connection.execute(
            """
            INSERT INTO public.content_items (
                tenant_id, created_by_user_id, updated_by_user_id,
                title, text_body, media_asset_id, status
            )
            VALUES (%s, %s, %s, %s, %s, %s, 'draft')
            """,
            (
                str(context.tenant_id),
                str(context.user.id),
                str(context.user.id),
                cleaned_title,
                cleaned_text,
                str(media_id),
            ),
        )
        row = context.connection.execute(
            """
            SELECT c.id, c.title, c.text_body, c.status, c.created_at, c.updated_at,
                   m.id, m.mime_type, m.original_filename
            FROM public.content_items AS c
            JOIN public.media_assets AS m
              ON m.tenant_id = c.tenant_id AND m.id = c.media_asset_id
            WHERE c.tenant_id = %s AND m.id = %s
            """,
            (str(context.tenant_id), str(media_id)),
        ).fetchone()
    except PoolTimeout, psycopg.Error, OSError:
        raise APIError(
            503,
            "CONTENT_CREATE_FAILED",
            "The media content could not be saved.",
            retryable=True,
        ) from None

    if row is None:
        raise APIError(500, "CONTENT_CREATE_FAILED", "The media content could not be saved.")
    return _content_response(row)


@router.get(
    "/tenants/{tenant_id}/media/{media_asset_id}/file",
    response_class=FileResponse,
    operation_id="getTenantMediaFile",
)
def get_tenant_media_file(
    media_asset_id: UUID,
    request: Request,
    context: Annotated[TenantContext, Depends(get_tenant_context)],
) -> FileResponse:
    row = context.connection.execute(
        """
        SELECT storage_key, mime_type, original_filename
        FROM public.media_assets
        WHERE tenant_id = %s
          AND id = %s
          AND storage_provider = 'local_filesystem'
          AND status = 'ready'
        """,
        (str(context.tenant_id), str(media_asset_id)),
    ).fetchone()
    if row is None:
        raise APIError(404, "MEDIA_NOT_FOUND", "This media file was not found.")

    try:
        file_path = resolve_private_media(request.app.state.settings.media_storage_dir, row[0])
    except OSError:
        raise APIError(404, "MEDIA_NOT_FOUND", "This media file was not found.") from None
    if not file_path.is_file():
        raise APIError(404, "MEDIA_NOT_FOUND", "This media file was not found.")

    return FileResponse(
        file_path,
        media_type=str(row[1]),
        filename=str(row[2]),
        content_disposition_type="inline",
        headers={
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.patch(
    "/tenants/{tenant_id}/contents/{content_id}",
    response_model=ContentResponse,
    operation_id="updateTenantContent",
)
def update_tenant_content(
    content_id: UUID,
    payload: ContentUpdateRequest,
    context: Annotated[TenantContext, Depends(get_tenant_context)],
) -> ContentResponse:
    _require_editor(context)
    fields = payload.model_dump(exclude_unset=True)
    if not fields:
        raise APIError(422, "EMPTY_CONTENT_UPDATE", "At least one field must be provided.")

    assignments: list[str] = []
    values: list[object] = []
    for field in ("title", "text_body", "status"):
        if field in fields:
            assignments.append(f"{field} = %s")
            values.append(fields[field])
    assignments.append("updated_by_user_id = %s")
    values.append(str(context.user.id))

    try:
        row = context.connection.execute(
            f"""
            UPDATE public.content_items
            SET {", ".join(assignments)}
            WHERE tenant_id = %s AND id = %s
            RETURNING id, title, text_body, status, created_at, updated_at
            """,
            (*values, str(context.tenant_id), str(content_id)),
        ).fetchone()
    except PoolTimeout, psycopg.Error, OSError:
        raise APIError(
            503,
            "CONTENT_UPDATE_FAILED",
            "The content could not be updated.",
            retryable=True,
        ) from None

    if row is None:
        raise APIError(404, "CONTENT_NOT_FOUND", "This content was not found.")
    return _content_response(row)
