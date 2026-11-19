import hashlib
import json
import logging
import mimetypes
import re
import secrets
import smtplib
import uuid
from functools import wraps
from urllib.parse import urlencode
from zoneinfo import available_timezones

import requests
from django.conf import settings
from django.contrib.auth import authenticate, get_user_model, login, logout, update_session_auth_hash
from django.contrib.auth.password_validation import validate_password
from django.contrib.auth.tokens import default_token_generator
from django.core import signing
from django.core.cache import cache
from django.core.exceptions import ValidationError
from django.core.files.storage import default_storage
from django.core.mail import send_mail
from django.db import IntegrityError, transaction
from django.core.validators import validate_email
from django.http import FileResponse, JsonResponse
from django.middleware.csrf import get_token
from django.utils.encoding import force_bytes, force_str
from django.utils import timezone
from django.utils.http import urlsafe_base64_decode, urlsafe_base64_encode
from django.views.decorators.csrf import ensure_csrf_cookie
from django.views.decorators.http import require_GET, require_http_methods, require_POST
from google.auth.exceptions import GoogleAuthError
from google.auth.transport.requests import Request as GoogleRequest
from google.oauth2 import id_token

from .models import DEFAULT_NOTIFICATION_PREFERENCES

logger = logging.getLogger(__name__)
User = get_user_model()
TOKEN_TTL = 60 * 60


def rate_limited(limit=10, period=900):
    def decorate(view):
        @wraps(view)
        def wrapped(request, *args, **kwargs):
            client_ip = request.META.get("HTTP_X_REAL_IP") or request.META.get("REMOTE_ADDR", "")
            key = hashlib.sha256(f"{client_ip}:{view.__name__}".encode()).hexdigest()
            cache_key = f"auth-rate:{key}"
            if cache.add(cache_key, 1, period):
                count = 1
            else:
                try:
                    count = cache.incr(cache_key)
                except ValueError:
                    cache.add(cache_key, 1, period)
                    count = 1
            if count > limit:
                return JsonResponse({"detail": "Too many attempts. Please wait and try again."}, status=429)
            return view(request, *args, **kwargs)
        return wrapped
    return decorate


def json_body(request):
    try:
        body = json.loads(request.body or b"{}")
    except (json.JSONDecodeError, UnicodeDecodeError):
        return None
    return body if isinstance(body, dict) else None


def error(message, status=400):
    return JsonResponse({"detail": message}, status=status)


def csrf_failure(request, reason=""):
    return error("CSRF verification failed. Refresh the page and try again.", 403)


VALID_TIMEZONES = available_timezones()
MAX_AVATAR_BYTES = 2 * 1024 * 1024


def public_user(user):
    avatar_url = ""
    if getattr(user, "avatar_storage_path", ""):
        filename = user.avatar_storage_path.rsplit("/", 1)[-1]
        if filename:
            avatar_url = f"/api/auth/avatar/{filename}"
    return {
        "id": user.pk,
        "email": user.email,
        "pending_email": getattr(user, "pending_email", "") or "",
        "full_name": user.full_name,
        "role": user.role,
        "is_email_verified": bool(user.is_email_verified),
        "google_linked": bool(user.google_sub),
        "has_usable_password": user.has_usable_password(),
        "phone": getattr(user, "phone", "") or "",
        "country": getattr(user, "country", "") or "",
        "timezone": getattr(user, "timezone", "UTC") or "UTC",
        "preferred_language": getattr(user, "preferred_language", "English") or "English",
        "bio": getattr(user, "bio", "") or "",
        "avatar_url": avatar_url,
        "daily_goal_minutes": getattr(user, "daily_goal_minutes", 30) or 30,
        "weekly_goal_hours": getattr(user, "weekly_goal_hours", 5) or 5,
        "notification_preferences": user.get_notification_preferences(),
        "email_delivery_configured": bool(getattr(settings, "EMAIL_HOST", "")),
        "date_joined": user.date_joined.isoformat() if user.date_joined else None,
    }


