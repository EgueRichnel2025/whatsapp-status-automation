from __future__ import annotations

from dataclasses import dataclass
from uuid import UUID

import psycopg
from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from psycopg import errors

from whatsapp_status_api.auth import (
    IdentityProviderUnavailable,
    InvalidAccessToken,
    JWTVerifier,
    VerifiedIdentity,
)

bearer_scheme = HTTPBearer(auto_error=False)


class APIError(Exception):
    def __init__(
        self,
        status_code: int,
        code: str,
        message: str,
        *,
        retryable: bool = False,
    ) -> None:
        self.status_code = status_code
        self.code = code
        self.message = message
        self.retryable = retryable


@dataclass(frozen=True, slots=True)
class CurrentUser:
    id: UUID
    auth_subject: str
    email: str
    display_name: str | None
    status: str


def _verified_identity(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None,
) -> VerifiedIdentity:
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise APIError(
            401,
            "AUTHENTICATION_REQUIRED",
            "A valid bearer access token is required.",
        )

    verifier: JWTVerifier | None = getattr(request.app.state, "jwt_verifier", None)
    if verifier is None:
        raise APIError(
            503,
            "AUTHENTICATION_NOT_CONFIGURED",
            "The identity provider is not configured for this environment.",
            retryable=False,
        )

    try:
        return verifier.verify(credentials.credentials)
    except InvalidAccessToken:
        raise APIError(
            401,
            "INVALID_ACCESS_TOKEN",
            "The access token is invalid or expired.",
        ) from None
    except IdentityProviderUnavailable:
        raise APIError(
            503,
            "IDENTITY_PROVIDER_UNAVAILABLE",
            "The identity provider could not be reached.",
            retryable=True,
        ) from None


def get_current_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
) -> CurrentUser:
    identity = _verified_identity(request, credentials)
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
                connection.execute(
                    "SELECT set_config('app.auth_subject', %s, true)",
                    (identity.auth_subject,),
                )
                row = connection.execute(
                    """
                    INSERT INTO public.users (auth_subject, email, display_name)
                    VALUES (%s, %s, %s)
                    ON CONFLICT (auth_subject) DO UPDATE
                    SET email = EXCLUDED.email,
                        display_name = COALESCE(EXCLUDED.display_name, public.users.display_name)
                    RETURNING id, status
                    """,
                    (identity.auth_subject, identity.email, identity.display_name),
                ).fetchone()
                if row is None:
                    raise APIError(
                        503,
                        "IDENTITY_SYNC_FAILED",
                        "User identity could not be synchronized.",
                    )

                user_id, user_status = row
                if str(user_status) != "active":
                    raise APIError(403, "USER_DISABLED", "This account is disabled.")

                connection.execute(
                    "SELECT set_config('app.user_id', %s, true)",
                    (str(user_id),),
                )
    except APIError:
        raise
    except errors.UniqueViolation:
        raise APIError(
            409,
            "IDENTITY_EMAIL_CONFLICT",
            "This email address is already associated with another identity.",
        ) from None
    except psycopg.Error, OSError:
        raise APIError(
            503,
            "DATABASE_UNAVAILABLE",
            "The account could not be loaded from the database.",
            retryable=True,
        ) from None

    return CurrentUser(
        id=user_id,
        auth_subject=identity.auth_subject,
        email=identity.email,
        display_name=identity.display_name,
        status=str(user_status),
    )
