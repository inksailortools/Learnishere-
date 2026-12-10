import json
import re
from datetime import timedelta
from decimal import Decimal, InvalidOperation

from django.db import transaction
from django.db.models import Count, Q, Sum
from django.db.models.functions import TruncDate
from django.http import JsonResponse
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from django.views.decorators.http import require_GET, require_http_methods, require_POST

from .models import (
    Category,
    Coupon,
    CouponAuditLog,
    CouponRedemption,
    Course,
    CourseBundle,
    Order,
)
from .views import CENT, error, json_body, money, super_admin


def _parse_decimal(value, name):
    if value in (None, ""):
        return None
    try:
        dec = Decimal(str(value))
        if dec <= 0:
            raise ValueError(f"{name} must be greater than zero.")
        return dec.quantize(CENT)
    except (InvalidOperation, TypeError):
        raise ValueError(f"Enter a valid {name}.")


def _parse_dt(raw, name):
    if not raw:
        return None
    if isinstance(raw, str):
        parsed = parse_datetime(raw)
        if parsed is None:
            raise ValueError(f"Invalid date format for {name}.")
        if timezone.is_naive(parsed):
            parsed = timezone.make_aware(parsed)
        return parsed
    return raw


def _get_coupon_status(coupon, now):
    if coupon.is_archived:
        return "Archived"
    if not coupon.is_active:
        return "Inactive"
    if coupon.starts_at and coupon.starts_at > now:
        return "Scheduled"
    if coupon.expires_at and coupon.expires_at <= now:
        return "Expired"
    if coupon.max_uses is not None:
        uses = coupon.redemptions.count()
        if uses >= coupon.max_uses:
            return "Exhausted"
    return "Active"


def _serialize_coupon(coupon, now=None):
    if now is None:
        now = timezone.now()

    redemptions = coupon.redemptions.all()
    redemptions_count = redemptions.count()
    total_discount_given = redemptions.aggregate(s=Sum("discount_amount"))["s"] or Decimal("0.00")
    total_revenue_attributed = redemptions.aggregate(s=Sum("order_total"))["s"] or Decimal("0.00")

    return {
        "id": coupon.pk,
        "code": coupon.code,
        "discount_type": coupon.discount_type,
        "discount_value": money(coupon.discount_value),
        "currency": coupon.currency,
        "starts_at": coupon.starts_at.isoformat() if coupon.starts_at else None,
        "expires_at": coupon.expires_at.isoformat() if coupon.expires_at else None,
        "max_uses": coupon.max_uses,
        "max_uses_per_user": coupon.max_uses_per_user,
        "min_order_amount": money(coupon.min_order_amount) if coupon.min_order_amount else None,
        "max_discount_amount": money(coupon.max_discount_amount) if coupon.max_discount_amount else None,
        "new_students_only": coupon.new_students_only,
        "is_active": coupon.is_active,
        "is_archived": coupon.is_archived,
        "status_label": _get_coupon_status(coupon, now),
        "redemptions_count": redemptions_count,
        "total_discount_given": money(total_discount_given),
        "total_revenue_attributed": money(total_revenue_attributed),
        "applicable_course_ids": list(coupon.applicable_courses.values_list("id", flat=True)),
        "applicable_bundle_ids": list(coupon.applicable_bundles.values_list("id", flat=True)),
        "applicable_category_ids": list(coupon.applicable_categories.values_list("id", flat=True)),
        "applicable_courses_count": coupon.applicable_courses.count(),
        "applicable_bundles_count": coupon.applicable_bundles.count(),
        "applicable_categories_count": coupon.applicable_categories.count(),
        "created_at": coupon.created_at.isoformat() if coupon.created_at else None,
        "updated_at": coupon.updated_at.isoformat() if hasattr(coupon, "updated_at") and coupon.updated_at else None,
    }


