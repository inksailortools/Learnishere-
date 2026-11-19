from decimal import Decimal
from typing import Any

from django.contrib.auth import get_user_model
from django.db.models import Avg, Count, Q, Sum
from django.db.models.functions import Coalesce, TruncDate
from django.utils import timezone

from ..models import (
    Certificate,
    Course,
    CourseLesson,
    Enrollment,
    LessonProgress,
    LiveClassAttendance,
    LiveSession,
    NotificationCampaign,
    NotificationDelivery,
    Order,
    OrderItem,
    Refund,
    StudentDailyActivity,
)
from .filters import ReportFilters

User = get_user_model()

COLLECTED_ORDER_STATUSES = [
    Order.Status.PAID,
    Order.Status.PARTIALLY_REFUNDED,
    Order.Status.REFUNDED,
]


def _f(val: Decimal | int | float | None) -> float:
    return float(round(Decimal(str(val or 0)), 2))


def _growth(current: Decimal | float | int, previous: Decimal | float | int) -> dict[str, Any] | None:
    c = Decimal(str(current or 0))
    p = Decimal(str(previous or 0))
    if p == 0:
        return None
    diff = c - p
    pct = round(float((diff / p) * Decimal("100")), 2)
    return {
        "current": float(c),
        "previous": float(p),
        "change": float(diff),
        "pct": pct,
        "trend": "up" if diff >= 0 else "down",
    }


def _apply_dt(qs, field: str, start_dt, end_dt):
    if start_dt:
        qs = qs.filter(**{f"{field}__gte": start_dt})
    if end_dt:
        qs = qs.filter(**{f"{field}__lte": end_dt})
    return qs


def _filtered_orders(filters: ReportFilters, start_dt=None, end_dt=None):
    qs = Order.objects.all()
    if start_dt or end_dt:
        qs = _apply_dt(qs, "created_at", start_dt, end_dt)
    if filters.course_id:
        qs = qs.filter(items__course_id=filters.course_id).distinct()
    if filters.category:
        qs = qs.filter(items__course__category__iexact=filters.category).distinct()
    if filters.student_id:
        qs = qs.filter(student_id=filters.student_id)
    if filters.status and filters.status in Order.Status.values:
        qs = qs.filter(status=filters.status)
    return qs


def _filtered_enrollments(filters: ReportFilters, start_dt=None, end_dt=None):
    qs = Enrollment.objects.select_related("student", "course")
    if start_dt or end_dt:
        qs = _apply_dt(qs, "enrolled_at", start_dt, end_dt)
    if filters.course_id:
        qs = qs.filter(course_id=filters.course_id)
    if filters.category:
        qs = qs.filter(course__category__iexact=filters.category)
    if filters.student_id:
        qs = qs.filter(student_id=filters.student_id)
    if filters.status == "active":
        qs = qs.filter(active=True)
    elif filters.status == "inactive":
        qs = qs.filter(active=False)
    return qs


def _filtered_sessions(filters: ReportFilters, start_dt=None, end_dt=None):
    qs = LiveSession.objects.select_related("live_class", "live_class__course", "live_class__instructor")
    if start_dt or end_dt:
        qs = _apply_dt(qs, "scheduled_start", start_dt, end_dt)
    if filters.course_id:
        qs = qs.filter(live_class__course_id=filters.course_id)
    if filters.category:
        qs = qs.filter(live_class__course__category__iexact=filters.category)
    if filters.instructor_id:
        qs = qs.filter(live_class__instructor_id=filters.instructor_id)
    if filters.status and filters.status in LiveSession.Status.values:
        qs = qs.filter(status=filters.status)
    return qs


def _filtered_campaigns(filters: ReportFilters, start_dt=None, end_dt=None):
    qs = NotificationCampaign.objects.select_related("created_by")
    if start_dt or end_dt:
        qs = _apply_dt(qs, "created_at", start_dt, end_dt)
    if filters.status and filters.status in NotificationCampaign.Status.values:
        qs = qs.filter(status=filters.status)
    return qs


