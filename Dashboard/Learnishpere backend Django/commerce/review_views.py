from decimal import Decimal

from django.db import transaction
from django.db.models import Avg, Count, Q
from django.http import JsonResponse
from django.utils import timezone
from django.views.decorators.http import require_GET, require_http_methods, require_POST

from .models import (
    Course,
    CourseLesson,
    CourseReview,
    Enrollment,
    PlatformSetting,
    ReviewAuditLog,
    ReviewReport,
)
from .views import authenticated_student, error, json_body, super_admin


def _serialize_review(review, include_admin=False):
    student = review.student
    student_name = student.full_name or student.email.split("@")[0].title()
    # Mask student last name for public privacy (e.g. "Rahul S.")
    parts = student_name.split()
    public_name = f"{parts[0]} {parts[1][0]}." if len(parts) > 1 else parts[0]

    data = {
        "id": review.pk,
        "course_id": review.course_id,
        "course_title": review.course.title,
        "course_slug": review.course.slug,
        "rating": review.rating,
        "title": review.title,
        "content": review.content,
        "status": review.status,
        "is_verified_enrollment": review.is_verified_enrollment,
        "created_at": review.created_at.isoformat(),
        "updated_at": review.updated_at.isoformat(),
        "student_name": student_name if include_admin else public_name,
    }

    if include_admin:
        data["student_email"] = student.email
        data["admin_notes"] = review.admin_notes
        data["moderated_at"] = review.moderated_at.isoformat() if review.moderated_at else None
        data["moderated_by"] = review.moderated_by.email if review.moderated_by else None
        data["reports_count"] = review.reports.filter(status=ReviewReport.Status.PENDING).count()

    return data


# ==========================================
# PUBLIC & STUDENT FACING APIS
# ==========================================

@require_GET
def course_reviews_list(request, slug):
    course = Course.objects.filter(slug=slug, published=True).first()
    if not course:
        return error("Course not found.", 404)

    approved_qs = CourseReview.objects.filter(
        course=course,
        status=CourseReview.Status.APPROVED,
    ).select_related("student")

    total_count = approved_qs.count()
    avg_calc = approved_qs.aggregate(avg=Avg("rating"))["avg"]
    average_rating = round(float(avg_calc), 1) if avg_calc else 0.0

    # Rating distribution 1 to 5 stars
    dist_map = {1: 0, 2: 0, 3: 0, 4: 0, 5: 0}
    counts = approved_qs.values("rating").annotate(c=Count("id"))
    for row in counts:
        dist_map[row["rating"]] = row["c"]

    reviews_data = [_serialize_review(r) for r in approved_qs.order_by("-created_at")[:50]]

    return JsonResponse({
        "course": {
            "id": course.id,
            "title": course.title,
            "slug": course.slug,
        },
        "statistics": {
            "average_rating": average_rating,
            "total_reviews": total_count,
            "rating_distribution": dist_map,
        },
        "results": reviews_data,
    })


@require_GET
def student_course_review_status(request, slug):
    course = Course.objects.filter(slug=slug).first()
    if not course:
        return error("Course not found.", 404)

    if not request.user.is_authenticated:
        return JsonResponse({
            "is_authenticated": False,
            "is_enrolled": False,
            "my_review": None,
        })

    is_enrolled = Enrollment.objects.filter(student=request.user, course=course, active=True).exists()
    my_review = CourseReview.objects.filter(course=course, student=request.user).first()

    return JsonResponse({
        "is_authenticated": True,
        "is_enrolled": is_enrolled,
        "my_review": _serialize_review(my_review, include_admin=True) if my_review else None,
    })


