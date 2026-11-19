import json
import logging
import re
import uuid
from datetime import datetime, timedelta
from functools import wraps
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.mail import send_mail
from django.db import IntegrityError, transaction
from django.db.models import Count, Q, Sum
from django.http import HttpResponse, JsonResponse
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_GET, require_http_methods, require_POST

from . import livekit, mux
from .live_lifecycle import reconcile_expired_live_sessions, terminate_live_session
from .models import (
    Course,
    Enrollment,
    LiveClass,
    LiveClassAttendance,
    LiveClassAuditLog,
    LiveClassReminder,
    LiveRecording,
    LiveSession,
    MuxVideoAsset,
    StudentNotification,
    WebhookEvent,
)
from .views import authenticated_student, error, json_body, rate_limited_api, super_admin

logger = logging.getLogger(__name__)
User = get_user_model()


def admin_or_instructor(view):
    @wraps(view)
    def wrapped(request, *args, **kwargs):
        user = getattr(request, "user", None)
        if not user or not user.is_authenticated or not user.is_active or not user.is_email_verified:
            return error("Authentication required.", 401)
        if user.role not in (User.Role.SUPER_ADMIN, User.Role.INSTRUCTOR):
            return error("Administrator or instructor access is required.", 403)
        return view(request, *args, **kwargs)

    return wrapped


def _can_manage_session(user, session: LiveSession) -> bool:
    if user.role == User.Role.SUPER_ADMIN:
        return True
    return user.role == User.Role.INSTRUCTOR and session.live_class.instructor_id == user.pk


def _student_enrolled(user, course_id: int) -> bool:
    return Enrollment.objects.filter(student=user, course_id=course_id, active=True).exists()


def _recalculate_attendance(att: LiveClassAttendance, session: LiveSession) -> None:
    lc = session.live_class
    if session.actual_start and session.actual_end and session.actual_end > session.actual_start:
        actual_secs = max(60, int((session.actual_end - session.actual_start).total_seconds()))
    elif session.actual_start and session.status == LiveSession.Status.LIVE:
        actual_secs = max(60, int((timezone.now() - session.actual_start).total_seconds()))
    else:
        actual_secs = max(60, lc.duration_minutes * 60)

    pct = min(100, round((att.total_verified_attendance_seconds / actual_secs) * 100))
    att.attendance_percentage = pct
    min_secs = (lc.min_attendance_minutes or 0) * 60
    threshold = lc.attendance_threshold_pct or 60

    if att.total_verified_attendance_seconds == 0:
        att.attendance_status = LiveClassAttendance.AttendanceStatus.ABSENT
        att.eligible = False
    elif pct >= threshold and att.total_verified_attendance_seconds >= min_secs:
        # Check if late (> 10 min after actual_start or scheduled_start)
        ref_start = session.actual_start or session.scheduled_start
        if att.joined_at and ref_start and (att.joined_at - ref_start).total_seconds() > 600:
            att.attendance_status = LiveClassAttendance.AttendanceStatus.LATE
        else:
            att.attendance_status = LiveClassAttendance.AttendanceStatus.PRESENT
        att.eligible = True
    else:
        att.attendance_status = LiveClassAttendance.AttendanceStatus.PARTIAL
        att.eligible = False


def _notify_enrolled_students(
    session: LiveSession,
    *,
    title: str,
    message: str,
    dedupe_prefix: str,
    icon: str = "radio",
) -> int:
    enrollments = Enrollment.objects.filter(
        course=session.live_class.course,
        active=True,
    ).select_related("student")

    created_count = 0
    for enr in enrollments:
        student = enr.student
        prefs = student.get_notification_preferences() if hasattr(student, "get_notification_preferences") else {}
        if not prefs.get("in_app_notifications", True):
            continue
        dedupe_key = f"{dedupe_prefix}:{session.pk}:{student.pk}"
        if not StudentNotification.objects.filter(student=student, dedupe_key=dedupe_key).exists():
            StudentNotification.objects.create(
                student=student,
                kind=StudentNotification.Kind.COURSE,
                title=title,
                message=message,
                icon=icon,
                metadata={
                    "session_id": session.pk,
                    "live_class_id": session.live_class_id,
                    "course_slug": session.live_class.course.slug,
                },
                dedupe_key=dedupe_key,
            )
            created_count += 1
    return created_count


def _initials(name: str) -> str:
    parts = [p for p in (name or "").split() if p]
    if not parts:
        return "LI"
    return "".join(p[0].upper() for p in parts[:2])