def verification_link(user):
    token = signing.dumps({"user_id": user.pk, "nonce": secrets.token_urlsafe(16)}, salt="accounts.email-verification")
    return f"{settings.PUBLIC_SITE_ORIGIN}/verify-email?{urlencode({'token': token})}"


def send_verification(user):
    send_mail(
        "Verify your LearnIsphere account",
        f"Confirm your email address: {verification_link(user)}\n\nThis link expires in one hour.",
        settings.DEFAULT_FROM_EMAIL,
        [user.email],
        fail_silently=False,
    )


@require_GET
@ensure_csrf_cookie
def csrf_token(request):
    return JsonResponse({"csrfToken": get_token(request)})


@require_POST
@rate_limited(limit=5)
def register(request):
    data = json_body(request)
    if data is None:
        return error("Invalid request.")
    full_name_value = data.get("full_name")
    email_value = data.get("email")
    password = data.get("password")
    if (
        not isinstance(full_name_value, str)
        or not isinstance(email_value, str)
        or not isinstance(password, str)
    ):
        return error("Enter your name, email address, and password.")
    full_name = full_name_value.strip()
    email = email_value.strip().lower()
    if not full_name or len(full_name) > 200 or not email or len(email) > 254:
        return error("Enter a valid name and email address.")
    if data.get("accepted_terms") is not True:
        return error("Accept the Terms and Privacy Policy before creating an account.")
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        return error("Enter a valid email address.")
    if User.objects.filter(email__iexact=email).exists():
        return error("An account with this email address already exists.")
    candidate = User(email=email, full_name=full_name, role=User.Role.STUDENT)
    try:
        validate_password(password, candidate)
    except ValidationError as exc:
        return error(" ".join(exc.messages))
    test_mode = bool(getattr(settings, "PAYMENT_TEST_MODE", False))
    try:
        with transaction.atomic():
            user = User.objects.create_user(
                email=email,
                password=password,
                full_name=full_name,
                role=User.Role.STUDENT,
                is_email_verified=test_mode,
                terms_accepted_at=timezone.now(),
            )
    except IntegrityError:
        return error("An account with this email address already exists.")
    try:
        send_verification(user)
    except (OSError, smtplib.SMTPException):
        logger.exception("Could not send account verification email.")
        if not test_mode:
            return error("We could not send a verification email. Please try again later.", 503)
    if test_mode:
        login(request, user)
        return JsonResponse(
            {
                "detail": "Account created. Redirecting to continue your learning journey.",
                "user": public_user(user),
                "auto_verified": True,
            },
            status=201,
        )
    return JsonResponse({"detail": "Check your email to verify your account."}, status=201)


@require_POST
@rate_limited(limit=10)
def login_view(request):
    data = json_body(request)
    if data is None:
        return error("Invalid email or password.", 401)
    email = str(data.get("email", "")).strip().lower()
    password = data.get("password")
    user = authenticate(request, username=email, password=password) if isinstance(password, str) else None
    if user is None or not user.is_active:
        return error("Invalid email or password.", 401)
    if not user.is_email_verified:
        return error("Verify your email address before signing in.", 403)
    login(request, user)
    request.session["user_session_version"] = user.session_version
    request.session.set_expiry(60 * 60 * 24 * 14 if data.get("remember_me") else 0)
    return JsonResponse({"user": public_user(user)})