def get_overview_report(filters: ReportFilters) -> dict[str, Any]:
    # Current period
    orders_qs = _filtered_orders(filters, filters.start_dt, filters.end_dt)
    collected_qs = orders_qs.filter(status__in=COLLECTED_ORDER_STATUSES)
    gross_rev = collected_qs.aggregate(v=Coalesce(Sum("total_amount"), Decimal("0.00")))["v"]

    refunds_qs = Refund.objects.filter(status=Refund.Status.PROCESSED)
    refunds_qs = _apply_dt(refunds_qs, "created_at", filters.start_dt, filters.end_dt)
    if filters.course_id:
        refunds_qs = refunds_qs.filter(order__items__course_id=filters.course_id).distinct()
    total_refunds = refunds_qs.aggregate(v=Coalesce(Sum("amount"), Decimal("0.00")))["v"]
    net_rev = max(Decimal("0.00"), gross_rev - total_refunds)
    total_orders = orders_qs.count()
    paid_count = collected_qs.count()
    aov = (gross_rev / paid_count) if paid_count > 0 else Decimal("0.00")

    # Previous period comparison (when date bounds exist)
    rev_comp = None
    enr_comp = None
    if filters.prev_start_dt and filters.prev_end_dt:
        prev_collected = _filtered_orders(filters, filters.prev_start_dt, filters.prev_end_dt).filter(
            status__in=COLLECTED_ORDER_STATUSES
        )
        prev_gross = prev_collected.aggregate(v=Coalesce(Sum("total_amount"), Decimal("0.00")))["v"]
        rev_comp = _growth(gross_rev, prev_gross)

    # Academic
    enr_qs = _filtered_enrollments(filters, filters.start_dt, filters.end_dt).filter(active=True)
    total_enrolments = enr_qs.count()
    active_students = enr_qs.values("student_id").distinct().count()
    if filters.prev_start_dt and filters.prev_end_dt:
        prev_enr = _filtered_enrollments(filters, filters.prev_start_dt, filters.prev_end_dt).filter(active=True).count()
        enr_comp = _growth(total_enrolments, prev_enr)

    certs_qs = Certificate.objects.filter(status=Certificate.Status.ISSUED)
    certs_qs = _apply_dt(certs_qs, "issued_at", filters.start_dt, filters.end_dt)
    if filters.course_id:
        certs_qs = certs_qs.filter(course_id=filters.course_id)
    certificates_issued = certs_qs.count()

    # Live classes
    sess_qs = _filtered_sessions(filters, filters.start_dt, filters.end_dt)
    total_sessions = sess_qs.count()
    completed_sessions = sess_qs.filter(status=LiveSession.Status.COMPLETED).count()
    att_qs = LiveClassAttendance.objects.filter(session__in=sess_qs)
    eligible_att = att_qs.count()
    present_att = att_qs.filter(
        attendance_status__in=[LiveClassAttendance.AttendanceStatus.PRESENT, LiveClassAttendance.AttendanceStatus.LATE]
    ).count()
    absent_att = att_qs.filter(attendance_status=LiveClassAttendance.AttendanceStatus.ABSENT).count()
    avg_att_rate = round((present_att / eligible_att) * 100, 1) if eligible_att > 0 else 0.0

    # Notifications
    camp_qs = _filtered_campaigns(filters, filters.start_dt, filters.end_dt)
    deliv_qs = NotificationDelivery.objects.filter(campaign__in=camp_qs)
    notif_sent = camp_qs.count()
    notif_delivered = deliv_qs.filter(
        status__in=[NotificationDelivery.Status.DELIVERED, NotificationDelivery.Status.READ]
    ).count()
    notif_read = deliv_qs.filter(status=NotificationDelivery.Status.READ).count()
    notif_failed = deliv_qs.filter(
        status__in=[NotificationDelivery.Status.FAILED, NotificationDelivery.Status.BOUNCED]
    ).count()

    # Daily trend chart
    rev_by_day = {
        row["d"].isoformat(): _f(row["rev"])
        for row in collected_qs.annotate(d=TruncDate("created_at"))
        .values("d")
        .annotate(rev=Coalesce(Sum("total_amount"), Decimal("0.00")))
        .order_by("d")
        if row["d"]
    }
    enr_by_day = {
        row["d"].isoformat(): row["cnt"]
        for row in enr_qs.annotate(d=TruncDate("enrolled_at"))
        .values("d")
        .annotate(cnt=Count("id"))
        .order_by("d")
        if row["d"]
    }
    all_days = sorted(set(rev_by_day.keys()) | set(enr_by_day.keys()))
    trend_series = [
        {"date": d, "revenue": rev_by_day.get(d, 0.0), "enrolments": enr_by_day.get(d, 0)}
        for d in all_days[-30:]
    ]

    # Top courses by revenue & completion
    course_qs = Course.objects.all()
    if filters.course_id:
        course_qs = course_qs.filter(pk=filters.course_id)
    if filters.category:
        course_qs = course_qs.filter(category__iexact=filters.category)

    top_courses = []
    for c in course_qs[:50]:
        c_enr = Enrollment.objects.filter(course=c, active=True).count()
        c_rev = OrderItem.objects.filter(
            course=c,
            order__status__in=COLLECTED_ORDER_STATUSES,
        )
        c_rev = _apply_dt(c_rev, "order__created_at", filters.start_dt, filters.end_dt)
        rev_val = c_rev.aggregate(v=Coalesce(Sum("unit_price"), Decimal("0.00")))["v"]
        c_certs = Certificate.objects.filter(course=c, status=Certificate.Status.ISSUED).count()
        comp_rate = round((c_certs / c_enr) * 100, 1) if c_enr > 0 else 0.0
        top_courses.append(
            {
                "id": c.pk,
                "title": c.title,
                "category": c.category,
                "enrolments": c_enr,
                "revenue": _f(rev_val),
                "certificates": c_certs,
                "completion_rate": min(100.0, comp_rate),
            }
        )
    top_courses.sort(key=lambda x: (x["revenue"], x["enrolments"]), reverse=True)

    return {
        "report_type": "overview",
        "applied_filters": filters.to_dict(),
        "generated_at": timezone.now().isoformat(),
        "currency": "INR",
        "kpis": {
            "financial": {
                "gross_revenue": _f(gross_rev),
                "net_revenue": _f(net_rev),
                "total_orders": total_orders,
                "average_order_value": _f(aov),
                "comparison": rev_comp,
            },
            "academic": {
                "total_enrolments": total_enrolments,
                "active_students": active_students,
                "course_completions": certificates_issued,
                "certificates_issued": certificates_issued,
                "comparison": enr_comp,
            },
            "live_classes": {
                "total_sessions": total_sessions,
                "completed_sessions": completed_sessions,
                "average_attendance_rate": avg_att_rate,
                "student_absences": absent_att,
            },
            "communication": {
                "notifications_sent": notif_sent,
                "successfully_delivered": notif_delivered,
                "read_notifications": notif_read,
                "failed_notifications": notif_failed,
            },
        },
        "trend_series": trend_series,
        "top_courses": top_courses[:10],
    }