def _session_payload(session: LiveSession, *, attendance: LiveClassAttendance | None = None, reminder_types: list[str] | None = None, include_admin: bool = False) -> dict:
    lc = session.live_class
    instructor_name = lc.instructor.full_name or lc.instructor.email
    recording_obj = session.recordings.exclude(recording_status=LiveRecording.Status.REVOKED).first()
    rec_status = session.recording_status
    if recording_obj:
        if recording_obj.recording_status == LiveRecording.Status.READY:
            rec_status = "available"
        elif recording_obj.recording_status in (LiveRecording.Status.PENDING, LiveRecording.Status.PROCESSING):
            rec_status = "processing"
        elif recording_obj.recording_status == LiveRecording.Status.FAILED:
            rec_status = "unavailable"

    att_count = session.attendances.filter(join_count__gt=0).count()
    connected_count = session.attendances.filter(currently_connected=True).count()
    enrolled_count = Enrollment.objects.filter(course=lc.course, active=True).count()

    data = {
        "id": session.pk,
        "live_class_id": lc.pk,
        "title": lc.title,
        "description": lc.description,
        "category": lc.category,
        "course": {
            "id": lc.course_id,
            "slug": lc.course.slug,
            "title": lc.course.title,
        },
        "instructor": {
            "id": lc.instructor_id,
            "name": instructor_name,
            "initials": _initials(instructor_name),
            "role": "Instructor" if lc.instructor.role == User.Role.INSTRUCTOR else "Lead Educator",
        },
        "scheduled_start": session.scheduled_start.isoformat(),
        "scheduled_end": session.scheduled_end.isoformat(),
        "actual_start": session.actual_start.isoformat() if session.actual_start else None,
        "actual_end": session.actual_end.isoformat() if session.actual_end else None,
        "duration_minutes": lc.duration_minutes,
        "timezone": lc.timezone,
        "status": session.status,
        "status_label": "Ended" if session.status == LiveSession.Status.COMPLETED else session.get_status_display(),
        "cancellation_reason": session.cancellation_reason,
        "ended_by": session.ended_by,
        "end_reason": session.end_reason,
        "recording_enabled": lc.recording_enabled,
        "recording_status": rec_status,
        "recording_id": recording_obj.pk if recording_obj else None,
        "max_participants": lc.max_participants,
        "participants_count": att_count,
        "connected_count": connected_count,
        "enrolled_count": enrolled_count,
        "join_window_minutes": session.join_window_minutes,
        "permissions": {
            "allow_student_camera": lc.allow_student_camera,
            "allow_student_microphone": lc.allow_student_microphone,
            "allow_student_chat": lc.allow_student_chat,
            "allow_screen_sharing": lc.allow_screen_sharing,
        },
        "attendance_threshold_pct": lc.attendance_threshold_pct,
        "min_attendance_minutes": lc.min_attendance_minutes,
        "livekit_configured": livekit.configured(),
    }

    if attendance is not None:
        data["my_attendance"] = {
            "status": attendance.attendance_status,
            "percentage": attendance.attendance_percentage,
            "eligible": attendance.eligible,
            "verified_seconds": attendance.total_verified_attendance_seconds,
            "joined_at": attendance.joined_at.isoformat() if attendance.joined_at else None,
            "left_at": attendance.left_at.isoformat() if attendance.left_at else None,
            "join_count": attendance.join_count,
        }
    if reminder_types is not None:
        data["my_reminders"] = reminder_types

    if include_admin:
        data["provider"] = session.provider
        data["provider_room_id"] = session.provider_room_id
        data["visibility"] = lc.visibility

    return data


# ---------------------------------------------------------------------------
# ADMIN & INSTRUCTOR LIVE CLASS APIS
# ---------------------------------------------------------------------------


@require_GET
@admin_or_instructor
def admin_live_options(request):
    courses = list(
        Course.objects.all().order_by("title").values("id", "slug", "title", "published")
    )
    instructors = list(
        User.objects.filter(
            role__in=[User.Role.SUPER_ADMIN, User.Role.INSTRUCTOR],
            is_active=True,
            is_email_verified=True,
        )
        .order_by("full_name", "email")
        .values("id", "full_name", "email", "role")
    )
    return JsonResponse({"courses": courses, "instructors": instructors})


@require_GET
@admin_or_instructor
def admin_live_analytics(request):
    reconcile_expired_live_sessions()
    qs = LiveSession.objects.select_related("live_class")
    if request.user.role == User.Role.INSTRUCTOR:
        qs = qs.filter(live_class__instructor=request.user)

    total_classes = qs.count()
    upcoming = qs.filter(status__in=[LiveSession.Status.SCHEDULED, LiveSession.Status.RESCHEDULED]).count()
    live_now = qs.filter(status=LiveSession.Status.LIVE).count()
    completed = qs.filter(status=LiveSession.Status.COMPLETED).count()
    cancelled = qs.filter(status=LiveSession.Status.CANCELLED).count()

    att_qs = LiveClassAttendance.objects.filter(session__in=qs)
    attended = att_qs.filter(join_count__gt=0).count()
    late_arrivals = att_qs.filter(attendance_status=LiveClassAttendance.AttendanceStatus.LATE).count()
    present_or_late = att_qs.filter(
        attendance_status__in=[
            LiveClassAttendance.AttendanceStatus.PRESENT,
            LiveClassAttendance.AttendanceStatus.LATE,
        ]
    ).count()
    registered = Enrollment.objects.filter(
        course_id__in=qs.values_list("live_class__course_id", flat=True),
        active=True,
    ).count()
    att_rate = round((attended / max(1, registered)) * 100, 1) if registered > 0 else 0.0

    return JsonResponse(
        {
            "kpis": {
                "total_classes": total_classes,
                "upcoming": upcoming,
                "live_now": live_now,
                "completed": completed,
                "cancelled": cancelled,
                "participants": attended,
            },
            "attendance_overview": {
                "registered": registered,
                "attended": attended,
                "late_arrivals": late_arrivals,
                "present_or_late": present_or_late,
                "attendance_rate_pct": att_rate,
            },
        }
    )