@require_POST
@rate_limited(limit=10)
def google_login(request):
    data = json_body(request)
    credential = data.get("credential") if data else None
    intent = data.get("intent") if data else None
    if not isinstance(credential, str) or not settings.GOOGLE_OAUTH_CLIENT_ID:
        return error("Google sign-in is unavailable.")
    try:
        payload = id_token.verify_oauth2_token(credential, GoogleRequest(), settings.GOOGLE_OAUTH_CLIENT_ID)
    except (ValueError, GoogleAuthError, requests.exceptions.RequestException):
        return error("Google sign-in could not be verified.", 401)
    subject = payload.get("sub")
    email = str(payload.get("email", "")).strip().lower()
    if not subject or not email or payload.get("email_verified") is not True:
        return error("Google sign-in could not be verified.", 401)
    try:
        validate_email(email)
    except ValidationError:
        return error("Google sign-in could not be verified.", 401)
    user = User.objects.filter(google_sub=subject).first()
    if user is None:
        if User.objects.filter(email__iexact=email).exists():
            return error("This email is already registered. Sign in with your password to link Google.", 409)
        if intent != "register":
            return error("No account is linked to this Google identity.", 401)
        if data.get("accepted_terms") is not True:
            return error("Accept the Terms and Privacy Policy before creating an account.")
        try:
            with transaction.atomic():
                user = User.objects.create_user(
                    email=email,
                    full_name=str(payload.get("name", email.split("@", 1)[0]))[:200],
                    role=User.Role.STUDENT,
                    is_email_verified=True,
                    terms_accepted_at=timezone.now(),
                    google_sub=subject,
                )
        except IntegrityError:
            return error("This Google account could not be linked. Sign in and try again.", 409)
    if not user.is_active or not user.is_email_verified:
        return error("This account cannot sign in.", 403)
    login(request, user)
    request.session["user_session_version"] = user.session_version
    request.session.set_expiry(0)
    return JsonResponse({"user": public_user(user)})


@require_POST
@rate_limited(limit=10)
def google_link(request):
    if not request.user.is_authenticated or not request.user.is_active or not request.user.is_email_verified:
        return error("Sign in before linking a Google account.", 401)
    data = json_body(request)
    credential = data.get("credential") if data else None
    if not isinstance(credential, str) or not settings.GOOGLE_OAUTH_CLIENT_ID:
        return error("Google sign-in is unavailable.")
    try:
        payload = id_token.verify_oauth2_token(credential, GoogleRequest(), settings.GOOGLE_OAUTH_CLIENT_ID)
    except (ValueError, GoogleAuthError, requests.exceptions.RequestException):
        return error("Google sign-in could not be verified.", 401)
    subject = payload.get("sub")
    email = str(payload.get("email", "")).strip().lower()
    if (
        not subject
        or payload.get("email_verified") is not True
        or email != request.user.email
    ):
        return error("The verified Google email must match your signed-in account.", 403)
    if User.objects.exclude(pk=request.user.pk).filter(google_sub=subject).exists():
        return error("This Google account is already linked to another account.", 409)
    if request.user.google_sub and request.user.google_sub != subject:
        return error("A different Google account is already linked.", 409)
    try:
        User.objects.filter(pk=request.user.pk, google_sub__isnull=True).update(google_sub=subject)
    except IntegrityError:
        return error("This Google account could not be linked.", 409)
    return JsonResponse({"user": public_user(request.user)})


@require_POST
def logout_view(request):
    logout(request)
    return JsonResponse({"detail": "Signed out."})


