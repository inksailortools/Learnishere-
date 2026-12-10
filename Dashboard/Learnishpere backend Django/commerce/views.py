import hashlib
import json
import logging
import mimetypes
import re
import uuid
from datetime import date, datetime, timedelta
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from functools import wraps

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.exceptions import ValidationError
from django.core.files.storage import default_storage
from django.db import IntegrityError, transaction
from django.db.models import Q, Sum
from django.http import FileResponse, JsonResponse
from django.utils import timezone
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_GET, require_http_methods, require_POST

from . import achievements, certificates, mux, payments, s3
from .models import (
    AchievementDefinition,
    Certificate,
    CertificateAuditLog,
    Course,
    CourseLesson,
    CourseModule,
    CourseResourceDocument,
    Coupon,
    CouponAuditLog,
    CouponRedemption,
    CourseReview,
    Enrollment,
    LessonProgress,
    MuxVideoAsset,
    Order,
    OrderItem,
    Payment,
    PlatformSetting,
    Refund,
    ReviewAuditLog,
    ReviewReport,
    SettingsAuditLog,
    StudentAchievement,
    StudentDailyActivity,
    StudentNotification,
    VideoAuditLog,
    WebhookEvent,
)

logger = logging.getLogger(__name__)
User = get_user_model()
CENT = Decimal("0.01")


def error(message, status=400):
    return JsonResponse({"detail": message}, status=status)


def json_body(request):
    try:
        body = json.loads(request.body or b"{}")
    except (json.JSONDecodeError, UnicodeDecodeError):
        return None
    return body if isinstance(body, dict) else None


def authenticated_student(view):
    @wraps(view)
    def wrapped(request, *args, **kwargs):
        user = request.user
        if not user.is_authenticated or not user.is_active or not user.is_email_verified:
            return error("Authentication required.", 401)
        if user.role != User.Role.STUDENT:
            return error("A student account is required.", 403)
        return view(request, *args, **kwargs)

    return wrapped


def super_admin(view):
    @wraps(view)
    def wrapped(request, *args, **kwargs):
        user = request.user
        if not user.is_authenticated or not user.is_active:
            return error("Authentication required.", 401)
        if user.role != User.Role.SUPER_ADMIN or not user.is_staff:
            return error("Super Admin access is required.", 403)
        return view(request, *args, **kwargs)

    return wrapped


def rate_limited_api(limit=60, period=300):
    def decorate(view):
        @wraps(view)
        def wrapped(request, *args, **kwargs):
            client_ip = request.META.get("HTTP_X_REAL_IP") or request.META.get("REMOTE_ADDR", "")
            user_id = getattr(request.user, "pk", None) or "anon"
            key = hashlib.sha256(f"{client_ip}:{user_id}:{view.__name__}".encode()).hexdigest()
            cache_key = f"commerce-rate:{key}"
            if cache.add(cache_key, 1, period):
                count = 1
            else:
                try:
                    count = cache.incr(cache_key)
                except ValueError:
                    cache.add(cache_key, 1, period)
                    count = 1
            if count > limit:
                return error("Too many requests. Please wait and try again.", 429)
            return view(request, *args, **kwargs)

        return wrapped

    return decorate


def log_video_audit(actor, action, *, mux_video=None, lesson=None, details=None):
    try:
        VideoAuditLog.objects.create(
            actor=actor if getattr(actor, "is_authenticated", False) else None,
            action=action[:80],
            mux_video=mux_video,
            lesson=lesson,
            details=details or {},
        )
    except Exception:
        logger.exception("Failed to write VideoAuditLog for action %s.", action)


def format_duration_seconds(seconds):
    if seconds is None:
        return ""
    try:
        total = max(0, int(round(float(seconds))))
    except (TypeError, ValueError):
        return ""
    hours, rem = divmod(total, 3600)
    minutes, secs = divmod(rem, 60)
    if hours > 0:
        return f"{hours}:{minutes:02d}:{secs:02d}"
    return f"{minutes:02d}:{secs:02d}"


def mux_video_data(video, *, admin=False):
    if video is None:
        return None
    data = {
        "id": str(video.pk),
        "status": video.status,
        "ready": video.is_ready,
        "duration_seconds": float(video.duration_seconds) if video.duration_seconds is not None else None,
        "duration_formatted": format_duration_seconds(video.duration_seconds),
        "aspect_ratio": video.aspect_ratio,
        "max_width": video.max_width,
        "max_height": video.max_height,
        "created_at": video.created_at.isoformat(),
        "ready_at": video.ready_at.isoformat() if video.ready_at else None,
    }
    if admin:
        data.update(
            {
                "upload_id": video.upload_id,
                "asset_id": video.asset_id,
                "playback_id": video.playback_id,
                "playback_policy": video.playback_policy,
                "filename": video.filename,
                "file_size": video.file_size,
                "content_type": video.content_type,
                "thumbnail_time": float(video.thumbnail_time) if video.thumbnail_time is not None else None,
                "error_message": video.error_message,
                "course_id": video.course_id,
                "course_title": video.course.title if video.course_id and video.course else "",
                "updated_at": video.updated_at.isoformat(),
            }
        )
    return data


def document_data(doc):
    return {
        "id": str(doc.pk),
        "title": doc.title,
        "filename": doc.filename,
        "content_type": doc.content_type,
        "file_size": doc.file_size,
        "status": doc.status,
        "course_id": doc.course_id,
        "lesson_id": doc.lesson_id,
        "created_at": doc.created_at.isoformat(),
        "uploaded_at": doc.uploaded_at.isoformat() if doc.uploaded_at else None,
    }


def progress_data(progress):
    if progress is None:
        return {
            "last_watched_position": 0.0,
            "total_watch_time": 0,
            "completion_percentage": 0,
            "completed": False,
            "completed_at": None,
            "last_watched_at": None,
        }
    return {
        "last_watched_position": float(progress.last_watched_position),
        "total_watch_time": progress.total_watch_time,
        "completion_percentage": progress.completion_percentage,
        "completed": progress.completed,
        "completed_at": progress.completed_at.isoformat() if progress.completed_at else None,
        "last_watched_at": progress.last_watched_at.isoformat() if progress.last_watched_at else None,
    }



def money(value):
    return format(value, ".2f") if value is not None else None