@require_http_methods(["GET", "POST"])
@admin_or_instructor
def admin_live_class_list(request):
    if request.method == "GET":
        reconcile_expired_live_sessions()
        qs = LiveSession.objects.select_related(
            "live_class",
            "live_class__course",
            "live_class__instructor",
        ).prefetch_related("attendances", "recordings")

        if request.user.role == User.Role.INSTRUCTOR:
            qs = qs.filter(live_class__instructor=request.user)

        status_filter = (request.GET.get("status") or "").strip().lower()
        if status_filter and status_filter != "all":
            if status_filter == "upcoming":
                qs = qs.filter(status__in=[LiveSession.Status.SCHEDULED, LiveSession.Status.RESCHEDULED])
            else:
                qs = qs.filter(status=status_filter)

        course_id = (request.GET.get("course_id") or "").strip()
        if course_id.isdigit():
            qs = qs.filter(live_class__course_id=int(course_id))

        instructor_id = (request.GET.get("instructor_id") or "").strip()
        if instructor_id.isdigit():
            qs = qs.filter(live_class__instructor_id=int(instructor_id))

        q = (request.GET.get("q") or "").strip()
        if q:
            qs = qs.filter(
                Q(live_class__title__icontains=q)
                | Q(live_class__course__title__icontains=q)
                | Q(live_class__instructor__full_name__icontains=q)
            )

        try:
            page = max(1, int(request.GET.get("page") or 1))
            page_size = min(100, max(1, int(request.GET.get("page_size") or 25)))
        except ValueError:
            page, page_size = 1, 25

        total = qs.count()
        items = list(qs[(page - 1) * page_size : page * page_size])
        return JsonResponse(
            {
                "count": total,
                "page": page,
                "page_size": page_size,
                "results": [_session_payload(s, include_admin=True) for s in items],
            }
        )

    # POST: Create Live Class + Initial Session (Super Admin only)
    if request.user.role != User.Role.SUPER_ADMIN:
        return error("Only administrators can create live classes.", 403)

    data = json_body(request)
    if data is None:
        return error("Invalid live class payload.")

    title = str(data.get("title") or "").strip()
    description = str(data.get("description") or "").strip()
    category = str(data.get("category") or "Live workshop").strip()[:80]
    tz_name = str(data.get("timezone") or "Asia/Kolkata").strip()
    course_id = data.get("course_id")
    instructor_id = data.get("instructor_id") or request.user.pk

    if not title or len(title) > 200:
        return error("Enter a valid class title (1–200 characters).")
    try:
        ZoneInfo(tz_name)
    except ZoneInfoNotFoundError:
        return error("Select a valid IANA timezone.")

    course = Course.objects.filter(pk=course_id).first()
    if course is None:
        return error("Select a valid course.", 400)

    instructor = User.objects.filter(
        pk=instructor_id,
        role__in=[User.Role.SUPER_ADMIN, User.Role.INSTRUCTOR],
        is_active=True,
        is_email_verified=True,
    ).first()
    if instructor is None:
        return error("Select an authorized instructor or administrator.", 400)

    try:
        duration_minutes = int(data.get("duration_minutes") or 60)
        max_participants = int(data.get("max_participants") or 100)
        attendance_threshold = int(data.get("attendance_threshold_pct") or 60)
        min_att_mins = int(data.get("min_attendance_minutes") or 10)
    except (TypeError, ValueError):
        return error("Duration, max participants, and attendance thresholds must be valid numbers.")

    if duration_minutes < 5 or duration_minutes > 480:
        return error("Duration must be between 5 and 480 minutes.")
    if max_participants < 1 or max_participants > 1000:
        return error("Max participants must be between 1 and 1,000.")
    if attendance_threshold < 1 or attendance_threshold > 100:
        return error("Attendance threshold must be between 1% and 100%.")

    raw_start = data.get("scheduled_start")
    start_dt = parse_datetime(str(raw_start or ""))
    if start_dt is None:
        return error("Provide a valid ISO scheduled start date and time.")
    if timezone.is_naive(start_dt):
        start_dt = timezone.make_aware(start_dt, ZoneInfo(tz_name))
    end_dt = start_dt + timedelta(minutes=duration_minutes)

    # Check instructor schedule conflict
    conflict = LiveSession.objects.filter(
        live_class__instructor=instructor,
        status__in=[LiveSession.Status.SCHEDULED, LiveSession.Status.RESCHEDULED, LiveSession.Status.LIVE],
        scheduled_start__lt=end_dt,
        scheduled_end__gt=start_dt,
    ).exists()
    if conflict:
        return error("This instructor already has another live session scheduled during this time window.", 409)

    visibility = str(data.get("visibility") or LiveClass.Visibility.ENROLLED)
    if visibility not in LiveClass.Visibility.values:
        visibility = LiveClass.Visibility.ENROLLED

    with transaction.atomic():
        lc = LiveClass.objects.create(
            title=title,
            description=description,
            course=course,
            instructor=instructor,
            created_by=request.user,
            category=category,
            timezone=tz_name,
            duration_minutes=duration_minutes,
            visibility=visibility,
            max_participants=max_participants,
            allow_student_camera=bool(data.get("allow_student_camera", True)),
            allow_student_microphone=bool(data.get("allow_student_microphone", True)),
            allow_student_chat=bool(data.get("allow_student_chat", True)),
            allow_screen_sharing=bool(data.get("allow_screen_sharing", False)),
            recording_enabled=bool(data.get("recording_enabled", True)),
            attendance_threshold_pct=attendance_threshold,
            min_attendance_minutes=min_att_mins,
        )
        room_id = f"ls-live-{uuid.uuid4().hex[:16]}"
        session = LiveSession.objects.create(
            live_class=lc,
            scheduled_start=start_dt,
            scheduled_end=end_dt,
            status=LiveSession.Status.SCHEDULED,
            provider="livekit",
            provider_room_id=room_id,
            recording_status=(
                LiveSession.RecordingStatus.PENDING
                if lc.recording_enabled
                else LiveSession.RecordingStatus.NONE
            ),
            join_window_minutes=max(5, min(60, int(data.get("join_window_minutes") or 15))),
        )
        LiveClassAuditLog.objects.create(
            live_class=lc,
            session=session,
            actor=request.user,
            action="class_created",
            details={"title": lc.title, "course_id": course.pk, "instructor_id": instructor.pk},
        )

    return JsonResponse({"session": _session_payload(session, include_admin=True)}, status=201)