@require_http_methods(["GET", "POST"])
@super_admin
def admin_coupon_list(request):
    now = timezone.now()

    if request.method == "POST":
        data = json_body(request)
        if data is None:
            return error("Invalid JSON payload.")

        code = str(data.get("code", "")).strip().upper()
        if not code or len(code) > 40:
            return error("Enter a valid coupon code (1-40 characters).")
        if not re.match(r"^[A-Z0-9_\-]+$", code):
            return error("Coupon code can only contain uppercase letters, numbers, hyphens, and underscores.")

        if Coupon.objects.filter(code=code).exists():
            return error(f"A coupon with code '{code}' already exists.")

        discount_type = data.get("discount_type")
        if discount_type not in (Coupon.DiscountType.PERCENT, Coupon.DiscountType.FIXED):
            return error("Discount type must be 'percent' or 'fixed'.")

        try:
            discount_value = _parse_decimal(data.get("discount_value"), "discount value")
            if discount_value is None:
                return error("Discount value is required.")
            if discount_type == Coupon.DiscountType.PERCENT and discount_value > 100:
                return error("Percentage discount cannot exceed 100%.")

            min_order_amount = _parse_decimal(data.get("min_order_amount"), "minimum order amount")
            max_discount_amount = _parse_decimal(data.get("max_discount_amount"), "maximum discount amount")
            starts_at = _parse_dt(data.get("starts_at"), "starts at")
            expires_at = _parse_dt(data.get("expires_at"), "expires at")

            if starts_at and expires_at and starts_at >= expires_at:
                return error("Expiry date must be after the start date.")

            max_uses = data.get("max_uses")
            if max_uses not in (None, ""):
                max_uses = int(max_uses)
                if max_uses < 1:
                    return error("Max uses must be at least 1.")

            max_uses_per_user = data.get("max_uses_per_user")
            if max_uses_per_user not in (None, ""):
                max_uses_per_user = int(max_uses_per_user)
                if max_uses_per_user < 1:
                    return error("Max uses per student must be at least 1.")

            new_students_only = bool(data.get("new_students_only", False))
            is_active = bool(data.get("is_active", True))

            with transaction.atomic():
                coupon = Coupon.objects.create(
                    code=code,
                    discount_type=discount_type,
                    discount_value=discount_value,
                    currency="INR",
                    starts_at=starts_at,
                    expires_at=expires_at,
                    max_uses=max_uses,
                    max_uses_per_user=max_uses_per_user,
                    min_order_amount=min_order_amount,
                    max_discount_amount=max_discount_amount,
                    new_students_only=new_students_only,
                    is_active=is_active,
                    is_archived=False,
                )

                # Link specific targets if provided
                course_ids = data.get("applicable_course_ids") or []
                if course_ids:
                    coupon.applicable_courses.set(Course.objects.filter(id__in=course_ids))

                bundle_ids = data.get("applicable_bundle_ids") or []
                if bundle_ids:
                    coupon.applicable_bundles.set(CourseBundle.objects.filter(id__in=bundle_ids))

                category_ids = data.get("applicable_category_ids") or []
                if category_ids:
                    coupon.applicable_categories.set(Category.objects.filter(id__in=category_ids))

                CouponAuditLog.objects.create(
                    coupon=coupon,
                    actor=request.user,
                    action="created",
                    details={
                        "code": code,
                        "discount_type": discount_type,
                        "discount_value": str(discount_value),
                    },
                    ip_address=request.META.get("REMOTE_ADDR"),
                )

            return JsonResponse({"coupon": _serialize_coupon(coupon, now)}, status=201)
        except ValueError as exc:
            return error(str(exc))

    # GET: List with filtering and search
    qs = Coupon.objects.prefetch_related(
        "redemptions", "applicable_courses", "applicable_bundles", "applicable_categories"
    )

    search = request.GET.get("search", "").strip()
    if search:
        qs = qs.filter(code__icontains=search)

    status_filter = request.GET.get("status", "all").strip().lower()
    if status_filter == "active":
        qs = qs.filter(is_active=True, is_archived=False).filter(
            Q(starts_at__isnull=True) | Q(starts_at__lte=now)
        ).filter(
            Q(expires_at__isnull=True) | Q(expires_at__gt=now)
        )
    elif status_filter == "inactive":
        qs = qs.filter(is_active=False, is_archived=False)
    elif status_filter == "expired":
        qs = qs.filter(expires_at__lte=now, is_archived=False)
    elif status_filter == "scheduled":
        qs = qs.filter(starts_at__gt=now, is_archived=False)
    elif status_filter == "archived":
        qs = qs.filter(is_archived=True)
    elif status_filter != "all":
        # default to excluding archived if not explicitly requested
        qs = qs.filter(is_archived=False)

    ordering = request.GET.get("ordering", "-created_at")
    if ordering in ("created_at", "-created_at", "code", "-code", "discount_value", "-discount_value"):
        qs = qs.order_by(ordering)
    else:
        qs = qs.order_by("-created_at")

    results = [_serialize_coupon(c, now) for c in qs]
    return JsonResponse({"results": results, "count": len(results)})


