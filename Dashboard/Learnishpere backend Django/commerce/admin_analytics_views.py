from datetime import timedelta
from decimal import Decimal
import secrets

from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Avg, Count, Q, Sum
from django.http import JsonResponse
from django.utils import timezone
from django.views.decorators.http import require_GET, require_http_methods

from .models import (
    Course,
    CourseLesson,
    Enrollment,
    LessonProgress,
    LiveClassAttendance,
    LiveSession,
    Order,
    StudentDailyActivity,
)
from .views import error, json_body, super_admin

User = get_user_model()


def _initials(name: str) -> str:
    parts = [p for p in (name or "").strip().split() if p]
    if not parts:
        return "ST"
    if len(parts) == 1:
        return parts[0][:2].upper()
    return (parts[0][0] + parts[1][0]).upper()


def _parse_range_days(raw: str | None) -> int:
    mapping = {"today": 1, "1d": 1, "7d": 7, "30d": 30, "90d": 90}
    return mapping.get((raw or "30d").strip().lower(), 30)


def _pct_change(current: float, previous: float) -> str:
    if previous <= 0:
        return "+100.0%" if current > 0 else "0.0%"
    diff = ((current - previous) / previous) * 100.0
    sign = "+" if diff >= 0 else ""
    return f"{sign}{diff:.1f}%"


def _student_streak_days(student_id: int, today) -> int:
    dates = set(
        StudentDailyActivity.objects.filter(
            student_id=student_id,
            date__gte=today - timedelta(days=90),
        ).values_list("date", flat=True)
    )
    streak = 0
    cursor = today
    if cursor not in dates and (today - timedelta(days=1)) in dates:
        cursor = today - timedelta(days=1)
    while cursor in dates:
        streak += 1
        cursor -= timedelta(days=1)
    return streak


def _student_progress_pct(student_id: int) -> int:
    enrolled_course_ids = list(
        Enrollment.objects.filter(student_id=student_id, active=True).values_list("course_id", flat=True)
    )
    if not enrolled_course_ids:
        return 0
    total_lessons = CourseLesson.objects.filter(module__course_id__in=enrolled_course_ids).count()
    if total_lessons == 0:
        return 0
    completed = LessonProgress.objects.filter(
        student_id=student_id,
        enrollment__course_id__in=enrolled_course_ids,
        enrollment__active=True,
        completed=True,
    ).count()
    return min(100, int(round((completed / total_lessons) * 100)))