@require_http_methods(["GET", "PATCH"])
@admin_or_instructor
def admin_live_class_detail(request, session_id):
    session = (
        LiveSession.objects.select_related("live_class", "live_class__course", "live_class__instructor")
        .filter(pk=session_id)
        .first()
    )
    if session is None:
        return error("Live session not found.", 404)
    if not _can_manage_session(request.user, session):
        return error("Permission denied.", 403)

    if request.method == "GET":
        return JsonResponse({"session": _session_payload(session, include_admin=True)})

    if request.user.role != User.Role.SUPER_ADMIN:
        return error("Only administrators can edit live class settings.", 403)

    data = json_body(request)
    if data is None:
        return error("Invalid update payload.")

    lc = session.live_class
    changes = {}
    if "title" in data:
        title = str(data.get("title") or "").strip()
        if not title:
            return error("Title cannot be empty.")
        lc.title = title[:200]
        changes["title"] = lc.title
    if "description" in data:
        lc.description = str(data.get("description") or "").strip()
        changes["description"] = True
    if "instructor_id" in data:
        inst = User.objects.filter(
            pk=data["instructor_id"],
            role__in=[User.Role.SUPER_ADMIN, User.Role.INSTRUCTOR],
            is_active=True,
            is_email_verified=True,
        ).first()
        if inst is None:
            return error("Select an authorized instructor.")
        if lc.instructor_id != inst.pk:
            lc.instructor = inst
            changes["instructor_id"] = inst.pk
    for bool_field in (
        "allow_student_camera",
        "allow_student_microphone",
        "allow_student_chat",
        "allow_screen_sharing",
        "recording_enabled",
    ):
        if bool_field in data:
            setattr(lc, bool_field, bool(data[bool_field]))
            changes[bool_field] = bool(data[bool_field])

    lc.save()
    LiveClassAuditLog.objects.create(
        live_class=lc,
        session=session,
        actor=request.user,
        action="class_edited",
        details=changes,
    )
    return JsonResponse({"session": _session_payload(session, include_admin=True)})


@require_POST
@super_admin
def admin_live_session_cancel(request, session_id):
    session = (
        LiveSession.objects.select_related("live_class", "live_class__course", "live_class__instructor")
        .filter(pk=session_id)
        .first()
    )
    if session is None:
        return error("Live session not found.", 404)
    if session.status == LiveSession.Status.COMPLETED:
        return error("Completed sessions cannot be cancelled.", 409)

    data = json_body(request) or {}
    reason = str(data.get("reason") or "Cancelled by administrator.").strip()[:500]
    with transaction.atomic():
        session.status = LiveSession.Status.CANCELLED
        session.cancellation_reason = reason
        session.save(update_fields=["status", "cancellation_reason", "updated_at"])
        LiveClassReminder.objects.filter(
            session=session,
            notification_status=LiveClassReminder.NotificationStatus.PENDING,
        ).update(notification_status=LiveClassReminder.NotificationStatus.CANCELLED)
        LiveClassAuditLog.objects.create(
            live_class=session.live_class,
            session=session,
            actor=request.user,
            action="class_cancelled",
            details={"reason": reason},
        )
        _notify_enrolled_students(
            session,
            title=f"Live Class Cancelled: {session.live_class.title}",
            message=f"This live class has been cancelled. Reason: {reason}" if reason else "This live class has been cancelled.",
            dedupe_prefix="live-cancel",
            icon="bell",
        )
    return JsonResponse({"session": _session_payload(session, include_admin=True)})


@require_POST
@super_admin
def admin_live_session_reschedule(request, session_id):
    session = (
        LiveSession.objects.select_related("live_class", "live_class__course", "live_class__instructor")
        .filter(pk=session_id)
        .first()
    )
    if session is None:
        return error("Live session not found.", 404)
    if session.status in (LiveSession.Status.LIVE, LiveSession.Status.COMPLETED):
        return error("Live or completed sessions cannot be rescheduled.", 409)

    data = json_body(request) or {}
    start_dt = parse_datetime(str(data.get("scheduled_start") or ""))
    if start_dt is None:
        return error("Provide a valid scheduled_start timestamp.")
    if timezone.is_naive(start_dt):
        start_dt = timezone.make_aware(start_dt, ZoneInfo(session.live_class.timezone or "UTC"))

    duration = int(data.get("duration_minutes") or session.live_class.duration_minutes)
    end_dt = start_dt + timedelta(minutes=duration)

    conflict = LiveSession.objects.filter(
        live_class__instructor=session.live_class.instructor,
        status__in=[LiveSession.Status.SCHEDULED, LiveSession.Status.RESCHEDULED, LiveSession.Status.LIVE],
        scheduled_start__lt=end_dt,
        scheduled_end__gt=start_dt,
    ).exclude(pk=session.pk).exists()
    if conflict:
        return error("Instructor has a conflicting session in that time window.", 409)

    with transaction.atomic():
        if duration != session.live_class.duration_minutes:
            session.live_class.duration_minutes = duration
            session.live_class.save(update_fields=["duration_minutes", "updated_at"])
        session.scheduled_start = start_dt
        session.scheduled_end = end_dt
        session.status = LiveSession.Status.RESCHEDULED
        session.save(update_fields=["scheduled_start", "scheduled_end", "status", "updated_at"])
        LiveClassAuditLog.objects.create(
            live_class=session.live_class,
            session=session,
            actor=request.user,
            action="class_rescheduled",
            details={"scheduled_start": start_dt.isoformat(), "duration_minutes": duration},
        )
        _notify_enrolled_students(
            session,
            title=f"Live Class Rescheduled: {session.live_class.title}",
            message=f"Moved to {start_dt.strftime('%b %d, %Y at %H:%M %Z')}.",
            dedupe_prefix="live-reschedule",
            icon="calendar",
        )
    return JsonResponse({"session": _session_payload(session, include_admin=True)})


