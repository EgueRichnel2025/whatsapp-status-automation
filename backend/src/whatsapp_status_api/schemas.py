from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class CurrentUserResponse(BaseModel):
    user_id: UUID
    email: str
    display_name: str | None
    status: str


class TenantCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    slug: str = Field(min_length=3, max_length=63, pattern=r"^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$")
    name: str = Field(min_length=2, max_length=120)
    timezone: str = "Africa/Porto-Novo"

    @field_validator("name")
    @classmethod
    def name_must_not_be_whitespace(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 2:
            raise ValueError("name must contain at least two non-space characters")
        return cleaned

    @field_validator("timezone")
    @classmethod
    def timezone_must_be_iana(cls, value: str) -> str:
        try:
            ZoneInfo(value)
        except ZoneInfoNotFoundError as exc:
            raise ValueError("timezone must be a valid IANA timezone") from exc
        return value


class TenantResponse(BaseModel):
    tenant_id: UUID
    slug: str
    name: str
    timezone: str
    role: str
    status: str = "active"


ContentStatus = Literal["draft", "active", "archived"]


class ContentCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=1, max_length=120)
    text_body: str = Field(min_length=1, max_length=10_000)

    @field_validator("title", "text_body")
    @classmethod
    def strip_required_text(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("This field must not be empty.")
        return cleaned


class ContentUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(default=None, min_length=1, max_length=120)
    text_body: str | None = Field(default=None, min_length=1, max_length=10_000)
    status: ContentStatus | None = None

    @field_validator("title", "text_body")
    @classmethod
    def strip_optional_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("This field must not be empty.")
        return cleaned

    @model_validator(mode="after")
    def require_at_least_one_change(self) -> ContentUpdateRequest:
        if not self.model_fields_set:
            raise ValueError("At least one field must be provided.")
        if any(getattr(self, field) is None for field in self.model_fields_set):
            raise ValueError("Provided fields must not be null.")
        return self


class ContentResponse(BaseModel):
    content_id: UUID
    title: str
    text_body: str
    status: ContentStatus
    created_at: datetime
    updated_at: datetime
    media_asset_id: UUID | None = None
    media_mime_type: str | None = None
    media_filename: str | None = None


class ContentListResponse(BaseModel):
    items: list[ContentResponse]
    total: int
    limit: int
    offset: int