def pricing_data(course):
    price = course.current_price()
    list_price = course.list_price
    discount = max(list_price - price, Decimal("0.00")) if price is not None and list_price else Decimal("0.00")
    discount_percent = (
        int((discount * Decimal("100") / list_price).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
        if list_price and discount
        else 0
    )
    return {
        "price": money(price),
        "selling_price": money(price),
        "list_price": money(list_price),
        "promotional_price": money(course.promotional_price),
        "currency": course.currency,
        "discount_amount": money(discount),
        "discount_percent": discount_percent,
        "price_available": price is not None,
        "available": course.available,
        "purchase_eligible": course.purchase_eligible,
        "purchasable": course.can_purchase,
    }


def lesson_data(lesson):
    return {
        "id": lesson.pk,
        "title": lesson.title,
        "description": lesson.description,
        "type": lesson.lesson_type,
        "duration": lesson.duration,
        "is_preview": lesson.is_preview,
        "is_required": lesson.is_required,
        "download_allowed": lesson.download_allowed,
        "completion_rule": lesson.completion_rule,
        "preview_available": lesson.is_preview and lesson.published,
        "preview_content": lesson.preview_content if lesson.is_preview else "",
    }


def course_data(course, *, detail=False):
    data = {
        "id": course.pk,
        "slug": course.slug,
        "title": course.title,
        "category": course.category,
        "category_id": course.category_ref_id,
        "category_slug": course.category_ref.slug if course.category_ref else "",
        "qualification": course.qualification,
        "type": course.qualification,
        "description": course.description,
        "image": course.cover_image_url,
        "cover_image_url": course.cover_image_url,
        "duration": course.duration,
        "level": course.difficulty,
        "difficulty": course.difficulty,
        "published": course.published,
        "featured": course.featured,
        "instructor": {
            "name": course.instructor_name,
            "bio": course.instructor_bio,
            "image": course.instructor_image_url,
        },
        **pricing_data(course),
    }
    if detail:
        data.update(
            {
                "overview": course.overview or course.description,
                "outcomes": course.learning_outcomes,
                "learning_outcomes": course.learning_outcomes,
                "skills": course.skills,
                "benefits": course.benefits,
                "prerequisites": course.prerequisites,
                "certificate_information": course.certificate_information,
                "instructor": {
                    "name": course.instructor_name,
                    "bio": course.instructor_bio,
                    "image": course.instructor_image_url,
                },
                "modules": [
                    {
                        "id": module.pk,
                        "title": module.title,
                        "description": module.description,
                        "learning_objectives": module.learning_objectives,
                        "thumbnail_url": module.thumbnail_url,
                        "lessons": [
                            lesson_data(lesson)
                            for lesson in module.lessons.filter(published=True)
                        ],
                    }
                    for module in course.modules.all()
                ],
            }
        )
    return data


def _admin_lesson_data(lesson):
    return {
        "id": lesson.pk,
        "title": lesson.title,
        "description": lesson.description,
        "type": lesson.lesson_type,
        "duration": lesson.duration or (format_duration_seconds(lesson.mux_video.duration_seconds) if lesson.mux_video_id and lesson.mux_video else ""),
        "position": lesson.position,
        "is_preview": lesson.is_preview,
        "is_required": lesson.is_required,
        "download_allowed": lesson.download_allowed,
        "completion_rule": lesson.completion_rule,
        "published": lesson.published,
        "preview_content": lesson.preview_content,
        "preview_resource_url": lesson.preview_resource_url,
        "protected_resource_url": lesson.protected_resource_url,
        "mux_video_id": str(lesson.mux_video_id) if lesson.mux_video_id else None,
        "mux_video": mux_video_data(lesson.mux_video, admin=True) if lesson.mux_video_id else None,
        "documents": [document_data(doc) for doc in lesson.documents.all()],
    }


def admin_course_data(course):
    data = course_data(course, detail=True)
    data.update(
        {
            "published": course.published,
            "available": course.available,
            "purchase_eligible": course.purchase_eligible,
            "selling_price": money(course.selling_price),
            "list_price": money(course.list_price),
            "promotional_price": money(course.promotional_price),
            "promotion_starts_at": course.promotion_starts_at.isoformat() if course.promotion_starts_at else None,
            "promotion_ends_at": course.promotion_ends_at.isoformat() if course.promotion_ends_at else None,
            "instructor_name": course.instructor_name,
            "instructor_bio": course.instructor_bio,
            "instructor_image_url": course.instructor_image_url,
            "certificate_information": course.certificate_information,
            "editor_data": course.editor_data,
            "prerequisites": course.prerequisites,
            "overview": course.overview,
            "enrollment_count": course.enrollments.filter(active=True).count(),
            "updated_at": course.updated_at.isoformat(),
            "documents": [document_data(doc) for doc in course.documents.all()],
        }
    )
    data["modules"] = [
        {
            "id": module.pk,
            "title": module.title,
            "description": module.description,
            "learning_objectives": module.learning_objectives,
            "thumbnail_url": module.thumbnail_url,
            "position": module.position,
            "lessons": [
                _admin_lesson_data(lesson)
                for lesson in module.lessons.select_related("mux_video", "mux_video__course").prefetch_related("documents").all()
            ],
        }
        for module in course.modules.all()
    ]
    return data


@require_POST
@super_admin
def admin_upload(request):
    uploaded = request.FILES.get("file")
    kind = request.POST.get("kind")
    if uploaded is None or kind not in {"image", "video", "document"}:
        return error("Choose a supported course image, video, or PDF file.")

    max_size = {
        "image": 10 * 1024 * 1024,
        "video": 100 * 1024 * 1024,
        "document": 50 * 1024 * 1024,
    }[kind]
    if uploaded.size > max_size:
        return error(f"The {kind} file must be no larger than {max_size // (1024 * 1024)} MB.")

    header = uploaded.read(12)
    uploaded.seek(0)
    file_type = None
    if kind == "image":
        if header.startswith(b"\xff\xd8\xff"):
            file_type = ("jpg", "image/jpeg")
        elif header.startswith(b"\x89PNG\r\n\x1a\n"):
            file_type = ("png", "image/png")
        elif header.startswith(b"RIFF") and header[8:12] == b"WEBP":
            file_type = ("webp", "image/webp")
    elif header[4:8] == b"ftyp":
        file_type = ("mp4", "video/mp4")
    elif header.startswith(b"\x1a\x45\xdf\xa3"):
        file_type = ("webm", "video/webm")
    elif kind == "document" and header.startswith(b"%PDF-"):
        file_type = ("pdf", "application/pdf")

    if file_type is None:
        expected = "JPEG, PNG, or WebP" if kind == "image" else "MP4 or WebM" if kind == "video" else "PDF"
        return error(f"Upload a valid {expected} file.")
    if uploaded.content_type not in {"", "application/octet-stream", file_type[1]}:
        return error("The uploaded file type does not match its content.")

    storage_path = default_storage.save(f"courses/{uuid.uuid4().hex}.{file_type[0]}", uploaded)
    url = request.build_absolute_uri(f"{settings.MEDIA_URL}{storage_path}")
    return JsonResponse({"url": url}, status=201)


@require_GET
def course_media(request, storage_path):
    if not re.fullmatch(r"courses/[a-f0-9]{32}\.(?:jpg|png|webp|mp4|webm|pdf)", storage_path):
        return error("Media file not found.", 404)
    if not default_storage.exists(storage_path):
        return error("Media file not found.", 404)
    content_type = mimetypes.guess_type(storage_path)[0] or "application/octet-stream"
    response = FileResponse(default_storage.open(storage_path, "rb"), content_type=content_type)
    response["Cache-Control"] = "public, max-age=31536000, immutable"
    response["X-Content-Type-Options"] = "nosniff"
    return response


def _admin_module_data(module):
    return {
        "id": module.pk,
        "title": module.title,
        "description": module.description,
        "learning_objectives": module.learning_objectives,
        "thumbnail_url": module.thumbnail_url,
        "position": module.position,
        "lessons": [
            _admin_lesson_data(lesson)
            for lesson in module.lessons.select_related("mux_video", "mux_video__course").prefetch_related("documents").all()
        ],
    }


def order_data(order):
    payment = getattr(order, "payment", None)
    is_test = bool(order.is_test_purchase or order.status == Order.Status.TEST_SUCCESS or (payment and payment.provider == "test"))
    items = list(order.items.select_related("course").all())
    active_enrollments = set(
        Enrollment.objects.filter(
            student_id=order.student_id,
            course_id__in=[item.course_id for item in items],
            active=True,
        ).values_list("course_id", flat=True)
    ) if items else set()
    bundle_purchase = getattr(order, "bundle_purchase", None)
    bundle_payload = None
    if bundle_purchase is not None:
        bundle_payload = {
            "id": bundle_purchase.bundle_id,
            "name": bundle_purchase.bundle_name_snapshot,
            "slug": bundle_purchase.bundle_slug_snapshot,
            "original_total": money(bundle_purchase.original_total_snapshot),
            "bundle_price": money(bundle_purchase.bundle_price_snapshot),
            "included_courses": bundle_purchase.included_courses_snapshot or [],
        }
    elif order.bundle_id:
        bundle_payload = {
            "id": order.bundle_id,
            "name": order.bundle.name,
            "slug": order.bundle.slug,
        }
    return {
        "id": str(order.pk),
        "status": order.status,
        "is_test_purchase": is_test,
        "payment_mode": "TEST" if is_test else "LIVE",
        "order_type": "bundle" if (order.bundle_id or bundle_purchase) else "course",
        "bundle": bundle_payload,
        "enrollment_status": "Active" if (items and len(active_enrollments) == len(items)) else ("Partial" if active_enrollments else "Pending"),
        "currency": order.currency,
        "subtotal": money(order.subtotal),
        "discount_amount": money(order.discount_amount),
        "tax_rate": money(order.tax_rate),
        "tax_amount": money(order.tax_amount),
        "total_amount": money(order.total_amount),
        "coupon_code": order.coupon_code,
        "created_at": order.created_at.isoformat(),
        "paid_at": order.paid_at.isoformat() if order.paid_at else None,
        "payment": (
            {
                "provider": payment.provider,
                "provider_order_id": payment.provider_order_id,
                "status": payment.status,
            }
            if payment
            else None
        ),
        "items": [
            {
                "course_id": item.course_id,
                "slug": item.course.slug,
                "title": item.course_title,
                "image": item.course.cover_image_url,
                "unit_price": money(item.unit_price),
                "list_price": money(item.list_price),
                "currency": item.currency,
                "enrolled": item.course_id in active_enrollments,
            }
            for item in items
        ],
    }


def _decimal_setting(value, label):
    try:
        return Decimal(str(value))
    except (InvalidOperation, TypeError, ValueError) as exc:
        raise ValueError(f"{label} is not configured correctly.") from exc


def _coupon_discount(coupon, subtotal, student, now, courses=None, bundle=None):
    if getattr(coupon, "is_archived", False):
        raise ValueError("This coupon is no longer available.")
    if not coupon.is_active:
        raise ValueError("This coupon is not active.")
    if coupon.starts_at and coupon.starts_at > now:
        raise ValueError("This coupon is not active yet.")
    if coupon.expires_at and coupon.expires_at <= now:
        raise ValueError("This coupon has expired.")
    if coupon.currency != "INR":
        raise ValueError("This coupon is not valid for this currency.")
    if getattr(coupon, "min_order_amount", None) is not None and subtotal < coupon.min_order_amount:
        raise ValueError(f"Minimum order amount of ₹{coupon.min_order_amount} required for this coupon.")
    if getattr(coupon, "new_students_only", False) and student and student.is_authenticated:
        has_prior_orders = Order.objects.filter(
            student=student,
            status__in=(Order.Status.PAID, Order.Status.TEST_SUCCESS),
        ).exists()
        if has_prior_orders:
            raise ValueError("This coupon is exclusively reserved for first-time learners.")

    # Target restrictions
    if hasattr(coupon, "applicable_courses") and coupon.applicable_courses.exists():
        if not courses:
            raise ValueError("This coupon is only valid for specific courses.")
        allowed_course_ids = set(coupon.applicable_courses.values_list("id", flat=True))
        if not any(course.id in allowed_course_ids for course in courses):
            raise ValueError("This coupon is not applicable to any of the selected courses.")

    if hasattr(coupon, "applicable_bundles") and coupon.applicable_bundles.exists():
        if not bundle:
            raise ValueError("This coupon is only valid for specific course bundles.")
        allowed_bundle_ids = set(coupon.applicable_bundles.values_list("id", flat=True))
        if bundle.id not in allowed_bundle_ids:
            raise ValueError("This coupon is not applicable to this course bundle.")

    if hasattr(coupon, "applicable_categories") and coupon.applicable_categories.exists():
        allowed_cat_ids = set(coupon.applicable_categories.values_list("id", flat=True))
        courses_to_check = list(courses) if courses else []
        if bundle and hasattr(bundle, "bundle_courses"):
            courses_to_check.extend([bc.course for bc in bundle.bundle_courses.select_related("course").all()])
        matched = False
        for c in courses_to_check:
            # Check category matching (could be ForeignKey or string category)
            if hasattr(c, "category_id") and c.category_id in allowed_cat_ids:
                matched = True
                break
            if hasattr(c, "category") and hasattr(c.category, "id") and c.category.id in allowed_cat_ids:
                matched = True
                break
        if not matched:
            raise ValueError("This coupon is not applicable to courses in this category.")

    if coupon.max_uses is not None:
        used = Order.objects.filter(
            coupon=coupon,
            status__in=(Order.Status.PAID, Order.Status.TEST_SUCCESS, Order.Status.REFUNDED, Order.Status.PARTIALLY_REFUNDED),
        ).count()
        if used >= coupon.max_uses:
            raise ValueError("This coupon has reached its maximum usage limit.")
    if coupon.max_uses_per_user is not None and student and student.is_authenticated:
        used_by_student = Order.objects.filter(
            coupon=coupon,
            student=student,
            status__in=(Order.Status.PAID, Order.Status.TEST_SUCCESS, Order.Status.REFUNDED, Order.Status.PARTIALLY_REFUNDED),
        ).count()
        if used_by_student >= coupon.max_uses_per_user:
            raise ValueError("You have already used this coupon the maximum number of times.")

    if coupon.discount_type == Coupon.DiscountType.PERCENT:
        amount = (subtotal * coupon.discount_value / Decimal("100")).quantize(CENT, rounding=ROUND_HALF_UP)
    else:
        amount = coupon.discount_value

    if getattr(coupon, "max_discount_amount", None) is not None and amount > coupon.max_discount_amount:
        amount = coupon.max_discount_amount

    return min(amount, subtotal)


def _quote(courses, coupon, student):
    if not courses:
        raise ValueError("Add at least one course before checkout.")
    currencies = {course.currency for course in courses}
    if len(currencies) != 1:
        raise ValueError("Courses with different currencies cannot be checked out together.")
    currency = currencies.pop()
    if currency != "INR":
        raise ValueError("Only INR checkout is currently enabled.")
    prices = []
    now = timezone.now()
    for course in courses:
        price = course.current_price(now)
        if not course.published or not course.available or not course.purchase_eligible:
            raise ValueError(f"{course.title} is not currently available for purchase.")
        if price is None:
            raise ValueError(f"{course.title} does not have a published price yet.")
        prices.append((course, price))
    subtotal = sum((price for _, price in prices), Decimal("0.00")).quantize(CENT)
    discount = _coupon_discount(coupon, subtotal, student, now, courses=courses) if coupon else Decimal("0.00")
    try:
        tax_rate = _decimal_setting(settings.COMMERCE_TAX_RATE, "Tax rate")
    except ValueError as exc:
        raise ValueError("Checkout is temporarily unavailable.") from exc
    if tax_rate < 0 or tax_rate > 100:
        raise ValueError("Tax rate must be between 0 and 100.")
    tax = ((subtotal - discount) * tax_rate / Decimal("100")).quantize(CENT, rounding=ROUND_HALF_UP)
    return {
        "currency": currency,
        "prices": prices,
        "subtotal": subtotal,
        "discount": discount,
        "tax_rate": tax_rate,
        "tax": tax,
        "total": (subtotal - discount + tax).quantize(CENT),
    }


def _minor_units(amount):
    return int((amount * Decimal("100")).to_integral_exact())


def _checkout_courses(data):
    course_ids = data.get("course_ids")
    if (
        not isinstance(course_ids, list)
        or not 1 <= len(course_ids) <= 10
        or any(not isinstance(course_id, int) or isinstance(course_id, bool) for course_id in course_ids)
        or len(set(course_ids)) != len(course_ids)
    ):
        raise ValueError("Select valid courses for checkout.")
    courses = list(
        Course.objects.filter(pk__in=course_ids, published=True)
        .prefetch_related("modules__lessons")
    )
    if len(courses) != len(course_ids):
        raise ValueError("One or more selected courses are no longer available.")
    return courses


@require_POST
@authenticated_student
def checkout_quote(request):
    data = json_body(request)
    if data is None:
        return error("Invalid checkout request.")
    coupon_code = data.get("coupon_code", "")
    if not isinstance(coupon_code, str) or len(coupon_code) > 40:
        return error("Enter a valid coupon code.")
    try:
        courses = _checkout_courses(data)
        if Enrollment.objects.filter(student=request.user, course__in=courses, active=True).exists():
            raise ValueError("You already own one or more selected courses.")
        coupon = None
        if coupon_code.strip():
            coupon = Coupon.objects.filter(code=coupon_code.strip().upper()).first()
            if coupon is None:
                raise ValueError("This coupon code is invalid.")
        quote = _quote(courses, coupon, request.user)
    except ValueError as exc:
        return error(str(exc), 409)
    return JsonResponse(
        {
            "currency": quote["currency"],
            "test_mode": bool(getattr(settings, "PAYMENT_TEST_MODE", False)),
            "items": [
                {
                    "course_id": course.pk,
                    "slug": course.slug,
                    "title": course.title,
                    "image": course.cover_image_url,
                    "duration": course.duration,
                    "qualification": course.qualification,
                    "instructor_name": course.instructor_name,
                    "unit_price": money(price),
                    "list_price": money(course.list_price),
                    "currency": course.currency,
                }
                for course, price in quote["prices"]
            ],
            "subtotal": money(quote["subtotal"]),
            "discount_amount": money(quote["discount"]),
            "tax_rate": money(quote["tax_rate"]),
            "tax_amount": money(quote["tax"]),
            "total_amount": money(quote["total"]),
            "coupon_code": coupon.code if coupon else "",
        }
    )


def _confirm_paid(order_id, payment_id, provider_data):
    with transaction.atomic():
        order = Order.objects.select_for_update().get(pk=order_id)
        payment = Payment.objects.select_for_update().get(order=order)
        expected_amount = _minor_units(order.total_amount)
        if (
            provider_data.get("id") != payment_id
            or provider_data.get("order_id") != payment.provider_order_id
            or provider_data.get("amount") != expected_amount
            or provider_data.get("currency") != order.currency
            or provider_data.get("status") != "captured"
        ):
            raise ValueError("The payment could not be verified.")
        if order.status == Order.Status.REFUNDED:
            raise ValueError("This order has already been refunded.")
        if payment.provider_payment_id not in (None, payment_id):
            raise ValueError("A different payment is already recorded for this order.")
        payment.provider_payment_id = payment_id
        payment.status = Payment.Status.CAPTURED
        payment.failure_reason = ""
        payment.save(update_fields=("provider_payment_id", "status", "failure_reason", "updated_at"))
        if order.status != Order.Status.PAID and order.status != Order.Status.PARTIALLY_REFUNDED:
            order.status = Order.Status.PAID
            order.paid_at = timezone.now()
            order.save(update_fields=("status", "paid_at", "updated_at"))
            if order.coupon and order.discount_amount > 0:
                CouponRedemption.objects.get_or_create(
                    coupon=order.coupon,
                    order=order,
                    defaults={
                        "student": order.student,
                        "discount_amount": order.discount_amount,
                        "order_total": order.total_amount,
                    },
                )
        for item in order.items.select_related("course").all():
            Enrollment.objects.get_or_create(
                student=order.student,
                course=item.course,
                defaults={"order_item": item},
            )
        return order


@require_GET
def course_list(request):
    courses = Course.objects.filter(published=True).prefetch_related("modules__lessons")
    return JsonResponse({"results": [course_data(course) for course in courses]})


@require_GET
def course_detail(request, slug):
    course = Course.objects.filter(published=True).prefetch_related("modules__lessons").filter(slug=slug).first()
    if course is None:
        return error("Course not found.", 404)
    return JsonResponse({"course": course_data(course, detail=True)})


@require_GET
def course_pricing(request, slug):
    course = Course.objects.filter(published=True, slug=slug).first()
    if course is None:
        return error("Course not found.", 404)
    return JsonResponse({"course": {"id": course.pk, "slug": course.slug, **pricing_data(course)}})


@require_GET
def lesson_preview(request, slug, lesson_id):
    lesson = (
        Course.objects.filter(published=True, slug=slug, modules__lessons__pk=lesson_id)
        .values("modules__lessons__title", "modules__lessons__description",
                "modules__lessons__is_preview", "modules__lessons__published",
                "modules__lessons__preview_content", "modules__lessons__preview_resource_url")
        .first()
    )
    if lesson is None or not lesson["modules__lessons__is_preview"] or not lesson["modules__lessons__published"]:
        return error("Preview lesson not found.", 404)
    return JsonResponse(
        {
            "lesson": {
                "title": lesson["modules__lessons__title"],
                "description": lesson["modules__lessons__description"],
                "content": lesson["modules__lessons__preview_content"],
                "resource_url": lesson["modules__lessons__preview_resource_url"],
            }
        }
    )


@require_POST
@authenticated_student
def checkout(request):
    test_mode = bool(getattr(settings, "PAYMENT_TEST_MODE", False))
    if not test_mode and not payments.configured():
        return error("Online payments are not configured yet.", 503)
    data = json_body(request)
    if data is None or data.get("terms_accepted") is not True:
        return error("Accept the purchase terms before continuing.")
    course_ids = data.get("course_ids")
    if (
        not isinstance(course_ids, list)
        or not 1 <= len(course_ids) <= 10
        or any(not isinstance(course_id, int) or isinstance(course_id, bool) for course_id in course_ids)
        or len(set(course_ids)) != len(course_ids)
    ):
        return error("Select valid courses for checkout.")
    idempotency_key = request.headers.get("Idempotency-Key", "")
    try:
        checkout_key = uuid.UUID(idempotency_key) if idempotency_key else None
    except (ValueError, AttributeError):
        return error("Invalid checkout request.")
    coupon_code = data.get("coupon_code", "")
    if not isinstance(coupon_code, str) or len(coupon_code) > 40:
        return error("Enter a valid coupon code.")
    coupon_code = coupon_code.strip().upper()
    fingerprint = hashlib.sha256(
        json.dumps({"course_ids": sorted(course_ids), "coupon_code": coupon_code}, sort_keys=True).encode()
    ).hexdigest()

    try:
        with transaction.atomic():
            student = User.objects.select_for_update().get(pk=request.user.pk)
            existing = (
                Order.objects.filter(student=student, checkout_key=checkout_key)
                .prefetch_related("items__course")
                .first()
                if checkout_key
                else None
            )
            if existing:
                if existing.request_fingerprint != fingerprint:
                    return error("This checkout key was already used for a different cart.", 409)
                if existing.status == Order.Status.TEST_SUCCESS or existing.is_test_purchase:
                    return JsonResponse(
                        {
                            "test_mode": True,
                            "order": order_data(existing),
                            "detail": "Congratulations! Your course has been successfully enrolled.",
                        },
                        status=200,
                    )
                if hasattr(existing, "payment"):
                    return JsonResponse(
                        {
                            "test_mode": False,
                            "order": order_data(existing),
                            "gateway": {
                                "key_id": settings.RAZORPAY_KEY_ID,
                                "order_id": existing.payment.provider_order_id,
                                "amount": _minor_units(existing.total_amount),
                                "currency": existing.currency,
                            },
                        },
                        status=200,
                    )
                return error("This checkout is no longer available. Start checkout again.", 409)

            courses = list(
                Course.objects.select_for_update()
                .filter(pk__in=course_ids, published=True)
                .prefetch_related("modules__lessons")
            )
            if len(courses) != len(course_ids):
                raise ValueError("One or more selected courses are no longer available.")
            if Enrollment.objects.filter(student=student, course__in=courses, active=True).exists():
                raise ValueError("You already own one or more selected courses.")
            pending_items = OrderItem.objects.filter(
                order__student=student,
                order__status=Order.Status.PENDING,
                course__in=courses,
            ).exists()
            if pending_items:
                raise ValueError("A checkout for one of these courses is already pending.")

            coupon = None
            if coupon_code:
                coupon = Coupon.objects.select_for_update().filter(code=coupon_code).first()
                if coupon is None:
                    raise ValueError("This coupon code is invalid.")
            quote = _quote(courses, coupon, student)
            now = timezone.now()
            order = Order.objects.create(
                student=student,
                checkout_key=checkout_key,
                request_fingerprint=fingerprint,
                status=Order.Status.TEST_SUCCESS if test_mode else Order.Status.PENDING,
                is_test_purchase=test_mode,
                currency=quote["currency"],
                subtotal=quote["subtotal"],
                discount_amount=quote["discount"],
                tax_rate=quote["tax_rate"],
                tax_amount=quote["tax"],
                total_amount=quote["total"],
                coupon=coupon,
                coupon_code=coupon.code if coupon else "",
                terms_accepted_at=now,
                paid_at=now if test_mode else None,
            )
            created_items = []
            for course, price in quote["prices"]:
                item = OrderItem.objects.create(
                    order=order,
                    course=course,
                    course_title=course.title,
                    unit_price=price,
                    list_price=course.list_price,
                    currency=course.currency,
                )
                created_items.append(item)

            if test_mode:
                Payment.objects.create(
                    order=order,
                    provider="test",
                    provider_order_id=f"test_ord_{order.pk.hex[:16]}",
                    provider_payment_id=f"test_pay_{uuid.uuid4().hex[:16]}",
                    status=Payment.Status.TEST_SUCCESS,
                    amount=order.total_amount,
                    currency=order.currency,
                )
                for item in created_items:
                    Enrollment.objects.update_or_create(
                        student=student,
                        course=item.course,
                        defaults={"order_item": item, "active": True},
                    )
                if order.coupon and order.discount_amount > 0:
                    CouponRedemption.objects.get_or_create(
                        coupon=order.coupon,
                        order=order,
                        defaults={
                            "student": student,
                            "discount_amount": order.discount_amount,
                            "order_total": order.total_amount,
                        },
                    )
    except ValueError as exc:
        return error(str(exc), 409)
    except IntegrityError:
        if checkout_key:
            existing = Order.objects.filter(student=request.user, checkout_key=checkout_key).first()
            if existing and existing.request_fingerprint == fingerprint and hasattr(existing, "payment"):
                return JsonResponse({"order": order_data(existing)}, status=200)
        return error("This checkout could not be created. Please try again.", 409)

    if test_mode:
        return JsonResponse(
            {
                "test_mode": True,
                "order": order_data(order),
                "detail": "Congratulations! Your course has been successfully enrolled.",
            },
            status=201,
        )

    try:
        provider_order_id = payments.create_order(order)
    except payments.PaymentGatewayError as exc:
        Order.objects.filter(pk=order.pk, status=Order.Status.PENDING).update(status=Order.Status.FAILED)
        return error(str(exc), 502)
    Payment.objects.create(
        order=order,
        provider_order_id=provider_order_id,
        amount=order.total_amount,
        currency=order.currency,
    )
    return JsonResponse(
        {
            "test_mode": False,
            "order": order_data(order),
            "gateway": {
                "key_id": settings.RAZORPAY_KEY_ID,
                "order_id": provider_order_id,
                "amount": _minor_units(order.total_amount),
                "currency": order.currency,
            },
        },
        status=201,
    )


@require_POST
@authenticated_student
def verify_payment(request):
    data = json_body(request)
    if data is None:
        return error("Invalid payment response.")
    try:
        order_id = uuid.UUID(str(data.get("order_id", "")))
    except (ValueError, TypeError, AttributeError):
        return error("Invalid payment response.")
    provider_payment_id = data.get("payment_id")
    signature = data.get("signature")
    if not isinstance(provider_payment_id, str) or len(provider_payment_id) > 100:
        return error("Invalid payment response.")
    order = (
        Order.objects.filter(pk=order_id, student=request.user)
        .select_related("payment")
        .first()
    )
    if order is None or not hasattr(order, "payment"):
        return error("Order not found.", 404)
    payment = order.payment
    if not payments.verify_checkout_signature(payment.provider_order_id, provider_payment_id, signature):
        return error("The payment signature is invalid.", 400)
    try:
        provider_data = payments.fetch_payment(provider_payment_id)
        _confirm_paid(order.pk, provider_payment_id, provider_data)
    except payments.PaymentGatewayError as exc:
        return error(str(exc), 502)
    except (ValueError, Payment.DoesNotExist) as exc:
        return error(str(exc), 400)
    order.refresh_from_db()
    return JsonResponse({"order": order_data(order), "detail": "Payment verified and course access granted."})


@csrf_exempt
@require_POST
def payment_webhook(request):
    signature = request.headers.get("X-Razorpay-Signature", "")
    if not payments.verify_webhook_signature(request.body, signature):
        return error("Invalid webhook signature.", 400)
    try:
        event = json.loads(request.body or b"{}")
    except (json.JSONDecodeError, UnicodeDecodeError):
        return error("Invalid webhook event.", 400)
    if not isinstance(event, dict) or not isinstance(event.get("event"), str):
        return error("Invalid webhook event.", 400)
    event_id = request.headers.get("X-Razorpay-Event-Id") or hashlib.sha256(request.body).hexdigest()
    event_type = event["event"]
    entity = (
        event.get("payload", {})
        .get("payment", {})
        .get("entity", {})
    )
    refund_entity = event.get("payload", {}).get("refund", {}).get("entity", {})
    if not isinstance(entity, dict) or not isinstance(refund_entity, dict):
        return error("Invalid webhook event.", 400)
    try:
        with transaction.atomic():
            WebhookEvent.objects.create(event_id=event_id, event_type=event_type)
            if event_type in ("payment.captured", "payment.failed"):
                provider_order_id = entity.get("order_id")
                payment = Payment.objects.select_for_update().filter(provider_order_id=provider_order_id).first()
                if payment is None:
                    raise ValueError("Payment order not found.")
                if event_type == "payment.captured":
                    _confirm_paid(payment.order_id, entity.get("id"), entity)
                elif payment.order.status != Order.Status.PAID:
                    payment.status = Payment.Status.FAILED
                    payment.failure_reason = str(entity.get("error_description", ""))[:500]
                    payment.save(update_fields=("status", "failure_reason", "updated_at"))
                    payment.order.status = Order.Status.FAILED
                    payment.order.save(update_fields=("status", "updated_at"))
            elif event_type in ("refund.processed", "refund.failed"):
                refund = Refund.objects.select_for_update().filter(
                    provider_refund_id=refund_entity.get("id")
                ).first()
                if refund is not None:
                    refund.status = (
                        Refund.Status.PROCESSED
                        if event_type == "refund.processed"
                        else Refund.Status.FAILED
                    )
                    refund.processed_at = timezone.now() if event_type == "refund.processed" else None
                    refund.save(update_fields=("status", "processed_at"))
                    _refresh_refund_status(refund.order)
    except IntegrityError:
        return JsonResponse({"detail": "Webhook already processed."})
    except (ValueError, Payment.DoesNotExist) as exc:
        return error(str(exc), 400)
    return JsonResponse({"detail": "Webhook processed."})


def _refresh_refund_status(order):
    refunded = order.refunds.filter(status=Refund.Status.PROCESSED).aggregate(total=Sum("amount"))["total"] or Decimal("0.00")
    if refunded >= order.total_amount:
        order.status = Order.Status.REFUNDED
        # Revoke only enrollments granted by this order (preserves pre-existing individual course ownership)
        Enrollment.objects.filter(order_item__order=order).update(active=False)
    elif refunded > 0:
        order.status = Order.Status.PARTIALLY_REFUNDED
    order.save(update_fields=("status", "updated_at"))


@require_GET
@authenticated_student
def order_list(request):
    orders = Order.objects.filter(student=request.user).prefetch_related("items__course").select_related("payment")
    return JsonResponse({"results": [order_data(order) for order in orders]})


@require_GET
@authenticated_student
def order_detail(request, order_id):
    order = Order.objects.filter(
        pk=order_id,
        student=request.user,
    ).prefetch_related("items__course").select_related("payment").first()
    if order is None:
        return error("Order not found.", 404)
    return JsonResponse({"order": order_data(order)})


@require_POST
@authenticated_student
def cancel_order(request, order_id):
    with transaction.atomic():
        order = Order.objects.select_for_update().filter(
            pk=order_id,
            student=request.user,
        ).first()
        if order is None:
            return error("Order not found.", 404)
        if order.status != Order.Status.PENDING:
            return error("Only pending orders can be cancelled.", 409)
        order.status = Order.Status.CANCELLED
        order.save(update_fields=("status", "updated_at"))
    return JsonResponse({"detail": "Order cancelled."})


@require_GET
@authenticated_student
def my_courses(request):
    enrollments = (
        Enrollment.objects.filter(student=request.user, active=True)
        .select_related("course", "order_item__order__bundle_purchase")
        .prefetch_related(
            "course__modules__lessons__mux_video",
            "course__modules__lessons__documents",
            "course__documents",
            "lesson_progress",
        )
    )
    results = []
    for enrollment in enrollments:
        course = enrollment.course
        progress_by_lesson = {
            item.lesson_id: item for item in enrollment.lesson_progress.all()
        }
        total_lessons = 0
        completed_lessons = 0
        total_watch_time = 0
        modules_data = []
        for module in course.modules.all():
            published_lessons = [
                lesson for lesson in module.lessons.all() if lesson.published
            ]
            lesson_items = []
            for lesson in published_lessons:
                total_lessons += 1
                prog = progress_by_lesson.get(lesson.pk)
                if prog and prog.completed:
                    completed_lessons += 1
                if prog:
                    total_watch_time += prog.total_watch_time
                item = lesson_data(lesson)
                if lesson.mux_video_id and lesson.mux_video:
                    item["video_status"] = lesson.mux_video.status
                    item["video_ready"] = lesson.mux_video.is_ready
                    item["video_duration_seconds"] = (
                        float(lesson.mux_video.duration_seconds)
                        if lesson.mux_video.duration_seconds is not None
                        else None
                    )
                    item["video_aspect_ratio"] = lesson.mux_video.aspect_ratio
                    if not item["duration"] and lesson.mux_video.duration_seconds is not None:
                        item["duration"] = format_duration_seconds(lesson.mux_video.duration_seconds)
                else:
                    item["video_status"] = "ready" if lesson.protected_resource_url and lesson.lesson_type == "video" else None
                    item["video_ready"] = bool(lesson.protected_resource_url and lesson.lesson_type == "video")
                    item["video_duration_seconds"] = None
                    item["video_aspect_ratio"] = ""
                item["documents"] = [
                    document_data(doc)
                    for doc in lesson.documents.all()
                    if doc.status == CourseResourceDocument.Status.UPLOADED
                ]
                item["progress"] = progress_data(prog)
                lesson_items.append(item)
            modules_data.append(
                {
                    "id": module.pk,
                    "title": module.title,
                    "description": module.description,
                    "lessons": lesson_items,
                }
            )
        course_progress_pct = round((completed_lessons / total_lessons) * 100) if total_lessons > 0 else 0
        serialized = course_data(course, detail=True)
        order_item = getattr(enrollment, "order_item", None)
        bundle_purchase = getattr(order_item.order, "bundle_purchase", None) if order_item and order_item.order_id else None
        serialized.update(
            {
                "enrollment_id": enrollment.pk,
                "enrolled_at": enrollment.enrolled_at.isoformat(),
                "bundle_name": bundle_purchase.bundle_name_snapshot if bundle_purchase else None,
                "bundle_slug": bundle_purchase.bundle_slug_snapshot if bundle_purchase else None,
                "progress_percentage": course_progress_pct,
                "completed_lessons_count": completed_lessons,
                "total_lessons_count": total_lessons,
                "total_watch_time_seconds": total_watch_time,
                "course_documents": [
                    document_data(doc)
                    for doc in course.documents.all()
                    if doc.status == CourseResourceDocument.Status.UPLOADED
                ],
                "modules": modules_data,
            }
        )
        results.append(serialized)
    from .models import BundlePurchase
    purchased_bundles = [
        {
            "id": bp.bundle_id,
            "order_id": str(bp.order_id),
            "name": bp.bundle_name_snapshot,
            "slug": bp.bundle_slug_snapshot,
            "purchased_at": bp.created_at.isoformat(),
            "bundle_price": money(bp.bundle_price_snapshot),
            "original_total": money(bp.original_total_snapshot),
            "currency": bp.currency,
            "order_status": bp.order.status,
            "included_courses": bp.included_courses_snapshot or [],
        }
        for bp in BundlePurchase.objects.filter(
            student=request.user,
            order__status__in=(
                Order.Status.PAID,
                Order.Status.TEST_SUCCESS,
                Order.Status.PARTIALLY_REFUNDED,
            ),
        ).select_related("order")
    ]
    return JsonResponse({"results": results, "bundles": purchased_bundles})


@require_GET
@authenticated_student
def enrolled_lesson(request, enrollment_id, lesson_id):
    enrollment = Enrollment.objects.filter(
        pk=enrollment_id,
        student=request.user,
        active=True,
    ).select_related("course").first()
    if enrollment is None:
        return error("Course access not found.", 404)
    lesson = (
        CourseLesson.objects.filter(
            pk=lesson_id,
            module__course=enrollment.course,
            published=True,
        )
        .select_related("mux_video")
        .prefetch_related("documents")
        .first()
    )
    if lesson is None:
        return error("Lesson not found.", 404)
    prog = LessonProgress.objects.filter(student=request.user, lesson=lesson).first()
    mux_video = lesson.mux_video if lesson.mux_video_id else None
    has_mux = mux_video is not None
    mux_ready = bool(mux_video and mux_video.is_ready)
    return JsonResponse(
        {
            "lesson": {
                "id": lesson.pk,
                "title": lesson.title,
                "description": lesson.description,
                "content": lesson.preview_content,
                "type": lesson.lesson_type,
                "duration": lesson.duration or (format_duration_seconds(mux_video.duration_seconds) if mux_video else ""),
                "download_allowed": lesson.download_allowed,
                "completion_rule": lesson.completion_rule,
                "resource_url": lesson.protected_resource_url,
                "available": mux_ready or bool(lesson.protected_resource_url),
                "has_mux_video": has_mux,
                "video_status": mux_video.status if mux_video else ("ready" if lesson.protected_resource_url else None),
                "video_ready": mux_ready,
                "video_duration_seconds": float(mux_video.duration_seconds) if mux_video and mux_video.duration_seconds is not None else None,
                "video_aspect_ratio": mux_video.aspect_ratio if mux_video else "",
                "documents": [
                    document_data(doc)
                    for doc in lesson.documents.all()
                    if doc.status == CourseResourceDocument.Status.UPLOADED
                ],
                "progress": progress_data(prog),
            }
        }
    )


def _parse_decimal(value, label, *, optional=False):
    if optional and value in (None, ""):
        return None
    if not isinstance(value, (str, int, Decimal)) or isinstance(value, bool):
        raise ValueError(f"Enter a valid {label}.")
    try:
        number = Decimal(str(value))
    except InvalidOperation as exc:
        raise ValueError(f"Enter a valid {label}.") from exc
    if not number.is_finite() or number < 0:
        raise ValueError(f"Enter a valid {label}.")
    return number.quantize(CENT)


ADMIN_COURSE_FIELDS = {
    "slug", "title", "category", "qualification", "description", "overview",
    "cover_image_url", "duration", "difficulty", "prerequisites",
    "learning_outcomes", "skills", "benefits", "certificate_information",
    "editor_data",
    "instructor_name", "instructor_bio", "instructor_image_url", "published", "featured",
    "available", "purchase_eligible", "currency", "promotion_starts_at",
    "promotion_ends_at",
}


def _apply_course_fields(course, data):
    from .models import Category
    allowed = ADMIN_COURSE_FIELDS | {"selling_price", "list_price", "promotional_price"}
    if "category_id" in data and data["category_id"] not in (None, ""):
        cat = Category.objects.filter(pk=data["category_id"]).first()
        if cat is None:
            return error("Selected category was not found.")
        if not cat.is_active and course.category_ref_id != cat.pk:
            return error("Inactive categories cannot be assigned to courses.")
        course.category_ref = cat
        course.category = cat.name
    for key, value in data.items():
        if key not in allowed:
            continue
        if key in {"selling_price", "list_price", "promotional_price"}:
            setattr(course, key, _parse_decimal(value, key.replace("_", " "), optional=True))
        elif key in {"published", "featured", "available", "purchase_eligible"}:
            if not isinstance(value, bool):
                raise ValueError(f"{key.replace('_', ' ').capitalize()} must be true or false.")
            setattr(course, key, value)
        elif key in {"learning_outcomes", "skills", "benefits"}:
            if not isinstance(value, list) or any(not isinstance(item, str) for item in value):
                raise ValueError(f"{key.replace('_', ' ').capitalize()} must be a list of text.")
            setattr(course, key, value)
        elif key == "editor_data":
            if not isinstance(value, dict):
                raise ValueError("Course editor data must be an object.")
            try:
                encoded = json.dumps(value, allow_nan=False)
            except (TypeError, ValueError) as exc:
                raise ValueError("Course editor data must contain valid JSON values.") from exc
            if len(encoded) > 65536:
                raise ValueError("Course editor data must be smaller than 64 KB.")
            setattr(course, key, value)
        elif key in {"promotion_starts_at", "promotion_ends_at"}:
            if value in (None, ""):
                setattr(course, key, None)
            elif isinstance(value, str):
                from django.utils.dateparse import parse_datetime

                parsed = parse_datetime(value)
                if parsed is None:
                    raise ValueError(f"Enter a valid {key.replace('_', ' ')}.")
                setattr(course, key, parsed)
            else:
                raise ValueError(f"Enter a valid {key.replace('_', ' ')}.")
        elif not isinstance(value, str):
            raise ValueError(f"{key.replace('_', ' ').capitalize()} must be text.")
        else:
            setattr(course, key, value)
    course.currency = course.currency.strip().upper()
    if len(course.currency) != 3 or not re.fullmatch(r"[A-Z]{3}", course.currency):
        raise ValueError("Currency must be a three-letter ISO code.")
    try:
        course.full_clean()
    except ValidationError as exc:
        return JsonResponse({"detail": "Course validation failed.", "errors": exc.message_dict}, status=400)
    return None


@require_GET
@super_admin
def admin_course_list(request):
    courses = Course.objects.all().prefetch_related("modules__lessons")
    return JsonResponse({"results": [admin_course_data(course) for course in courses]})


@require_POST
@super_admin
def admin_course_list_post(request):
    data = json_body(request)
    if data is None:
        return error("Invalid course details.")
    course = Course()
    try:
        validation_error = _apply_course_fields(course, data)
    except ValueError as exc:
        return error(str(exc))
    if validation_error:
        return validation_error
    course.save()
    return JsonResponse({"course": admin_course_data(course)}, status=201)


@require_POST
@super_admin
def admin_course_detail(request, course_id):
    data = json_body(request)
    if data is None:
        return error("Invalid course details.")
    course = Course.objects.filter(pk=course_id).first()
    if course is None:
        return error("Course not found.", 404)
    try:
        validation_error = _apply_course_fields(course, data)
    except ValueError as exc:
        return error(str(exc))
    if validation_error:
        return validation_error
    course.save()
    return JsonResponse({"course": admin_course_data(course)})


@require_POST
@super_admin
def admin_course_modules(request, course_id):
    course = Course.objects.filter(pk=course_id).first()
    if course is None:
        return error("Course not found.", 404)
    data = json_body(request)
    title = data.get("title") if data else None
    description = data.get("description", "") if data else ""
    learning_objectives = data.get("learning_objectives", []) if data else []
    thumbnail_url = data.get("thumbnail_url", "") if data else ""
    if not isinstance(title, str) or not title.strip() or len(title) > 200:
        return error("Enter a valid module title.")
    if not isinstance(description, str) or not isinstance(thumbnail_url, str):
        return error("Enter valid module details.")
    if not isinstance(learning_objectives, list) or any(not isinstance(item, str) for item in learning_objectives):
        return error("Module learning objectives must be a list of text.")
    position = (course.modules.order_by("-position").values_list("position", flat=True).first() or 0) + 1
    module = CourseModule(
        course=course,
        title=title.strip(),
        description=description,
        learning_objectives=learning_objectives,
        thumbnail_url=thumbnail_url,
        position=position,
    )
    try:
        module.full_clean()
        module.save()
    except ValidationError as exc:
        return JsonResponse({"detail": "Module validation failed.", "errors": exc.message_dict}, status=400)
    return JsonResponse({"module": _admin_module_data(module)}, status=201)


@require_POST
@super_admin
def admin_module_detail(request, module_id):
    module = CourseModule.objects.filter(pk=module_id).first()
    if module is None:
        return error("Module not found.", 404)
    data = json_body(request)
    if data is None:
        return error("Invalid module details.")
    if data.get("delete") is True:
        module.delete()
        return JsonResponse({"deleted": True})
    for key in ("title", "description", "thumbnail_url"):
        if key in data:
            if not isinstance(data[key], str):
                return error(f"{key.capitalize()} must be text.")
            setattr(module, key, data[key].strip() if key == "title" else data[key])
    if "learning_objectives" in data:
        if not isinstance(data["learning_objectives"], list) or any(not isinstance(item, str) for item in data["learning_objectives"]):
            return error("Module learning objectives must be a list of text.")
        module.learning_objectives = data["learning_objectives"]
    try:
        module.full_clean()
        module.save()
    except ValidationError as exc:
        return JsonResponse({"detail": "Module validation failed.", "errors": exc.message_dict}, status=400)
    return JsonResponse({"module": _admin_module_data(module)})


@require_POST
@super_admin
def admin_course_module_order(request, course_id):
    course = Course.objects.filter(pk=course_id).first()
    if course is None:
        return error("Course not found.", 404)
    data = json_body(request)
    module_ids = data.get("module_ids") if data else None
    modules = list(course.modules.order_by("position", "id"))
    if (
        not isinstance(module_ids, list)
        or any(not isinstance(module_id, int) or isinstance(module_id, bool) for module_id in module_ids)
        or len(module_ids) != len(set(module_ids))
        or set(module_ids) != {module.pk for module in modules}
    ):
        return error("Provide each course module exactly once in the requested order.")
    offset = max((module.position for module in modules), default=0) + len(modules) + 1
    with transaction.atomic():
        for index, module_id in enumerate(module_ids):
            CourseModule.objects.filter(pk=module_id, course=course).update(position=offset + index)
        for position, module_id in enumerate(module_ids, start=1):
            CourseModule.objects.filter(pk=module_id, course=course).update(position=position)
    ordered = course.modules.order_by("position", "id")
    return JsonResponse({"modules": [_admin_module_data(module) for module in ordered]})


@require_POST
@super_admin
def admin_module_lessons(request, module_id):
    module = CourseModule.objects.filter(pk=module_id).first()
    if module is None:
        return error("Module not found.", 404)
    data = json_body(request)
    if data is None:
        return error("Invalid lesson details.")
    title = data.get("title")
    lesson_type = data.get("type", CourseLesson.LessonType.VIDEO)
    description = data.get("description", "")
    duration = data.get("duration", "")
    is_preview = data.get("is_preview", False)
    is_required = data.get("is_required", True)
    download_allowed = data.get("download_allowed", False)
    completion_rule = data.get("completion_rule", CourseLesson.CompletionRule.MARK_COMPLETE)
    published = data.get("published", False)
    if not isinstance(title, str) or not title.strip() or len(title) > 200:
        return error("Enter a valid lesson title.")
    if lesson_type not in CourseLesson.LessonType.values:
        return error("Choose a valid lesson type.")
    if not isinstance(description, str) or not isinstance(duration, str):
        return error("Enter valid lesson details.")
    if not all(isinstance(value, bool) for value in (is_preview, is_required, download_allowed, published)):
        return error("Lesson preview, requirement, download, and publication settings must be true or false.")
    if completion_rule not in CourseLesson.CompletionRule.values:
        return error("Choose a valid lesson completion rule.")
    position = (module.lessons.order_by("-position").values_list("position", flat=True).first() or 0) + 1
    lesson = CourseLesson(
        module=module,
        title=title.strip(),
        description=description,
        lesson_type=lesson_type,
        duration=duration,
        position=position,
        is_preview=is_preview,
        is_required=is_required,
        download_allowed=download_allowed,
        completion_rule=completion_rule,
        published=published,
        preview_content=data.get("preview_content", ""),
        preview_resource_url=data.get("preview_resource_url", ""),
        protected_resource_url=data.get("protected_resource_url", ""),
    )
    if not isinstance(lesson.preview_content, str):
        return error("Preview content must be text.")
    if not isinstance(lesson.preview_resource_url, str) or not isinstance(lesson.protected_resource_url, str):
        return error("Lesson resource URLs must be text.")
    mux_video_id = data.get("mux_video_id")
    if mux_video_id not in (None, ""):
        try:
            mux_asset = MuxVideoAsset.objects.filter(pk=uuid.UUID(str(mux_video_id))).first()
        except (ValueError, TypeError):
            mux_asset = None
        if mux_asset is None:
            return error("Selected Mux video asset was not found.", 404)
        lesson.mux_video = mux_asset
        if not lesson.mux_video.course_id:
            lesson.mux_video.course = module.course
            lesson.mux_video.save(update_fields=("course", "updated_at"))
    try:
        lesson.full_clean()
        lesson.save()
    except ValidationError as exc:
        return JsonResponse({"detail": "Lesson validation failed.", "errors": exc.message_dict}, status=400)
    document_ids = data.get("document_ids")
    if isinstance(document_ids, list):
        valid_uuids = []
        for raw_doc_id in document_ids:
            try:
                valid_uuids.append(uuid.UUID(str(raw_doc_id)))
            except (ValueError, TypeError):
                pass
        if valid_uuids:
            CourseResourceDocument.objects.filter(pk__in=valid_uuids).update(
                lesson=lesson, course=module.course
            )
    if lesson.mux_video_id:
        log_video_audit(
            request.user,
            "lesson.mux_video.attached",
            mux_video=lesson.mux_video,
            lesson=lesson,
            details={"module_id": module.pk, "course_id": module.course_id},
        )
    return JsonResponse({"lesson": _admin_lesson_data(lesson)}, status=201)


@require_POST
@super_admin
def admin_module_lesson_order(request, module_id):
    module = CourseModule.objects.filter(pk=module_id).first()
    if module is None:
        return error("Module not found.", 404)
    data = json_body(request)
    lesson_ids = data.get("lesson_ids") if data else None
    lessons = list(module.lessons.order_by("position", "id"))
    if (
        not isinstance(lesson_ids, list)
        or any(not isinstance(lesson_id, int) or isinstance(lesson_id, bool) for lesson_id in lesson_ids)
        or len(lesson_ids) != len(set(lesson_ids))
        or set(lesson_ids) != {lesson.pk for lesson in lessons}
    ):
        return error("Provide each module lesson exactly once in the requested order.")
    offset = max((lesson.position for lesson in lessons), default=0) + len(lessons) + 1
    with transaction.atomic():
        for index, lesson_id in enumerate(lesson_ids):
            CourseLesson.objects.filter(pk=lesson_id, module=module).update(position=offset + index)
        for position, lesson_id in enumerate(lesson_ids, start=1):
            CourseLesson.objects.filter(pk=lesson_id, module=module).update(position=position)
    return JsonResponse({"lessons": _admin_module_data(module)["lessons"]})


@require_POST
@super_admin
def admin_lesson_detail(request, lesson_id):
    lesson = CourseLesson.objects.filter(pk=lesson_id).select_related("module", "module__course", "mux_video").first()
    if lesson is None:
        return error("Lesson not found.", 404)
    data = json_body(request)
    if data is None:
        return error("Invalid lesson details.")
    if data.get("delete") is True:
        log_video_audit(
            request.user,
            "lesson.deleted",
            mux_video=lesson.mux_video if lesson.mux_video_id else None,
            details={"lesson_id": lesson.pk, "title": lesson.title},
        )
        lesson.delete()
        return JsonResponse({"deleted": True})
    for key, field in (
        ("title", "title"),
        ("description", "description"),
        ("type", "lesson_type"),
        ("duration", "duration"),
        ("preview_content", "preview_content"),
        ("preview_resource_url", "preview_resource_url"),
        ("protected_resource_url", "protected_resource_url"),
        ("completion_rule", "completion_rule"),
    ):
        if key in data:
            value = data[key]
            if not isinstance(value, str):
                return error(f"{key.replace('_', ' ').capitalize()} must be text.")
            if key == "type":
                if value not in CourseLesson.LessonType.values:
                    return error("Choose a valid lesson type.")
            if key == "completion_rule" and value not in CourseLesson.CompletionRule.values:
                return error("Choose a valid lesson completion rule.")
            setattr(lesson, field, value)
    for key in ("is_preview", "is_required", "download_allowed", "published"):
        if key in data:
            if not isinstance(data[key], bool):
                return error(f"{key.replace('_', ' ').capitalize()} must be true or false.")
            setattr(lesson, key, data[key])
    if "mux_video_id" in data:
        raw_vid = data.get("mux_video_id")
        if raw_vid in (None, ""):
            if lesson.mux_video_id:
                log_video_audit(
                    request.user,
                    "lesson.mux_video.detached",
                    mux_video=lesson.mux_video,
                    lesson=lesson,
                )
            lesson.mux_video = None
        else:
            try:
                mux_asset = MuxVideoAsset.objects.filter(pk=uuid.UUID(str(raw_vid))).first()
            except (ValueError, TypeError):
                mux_asset = None
            if mux_asset is None:
                return error("Selected Mux video asset was not found.", 404)
            lesson.mux_video = mux_asset
            if not mux_asset.course_id:
                mux_asset.course = lesson.module.course
                mux_asset.save(update_fields=("course", "updated_at"))
            log_video_audit(
                request.user,
                "lesson.mux_video.attached",
                mux_video=mux_asset,
                lesson=lesson,
            )
    try:
        lesson.full_clean()
        lesson.save()
    except ValidationError as exc:
        return JsonResponse({"detail": "Lesson validation failed.", "errors": exc.message_dict}, status=400)
    lesson.refresh_from_db()
    return JsonResponse({"lesson": _admin_lesson_data(lesson)})


@require_http_methods(["GET", "POST"])
@super_admin
def admin_coupon_list(request):
    if request.method == "POST":
        return admin_coupon_list_post(request)
    return JsonResponse(
        {
            "results": [
                {
                    "id": coupon.pk,
                    "code": coupon.code,
                    "discount_type": coupon.discount_type,
                    "discount_value": money(coupon.discount_value),
                    "currency": coupon.currency,
                    "starts_at": coupon.starts_at.isoformat() if coupon.starts_at else None,
                    "expires_at": coupon.expires_at.isoformat() if coupon.expires_at else None,
                    "max_uses": coupon.max_uses,
                    "max_uses_per_user": coupon.max_uses_per_user,
                    "is_active": coupon.is_active,
                }
                for coupon in Coupon.objects.all()
            ]
        }
    )


@require_POST
@super_admin
def admin_coupon_list_post(request):
    data = json_body(request)
    if data is None:
        return error("Invalid coupon details.")
    code = data.get("code")
    discount_type = data.get("discount_type")
    active = data.get("is_active", True)
    if not isinstance(code, str) or not code.strip() or len(code) > 40:
        return error("Enter a valid coupon code.")
    if discount_type not in Coupon.DiscountType.values or not isinstance(active, bool):
        return error("Choose a valid coupon type and status.")
    try:
        value = _parse_decimal(data.get("discount_value"), "discount value")
        coupon = Coupon(
            code=code.strip().upper(),
            discount_type=discount_type,
            discount_value=value,
            currency=str(data.get("currency", "INR")).upper(),
            is_active=active,
        )
        for field in ("starts_at", "expires_at"):
            raw = data.get(field)
            if raw:
                from django.utils.dateparse import parse_datetime

                parsed = parse_datetime(raw) if isinstance(raw, str) else None
                if parsed is None:
                    raise ValueError(f"Enter a valid {field.replace('_', ' ')}.")
                setattr(coupon, field, parsed)
        for field in ("max_uses", "max_uses_per_user"):
            value = data.get(field)
            if value not in (None, ""):
                if not isinstance(value, int) or isinstance(value, bool) or value < 1:
                    raise ValueError(f"Enter a valid {field.replace('_', ' ')}.")
                setattr(coupon, field, value)
        coupon.full_clean()
        coupon.save()
    except ValueError as exc:
        return error(str(exc))
    except ValidationError as exc:
        return JsonResponse({"detail": "Coupon validation failed.", "errors": exc.message_dict}, status=400)
    except IntegrityError:
        return error("A coupon with this code already exists.", 409)
    return JsonResponse({"detail": "Coupon created.", "id": coupon.pk}, status=201)


@require_GET
@super_admin
def admin_order_list(request):
    orders = Order.objects.select_related("student", "payment").prefetch_related("items__course", "refunds")
    results = []
    real_revenue = Decimal("0.00")
    real_orders_count = 0
    test_orders_count = 0
    for order in orders:
        data = order_data(order)
        refunded = (
            order.refunds.filter(status=Refund.Status.PROCESSED).aggregate(total=Sum("amount"))["total"]
            or Decimal("0.00")
        )
        data.update(
            {
                "student": {"email": order.student.email, "full_name": order.student.full_name},
                "refunded_amount": money(refunded),
            }
        )
        if data["is_test_purchase"]:
            test_orders_count += 1
        elif order.status in (Order.Status.PAID, Order.Status.PARTIALLY_REFUNDED):
            real_orders_count += 1
            real_revenue += max(Decimal("0.00"), order.total_amount - refunded)
        results.append(data)
    return JsonResponse(
        {
            "results": results,
            "summary": {
                "real_revenue_total": money(real_revenue),
                "real_orders_count": real_orders_count,
                "test_orders_count": test_orders_count,
                "test_mode_enabled": bool(getattr(settings, "PAYMENT_TEST_MODE", False)),
            },
        }
    )


@require_POST
@super_admin
def admin_refund(request, order_id):
    data = json_body(request) or {}
    order = Order.objects.filter(pk=order_id).select_related("payment").first()
    if order is None:
        return error("Order not found.", 404)
    if order.is_test_purchase or order.status == Order.Status.TEST_SUCCESS:
        return error("Test purchases did not collect real payment and cannot be refunded.", 409)
    if order.status not in (Order.Status.PAID, Order.Status.PARTIALLY_REFUNDED):
        return error("Only paid orders can be refunded.", 409)
    payment = getattr(order, "payment", None)
    if payment is None or not payment.provider_payment_id:
        return error("The provider payment cannot be refunded.", 409)
    try:
        amount = _parse_decimal(data.get("amount"), "refund amount", optional=True)
        processed = order.refunds.filter(status=Refund.Status.PROCESSED).aggregate(total=Sum("amount"))["total"] or Decimal("0.00")
        pending = order.refunds.filter(status=Refund.Status.PENDING).aggregate(total=Sum("amount"))["total"] or Decimal("0.00")
        refundable = order.total_amount - processed - pending
        amount = amount if amount is not None else refundable
        if amount <= 0 or amount > refundable:
            raise ValueError("Refund amount exceeds the remaining refundable balance.")
        reason = data.get("reason", "")
        if not isinstance(reason, str) or len(reason) > 500:
            raise ValueError("Enter a valid refund reason.")
        result = payments.create_refund(payment, amount, reason)
    except ValueError as exc:
        return error(str(exc))
    except payments.PaymentGatewayError as exc:
        return error(str(exc), 502)
    refund_id = result.get("id")
    provider_status = result.get("status", "pending")
    status_map = {
        "pending": Refund.Status.PENDING,
        "processed": Refund.Status.PROCESSED,
        "failed": Refund.Status.FAILED,
    }
    if not isinstance(refund_id, str) or provider_status not in status_map:
        return error("The payment provider returned an invalid refund.", 502)
    with transaction.atomic():
        refund = Refund.objects.create(
            order=order,
            provider_refund_id=refund_id,
            amount=amount,
            reason=reason,
            status=status_map[provider_status],
            processed_at=timezone.now() if provider_status == "processed" else None,
        )
        if refund.status == Refund.Status.PROCESSED:
            _refresh_refund_status(order)
    return JsonResponse({"refund_id": refund.provider_refund_id, "status": refund.status}, status=201)


@require_GET
@super_admin
def admin_enrollment_list(request):
    enrollments = Enrollment.objects.select_related("student", "course").order_by("-enrolled_at")
    return JsonResponse(
        {
            "results": [
                {
                    "id": enrollment.pk,
                    "student_email": enrollment.student.email,
                    "student_name": enrollment.student.full_name,
                    "course_id": enrollment.course_id,
                    "course_title": enrollment.course.title,
                    "active": enrollment.active,
                    "enrolled_at": enrollment.enrolled_at.isoformat(),
                }
                for enrollment in enrollments
            ]
        }
    )


# =============================================================================
# Mux Video Direct Upload, Asset Management, Webhooks & Signed Playback
# =============================================================================


def _admin_video_row(video):
    data = mux_video_data(video, admin=True)
    lessons = [
        {
            "id": lesson.pk,
            "title": lesson.title,
            "published": lesson.published,
            "module_id": lesson.module_id,
            "module_title": lesson.module.title,
            "course_id": lesson.module.course_id,
            "course_title": lesson.module.course.title,
            "course_published": lesson.module.course.published,
        }
        for lesson in video.lessons.select_related("module", "module__course").all()
    ]
    data["lessons"] = lessons
    data["in_published_course"] = any(item["course_published"] for item in lessons)
    return data


@require_GET
@super_admin
def admin_mux_video_list(request):
    query = (request.GET.get("q") or "").strip()
    course_id = (request.GET.get("course_id") or "").strip()
    status_filter = (request.GET.get("status") or "").strip()

    videos = MuxVideoAsset.objects.select_related("course").prefetch_related(
        "lessons__module__course"
    )
    if course_id.isdigit():
        videos = videos.filter(
            Q(course_id=int(course_id)) | Q(lessons__module__course_id=int(course_id))
        ).distinct()
    if status_filter and status_filter in MuxVideoAsset.Status.values:
        videos = videos.filter(status=status_filter)
    if query:
        videos = videos.filter(
            Q(filename__icontains=query)
            | Q(asset_id__icontains=query)
            | Q(upload_id__icontains=query)
            | Q(course__title__icontains=query)
            | Q(lessons__title__icontains=query)
            | Q(lessons__module__course__title__icontains=query)
        ).distinct()

    missing_lessons_qs = (
        CourseLesson.objects.filter(
            lesson_type=CourseLesson.LessonType.VIDEO,
            mux_video__isnull=True,
        )
        .select_related("module", "module__course")
        .order_by("module__course__title", "module__position", "position")
    )
    if course_id.isdigit():
        missing_lessons_qs = missing_lessons_qs.filter(module__course_id=int(course_id))
    if query:
        missing_lessons_qs = missing_lessons_qs.filter(
            Q(title__icontains=query) | Q(module__course__title__icontains=query)
        )

    lessons_without_videos = [
        {
            "lesson_id": lesson.pk,
            "lesson_title": lesson.title,
            "lesson_published": lesson.published,
            "module_id": lesson.module_id,
            "module_title": lesson.module.title,
            "course_id": lesson.module.course_id,
            "course_title": lesson.module.course.title,
            "course_published": lesson.module.course.published,
            "has_legacy_url": bool(lesson.protected_resource_url),
        }
        for lesson in missing_lessons_qs[:200]
    ]

    return JsonResponse(
        {
            "results": [_admin_video_row(video) for video in videos[:200]],
            "lessons_without_videos": lessons_without_videos,
            "mux_configured": mux.configured(),
            "signing_configured": mux.signing_configured(),
            "max_upload_size_bytes": settings.MUX_MAX_UPLOAD_SIZE_BYTES,
        }
    )


@require_POST
@super_admin
@rate_limited_api(limit=30, period=300)
def admin_mux_create_upload(request):
    data = json_body(request)
    if data is None:
        return error("Invalid upload request.")

    filename = str(data.get("filename") or "").strip()
    content_type = str(data.get("content_type") or "").strip()
    file_size = data.get("file_size")
    course_id = data.get("course_id")
    lesson_id = data.get("lesson_id")
    force = bool(data.get("force", False))

    try:
        mux.validate_video_upload_metadata(filename, content_type, file_size)
    except ValueError as exc:
        return error(str(exc), 400)

    course = None
    if course_id not in (None, ""):
        if not isinstance(course_id, int) or isinstance(course_id, bool):
            return error("Provide a valid course ID.")
        course = Course.objects.filter(pk=course_id).first()
        if course is None:
            return error("Course not found.", 404)

    lesson = None
    if lesson_id not in (None, ""):
        if not isinstance(lesson_id, int) or isinstance(lesson_id, bool):
            return error("Provide a valid lesson ID.")
        lesson = CourseLesson.objects.filter(pk=lesson_id).select_related("module", "module__course", "mux_video").first()
        if lesson is None:
            return error("Lesson not found.", 404)
        if course is None:
            course = lesson.module.course

    # Duplicate upload protection within the last 15 minutes
    if not force:
        recent_cutoff = timezone.now() - timezone.timedelta(minutes=15)
        dup_filter = MuxVideoAsset.objects.filter(
            filename=filename,
            file_size=file_size,
            status__in=(
                MuxVideoAsset.Status.WAITING_FOR_UPLOAD,
                MuxVideoAsset.Status.UPLOADING,
                MuxVideoAsset.Status.PROCESSING,
            ),
            created_at__gte=recent_cutoff,
        )
        if lesson is not None:
            dup_filter = dup_filter.filter(lessons=lesson)
        elif course is not None:
            dup_filter = dup_filter.filter(course=course)
        if dup_filter.exists():
            return error(
                "An upload for this video is already in progress. Wait for it to finish or cancel/replace it.",
                409,
            )

    video = MuxVideoAsset(
        course=course,
        uploaded_by=request.user,
        filename=filename[:255],
        file_size=file_size,
        content_type=content_type[:100],
        status=MuxVideoAsset.Status.WAITING_FOR_UPLOAD,
        playback_policy="signed",
    )
    passthrough = f"mux_video:{video.pk}"
    if lesson is not None:
        passthrough = f"{passthrough};lesson:{lesson.pk}"
    video.passthrough = passthrough

    request_origin = request.headers.get("Origin") or settings.MUX_CORS_ORIGIN or settings.PUBLIC_SITE_ORIGIN
    try:
        upload_info = mux.create_direct_upload(cors_origin=request_origin, passthrough=passthrough)
    except mux.MuxError as exc:
        return error(str(exc), exc.status_code)

    with transaction.atomic():
        video.upload_id = upload_info["upload_id"]
        video.save()
        if lesson is not None:
            previous_video = lesson.mux_video if lesson.mux_video_id else None
            lesson.mux_video = video
            lesson.save(update_fields=("mux_video",))
            log_video_audit(
                request.user,
                "mux.upload.created_for_lesson",
                mux_video=video,
                lesson=lesson,
                details={
                    "filename": filename,
                    "file_size": file_size,
                    "replaced_video_id": str(previous_video.pk) if previous_video else None,
                },
            )
        else:
            log_video_audit(
                request.user,
                "mux.upload.created",
                mux_video=video,
                details={"filename": filename, "file_size": file_size},
            )

    return JsonResponse(
        {
            "video": _admin_video_row(video),
            "upload_url": upload_info["upload_url"],
            "upload_id": upload_info["upload_id"],
        },
        status=201,
    )


def _apply_mux_asset_metadata(video: MuxVideoAsset, meta: dict) -> None:
    if meta.get("asset_id") and not video.asset_id:
        video.asset_id = meta["asset_id"]
    if meta.get("playback_id"):
        video.playback_id = meta["playback_id"]
    if meta.get("duration_seconds") is not None:
        video.duration_seconds = Decimal(str(meta["duration_seconds"])).quantize(CENT)
    if meta.get("aspect_ratio"):
        video.aspect_ratio = meta["aspect_ratio"]
    if meta.get("max_width") is not None:
        video.max_width = meta["max_width"]
    if meta.get("max_height") is not None:
        video.max_height = meta["max_height"]
    if meta.get("error_message"):
        video.error_message = meta["error_message"]


@require_http_methods(["GET", "POST"])
@super_admin
def admin_mux_video_detail(request, video_id):
    video = (
        MuxVideoAsset.objects.filter(pk=video_id)
        .select_related("course")
        .prefetch_related("lessons__module__course")
        .first()
    )
    if video is None:
        return error("Video asset not found.", 404)

    if request.method == "GET":
        return JsonResponse({"video": _admin_video_row(video)})

    data = json_body(request)
    if data is None:
        return error("Invalid video request.")
    action = str(data.get("action") or "").strip().lower()

    if action == "uploading":
        if video.status == MuxVideoAsset.Status.WAITING_FOR_UPLOAD:
            video.status = MuxVideoAsset.Status.UPLOADING
            video.save(update_fields=("status", "updated_at"))
        return JsonResponse({"video": _admin_video_row(video)})

    if action == "upload_completed":
        # Do NOT mark the video as ready immediately after browser upload finishes.
        # Transition to PROCESSING and wait for the verified Mux webhook.
        if video.status in (MuxVideoAsset.Status.WAITING_FOR_UPLOAD, MuxVideoAsset.Status.UPLOADING):
            video.status = MuxVideoAsset.Status.PROCESSING
            video.error_message = ""
            video.save(update_fields=("status", "error_message", "updated_at"))
            log_video_audit(request.user, "mux.upload.completed_browser", mux_video=video)
        return JsonResponse({"video": _admin_video_row(video)})

    if action == "upload_failed":
        reason = str(data.get("error_message") or "Browser upload was interrupted or failed.")[:500]
        if video.status != MuxVideoAsset.Status.READY:
            video.status = MuxVideoAsset.Status.ERRORED
            video.error_message = reason
            video.save(update_fields=("status", "error_message", "updated_at"))
            log_video_audit(request.user, "mux.upload.failed_browser", mux_video=video, details={"reason": reason})
        return JsonResponse({"video": _admin_video_row(video)})

    if action == "cancel":
        if video.status in (MuxVideoAsset.Status.WAITING_FOR_UPLOAD, MuxVideoAsset.Status.UPLOADING):
            if video.upload_id and mux.configured():
                try:
                    mux.cancel_direct_upload(video.upload_id)
                except mux.MuxError:
                    pass
            video.status = MuxVideoAsset.Status.CANCELLED
            video.save(update_fields=("status", "updated_at"))
            log_video_audit(request.user, "mux.upload.cancelled", mux_video=video)
        return JsonResponse({"video": _admin_video_row(video)})

    if action == "attach":
        lesson_id = data.get("lesson_id")
        if not isinstance(lesson_id, int) or isinstance(lesson_id, bool):
            return error("Provide a valid lesson ID to attach the video.")
        lesson = CourseLesson.objects.filter(pk=lesson_id).select_related("module", "module__course").first()
        if lesson is None:
            return error("Lesson not found.", 404)
        lesson.mux_video = video
        if not lesson.duration and video.duration_seconds is not None:
            lesson.duration = format_duration_seconds(video.duration_seconds)
        lesson.save(update_fields=("mux_video", "duration"))
        if not video.course_id:
            video.course = lesson.module.course
            video.save(update_fields=("course", "updated_at"))
        log_video_audit(request.user, "mux.video.attached", mux_video=video, lesson=lesson)
        return JsonResponse({"video": _admin_video_row(video), "lesson": _admin_lesson_data(lesson)})

    if action == "detach":
        lesson_id = data.get("lesson_id")
        lessons_qs = video.lessons.all()
        if isinstance(lesson_id, int) and not isinstance(lesson_id, bool):
            lessons_qs = lessons_qs.filter(pk=lesson_id)
        for lesson in lessons_qs:
            lesson.mux_video = None
            lesson.save(update_fields=("mux_video",))
            log_video_audit(request.user, "mux.video.detached", mux_video=video, lesson=lesson)
        return JsonResponse({"video": _admin_video_row(video)})

    if action == "retry_sync":
        try:
            if video.upload_id and not video.asset_id:
                upload_data = mux.get_direct_upload(video.upload_id)
                if upload_data.get("asset_id"):
                    video.asset_id = str(upload_data["asset_id"])
                    video.status = MuxVideoAsset.Status.PROCESSING
                elif upload_data.get("status") == "errored":
                    video.status = MuxVideoAsset.Status.ERRORED
                    err = upload_data.get("error", {})
                    if isinstance(err, dict) and err.get("message"):
                        video.error_message = str(err["message"])[:500]
            if video.asset_id:
                asset_data = mux.get_asset(video.asset_id)
                meta = mux.extract_asset_metadata(asset_data)
                _apply_mux_asset_metadata(video, meta)
                if meta["status"] == "ready":
                    if not video.playback_id:
                        video.playback_id = mux.create_signed_playback_id(video.asset_id)
                    video.status = MuxVideoAsset.Status.READY
                    video.ready_at = video.ready_at or timezone.now()
                    video.error_message = ""
                elif meta["status"] == "errored":
                    video.status = MuxVideoAsset.Status.ERRORED
                else:
                    video.status = MuxVideoAsset.Status.PROCESSING
            video.save()
            log_video_audit(request.user, "mux.video.synced", mux_video=video)
        except mux.MuxError as exc:
            return error(str(exc), exc.status_code)
        return JsonResponse({"video": _admin_video_row(video)})

    if action == "preview_token":
        if not video.is_ready:
            return error("Video is not ready for playback yet.", 409)
        try:
            bundle = mux.create_playback_bundle(
                video.playback_id,
                thumbnail_time=float(video.thumbnail_time) if video.thumbnail_time is not None else None,
            )
        except mux.MuxError as exc:
            return error(str(exc), exc.status_code)
        log_video_audit(request.user, "mux.video.admin_preview", mux_video=video)
        return JsonResponse({"playback": bundle, "video": _admin_video_row(video)})

    if action == "delete":
        referenced_lessons = list(video.lessons.select_related("module", "module__course").all())
        published_lessons = [
            item for item in referenced_lessons if item.module.course.published
        ]
        if published_lessons:
            titles = ", ".join(f"{item.module.course.title} ({item.title})" for item in published_lessons)
            return error(
                f"Cannot delete this video because it is used by a published course: {titles}. Replace or detach it first.",
                409,
            )
        if referenced_lessons and not data.get("confirm"):
            titles = ", ".join(f"{item.module.course.title} ({item.title})" for item in referenced_lessons)
            return error(
                f"This video is attached to draft lesson(s): {titles}. Confirm deletion to detach and delete it.",
                409,
            )
        if video.asset_id and mux.configured():
            try:
                mux.delete_asset(video.asset_id)
            except mux.MuxError as exc:
                if exc.status_code != 404:
                    return error(str(exc), exc.status_code)
        log_video_audit(
            request.user,
            "mux.video.deleted",
            details={
                "video_id": str(video.pk),
                "asset_id": video.asset_id,
                "filename": video.filename,
            },
        )
        video.delete()
        return JsonResponse({"deleted": True})

    return error("Unsupported video action.", 400)


def _resolve_mux_video_from_webhook(event_type: str, data: dict) -> MuxVideoAsset | None:
    asset_id = ""
    upload_id = ""
    passthrough = str(data.get("passthrough") or "")

    if event_type.startswith("video.upload."):
        upload_id = str(data.get("id") or "")
        asset_id = str(data.get("asset_id") or "")
        new_settings = data.get("new_asset_settings")
        if not passthrough and isinstance(new_settings, dict):
            passthrough = str(new_settings.get("passthrough") or "")
    else:
        asset_id = str(data.get("id") or "")
        upload_id = str(data.get("upload_id") or "")

    if asset_id:
        existing = MuxVideoAsset.objects.select_for_update().filter(asset_id=asset_id).first()
        if existing:
            return existing
    if upload_id:
        existing = MuxVideoAsset.objects.select_for_update().filter(upload_id=upload_id).first()
        if existing:
            return existing
    if passthrough.startswith("mux_video:"):
        raw_id = passthrough.split(";")[0].partition(":")[2].strip()
        try:
            existing = MuxVideoAsset.objects.select_for_update().filter(pk=uuid.UUID(raw_id)).first()
            if existing:
                return existing
        except (ValueError, TypeError):
            pass
    return None


@csrf_exempt
@require_POST
def mux_webhook(request):
    signature = request.headers.get("Mux-Signature", "")
    if not mux.verify_webhook_signature(request.body, signature):
        return error("Invalid Mux webhook signature.", 400)

    try:
        event = json.loads(request.body or b"{}")
    except (json.JSONDecodeError, UnicodeDecodeError):
        return error("Invalid Mux webhook payload.", 400)

    if not isinstance(event, dict) or not isinstance(event.get("type"), str):
        return error("Invalid Mux webhook event.", 400)

    event_type = event["type"].strip()
    raw_event_id = str(event.get("id") or "").strip()
    event_id = f"mux:{raw_event_id}" if raw_event_id else f"mux:{hashlib.sha256(request.body).hexdigest()}"
    data = event.get("data")
    if not isinstance(data, dict):
        return error("Invalid Mux webhook data.", 400)

    try:
        with transaction.atomic():
            WebhookEvent.objects.create(event_id=event_id, event_type=event_type)
            video = _resolve_mux_video_from_webhook(event_type, data)
            if video is None:
                logger.info("Mux webhook %s did not match a local MuxVideoAsset.", event_type)
                return JsonResponse({"detail": "Webhook acknowledged."})

            if event_type == "video.upload.asset_created":
                asset_id = str(data.get("asset_id") or "").strip()
                if asset_id and not video.asset_id:
                    video.asset_id = asset_id
                if video.status != MuxVideoAsset.Status.READY:
                    video.status = MuxVideoAsset.Status.PROCESSING
                video.save()

            elif event_type == "video.upload.cancelled":
                if video.status != MuxVideoAsset.Status.READY:
                    video.status = MuxVideoAsset.Status.CANCELLED
                    video.save(update_fields=("status", "updated_at"))

            elif event_type == "video.upload.errored":
                err = data.get("error")
                msg = ""
                if isinstance(err, dict):
                    msg = str(err.get("message") or "")
                elif isinstance(err, str):
                    msg = err
                video.status = MuxVideoAsset.Status.ERRORED
                video.error_message = (msg or "Mux direct upload failed.")[:1000]
                video.save(update_fields=("status", "error_message", "updated_at"))

            elif event_type in ("video.asset.created", "video.asset.updated"):
                meta = mux.extract_asset_metadata(data)
                _apply_mux_asset_metadata(video, meta)
                if meta["status"] == "ready" and video.playback_id:
                    video.status = MuxVideoAsset.Status.READY
                    video.ready_at = video.ready_at or timezone.now()
                    video.error_message = ""
                elif video.status != MuxVideoAsset.Status.READY:
                    video.status = MuxVideoAsset.Status.PROCESSING
                video.save()

            elif event_type == "video.asset.ready":
                meta = mux.extract_asset_metadata(data)
                _apply_mux_asset_metadata(video, meta)
                if not video.playback_id and video.asset_id and mux.configured():
                    try:
                        video.playback_id = mux.create_signed_playback_id(video.asset_id)
                    except mux.MuxError:
                        logger.exception("Failed to create signed playback ID for asset %s.", video.asset_id)
                if video.playback_id:
                    video.status = MuxVideoAsset.Status.READY
                    video.ready_at = timezone.now()
                    video.error_message = ""
                else:
                    video.status = MuxVideoAsset.Status.PROCESSING
                video.save()
                if video.duration_seconds is not None:
                    formatted = format_duration_seconds(video.duration_seconds)
                    if formatted:
                        video.lessons.filter(duration="").update(duration=formatted)

            elif event_type == "video.asset.errored":
                meta = mux.extract_asset_metadata(data)
                _apply_mux_asset_metadata(video, meta)
                video.status = MuxVideoAsset.Status.ERRORED
                if not video.error_message:
                    video.error_message = "Mux reported an error while encoding this video."
                video.save()

            elif event_type == "video.asset.deleted":
                video.status = MuxVideoAsset.Status.CANCELLED
                video.save(update_fields=("status", "updated_at"))

    except IntegrityError:
        return JsonResponse({"detail": "Webhook already processed."})

    return JsonResponse({"detail": "Webhook processed."})


@require_http_methods(["GET", "POST"])
@authenticated_student
@rate_limited_api(limit=300, period=300)
def lesson_playback_token(request, enrollment_id, lesson_id):
    enrollment = (
        Enrollment.objects.filter(
            pk=enrollment_id,
            student=request.user,
            active=True,
        )
        .select_related("course")
        .first()
    )
    if enrollment is None:
        return error("You do not have active access to this course.", 403)

    lesson = (
        CourseLesson.objects.filter(
            pk=lesson_id,
            module__course=enrollment.course,
            published=True,
        )
        .select_related("mux_video")
        .first()
    )
    if lesson is None:
        return error("Lesson not found.", 404)

    video = lesson.mux_video if lesson.mux_video_id else None
    if video is None:
        return error("No Mux video is configured for this lesson.", 404)

    if video.status in (
        MuxVideoAsset.Status.WAITING_FOR_UPLOAD,
        MuxVideoAsset.Status.UPLOADING,
        MuxVideoAsset.Status.PROCESSING,
    ):
        return JsonResponse(
            {
                "detail": "This video is currently processing and cannot be played yet.",
                "video_status": video.status,
            },
            status=409,
        )

    if video.status == MuxVideoAsset.Status.ERRORED:
        return JsonResponse(
            {
                "detail": "This video encountered a processing error and is temporarily unavailable.",
                "video_status": video.status,
            },
            status=409,
        )

    if not video.is_ready:
        return JsonResponse(
            {
                "detail": "This video is not ready for playback.",
                "video_status": video.status,
            },
            status=409,
        )

    client_ip = (
        request.META.get("HTTP_X_FORWARDED_FOR", "").split(",")[0].strip()
        or request.META.get("REMOTE_ADDR", "127.0.0.1")
    )
    watermark_nonce = hashlib.sha256(
        f"{request.user.pk}:{enrollment.pk}:{timezone.now().timestamp()}".encode("utf-8")
    ).hexdigest()[:16]
    student_name = (
        getattr(request.user, "full_name", None)
        or (request.user.get_full_name().strip() if hasattr(request.user, "get_full_name") else "")
        or request.user.email
    )
    watermark = {
        "student_id": request.user.pk,
        "student_name": student_name,
        "student_email": request.user.email,
        "client_ip": client_ip,
        "session_nonce": watermark_nonce,
        "issued_at": timezone.now().isoformat(),
        "drm_protected": True,
    }

    try:
        bundle = mux.create_playback_bundle(
            video.playback_id,
            thumbnail_time=float(video.thumbnail_time) if video.thumbnail_time is not None else None,
            extra_claims={
                "uid": request.user.pk,
                "sid": watermark_nonce,
                "drm": True,
            },
        )
    except mux.MuxError as exc:
        return error(str(exc), exc.status_code)

    progress = LessonProgress.objects.filter(student=request.user, lesson=lesson).first()
    return JsonResponse(
        {
            "lesson_id": lesson.pk,
            "enrollment_id": enrollment.pk,
            "video": mux_video_data(video, admin=False),
            "playback": bundle,
            "progress": progress_data(progress),
            "watermark": watermark,
            "security": {
                "screen_capture_protection": True,
                "dynamic_watermark": True,
                "watermark_interval_seconds": 12,
                "drm_supported_schemes": ["widevine", "fairplay", "playready"],
                "download_allowed": bool(lesson.download_allowed),
            },
        }
    )


@require_http_methods(["GET", "POST"])
@authenticated_student
@rate_limited_api(limit=120, period=300)
def lesson_progress_view(request, enrollment_id, lesson_id):
    enrollment = (
        Enrollment.objects.filter(
            pk=enrollment_id,
            student=request.user,
            active=True,
        )
        .select_related("course")
        .first()
    )
    if enrollment is None:
        return error("Course access not found.", 404)

    lesson = (
        CourseLesson.objects.filter(
            pk=lesson_id,
            module__course=enrollment.course,
            published=True,
        )
        .select_related("mux_video")
        .first()
    )
    if lesson is None:
        return error("Lesson not found.", 404)

    if request.method == "GET":
        progress = LessonProgress.objects.filter(student=request.user, lesson=lesson).first()
        return JsonResponse({"progress": progress_data(progress)})

    data = json_body(request)
    if data is None:
        return error("Invalid progress update.")

    raw_position = data.get("position_seconds", data.get("last_watched_position", 0))
    raw_watch_delta = data.get("watch_time_delta", 0)
    raw_duration = data.get("duration_seconds")
    mark_completed = data.get("completed")

    try:
        position = Decimal(str(raw_position or 0)).quantize(CENT)
        if not position.is_finite() or position < 0:
            raise ValueError
    except (InvalidOperation, ValueError, TypeError):
        return error("Provide a valid playback position.")

    try:
        watch_delta = int(round(float(raw_watch_delta or 0)))
    except (ValueError, TypeError):
        return error("Provide a valid watch time delta.")
    if watch_delta < 0 or watch_delta > 120:
        return error("Watch time update exceeds the allowed interval.")

    known_duration = None
    if lesson.mux_video_id and lesson.mux_video and lesson.mux_video.duration_seconds:
        known_duration = Decimal(str(lesson.mux_video.duration_seconds)).quantize(CENT)
    elif raw_duration not in (None, ""):
        try:
            candidate_duration = Decimal(str(raw_duration)).quantize(CENT)
            if candidate_duration.is_finite() and candidate_duration > 0:
                known_duration = candidate_duration
        except (InvalidOperation, ValueError, TypeError):
            pass

    if known_duration is not None and known_duration > 0 and position > known_duration:
        position = known_duration

    now = timezone.now()
    with transaction.atomic():
        progress, created = LessonProgress.objects.select_for_update().get_or_create(
            student=request.user,
            lesson=lesson,
            defaults={"enrollment": enrollment},
        )
        if progress.enrollment_id != enrollment.pk:
            progress.enrollment = enrollment
        was_completed_before = progress.completed if not created else False

        # Cap watch_delta against actual wall-clock elapsed seconds * 2.2x max playback speed
        if not created and progress.last_watched_at and watch_delta > 0:
            elapsed_wall = max(1, int((now - progress.last_watched_at).total_seconds() * 2.2) + 3)
            watch_delta = min(watch_delta, elapsed_wall, 60)
        else:
            watch_delta = min(watch_delta, 30)

        progress.last_watched_position = position
        progress.total_watch_time = progress.total_watch_time + max(0, watch_delta)

        if known_duration is not None and known_duration > 0:
            pct = int(
                min(
                    Decimal("100"),
                    (position * Decimal("100") / known_duration).quantize(Decimal("1"), rounding=ROUND_HALF_UP),
                )
            )
            progress.completion_percentage = max(progress.completion_percentage, pct)
            if progress.completion_percentage >= 90 or (known_duration - position) <= Decimal("5.00"):
                progress.completed = True
                progress.completion_percentage = 100
                if not progress.completed_at:
                    progress.completed_at = now

        if mark_completed is True and not progress.completed:
            requires_video_watch = (
                lesson.lesson_type == CourseLesson.LessonType.VIDEO
                and (lesson.mux_video_id is not None or lesson.completion_rule == CourseLesson.CompletionRule.WATCH)
            )
            if requires_video_watch and known_duration and known_duration > 0:
                if progress.completion_percentage < 85 and (known_duration - position) > Decimal("10.00"):
                    return error(
                        "Watch at least 85% of the video before marking this lesson complete.",
                        409,
                    )
            progress.completed = True
            progress.completion_percentage = 100
            progress.completed_at = progress.completed_at or now

        newly_completed = progress.completed and not was_completed_before
        progress.save()

        if watch_delta > 0 or newly_completed:
            today_date = achievements.student_local_date(request.user)
            daily_act, _ = StudentDailyActivity.objects.select_for_update().get_or_create(
                student=request.user,
                date=today_date,
            )
            if watch_delta > 0:
                daily_act.watch_time_seconds += watch_delta
            if newly_completed:
                daily_act.lessons_completed += 1
            daily_act.save()

    newly_earned_achievements = achievements.evaluate_student_achievements(request.user)
    cert = certificates.issue_certificate_for_enrollment(enrollment)

    total_lessons = CourseLesson.objects.filter(
        module__course=enrollment.course, published=True
    ).count()
    completed_lessons = LessonProgress.objects.filter(
        student=request.user,
        lesson__module__course=enrollment.course,
        lesson__published=True,
        completed=True,
    ).count()
    course_progress_pct = round((completed_lessons / total_lessons) * 100) if total_lessons > 0 else 0
    total_course_watch_time = (
        LessonProgress.objects.filter(
            student=request.user,
            lesson__module__course=enrollment.course,
        ).aggregate(total=Sum("total_watch_time"))["total"]
        or 0
    )

    return JsonResponse(
        {
            "progress": progress_data(progress),
            "course_progress": {
                "enrollment_id": enrollment.pk,
                "course_id": enrollment.course_id,
                "progress_percentage": course_progress_pct,
                "completed_lessons_count": completed_lessons,
                "total_lessons_count": total_lessons,
                "total_watch_time_seconds": total_course_watch_time,
            },
            "newly_earned_achievements": newly_earned_achievements,
            "certificate": (
                {
                    "id": str(cert.pk),
                    "certificate_number": cert.certificate_number,
                    "status": cert.status,
                }
                if cert
                else None
            ),
        }
    )


def sync_and_calculate_student_activity(student):
    today = achievements.student_local_date(student)

    existing_activities = list(StudentDailyActivity.objects.filter(student=student))
    if not existing_activities:
        progress_items = LessonProgress.objects.filter(student=student)
        aggregated_by_date = {}
        for p in progress_items:
            p_date = p.last_watched_at or p.completed_at or p.created_at
            if p_date:
                d = achievements.student_local_date(student, p_date)
                if d not in aggregated_by_date:
                    aggregated_by_date[d] = {"watch": 0, "completed": 0}
                aggregated_by_date[d]["watch"] += p.total_watch_time or 0
                if p.completed:
                    aggregated_by_date[d]["completed"] += 1
        for d, vals in aggregated_by_date.items():
            StudentDailyActivity.objects.get_or_create(
                student=student,
                date=d,
                defaults={
                    "watch_time_seconds": vals["watch"],
                    "lessons_completed": vals["completed"],
                },
            )
        existing_activities = list(StudentDailyActivity.objects.filter(student=student))

    act_map = {act.date: act for act in existing_activities}

    today_act = act_map.get(today)
    today_watch_seconds = today_act.watch_time_seconds if today_act else 0
    today_lessons_done = today_act.lessons_completed if today_act else 0
    today_minutes = round(today_watch_seconds / 60)

    active_dates = {
        act.date
        for act in existing_activities
        if act.watch_time_seconds >= 30 or act.lessons_completed > 0
    }

    yesterday = today - timedelta(days=1)
    current_streak = 0
    streak_cursor = None
    if today in active_dates:
        streak_cursor = today
    elif yesterday in active_dates:
        streak_cursor = yesterday

    if streak_cursor:
        while streak_cursor in active_dates:
            current_streak += 1
            streak_cursor -= timedelta(days=1)

    longest_streak = 0
    if active_dates:
        sorted_dates = sorted(active_dates)
        temp_streak = 1
        max_s = 1
        for idx in range(1, len(sorted_dates)):
            if sorted_dates[idx] == sorted_dates[idx - 1] + timedelta(days=1):
                temp_streak += 1
                if temp_streak > max_s:
                    max_s = temp_streak
            else:
                temp_streak = 1
        longest_streak = max(max_s, current_streak)
    else:
        longest_streak = current_streak

    start_of_week = today - timedelta(days=today.weekday())
    day_labels = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
    weekly_activity = []
    weekly_total_seconds = 0
    for i in range(7):
        day_date = start_of_week + timedelta(days=i)
        act = act_map.get(day_date)
        secs = act.watch_time_seconds if act else 0
        done = act.lessons_completed if act else 0
        weekly_total_seconds += secs
        mins = round(secs / 60)
        hours = round(secs / 3600, 1)
        is_active = day_date in active_dates
        weekly_activity.append(
            {
                "day": day_labels[i],
                "date": day_date.isoformat(),
                "minutes": mins,
                "hours": hours,
                "lessons_completed": done,
                "active": is_active,
                "is_today": (day_date == today),
                "is_future": (day_date > today),
            }
        )

    start_heatmap = today - timedelta(days=153)
    heatmap_cells = []
    active_days_22w = 0
    for day_offset in range(154):
        cell_date = start_heatmap + timedelta(days=day_offset)
        act = act_map.get(cell_date)
        secs = act.watch_time_seconds if act else 0
        done = act.lessons_completed if act else 0
        mins = round(secs / 60)
        level = 0
        if done > 0 or mins >= 60:
            level = 4
        elif mins >= 30:
            level = 3
        elif mins >= 15:
            level = 2
        elif mins >= 1 or secs >= 30:
            level = 1
        if level > 0:
            active_days_22w += 1
        heatmap_cells.append(
            {
                "index": day_offset,
                "date": cell_date.isoformat(),
                "minutes": mins,
                "lessons": done,
                "level": level,
            }
        )

    total_enrolled = Enrollment.objects.filter(student=student, active=True).count()
    active_enrollments = Enrollment.objects.filter(student=student, active=True).select_related("course")

    total_lessons = 0
    completed_lessons = 0
    completed_courses = 0

    for enr in active_enrollments:
        published_lessons = CourseLesson.objects.filter(module__course=enr.course, published=True)
        c_total = published_lessons.count()
        c_done = LessonProgress.objects.filter(
            student=student,
            lesson__in=published_lessons,
            completed=True,
        ).count()
        total_lessons += c_total
        completed_lessons += c_done
        if c_total > 0 and c_done >= c_total:
            completed_courses += 1

    overall_progress = round((completed_lessons / total_lessons) * 100) if total_lessons > 0 else 0

    milestones_definitions = [
        {
            "id": 1,
            "tier": 1,
            "title": "First Step",
            "badge": "Bronze Catalyst",
            "target_pct": 10,
            "min_lessons": 1,
            "description": "Completed your first lesson and unlocked your learning journey.",
        },
        {
            "id": 2,
            "tier": 2,
            "title": "Momentum Builder",
            "badge": "Silver Accelerator",
            "target_pct": 25,
            "min_lessons": max(1, round(total_lessons * 0.25)) if total_lessons else 2,
            "description": "Reached 25% curriculum completion across enrolled courses.",
        },
        {
            "id": 3,
            "tier": 3,
            "title": "Halfway Hero",
            "badge": "Gold Achiever",
            "target_pct": 50,
            "min_lessons": max(1, round(total_lessons * 0.50)) if total_lessons else 4,
            "description": "Surpassed 50% curriculum mastery. True dedication in motion.",
        },
        {
            "id": 4,
            "tier": 4,
            "title": "Mastery Within Reach",
            "badge": "Platinum Scholar",
            "target_pct": 75,
            "min_lessons": max(1, round(total_lessons * 0.75)) if total_lessons else 6,
            "description": "Over 75% completed. Final sprint to comprehensive mastery.",
        },
        {
            "id": 5,
            "tier": 5,
            "title": "Curriculum Master",
            "badge": "Diamond Graduate",
            "target_pct": 100,
            "min_lessons": total_lessons if total_lessons else 8,
            "description": "100% course curriculum mastered with verified completion.",
        },
    ]

    all_milestones = []
    current_milestone = None
    next_milestone = None

    for m in milestones_definitions:
        achieved = (completed_lessons >= m["min_lessons"]) or (overall_progress >= m["target_pct"])
        m_data = {
            **m,
            "achieved": achieved,
        }
        all_milestones.append(m_data)
        if achieved:
            current_milestone = m_data
        elif next_milestone is None:
            next_milestone = m_data

    lessons_to_next = 0
    if next_milestone:
        target_lessons = next_milestone["min_lessons"]
        lessons_to_next = max(1, target_lessons - completed_lessons)

    daily_goal_minutes = getattr(student, "daily_goal_minutes", 30) or 30
    goal_progress_pct = min(100, round((today_minutes / daily_goal_minutes) * 100))

    return {
        "streak": {
            "current_streak": current_streak,
            "longest_streak": longest_streak,
            "is_active_today": (today in active_dates),
            "today_minutes": today_minutes,
            "daily_goal_minutes": daily_goal_minutes,
            "goal_progress_pct": goal_progress_pct,
            "streak_alive": bool(streak_cursor is not None),
        },
        "weekly_activity": {
            "days": weekly_activity,
            "total_minutes": round(weekly_total_seconds / 60),
            "total_hours": round(weekly_total_seconds / 3600, 1),
            "active_days_this_week": sum(1 for d in weekly_activity if d["active"]),
        },
        "heatmap": {
            "cells": heatmap_cells,
            "active_days_count": active_days_22w,
            "total_cells": 154,
            "weeks_count": 22,
        },
        "milestones": {
            "overall_progress": overall_progress,
            "completed_lessons": completed_lessons,
            "total_lessons": total_lessons,
            "completed_courses": completed_courses,
            "total_enrolled": total_enrolled,
            "current_milestone": current_milestone,
            "next_milestone": next_milestone,
            "lessons_to_next": lessons_to_next,
            "all_milestones": all_milestones,
        },
    }


@require_http_methods(["GET"])
@authenticated_student
def student_activity_analytics(request):
    data = sync_and_calculate_student_activity(request.user)
    return JsonResponse(data)


@require_POST
@authenticated_student
def enroll_free_course(request, slug):
    course = Course.objects.filter(slug=slug, published=True, available=True).first()
    if course is None:
        return error("Course not found.", 404)
    is_free = (
        not course.purchase_eligible
        or str((course.editor_data or {}).get("fields", {}).get("Free or Paid", "")) == "Free"
    ) and course.current_price() is None
    if not is_free:
        return error("This course requires purchase at checkout.", 409)

    enrollment, _ = Enrollment.objects.update_or_create(
        student=request.user,
        course=course,
        defaults={"active": True},
    )
    return JsonResponse(
        {
            "enrollment_id": enrollment.pk,
            "course_slug": course.slug,
            "detail": "Enrolled in free course.",
        },
        status=201,
    )


# =============================================================================
# Private AWS S3 Learning Documents & PDF Resources
# =============================================================================


@require_POST
@super_admin
@rate_limited_api(limit=40, period=300)
def admin_s3_presign_upload(request):
    data = json_body(request)
    if data is None:
        return error("Invalid document upload request.")

    filename = str(data.get("filename") or "").strip()
    title = str(data.get("title") or filename).strip()[:200]
    content_type = str(data.get("content_type") or "application/pdf").strip()
    file_size = data.get("file_size")
    course_id = data.get("course_id")
    lesson_id = data.get("lesson_id")

    try:
        normalized_type = s3.validate_document_metadata(filename, content_type, file_size)
    except ValueError as exc:
        return error(str(exc), 400)

    course = None
    if course_id not in (None, ""):
        if not isinstance(course_id, int) or isinstance(course_id, bool):
            return error("Provide a valid course ID.")
        course = Course.objects.filter(pk=course_id).first()
        if course is None:
            return error("Course not found.", 404)

    lesson = None
    if lesson_id not in (None, ""):
        if not isinstance(lesson_id, int) or isinstance(lesson_id, bool):
            return error("Provide a valid lesson ID.")
        lesson = CourseLesson.objects.filter(pk=lesson_id).select_related("module", "module__course").first()
        if lesson is None:
            return error("Lesson not found.", 404)
        if course is None:
            course = lesson.module.course

    s3_key = s3.build_s3_key(
        course_id=course.pk if course else None,
        lesson_id=lesson.pk if lesson else None,
        filename=filename,
    )
    try:
        presigned = s3.create_presigned_upload_url(s3_key=s3_key, content_type=normalized_type)
    except s3.S3StorageError as exc:
        return error(str(exc), exc.status_code)

    doc = CourseResourceDocument.objects.create(
        course=course,
        lesson=lesson,
        uploaded_by=request.user,
        title=title or filename,
        filename=filename[:255],
        s3_key=s3_key,
        content_type=normalized_type,
        file_size=file_size,
        status=CourseResourceDocument.Status.PENDING,
    )
    log_video_audit(
        request.user,
        "s3.document.presigned_upload",
        lesson=lesson,
        details={"document_id": str(doc.pk), "filename": filename, "s3_key": s3_key},
    )
    return JsonResponse(
        {
            "document": document_data(doc),
            "upload_url": presigned["upload_url"],
            "content_type": presigned["content_type"],
            "expires_at": presigned["expires_at"],
        },
        status=201,
    )


@require_http_methods(["GET", "POST"])
@super_admin
def admin_s3_document_detail(request, document_id):
    doc = CourseResourceDocument.objects.filter(pk=document_id).select_related("course", "lesson").first()
    if doc is None:
        return error("Document not found.", 404)

    if request.method == "GET":
        return JsonResponse({"document": document_data(doc)})

    data = json_body(request)
    if data is None:
        return error("Invalid document request.")
    action = str(data.get("action") or "").strip().lower()

    if action == "confirm":
        if s3.configured():
            try:
                head = s3.verify_uploaded_object(doc.s3_key)
                if head.get("content_length"):
                    doc.file_size = head["content_length"]
            except s3.S3StorageError as exc:
                doc.status = CourseResourceDocument.Status.FAILED
                doc.save(update_fields=("status",))
                return error(str(exc), exc.status_code)
        doc.status = CourseResourceDocument.Status.UPLOADED
        doc.uploaded_at = timezone.now()
        lesson_id = data.get("lesson_id")
        if isinstance(lesson_id, int) and not isinstance(lesson_id, bool):
            lesson = CourseLesson.objects.filter(pk=lesson_id).select_related("module").first()
            if lesson:
                doc.lesson = lesson
                doc.course = lesson.module.course
        doc.save()
        log_video_audit(
            request.user,
            "s3.document.confirmed",
            lesson=doc.lesson,
            details={"document_id": str(doc.pk), "filename": doc.filename},
        )
        return JsonResponse({"document": document_data(doc)})

    if action == "attach":
        lesson_id = data.get("lesson_id")
        if not isinstance(lesson_id, int) or isinstance(lesson_id, bool):
            return error("Provide a valid lesson ID.")
        lesson = CourseLesson.objects.filter(pk=lesson_id).select_related("module").first()
        if lesson is None:
            return error("Lesson not found.", 404)
        doc.lesson = lesson
        doc.course = lesson.module.course
        doc.save(update_fields=("lesson", "course"))
        return JsonResponse({"document": document_data(doc)})

    if action == "delete":
        if s3.configured():
            try:
                s3.delete_object(doc.s3_key)
            except s3.S3StorageError as exc:
                return error(str(exc), exc.status_code)
        log_video_audit(
            request.user,
            "s3.document.deleted",
            details={"document_id": str(doc.pk), "filename": doc.filename},
        )
        doc.delete()
        return JsonResponse({"deleted": True})

    return error("Unsupported document action.", 400)


@require_GET
@super_admin
def admin_s3_document_access(request, document_id):
    doc = CourseResourceDocument.objects.filter(pk=document_id).first()
    if doc is None or doc.status != CourseResourceDocument.Status.UPLOADED:
        return error("Uploaded document not found.", 404)
    inline = request.GET.get("download") != "1"
    try:
        access = s3.create_presigned_download_url(
            s3_key=doc.s3_key,
            filename=doc.filename,
            content_type=doc.content_type,
            inline=inline,
        )
    except s3.S3StorageError as exc:
        return error(str(exc), exc.status_code)
    return JsonResponse({"document": document_data(doc), "access": access})


@require_GET
@authenticated_student
@rate_limited_api(limit=60, period=300)
def student_s3_document_access(request, enrollment_id, document_id):
    enrollment = (
        Enrollment.objects.filter(
            pk=enrollment_id,
            student=request.user,
            active=True,
        )
        .select_related("course")
        .first()
    )
    if enrollment is None:
        return error("You do not have active access to this course.", 403)

    doc = (
        CourseResourceDocument.objects.filter(
            pk=document_id,
            status=CourseResourceDocument.Status.UPLOADED,
        )
        .select_related("lesson", "lesson__module")
        .first()
    )
    if doc is None:
        return error("Learning resource not found.", 404)

    belongs_to_course = (
        doc.course_id == enrollment.course_id
        or (doc.lesson_id and doc.lesson.module.course_id == enrollment.course_id)
    )
    if not belongs_to_course:
        return error("Learning resource not found for this course.", 404)
    if doc.lesson_id and not doc.lesson.published:
        return error("This lesson resource is not published yet.", 404)

    wants_download = request.GET.get("download") == "1"
    if wants_download and doc.lesson_id and not doc.lesson.download_allowed:
        return error("Downloading is not enabled for this lesson resource.", 403)

    try:
        access = s3.create_presigned_download_url(
            s3_key=doc.s3_key,
            filename=doc.filename,
            content_type=doc.content_type,
            inline=not wants_download,
        )
    except s3.S3StorageError as exc:
        return error(str(exc), exc.status_code)

    client_ip = (
        request.META.get("HTTP_X_FORWARDED_FOR", "").split(",")[0].strip()
        or request.META.get("REMOTE_ADDR", "127.0.0.1")
    )
    watermark_nonce = hashlib.sha256(
        f"doc:{request.user.pk}:{doc.pk}:{timezone.now().timestamp()}".encode("utf-8")
    ).hexdigest()[:16]
    student_name = (
        getattr(request.user, "full_name", None)
        or (request.user.get_full_name().strip() if hasattr(request.user, "get_full_name") else "")
        or request.user.email
    )
    watermark = {
        "student_id": request.user.pk,
        "student_name": student_name,
        "student_email": request.user.email,
        "client_ip": client_ip,
        "session_nonce": watermark_nonce,
        "issued_at": timezone.now().isoformat(),
        "document_id": doc.pk,
    }

    response = JsonResponse({
        "document": document_data(doc),
        "access": access,
        "watermark": watermark,
        "security": {
            "download_allowed": bool(doc.lesson.download_allowed if doc.lesson_id else False),
            "screen_capture_protection": True,
            "watermark_required": True,
        },
    })
    response["Cache-Control"] = "no-store, private"
    response["X-Content-Type-Options"] = "nosniff"
    return response


# ---------------------------------------------------------------------------
# Achievements & Notifications (Student + Admin)
# ---------------------------------------------------------------------------


@require_GET
@authenticated_student
def student_achievements_list(request):
    payload = achievements.get_student_achievements_payload(request.user)
    return JsonResponse(payload)


@require_GET
@authenticated_student
def student_notifications_list(request):
    qs = StudentNotification.objects.filter(student=request.user)
    read_filter = (request.GET.get("filter") or "").strip().lower()
    if read_filter == "unread":
        qs = qs.filter(is_read=False)
    elif read_filter == "read":
        qs = qs.filter(is_read=True)
    kind_filter = (request.GET.get("kind") or request.GET.get("category") or "").strip().lower()
    if kind_filter and kind_filter != "all":
        qs = qs.filter(Q(kind=kind_filter) | Q(category=kind_filter))

    items = list(qs[:60])
    unread_count = StudentNotification.objects.filter(student=request.user, is_read=False).count()
    return JsonResponse(
        {
            "unread_count": unread_count,
            "notifications": [
                {
                    "id": n.pk,
                    "kind": n.kind,
                    "category": n.category,
                    "priority": n.priority,
                    "title": n.title,
                    "message": n.message,
                    "icon": n.icon,
                    "action_url": n.action_url,
                    "metadata": n.metadata,
                    "is_read": n.is_read,
                    "read_at": n.read_at.isoformat() if n.read_at else None,
                    "clicked_at": n.clicked_at.isoformat() if n.clicked_at else None,
                    "created_at": n.created_at.isoformat(),
                }
                for n in items
            ],
        }
    )


@require_POST
@authenticated_student
def student_notifications_mark_read(request):
    from .models import NotificationDelivery
    from .notifications_engine import refresh_campaign_counters

    data = json_body(request) or {}
    notif_id = data.get("notification_id")
    now = timezone.now()
    qs = StudentNotification.objects.filter(student=request.user, is_read=False)
    if notif_id:
        qs = qs.filter(pk=notif_id)

    affected_campaign_ids = list(
        qs.filter(campaign__isnull=False).values_list("campaign_id", flat=True).distinct()
    )
    qs.update(is_read=True, read_at=now)

    if affected_campaign_ids:
        NotificationDelivery.objects.filter(
            campaign_id__in=affected_campaign_ids,
            recipient=request.user,
            channel=NotificationDelivery.Channel.IN_APP,
            status=NotificationDelivery.Status.DELIVERED,
        ).update(status=NotificationDelivery.Status.READ, read_at=now)
        from .models import NotificationCampaign
        for camp in NotificationCampaign.objects.filter(pk__in=affected_campaign_ids):
            refresh_campaign_counters(camp)

    unread_count = StudentNotification.objects.filter(student=request.user, is_read=False).count()
    return JsonResponse({"unread_count": unread_count})


@require_POST
@authenticated_student
def student_notifications_track_click(request, notif_id):
    from .models import NotificationCampaign, NotificationDelivery
    from .notifications_engine import refresh_campaign_counters

    notif = StudentNotification.objects.filter(student=request.user, pk=notif_id).first()
    if notif is None:
        return error("Notification not found.", 404)
    now = timezone.now()
    if not notif.is_read:
        notif.is_read = True
        notif.read_at = now
    if not notif.clicked_at:
        notif.clicked_at = now
    notif.save(update_fields=["is_read", "read_at", "clicked_at"])

    if notif.campaign_id:
        NotificationDelivery.objects.filter(
            campaign_id=notif.campaign_id,
            recipient=request.user,
            channel=NotificationDelivery.Channel.IN_APP,
        ).update(status=NotificationDelivery.Status.READ, read_at=notif.read_at or now, clicked_at=notif.clicked_at)
        camp = NotificationCampaign.objects.filter(pk=notif.campaign_id).first()
        if camp:
            refresh_campaign_counters(camp)

    return JsonResponse({"clicked": True, "unread_count": StudentNotification.objects.filter(student=request.user, is_read=False).count()})


def _admin_achievement_data(defn: AchievementDefinition) -> dict:
    awarded_count = StudentAchievement.objects.filter(achievement=defn, earned=True).count()
    return {
        "id": defn.pk,
        "slug": defn.slug,
        "title": defn.title,
        "description": defn.description,
        "category": defn.category,
        "criteria_type": defn.criteria_type,
        "threshold": defn.threshold,
        "points": defn.points,
        "rarity": defn.rarity,
        "icon_name": defn.icon_name,
        "is_active": defn.is_active,
        "display_order": defn.display_order,
        "awarded_count": awarded_count,
        "created_at": defn.created_at.isoformat(),
    }


@require_http_methods(["GET", "POST"])
@super_admin
def admin_achievement_list(request):
    if request.method == "GET":
        defs = list(AchievementDefinition.objects.all().order_by("display_order", "id"))
        total_awards = StudentAchievement.objects.filter(earned=True).count()
        return JsonResponse(
            {
                "results": [_admin_achievement_data(d) for d in defs],
                "summary": {
                    "total_definitions": len(defs),
                    "active_definitions": sum(1 for d in defs if d.is_active),
                    "total_awarded": total_awards,
                },
            }
        )

    data = json_body(request)
    if data is None:
        return error("Invalid achievement payload.")

    title = str(data.get("title") or "").strip()
    description = str(data.get("description") or "").strip()
    slug_raw = str(data.get("slug") or title).strip().lower()
    slug = re.sub(r"[^a-z0-9-]+", "-", slug_raw).strip("-")[:100]
    category = str(data.get("category") or AchievementDefinition.Category.MILESTONE)
    criteria_type = str(data.get("criteria_type") or AchievementDefinition.CriteriaType.LESSONS_COMPLETED)
    rarity = str(data.get("rarity") or AchievementDefinition.Rarity.COMMON)
    icon_name = str(data.get("icon_name") or "award")[:40]
    is_active = bool(data.get("is_active", True))

    if not title or not description or not slug:
        return error("Title, slug, and description are required.")
    if category not in AchievementDefinition.Category.values:
        return error("Invalid achievement category.")
    if criteria_type not in AchievementDefinition.CriteriaType.values:
        return error("Invalid achievement criteria type.")
    if rarity not in AchievementDefinition.Rarity.values:
        return error("Invalid achievement rarity.")

    try:
        threshold = max(1, int(data.get("threshold") or 1))
        points = max(10, int(data.get("points") or 100))
        display_order = max(0, int(data.get("display_order") or 0))
    except (TypeError, ValueError):
        return error("Threshold, points, and display order must be valid integers.")

    if AchievementDefinition.objects.filter(slug=slug).exists():
        return error("An achievement with this slug already exists.", 409)

    defn = AchievementDefinition.objects.create(
        slug=slug,
        title=title[:120],
        description=description,
        category=category,
        criteria_type=criteria_type,
        threshold=threshold,
        points=points,
        rarity=rarity,
        icon_name=icon_name,
        is_active=is_active,
        display_order=display_order,
    )
    return JsonResponse({"achievement": _admin_achievement_data(defn)}, status=201)


@require_http_methods(["PATCH", "DELETE"])
@super_admin
def admin_achievement_detail(request, achievement_id):
    defn = AchievementDefinition.objects.filter(pk=achievement_id).first()
    if defn is None:
        return error("Achievement definition not found.", 404)

    if request.method == "DELETE":
        defn.delete()
        return JsonResponse({"detail": "Achievement deleted."})

    data = json_body(request)
    if data is None:
        return error("Invalid achievement update payload.")

    if "title" in data:
        title = str(data.get("title") or "").strip()
        if not title:
            return error("Title cannot be empty.")
        defn.title = title[:120]
    if "description" in data:
        desc = str(data.get("description") or "").strip()
        if not desc:
            return error("Description cannot be empty.")
        defn.description = desc
    if "category" in data:
        if data["category"] not in AchievementDefinition.Category.values:
            return error("Invalid achievement category.")
        defn.category = data["category"]
    if "criteria_type" in data:
        if data["criteria_type"] not in AchievementDefinition.CriteriaType.values:
            return error("Invalid achievement criteria type.")
        defn.criteria_type = data["criteria_type"]
    if "rarity" in data:
        if data["rarity"] not in AchievementDefinition.Rarity.values:
            return error("Invalid achievement rarity.")
        defn.rarity = data["rarity"]
    if "threshold" in data:
        try:
            defn.threshold = max(1, int(data["threshold"]))
        except (TypeError, ValueError):
            return error("Threshold must be a positive integer.")
    if "points" in data:
        try:
            defn.points = max(10, int(data["points"]))
        except (TypeError, ValueError):
            return error("Points must be a valid integer.")
    if "is_active" in data:
        defn.is_active = bool(data["is_active"])
    if "icon_name" in data:
        defn.icon_name = str(data["icon_name"] or "award")[:40]
    if "display_order" in data:
        try:
            defn.display_order = max(0, int(data["display_order"]))
        except (TypeError, ValueError):
            return error("Display order must be a valid integer.")

    defn.save()
    return JsonResponse({"achievement": _admin_achievement_data(defn)})


# ---------------------------------------------------------------------------
# Automatic Certificates & Public Verification
# ---------------------------------------------------------------------------


def _certificate_data(cert: Certificate, *, include_student_email: bool = False) -> dict:
    verify_url = f"{settings.PUBLIC_SITE_ORIGIN}/verify-certificate/{cert.verification_token}"
    payload = {
        "id": str(cert.pk),
        "certificate_number": cert.certificate_number,
        "verification_token": cert.verification_token,
        "verification_url": verify_url,
        "student_name": cert.student_name_snapshot,
        "course_id": cert.course_id,
        "course_slug": cert.course.slug,
        "course_title": cert.course_title_snapshot,
        "qualification": cert.qualification_snapshot,
        "issuer_name": cert.issuer_name,
        "status": cert.status,
        "completion_date": cert.completion_date.isoformat(),
        "issued_at": cert.issued_at.isoformat() if cert.issued_at else None,
        "revoked_at": cert.revoked_at.isoformat() if cert.revoked_at else None,
        "revocation_reason": cert.revocation_reason,
        "generation_error": cert.generation_error if cert.status == Certificate.Status.FAILED else "",
        "pdf_ready": cert.status == Certificate.Status.ISSUED and bool(cert.s3_key or cert.local_storage_path),
    }
    if include_student_email:
        payload["student_email"] = cert.student.email
    return payload


@require_GET
@authenticated_student
def student_certificates_list(request):
    # Ensure any eligible completed enrollments have their certificate issued idempotently
    enrollments = (
        Enrollment.objects.filter(student=request.user, active=True)
        .select_related("course", "student")
    )
    for enr in enrollments:
        certificates.issue_certificate_for_enrollment(enr)

    certs = list(
        Certificate.objects.filter(student=request.user)
        .select_related("course", "student")
        .order_by("-issued_at", "-created_at")
    )
    return JsonResponse(
        {
            "count": sum(1 for c in certs if c.status == Certificate.Status.ISSUED),
            "results": [_certificate_data(c) for c in certs],
        }
    )


@require_GET
@authenticated_student
def student_certificate_download(request, cert_id):
    cert = Certificate.objects.select_related("course", "student").filter(pk=cert_id).first()
    if cert is None:
        return error("Certificate not found.", 404)
    if cert.student_id != request.user.pk and request.user.role != User.Role.SUPER_ADMIN:
        return error("You do not have permission to access this certificate.", 403)
    if cert.status == Certificate.Status.REVOKED:
        return error("This certificate has been revoked and cannot be downloaded.", 403)
    if cert.status != Certificate.Status.ISSUED:
        return error("Certificate PDF is not ready yet.", 409)

    inline = request.GET.get("inline", "").lower() in ("1", "true")
    filename = f"LearnIsphere-{cert.certificate_number}.pdf"
    CertificateAuditLog.objects.create(
        certificate=cert,
        actor=request.user,
        action="downloaded",
        details={"inline": inline},
    )

    if cert.s3_key and s3.configured():
        try:
            access = s3.create_presigned_download_url(
                s3_key=cert.s3_key,
                filename=filename,
                content_type="application/pdf",
                inline=inline,
                ttl_seconds=300,
            )
        except s3.S3StorageError as exc:
            return error(str(exc), exc.status_code)
        return JsonResponse({"mode": "s3", "url": access["url"], "filename": filename, "expires_at": access["expires_at"]})

    if cert.local_storage_path and default_storage.exists(cert.local_storage_path):
        disposition = "inline" if inline else "attachment"
        response = FileResponse(default_storage.open(cert.local_storage_path, "rb"), content_type="application/pdf")
        response["Content-Disposition"] = f'{disposition}; filename="{filename}"'
        response["Cache-Control"] = "no-store, private"
        response["X-Content-Type-Options"] = "nosniff"
        return response

    return error("Certificate PDF file could not be located. Try regenerating it.", 404)


@require_POST
@authenticated_student
def student_certificate_retry(request, cert_id):
    cert = Certificate.objects.select_related("enrollment", "enrollment__course", "enrollment__student").filter(
        pk=cert_id,
        student=request.user,
    ).first()
    if cert is None:
        return error("Certificate not found.", 404)
    if cert.status == Certificate.Status.REVOKED:
        return error("Revoked certificates cannot be regenerated.", 403)
    updated = certificates.issue_certificate_for_enrollment(cert.enrollment, actor=request.user, force_retry=True)
    if updated is None:
        return error("Certificate eligibility requirements are not met.", 409)
    return JsonResponse({"certificate": _certificate_data(updated)})


@require_GET
@rate_limited_api(limit=60, period=300)
def public_verify_certificate(request, identifier):
    ident = (identifier or "").strip()
    if not ident or len(ident) > 80:
        return JsonResponse({"status": "invalid", "detail": "Certificate not found."}, status=404)

    cert = (
        Certificate.objects.filter(Q(verification_token=ident) | Q(certificate_number__iexact=ident))
        .select_related("course")
        .first()
    )
    if cert is None or cert.status == Certificate.Status.PENDING or cert.status == Certificate.Status.FAILED:
        return JsonResponse({"status": "invalid", "detail": "No valid certificate matches this identifier."}, status=404)

    CertificateAuditLog.objects.create(
        certificate=cert,
        actor=request.user if request.user.is_authenticated else None,
        action="verified",
        details={"status": cert.status},
    )

    if cert.status == Certificate.Status.REVOKED:
        return JsonResponse(
            {
                "status": "revoked",
                "certificate_number": cert.certificate_number,
                "student_name": cert.student_name_snapshot,
                "course_title": cert.course_title_snapshot,
                "qualification": cert.qualification_snapshot,
                "issue_date": cert.issued_at.isoformat() if cert.issued_at else None,
                "completion_date": cert.completion_date.isoformat(),
                "issuer_name": cert.issuer_name,
                "revoked_at": cert.revoked_at.isoformat() if cert.revoked_at else None,
                "revocation_reason": cert.revocation_reason,
            }
        )

    return JsonResponse(
        {
            "status": "valid",
            "certificate_number": cert.certificate_number,
            "student_name": cert.student_name_snapshot,
            "course_title": cert.course_title_snapshot,
            "qualification": cert.qualification_snapshot,
            "issue_date": cert.issued_at.isoformat() if cert.issued_at else None,
            "completion_date": cert.completion_date.isoformat(),
            "issuer_name": cert.issuer_name,
        }
    )


@require_GET
@super_admin
def admin_certificate_list(request):
    certs = list(
        Certificate.objects.select_related("course", "student")
        .order_by("-created_at")[:100]
    )
    return JsonResponse(
        {
            "results": [_certificate_data(c, include_student_email=True) for c in certs],
            "summary": {
                "total": Certificate.objects.count(),
                "issued": Certificate.objects.filter(status=Certificate.Status.ISSUED).count(),
                "revoked": Certificate.objects.filter(status=Certificate.Status.REVOKED).count(),
                "failed": Certificate.objects.filter(status=Certificate.Status.FAILED).count(),
            },
        }
    )


@require_POST
@super_admin
def admin_certificate_revoke(request, cert_id):
    cert = Certificate.objects.select_related("course", "student").filter(pk=cert_id).first()
    if cert is None:
        return error("Certificate not found.", 404)
    data = json_body(request) or {}
    reason = str(data.get("reason") or "Revoked by administrator.").strip()[:500]
    cert.status = Certificate.Status.REVOKED
    cert.revoked_at = timezone.now()
    cert.revoked_by = request.user
    cert.revocation_reason = reason
    cert.save(update_fields=["status", "revoked_at", "revoked_by", "revocation_reason"])
    CertificateAuditLog.objects.create(
        certificate=cert,
        actor=request.user,
        action="revoked",
        details={"reason": reason},
    )
    return JsonResponse({"certificate": _certificate_data(cert, include_student_email=True)})


@require_POST
@super_admin
def admin_certificate_reinstate(request, cert_id):
    cert = Certificate.objects.select_related("course", "student").filter(pk=cert_id).first()
    if cert is None:
        return error("Certificate not found.", 404)
    if cert.status != Certificate.Status.REVOKED:
        return error("Only revoked certificates can be reinstated.", 409)
    cert.status = Certificate.Status.ISSUED
    cert.revoked_at = None
    cert.revoked_by = None
    cert.revocation_reason = ""
    cert.save(update_fields=["status", "revoked_at", "revoked_by", "revocation_reason"])
    CertificateAuditLog.objects.create(
        certificate=cert,
        actor=request.user,
        action="reinstated",
        details={},
    )
    return JsonResponse({"certificate": _certificate_data(cert, include_student_email=True)})


@require_POST
@super_admin
def admin_certificate_retry(request, cert_id):
    cert = Certificate.objects.select_related("enrollment", "enrollment__course", "enrollment__student").filter(pk=cert_id).first()
    if cert is None:
        return error("Certificate not found.", 404)
    updated = certificates.issue_certificate_for_enrollment(cert.enrollment, actor=request.user, force_retry=True)
    if updated is None:
        return error("Certificate eligibility requirements are not met.", 409)
    return JsonResponse({"certificate": _certificate_data(updated, include_student_email=True)})