@require_POST
@admin_or_instructor
def admin_live_session_start(request, session_id):
    session = (
        LiveSession.objects.select_related("live_class", "live_class__course", "live_class__instructor")
        .filter(pk=session_id)
        .first()
    )
    if session is None:
        return error("Live session not found.", 404)
    if not _can_manage_session(request.user, session):
        return error("Only the assigned instructor or an administrator can start this session.", 403)
    if session.status in (LiveSession.Status.CANCELLED, LiveSession.Status.COMPLETED):
        return error(f"Cannot start a {session.status} session.", 409)

    try:
        livekit.create_room(session.provider_room_id, max_participants=session.live_class.max_participants)
        token_bundle = livekit.build_access_token(
            room_name=session.provider_room_id,
            identity=f"instructor-{request.user.pk}",
            participant_name=request.user.full_name or request.user.email,
            is_instructor=True,
            metadata={"user_id": request.user.pk, "role": request.user.role, "session_id": session.pk},
        )
    except livekit.LiveKitError as exc:
        return error(str(exc), exc.status_code)

    if session.status != LiveSession.Status.LIVE:
        with transaction.atomic():
            session.status = LiveSession.Status.LIVE
            session.actual_start = session.actual_start or timezone.now()
            session.save(update_fields=["status", "actual_start", "updated_at"])
            LiveClassAuditLog.objects.create(
                live_class=session.live_class,
                session=session,
                actor=request.user,
                action="session_started",
                details={"room_id": session.provider_room_id},
            )
            _notify_enrolled_students(
                session,
                title=f"Live Now: {session.live_class.title}",
                message="Your live class has started. Join now from Live Classes.",
                dedupe_prefix="live-started",
                icon="radio",
            )

    return JsonResponse({"session": _session_payload(session, include_admin=True), "connection": token_bundle})


@require_POST
@admin_or_instructor
def admin_live_session_end(request, session_id):
    session = (
        LiveSession.objects.select_related("live_class", "live_class__course", "live_class__instructor")
        .filter(pk=session_id)
        .first()
    )
    if session is None:
        return error("Live session not found.", 404)
    if not _can_manage_session(request.user, session):
        return error("Only the assigned instructor or an administrator can end this session.", 403)
    if session.status == LiveSession.Status.COMPLETED:
        return JsonResponse({"session": _session_payload(session, include_admin=True), "already_ended": True})
    if session.status != LiveSession.Status.LIVE:
        return error("Only a currently live session can be ended.", 409)

    ended_by = (
        "administrator"
        if request.user.role == User.Role.SUPER_ADMIN and session.live_class.instructor_id != request.user.pk
        else "instructor"
    )
    end_reason = (
        "This live class has been ended by the administrator."
        if ended_by == "administrator"
        else "Your instructor has ended this live class."
    )
    updated_session, _ = terminate_live_session(
        session.pk,
        ended_by=ended_by,
        end_reason=end_reason,
        actor=request.user,
    )
    return JsonResponse({"session": _session_payload(updated_session or session, include_admin=True)})


@require_http_methods(["GET", "PATCH"])
@admin_or_instructor
def admin_live_session_attendance(request, session_id):
    session = LiveSession.objects.select_related("live_class", "live_class__course").filter(pk=session_id).first()
    if session is None:
        return error("Live session not found.", 404)
    if not _can_manage_session(request.user, session):
        return error("Permission denied.", 403)

    if request.method == "GET":
        enrollments = Enrollment.objects.filter(course=session.live_class.course, active=True).select_related("student")
        att_map = {a.student_id: a for a in LiveClassAttendance.objects.filter(session=session)}
        rows = []
        for enr in enrollments:
            att = att_map.get(enr.student_id)
            rows.append(
                {
                    "student_id": enr.student_id,
                    "student_name": enr.student.full_name,
                    "student_email": enr.student.email,
                    "attendance_status": att.attendance_status if att else "absent",
                    "attendance_percentage": att.attendance_percentage if att else 0,
                    "verified_seconds": att.total_verified_attendance_seconds if att else 0,
                    "eligible": att.eligible if att else False,
                    "joined_at": att.joined_at.isoformat() if att and att.joined_at else None,
                    "left_at": att.left_at.isoformat() if att and att.left_at else None,
                    "correction_note": att.correction_note if att else "",
                }
            )
        return JsonResponse({"session": _session_payload(session, include_admin=True), "results": rows})

    # PATCH: Authorized attendance correction
    data = json_body(request) or {}
    student_id = data.get("student_id")
    new_status = str(data.get("attendance_status") or "").strip()
    note = str(data.get("correction_note") or "").strip()[:300]
    if new_status not in LiveClassAttendance.AttendanceStatus.values:
        return error("Invalid attendance status.")
    if not _student_enrolled(User.objects.filter(pk=student_id).first(), session.live_class.course_id):
        return error("Student is not enrolled in this course.", 404)

    att, _ = LiveClassAttendance.objects.get_or_create(session=session, student_id=student_id)
    att.attendance_status = new_status
    att.eligible = new_status in (
        LiveClassAttendance.AttendanceStatus.PRESENT,
        LiveClassAttendance.AttendanceStatus.LATE,
    )
    att.corrected_by = request.user
    att.correction_note = note
    att.save()
    LiveClassAuditLog.objects.create(
        live_class=session.live_class,
        session=session,
        actor=request.user,
        action="attendance_corrected",
        details={"student_id": student_id, "status": new_status, "note": note},
    )
    return JsonResponse({"detail": "Attendance updated."})


