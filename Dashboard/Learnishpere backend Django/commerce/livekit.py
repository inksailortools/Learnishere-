import base64
import hashlib
import hmac
import json
import logging
import time
from typing import Any

import requests
from django.conf import settings

logger = logging.getLogger(__name__)


class LiveKitError(Exception):
    def __init__(self, message: str, status_code: int = 502):
        super().__init__(message)
        self.status_code = status_code


def configured() -> bool:
    return bool(
        getattr(settings, "LIVEKIT_URL", "")
        and getattr(settings, "LIVEKIT_API_KEY", "")
        and getattr(settings, "LIVEKIT_API_SECRET", "")
    )


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64url_decode(val: str) -> bytes:
    padding = "=" * (-len(val) % 4)
    return base64.urlsafe_b64decode(val + padding)


def _sign_hs256_jwt(payload: dict[str, Any], secret: str) -> str:
    header = {"alg": "HS256", "typ": "JWT"}
    h_b64 = _b64url_encode(json.dumps(header, separators=(",", ":")).encode("utf-8"))
    p_b64 = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    signing_input = f"{h_b64}.{p_b64}".encode("ascii")
    sig = hmac.new(secret.encode("utf-8"), signing_input, hashlib.sha256).digest()
    return f"{h_b64}.{p_b64}.{_b64url_encode(sig)}"


def _verify_hs256_jwt(token: str, secret: str) -> dict[str, Any]:
    parts = token.split(".")
    if len(parts) != 3:
        raise LiveKitError("Invalid webhook token format.", status_code=403)
    h_b64, p_b64, sig_b64 = parts
    signing_input = f"{h_b64}.{p_b64}".encode("ascii")
    expected_sig = hmac.new(secret.encode("utf-8"), signing_input, hashlib.sha256).digest()
    try:
        actual_sig = _b64url_decode(sig_b64)
        payload = json.loads(_b64url_decode(p_b64).decode("utf-8"))
    except Exception as exc:
        raise LiveKitError("Malformed webhook token.", status_code=403) from exc

    if not hmac.compare_digest(actual_sig, expected_sig):
        raise LiveKitError("Invalid webhook signature.", status_code=403)

    now = int(time.time())
    exp = payload.get("exp")
    if exp is not None and now > int(exp) + 30:
        raise LiveKitError("Expired webhook token.", status_code=403)
    return payload


def _http_base_url() -> str:
    ws_url = getattr(settings, "LIVEKIT_URL", "").strip().rstrip("/")
    if ws_url.startswith("wss://"):
        return "https://" + ws_url[len("wss://"):]
    if ws_url.startswith("ws://"):
        return "http://" + ws_url[len("ws://"):]
    return ws_url


def build_access_token(
    *,
    room_name: str,
    identity: str,
    participant_name: str,
    is_instructor: bool = False,
    allow_camera: bool = True,
    allow_microphone: bool = True,
    allow_chat: bool = True,
    allow_screen_share: bool = False,
    metadata: dict[str, Any] | None = None,
    ttl_seconds: int | None = None,
) -> dict[str, Any]:
    if not configured():
        raise LiveKitError("LiveKit real-time video infrastructure is not configured on this server.", status_code=503)

    ttl = ttl_seconds if ttl_seconds is not None else getattr(settings, "LIVEKIT_TOKEN_TTL_SECONDS", 7200)
    ttl = max(300, min(int(ttl), 14400))
    now = int(time.time())

    if is_instructor:
        can_publish = True
        can_publish_data = True
        sources = ["camera", "microphone", "screen_share", "screen_share_audio"]
    else:
        sources = []
        if allow_camera:
            sources.append("camera")
        if allow_microphone:
            sources.append("microphone")
        if allow_screen_share:
            sources.append("screen_share")
        can_publish = len(sources) > 0
        can_publish_data = bool(allow_chat)

    grant: dict[str, Any] = {
        "roomJoin": True,
        "room": room_name,
        "canPublish": can_publish,
        "canSubscribe": True,
        "canPublishData": can_publish_data,
        "roomAdmin": bool(is_instructor),
        "roomRecord": bool(is_instructor),
    }
    if sources:
        grant["canPublishSources"] = sources

    payload = {
        "iss": settings.LIVEKIT_API_KEY,
        "sub": identity,
        "name": participant_name[:120],
        "nbf": now - 10,
        "exp": now + ttl,
        "metadata": json.dumps(metadata or {}),
        "video": grant,
    }
    token = _sign_hs256_jwt(payload, settings.LIVEKIT_API_SECRET)
    return {
        "provider": "livekit",
        "url": settings.LIVEKIT_URL,
        "room_name": room_name,
        "token": token,
        "expires_at": now + ttl,
        "identity": identity,
        "permissions": {
            "is_instructor": is_instructor,
            "can_publish": can_publish,
            "can_publish_data": can_publish_data,
            "sources": sources,
        },
    }


def _twirp_call(method: str, body: dict[str, Any], video_grant: dict[str, Any]) -> dict[str, Any]:
    if not configured():
        return {}
    now = int(time.time())
    admin_jwt = _sign_hs256_jwt(
        {
            "iss": settings.LIVEKIT_API_KEY,
            "nbf": now - 10,
            "exp": now + 120,
            "video": video_grant,
        },
        settings.LIVEKIT_API_SECRET,
    )
    url = f"{_http_base_url()}/twirp/livekit.RoomService/{method}"
    try:
        resp = requests.post(
            url,
            json=body,
            headers={
                "Authorization": f"Bearer {admin_jwt}",
                "Content-Type": "application/json",
            },
            timeout=10,
        )
        if not resp.ok:
            logger.warning("LiveKit RoomService.%s returned HTTP %s", method, resp.status_code)
            return {}
        return resp.json() if resp.content else {}
    except requests.RequestException:
        logger.exception("LiveKit RoomService.%s request failed.", method)
        return {}


def create_room(room_name: str, *, max_participants: int = 100, empty_timeout: int = 900) -> dict[str, Any]:
    return _twirp_call(
        "CreateRoom",
        {
            "name": room_name,
            "max_participants": max_participants,
            "empty_timeout": empty_timeout,
        },
        {"roomCreate": True, "room": room_name},
    )


def delete_room(room_name: str) -> dict[str, Any]:
    return _twirp_call(
        "DeleteRoom",
        {"room": room_name},
        {"roomCreate": True, "roomAdmin": True, "room": room_name},
    )


def verify_webhook(body_bytes: bytes, auth_header: str) -> dict[str, Any]:
    secret = getattr(settings, "LIVEKIT_WEBHOOK_SECRET", "") or getattr(settings, "LIVEKIT_API_SECRET", "")
    if not secret:
        raise LiveKitError("LiveKit webhook secret is not configured.", status_code=503)
    if not auth_header:
        raise LiveKitError("Missing webhook Authorization header.", status_code=403)
    token = auth_header.removeprefix("Bearer ").strip()
    claims = _verify_hs256_jwt(token, secret)

    expected_sha = claims.get("sha256")
    if expected_sha:
        actual_sha = base64.b64encode(hashlib.sha256(body_bytes).digest()).decode("ascii")
        if not hmac.compare_digest(actual_sha, expected_sha):
            raise LiveKitError("Webhook body digest mismatch.", status_code=403)

    try:
        return json.loads(body_bytes.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise LiveKitError("Invalid webhook JSON body.", status_code=400) from exc