@require_POST
@authenticated_student
def submit_course_review(request, slug):
    settings = PlatformSetting.get_settings()
    if not settings.course_reviews_enabled:
        return error("Course reviews are currently disabled.", 403)

    course = Course.objects.filter(slug=slug).first()
    if not course:
        return error("Course not found.", 404)

    is_enrolled = Enrollment.objects.filter(student=request.user, course=course, active=True).exists()
    if not is_enrolled:
        return error("You must be enrolled in this course to submit a review.", 403)

    data = json_body(request)
    if data is None:
        return error("Invalid JSON payload.")

    try:
        rating = int(data.get("rating", 0))
        if rating < 1 or rating > 5:
            return error("Rating must be an integer between 1 and 5.")
    except (ValueError, TypeError):
        return error("Rating must be a valid number between 1 and 5.")

    title = str(data.get("title", "")).strip()[:200]
    content = str(data.get("content", "")).strip()
    if len(content) < 5:
        return error("Please provide feedback of at least 5 characters.")
    if len(content) > 3000:
        return error("Review content cannot exceed 3000 characters.")

    lesson_id = data.get("lesson_id")
    lesson = None
    if lesson_id:
        lesson = CourseLesson.objects.filter(id=lesson_id, module__course=course).first()

    with transaction.atomic():
        review, created = CourseReview.objects.update_or_create(
            student=request.user,
            course=course,
            defaults={
                "lesson": lesson,
                "rating": rating,
                "title": title,
                "content": content,
                "status": CourseReview.Status.APPROVED,  # Approved by default for verified students
                "is_verified_enrollment": True,
            },
        )

        ReviewAuditLog.objects.create(
            review=review,
            actor=request.user,
            action="created" if created else "updated",
            notes=f"Student submitted rating of {rating} stars.",
        )

    return JsonResponse({
        "message": "Review submitted successfully.",
        "review": _serialize_review(review, include_admin=True),
    }, status=201 if created else 200)


@require_POST
def report_course_review(request, review_id):
    if not request.user.is_authenticated:
        return error("Authentication required to report reviews.", 401)

    review = CourseReview.objects.filter(pk=review_id).first()
    if not review:
        return error("Review not found.", 404)

    if review.student == request.user:
        return error("You cannot report your own review.")

    data = json_body(request) or {}
    reason = str(data.get("reason", "Inappropriate content")).strip()[:100]
    description = str(data.get("description", "")).strip()[:1000]

    report, created = ReviewReport.objects.get_or_create(
        review=review,
        reporter=request.user,
        defaults={
            "reason": reason,
            "description": description,
            "status": ReviewReport.Status.PENDING,
        },
    )

    if not created:
        return error("You have already reported this review.")

    # If review has received 3+ pending reports, flag review
    pending_reports = review.reports.filter(status=ReviewReport.Status.PENDING).count()
    if pending_reports >= 3 and review.status == CourseReview.Status.APPROVED:
        review.status = CourseReview.Status.PENDING
        review.save(update_fields=("status", "updated_at"))
        ReviewAuditLog.objects.create(
            review=review,
            actor=None,
            action="flagged",
            notes=f"Auto-flagged to pending moderation due to {pending_reports} community reports.",
        )

    return JsonResponse({"message": "Thank you. Your report has been submitted for administrative review."})


# ==========================================
# ADMIN MODERATION APIS
# ==========================================

@require_GET
@super_admin
def admin_reviews_list(request):
    qs = CourseReview.objects.select_related("course", "student", "moderated_by").prefetch_related("reports")

    # Overview Metrics
    total_reviews = CourseReview.objects.count()
    pending_reviews = CourseReview.objects.filter(status=CourseReview.Status.PENDING).count()
    approved_reviews = CourseReview.objects.filter(status=CourseReview.Status.APPROVED).count()
    rejected_reviews = CourseReview.objects.filter(status=CourseReview.Status.REJECTED).count()
    flagged_reviews = CourseReview.objects.filter(reports__status=ReviewReport.Status.PENDING).distinct().count()

    overall_avg = CourseReview.objects.filter(status=CourseReview.Status.APPROVED).aggregate(avg=Avg("rating"))["avg"]
    avg_platform_rating = round(float(overall_avg), 1) if overall_avg else 0.0

    # Filters
    status_filter = request.GET.get("status", "all").strip().lower()
    if status_filter in ("pending", "approved", "rejected", "hidden"):
        qs = qs.filter(status=status_filter)
    elif status_filter == "flagged":
        qs = qs.filter(reports__status=ReviewReport.Status.PENDING).distinct()

    rating_filter = request.GET.get("rating")
    if rating_filter:
        try:
            r = int(rating_filter)
            if 1 <= r <= 5:
                qs = qs.filter(rating=r)
        except ValueError:
            pass

    course_id = request.GET.get("course_id")
    if course_id:
        qs = qs.filter(course_id=course_id)

    search = request.GET.get("search", "").strip()
    if search:
        qs = qs.filter(
            Q(course__title__icontains=search)
            | Q(student__email__icontains=search)
            | Q(student__full_name__icontains=search)
            | Q(title__icontains=search)
            | Q(content__icontains=search)
        )

    qs = qs.order_by("-created_at")
    results = [_serialize_review(r, include_admin=True) for r in qs[:100]]

    return JsonResponse({
        "overview": {
            "total_reviews": total_reviews,
            "pending_reviews": pending_reviews,
            "approved_reviews": approved_reviews,
            "rejected_reviews": rejected_reviews,
            "flagged_reviews": flagged_reviews,
            "average_platform_rating": avg_platform_rating,
        },
        "results": results,
        "count": len(results),
    })


