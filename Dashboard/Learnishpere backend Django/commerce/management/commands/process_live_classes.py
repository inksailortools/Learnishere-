from datetime import timedelta
import smtplib

from django.conf import settings
from django.core.mail import send_mail
from django.core.management.base import BaseCommand
from django.utils import timezone

from commerce.live_lifecycle import reconcile_expired_live_sessions
from commerce.notifications_engine import process_due_campaigns
from commerce.models import (
    LiveClassReminder,
    LiveSession,
    StudentNotification,
)


class Command(BaseCommand):
    help = "Process due live class reminders, recover stale live sessions, and mark missed sessions."

    def handle(self, *args, **options):
        now = timezone.now()
        sent_reminders = 0
        recovered_sessions = 0
        missed_sessions = 0

        # 1. Process due reminders
        due = (
            LiveClassReminder.objects.filter(
                notification_status=LiveClassReminder.NotificationStatus.PENDING,
                scheduled_notification_time__lte=now,
                session__status__in=[LiveSession.Status.SCHEDULED, LiveSession.Status.RESCHEDULED],
            )
            .select_related("student", "session", "session__live_class")
        )
        for rem in due:
            prefs = rem.student.get_notification_preferences() if hasattr(rem.student, "get_notification_preferences") else {}
            if prefs.get("in_app_notifications", True) and prefs.get("live_class_reminders", True):
                dedupe = f"live-reminder:{rem.session_id}:{rem.reminder_type}:{rem.student_id}"
                if not StudentNotification.objects.filter(student=rem.student, dedupe_key=dedupe).exists():
                    StudentNotification.objects.create(
                        student=rem.student,
                        kind=StudentNotification.Kind.COURSE,
                        title=f"Upcoming Live Class ({rem.reminder_type}): {rem.session.live_class.title}",
                        message=f"Starts at {rem.session.scheduled_start.strftime('%b %d, %H:%M %Z')}.",
                        icon="bell",
                        metadata={"session_id": rem.session_id},
                        dedupe_key=dedupe,
                    )
            if prefs.get("email_notifications", True) and getattr(settings, "EMAIL_HOST", ""):
                try:
                    send_mail(
                        f"Reminder: {rem.session.live_class.title}",
                        f"Your live class starts at {rem.session.scheduled_start.isoformat()}.",
                        settings.DEFAULT_FROM_EMAIL,
                        [rem.student.email],
                        fail_silently=False,
                    )
                except (OSError, smtplib.SMTPException) as exc:
                    rem.notification_status = LiveClassReminder.NotificationStatus.FAILED
                    rem.error_message = str(exc)[:300]
                    rem.save(update_fields=["notification_status", "error_message"])
                    continue

            rem.notification_status = LiveClassReminder.NotificationStatus.SENT
            rem.sent_at = now
            rem.save(update_fields=["notification_status", "sent_at"])
            sent_reminders += 1

        # 2 & 3. Terminate expired live sessions and mark missed scheduled sessions
        recovered_sessions, missed_sessions = reconcile_expired_live_sessions(now=now)
        dispatched_campaigns = process_due_campaigns(now=now)

        self.stdout.write(
            f"Processed reminders={sent_reminders}, recovered={recovered_sessions}, missed={missed_sessions}, campaigns={dispatched_campaigns}"
        )
