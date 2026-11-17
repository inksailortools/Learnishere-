import base64
import hashlib
import hmac
import json
import logging
import time
from typing import Any

import requests
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding
from django.conf import settings

logger = logging.getLogger(__name__)
MUX_API_BASE = "https://api.mux.com"

ALLOWED_VIDEO_CONTENT_TYPES = {
    "video/mp4",
    "video/webm",
    "video/quicktime",
    "video/x-matroska",
    "video/mpeg",
    "video/ogg",
}
ALLOWED_VIDEO_EXTENSIONS = {".mp4", ".webm", ".mov", ".mkv", ".mpeg", ".mpg", ".ogv"}


class MuxError(Exception):
    def __init__(self, message: str, status_code: int = 502):
        super().__init__(message)
        self.status_code = status_code


def configured() -> bool:
    return bool(settings.MUX_TOKEN_ID and settings.MUX_TOKEN_SECRET)


def signing_configured() -> bool:
    return bool(settings.MUX_SIGNING_KEY_ID and settings.MUX_SIGNING_PRIVATE_KEY)


def validate_video_upload_metadata(filename: str, content_type: str, file_size: int | None) -> None:
    if not isinstance(filename, str) or not filename.strip():
        raise ValueError("Provide a valid video filename.")
    clean_name = filename.strip().lower()
    if not any(clean_name.endswith(ext) for ext in ALLOWED_VIDEO_EXTENSIONS):
        raise ValueError(
            "Unsupported video format. Allowed formats: MP4, WebM, MOV, MKV, MPEG, OGG."
        )
    if content_type:
        normalized_type = content_type.split(";")[0].strip().lower()
        if normalized_type and normalized_type not in ALLOWED_VIDEO_CONTENT_TYPES:
            raise ValueError(
                "Invalid video content type. Please select a valid video file."
            )
    if file_size is not None:
        if not isinstance(file_size, int) or isinstance(file_size, bool) or file_size <= 0:
            raise ValueError("Provide a valid positive video file size.")
        max_bytes = getattr(settings, "MUX_MAX_UPLOAD_SIZE_BYTES", 5 * 1024 * 1024 * 1024)
        if file_size > max_bytes:
            max_mb = max_bytes // (1024 * 1024)
            raise ValueError(f"Video file exceeds the maximum allowed upload size of {max_mb} MB.")


def _request(method: str, path: str, *, payload: dict[str, Any] | None = None, retries: int = 2) -> dict[str, Any]:
    if not configured():
        raise MuxError("Mux Video credentials are not configured on the server.", status_code=503)

    url = f"{MUX_API_BASE}{path}"
    last_exc: Exception | None = None
    for attempt in range(retries + 1):
        try:
            response = requests.request(
                method,
                url,
                auth=(settings.MUX_TOKEN_ID, settings.MUX_TOKEN_SECRET),
                json=payload,
                headers={"Accept": "application/json", "Content-Type": "application/json"},
                timeout=15,
            )
        except requests.RequestException as exc:
            last_exc = exc
            if attempt < retries:
                time.sleep(0.4 * (attempt + 1))
                continue
            logger.exception("Mux API request failed due to network error on %s %s.", method, path)
            raise MuxError("The video service is temporarily unreachable. Please retry.", status_code=502) from exc

        if response.status_code in (429, 500, 502, 503, 504) and attempt < retries:
            time.sleep(0.4 * (attempt + 1))
            continue

        if response.status_code == 204 or not response.content:
            return {}

        if not response.ok:
            logger.error("Mux API returned HTTP %s for %s %s.", response.status_code, method, path)
            detail = "The video service could not process this request."
            try:
                err_body = response.json()
                messages = err_body.get("error", {}).get("messages")
                if isinstance(messages, list) and messages:
                    detail = str(messages[0])
            except ValueError:
                pass
            raise MuxError(detail, status_code=404 if response.status_code == 404 else 502)

        try:
            result = response.json()
        except ValueError as exc:
            raise MuxError("The video service returned an invalid response.", status_code=502) from exc
        if not isinstance(result, dict):
            raise MuxError("The video service returned an unexpected payload.", status_code=502)
        return result

    raise MuxError("The video service request failed.", status_code=502) from last_exc


