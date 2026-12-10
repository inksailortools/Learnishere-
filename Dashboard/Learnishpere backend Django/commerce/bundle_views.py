import csv
import hashlib
import io
import json
import os
import uuid
from datetime import timedelta
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP

from django.conf import settings
from django.core.files.storage import default_storage
from django.db import IntegrityError, transaction
from django.db.models import Count, Q, Sum
from django.db.models.functions import TruncDate
from django.http import HttpResponse, JsonResponse
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from django.utils.text import slugify
from django.views.decorators.http import require_GET, require_http_methods, require_POST

from accounts.models import User

from . import payments
from .models import (
    BundleCourse,
    BundlePurchase,
    Category,
    Coupon,
    CouponRedemption,
    Course,
    CourseBundle,
    Enrollment,
    Order,
    OrderItem,
    Payment,
    Refund,
)
from .views import (
    CENT,
    _coupon_discount,
    _decimal_setting,
    _minor_units,
    authenticated_student,
    error,
    json_body,
    money,
    order_data,
    super_admin,
)

ALLOWED_IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".svg"}
ALLOWED_IMAGE_MIMES = {"image/png", "image/jpeg", "image/webp", "image/svg+xml"}
MAX_IMAGE_BYTES = 2 * 1024 * 1024  # 2 MB
COLLECTED_ORDER_STATUSES = (
    Order.Status.PAID,
    Order.Status.PARTIALLY_REFUNDED,
    Order.Status.REFUNDED,
)


def _parse_dt(value):
    if value in (None, ""):
        return None
    if isinstance(value, str):
        dt = parse_datetime(value.strip())
        if dt is None:
            raise ValueError("Enter a valid ISO date/time.")
        if timezone.is_naive(dt):
            dt = timezone.make_aware(dt, timezone.get_current_timezone())
        return dt
    raise ValueError("Enter a valid ISO date/time.")


def _parse_money(value, label, *, required=False):
    if value in (None, ""):
        if required:
            raise ValueError(f"{label} is required.")
        return None
    try:
        dec = Decimal(str(value)).quantize(CENT, rounding=ROUND_HALF_UP)
    except (InvalidOperation, TypeError, ValueError) as exc:
        raise ValueError(f"Enter a valid {label}.") from exc
    if dec <= Decimal("0.00"):
        raise ValueError(f"{label} must be greater than zero.")
    return dec


def _sync_due_scheduled_bundles(now=None):
    now = now or timezone.now()
    due_bundles = (
        CourseBundle.objects.filter(
            status=CourseBundle.Status.SCHEDULED,
            scheduled_publish_at__isnull=False,
            scheduled_publish_at__lte=now,
        )
        .prefetch_related("bundle_courses__course")
    )
    for bundle in due_bundles:
        issues = _validate_publishable(bundle, now=now)
        if not issues:
            bundle.status = CourseBundle.Status.PUBLISHED
            bundle.published_at = bundle.published_at or now
            bundle.save(update_fields=("status", "published_at", "updated_at"))


def _bundle_course_rows(bundle, now=None):
    now = now or timezone.now()
    memberships = (
        bundle.bundle_courses.select_related("course", "course__category_ref")
        .order_by("display_order", "id")
    )
    rows = []
    for bc in memberships:
        c = bc.course
        price = c.current_price(now)
        eligible = bool(c.published and c.available and c.purchase_eligible and price is not None)
        rows.append(
            {
                "id": c.pk,
                "slug": c.slug,
                "title": c.title,
                "category": c.category_ref.name if c.category_ref else c.category,
                "instructor_name": c.instructor_name,
                "cover_image_url": c.cover_image_url,
                "description": c.description,
                "duration": c.duration,
                "difficulty": c.difficulty,
                "qualification": c.qualification,
                "published": c.published,
                "available": c.available,
                "purchase_eligible": c.purchase_eligible,
                "eligible": eligible,
                "individual_price": money(price) if price is not None else None,
                "currency": c.currency,
                "display_order": bc.display_order,
                "_price_dec": price,
            }
        )
    return rows