def get_revenue_report(filters: ReportFilters, page: int = 1, page_size: int = 15) -> dict[str, Any]:
    orders_qs = _filtered_orders(filters, filters.start_dt, filters.end_dt)
    collected_qs = orders_qs.filter(status__in=COLLECTED_ORDER_STATUSES)

    gross_rev = collected_qs.aggregate(v=Coalesce(Sum("total_amount"), Decimal("0.00")))["v"]
    total_discounts = collected_qs.aggregate(v=Coalesce(Sum("discount_amount"), Decimal("0.00")))["v"]
    coupon_discounts = collected_qs.exclude(coupon_code="").aggregate(
        v=Coalesce(Sum("discount_amount"), Decimal("0.00"))
    )["v"]

    refunds_qs = Refund.objects.filter(status=Refund.Status.PROCESSED)
    refunds_qs = _apply_dt(refunds_qs, "created_at", filters.start_dt, filters.end_dt)
    if filters.course_id:
        refunds_qs = refunds_qs.filter(order__items__course_id=filters.course_id).distinct()
    total_refunds = refunds_qs.aggregate(v=Coalesce(Sum("amount"), Decimal("0.00")))["v"]
    net_rev = max(Decimal("0.00"), gross_rev - total_refunds)

    total_orders = orders_qs.count()
    successful_orders = collected_qs.count()
    pending_orders = orders_qs.filter(status=Order.Status.PENDING).count()
    failed_orders = orders_qs.filter(status=Order.Status.FAILED).count()
    cancelled_orders = orders_qs.filter(status=Order.Status.CANCELLED).count()
    refunded_orders = orders_qs.filter(
        status__in=[Order.Status.REFUNDED, Order.Status.PARTIALLY_REFUNDED]
    ).count()
    aov = (gross_rev / successful_orders) if successful_orders > 0 else Decimal("0.00")

    # Currency breakdown (prevent adding incomparable currencies)
    by_currency = [
        {
            "currency": row["currency"],
            "gross_revenue": _f(row["gross"]),
            "orders": row["cnt"],
        }
        for row in collected_qs.values("currency")
        .annotate(gross=Coalesce(Sum("total_amount"), Decimal("0.00")), cnt=Count("id"))
        .order_by("-gross")
    ]

    # Daily series
    daily_series = [
        {
            "date": row["d"].isoformat(),
            "gross_revenue": _f(row["gross"]),
            "orders": row["cnt"],
            "discounts": _f(row["disc"]),
        }
        for row in collected_qs.annotate(d=TruncDate("created_at"))
        .values("d")
        .annotate(
            gross=Coalesce(Sum("total_amount"), Decimal("0.00")),
            disc=Coalesce(Sum("discount_amount"), Decimal("0.00")),
            cnt=Count("id"),
        )
        .order_by("d")
        if row["d"]
    ]

    # Course-wise revenue table
    course_qs = Course.objects.all()
    if filters.course_id:
        course_qs = course_qs.filter(pk=filters.course_id)
    if filters.category:
        course_qs = course_qs.filter(category__iexact=filters.category)

    course_rows = []
    for c in course_qs:
        items_qs = OrderItem.objects.filter(course=c, order__in=orders_qs)
        tot_ord = items_qs.values("order_id").distinct().count()
        paid_items = items_qs.filter(order__status__in=COLLECTED_ORDER_STATUSES)
        succ_ord = paid_items.values("order_id").distinct().count()
        c_gross = paid_items.aggregate(v=Coalesce(Sum("unit_price"), Decimal("0.00")))["v"]
        c_ref = (
            Refund.objects.filter(
                status=Refund.Status.PROCESSED,
                order__items__course=c,
                order__in=orders_qs,
            )
            .distinct()
            .aggregate(v=Coalesce(Sum("amount"), Decimal("0.00")))["v"]
        )
        c_net = max(Decimal("0.00"), c_gross - c_ref)
        c_aov = (c_gross / succ_ord) if succ_ord > 0 else Decimal("0.00")
        if tot_ord > 0 or filters.course_id:
            course_rows.append(
                {
                    "course_id": c.pk,
                    "course_name": c.title,
                    "category": c.category,
                    "total_orders": tot_ord,
                    "successful_orders": succ_ord,
                    "gross_revenue": _f(c_gross),
                    "refunds": _f(c_ref),
                    "net_revenue": _f(c_net),
                    "average_order_value": _f(c_aov),
                }
            )
    course_rows.sort(key=lambda r: r["gross_revenue"], reverse=True)
    total_course_rows = len(course_rows)
    offset = (page - 1) * page_size

    return {
        "report_type": "revenue",
        "applied_filters": filters.to_dict(),
        "generated_at": timezone.now().isoformat(),
        "definitions": {
            "gross_revenue": "Sum of total_amount for orders with status paid, partially_refunded, or refunded (excludes pending, failed, cancelled, and test orders).",
            "net_revenue": "Gross Collected Revenue minus Processed Refunds.",
        },
        "summary": {
            "gross_revenue": _f(gross_rev),
            "total_refunds": _f(total_refunds),
            "total_discounts": _f(total_discounts),
            "coupon_discounts": _f(coupon_discounts),
            "net_revenue": _f(net_rev),
            "total_orders": total_orders,
            "successful_orders": successful_orders,
            "pending_orders": pending_orders,
            "failed_orders": failed_orders,
            "cancelled_orders": cancelled_orders,
            "refunded_orders": refunded_orders,
            "average_order_value": _f(aov),
        },
        "by_currency": by_currency,
        "daily_series": daily_series,
        "order_breakdown": [
            {"status": "Successful", "count": successful_orders},
            {"status": "Pending", "count": pending_orders},
            {"status": "Failed", "count": failed_orders},
            {"status": "Cancelled", "count": cancelled_orders},
            {"status": "Refunded", "count": refunded_orders},
        ],
        "course_revenue": course_rows[offset : offset + page_size],
        "pagination": {"page": page, "page_size": page_size, "total": total_course_rows},
    }


