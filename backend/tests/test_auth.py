from __future__ import annotations

from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec, rsa
from jwt import PyJWKClient
from jwt.exceptions import PyJWKClientConnectionError

from whatsapp_status_api.auth import (
    IdentityProviderUnavailable,
    InvalidAccessToken,
    JWTVerifier,
)

ISSUER = "https://identity.example.test/"
AUDIENCE = "whatsapp-status-api"


class FakeJwksClient:
    def __init__(self, key) -> None:
        self.key = key

    def get_signing_key_from_jwt(self, token: str) -> SimpleNamespace:
        return SimpleNamespace(key=self.key)


class OfflineJwksClient:
    def get_signing_key_from_jwt(self, token: str) -> None:
        raise PyJWKClientConnectionError("simulated network outage")


@pytest.fixture()
def signing_key():
    return rsa.generate_private_key(public_exponent=65537, key_size=2048)


def make_verifier(public_key, jwks_client=None) -> JWTVerifier:
    return JWTVerifier(
        issuer=ISSUER,
        audience=AUDIENCE,
        jwks_url="https://identity.example.test/.well-known/jwks.json",
        jwks_client=jwks_client or FakeJwksClient(public_key),
    )


def make_token(private_key, **overrides) -> str:
    now = datetime.now(UTC)
    claims = {
        "iss": ISSUER,
        "aud": AUDIENCE,
        "sub": "user-123",
        "email": "owner@example.test",
        "email_verified": True,
        "name": "Business Owner",
        "iat": now,
        "exp": now + timedelta(minutes=5),
    }
    claims.update(overrides)
    return jwt.encode(claims, private_key, algorithm="RS256", headers={"kid": "test-key"})


def test_verifies_access_token_and_uses_issuer_subject_pair(signing_key) -> None:
    verifier = make_verifier(signing_key.public_key())
    identity = verifier.verify(make_token(signing_key))

    assert identity.auth_subject == f"{ISSUER}|user-123"
    assert identity.subject == "user-123"
    assert identity.issuer == ISSUER
    assert identity.email == "owner@example.test"
    assert identity.display_name == "Business Owner"


def test_rejects_malformed_compact_token_as_invalid_access_token() -> None:
    verifier = JWTVerifier(
        issuer=ISSUER,
        audience=AUDIENCE,
        jwks_url="https://identity.example.test/.well-known/jwks.json",
        jwks_client=PyJWKClient("https://identity.example.test/.well-known/jwks.json"),
    )

    with pytest.raises(InvalidAccessToken):
        verifier.verify("deliberately.invalid.token")


def test_verifies_supabase_es256_access_token_without_optional_email_verified_claim() -> None:
    issuer = "https://example-project-ref.supabase.co/auth/v1"
    private_key = ec.generate_private_key(ec.SECP256R1())
    verifier = JWTVerifier(
        issuer=issuer,
        audience="authenticated",
        jwks_url=f"{issuer}/.well-known/jwks.json",
        jwks_client=FakeJwksClient(private_key.public_key()),
    )
    now = datetime.now(UTC)
    token = jwt.encode(
        {
            "iss": issuer,
            "aud": "authenticated",
            "sub": "123e4567-e89b-12d3-a456-426614174000",
            "email": "owner@example.test",
            "role": "authenticated",
            "iat": now,
            "exp": now + timedelta(minutes=5),
        },
        private_key,
        algorithm="ES256",
        headers={"kid": "supabase-es256-key"},
    )

    identity = verifier.verify(token)

    assert identity.auth_subject == (f"{issuer}|123e4567-e89b-12d3-a456-426614174000")
    assert identity.issuer == issuer
    assert identity.email == "owner@example.test"


@pytest.mark.parametrize(
    "overrides",
    [
        {"iss": "https://attacker.example.test/"},
        {"aud": "another-api"},
        {"exp": datetime.now(UTC) - timedelta(minutes=1)},
        {"email_verified": False},
        {"email": "not-an-email"},
        {"sub": ""},
    ],
)
def test_rejects_invalid_claims(signing_key, overrides) -> None:
    verifier = make_verifier(signing_key.public_key())
    with pytest.raises(InvalidAccessToken):
        verifier.verify(make_token(signing_key, **overrides))


def test_rejects_token_signed_by_another_key(signing_key) -> None:
    verifier = make_verifier(signing_key.public_key())
    other_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)

    with pytest.raises(InvalidAccessToken):
        verifier.verify(make_token(other_key))


def test_rejects_symmetric_algorithm_even_when_token_is_well_formed(signing_key) -> None:
    verifier = make_verifier(signing_key.public_key())
    token = jwt.encode(
        {
            "iss": ISSUER,
            "aud": AUDIENCE,
            "sub": "user-123",
            "email": "owner@example.test",
            "iat": datetime.now(UTC),
            "exp": datetime.now(UTC) + timedelta(minutes=5),
        },
        "a-test-secret-that-is-not-an-rsa-key",
        algorithm="HS256",
        headers={"kid": "test-key"},
    )

    with pytest.raises(InvalidAccessToken):
        verifier.verify(token)


def test_rejects_missing_required_expiration_claim(signing_key) -> None:
    verifier = make_verifier(signing_key.public_key())
    now = datetime.now(UTC)
    token = jwt.encode(
        {
            "iss": ISSUER,
            "aud": AUDIENCE,
            "sub": "user-123",
            "email": "owner@example.test",
            "iat": now,
        },
        signing_key,
        algorithm="RS256",
        headers={"kid": "test-key"},
    )

    with pytest.raises(InvalidAccessToken):
        verifier.verify(token)


def test_identity_provider_network_failure_is_not_reported_as_bad_credentials() -> None:
    verifier = make_verifier(None, jwks_client=OfflineJwksClient())
    with pytest.raises(IdentityProviderUnavailable):
        verifier.verify("a.b.c")