@require_POST
@admin_or_instructor
def admin_live_session_recording(request, session_id):
    session = LiveSession.objects.select_related("live_class", "live_class__course").filter(pk=session_id).first()
    if session is None:
        return error("Live session not found.", 404)
    if not _can_manage_session(request.user, session):
        return error("Permission denied.", 403)

    data = json_body(request) or {}
    action = str(data.get("action") or "attach").strip().lower()

    if action == "revoke":
        LiveRecording.objects.filter(session=session).update(
            recording_status=LiveRecording.Status.REVOKED,
            revoked_at=timezone.now(),
        )
        session.recording_status = LiveSession.RecordingStatus.UNAVAILABLE
        session.save(update_fields=["recording_status", "updated_at"])
        LiveClassAuditLog.objects.create(
            live_class=session.live_class,
            session=session,
            actor=request.user,
            action="recording_revoked",
            details={},
        )
        return JsonResponse({"session": _session_payload(session, include_admin=True)})

    mux_video_id = data.get("mux_video_id")
    if not mux_video_id:
        return error("Select a Mux video recording to attach.")
    mux_video = MuxVideoAsset.objects.filter(pk=mux_video_id).first()
    if mux_video is None:
        return error("Mux video asset not found.", 404)

    rec, _ = LiveRecording.objects.update_or_create(
        session=session,
        defaults={
            "provider": "mux",
            "mux_video": mux_video,
            "recording_status": LiveRecording.Status.READY if mux_video.is_ready else LiveRecording.Status.PROCESSING,
            "duration_seconds": int(mux_video.duration_seconds or 0),
        },
    )
    session.recording_status = (
        LiveSession.RecordingStatus.AVAILABLE if rec.recording_status == LiveRecording.Status.READY else LiveSession.RecordingStatus.PROCESSING
    )
    session.save(update_fields=["recording_status", "updated_at"])
    LiveClassAuditLog.objects.create(
        live_class=session.live_class,
        session=session,
        actor=request.user,
        action="recording_attached",
        details={"mux_video_id": str(mux_video.pk)},
    )
    if rec.recording_status == LiveRecording.Status.READY:
        _notify_enrolled_students(
            session,
            title=f"Recording Available: {session.live_class.title}",
            message="The class recording is now ready to watch in Live Classes -> Recordings.",
            dedupe_prefix="live-recording",
            icon="video",
        )
    return JsonResponse({"session": _session_payload(session, include_admin=True)})


# ---------------------------------------------------------------------------
# STUDENT LIVE CLASS APIS
# ---------------------------------------------------------------------------


def _student_sessions_queryset(student):
    enrolled_course_ids = Enrollment.objects.filter(student=student, active=True).values_list("course_id", flat=True)
    return (
        LiveSession.objects.filter(live_class__course_id__in=enrolled_course_ids)
        .select_related("live_class", "live_class__course", "live_class__instructor")
        .prefetch_related("attendances", "recordings", "reminders")
    )


def _serialize_student_sessions(student, sessions) -> list[dict]:
    session_ids = [s.pk for s in sessions]
    att_map = {
        a.session_id: a
        for a in LiveClassAttendance.objects.filter(student=student, session_id__in=session_ids)
    }
    rem_map: dict[int, list[str]] = {}
    for r in LiveClassReminder.objects.filter(
        student=student,
        session_id__in=session_ids,
        notification_status__in=[LiveClassReminder.NotificationStatus.PENDING, LiveClassReminder.NotificationStatus.SENT],
    ):
        rem_map.setdefault(r.session_id, []).append(r.reminder_type)

    return [
        _session_payload(
            s,
            attendance=att_map.get(s.pk),
            reminder_types=rem_map.get(s.pk, []),
            include_admin=False,
        )
        for s in sessions
    ]


@require_GET
@authenticated_student
def student_live_classes(request, scope="all"):
    reconcile_expired_live_sessions()
    qs = _student_sessions_queryset(request.user)
    if scope == "upcoming":
        qs = qs.filter(status__in=[LiveSession.Status.SCHEDULED, LiveSession.Status.RESCHEDULED])
    elif scope == "live_now":
        qs = qs.filter(status=LiveSession.Status.LIVE)
    elif scope == "past":
        qs = qs.filter(status__in=[LiveSession.Status.COMPLETED, LiveSession.Status.CANCELLED])
    elif scope == "recordings":
        qs = qs.filter(status=LiveSession.Status.COMPLETED)

    sessions = list(qs.order_by("scheduled_start")[:100])
    results = _serialize_student_sessions(request.user, sessions)
    if scope == "attendance":
        total = len(results)
        attended = sum(1 for r in results if r.get("my_attendance", {}).get("join_count", 0) > 0)
        missed = sum(
            1
            for r in results
            if r["status"] == LiveSession.Status.COMPLETED and r.get("my_attendance", {}).get("join_count", 0) == 0
        )
        avg_pct = (
            round(sum(r.get("my_attendance", {}).get("percentage", 0) for r in results) / total)
            if total > 0
            else 0
        )
        return JsonResponse(
            {
                "summary": {
                    "total_sessions": total,
                    "attended": attended,
                    "missed": missed,
                    "average_percentage": avg_pct,
                },
                "results": results,
            }
        )
    return JsonResponse({"results": results})


@require_GET
@authenticated_student
def student_live_session_details(request, session_id):
    reconcile_expired_live_sessions()
    session = _student_sessions_queryset(request.user).filter(pk=session_id).first()
    if session is None:
        return error("Live class session not found or you are not enrolled in this course.", 404)
    serialized = _serialize_student_sessions(request.user, [session])[0]
    return JsonResponse({"session": serialized})