def get_student_progress_report(
    filters: ReportFilters, q: str = "", page: int = 1, page_size: int = 15
) -> dict[str, Any]:
    enr_qs = _filtered_enrollments(filters, filters.start_dt, filters.end_dt)
    if q:
        enr_qs = enr_qs.filter(
            Q(student__full_name__icontains=q)
            | Q(student__email__icontains=q)
            | Q(course__title__icontains=q)
        )

    total_students = User.objects.filter(role=User.Role.STUDENT).count()
    active_students = User.objects.filter(role=User.Role.STUDENT, is_active=True).count()
    new_enrolments = enr_qs.filter(active=True).count()
    total_enrolments_all = Enrollment.objects.filter(active=True).count()

    certs_qs = Certificate.objects.filter(status=Certificate.Status.ISSUED)
    if filters.course_id:
        certs_qs = certs_qs.filter(course_id=filters.course_id)
    certificates_issued = certs_qs.count()

    # Course performance table
    course_qs = Course.objects.all()
    if filters.course_id:
        course_qs = course_qs.filter(pk=filters.course_id)
    if filters.category:
        course_qs = course_qs.filter(category__iexact=filters.category)

    course_perf = []
    for c in course_qs:
        c_enrs = Enrollment.objects.filter(course=c, active=True)
        c_total = c_enrs.count()
        total_lessons = CourseLesson.objects.filter(module__course=c).count()
        c_certs = Certificate.objects.filter(course=c, status=Certificate.Status.ISSUED).count()
        comp_cnt = 0
        prog_sum = 0
        for e in c_enrs[:200]:
            done = LessonProgress.objects.filter(enrollment=e, completed=True).count()
            pct = min(100, int(round((done / total_lessons) * 100))) if total_lessons > 0 else 0
            prog_sum += pct
            if total_lessons > 0 and done >= total_lessons:
                comp_cnt += 1
        avg_p = round(prog_sum / min(c_total, 200), 1) if c_total > 0 else 0.0
        comp_rate = round((comp_cnt / c_total) * 100, 1) if c_total > 0 else 0.0
        course_perf.append(
            {
                "course_id": c.pk,
                "course_name": c.title,
                "instructor": c.instructor_name or "LearnIsphere Faculty",
                "total_enrolments": c_total,
                "completed_students": comp_cnt,
                "incomplete_students": max(0, c_total - comp_cnt),
                "completion_rate": comp_rate,
                "average_progress": avg_p,
                "certificates_issued": c_certs,
            }
        )

    # Student-level rows (paginated)
    total_rows = enr_qs.count()
    offset = (page - 1) * page_size
    student_rows = []
    completed_courses = 0
    in_progress_courses = 0
    not_started = 0
    nearly_completed = 0

    for e in enr_qs.order_by("-enrolled_at")[offset : offset + page_size]:
        total_lessons = CourseLesson.objects.filter(module__course=e.course).count()
        done_lessons = LessonProgress.objects.filter(enrollment=e, completed=True).count()
        pct = min(100, int(round((done_lessons / total_lessons) * 100))) if total_lessons > 0 else 0
        last_act = StudentDailyActivity.objects.filter(student=e.student).order_by("-date").first()
        cert = Certificate.objects.filter(enrollment=e, status=Certificate.Status.ISSUED).first()
        if pct == 0:
            st_label = "Not Started"
            not_started += 1
        elif pct >= 100:
            st_label = "Completed"
            completed_courses += 1
        elif pct >= 75:
            st_label = "Nearly Completed"
            nearly_completed += 1
            in_progress_courses += 1
        else:
            st_label = "In Progress"
            in_progress_courses += 1

        student_rows.append(
            {
                "student_id": e.student_id,
                "student_name": e.student.full_name or e.student.email,
                "email": e.student.email,
                "course_id": e.course_id,
                "course_name": e.course.title,
                "enrolment_date": e.enrolled_at.date().isoformat(),
                "last_activity": last_act.date.isoformat() if last_act else None,
                "lessons_completed": done_lessons,
                "total_lessons": total_lessons,
                "progress_pct": pct,
                "course_status": st_label,
                "certificate_status": "Issued" if cert else "Pending",
            }
        )

    avg_overall = (
        round(sum(c["average_progress"] for c in course_perf) / len(course_perf), 1)
        if course_perf
        else 0.0
    )

    return {
        "report_type": "student_progress",
        "applied_filters": filters.to_dict(),
        "generated_at": timezone.now().isoformat(),
        "summary": {
            "total_students": total_students,
            "active_students": active_students,
            "new_enrolments": new_enrolments,
            "total_course_enrolments": total_enrolments_all,
            "completed_courses": completed_courses,
            "incomplete_courses": max(0, total_enrolments_all - completed_courses),
            "certificates_issued": certificates_issued,
            "average_completion_rate": avg_overall,
        },
        "progress_distribution": [
            {"bucket": "Not Started", "count": not_started},
            {"bucket": "In Progress", "count": in_progress_courses},
            {"bucket": "Nearly Completed", "count": nearly_completed},
            {"bucket": "Completed", "count": completed_courses},
        ],
        "course_performance": course_perf,
        "student_progress": student_rows,
        "pagination": {"page": page, "page_size": page_size, "total": total_rows},
    }