@require_http_methods(["GET", "PATCH", "DELETE"])
@super_admin
def admin_coupon_detail(request, coupon_id):
    now = timezone.now()
    coupon = (
        Coupon.objects.prefetch_related(
            "redemptions__student",
            "applicable_courses",
            "applicable_bundles",
            "applicable_categories",
            "audit_logs__actor",
        )
        .filter(pk=coupon_id)
        .first()
    )
    if not coupon:
        return error("Coupon not found.", 404)

    if request.method == "GET":
        serialized = _serialize_coupon(coupon, now)
        # Include detailed redemptions list
        recent_redemptions = [
            {
                "id": r.id,
                "student_name": r.student.full_name or r.student.email,
                "student_email": r.student.email,
                "order_id": str(r.order_id),
                "discount_amount": money(r.discount_amount),
                "order_total": money(r.order_total),
                "created_at": r.created_at.isoformat(),
            }
            for r in coupon.redemptions.select_related("student").order_by("-created_at")[:25]
        ]
        serialized["recent_redemptions"] = recent_redemptions
        serialized["audit_logs"] = [
            {
                "action": log.action,
                "actor": log.actor.email if log.actor else "System",
                "details": log.details,
                "created_at": log.created_at.isoformat(),
            }
            for log in coupon.audit_logs.select_related("actor")[:15]
        ]
        return JsonResponse({"coupon": serialized})

    if request.method == "PATCH":
        data = json_body(request)
        if data is None:
            return error("Invalid JSON payload.")

        changes = {}
        try:
            with transaction.atomic():
                if "code" in data:
                    new_code = str(data["code"]).strip().upper()
                    if not new_code or len(new_code) > 40:
                        return error("Coupon code must be between 1 and 40 characters.")
                    if Coupon.objects.filter(code=new_code).exclude(pk=coupon.pk).exists():
                        return error(f"Code '{new_code}' is already used by another coupon.")
                    if coupon.code != new_code:
                        changes["code"] = {"from": coupon.code, "to": new_code}
                        coupon.code = new_code

                if "discount_type" in data:
                    dtype = data["discount_type"]
                    if dtype not in (Coupon.DiscountType.PERCENT, Coupon.DiscountType.FIXED):
                        return error("Invalid discount type.")
                    if coupon.discount_type != dtype:
                        changes["discount_type"] = {"from": coupon.discount_type, "to": dtype}
                        coupon.discount_type = dtype

                if "discount_value" in data:
                    dval = _parse_decimal(data["discount_value"], "discount value")
                    if dval is None:
                        return error("Discount value is required.")
                    if coupon.discount_type == Coupon.DiscountType.PERCENT and dval > 100:
                        return error("Percentage discount cannot exceed 100%.")
                    if coupon.discount_value != dval:
                        changes["discount_value"] = {"from": str(coupon.discount_value), "to": str(dval)}
                        coupon.discount_value = dval

                if "starts_at" in data:
                    starts = _parse_dt(data["starts_at"], "starts at")
                    coupon.starts_at = starts
                    changes["starts_at"] = starts.isoformat() if starts else None

                if "expires_at" in data:
                    expires = _parse_dt(data["expires_at"], "expires at")
                    coupon.expires_at = expires
                    changes["expires_at"] = expires.isoformat() if expires else None

                if coupon.starts_at and coupon.expires_at and coupon.starts_at >= coupon.expires_at:
                    return error("Expiry date must be after the start date.")

                if "max_uses" in data:
                    mu = data["max_uses"]
                    coupon.max_uses = int(mu) if mu not in (None, "") else None
                    changes["max_uses"] = coupon.max_uses

                if "max_uses_per_user" in data:
                    mupu = data["max_uses_per_user"]
                    coupon.max_uses_per_user = int(mupu) if mupu not in (None, "") else None
                    changes["max_uses_per_user"] = coupon.max_uses_per_user

                if "min_order_amount" in data:
                    coupon.min_order_amount = _parse_decimal(data["min_order_amount"], "minimum order amount")
                    changes["min_order_amount"] = str(coupon.min_order_amount) if coupon.min_order_amount else None

                if "max_discount_amount" in data:
                    coupon.max_discount_amount = _parse_decimal(data["max_discount_amount"], "maximum discount amount")
                    changes["max_discount_amount"] = str(coupon.max_discount_amount) if coupon.max_discount_amount else None

                if "new_students_only" in data:
                    coupon.new_students_only = bool(data["new_students_only"])
                    changes["new_students_only"] = coupon.new_students_only

                if "is_active" in data:
                    coupon.is_active = bool(data["is_active"])
                    changes["is_active"] = coupon.is_active

                if "is_archived" in data:
                    coupon.is_archived = bool(data["is_archived"])
                    changes["is_archived"] = coupon.is_archived

                coupon.save()

                if "applicable_course_ids" in data:
                    c_ids = data["applicable_course_ids"] or []
                    coupon.applicable_courses.set(Course.objects.filter(id__in=c_ids))
                    changes["applicable_course_ids"] = c_ids

                if "applicable_bundle_ids" in data:
                    b_ids = data["applicable_bundle_ids"] or []
                    coupon.applicable_bundles.set(CourseBundle.objects.filter(id__in=b_ids))
                    changes["applicable_bundle_ids"] = b_ids

                if "applicable_category_ids" in data:
                    cat_ids = data["applicable_category_ids"] or []
                    coupon.applicable_categories.set(Category.objects.filter(id__in=cat_ids))
                    changes["applicable_category_ids"] = cat_ids

                CouponAuditLog.objects.create(
                    coupon=coupon,
                    actor=request.user,
                    action="updated",
                    details=changes,
                    ip_address=request.META.get("REMOTE_ADDR"),
                )

            return JsonResponse({"coupon": _serialize_coupon(coupon, now)})
        except ValueError as exc:
            return error(str(exc))

    if request.method == "DELETE":
        # Check if coupon has redemptions or historical orders
        has_redemptions = coupon.redemptions.exists()
        has_orders = Order.objects.filter(coupon=coupon).exists()

        if has_redemptions or has_orders:
            # Safe archive (soft delete) to preserve financial integrity
            coupon.is_archived = True
            coupon.is_active = False
            coupon.save(update_fields=("is_archived", "is_active", "updated_at"))

            CouponAuditLog.objects.create(
                coupon=coupon,
                actor=request.user,
                action="archived",
                details={"reason": "Archived due to historical order references."},
                ip_address=request.META.get("REMOTE_ADDR"),
            )
            return JsonResponse({
                "message": f"Coupon '{coupon.code}' has historical financial records and was safely archived.",
                "archived": True,
            })
        else:
            # Completely safe to permanently delete since no orders reference it
            code = coupon.code
            coupon.delete()
            return JsonResponse({
                "message": f"Coupon '{code}' was permanently deleted.",
                "deleted": True,
            })