@require_GET
@super_admin
def admin_review_detail(request, review_id):
    review = (
        CourseReview.objects.select_related("course", "student", "moderated_by")
        .prefetch_related("reports__reporter", "audit_logs__actor")
        .filter(pk=review_id)
        .first()
    )
    if not review:
        return error("Review not found.", 404)

    serialized = _serialize_review(review, include_admin=True)
    serialized["reports"] = [
        {
            "id": rep.id,
            "reporter_email": rep.reporter.email,
            "reason": rep.reason,
            "description": rep.description,
            "status": rep.status,
            "created_at": rep.created_at.isoformat(),
        }
        for rep in review.reports.all()
    ]
    serialized["audit_logs"] = [
        {
            "action": log.action,
            "actor": log.actor.email if log.actor else "System",
            "notes": log.notes,
            "created_at": log.created_at.isoformat(),
        }
        for log in review.audit_logs.all()
    ]

    return JsonResponse({"review": serialized})


@require_POST
@super_admin
def admin_review_moderate(request, review_id):
    review = CourseReview.objects.filter(pk=review_id).first()
    if not review:
        return error("Review not found.", 404)

    data = json_body(request)
    if not data:
        return error("Invalid payload.")

    action = str(data.get("action", "")).strip().lower()
    notes = str(data.get("notes", "")).strip()

    valid_actions = {
        "approve": CourseReview.Status.APPROVED,
        "reject": CourseReview.Status.REJECTED,
        "hide": CourseReview.Status.HIDDEN,
        "restore": CourseReview.Status.APPROVED,
    }

    if action not in valid_actions:
        return error("Invalid moderation action. Choose approve, reject, hide, or restore.")

    new_status = valid_actions[action]

    with transaction.atomic():
        review.status = new_status
        review.moderated_by = request.user
        review.moderated_at = timezone.now()
        if notes:
            review.admin_notes = notes
        review.save(update_fields=("status", "moderated_by", "moderated_at", "admin_notes", "updated_at"))

        # Resolve open reports if approved or rejected
        if action in ("approve", "reject"):
            review.reports.filter(status=ReviewReport.Status.PENDING).update(
                status=ReviewReport.Status.RESOLVED,
                resolved_by=request.user,
                resolved_at=timezone.now(),
            )

        ReviewAuditLog.objects.create(
            review=review,
            actor=request.user,
            action=action,
            notes=notes or f"Moderated to status: {new_status}",
        )

    return JsonResponse({
        "message": f"Review marked as {new_status}.",
        "review": _serialize_review(review, include_admin=True),
    })


@require_POST
@super_admin
def admin_review_delete(request, review_id):
    review = CourseReview.objects.filter(pk=review_id).first()
    if not review:
        return error("Review not found.", 404)

    course_title = review.course.title
    review.delete()
    return JsonResponse({"message": f"Review for '{course_title}' was permanently deleted."})


@require_POST
@super_admin
def admin_report_resolve(request, report_id):
    report = ReviewReport.objects.filter(pk=report_id).first()
    if not report:
        return error("Report not found.", 404)

    data = json_body(request) or {}
    action = data.get("action", "dismiss")

    report.status = ReviewReport.Status.RESOLVED if action == "resolve" else ReviewReport.Status.DISMISSED
    report.resolved_by = request.user
    report.resolved_at = timezone.now()
    report.save(update_fields=("status", "resolved_by", "resolved_at"))

    return JsonResponse({"message": f"Report marked as {report.status}."})