def _bundle_pricing_metrics(bundle, course_rows=None, now=None):
    now = now or timezone.now()
    if course_rows is None:
        course_rows = _bundle_course_rows(bundle, now=now)
    eligible_prices = [r["_price_dec"] for r in course_rows if r["eligible"] and r["_price_dec"] is not None]
    original_total = sum(eligible_prices, Decimal("0.00")).quantize(CENT)
    active_price = bundle.active_price(now)
    offer_active = bool(
        bundle.promotional_price is not None
        and (bundle.offer_starts_at is None or bundle.offer_starts_at <= now)
        and (bundle.offer_ends_at is None or bundle.offer_ends_at > now)
    )
    if active_price is not None and original_total > Decimal("0.00"):
        discount_amount = max(Decimal("0.00"), (original_total - active_price).quantize(CENT))
        discount_percent = int(((discount_amount / original_total) * Decimal("100")).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
    else:
        discount_amount = Decimal("0.00")
        discount_percent = 0
    return {
        "original_total": money(original_total),
        "original_total_dec": original_total,
        "bundle_price": money(bundle.bundle_price),
        "promotional_price": money(bundle.promotional_price),
        "selling_price": money(active_price),
        "selling_price_dec": active_price,
        "offer_active": offer_active,
        "discount_amount": money(discount_amount),
        "discount_percent": discount_percent,
        "currency": bundle.currency,
    }


def _validate_publishable(bundle, course_rows=None, now=None):
    now = now or timezone.now()
    if course_rows is None:
        course_rows = _bundle_course_rows(bundle, now=now)
    issues = []
    if not (bundle.name or "").strip():
        issues.append("Bundle name is required.")
    if not (bundle.slug or "").strip():
        issues.append("URL slug is required.")
    if not (bundle.short_description or bundle.full_description or "").strip():
        issues.append("Add a short or full description before publishing.")
    eligible_courses = [r for r in course_rows if r["eligible"]]
    if not eligible_courses:
        issues.append("Include at least one eligible published course with a valid price.")
    pricing = _bundle_pricing_metrics(bundle, course_rows=course_rows, now=now)
    if pricing["selling_price_dec"] is None or pricing["selling_price_dec"] <= Decimal("0.00"):
        issues.append("Set a bundle selling price greater than zero.")
    elif (
        not bundle.allow_higher_than_individual
        and pricing["original_total_dec"] > Decimal("0.00")
        and pricing["selling_price_dec"] > pricing["original_total_dec"]
    ):
        issues.append("Bundle price cannot exceed the combined individual course total.")
    return issues


def _bundle_sales_stats(bundle):
    paid_orders = Order.objects.filter(
        bundle=bundle,
        is_test_purchase=False,
        status__in=COLLECTED_ORDER_STATUSES,
    )
    sales_count = paid_orders.count()
    gross = paid_orders.aggregate(v=Sum("total_amount"))["v"] or Decimal("0.00")
    refunded = (
        Refund.objects.filter(order__bundle=bundle, order__is_test_purchase=False, status=Refund.Status.PROCESSED)
        .aggregate(v=Sum("amount"))["v"]
        or Decimal("0.00")
    )
    net_revenue = max(Decimal("0.00"), (gross - refunded).quantize(CENT))
    return sales_count, net_revenue


def _bundle_payload(bundle, *, include_admin=True, include_courses=True, now=None):
    now = now or timezone.now()
    course_rows = _bundle_course_rows(bundle, now=now)
    pricing = _bundle_pricing_metrics(bundle, course_rows=course_rows, now=now)
    clean_courses = [{k: v for k, v in r.items() if k != "_price_dec"} for r in course_rows]
    if not include_admin:
        clean_courses = [c for c in clean_courses if c["eligible"]]

    data = {
        "id": bundle.pk,
        "name": bundle.name,
        "slug": bundle.slug,
        "previous_slugs": bundle.previous_slugs or [],
        "short_description": bundle.short_description,
        "full_description": bundle.full_description,
        "thumbnail_url": bundle.thumbnail_url,
        "banner_image_url": bundle.banner_image_url,
        "badge_label": bundle.badge_label,
        "display_order": bundle.display_order,
        "status": bundle.status,
        "featured": bundle.featured,
        "scheduled_publish_at": bundle.scheduled_publish_at.isoformat() if bundle.scheduled_publish_at else None,
        "published_at": bundle.published_at.isoformat() if bundle.published_at else None,
        "offer_starts_at": bundle.offer_starts_at.isoformat() if bundle.offer_starts_at else None,
        "offer_ends_at": bundle.offer_ends_at.isoformat() if bundle.offer_ends_at else None,
        "allow_higher_than_individual": bundle.allow_higher_than_individual,
        "original_total": pricing["original_total"],
        "bundle_price": pricing["bundle_price"],
        "promotional_price": pricing["promotional_price"],
        "selling_price": pricing["selling_price"],
        "offer_active": pricing["offer_active"],
        "discount_amount": pricing["discount_amount"],
        "discount_percent": pricing["discount_percent"],
        "currency": pricing["currency"],
        "courses_count": len(clean_courses),
        "eligible_courses_count": sum(1 for c in clean_courses if c["eligible"]),
        "seo_title": bundle.seo_title,
        "seo_description": bundle.seo_description,
        "seo_focus_keyword": bundle.seo_focus_keyword,
        "canonical_url": bundle.canonical_url,
        "og_title": bundle.og_title,
        "og_description": bundle.og_description,
        "og_image_url": bundle.og_image_url,
    }
    if include_courses:
        data["courses"] = clean_courses
    if include_admin:
        sales_count, net_revenue = _bundle_sales_stats(bundle)
        publish_issues = _validate_publishable(bundle, course_rows=course_rows, now=now)
        data.update(
            {
                "sales_count": sales_count,
                "revenue_total": money(net_revenue),
                "can_publish": len(publish_issues) == 0,
                "publish_issues": publish_issues,
                "created_at": bundle.created_at.isoformat(),
                "updated_at": bundle.updated_at.isoformat(),
            }
        )
    return data


def _apply_bundle_courses(bundle, course_ids):
    if not isinstance(course_ids, list):
        raise ValueError("course_ids must be a list of course IDs.")
    seen = set()
    ordered_ids = []
    for cid in course_ids:
        if not isinstance(cid, int) or isinstance(cid, bool):
            raise ValueError("Invalid course ID in bundle.")
        if cid in seen:
            raise ValueError("Duplicate courses are not allowed in a bundle.")
        seen.add(cid)
        ordered_ids.append(cid)

    courses_map = {
        c.pk: c
        for c in Course.objects.filter(pk__in=ordered_ids)
    }
    if len(courses_map) != len(ordered_ids):
        raise ValueError("One or more selected courses do not exist.")

    BundleCourse.objects.filter(bundle=bundle).delete()
    for idx, cid in enumerate(ordered_ids):
        BundleCourse.objects.create(
            bundle=bundle,
            course=courses_map[cid],
            display_order=idx,
        )


def _apply_bundle_fields(bundle, data, *, is_create=False):
    if "name" in data or is_create:
        name = str(data.get("name") or "").strip()[:200]
        if not name:
            raise ValueError("Bundle name is required.")
        bundle.name = name

    if "slug" in data or is_create:
        raw_slug = str(data.get("slug") or "").strip()
        slug = slugify(raw_slug or bundle.name)[:220]
        if not slug:
            raise ValueError("A valid URL slug is required.")
        qs = CourseBundle.objects.filter(slug__iexact=slug)
        if bundle.pk:
            qs = qs.exclude(pk=bundle.pk)
        if qs.exists():
            raise ValueError("A bundle with this URL slug already exists.")
        if bundle.pk and bundle.slug and bundle.slug != slug:
            prev = list(bundle.previous_slugs or [])
            if bundle.slug not in prev:
                prev.append(bundle.slug)
            bundle.previous_slugs = prev[-10:]
        bundle.slug = slug

    if "short_description" in data:
        bundle.short_description = str(data.get("short_description") or "").strip()[:320]
    if "full_description" in data:
        bundle.full_description = str(data.get("full_description") or "").strip()
    if "thumbnail_url" in data:
        bundle.thumbnail_url = str(data.get("thumbnail_url") or "").strip()[:500]
    if "banner_image_url" in data:
        bundle.banner_image_url = str(data.get("banner_image_url") or "").strip()[:500]
    if "badge_label" in data:
        bundle.badge_label = str(data.get("badge_label") or "").strip()[:60]
    if "display_order" in data:
        try:
            bundle.display_order = max(0, int(data.get("display_order") or 0))
        except (TypeError, ValueError) as exc:
            raise ValueError("Display order must be a non-negative integer.") from exc
    if "featured" in data:
        bundle.featured = bool(data.get("featured"))
    if "allow_higher_than_individual" in data:
        bundle.allow_higher_than_individual = bool(data.get("allow_higher_than_individual"))

    if "bundle_price" in data:
        bundle.bundle_price = _parse_money(data.get("bundle_price"), "bundle price", required=False)
    if "promotional_price" in data:
        bundle.promotional_price = _parse_money(data.get("promotional_price"), "promotional price", required=False)

    if "offer_starts_at" in data:
        bundle.offer_starts_at = _parse_dt(data.get("offer_starts_at"))
    if "offer_ends_at" in data:
        bundle.offer_ends_at = _parse_dt(data.get("offer_ends_at"))

    if bundle.promotional_price is not None:
        if bundle.bundle_price is None:
            raise ValueError("Set a bundle price before configuring a promotional price.")
        if bundle.promotional_price > bundle.bundle_price:
            raise ValueError("Promotional price cannot exceed the regular bundle price.")
    if bundle.offer_starts_at and bundle.offer_ends_at and bundle.offer_ends_at <= bundle.offer_starts_at:
        raise ValueError("Offer end date must be after the offer start date.")

    if "currency" in data and data.get("currency"):
        cur = str(data.get("currency")).strip().upper()
        if cur != "INR":
            raise ValueError("Only INR currency is supported for checkout.")
        bundle.currency = cur

    for field, limit in (
        ("seo_title", 160),
        ("seo_description", 320),
        ("seo_focus_keyword", 120),
        ("canonical_url", 500),
        ("og_title", 160),
        ("og_description", 320),
        ("og_image_url", 500),
    ):
        if field in data:
            setattr(bundle, field, str(data.get(field) or "").strip()[:limit])

    if "scheduled_publish_at" in data:
        bundle.scheduled_publish_at = _parse_dt(data.get("scheduled_publish_at"))


@require_http_methods(["GET", "POST"])
@super_admin
def admin_bundles_list(request):
    _sync_due_scheduled_bundles()

    if request.method == "POST":
        data = json_body(request) or {}
        try:
            with transaction.atomic():
                bundle = CourseBundle()
                _apply_bundle_fields(bundle, data, is_create=True)
                target_status = str(data.get("status") or CourseBundle.Status.DRAFT).strip().lower()
                if target_status not in CourseBundle.Status.values:
                    raise ValueError("Invalid bundle status.")
                bundle.status = CourseBundle.Status.DRAFT
                bundle.save()

                if "course_ids" in data:
                    _apply_bundle_courses(bundle, data.get("course_ids") or [])

                if target_status == CourseBundle.Status.PUBLISHED:
                    issues = _validate_publishable(bundle)
                    if issues:
                        raise ValueError(" ".join(issues))
                    bundle.status = CourseBundle.Status.PUBLISHED
                    bundle.published_at = timezone.now()
                    bundle.save(update_fields=("status", "published_at", "updated_at"))
                elif target_status == CourseBundle.Status.SCHEDULED:
                    if not bundle.scheduled_publish_at:
                        raise ValueError("Scheduled publish date/time is required for scheduled bundles.")
                    issues = _validate_publishable(bundle)
                    if issues:
                        raise ValueError(" ".join(issues))
                    bundle.status = CourseBundle.Status.SCHEDULED
                    bundle.save(update_fields=("status", "updated_at"))
                elif target_status in (CourseBundle.Status.UNPUBLISHED, CourseBundle.Status.ARCHIVED):
                    bundle.status = target_status
                    bundle.save(update_fields=("status", "updated_at"))
                else:
                    # Validate pricing against courses even for draft if price & courses exist
                    pricing = _bundle_pricing_metrics(bundle)
                    if (
                        not bundle.allow_higher_than_individual
                        and pricing["selling_price_dec"] is not None
                        and pricing["original_total_dec"] > Decimal("0.00")
                        and pricing["selling_price_dec"] > pricing["original_total_dec"]
                    ):
                        raise ValueError("Bundle price cannot exceed the combined individual course total.")
        except ValueError as exc:
            return error(str(exc), 400)
        except IntegrityError:
            return error("A bundle with this URL slug already exists.", 409)

        return JsonResponse({"bundle": _bundle_payload(bundle)}, status=201)

    qs = CourseBundle.objects.prefetch_related("bundle_courses__course__category_ref")
    q = (request.GET.get("q") or "").strip()
    if q:
        qs = qs.filter(
            Q(name__icontains=q)
            | Q(slug__icontains=q)
            | Q(short_description__icontains=q)
            | Q(badge_label__icontains=q)
        )

    status_filter = (request.GET.get("status") or "").strip().lower()
    if status_filter and status_filter != "all":
        if status_filter in CourseBundle.Status.values:
            qs = qs.filter(status=status_filter)

    date_from = (request.GET.get("date_from") or "").strip()
    date_to = (request.GET.get("date_to") or "").strip()
    if date_from:
        qs = qs.filter(updated_at__date__gte=date_from)
    if date_to:
        qs = qs.filter(updated_at__date__lte=date_to)

    sort = (request.GET.get("sort") or "updated").strip().lower()
    if sort == "name":
        qs = qs.order_by("name")
    elif sort == "price_asc":
        qs = qs.order_by("bundle_price", "name")
    elif sort == "price_desc":
        qs = qs.order_by("-bundle_price", "name")
    elif sort == "display_order":
        qs = qs.order_by("display_order", "-updated_at")
    else:
        qs = qs.order_by("-updated_at", "name")

    try:
        page = max(1, int(request.GET.get("page") or 1))
    except ValueError:
        page = 1
    try:
        page_size = min(100, max(6, int(request.GET.get("page_size") or 12)))
    except ValueError:
        page_size = 12

    total = qs.count()
    offset = (page - 1) * page_size
    results = [_bundle_payload(b) for b in qs[offset : offset + page_size]]

    all_bundles = CourseBundle.objects.all()
    total_bundles = all_bundles.count()
    published_bundles = all_bundles.filter(status=CourseBundle.Status.PUBLISHED).count()
    draft_bundles = all_bundles.filter(status=CourseBundle.Status.DRAFT).count()
    scheduled_bundles = all_bundles.filter(status=CourseBundle.Status.SCHEDULED).count()
    archived_bundles = all_bundles.filter(status=CourseBundle.Status.ARCHIVED).count()

    collected_bundle_orders = Order.objects.filter(
        bundle__isnull=False,
        is_test_purchase=False,
        status__in=COLLECTED_ORDER_STATUSES,
    )
    total_bundle_sales = collected_bundle_orders.count()
    gross_bundle_rev = collected_bundle_orders.aggregate(v=Sum("total_amount"))["v"] or Decimal("0.00")
    bundle_refunds = (
        Refund.objects.filter(
            order__bundle__isnull=False,
            order__is_test_purchase=False,
            status=Refund.Status.PROCESSED,
        ).aggregate(v=Sum("amount"))["v"]
        or Decimal("0.00")
    )
    total_bundle_revenue = max(Decimal("0.00"), (gross_bundle_rev - bundle_refunds).quantize(CENT))

    return JsonResponse(
        {
            "kpis": {
                "total_bundles": total_bundles,
                "published_bundles": published_bundles,
                "draft_bundles": draft_bundles,
                "scheduled_bundles": scheduled_bundles,
                "archived_bundles": archived_bundles,
                "total_bundle_sales": total_bundle_sales,
                "total_bundle_revenue": money(total_bundle_revenue),
            },
            "total": total,
            "page": page,
            "page_size": page_size,
            "results": results,
        }
    )


@require_http_methods(["GET", "PATCH", "DELETE"])
@super_admin
def admin_bundle_detail(request, bundle_id):
    _sync_due_scheduled_bundles()
    bundle = CourseBundle.objects.prefetch_related("bundle_courses__course__category_ref").filter(pk=bundle_id).first()
    if bundle is None:
        return error("Bundle not found.", 404)

    if request.method == "GET":
        return JsonResponse({"bundle": _bundle_payload(bundle)})

    if request.method == "DELETE":
        purchases_count = BundlePurchase.objects.filter(bundle=bundle).count()
        orders_count = Order.objects.filter(bundle=bundle).count()
        if purchases_count > 0 or orders_count > 0:
            return error(
                f"Permanent deletion is unavailable because this bundle has {orders_count} historical order(s) and {purchases_count} purchase entitlement(s). Archive or unpublish the bundle instead to preserve financial and student history.",
                409,
            )
        with transaction.atomic():
            bundle.delete()
        return JsonResponse({"detail": "Bundle permanently deleted."})

    data = json_body(request) or {}
    try:
        with transaction.atomic():
            _apply_bundle_fields(bundle, data, is_create=False)
            if "course_ids" in data:
                _apply_bundle_courses(bundle, data.get("course_ids") or [])

            if "status" in data:
                target_status = str(data.get("status") or "").strip().lower()
                if target_status not in CourseBundle.Status.values:
                    raise ValueError("Invalid bundle status.")
                if target_status == CourseBundle.Status.PUBLISHED:
                    issues = _validate_publishable(bundle)
                    if issues:
                        raise ValueError(" ".join(issues))
                    bundle.published_at = bundle.published_at or timezone.now()
                elif target_status == CourseBundle.Status.SCHEDULED:
                    if not bundle.scheduled_publish_at:
                        raise ValueError("Scheduled publish date/time is required.")
                    issues = _validate_publishable(bundle)
                    if issues:
                        raise ValueError(" ".join(issues))
                bundle.status = target_status
            elif bundle.status == CourseBundle.Status.PUBLISHED:
                issues = _validate_publishable(bundle)
                if issues:
                    raise ValueError(" ".join(issues))
            else:
                pricing = _bundle_pricing_metrics(bundle)
                if (
                    not bundle.allow_higher_than_individual
                    and pricing["selling_price_dec"] is not None
                    and pricing["original_total_dec"] > Decimal("0.00")
                    and pricing["selling_price_dec"] > pricing["original_total_dec"]
                ):
                    raise ValueError("Bundle price cannot exceed the combined individual course total.")

            bundle.save()
    except ValueError as exc:
        return error(str(exc), 400)
    except IntegrityError:
        return error("A bundle with this URL slug already exists.", 409)

    bundle = CourseBundle.objects.prefetch_related("bundle_courses__course__category_ref").get(pk=bundle.pk)
    return JsonResponse({"bundle": _bundle_payload(bundle)})


@require_POST
@super_admin
def admin_bundle_publish(request, bundle_id):
    bundle = CourseBundle.objects.prefetch_related("bundle_courses__course").filter(pk=bundle_id).first()
    if bundle is None:
        return error("Bundle not found.", 404)
    data = json_body(request) or {}
    scheduled_raw = data.get("scheduled_publish_at")
    try:
        if scheduled_raw:
            dt = _parse_dt(scheduled_raw)
            issues = _validate_publishable(bundle)
            if issues:
                raise ValueError(" ".join(issues))
            bundle.scheduled_publish_at = dt
            if dt <= timezone.now():
                bundle.status = CourseBundle.Status.PUBLISHED
                bundle.published_at = bundle.published_at or timezone.now()
            else:
                bundle.status = CourseBundle.Status.SCHEDULED
            bundle.save(update_fields=("status", "scheduled_publish_at", "published_at", "updated_at"))
        else:
            issues = _validate_publishable(bundle)
            if issues:
                raise ValueError(" ".join(issues))
            bundle.status = CourseBundle.Status.PUBLISHED
            bundle.published_at = bundle.published_at or timezone.now()
            bundle.save(update_fields=("status", "published_at", "updated_at"))
    except ValueError as exc:
        return error(str(exc), 400)
    return JsonResponse({"bundle": _bundle_payload(bundle)})


@require_POST
@super_admin
def admin_bundle_unpublish(request, bundle_id):
    bundle = CourseBundle.objects.filter(pk=bundle_id).first()
    if bundle is None:
        return error("Bundle not found.", 404)
    bundle.status = CourseBundle.Status.UNPUBLISHED
    bundle.save(update_fields=("status", "updated_at"))
    return JsonResponse({"bundle": _bundle_payload(bundle)})


@require_POST
@super_admin
def admin_bundle_archive(request, bundle_id):
    bundle = CourseBundle.objects.filter(pk=bundle_id).first()
    if bundle is None:
        return error("Bundle not found.", 404)
    bundle.status = CourseBundle.Status.ARCHIVED
    bundle.save(update_fields=("status", "updated_at"))
    return JsonResponse({"bundle": _bundle_payload(bundle)})


@require_POST
@super_admin
def admin_bundle_duplicate(request, bundle_id):
    source = CourseBundle.objects.prefetch_related("bundle_courses").filter(pk=bundle_id).first()
    if source is None:
        return error("Bundle not found.", 404)

    base_name = f"{source.name} (Copy)"[:200]
    base_slug = slugify(f"{source.slug}-copy")[:200] or "bundle-copy"
    candidate_slug = base_slug
    idx = 2
    while CourseBundle.objects.filter(slug__iexact=candidate_slug).exists():
        candidate_slug = f"{base_slug}-{idx}"[:220]
        idx += 1

    with transaction.atomic():
        dup = CourseBundle.objects.create(
            name=base_name,
            slug=candidate_slug,
            previous_slugs=[],
            short_description=source.short_description,
            full_description=source.full_description,
            thumbnail_url=source.thumbnail_url,
            banner_image_url=source.banner_image_url,
            badge_label=source.badge_label,
            display_order=source.display_order,
            status=CourseBundle.Status.DRAFT,
            featured=False,
            scheduled_publish_at=None,
            published_at=None,
            bundle_price=source.bundle_price,
            promotional_price=source.promotional_price,
            offer_starts_at=source.offer_starts_at,
            offer_ends_at=source.offer_ends_at,
            currency=source.currency,
            allow_higher_than_individual=source.allow_higher_than_individual,
            seo_title=source.seo_title,
            seo_description=source.seo_description,
            seo_focus_keyword=source.seo_focus_keyword,
            canonical_url="",
            og_title=source.og_title,
            og_description=source.og_description,
            og_image_url=source.og_image_url,
        )
        for bc in source.bundle_courses.order_by("display_order", "id"):
            BundleCourse.objects.create(
                bundle=dup,
                course=bc.course,
                display_order=bc.display_order,
            )

    return JsonResponse({"bundle": _bundle_payload(dup)}, status=201)


@require_GET
@super_admin
def admin_bundle_analytics(request, bundle_id):
    bundle = CourseBundle.objects.filter(pk=bundle_id).first()
    if bundle is None:
        return error("Bundle not found.", 404)

    orders_qs = Order.objects.filter(bundle=bundle, is_test_purchase=False)
    date_from = (request.GET.get("date_from") or "").strip()
    date_to = (request.GET.get("date_to") or "").strip()
    if date_from:
        orders_qs = orders_qs.filter(created_at__date__gte=date_from)
    if date_to:
        orders_qs = orders_qs.filter(created_at__date__lte=date_to)

    total_purchases = orders_qs.count()
    successful_orders = orders_qs.filter(status__in=COLLECTED_ORDER_STATUSES)
    successful_purchases = successful_orders.count()
    pending_purchases = orders_qs.filter(status=Order.Status.PENDING).count()
    failed_payments = orders_qs.filter(status=Order.Status.FAILED).count()

    refunds_qs = Refund.objects.filter(order__in=orders_qs, status=Refund.Status.PROCESSED)
    refunds_count = refunds_qs.count()
    refunded_amount = refunds_qs.aggregate(v=Sum("amount"))["v"] or Decimal("0.00")

    gross_revenue = successful_orders.aggregate(v=Sum("total_amount"))["v"] or Decimal("0.00")
    net_revenue = max(Decimal("0.00"), (gross_revenue - refunded_amount).quantize(CENT))
    total_students = successful_orders.values("student_id").distinct().count()

    sales_series = [
        {
            "date": row["day"].isoformat(),
            "orders": row["orders"],
            "revenue": money(row["revenue"]),
        }
        for row in successful_orders.annotate(day=TruncDate("created_at"))
        .values("day")
        .annotate(orders=Count("id"), revenue=Sum("total_amount"))
        .order_by("day")
    ]

    course_counts = {}
    for bp in BundlePurchase.objects.filter(bundle=bundle, order__in=successful_orders):
        for item in bp.included_courses_snapshot or []:
            cid = item.get("course_id")
            if cid is None:
                continue
            entry = course_counts.setdefault(
                cid,
                {"course_id": cid, "title": item.get("title", "Course"), "purchases": 0},
            )
            entry["purchases"] += 1
    popular_courses = sorted(course_counts.values(), key=lambda x: x["purchases"], reverse=True)

    payload = {
        "bundle_id": bundle.pk,
        "bundle_name": bundle.name,
        "currency": bundle.currency,
        "total_purchases": total_purchases,
        "successful_purchases": successful_purchases,
        "pending_purchases": pending_purchases,
        "failed_payments": failed_payments,
        "refunds_count": refunds_count,
        "refunded_amount": money(refunded_amount),
        "gross_revenue": money(gross_revenue),
        "net_revenue": money(net_revenue),
        "total_students": total_students,
        "popular_courses": popular_courses,
        "sales_over_time": sales_series,
    }

    if (request.GET.get("export") or "").strip().lower() == "csv":
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(["Metric", "Value"])
        writer.writerow(["Bundle", bundle.name])
        writer.writerow(["Total Orders", total_purchases])
        writer.writerow(["Successful Purchases", successful_purchases])
        writer.writerow(["Pending Purchases", pending_purchases])
        writer.writerow(["Failed Payments", failed_payments])
        writer.writerow(["Refunds Count", refunds_count])
        writer.writerow(["Refunded Amount", money(refunded_amount)])
        writer.writerow(["Gross Revenue", money(gross_revenue)])
        writer.writerow(["Net Revenue", money(net_revenue)])
        writer.writerow(["Total Students", total_students])
        writer.writerow([])
        writer.writerow(["Date", "Orders", "Revenue"])
        for row in sales_series:
            writer.writerow([row["date"], row["orders"], row["revenue"]])
        resp = HttpResponse(buf.getvalue(), content_type="text/csv")
        resp["Content-Disposition"] = f'attachment; filename="bundle-{bundle.slug}-analytics.csv"'
        return resp

    return JsonResponse(payload)


@require_GET
@super_admin
def admin_bundle_available_courses(request):
    qs = Course.objects.select_related("category_ref").all()

    q = (request.GET.get("q") or "").strip()
    if q:
        qs = qs.filter(Q(title__icontains=q) | Q(instructor_name__icontains=q) | Q(category__icontains=q))

    category_filter = (request.GET.get("category") or "").strip()
    if category_filter:
        qs = qs.filter(Q(category_ref__name__iexact=category_filter) | Q(category__iexact=category_filter))

    instructor_filter = (request.GET.get("instructor") or "").strip()
    if instructor_filter:
        qs = qs.filter(instructor_name__icontains=instructor_filter)

    status_filter = (request.GET.get("status") or "published").strip().lower()
    if status_filter == "published":
        qs = qs.filter(published=True, available=True, purchase_eligible=True)
    elif status_filter == "draft":
        qs = qs.filter(published=False)

    sort = (request.GET.get("sort") or "title").strip().lower()
    if sort == "price_asc":
        qs = qs.order_by("selling_price", "title")
    elif sort == "price_desc":
        qs = qs.order_by("-selling_price", "title")
    else:
        qs = qs.order_by("title")

    try:
        page = max(1, int(request.GET.get("page") or 1))
    except ValueError:
        page = 1
    try:
        page_size = min(100, max(6, int(request.GET.get("page_size") or 24)))
    except ValueError:
        page_size = 24

    total = qs.count()
    offset = (page - 1) * page_size
    now = timezone.now()
    results = []
    for c in qs[offset : offset + page_size]:
        price = c.current_price(now)
        results.append(
            {
                "id": c.pk,
                "slug": c.slug,
                "title": c.title,
                "category": c.category_ref.name if c.category_ref else c.category,
                "instructor_name": c.instructor_name,
                "cover_image_url": c.cover_image_url,
                "published": c.published,
                "available": c.available,
                "purchase_eligible": c.purchase_eligible,
                "eligible": bool(c.published and c.available and c.purchase_eligible and price is not None),
                "individual_price": money(price) if price is not None else None,
                "currency": c.currency,
            }
        )

    categories_list = sorted(
        {
            name
            for name in Course.objects.values_list("category", flat=True).distinct()
            if name
        }
    )
    instructors_list = sorted(
        {
            name
            for name in Course.objects.values_list("instructor_name", flat=True).distinct()
            if name
        }
    )

    return JsonResponse(
        {
            "total": total,
            "page": page,
            "page_size": page_size,
            "categories": categories_list,
            "instructors": instructors_list,
            "results": results,
        }
    )


@require_POST
@super_admin
def admin_bundle_upload_image(request):
    upload = request.FILES.get("file")
    if upload is None:
        return error("Select an image file to upload.")
    ext = os.path.splitext(upload.name or "")[1].lower()
    if ext not in ALLOWED_IMAGE_EXTS:
        return error("Unsupported image format. Allowed: PNG, JPG, JPEG, WEBP, SVG.")
    content_type = (getattr(upload, "content_type", "") or "").lower()
    if content_type and content_type not in ALLOWED_IMAGE_MIMES:
        return error("Invalid image content type.")
    if upload.size > MAX_IMAGE_BYTES:
        return error("Image size must not exceed 2 MB.")

    storage_path = f"bundle_media/{uuid.uuid4().hex}{ext}"
    saved_path = default_storage.save(storage_path, upload)
    return JsonResponse({"url": f"/api/media/{saved_path}", "storage_path": saved_path}, status=201)


# =============================================================================
# Public Bundle Catalogue, Detail & Razorpay Checkout
# =============================================================================


def _is_bundle_publicly_available(bundle, now=None):
    now = now or timezone.now()
    if bundle.status != CourseBundle.Status.PUBLISHED:
        return False
    if bundle.published_at and bundle.published_at > now:
        return False
    if _validate_publishable(bundle, now=now):
        return False
    return True


@require_GET
def public_bundles_list(request):
    _sync_due_scheduled_bundles()
    qs = CourseBundle.objects.filter(status=CourseBundle.Status.PUBLISHED).prefetch_related(
        "bundle_courses__course__category_ref"
    )
    q = (request.GET.get("q") or "").strip()
    if q:
        qs = qs.filter(
            Q(name__icontains=q)
            | Q(short_description__icontains=q)
            | Q(badge_label__icontains=q)
        )
    if (request.GET.get("featured") or "").strip().lower() in ("1", "true"):
        qs = qs.filter(featured=True)
    badge = (request.GET.get("badge") or "").strip()
    if badge:
        qs = qs.filter(badge_label__iexact=badge)

    now = timezone.now()
    bundles = []
    for b in qs:
        if not _is_bundle_publicly_available(b, now=now):
            continue
        bundles.append(_bundle_payload(b, include_admin=False, now=now))

    sort = (request.GET.get("sort") or "featured").strip().lower()
    if sort == "price_asc":
        bundles.sort(key=lambda x: Decimal(x["selling_price"] or "0.00"))
    elif sort == "price_desc":
        bundles.sort(key=lambda x: Decimal(x["selling_price"] or "0.00"), reverse=True)
    elif sort == "discount":
        bundles.sort(key=lambda x: x["discount_percent"], reverse=True)
    else:
        bundles.sort(key=lambda x: (not x["featured"], x["display_order"], x["name"]))

    resp = JsonResponse({"results": bundles})
    resp["Cache-Control"] = "no-store, max-age=0"
    return resp


def _find_public_bundle(slug):
    _sync_due_scheduled_bundles()
    bundle = (
        CourseBundle.objects.filter(status=CourseBundle.Status.PUBLISHED, slug=slug)
        .prefetch_related("bundle_courses__course__category_ref")
        .first()
    )
    if bundle is not None:
        return bundle
    for candidate in CourseBundle.objects.filter(status=CourseBundle.Status.PUBLISHED).prefetch_related(
        "bundle_courses__course__category_ref"
    ):
        if slug in (candidate.previous_slugs or []):
            return candidate
    return None


@require_GET
def public_bundle_detail(request, slug):
    bundle = _find_public_bundle(slug)
    if bundle is None or not _is_bundle_publicly_available(bundle):
        return error("Bundle not found.", 404)
    resp = JsonResponse({"bundle": _bundle_payload(bundle, include_admin=False)})
    resp["Cache-Control"] = "no-store, max-age=0"
    return resp


def _bundle_quote_calc(bundle, coupon, student, now=None):
    now = now or timezone.now()
    issues = _validate_publishable(bundle, now=now)
    if bundle.status != CourseBundle.Status.PUBLISHED or issues:
        raise ValueError("This bundle is not currently available for purchase.")

    course_rows = _bundle_course_rows(bundle, now=now)
    eligible_rows = [r for r in course_rows if r["eligible"]]
    eligible_course_ids = [r["id"] for r in eligible_rows]

    owned_ids = set(
        Enrollment.objects.filter(
            student=student,
            course_id__in=eligible_course_ids,
            active=True,
        ).values_list("course_id", flat=True)
    )
    if owned_ids and len(owned_ids) == len(eligible_course_ids):
        raise ValueError("You already own all courses included in this bundle.")

    pricing = _bundle_pricing_metrics(bundle, course_rows=course_rows, now=now)
    subtotal = pricing["selling_price_dec"]
    if subtotal is None or subtotal <= Decimal("0.00"):
        raise ValueError("Bundle pricing is not configured.")

    discount = (
        _coupon_discount(
            coupon,
            subtotal,
            student,
            now,
            courses=[bc.course for bc in bundle.bundle_courses.select_related("course").all()],
            bundle=bundle,
        )
        if coupon
        else Decimal("0.00")
    )
    try:
        tax_rate = _decimal_setting(settings.COMMERCE_TAX_RATE, "Tax rate")
    except ValueError as exc:
        raise ValueError("Checkout is temporarily unavailable.") from exc
    if tax_rate < 0 or tax_rate > 100:
        raise ValueError("Tax rate must be between 0 and 100.")
    tax = ((subtotal - discount) * tax_rate / Decimal("100")).quantize(CENT, rounding=ROUND_HALF_UP)
    total = (subtotal - discount + tax).quantize(CENT)

    return {
        "currency": bundle.currency,
        "pricing": pricing,
        "course_rows": eligible_rows,
        "owned_ids": owned_ids,
        "subtotal": subtotal,
        "discount": discount,
        "tax_rate": tax_rate,
        "tax": tax,
        "total": total,
    }


def _allocate_bundle_item_prices(eligible_rows, subtotal):
    """Allocate bundle selling price proportionally across included courses so OrderItem sums match subtotal."""
    weights = [r["_price_dec"] for r in eligible_rows]
    total_weight = sum(weights, Decimal("0.00"))
    allocated = []
    running = Decimal("0.00")
    for idx, r in enumerate(eligible_rows):
        if idx == len(eligible_rows) - 1:
            unit = max(Decimal("0.00"), (subtotal - running).quantize(CENT))
        elif total_weight > Decimal("0.00"):
            unit = ((subtotal * r["_price_dec"]) / total_weight).quantize(CENT, rounding=ROUND_HALF_UP)
            running += unit
        else:
            unit = Decimal("0.00")
        allocated.append(unit)
    return allocated


@require_POST
@authenticated_student
def bundle_checkout_quote(request, slug):
    bundle = _find_public_bundle(slug)
    if bundle is None:
        return error("Bundle not found.", 404)
    data = json_body(request) or {}
    coupon_code = data.get("coupon_code", "")
    if not isinstance(coupon_code, str) or len(coupon_code) > 40:
        return error("Enter a valid coupon code.")
    try:
        coupon = None
        if coupon_code.strip():
            coupon = Coupon.objects.filter(code=coupon_code.strip().upper()).first()
            if coupon is None:
                raise ValueError("This coupon code is invalid.")
        q = _bundle_quote_calc(bundle, coupon, request.user)
    except ValueError as exc:
        return error(str(exc), 409)

    return JsonResponse(
        {
            "currency": q["currency"],
            "test_mode": bool(getattr(settings, "PAYMENT_TEST_MODE", False)),
            "bundle": {
                "id": bundle.pk,
                "slug": bundle.slug,
                "name": bundle.name,
                "thumbnail_url": bundle.thumbnail_url,
                "original_total": q["pricing"]["original_total"],
                "selling_price": q["pricing"]["selling_price"],
                "discount_percent": q["pricing"]["discount_percent"],
            },
            "already_owned_count": len(q["owned_ids"]),
            "items": [
                {
                    "course_id": r["id"],
                    "slug": r["slug"],
                    "title": r["title"],
                    "image": r["cover_image_url"],
                    "instructor_name": r["instructor_name"],
                    "individual_price": r["individual_price"],
                    "already_owned": r["id"] in q["owned_ids"],
                    "currency": r["currency"],
                }
                for r in q["course_rows"]
            ],
            "subtotal": money(q["subtotal"]),
            "discount_amount": money(q["discount"]),
            "tax_rate": money(q["tax_rate"]),
            "tax_amount": money(q["tax"]),
            "total_amount": money(q["total"]),
            "coupon_code": coupon.code if coupon else "",
        }
    )


@require_POST
@authenticated_student
def bundle_checkout(request, slug):
    test_mode = bool(getattr(settings, "PAYMENT_TEST_MODE", False))
    if not test_mode and not payments.configured():
        return error("Online payments are not configured yet.", 503)

    bundle = _find_public_bundle(slug)
    if bundle is None:
        return error("Bundle not found.", 404)

    data = json_body(request)
    if data is None or data.get("terms_accepted") is not True:
        return error("Accept the purchase terms before continuing.")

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
        json.dumps({"bundle_id": bundle.pk, "coupon_code": coupon_code}, sort_keys=True).encode()
    ).hexdigest()

    try:
        with transaction.atomic():
            student = User.objects.select_for_update().get(pk=request.user.pk)
            bundle = CourseBundle.objects.select_for_update().get(pk=bundle.pk)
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
                            "detail": "Congratulations! Your bundle courses have been enrolled.",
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

            if Order.objects.filter(student=student, bundle=bundle, status=Order.Status.PENDING).exists():
                raise ValueError("A checkout for this bundle is already pending.")

            coupon = None
            if coupon_code:
                coupon = Coupon.objects.select_for_update().filter(code=coupon_code).first()
                if coupon is None:
                    raise ValueError("This coupon code is invalid.")

            now = timezone.now()
            q = _bundle_quote_calc(bundle, coupon, student, now=now)
            eligible_rows = q["course_rows"]
            courses_map = {
                c.pk: c
                for c in Course.objects.select_for_update().filter(pk__in=[r["id"] for r in eligible_rows])
            }
            allocated_prices = _allocate_bundle_item_prices(eligible_rows, q["subtotal"])

            order = Order.objects.create(
                student=student,
                checkout_key=checkout_key,
                request_fingerprint=fingerprint,
                status=Order.Status.TEST_SUCCESS if test_mode else Order.Status.PENDING,
                is_test_purchase=test_mode,
                currency=q["currency"],
                subtotal=q["subtotal"],
                discount_amount=q["discount"],
                tax_rate=q["tax_rate"],
                tax_amount=q["tax"],
                total_amount=q["total"],
                coupon=coupon,
                coupon_code=coupon.code if coupon else "",
                bundle=bundle,
                terms_accepted_at=now,
                paid_at=now if test_mode else None,
            )

            created_items = []
            snapshot_courses = []
            for r, unit_price in zip(eligible_rows, allocated_prices):
                course = courses_map[r["id"]]
                item = OrderItem.objects.create(
                    order=order,
                    course=course,
                    course_title=course.title,
                    unit_price=unit_price,
                    list_price=r["_price_dec"],
                    currency=course.currency,
                )
                created_items.append(item)
                snapshot_courses.append(
                    {
                        "course_id": course.pk,
                        "title": course.title,
                        "slug": course.slug,
                        "individual_price": money(r["_price_dec"]),
                    }
                )

            BundlePurchase.objects.create(
                order=order,
                bundle=bundle,
                student=student,
                bundle_name_snapshot=bundle.name,
                bundle_slug_snapshot=bundle.slug,
                original_total_snapshot=q["pricing"]["original_total_dec"],
                bundle_price_snapshot=q["subtotal"],
                discount_amount_snapshot=Decimal(q["pricing"]["discount_amount"]) + q["discount"],
                currency=q["currency"],
                included_courses_snapshot=snapshot_courses,
            )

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
                    # Preserve existing active enrollment & progress if student already owned a course
                    Enrollment.objects.get_or_create(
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
                "detail": "Congratulations! Your bundle courses have been enrolled.",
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