@require_POST
@authenticated_student
@rate_limited_api(limit=60, period=300)
def student_live_session_join(request, session_id):
    reconcile_expired_live_sessions()
    session = (
        LiveSession.objects.select_related("live_class", "live_class__course", "live_class__instructor")
        .filter(pk=session_id)
        .first()
    )
    if session is None:
        return error("Live class session not found.", 404)

    is_privileged = _can_manage_session(request.user, session)
    if not is_privileged and not _student_enrolled(request.user, session.live_class.course_id):
        return error("You must be enrolled in this course to join the live class.", 403)

    if session.status in (LiveSession.Status.CANCELLED, LiveSession.Status.COMPLETED, LiveSession.Status.FAILED):
        msg = (
            session.end_reason
            or session.cancellation_reason
            or f"This session is {session.status} and cannot be joined."
        )
        return error(msg, 409)

    now = timezone.now()
    join_opens_at = session.scheduled_start - timedelta(minutes=session.join_window_minutes or 15)
    if session.status != LiveSession.Status.LIVE and now < join_opens_at:
        return error("The classroom lobby is not open yet. Please return closer to the start time.", 409)

    if not is_privileged:
        current_connected = LiveClassAttendance.objects.filter(session=session, currently_connected=True).count()
        if current_connected >= session.live_class.max_participants:
            return error("This live classroom has reached maximum participant capacity.", 409)

    lc = session.live_class
    try:
        token_bundle = livekit.build_access_token(
            room_name=session.provider_room_id,
            identity=f"{'instructor' if is_privileged else 'student'}-{request.user.pk}",
            participant_name=request.user.full_name or request.user.email,
            is_instructor=is_privileged,
            allow_camera=lc.allow_student_camera,
            allow_microphone=lc.allow_student_microphone,
            allow_chat=lc.allow_student_chat,
            allow_screen_share=lc.allow_screen_sharing,
            metadata={"user_id": request.user.pk, "role": request.user.role, "session_id": session.pk},
        )
    except livekit.LiveKitError as exc:
        return error(str(exc), exc.status_code)

    if not is_privileged:
        with transaction.atomic():
            att, created = LiveClassAttendance.objects.select_for_update().get_or_create(
                session=session,
                student=request.user,
            )
            if not att.joined_at:
                att.joined_at = now
            att.last_seen_at = now
            att.currently_connected = True
            att.join_count += 1
            _recalculate_attendance(att, session)
            att.save()

    return JsonResponse({"session": _session_payload(session), "connection": token_bundle})


@require_POST
@authenticated_student
def student_live_session_leave(request, session_id):
    session = LiveSession.objects.select_related("live_class").filter(pk=session_id).first()
    if session is None:
        return error("Live class session not found.", 404)

    now = timezone.now()
    with transaction.atomic():
        att = LiveClassAttendance.objects.select_for_update().filter(
            session=session,
            student=request.user,
        ).first()
        if att is None:
            return JsonResponse({"detail": "No attendance record found."})

        if att.currently_connected and att.last_seen_at:
            # Server-side elapsed delta (bounded by session duration + buffer, never trusting client duration)
            max_cap = (session.live_class.duration_minutes * 60) + 1800
            elapsed = max(0, int((now - att.last_seen_at).total_seconds()))
            att.total_verified_attendance_seconds = min(
                max_cap,
                att.total_verified_attendance_seconds + elapsed,
            )
        att.currently_connected = False
        att.left_at = now
        att.last_seen_at = now
        _recalculate_attendance(att, session)
        att.save()

    return JsonResponse(
        {
            "attendance": {
                "status": att.attendance_status,
                "percentage": att.attendance_percentage,
                "eligible": att.eligible,
                "verified_seconds": att.total_verified_attendance_seconds,
            }
        }
    )


@require_http_methods(["POST", "DELETE"])
@authenticated_student
def student_live_session_reminders(request, session_id):
    session = _student_sessions_queryset(request.user).filter(pk=session_id).first()
    if session is None:
        return error("Live class session not found.", 404)

    data = json_body(request) or {}
    reminder_type = str(data.get("reminder_type") or LiveClassReminder.ReminderType.M15)
    if reminder_type not in LiveClassReminder.ReminderType.values:
        return error("Invalid reminder type. Use '24h', '1h', or '15m'.")

    if request.method == "DELETE":
        LiveClassReminder.objects.filter(
            student=request.user,
            session=session,
            reminder_type=reminder_type,
        ).delete()
        remaining = list(
            LiveClassReminder.objects.filter(student=request.user, session=session).values_list("reminder_type", flat=True)
        )
        return JsonResponse({"reminders": remaining})

    offsets = {
        LiveClassReminder.ReminderType.H24: timedelta(hours=24),
        LiveClassReminder.ReminderType.H1: timedelta(hours=1),
        LiveClassReminder.ReminderType.M15: timedelta(minutes=15),
    }
    notify_at = session.scheduled_start - offsets[reminder_type]
    reminder, _ = LiveClassReminder.objects.get_or_create(
        student=request.user,
        session=session,
        reminder_type=reminder_type,
        defaults={
            "scheduled_notification_time": notify_at,
            "notification_status": LiveClassReminder.NotificationStatus.PENDING,
        },
    )
    all_rems = list(
        LiveClassReminder.objects.filter(student=request.user, session=session).values_list("reminder_type", flat=True)
    )
    return JsonResponse(
        {
            "reminder_id": reminder.pk,
            "reminders": all_rems,
            "email_delivery_configured": bool(getattr(settings, "EMAIL_HOST", "")),
        }
    )


@require_GET
@authenticated_student
def student_live_session_calendar_ics(request, session_id):
    session = _student_sessions_queryset(request.user).filter(pk=session_id).first()
    if session is None:
        return error("Live class session not found.", 404)

    lc = session.live_class
    dt_start = session.scheduled_start.astimezone(ZoneInfo("UTC")).strftime("%Y%m%dT%H%M%SZ")
    dt_end = session.scheduled_end.astimezone(ZoneInfo("UTC")).strftime("%Y%m%dT%H%M%SZ")
    dt_stamp = timezone.now().astimezone(ZoneInfo("UTC")).strftime("%Y%m%dT%H%M%SZ")
    summary = lc.title.replace("\n", " ").replace(",", "\\,")
    desc = (lc.description or f"{lc.course.title} live session").replace("\n", "\\n").replace(",", "\\,")
    instructor_name = (lc.instructor.full_name or lc.instructor.email).replace(",", "\\,")

    ics_content = "\r\n".join(
        [
            "BEGIN:VCALENDAR",
            "VERSION:2.0",
            "PRODID:-//LearnIsphere//Live Classes//EN",
            "CALSCALE:GREGORIAN",
            "BEGIN:VEVENT",
            f"UID:live-session-{session.pk}@learnisphere.com",
            f"DTSTAMP:{dt_stamp}",
            f"DTSTART:{dt_start}",
            f"DTEND:{dt_end}",
            f"SUMMARY:{summary} ({lc.course.title})",
            f"DESCRIPTION:{desc}\\nInstructor: {instructor_name}\\nTimezone: {lc.timezone}",
            "END:VEVENT",
            "END:VCALENDAR",
            "",
        ]
    )
    response = HttpResponse(ics_content, content_type="text/calendar; charset=utf-8")
    response["Content-Disposition"] = f'attachment; filename="learnisphere-live-{session.pk}.ics"'
    return response


