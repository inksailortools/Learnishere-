from datetime import timedelta
import logging

from django.db import transaction
from django.utils import timezone

from . import livekit
from .models import (
    Enrollment,
    LiveClassAttendance,
    LiveClassAuditLog,
    LiveSession,
    StudentNotification,
)

logger = logging.getLogger(__name__)


def recalculate_attendance(att: LiveClassAttendance, session: LiveSession) -> None:
    scheduled_seconds = max(60, int(session.live_class.duration_minutes * 60))
    if session.actual_start and session.actual_end and session.actual_end > session.actual_start:
        base_seconds = max(60, int((session.actual_end - session.actual_start).total_seconds()))
    elif session.actual_start and session.status == LiveSession.Status.LIVE:
        base_seconds = max(60, int((timezone.now() - session.actual_start).total_seconds()))
    else:
        base_seconds = scheduled_seconds

    denominator = min(scheduled_seconds, max(base_seconds, scheduled_seconds // 2))
    pct = min(100, int(round((att.total_verified_attendance_seconds / max(1, denominator)) * 100)))
    att.attendance_percentage = pct

    min_seconds = session.live_class.min_attendance_minutes * 60
    eligible = (
        pct >= session.live_class.attendance_threshold_pct
        and att.total_verified_attendance_seconds >= min_seconds
    )
    att.eligible = eligible

    if att.join_count == 0:
        att.attendance_status = LiveClassAttendance.AttendanceStatus.ABSENT
    elif eligible:
        late_threshold = (session.actual_start or session.scheduled_start) + timedelta(minutes=10)
        if att.joined_at and att.joined_at > late_threshold:
            att.attendance_status = LiveClassAttendance.AttendanceStatus.LATE
        else:
            att.attendance_status = LiveClassAttendance.AttendanceStatus.PRESENT
    else:
        att.attendance_status = LiveClassAttendance.AttendanceStatus.PARTIAL


def notify_enrolled_students(
    session: LiveSession,
    *,
    event_type: str,
    title: str,
    message: str,
    ended_by: str = "",
    end_reason: str = "",
    actual_end_iso: str | None = None,
    dedupe_prefix: str,
) -> int:
    enrolled_ids = list(
        Enrollment.objects.filter(course_id=session.live_class.course_id, active=True)
        .values_list("student_id", flat=True)
        .distinct()
    )
    created = 0
    for student_id in enrolled_ids:
        dedupe = f"{dedupe_prefix}:{session.pk}:{student_id}"
        _, was_created = StudentNotification.objects.get_or_create(
            student_id=student_id,
            dedupe_key=dedupe,
            defaults={
                "kind": StudentNotification.Kind.COURSE,
                "title": title,
                "message": message,
                "icon": "radio",
                "metadata": {
                    "event_type": event_type,
                    "session_id": session.pk,
                    "course_id": session.live_class.course_id,
                    "class_title": session.live_class.title,
                    "ended_by": ended_by,
                    "end_reason": end_reason,
                    "actual_end": actual_end_iso,
                },
            },
        )
        if was_created:
            created += 1
    return created


def terminate_live_session(
    session_id: int,
    *,
    ended_by: str,
    end_reason: str,
    actor=None,
    now=None,
) -> tuple[LiveSession | None, bool]:
    """Atomically and idempotently terminate a live session, finalize attendance,
    notify enrolled students, and close the LiveKit room.
    """
    now = now or timezone.now()
    room_id = ""
    terminated = False

    with transaction.atomic():
        session = (
            LiveSession.objects.select_for_update()
            .select_related("live_class", "live_class__course", "live_class__instructor")
            .filter(pk=session_id)
            .first()
        )
        if session is None:
            return None, False

        if session.status != LiveSession.Status.LIVE:
            return session, False

        session.status = LiveSession.Status.COMPLETED
        session.actual_end = session.actual_end or now
        session.ended_by = ended_by
        session.end_reason = end_reason[:500]
        if session.live_class.recording_enabled and session.recording_status == LiveSession.RecordingStatus.PENDING:
            session.recording_status = LiveSession.RecordingStatus.PROCESSING
        session.save(
            update_fields=[
                "status",
                "actual_end",
                "ended_by",
                "end_reason",
                "recording_status",
                "updated_at",
            ]
        )

        for att in LiveClassAttendance.objects.select_for_update().filter(session=session):
            if att.currently_connected and att.last_seen_at:
                delta = max(0, int((now - att.last_seen_at).total_seconds()))
                att.total_verified_attendance_seconds += delta
                att.currently_connected = False
                att.left_at = now
            recalculate_attendance(att, session)
            att.save()

        LiveClassAuditLog.objects.create(
            live_class=session.live_class,
            session=session,
            actor=actor,
            action="session_ended" if ended_by != "scheduler" else "session_auto_ended",
            details={
                "actual_end": session.actual_end.isoformat(),
                "ended_by": ended_by,
                "end_reason": end_reason,
            },
        )

        notify_enrolled_students(
            session,
            event_type="CLASS_ENDED",
            title=f"Class Ended: {session.live_class.title}",
            message=end_reason,
            ended_by=ended_by,
            end_reason=end_reason,
            actual_end_iso=session.actual_end.isoformat(),
            dedupe_prefix="class-ended",
        )
        room_id = session.provider_room_id
        terminated = True

    if terminated and room_id:
        try:
            livekit.delete_room(room_id)
        except Exception:
            logger.exception("Failed to delete LiveKit room %s after ending session %s", room_id, session_id)

    return session, terminated


def reconcile_expired_live_sessions(now=None) -> tuple[int, int]:
    """Terminate all LIVE sessions whose scheduled_end has passed and mark overdue unstarted sessions."""
    now = now or timezone.now()
    ended_count = 0

    expired_ids = list(
        LiveSession.objects.filter(
            status=LiveSession.Status.LIVE,
            scheduled_end__lte=now,
        ).values_list("pk", flat=True)
    )
    for sid in expired_ids:
        _, terminated = terminate_live_session(
            sid,
            ended_by="scheduler",
            end_reason="This live class has ended because its scheduled time is over.",
            now=now,
        )
        if terminated:
            ended_count += 1

    missed_cutoff = now - timedelta(hours=1)
    missed_count = LiveSession.objects.filter(
        status__in=[LiveSession.Status.SCHEDULED, LiveSession.Status.RESCHEDULED],
        scheduled_end__lt=missed_cutoff,
    ).update(
        status=LiveSession.Status.FAILED,
        ended_by="scheduler",
        end_reason="Scheduled class window expired without starting.",
        updated_at=now,
    )
    return ended_count, missed_count