@require_GET
@super_admin
def admin_overview(request):
    days = _parse_range_days(request.GET.get("range"))
    now = timezone.now()
    today = timezone.localdate()
    start_dt = now - timedelta(days=days)
    prev_start_dt = start_dt - timedelta(days=days)

    paid_statuses = [Order.Status.PAID]

    curr_rev = float(
        Order.objects.filter(status__in=paid_statuses, created_at__gte=start_dt).aggregate(
            total=Sum("total_amount")
        )["total"]
        or Decimal("0.00")
    )
    prev_rev = float(
        Order.objects.filter(
            status__in=paid_statuses,
            created_at__gte=prev_start_dt,
            created_at__lt=start_dt,
        ).aggregate(total=Sum("total_amount"))["total"]
        or Decimal("0.00")
    )

    total_students = User.objects.filter(role=User.Role.STUDENT, is_active=True).count()
    curr_active_students = (
        StudentDailyActivity.objects.filter(date__gte=today - timedelta(days=days - 1))
        .values("student_id")
        .distinct()
        .count()
    )
    prev_active_students = (
        StudentDailyActivity.objects.filter(
            date__gte=today - timedelta(days=(days * 2) - 1),
            date__lt=today - timedelta(days=days - 1),
        )
        .values("student_id")
        .distinct()
        .count()
    )

    curr_enrolments = Enrollment.objects.filter(active=True, enrolled_at__gte=start_dt).count()
    prev_enrolments = Enrollment.objects.filter(
        active=True,
        enrolled_at__gte=prev_start_dt,
        enrolled_at__lt=start_dt,
    ).count()

    avg_completion = int(
        round(
            LessonProgress.objects.aggregate(avg=Avg("completion_percentage"))["avg"] or 0
        )
    )

    # Revenue time-series (7 buckets across selected range)
    bucket_count = 7
    bucket_days = max(1, days // bucket_count)
    revenue_series = []
    rev_spark = []
    enr_spark = []
    act_spark = []
    for i in range(bucket_count):
        b_end = today - timedelta(days=(bucket_count - 1 - i) * bucket_days)
        b_start = b_end - timedelta(days=bucket_days - 1)
        p_end = b_start - timedelta(days=1)
        p_start = p_end - timedelta(days=bucket_days - 1)

        c_val = float(
            Order.objects.filter(
                status__in=paid_statuses,
                created_at__date__gte=b_start,
                created_at__date__lte=b_end,
            ).aggregate(total=Sum("total_amount"))["total"]
            or 0
        )
        p_val = float(
            Order.objects.filter(
                status__in=paid_statuses,
                created_at__date__gte=p_start,
                created_at__date__lte=p_end,
            ).aggregate(total=Sum("total_amount"))["total"]
            or 0
        )
        e_val = Enrollment.objects.filter(
            active=True,
            enrolled_at__date__gte=b_start,
            enrolled_at__date__lte=b_end,
        ).count()
        a_val = (
            StudentDailyActivity.objects.filter(date__gte=b_start, date__lte=b_end)
            .values("student_id")
            .distinct()
            .count()
        )
        revenue_series.append(
            {
                "day": b_end.strftime("%d %b"),
                "current": round(c_val, 2),
                "previous": round(p_val, 2),
            }
        )
        rev_spark.append(round(c_val, 2))
        enr_spark.append(e_val)
        act_spark.append(a_val)

    # Engagement pulse (today)
    active_today = (
        StudentDailyActivity.objects.filter(date=today).values("student_id").distinct().count()
    )
    engaged_pct = min(100, int(round((active_today / max(1, total_students)) * 100))) if total_students else 0
    avg_watch_sec = (
        StudentDailyActivity.objects.filter(date=today).aggregate(avg=Avg("watch_time_seconds"))["avg"] or 0
    )
    lessons_today = (
        StudentDailyActivity.objects.filter(date=today).aggregate(total=Sum("lessons_completed"))["total"] or 0
    )

    # Top students for overview table
    top_students = []
    for stu in User.objects.filter(role=User.Role.STUDENT).order_by("-last_login", "-date_joined")[:6]:
        courses_cnt = Enrollment.objects.filter(student=stu, active=True).count()
        last_act = StudentDailyActivity.objects.filter(student=stu).order_by("-date").first()
        top_students.append(
            {
                "id": stu.pk,
                "name": stu.full_name or stu.email,
                "initials": _initials(stu.full_name or stu.email),
                "courses": courses_cnt,
                "streak": _student_streak_days(stu.pk, today),
                "progress": _student_progress_pct(stu.pk),
                "active": last_act.date.strftime("%d %b %Y") if last_act else (stu.last_login.strftime("%d %b %Y") if stu.last_login else "Never"),
            }
        )

    return JsonResponse(
        {
            "kpis": {
                "total_revenue": round(curr_rev, 2),
                "revenue_change": _pct_change(curr_rev, prev_rev),
                "revenue_spark": rev_spark,
                "active_students": curr_active_students or total_students,
                "active_students_change": _pct_change(curr_active_students, prev_active_students),
                "active_students_spark": act_spark,
                "course_enrolments": curr_enrolments,
                "enrolments_change": _pct_change(curr_enrolments, prev_enrolments),
                "enrolments_spark": enr_spark,
                "avg_completion": avg_completion,
            },
            "revenue_series": revenue_series,
            "engagement_pulse": {
                "engaged_pct": engaged_pct,
                "active_today": active_today,
                "avg_minutes": int(round(avg_watch_sec / 60)),
                "lessons_today": lessons_today,
            },
            "top_students": top_students,
        }
    )


@require_GET
@super_admin
def admin_analytics(request):
    days = _parse_range_days(request.GET.get("range"))
    now = timezone.now()
    today = timezone.localdate()
    start_dt = now - timedelta(days=days)

    paid_orders = Order.objects.filter(status=Order.Status.PAID, created_at__gte=start_dt)
    gross_revenue = float(paid_orders.aggregate(total=Sum("total_amount"))["total"] or 0)
    paid_count = paid_orders.count()
    active_enrollments = Enrollment.objects.filter(active=True).count()
    avg_progress = int(round(LessonProgress.objects.aggregate(avg=Avg("completion_percentage"))["avg"] or 0))

    total_att = LiveClassAttendance.objects.count()
    present_att = LiveClassAttendance.objects.filter(
        attendance_status__in=[LiveClassAttendance.AttendanceStatus.PRESENT, LiveClassAttendance.AttendanceStatus.LATE]
    ).count()
    live_attendance_rate = int(round((present_att / total_att) * 100)) if total_att else 0

    daily_series = []
    bucket_count = 7
    bucket_days = max(1, days // bucket_count)
    for i in range(bucket_count):
        b_end = today - timedelta(days=(bucket_count - 1 - i) * bucket_days)
        b_start = b_end - timedelta(days=bucket_days - 1)
        rev = float(
            Order.objects.filter(
                status=Order.Status.PAID,
                created_at__date__gte=b_start,
                created_at__date__lte=b_end,
            ).aggregate(total=Sum("total_amount"))["total"]
            or 0
        )
        enr = Enrollment.objects.filter(
            active=True,
            enrolled_at__date__gte=b_start,
            enrolled_at__date__lte=b_end,
        ).count()
        daily_series.append({"label": b_end.strftime("%d %b"), "revenue": round(rev, 2), "enrolments": enr})

    top_courses = []
    for course in Course.objects.all().order_by("-created_at")[:10]:
        enr_count = Enrollment.objects.filter(course=course, active=True).count()
        c_rev = float(
            course.order_items.filter(order__status=Order.Status.PAID).aggregate(total=Sum("unit_price"))["total"] or 0
        )
        c_prog = int(
            round(
                LessonProgress.objects.filter(enrollment__course=course, enrollment__active=True).aggregate(
                    avg=Avg("completion_percentage")
                )["avg"]
                or 0
            )
        )
        top_courses.append(
            {
                "id": course.pk,
                "title": course.title,
                "category": course.category,
                "enrollments": enr_count,
                "revenue": round(c_rev, 2),
                "avg_progress": c_prog,
            }
        )
    top_courses.sort(key=lambda x: (x["enrollments"], x["revenue"]), reverse=True)

    live_summary = {
        "total": LiveSession.objects.count(),
        "live": LiveSession.objects.filter(status=LiveSession.Status.LIVE).count(),
        "completed": LiveSession.objects.filter(status=LiveSession.Status.COMPLETED).count(),
        "scheduled": LiveSession.objects.filter(status__in=[LiveSession.Status.SCHEDULED, LiveSession.Status.RESCHEDULED]).count(),
    }

    return JsonResponse(
        {
            "summary": {
                "gross_revenue": round(gross_revenue, 2),
                "paid_orders": paid_count,
                "active_enrollments": active_enrollments,
                "avg_completion": avg_progress,
                "live_attendance_rate": live_attendance_rate,
            },
            "daily_series": daily_series,
            "top_courses": top_courses[:6],
            "live_summary": live_summary,
        }
    )


@require_http_methods(["GET", "POST"])
@super_admin
def admin_students_list(request):
    if request.method == "POST":
        data = json_body(request) or {}
        full_name = str(data.get("full_name") or "").strip()[:150]
        email = str(data.get("email") or "").strip().lower()
        password = str(data.get("password") or "").strip() or secrets.token_urlsafe(12)
        course_id = data.get("course_id")

        if not full_name or not email or "@" not in email:
            return error("Valid full name and email are required.")
        if User.objects.filter(email__iexact=email).exists():
            return error("A user with this email already exists.", 409)

        with transaction.atomic():
            stu = User.objects.create_user(
                email=email,
                password=password,
                full_name=full_name,
                role=User.Role.STUDENT,
                is_active=True,
            )
            if course_id:
                course = Course.objects.filter(pk=course_id).first()
                if course:
                    Enrollment.objects.get_or_create(student=stu, course=course, defaults={"active": True})

        return JsonResponse(
            {
                "student": {
                    "id": stu.pk,
                    "full_name": stu.full_name,
                    "email": stu.email,
                    "initials": _initials(stu.full_name or stu.email),
                    "is_active": stu.is_active,
                    "courses_count": Enrollment.objects.filter(student=stu, active=True).count(),
                    "total_spent": 0.0,
                    "streak_days": 0,
                    "avg_progress": 0,
                    "last_active": "Just added",
                }
            },
            status=201,
        )

    q = (request.GET.get("q") or "").strip()
    status_filter = (request.GET.get("status") or "").strip().lower()
    today = timezone.localdate()

    qs = User.objects.filter(role=User.Role.STUDENT).order_by("-date_joined")
    if q:
        qs = qs.filter(Q(full_name__icontains=q) | Q(email__icontains=q))
    if status_filter == "active":
        qs = qs.filter(is_active=True)
    elif status_filter == "inactive":
        qs = qs.filter(is_active=False)

    rows = []
    for stu in qs[:100]:
        courses_cnt = Enrollment.objects.filter(student=stu, active=True).count()
        spent = float(
            Order.objects.filter(student=stu, status=Order.Status.PAID).aggregate(total=Sum("total_amount"))["total"] or 0
        )
        last_act = StudentDailyActivity.objects.filter(student=stu).order_by("-date").first()
        rows.append(
            {
                "id": stu.pk,
                "full_name": stu.full_name or stu.email,
                "email": stu.email,
                "initials": _initials(stu.full_name or stu.email),
                "is_active": stu.is_active,
                "date_joined": stu.date_joined.strftime("%b %Y"),
                "courses_count": courses_cnt,
                "total_spent": round(spent, 2),
                "streak_days": _student_streak_days(stu.pk, today),
                "avg_progress": _student_progress_pct(stu.pk),
                "last_active": last_act.date.strftime("%d %b %Y") if last_act else (stu.last_login.strftime("%d %b %Y") if stu.last_login else "Never"),
            }
        )

    active_today = StudentDailyActivity.objects.filter(date=today).values("student_id").distinct().count()
    lessons_today = StudentDailyActivity.objects.filter(date=today).aggregate(total=Sum("lessons_completed"))["total"] or 0
    missed_live = LiveClassAttendance.objects.filter(attendance_status=LiveClassAttendance.AttendanceStatus.ABSENT).count()
    yesterday_active = set(StudentDailyActivity.objects.filter(date=today - timedelta(days=1)).values_list("student_id", flat=True))
    today_active = set(StudentDailyActivity.objects.filter(date=today).values_list("student_id", flat=True))
    at_risk_streaks = len(yesterday_active - today_active)

    return JsonResponse(
        {
            "kpis": {
                "total_students": User.objects.filter(role=User.Role.STUDENT).count(),
                "active_today": active_today,
                "at_risk_streaks": at_risk_streaks,
                "lessons_today": lessons_today,
                "missed_live_classes": missed_live,
            },
            "results": rows,
        }
    )


@require_http_methods(["GET", "PATCH"])
@super_admin
def admin_student_detail(request, student_id):
    stu = User.objects.filter(pk=student_id, role=User.Role.STUDENT).first()
    if stu is None:
        return error("Student not found.", 404)

    if request.method == "PATCH":
        data = json_body(request) or {}
        if "is_active" in data:
            stu.is_active = bool(data["is_active"])
            stu.save(update_fields=["is_active"])
        return JsonResponse({"id": stu.pk, "is_active": stu.is_active})

    today = timezone.localdate()
    enrollments = Enrollment.objects.filter(student=stu, active=True).select_related("course")
    courses_data = []
    for enr in enrollments:
        total_lessons = CourseLesson.objects.filter(module__course=enr.course).count()
        completed_lessons = LessonProgress.objects.filter(enrollment=enr, completed=True).count()
        pct = min(100, int(round((completed_lessons / total_lessons) * 100))) if total_lessons else 0
        courses_data.append({"id": enr.course_id, "title": enr.course.title, "progress": pct})

    orders_data = [
        {
            "id": str(o.id),
            "status": o.status,
            "total_amount": float(o.total_amount),
            "currency": o.currency,
            "created_at": o.created_at.strftime("%d %b %Y"),
        }
        for o in Order.objects.filter(student=stu).order_by("-created_at")[:15]
    ]

    activity_data = [
        {
            "date": a.date.strftime("%d %b %Y"),
            "minutes": int(round(a.watch_time_seconds / 60)),
            "lessons_completed": a.lessons_completed,
        }
        for a in StudentDailyActivity.objects.filter(student=stu).order_by("-date")[:15]
    ]

    spent = float(
        Order.objects.filter(student=stu, status=Order.Status.PAID).aggregate(total=Sum("total_amount"))["total"] or 0
    )

    return JsonResponse(
        {
            "student": {
                "id": stu.pk,
                "full_name": stu.full_name or stu.email,
                "email": stu.email,
                "initials": _initials(stu.full_name or stu.email),
                "is_active": stu.is_active,
                "member_since": stu.date_joined.strftime("%b %Y"),
                "progress": _student_progress_pct(stu.pk),
                "streak": _student_streak_days(stu.pk, today),
                "total_spent": round(spent, 2),
                "courses": courses_data,
                "orders": orders_data,
                "activities": activity_data,
            }
        }
    )