@require_http_methods(["GET", "PATCH"])
def me(request):
    if not request.user.is_authenticated or not request.user.is_active or not request.user.is_email_verified:
        return error("Authentication required.", 401)
    if request.method == "GET":
        return JsonResponse({"user": public_user(request.user)})

    data = json_body(request)
    if data is None:
        return error("Invalid profile update payload.")

    user = request.user
    update_fields = []
    email_change_requested = False

    if "full_name" in data:
        full_name = str(data.get("full_name") or "").strip()
        if not full_name or len(full_name) > 200:
            return error("Enter a valid full name (1–200 characters).")
        user.full_name = full_name
        update_fields.append("full_name")

    if "phone" in data:
        phone = str(data.get("phone") or "").strip()
        if len(phone) > 32 or (phone and not re.fullmatch(r"[0-9+\-\s().]{5,32}", phone)):
            return error("Enter a valid phone number.")
        user.phone = phone
        update_fields.append("phone")

    if "country" in data:
        country = str(data.get("country") or "").strip()
        if len(country) > 100:
            return error("Country name is too long.")
        user.country = country
        update_fields.append("country")

    if "timezone" in data:
        tz_val = str(data.get("timezone") or "").strip()
        if tz_val not in VALID_TIMEZONES:
            return error("Select a valid IANA timezone.")
        user.timezone = tz_val
        update_fields.append("timezone")

    if "preferred_language" in data:
        lang = str(data.get("preferred_language") or "").strip()
        if not lang or len(lang) > 32:
            return error("Select a valid preferred language.")
        user.preferred_language = lang
        update_fields.append("preferred_language")

    if "bio" in data:
        bio = str(data.get("bio") or "").strip()
        if len(bio) > 500:
            return error("Bio must be 500 characters or fewer.")
        user.bio = bio
        update_fields.append("bio")

    if "daily_goal_minutes" in data:
        try:
            daily_goal = int(data["daily_goal_minutes"])
        except (TypeError, ValueError):
            return error("Daily learning goal must be a valid number of minutes.")
        if daily_goal < 5 or daily_goal > 480:
            return error("Daily learning goal must be between 5 and 480 minutes.")
        user.daily_goal_minutes = daily_goal
        update_fields.append("daily_goal_minutes")

    if "weekly_goal_hours" in data:
        try:
            weekly_goal = int(data["weekly_goal_hours"])
        except (TypeError, ValueError):
            return error("Weekly learning goal must be a valid number of hours.")
        if weekly_goal < 1 or weekly_goal > 80:
            return error("Weekly learning goal must be between 1 and 80 hours.")
        user.weekly_goal_hours = weekly_goal
        update_fields.append("weekly_goal_hours")

    if "notification_preferences" in data:
        incoming = data.get("notification_preferences")
        if not isinstance(incoming, dict):
            return error("Invalid notification preferences format.")
        prefs = user.get_notification_preferences()
        for key in DEFAULT_NOTIFICATION_PREFERENCES:
            if key == "security_notifications":
                prefs[key] = True
                continue
            if key in incoming:
                if not isinstance(incoming[key], bool):
                    return error(f"Preference '{key}' must be a boolean.")
                prefs[key] = incoming[key]
        user.notification_preferences = prefs
        update_fields.append("notification_preferences")

    if "email" in data:
        new_email = str(data.get("email") or "").strip().lower()
        if new_email and new_email != user.email:
            try:
                validate_email(new_email)
            except ValidationError:
                return error("Enter a valid email address.")
            if User.objects.exclude(pk=user.pk).filter(email__iexact=new_email).exists():
                return error("This email address is already in use.", 409)
            user.pending_email = new_email
            update_fields.append("pending_email")
            email_change_requested = True

    if update_fields:
        user.save(update_fields=list(set(update_fields)))

    email_notice = ""
    if email_change_requested:
        token = signing.dumps(
            {"user_id": user.pk, "new_email": user.pending_email, "nonce": secrets.token_urlsafe(16)},
            salt="accounts.email-verification",
        )
        verify_url = f"{settings.PUBLIC_SITE_ORIGIN}/verify-email?{urlencode({'token': token})}"
        try:
            send_mail(
                "Confirm your new LearnIsphere email address",
                f"Confirm your email change: {verify_url}\n\nThis link expires in one hour.",
                settings.DEFAULT_FROM_EMAIL,
                [user.pending_email],
                fail_silently=False,
            )
            email_notice = f"Verification instructions sent to {user.pending_email}."
        except (OSError, smtplib.SMTPException):
            logger.exception("Could not send email-change verification.")
            email_notice = "Pending email saved, but verification email delivery is not configured on this server."

    return JsonResponse({
        "user": public_user(user),
        "detail": email_notice or "Profile and preferences saved.",
    })


