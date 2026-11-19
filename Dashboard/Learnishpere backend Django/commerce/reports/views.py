from django.contrib.auth import get_user_model
from django.http import JsonResponse
from django.views.decorators.http import require_GET

from ..models import Course
from ..views import error, super_admin
from .exports import generate_pdf_report, stream_csv_report
from .filters import parse_report_filters
from .services import (
    get_attendance_report,
    get_notifications_report,
    get_overview_report,
    get_revenue_report,
    get_student_progress_report,
)

User = get_user_model()


def _pagination_params(request) -> tuple[int, int]:
    try:
        page = max(1, int(request.GET.get("page") or 1))
    except ValueError:
        page = 1
    try:
        page_size = min(100, max(5, int(request.GET.get("page_size") or 15)))
    except ValueError:
        page_size = 15
    return page, page_size


@require_GET
@super_admin
def report_options(request):
    courses = [{"id": c.pk, "title": c.title, "category": c.category} for c in Course.objects.all().order_by("title")]
    categories = sorted({c["category"] for c in courses if c["category"]})
    instructors = [
        {"id": u.pk, "name": u.full_name or u.email}
        for u in User.objects.filter(role=User.Role.INSTRUCTOR, is_active=True).order_by("full_name")
    ]
    return JsonResponse({"courses": courses, "categories": categories, "instructors": instructors})


@require_GET
@super_admin
def report_overview(request):
    filters, err = parse_report_filters(request)
    if err or filters is None:
        return error(err or "Invalid filters.")
    return JsonResponse(get_overview_report(filters))


@require_GET
@super_admin
def report_revenue(request):
    filters, err = parse_report_filters(request)
    if err or filters is None:
        return error(err or "Invalid filters.")
    page, page_size = _pagination_params(request)
    return JsonResponse(get_revenue_report(filters, page=page, page_size=page_size))


@require_GET
@super_admin
def report_student_progress(request):
    filters, err = parse_report_filters(request)
    if err or filters is None:
        return error(err or "Invalid filters.")
    page, page_size = _pagination_params(request)
    q = (request.GET.get("q") or "").strip()
    return JsonResponse(get_student_progress_report(filters, q=q, page=page, page_size=page_size))


@require_GET
@super_admin
def report_attendance(request):
    filters, err = parse_report_filters(request)
    if err or filters is None:
        return error(err or "Invalid filters.")
    page, page_size = _pagination_params(request)
    return JsonResponse(get_attendance_report(filters, page=page, page_size=page_size))


@require_GET
@super_admin
def report_notifications(request):
    filters, err = parse_report_filters(request)
    if err or filters is None:
        return error(err or "Invalid filters.")
    page, page_size = _pagination_params(request)
    return JsonResponse(get_notifications_report(filters, page=page, page_size=page_size))


@require_GET
@super_admin
def report_export_csv(request):
    filters, err = parse_report_filters(request)
    if err or filters is None:
        return error(err or "Invalid filters.")
    report_type = (request.GET.get("report_type") or "overview").strip().lower()
    if report_type not in ("overview", "revenue", "student_progress", "attendance", "notifications"):
        return error("Invalid report_type.")
    return stream_csv_report(report_type, filters)


@require_GET
@super_admin
def report_export_pdf(request):
    filters, err = parse_report_filters(request)
    if err or filters is None:
        return error(err or "Invalid filters.")
    report_type = (request.GET.get("report_type") or "overview").strip().lower()
    if report_type not in ("overview", "revenue", "student_progress", "attendance", "notifications"):
        return error("Invalid report_type.")
    return generate_pdf_report(report_type, filters)