@require_GET
@authenticated_student
def student_live_recording_playback(request, session_id):
    session = _student_sessions_queryset(request.user).filter(pk=session_id).first()
    if session is None:
        return error("Live class session not found.", 404)

    rec = session.recordings.filter(recording_status=LiveRecording.Status.READY).select_related("mux_video").first()
    if rec is None or rec.mux_video is None or not rec.mux_video.is_ready:
        return error("No verified recording is available for this session.", 404)

    try:
        bundle = mux.create_signed_playback_bundle(
            rec.mux_video.playback_id,
            user=request.user,
            course_id=session.live_class.course_id,
        )
    except mux.MuxError as exc:
        return error(str(exc), exc.status_code)

    return JsonResponse(
        {
            "session": _session_payload(session),
            "playback": bundle,
            "duration_seconds": rec.duration_seconds,
        }
    )


# ---------------------------------------------------------------------------
# LIVEKIT WEBHOOK
# ---------------------------------------------------------------------------


@csrf_exempt
@require_POST
def livekit_webhook(request):
    try:
        event = livekit.verify_webhook(
            request.body,
            request.META.get("HTTP_AUTHORIZATION", ""),
        )
    except livekit.LiveKitError as exc:
        return error(str(exc), exc.status_code)

    event_id = str(event.get("id") or "")
    event_type = str(event.get("event") or "")
    if not event_id:
        return error("Missing webhook event ID.", 400)

    with transaction.atomic():
        _, created = WebhookEvent.objects.get_or_create(
            event_id=f"livekit:{event_id}",
            defaults={"event_type": event_type},
        )
        if not created:
            return JsonResponse({"detail": "Duplicate event ignored."})

        room = event.get("room") or {}
        room_name = str(room.get("name") or "")
        session = LiveSession.objects.select_related("live_class").filter(provider_room_id=room_name).first()
        if session is None:
            return JsonResponse({"detail": "No matching session."})

        now = timezone.now()
        if event_type == "room_started":
            if session.status in (LiveSession.Status.SCHEDULED, LiveSession.Status.RESCHEDULED):
                session.status = LiveSession.Status.LIVE
                session.actual_start = session.actual_start or now
                session.save(update_fields=["status", "actual_start", "updated_at"])
        elif event_type == "room_finished":
            if session.status == LiveSession.Status.LIVE:
                session.status = LiveSession.Status.COMPLETED
                session.actual_end = now
                session.save(update_fields=["status", "actual_end", "updated_at"])
                for att in LiveClassAttendance.objects.select_for_update().filter(session=session):
                    if att.currently_connected and att.last_seen_at:
                        att.total_verified_attendance_seconds += max(0, int((now - att.last_seen_at).total_seconds()))
                        att.currently_connected = False
                        att.left_at = now
                    _recalculate_attendance(att, session)
                    att.save()
        elif event_type in ("participant_joined", "participant_left"):
            participant = event.get("participant") or {}
            identity = str(participant.get("identity") or "")
            if identity.startswith("student-"):
                try:
                    student_id = int(identity.split("-", 1)[1])
                except (ValueError, IndexError):
                    student_id = None
                if student_id:
                    att, _ = LiveClassAttendance.objects.select_for_update().get_or_create(
                        session=session,
                        student_id=student_id,
                    )
                    if event_type == "participant_joined":
                        att.joined_at = att.joined_at or now
                        att.last_seen_at = now
                        att.currently_connected = True
                        att.join_count += 1
                    else:
                        if att.currently_connected and att.last_seen_at:
                            att.total_verified_attendance_seconds += max(0, int((now - att.last_seen_at).total_seconds()))
                        att.currently_connected = False
                        att.left_at = now
                        att.last_seen_at = now
                    _recalculate_attendance(att, session)
                    att.save()
        elif event_type in ("egress_started", "egress_ended"):
            egress = event.get("egressInfo") or {}
            egress_id = str(egress.get("egressId") or "")
            if event_type == "egress_started" and egress_id:
                LiveRecording.objects.get_or_create(
                    provider_recording_id=egress_id,
                    defaults={
                        "session": session,
                        "provider": "livekit",
                        "recording_status": LiveRecording.Status.PROCESSING,
                    },
                )
                session.recording_status = LiveSession.RecordingStatus.PROCESSING
                session.save(update_fields=["recording_status", "updated_at"])
            elif event_type == "egress_ended" and egress_id:
                rec = LiveRecording.objects.filter(provider_recording_id=egress_id).first()
                if rec:
                    err_msg = str(egress.get("error") or "")
                    if err_msg:
                        rec.recording_status = LiveRecording.Status.FAILED
                        rec.processing_error = err_msg[:500]
                        session.recording_status = LiveSession.RecordingStatus.FAILED
                    else:
                        rec.recording_status = LiveRecording.Status.PROCESSING
                        session.recording_status = LiveSession.RecordingStatus.PROCESSING
                    rec.save()
                    session.save(update_fields=["recording_status", "updated_at"])

    return JsonResponse({"detail": "Processed."})
