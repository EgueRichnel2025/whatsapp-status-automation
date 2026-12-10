import pytest
from pydantic import ValidationError

from whatsapp_status_api.schemas import TenantCreateRequest


def test_tenant_creation_defaults_to_benin_timezone() -> None:
    payload = TenantCreateRequest(slug="restaurant-demo", name="Restaurant Demo")
    assert payload.timezone == "Africa/Porto-Novo"


def test_tenant_creation_accepts_valid_iana_timezone() -> None:
    payload = TenantCreateRequest(
        slug="boutique-demo",
        name="Boutique Demo",
        timezone="Africa/Lagos",
    )
    assert payload.timezone == "Africa/Lagos"


@pytest.mark.parametrize(
    "payload",
    [
        {"slug": "UPPERCASE", "name": "Bad Slug"},
        {"slug": "ab", "name": "Too Short"},
        {"slug": "bad slug", "name": "Whitespace Slug"},
        {"slug": "valid-demo", "name": "  "},
        {"slug": "valid-demo", "name": "Good Name", "timezone": "Mars/Olympus"},
        {"slug": "valid-demo", "name": "Good Name", "unexpected": "field"},
    ],
)
def test_tenant_creation_rejects_invalid_input(payload) -> None:
    with pytest.raises(ValidationError):
        TenantCreateRequest(**payload)