@require_http_methods(["POST", "DELETE"])
def me_avatar(request):
    if not request.user.is_authenticated or not request.user.is_active or not request.user.is_email_verified:
        return error("Authentication required.", 401)

    user = request.user
    if request.method == "DELETE":
        if user.avatar_storage_path and default_storage.exists(user.avatar_storage_path):
            default_storage.delete(user.avatar_storage_path)
        user.avatar_storage_path = ""
        user.save(update_fields=["avatar_storage_path"])
        return JsonResponse({"user": public_user(user), "detail": "Profile photo removed."})

    uploaded = request.FILES.get("file") or request.FILES.get("avatar")
    if uploaded is None:
        return error("Select a JPEG, PNG, or WebP image file.")
    if uploaded.size <= 0 or uploaded.size > MAX_AVATAR_BYTES:
        return error("Profile photo must be 2 MB or smaller.")

    header = uploaded.read(16)
    uploaded.seek(0)
    ext = None
    mime = None
    if header.startswith(b"\xff\xd8\xff"):
        ext, mime = "jpg", "image/jpeg"
    elif header.startswith(b"\x89PNG\r\n\x1a\n"):
        ext, mime = "png", "image/png"
    elif header.startswith(b"RIFF") and header[8:12] == b"WEBP":
        ext, mime = "webp", "image/webp"

    if ext is None:
        return error("Upload a valid JPEG, PNG, or WebP image.")
    if uploaded.content_type not in {"", "application/octet-stream", mime}:
        return error("Uploaded image content type does not match its contents.")

    old_path = user.avatar_storage_path
    new_path = default_storage.save(f"avatars/{uuid.uuid4().hex}.{ext}", uploaded)
    user.avatar_storage_path = new_path
    user.save(update_fields=["avatar_storage_path"])
    if old_path and old_path != new_path and default_storage.exists(old_path):
        default_storage.delete(old_path)
    return JsonResponse({"user": public_user(user), "detail": "Profile photo updated."})


@require_GET
def serve_avatar(request, filename):
    if not request.user.is_authenticated or not request.user.is_active or not request.user.is_email_verified:
        return error("Authentication required.", 401)
    if not re.fullmatch(r"[a-f0-9]{32}\.(?:jpg|png|webp)", filename):
        return error("Avatar not found.", 404)
    storage_path = f"avatars/{filename}"
    if request.user.role != User.Role.SUPER_ADMIN and request.user.avatar_storage_path != storage_path:
        return error("Avatar not found.", 404)
    if not default_storage.exists(storage_path):
        return error("Avatar not found.", 404)
    content_type = mimetypes.guess_type(storage_path)[0] or "image/png"
    response = FileResponse(default_storage.open(storage_path, "rb"), content_type=content_type)
    response["Cache-Control"] = "private, max-age=3600"
    response["X-Content-Type-Options"] = "nosniff"
    return response


@require_POST
@rate_limited(limit=10)
def change_password(request):
    if not request.user.is_authenticated or not request.user.is_active or not request.user.is_email_verified:
        return error("Authentication required.", 401)
    data = json_body(request)
    if data is None:
        return error("Invalid request.")
    current_password = data.get("current_password")
    new_password = data.get("new_password")
    user = request.user
    if user.has_usable_password():
        if not isinstance(current_password, str) or not user.check_password(current_password):
            return error("Your current password is incorrect.", 403)
    if not isinstance(new_password, str):
        return error("Enter a new password.")
    try:
        validate_password(new_password, user)
    except ValidationError as exc:
        return error(" ".join(exc.messages))
    user.set_password(new_password)
    user.session_version = (user.session_version or 1) + 1
    user.save(update_fields=["password", "session_version"])
    update_session_auth_hash(request, user)
    request.session["user_session_version"] = user.session_version
    return JsonResponse({"detail": "Password updated. Other sessions have been signed out."})


