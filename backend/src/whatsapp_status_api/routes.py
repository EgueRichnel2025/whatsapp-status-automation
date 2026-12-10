from __future__ import annotations

from fastapi import APIRouter, Depends, Request, status
from psycopg import errors

from whatsapp_status_api.dependencies import APIError, CurrentUser, get_current_user
from whatsapp_status_api.schemas import (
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
    except errors.Error, OSError:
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
    except errors.Error, OSError:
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