def create_direct_upload(*, cors_origin: str | None = None, passthrough: str = "") -> dict[str, Any]:
    origin = (cors_origin or settings.MUX_CORS_ORIGIN or settings.PUBLIC_SITE_ORIGIN).strip()
    new_asset_settings: dict[str, Any] = {
        "playback_policy": ["signed"],
    }
    if passthrough:
        new_asset_settings["passthrough"] = passthrough[:255]

    payload: dict[str, Any] = {
        "cors_origin": origin,
        "new_asset_settings": new_asset_settings,
    }
    response = _request("POST", "/video/v1/uploads", payload=payload)
    data = response.get("data")
    if not isinstance(data, dict) or not data.get("id") or not data.get("url"):
        raise MuxError("Mux did not return a valid direct upload URL.")
    return {
        "upload_id": str(data["id"]),
        "upload_url": str(data["url"]),
        "status": str(data.get("status", "waiting")),
        "timeout": data.get("timeout"),
    }


def get_direct_upload(upload_id: str) -> dict[str, Any]:
    response = _request("GET", f"/video/v1/uploads/{upload_id}")
    data = response.get("data")
    if not isinstance(data, dict):
        raise MuxError("Mux did not return valid upload status.")
    return data


def cancel_direct_upload(upload_id: str) -> dict[str, Any]:
    response = _request("PUT", f"/video/v1/uploads/{upload_id}/cancel")
    return response.get("data") or {}


def get_asset(asset_id: str) -> dict[str, Any]:
    response = _request("GET", f"/video/v1/assets/{asset_id}")
    data = response.get("data")
    if not isinstance(data, dict):
        raise MuxError("Mux did not return valid asset metadata.")
    return data


def create_signed_playback_id(asset_id: str) -> str:
    response = _request(
        "POST",
        f"/video/v1/assets/{asset_id}/playback-ids",
        payload={"policy": "signed"},
    )
    data = response.get("data")
    if not isinstance(data, dict) or not data.get("id"):
        raise MuxError("Mux did not return a signed playback ID.")
    return str(data["id"])


def delete_asset(asset_id: str) -> None:
    _request("DELETE", f"/video/v1/assets/{asset_id}")


def extract_asset_metadata(asset_data: dict[str, Any]) -> dict[str, Any]:
    playback_ids = asset_data.get("playback_ids") or []
    signed_playback_id = ""
    if isinstance(playback_ids, list):
        for item in playback_ids:
            if isinstance(item, dict) and item.get("policy") == "signed" and item.get("id"):
                signed_playback_id = str(item["id"])
                break
        if not signed_playback_id:
            for item in playback_ids:
                if isinstance(item, dict) and item.get("id"):
                    signed_playback_id = str(item["id"])
                    break

    max_width = None
    max_height = None
    tracks = asset_data.get("tracks") or []
    if isinstance(tracks, list):
        for track in tracks:
            if isinstance(track, dict) and track.get("type") == "video":
                if isinstance(track.get("max_width"), int):
                    max_width = track["max_width"]
                if isinstance(track.get("max_height"), int):
                    max_height = track["max_height"]
                break

    errors = asset_data.get("errors")
    error_messages: list[str] = []
    if isinstance(errors, dict) and isinstance(errors.get("messages"), list):
        error_messages = [str(msg) for msg in errors["messages"] if msg]
    elif isinstance(errors, list):
        for err in errors:
            if isinstance(err, dict) and err.get("messages"):
                error_messages.extend(str(m) for m in err["messages"])
            elif isinstance(err, str):
                error_messages.append(err)

    duration = asset_data.get("duration")
    try:
        duration_val = round(float(duration), 2) if duration is not None else None
    except (TypeError, ValueError):
        duration_val = None

    return {
        "asset_id": str(asset_data.get("id") or ""),
        "status": str(asset_data.get("status") or ""),
        "playback_id": signed_playback_id,
        "duration_seconds": duration_val,
        "aspect_ratio": str(asset_data.get("aspect_ratio") or "")[:32],
        "max_width": max_width,
        "max_height": max_height,
        "passthrough": str(asset_data.get("passthrough") or "")[:255],
        "error_message": "; ".join(error_messages)[:1000],
    }