@require_POST
def logout_all_sessions(request):
    if not request.user.is_authenticated or not request.user.is_active or not request.user.is_email_verified:
        return error("Authentication required.", 401)
    data = json_body(request) or {}
    keep_current = bool(data.get("keep_current", False))
    user = request.user
    user.session_version = (user.session_version or 1) + 1
    user.save(update_fields=["session_version"])
    if keep_current:
        request.session["user_session_version"] = user.session_version
        return JsonResponse({"detail": "All other active sessions have been signed out."})
    logout(request)
    return JsonResponse({"detail": "Signed out from all sessions."})


@require_POST
@rate_limited(limit=10)
def verify_email(request):
    data = json_body(request)
    token = data.get("token") if data else None
    try:
        payload = signing.loads(token, salt="accounts.email-verification", max_age=TOKEN_TTL)
        user = User.objects.get(pk=payload["user_id"])
    except (signing.BadSignature, signing.SignatureExpired, User.DoesNotExist, KeyError, TypeError):
        return error("This verification link is invalid or has expired.", 400)
    new_email = payload.get("new_email")
    if new_email:
        if new_email != user.pending_email:
            return error("This email-change request is no longer active.", 400)
        if User.objects.exclude(pk=user.pk).filter(email__iexact=new_email).exists():
            return error("This email address is already in use.", 409)
        user.email = new_email
        user.pending_email = ""
        user.is_email_verified = True
        user.save(update_fields=["email", "pending_email", "is_email_verified"])
        return JsonResponse({"detail": "Your email address has been updated and verified."})
    user.is_email_verified = True
    user.save(update_fields=["is_email_verified"])
    return JsonResponse({"detail": "Your email is verified. You can now sign in."})


@require_POST
@rate_limited(limit=5)
def resend_verification(request):
    data = json_body(request)
    email = str(data.get("email", "")).strip().lower() if data else ""
    user = User.objects.filter(email__iexact=email, is_email_verified=False, is_active=True).first()
    if user:
        try:
            send_verification(user)
        except (OSError, smtplib.SMTPException):
            logger.exception("Could not resend account verification email.")
            return error("We could not send a verification email. Please try again later.", 503)
    return JsonResponse({"detail": "If the account can be verified, an email will be sent shortly."})


@require_POST
@rate_limited(limit=5)
def forgot_password(request):
    data = json_body(request)
    email = str(data.get("email", "")).strip().lower() if data else ""
    user = User.objects.filter(email__iexact=email, is_active=True).first()
    if user:
        uid = urlsafe_base64_encode(force_bytes(user.pk))
        token = default_token_generator.make_token(user)
        link = f"{settings.PUBLIC_SITE_ORIGIN}/reset-password?{urlencode({'uid': uid, 'token': token})}"
        try:
            send_mail(
                "Reset your LearnIsphere password",
                f"Reset your password using this link: {link}\n\nThis link can only be used once.",
                settings.DEFAULT_FROM_EMAIL,
                [user.email],
                fail_silently=False,
            )
        except (OSError, smtplib.SMTPException):
            logger.exception("Could not send password reset email.")
            return error("We could not send reset instructions. Please try again later.", 503)
    return JsonResponse({"detail": "If an account exists for this address, reset instructions will be sent."})


@require_POST
@rate_limited(limit=10)
def reset_password(request):
    data = json_body(request)
    if data is None:
        return error("This reset link is invalid or has expired.")
    try:
        user_id = force_str(urlsafe_base64_decode(data.get("uid", "")))
        user = User.objects.get(pk=user_id, is_active=True)
    except (ValueError, TypeError, User.DoesNotExist):
        return error("This reset link is invalid or has expired.")
    token = data.get("token")
    password = data.get("password")
    if not isinstance(token, str) or not default_token_generator.check_token(user, token):
        return error("This reset link is invalid or has expired.")
    if not isinstance(password, str):
        return error("Enter a new password.")
    try:
        validate_password(password, user)
    except ValidationError as exc:
        return error(" ".join(exc.messages))
    user.set_password(password)
    user.save(update_fields=["password"])
    return JsonResponse({"detail": "Password updated. You can now sign in."})