def get_attendance_report(filters: ReportFilters, page: int = 1, page_size: int = 15) -> dict[str, Any]:
    sess_qs = _filtered_sessions(filters, filters.start_dt, filters.end_dt)
    total_scheduled = sess_qs.count()
    held_qs = sess_qs.filter(status__in=[LiveSession.Status.LIVE, LiveSession.Status.COMPLETED])
    completed_qs = sess_qs.filter(status=LiveSession.Status.COMPLETED)
    cancelled_cnt = sess_qs.filter(status=LiveSession.Status.CANCELLED).count()

    att_qs = LiveClassAttendance.objects.filter(session__in=sess_qs).select_related("student", "session", "session__live_class")
    total_att = att_qs.count()
    present_cnt = att_qs.filter(
        attendance_status__in=[LiveClassAttendance.AttendanceStatus.PRESENT, LiveClassAttendance.AttendanceStatus.LATE]
    ).count()
    absent_cnt = att_qs.filter(attendance_status=LiveClassAttendance.AttendanceStatus.ABSENT).count()
    att_rate = round((present_cnt / total_att) * 100, 1) if total_att > 0 else 0.0

    # Session performance rows
    total_sess_rows = sess_qs.count()
    offset = (page - 1) * page_size
    session_rows = []
    for s in sess_qs.order_by("-scheduled_start")[offset : offset + page_size]:
        s_att = LiveClassAttendance.objects.filter(session=s)
        s_elig = s_att.count()
        s_pres = s_att.filter(
            attendance_status__in=[LiveClassAttendance.AttendanceStatus.PRESENT, LiveClassAttendance.AttendanceStatus.LATE]
        ).count()
        s_abs = s_att.filter(attendance_status=LiveClassAttendance.AttendanceStatus.ABSENT).count()
        s_rate = round((s_pres / s_elig) * 100, 1) if s_elig > 0 else 0.0
        session_rows.append(
            {
                "session_id": s.pk,
                "title": s.live_class.title,
                "course": s.live_class.course.title,
                "instructor": s.live_class.instructor.full_name or s.live_class.instructor.email,
                "scheduled_date": s.scheduled_start.date().isoformat(),
                "start_time": (s.actual_start or s.scheduled_start).isoformat(),
                "end_time": (s.actual_end or s.scheduled_end).isoformat(),
                "status": s.status,
                "eligible_students": s_elig,
                "present_students": s_pres,
                "absent_students": s_abs,
                "attendance_rate": s_rate,
            }
        )

    student_attendance = [
        {
            "student_name": a.student.full_name or a.student.email,
            "course": a.session.live_class.course.title,
            "live_class": a.session.live_class.title,
            "session_date": a.session.scheduled_start.date().isoformat(),
            "status": a.attendance_status,
            "joined_at": a.joined_at.isoformat() if a.joined_at else None,
            "left_at": a.left_at.isoformat() if a.left_at else None,
            "duration_minutes": round(a.total_verified_attendance_seconds / 60, 1),
        }
        for a in att_qs.order_by("-session__scheduled_start")[:30]
    ]

    return {
        "report_type": "attendance",
        "applied_filters": filters.to_dict(),
        "generated_at": timezone.now().isoformat(),
        "summary": {
            "total_scheduled_sessions": total_scheduled,
            "sessions_held": held_qs.count(),
            "sessions_completed": completed_qs.count(),
            "cancelled_sessions": cancelled_cnt,
            "average_attendance_rate": att_rate,
            "total_attendance_records": total_att,
            "total_absences": absent_cnt,
        },
        "session_performance": session_rows,
        "student_attendance": student_attendance,
        "pagination": {"page": page, "page_size": page_size, "total": total_sess_rows},
    }