def verify_webhook_signature(raw_body: bytes, signature_header: str, *, tolerance_seconds: int = 300) -> bool:
    secret = getattr(settings, "MUX_WEBHOOK_SECRET", "")
    if not secret or not isinstance(signature_header, str) or not signature_header.strip():
        return False

    timestamp_str = ""
    signatures: list[str] = []
    for part in signature_header.split(","):
        key, _, value = part.strip().partition("=")
        if key == "t":
            timestamp_str = value.strip()
        elif key == "v1" and value.strip():
            signatures.append(value.strip())

    if not timestamp_str or not signatures:
        return False
    try:
        timestamp = int(timestamp_str)
    except ValueError:
        return False

    if tolerance_seconds > 0 and abs(int(time.time()) - timestamp) > tolerance_seconds:
        return False

    signed_payload = f"{timestamp_str}.".encode("utf-8") + (raw_body or b"")
    expected = hmac.new(secret.encode("utf-8"), signed_payload, hashlib.sha256).hexdigest()
    return any(hmac.compare_digest(expected, candidate) for candidate in signatures)


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _load_signing_private_key():
    raw_key = getattr(settings, "MUX_SIGNING_PRIVATE_KEY", "").strip()
    if not raw_key:
        raise MuxError("Mux playback signing private key is not configured.", status_code=503)

    pem_bytes: bytes
    if "BEGIN" in raw_key:
        pem_bytes = raw_key.replace("\\n", "\n").encode("utf-8")
    else:
        try:
            decoded = base64.b64decode(raw_key)
            pem_bytes = decoded
        except Exception as exc:
            raise MuxError("Mux signing private key could not be decoded.", status_code=503) from exc

    try:
        return serialization.load_pem_private_key(pem_bytes, password=None)
    except Exception as exc:
        raise MuxError("Mux signing private key is invalid.", status_code=503) from exc


def create_playback_token(
    playback_id: str,
    *,
    audience: str = "v",
    ttl_seconds: int | None = None,
    extra_claims: dict[str, Any] | None = None,
) -> str:
    if not signing_configured():
        raise MuxError("Mux signed playback keys are not configured.", status_code=503)
    if not playback_id or not isinstance(playback_id, str):
        raise ValueError("A valid playback ID is required.")

    ttl = ttl_seconds if ttl_seconds is not None else getattr(settings, "MUX_PLAYBACK_TOKEN_TTL", 3600)
    exp = int(time.time()) + max(60, int(ttl))

    header = {
        "alg": "RS256",
        "typ": "JWT",
        "kid": settings.MUX_SIGNING_KEY_ID,
    }
    payload: dict[str, Any] = {
        "sub": playback_id,
        "aud": audience,
        "exp": exp,
    }
    if extra_claims:
        payload.update(extra_claims)

    header_b64 = _b64url_encode(json.dumps(header, separators=(",", ":"), sort_keys=True).encode("utf-8"))
    payload_b64 = _b64url_encode(json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8"))
    signing_input = f"{header_b64}.{payload_b64}".encode("ascii")

    private_key = _load_signing_private_key()
    signature = private_key.sign(
        signing_input,
        padding.PKCS1v15(),
        hashes.SHA256(),
    )
    signature_b64 = _b64url_encode(signature)
    return f"{header_b64}.{payload_b64}.{signature_b64}"


def build_drm_playback_configuration(playback_id: str, playback_token: str) -> dict[str, Any]:
    """
    Build multi-DRM license acquisition endpoints for Mux Video CMAF/cbcs encrypted streaming.
    Supports Google Widevine, Apple FairPlay, and Microsoft PlayReady via signed JWT authorization.
    """
    return {
        "enabled": True,
        "schemes": ["widevine", "fairplay", "playready"],
        "widevine": {
            "license_url": f"https://license.mux.com/drm/v1/widevine?token={playback_token}",
        },
        "fairplay": {
            "license_url": f"https://license.mux.com/drm/v1/fairplay?token={playback_token}",
            "certificate_url": "https://license.mux.com/drm/v1/fairplay.cer",
        },
        "playready": {
            "license_url": f"https://license.mux.com/drm/v1/playready?token={playback_token}",
        },
    }


def create_playback_bundle(
    playback_id: str,
    *,
    thumbnail_time: float | None = None,
    ttl_seconds: int | None = None,
    extra_claims: dict[str, Any] | None = None,
) -> dict[str, Any]:
    ttl = ttl_seconds if ttl_seconds is not None else getattr(settings, "MUX_PLAYBACK_TOKEN_TTL", 3600)
    expires_at = int(time.time()) + max(60, int(ttl))
    thumb_claims = {"time": float(thumbnail_time)} if thumbnail_time is not None else {}

    playback_token = create_playback_token(
        playback_id, audience="v", ttl_seconds=ttl, extra_claims=extra_claims
    )
    thumbnail_token = create_playback_token(
        playback_id, audience="t", ttl_seconds=ttl, extra_claims=thumb_claims
    )
    storyboard_token = create_playback_token(playback_id, audience="s", ttl_seconds=ttl)

    return {
        "playback_id": playback_id,
        "playback_token": playback_token,
        "thumbnail_token": thumbnail_token,
        "storyboard_token": storyboard_token,
        "thumbnail_url": f"https://image.mux.com/{playback_id}/thumbnail.webp?token={thumbnail_token}",
        "expires_at": expires_at,
        "environment": settings.MUX_ENVIRONMENT,
        "drm": build_drm_playback_configuration(playback_id, playback_token),
    }

