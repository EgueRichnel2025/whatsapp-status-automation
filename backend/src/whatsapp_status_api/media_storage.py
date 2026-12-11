from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass
from pathlib import Path, PurePosixPath
from uuid import UUID

MAX_MEDIA_UPLOAD_BYTES = 25 * 1024 * 1024

_MEDIA_TYPES: dict[str, str] = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/gif": ".gif",
    "video/mp4": ".mp4",
    "video/quicktime": ".mov",
}


class MediaValidationError(ValueError):
    def __init__(self, message: str, *, status_code: int = 415) -> None:
        self.status_code = status_code
        super().__init__(message)


@dataclass(frozen=True, slots=True)
class StoredMedia:
    storage_key: str
    path: Path
    mime_type: str
    size_bytes: int
    sha256_hex: str
    original_filename: str


def _detect_media_type(data: bytes) -> str | None:
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith((b"GIF87a", b"GIF89a")):
        return "image/gif"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    if len(data) >= 12 and data[4:8] == b"ftyp":
        return "video/quicktime" if data[8:12] == b"qt  " else "video/mp4"
    return None


def validate_media(data: bytes, declared_mime_type: str | None) -> str:
    if not data:
        raise MediaValidationError("The uploaded file is empty.", status_code=422)
    if len(data) > MAX_MEDIA_UPLOAD_BYTES:
        raise MediaValidationError(
            f"The file exceeds the {MAX_MEDIA_UPLOAD_BYTES // (1024 * 1024)} MiB upload limit.",
            status_code=413,
        )

    detected = _detect_media_type(data)
    if detected not in _MEDIA_TYPES:
        raise MediaValidationError("Only JPEG, PNG, WebP, GIF, MP4 and MOV files are supported.")

    declared = (declared_mime_type or "").split(";", 1)[0].strip().lower()
    if declared and declared not in {"application/octet-stream", detected}:
        if declared not in _MEDIA_TYPES or declared != detected:
            raise MediaValidationError("The file content does not match its declared media type.")
    return detected


def sanitize_original_filename(filename: str | None) -> str:
    raw_name = (filename or "media").replace("\\", "/")
    base_name = PurePosixPath(raw_name).name
    cleaned = "".join(character for character in base_name if character.isprintable())
    cleaned = re.sub(r"[\x00-\x1f\x7f]", "", cleaned).strip()
    return cleaned[:255] or "media"


def store_private_media(
    root: Path,
    tenant_id: UUID,
    media_id: UUID,
    filename: str | None,
    mime_type: str,
    data: bytes,
) -> StoredMedia:
    extension = _MEDIA_TYPES.get(mime_type)
    if extension is None:
        raise MediaValidationError("Unsupported media type.")

    safe_root = root.expanduser().resolve()
    tenant_directory = (safe_root / str(tenant_id)).resolve()
    if not tenant_directory.is_relative_to(safe_root):
        raise OSError("Invalid media storage path.")

    safe_root.mkdir(parents=True, exist_ok=True, mode=0o700)
    safe_root.chmod(0o700)
    tenant_directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    tenant_directory.chmod(0o700)

    storage_key = f"{tenant_id}/{media_id}{extension}"
    destination = (safe_root / storage_key).resolve()
    if not destination.is_relative_to(safe_root):
        raise OSError("Invalid media storage path.")

    try:
        with destination.open("xb") as target:
            target.write(data)
        destination.chmod(0o600)
    except OSError:
        destination.unlink(missing_ok=True)
        raise

    return StoredMedia(
        storage_key=storage_key,
        path=destination,
        mime_type=mime_type,
        size_bytes=len(data),
        sha256_hex=hashlib.sha256(data).hexdigest(),
        original_filename=sanitize_original_filename(filename),
    )


def resolve_private_media(root: Path, storage_key: str) -> Path:
    safe_root = root.expanduser().resolve()
    candidate = (safe_root / storage_key).resolve()
    if not candidate.is_relative_to(safe_root):
        raise OSError("Invalid media storage key.")
    return candidate
