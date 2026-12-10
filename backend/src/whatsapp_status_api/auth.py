from __future__ import annotations

from dataclasses import dataclass
from datetime import timedelta
from typing import Any
from urllib.parse import urlparse

import jwt
from jwt import PyJWKClient
from jwt.exceptions import PyJWKClientConnectionError, PyJWKClientError

ALLOWED_JWT_ALGORITHMS = ("RS256", "ES256")


class InvalidAccessToken(Exception):
    """The bearer token could not be trusted or did not contain required claims."""


class IdentityProviderUnavailable(Exception):
    """The identity provider's signing keys could not be reached."""


@dataclass(frozen=True, slots=True)
class VerifiedIdentity:
    auth_subject: str
    subject: str
    issuer: str
    email: str
    display_name: str | None


class JWTVerifier:
    """Verifies OIDC access tokens against a pinned issuer, audience and JWKS URL."""

    def __init__(
        self,
        *,
        issuer: str,
        audience: str,
        jwks_url: str,
        clock_skew_seconds: int = 30,
        jwks_client: Any | None = None,
    ) -> None:
        if not issuer or not audience or not jwks_url:
            raise ValueError("Issuer, audience and JWKS URL are required")
        if clock_skew_seconds < 0 or clock_skew_seconds > 300:
            raise ValueError("Clock skew must be between 0 and 300 seconds")

        issuer_url = urlparse(issuer)
        jwks_uri = urlparse(jwks_url)
        local_hosts = {"localhost", "127.0.0.1", "::1"}
        if issuer_url.scheme != "https" and issuer_url.hostname not in local_hosts:
            raise ValueError("OIDC issuer must use HTTPS")
        if jwks_uri.scheme != "https" and jwks_uri.hostname not in local_hosts:
            raise ValueError("JWKS endpoint must use HTTPS")

        # OIDC issuer identifiers are exact strings; preserve the configured slash.
        self.issuer = issuer
        self.audience = audience
        self.clock_skew_seconds = clock_skew_seconds
        self.jwks_client = jwks_client or PyJWKClient(
            jwks_url,
            cache_keys=True,
            timeout=5.0,
        )

    def verify(self, token: str) -> VerifiedIdentity:
        if not token or len(token) > 16_384:
            raise InvalidAccessToken

        try:
            signing_key = self.jwks_client.get_signing_key_from_jwt(token).key
        except PyJWKClientConnectionError as exc:
            raise IdentityProviderUnavailable from exc
        except PyJWKClientError as exc:
            raise InvalidAccessToken from exc
        except jwt.PyJWTError as exc:
            # PyJWKClient parses the unverified JWT header to read its kid.
            # Malformed compact tokens fail here before signature verification.
            raise InvalidAccessToken from exc

        try:
            claims = jwt.decode(
                token,
                signing_key,
                algorithms=list(ALLOWED_JWT_ALGORITHMS),
                audience=self.audience,
                issuer=self.issuer,
                leeway=timedelta(seconds=self.clock_skew_seconds),
                options={"require": ["exp", "iat", "sub", "iss", "aud"]},
            )
        except jwt.PyJWTError as exc:
            raise InvalidAccessToken from exc

        subject = claims.get("sub")
        email = claims.get("email")
        email_verified = claims.get("email_verified")
        if not isinstance(subject, str) or not subject.strip():
            raise InvalidAccessToken
        if not isinstance(email, str) or "@" not in email or email.startswith("@"):
            raise InvalidAccessToken
        if email_verified is False:
            raise InvalidAccessToken

        display_name = claims.get("name") or claims.get("preferred_username")
        if not isinstance(display_name, str):
            display_name = None

        # OIDC identity is the pair (issuer, subject), never the mutable email address.
        return VerifiedIdentity(
            auth_subject=f"{self.issuer}|{subject}",
            subject=subject,
            issuer=self.issuer,
            email=email.strip(),
            display_name=display_name.strip() if display_name else None,
        )