@require_GET
@super_admin
def admin_coupon_analytics(request):
    now = timezone.now()
    total_coupons = Coupon.objects.count()
    active_coupons = Coupon.objects.filter(is_active=True, is_archived=False).filter(
        Q(starts_at__isnull=True) | Q(starts_at__lte=now)
    ).filter(
        Q(expires_at__isnull=True) | Q(expires_at__gt=now)
    ).count()
    expired_coupons = Coupon.objects.filter(expires_at__lte=now, is_archived=False).count()
    archived_coupons = Coupon.objects.filter(is_archived=True).count()

    total_redemptions = CouponRedemption.objects.count()
    aggregates = CouponRedemption.objects.aggregate(
        total_discount=Sum("discount_amount"),
        total_revenue=Sum("order_total"),
    )
    total_discount_amount = aggregates["total_discount"] or Decimal("0.00")
    total_attributed_revenue = aggregates["total_revenue"] or Decimal("0.00")

    # Top performing coupons
    top_coupons = (
        Coupon.objects.annotate(
            redemption_count=Count("redemptions"),
            total_savings=Sum("redemptions__discount_amount"),
            total_sales=Sum("redemptions__order_total"),
        )
        .filter(redemption_count__gt=0)
        .order_by("-redemption_count")[:10]
    )
    top_coupons_data = [
        {
            "id": c.pk,
            "code": c.code,
            "discount_type": c.discount_type,
            "discount_value": money(c.discount_value),
            "redemption_count": c.redemption_count,
            "total_savings": money(c.total_savings or Decimal("0.00")),
            "total_sales": money(c.total_sales or Decimal("0.00")),
            "is_active": c.is_active,
        }
        for c in top_coupons
    ]

    # Recent redemptions log (last 50)
    recent_qs = CouponRedemption.objects.select_related("coupon", "student", "order").order_by("-created_at")[:50]
    recent_redemptions = [
        {
            "id": r.id,
            "coupon_code": r.coupon.code,
            "student_name": r.student.full_name or r.student.email,
            "student_email": r.student.email,
            "order_id": str(r.order_id),
            "discount_amount": money(r.discount_amount),
            "order_total": money(r.order_total),
            "created_at": r.created_at.isoformat(),
        }
        for r in recent_qs
    ]

    # 30-day daily trends
    thirty_days_ago = now - timedelta(days=30)
    daily_trends = (
        CouponRedemption.objects.filter(created_at__gte=thirty_days_ago)
        .annotate(date=TruncDate("created_at"))
        .values("date")
        .annotate(
            count=Count("id"),
            savings=Sum("discount_amount"),
            revenue=Sum("order_total"),
        )
        .order_by("date")
    )
    trends_data = [
        {
            "date": t["date"].isoformat(),
            "count": t["count"],
            "savings": money(t["savings"] or Decimal("0.00")),
            "revenue": money(t["revenue"] or Decimal("0.00")),
        }
        for t in daily_trends
    ]

    return JsonResponse({
        "overview": {
            "total_coupons": total_coupons,
            "active_coupons": active_coupons,
            "expired_coupons": expired_coupons,
            "archived_coupons": archived_coupons,
            "total_redemptions": total_redemptions,
            "total_discount_amount": money(total_discount_amount),
            "total_attributed_revenue": money(total_attributed_revenue),
        },
        "top_coupons": top_coupons_data,
        "recent_redemptions": recent_redemptions,
        "daily_trends": trends_data,
    })
