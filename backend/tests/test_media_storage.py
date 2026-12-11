from __future__ import annotations

import hashlib
from uuid import UUID, uuid4

import pytest

from whatsapp_status_api.media_storage import (
    MAX_MEDIA_UPLOAD_BYTES,
    MediaValidationError,
    resolve_private_media,
    sanitize_original_filename,
    store_private_media,
    validate_media,
)

TENANT_ID = UUID("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa")
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 16


def test_validates_image_from_file_signature_not_only_declared_type() -> None:
    assert validate_media(PNG, "image/png") == "image/png"
    assert validate_media(PNG, None) == "image/png"


def test_rejects_empty_unknown_and_mismatched_media() -> None:
    with pytest.raises(MediaValidationError) as empty:
        validate_media(b"", "image/png")
    assert empty.value.status_code == 422

    with pytest.raises(MediaValidationError) as unknown:
        validate_media(b"this is not a media file", "image/png")
    assert unknown.value.status_code == 415

    with pytest.raises(MediaValidationError) as mismatch:
        validate_media(PNG, "image/jpeg")
    assert mismatch.value.status_code == 415


def test_rejects_upload_over_25_mib() -> None:
    with pytest.raises(MediaValidationError) as oversized:
        validate_media(PNG + b"\x00" * MAX_MEDIA_UPLOAD_BYTES, "image/png")
    assert oversized.value.status_code == 413


def test_sanitizes_client_filename_without_trusting_directories() -> None:
    assert sanitize_original_filename("../../private\\photo\x00.png") == "photo.png"
    assert sanitize_original_filename(None) == "media"


def test_store_uses_private_tenant_directory_and_opaque_uuid_filename(tmp_path) -> None:
    media_id = uuid4()
    stored = store_private_media(
        tmp_path / "private-media",
        TENANT_ID,
        media_id,
        "../../not-the-real-name.png",
        "image/png",
        PNG,
    )

    assert stored.storage_key == f"{TENANT_ID}/{media_id}.png"
    assert stored.original_filename == "not-the-real-name.png"
    assert stored.size_bytes == len(PNG)
    assert stored.sha256_hex == hashlib.sha256(PNG).hexdigest()
    assert stored.path.read_bytes() == PNG
    assert stored.path.name == f"{media_id}.png"
    assert stored.path.parent.stat().st_mode & 0o777 == 0o700
    assert stored.path.parent.parent.stat().st_mode & 0o777 == 0o700
    assert stored.path.stat().st_mode & 0o777 == 0o600


def test_media_key_cannot_escape_storage_root(tmp_path) -> None:
    with pytest.raises(OSError):
        resolve_private_media(tmp_path, "../outside.png")


def test_store_rejects_tenant_directory_symlink_escape(tmp_path) -> None:
    root = tmp_path / "media"
    root.mkdir()
    outside = tmp_path / "outside"
    outside.mkdir()
    (root / str(TENANT_ID)).symlink_to(outside, target_is_directory=True)

    with pytest.raises(OSError):
        store_private_media(root, TENANT_ID, uuid4(), "x.png", "image/png", PNG)

    assert list(outside.iterdir()) == []


def test_store_does_not_overwrite_an_existing_object(tmp_path) -> None:
    media_id = uuid4()
    store_private_media(tmp_path, TENANT_ID, media_id, "x.png", "image/png", PNG)
    with pytest.raises(FileExistsError):
        store_private_media(tmp_path, TENANT_ID, media_id, "x.png", "image/png", PNG)