def get_notifications_report(filters: ReportFilters, page: int = 1, page_size: int = 15) -> dict[str, Any]:
    camp_qs = _filtered_campaigns(filters, filters.start_dt, filters.end_dt)
    deliv_qs = NotificationDelivery.objects.filter(campaign__in=camp_qs)

    total_sent = camp_qs.count()
    total_recipients = camp_qs.aggregate(v=Coalesce(Sum("total_recipients"), 0))["v"]
    delivered = deliv_qs.filter(
        status__in=[NotificationDelivery.Status.DELIVERED, NotificationDelivery.Status.READ]
    ).count()
    failed = deliv_qs.filter(
        status__in=[NotificationDelivery.Status.FAILED, NotificationDelivery.Status.BOUNCED]
    ).count()
    read_cnt = deliv_qs.filter(status=NotificationDelivery.Status.READ).count()
    unread_cnt = max(0, delivered - read_cnt)
    clicks = deliv_qs.filter(clicked_at__isnull=False).count()
    total_attempts = deliv_qs.count()

    delivery_rate = round((delivered / total_attempts) * 100, 1) if total_attempts > 0 else 0.0
    read_rate = round((read_cnt / delivered) * 100, 1) if delivered > 0 else 0.0
    ctr = round((clicks / delivered) * 100, 1) if delivered > 0 else 0.0

    by_channel = [
        {
            "channel": ch,
            "delivered": deliv_qs.filter(
                channel=ch,
                status__in=[NotificationDelivery.Status.DELIVERED, NotificationDelivery.Status.READ],
            ).count(),
            "failed": deliv_qs.filter(
                channel=ch,
                status__in=[NotificationDelivery.Status.FAILED, NotificationDelivery.Status.BOUNCED],
            ).count(),
            "read": deliv_qs.filter(channel=ch, status=NotificationDelivery.Status.READ).count(),
        }
        for ch in (
            NotificationDelivery.Channel.IN_APP,
            NotificationDelivery.Channel.EMAIL,
            NotificationDelivery.Channel.PUSH,
        )
    ]

    total_rows = camp_qs.count()
    offset = (page - 1) * page_size
    campaigns = [
        {
            "id": str(c.id),
            "title": c.title,
            "category": c.get_category_display(),
            "created_by": (c.created_by.full_name or c.created_by.email) if c.created_by else "System",
            "audience": c.audience_type,
            "total_recipients": c.total_recipients,
            "delivered": c.delivered_count,
            "failed": c.failed_count,
            "read": c.read_count,
            "clicks": c.click_count,
            "delivery_rate": round((c.delivered_count / c.total_recipients) * 100, 1) if c.total_recipients > 0 else 0.0,
            "sent_date": (c.sent_at or c.created_at).isoformat(),
            "status": c.status,
        }
        for c in camp_qs.order_by("-created_at")[offset : offset + page_size]
    ]

    return {
        "report_type": "notifications",
        "applied_filters": filters.to_dict(),
        "generated_at": timezone.now().isoformat(),
        "summary": {
            "total_notifications_sent": total_sent,
            "total_recipients": total_recipients,
            "successfully_delivered": delivered,
            "failed_deliveries": failed,
            "read_notifications": read_cnt,
            "unread_notifications": unread_cnt,
            "clicks": clicks,
            "delivery_rate": delivery_rate,
            "read_rate": read_rate,
            "click_through_rate": ctr,
        },
        "by_channel": by_channel,
        "campaigns": campaigns,
        "pagination": {"page": page, "page_size": page_size, "total": total_rows},
    }
