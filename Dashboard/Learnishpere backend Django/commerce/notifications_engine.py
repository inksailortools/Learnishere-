from datetime import timedelta
from html.parser import HTMLParser
import html as html_lib
import logging
import os
import re

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.exceptions import PermissionDenied
from django.core.mail import EmailMultiAlternatives
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from .models import (
    Course,
    CourseLesson,
    Enrollment,
    LessonProgress,
    LiveSession,
    NotificationAuditLog,
    NotificationCampaign,
    NotificationDelivery,
    NotificationSettings,
    NotificationTemplate,
    Order,
    PushSubscription,
    StudentNotification,
)

logger = logging.getLogger(__name__)
User = get_user_model()

ALLOWED_TAGS = {
    "p", "br", "b", "strong", "i", "em", "u", "s",
    "h1", "h2", "h3", "h4", "ul", "ol", "li",
    "blockquote", "code", "pre", "a",
}
VOID_TAGS = {"br"}


class _SafeHtmlSanitizer(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=False)
        self.parts: list[str] = []
        self.skip_depth = 0

    def handle_starttag(self, tag, attrs):
        tag_l = tag.lower()
        if tag_l in ("script", "style", "iframe", "object", "embed"):
            self.skip_depth += 1
            return
        if self.skip_depth > 0 or tag_l not in ALLOWED_TAGS:
            return
        if tag_l == "a":
            href = ""
            for k, v in attrs:
                if k.lower() == "href" and v:
                    v_clean = v.strip()
                    if v_clean.startswith(("http://", "https://", "/", "mailto:")):
                        href = html_lib.escape(v_clean, quote=True)
            if href:
                self.parts.append(f'<a href="{href}" target="_blank" rel="noopener noreferrer">')
            else:
                self.parts.append("<a>")
        elif tag_l in VOID_TAGS:
            self.parts.append(f"<{tag_l}>")
        else:
            self.parts.append(f"<{tag_l}>")

    def handle_endtag(self, tag):
        tag_l = tag.lower()
        if tag_l in ("script", "style", "iframe", "object", "embed"):
            if self.skip_depth > 0:
                self.skip_depth -= 1
            return
        if self.skip_depth > 0 or tag_l not in ALLOWED_TAGS or tag_l in VOID_TAGS:
            return
        self.parts.append(f"</{tag_l}>")

    def handle_data(self, data):
        if self.skip_depth == 0:
            self.parts.append(html_lib.escape(data))

    def handle_entityref(self, name):
        if self.skip_depth == 0:
            self.parts.append(f"&{name};")

    def handle_charref(self, name):
        if self.skip_depth == 0:
            self.parts.append(f"&#{name};")


def sanitize_html(raw_html: str) -> str:
    if not raw_html:
        return ""
    parser = _SafeHtmlSanitizer()
    parser.feed(raw_html)
    parser.close()
    return "".join(parser.parts).strip()


def html_to_plain_text(raw_html: str) -> str:
    text = re.sub(r"<br\s*/?>", "\n", raw_html or "", flags=re.IGNORECASE)
    text = re.sub(r"</p>|</li>|</h[1-4]>", "\n", text, flags=re.IGNORECASE)
    text = re.sub(r"<[^>]+>", "", text)
    text = html_lib.unescape(text)
    return re.sub(r"\n{3,}", "\n\n", text).strip()


def get_channel_capabilities() -> dict[str, bool]:
    email_backend = getattr(settings, "EMAIL_BACKEND", "")
    email_host = getattr(settings, "EMAIL_HOST", "")
    email_configured = bool(
        email_host
        or "locmem" in email_backend
        or "console" in email_backend
        or "filebased" in email_backend
    )
    push_configured = bool(os.getenv("VAPID_PUBLIC_KEY", "").strip() and os.getenv("VAPID_PRIVATE_KEY", "").strip())
    return {
        "in_app": True,
        "email": email_configured,
        "push": push_configured,
        "vapid_public_key": os.getenv("VAPID_PUBLIC_KEY", "").strip(),
    }


def get_notification_settings() -> NotificationSettings:
    obj = NotificationSettings.objects.first()
    if obj is None:
        obj = NotificationSettings.objects.create(
            default_channels=["in_app", "email"],
            default_reminder_intervals=[1440, 60, 15, 0],
            retention_days=365,
            max_retries=3,
            retry_backoff_seconds=60,
            allow_instructor_announcements=True,
        )
    return obj


DEFAULT_TEMPLATES = [
    {
        "key": "welcome_email",
        "name": "Welcome Email",
        "category": NotificationCampaign.Category.SYSTEM,
        "subject_template": "Welcome to LearnIsphere, {{student_name}}!",
        "body_html_template": "<p>Hi {{student_name}},</p><p>Welcome to <strong>LearnIsphere</strong>. Explore courses, join live classes, and track your learning streaks from your dashboard.</p>",
        "variables": ["student_name", "dashboard_url"],
    },
    {
        "key": "course_enrolment",
        "name": "Course Enrolment Confirmation",
        "category": NotificationCampaign.Category.COURSE,
        "subject_template": "Enrolment Confirmed: {{course_name}}",
        "body_html_template": "<p>Hi {{student_name}},</p><p>Your enrolment in <strong>{{course_name}}</strong> is now active. Start learning anytime from your My Courses tab.</p>",
        "variables": ["student_name", "course_name", "course_url"],
    },
    {
        "key": "course_announcement",
        "name": "Course Announcement",
        "category": NotificationCampaign.Category.COURSE,
        "subject_template": "[{{course_name}}] {{announcement_title}}",
        "body_html_template": "<p>Hi {{student_name}},</p><p>{{instructor_name}} posted an update in <strong>{{course_name}}</strong>.</p>",
        "variables": ["student_name", "course_name", "instructor_name", "announcement_title", "course_url"],
    },
    {
        "key": "live_class_reminder",
        "name": "Live Class Reminder",
        "category": NotificationCampaign.Category.LIVE_CLASS,
        "subject_template": "Reminder: {{class_title}} starts at {{class_time}}",
        "body_html_template": "<p>Hi {{student_name}},</p><p>Your live class <strong>{{class_title}}</strong> for {{course_name}} with {{instructor_name}} is scheduled on {{class_date}} at {{class_time}}.</p>",
        "variables": ["student_name", "course_name", "instructor_name", "class_title", "class_date", "class_time", "live_class_url"],
    },
    {
        "key": "assignment_reminder",
        "name": "Assignment Reminder",
        "category": NotificationCampaign.Category.ASSIGNMENT,
        "subject_template": "Assignment Due Soon: {{assignment_title}}",
        "body_html_template": "<p>Hi {{student_name}},</p><p>Reminder: <strong>{{assignment_title}}</strong> in {{course_name}} is due on {{due_date}}.</p>",
        "variables": ["student_name", "course_name", "assignment_title", "due_date", "course_url"],
    },
    {
        "key": "quiz_reminder",
        "name": "Quiz & Exam Reminder",
        "category": NotificationCampaign.Category.QUIZ,
        "subject_template": "Quiz Available: {{quiz_title}}",
        "body_html_template": "<p>Hi {{student_name}},</p><p>Your quiz <strong>{{quiz_title}}</strong> in {{course_name}} is ready. Complete it before {{due_date}}.</p>",
        "variables": ["student_name", "course_name", "quiz_title", "due_date", "course_url"],
    },
    {
        "key": "payment_notification",
        "name": "Payment Confirmation",
        "category": NotificationCampaign.Category.PAYMENT,
        "subject_template": "Payment Update for {{course_name}}",
        "body_html_template": "<p>Hi {{student_name}},</p><p>We have an update regarding your payment of {{amount}} for {{course_name}}.</p>",
        "variables": ["student_name", "course_name", "amount"],
    },
    {
        "key": "certificate_notification",
        "name": "Certificate Generated",
        "category": NotificationCampaign.Category.CERTIFICATE,
        "subject_template": "Certificate Ready: {{course_name}}",
        "body_html_template": "<p>Congratulations {{student_name}}!</p><p>Your verified certificate for <strong>{{course_name}}</strong> is now available to download.</p>",
        "variables": ["student_name", "course_name", "certificate_url"],
    },
    {
        "key": "system_announcement",
        "name": "System Announcement",
        "category": NotificationCampaign.Category.SYSTEM,
        "subject_template": "LearnIsphere Notice: {{announcement_title}}",
        "body_html_template": "<p>Hi {{student_name}},</p><p>Please review this important platform update from LearnIsphere.</p>",
        "variables": ["student_name", "announcement_title"],
    },
]


def ensure_default_templates() -> None:
    for item in DEFAULT_TEMPLATES:
        NotificationTemplate.objects.get_or_create(
            key=item["key"],
            defaults={
                "name": item["name"],
                "category": item["category"],
                "subject_template": item["subject_template"],
                "body_html_template": item["body_html_template"],
                "variables": item["variables"],
                "is_active": True,
            },
        )


def instructor_assigned_course_ids(actor) -> set[int]:
    q = Q(live_classes__instructor=actor) | Q(
        instructor_assignments__instructor=actor,
        instructor_assignments__is_active=True,
    )
    if getattr(actor, "full_name", "").strip():
        q |= Q(instructor_name__iexact=actor.full_name.strip())
    return set(Course.objects.filter(q).values_list("id", flat=True))


def resolve_audience_recipients(audience_type: str, audience_filters: dict | None, actor) -> tuple[list, str]:
    filters = audience_filters or {}
    now = timezone.now()
    course_ids = [int(c) for c in (filters.get("course_ids") or []) if str(c).isdigit()]
    user_ids = [int(u) for u in (filters.get("user_ids") or []) if str(u).isdigit()]
    excluded_ids = {int(u) for u in (filters.get("excluded_user_ids") or []) if str(u).isdigit()}
    category = str(filters.get("category") or "").strip()

    is_instructor = getattr(actor, "role", None) == User.Role.INSTRUCTOR
    if is_instructor:
        settings_obj = get_notification_settings()
        if not settings_obj.allow_instructor_announcements:
            raise PermissionDenied("Instructor announcements are disabled by the administrator.")
        allowed_course_ids = instructor_assigned_course_ids(actor)
        if audience_type in (
            "all_students",
            "active_students",
            "inactive_students",
            "all_instructors",
            "specific_instructors",
            "pending_payments",
        ):
            raise PermissionDenied("Instructors can only send announcements to students enrolled in their assigned courses.")

        target_courses = [cid for cid in course_ids if cid in allowed_course_ids] if course_ids else list(allowed_course_ids)
        if not target_courses:
            return [], "No assigned courses"

        qs = User.objects.filter(
            role=User.Role.STUDENT,
            is_active=True,
            enrollments__course_id__in=target_courses,
            enrollments__active=True,
        ).distinct()
        if user_ids:
            qs = qs.filter(id__in=user_ids)
        if excluded_ids:
            qs = qs.exclude(id__in=excluded_ids)
        users = list(qs.order_by("id"))
        return users, f"Enrolled students in {len(target_courses)} assigned course(s)"

    # Super Admin / Staff targeting
    if audience_type == "all_instructors":
        qs = User.objects.filter(role=User.Role.INSTRUCTOR, is_active=True)
        label = "All Instructors"
    elif audience_type == "specific_instructors":
        qs = User.objects.filter(role=User.Role.INSTRUCTOR, is_active=True)
        if user_ids:
            qs = qs.filter(id__in=user_ids)
        if course_ids:
            from .models import LiveClass
            inst_ids = LiveClass.objects.filter(course_id__in=course_ids).values_list("instructor_id", flat=True)
            qs = qs.filter(id__in=inst_ids)
        label = "Selected Instructors"
    else:
        qs = User.objects.filter(role=User.Role.STUDENT)
        label = "All Students"

        if audience_type == "active_students":
            qs = qs.filter(is_active=True)
            label = "Active Students"
        elif audience_type == "inactive_students":
            qs = qs.filter(is_active=False)
            label = "Inactive Students"
        elif audience_type == "recently_enrolled":
            qs = qs.filter(
                is_active=True,
                enrollments__active=True,
                enrollments__enrolled_at__gte=now - timedelta(days=14),
            )
            label = "Recently Enrolled Students (14d)"
        elif audience_type == "pending_payments":
            qs = qs.filter(orders__status=Order.Status.PENDING)
            label = "Students with Pending Payments"
        elif audience_type == "individual_students" and user_ids:
            qs = qs.filter(id__in=user_ids)
            label = f"Selected Students ({len(user_ids)})"
        elif audience_type == "specific_courses" and course_ids:
            qs = qs.filter(enrollments__course_id__in=course_ids, enrollments__active=True)
            label = f"Students in {len(course_ids)} course(s)"
        elif audience_type == "course_categories" and category:
            qs = qs.filter(enrollments__course__category__iexact=category, enrollments__active=True)
            label = f"Category: {category}"
        else:
            qs = qs.filter(is_active=True)

        # Combined filters
        if course_ids and audience_type != "specific_courses":
            qs = qs.filter(enrollments__course_id__in=course_ids, enrollments__active=True)
        if category and audience_type != "course_categories":
            qs = qs.filter(enrollments__course__category__iexact=category, enrollments__active=True)
        if filters.get("upcoming_live_only"):
            live_course_ids = LiveSession.objects.filter(
                status__in=[LiveSession.Status.SCHEDULED, LiveSession.Status.RESCHEDULED, LiveSession.Status.LIVE],
                scheduled_start__gte=now - timedelta(hours=1),
            ).values_list("live_class__course_id", flat=True)
            qs = qs.filter(enrollments__course_id__in=live_course_ids, enrollments__active=True)
        if filters.get("pending_payment_only") and audience_type != "pending_payments":
            qs = qs.filter(orders__status=Order.Status.PENDING)

    if excluded_ids:
        qs = qs.exclude(id__in=excluded_ids)
    users = list(qs.distinct().order_by("id"))

    if filters.get("incomplete_only") and audience_type not in ("all_instructors", "specific_instructors"):
        filtered = []
        for u in users:
            enr_cids = list(
                Enrollment.objects.filter(student=u, active=True).values_list("course_id", flat=True)
            )
            if course_ids:
                enr_cids = [c for c in enr_cids if c in course_ids]
            total_l = CourseLesson.objects.filter(module__course_id__in=enr_cids).count()
            comp_l = LessonProgress.objects.filter(
                student=u,
                enrollment__course_id__in=enr_cids,
                completed=True,
            ).count()
            if total_l == 0 or comp_l < total_l:
                filtered.append(u)
        users = filtered

    return users, label


def _render_branded_email_html(
    *,
    title: str,
    body_html: str,
    recipient_name: str,
    action_url: str,
    action_label: str,
    category: str,
    priority: str,
) -> str:
    origin = getattr(settings, "PUBLIC_SITE_ORIGIN", "http://localhost:8443").rstrip("/")
    full_action_url = action_url if action_url.startswith("http") else f"{origin}{action_url or '/dashboard/student'}"
    cta_block = (
        f'<p style="margin:24px 0 8px;"><a href="{html_lib.escape(full_action_url)}" '
        'style="display:inline-block;padding:12px 22px;border-radius:10px;background:#2bffff;'
        'color:#020707;font-weight:700;text-decoration:none;font-size:14px;">'
        f"{html_lib.escape(action_label or 'Open in LearnIsphere')}</a></p>"
    )
    badge = (
        f'<span style="display:inline-block;padding:4px 10px;border-radius:999px;background:#102a2e;'
        f'color:#2bffff;font-size:11px;font-weight:700;text-transform:uppercase;">'
        f"{html_lib.escape(category.replace('_', ' '))} · {html_lib.escape(priority)}</span>"
    )
    return (
        '<!DOCTYPE html><html><body style="margin:0;padding:24px;background:#03090a;font-family:Arial,sans-serif;color:#e5f4f5;">'
        '<div style="max-width:600px;margin:0 auto;border:1px solid #163337;border-radius:16px;background:#061315;padding:28px;">'
        '<div style="display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #132c30;padding-bottom:16px;margin-bottom:20px;">'
        '<strong style="font-size:18px;color:#ffffff;">Learn<span style="color:#2bffff;">Isphere</span></strong>'
        f"{badge}"
        "</div>"
        f'<h2 style="margin:0 0 12px;font-size:20px;color:#ffffff;">{html_lib.escape(title)}</h2>'
        f'<p style="margin:0 0 14px;font-size:14px;color:#9cc2c5;">Hi {html_lib.escape(recipient_name)},</p>'
        f'<div style="font-size:14px;line-height:1.65;color:#d6ecee;">{body_html}</div>'
        f"{cta_block}"
        '<hr style="border:none;border-top:1px solid #132c30;margin:24px 0 14px;">'
        f'<p style="margin:0;font-size:11px;color:#6f9396;">Manage your notification preferences in <a href="{origin}/dashboard/student?tab=Settings" style="color:#2bffff;">Student Settings</a>.</p>'
        "</div></body></html>"
    )


def _category_to_kind(category: str) -> str:
    mapping = {
        NotificationCampaign.Category.COURSE: StudentNotification.Kind.COURSE,
        NotificationCampaign.Category.LIVE_CLASS: StudentNotification.Kind.LIVE_CLASS,
        NotificationCampaign.Category.PAYMENT: StudentNotification.Kind.PAYMENT,
        NotificationCampaign.Category.CERTIFICATE: StudentNotification.Kind.CERTIFICATE,
        NotificationCampaign.Category.SYSTEM: StudentNotification.Kind.SYSTEM,
        NotificationCampaign.Category.EMERGENCY: StudentNotification.Kind.SECURITY,
    }
    return mapping.get(category, StudentNotification.Kind.COURSE)


def _preference_allows(user, category: str, channel: str, priority: str) -> bool:
    if priority in (NotificationCampaign.Priority.CRITICAL,) or category in (
        NotificationCampaign.Category.SYSTEM,
        NotificationCampaign.Category.EMERGENCY,
    ):
        return True
    prefs = user.get_notification_preferences() if hasattr(user, "get_notification_preferences") else {}
    if channel == NotificationDelivery.Channel.IN_APP and not prefs.get("in_app_notifications", True):
        return False
    if channel == NotificationDelivery.Channel.EMAIL and not prefs.get("email_notifications", True):
        return False
    if channel == NotificationDelivery.Channel.PUSH and not prefs.get("browser_push_notifications", False):
        return False

    cat_map = {
        NotificationCampaign.Category.COURSE: "course_announcements",
        NotificationCampaign.Category.LIVE_CLASS: "live_class_reminders",
        NotificationCampaign.Category.ASSIGNMENT: "assignment_reminders",
        NotificationCampaign.Category.QUIZ: "quiz_notifications",
        NotificationCampaign.Category.CERTIFICATE: "certificate_notifications",
    }
    pref_key = cat_map.get(category)
    if pref_key and not prefs.get(pref_key, True):
        return False
    return True


def _deliver_single(campaign: NotificationCampaign, recipient, channel: str, capabilities: dict[str, bool]) -> NotificationDelivery:
    now = timezone.now()
    delivery, _ = NotificationDelivery.objects.get_or_create(
        campaign=campaign,
        recipient=recipient,
        channel=channel,
        defaults={"status": NotificationDelivery.Status.PROCESSING},
    )
    if delivery.status in (NotificationDelivery.Status.DELIVERED, NotificationDelivery.Status.READ):
        return delivery

    if not _preference_allows(recipient, campaign.category, channel, campaign.priority):
        delivery.status = NotificationDelivery.Status.CANCELLED
        delivery.failure_reason = "Opted out by recipient preferences."
        delivery.save(update_fields=["status", "failure_reason", "updated_at"])
        return delivery

    if channel == NotificationDelivery.Channel.IN_APP:
        dedupe = f"campaign:{campaign.pk}:{recipient.pk}"
        notif, _ = StudentNotification.objects.get_or_create(
            student=recipient,
            dedupe_key=dedupe,
            defaults={
                "campaign": campaign,
                "kind": _category_to_kind(campaign.category),
                "category": campaign.category,
                "priority": campaign.priority,
                "title": campaign.title[:200],
                "message": (campaign.plain_text or html_to_plain_text(campaign.message_html))[:1000],
                "icon": "radio" if campaign.category == NotificationCampaign.Category.LIVE_CLASS else "bell",
                "action_url": campaign.action_url,
                "metadata": {
                    "campaign_id": str(campaign.pk),
                    "event_key": campaign.event_key,
                    "action_label": campaign.action_label,
                    "action_url": campaign.action_url,
                },
            },
        )
        delivery.status = NotificationDelivery.Status.DELIVERED
        delivery.delivered_at = now
        delivery.metadata = {"notification_id": notif.pk}
        delivery.failure_reason = ""
        delivery.save(update_fields=["status", "delivered_at", "metadata", "failure_reason", "updated_at"])
        return delivery

    if channel == NotificationDelivery.Channel.EMAIL:
        if not capabilities["email"]:
            delivery.status = NotificationDelivery.Status.FAILED
            delivery.failure_reason = "Email provider (EMAIL_HOST) is not configured."
            delivery.save(update_fields=["status", "failure_reason", "updated_at"])
            return delivery
        try:
            html_body = _render_branded_email_html(
                title=campaign.title,
                body_html=campaign.message_html,
                recipient_name=recipient.full_name or recipient.email,
                action_url=campaign.action_url,
                action_label=campaign.action_label,
                category=campaign.category,
                priority=campaign.priority,
            )
            plain_body = campaign.plain_text or html_to_plain_text(campaign.message_html)
            email = EmailMultiAlternatives(
                subject=campaign.title[:200],
                body=plain_body,
                from_email=getattr(settings, "DEFAULT_FROM_EMAIL", "no-reply@learnisphere.local"),
                to=[recipient.email],
            )
            email.attach_alternative(html_body, "text/html")
            sent_count = email.send(fail_silently=False)
            if sent_count > 0:
                delivery.status = NotificationDelivery.Status.DELIVERED
                delivery.delivered_at = now
                delivery.failure_reason = ""
            else:
                delivery.status = NotificationDelivery.Status.FAILED
                delivery.failure_reason = "Email backend accepted 0 messages."
        except Exception as exc:
            delivery.status = NotificationDelivery.Status.FAILED
            delivery.failure_reason = str(exc)[:450]
        delivery.save(update_fields=["status", "delivered_at", "failure_reason", "updated_at"])
        return delivery

    if channel == NotificationDelivery.Channel.PUSH:
        if not capabilities["push"]:
            delivery.status = NotificationDelivery.Status.FAILED
            delivery.failure_reason = "Browser push VAPID keys are not configured on this server."
            delivery.save(update_fields=["status", "failure_reason", "updated_at"])
            return delivery
        subs = PushSubscription.objects.filter(user=recipient, is_active=True)
        if not subs.exists():
            delivery.status = NotificationDelivery.Status.FAILED
            delivery.failure_reason = "Recipient has no active browser push subscription."
            delivery.save(update_fields=["status", "failure_reason", "updated_at"])
            return delivery
        # Web Push requires pywebpush when VAPID keys are provisioned
        delivery.status = NotificationDelivery.Status.FAILED
        delivery.failure_reason = "Web Push transport library (pywebpush) not installed."
        delivery.save(update_fields=["status", "failure_reason", "updated_at"])
        return delivery

    return delivery


def refresh_campaign_counters(campaign: NotificationCampaign) -> None:
    deliveries = campaign.deliveries.all()
    delivered = deliveries.filter(
        status__in=[NotificationDelivery.Status.DELIVERED, NotificationDelivery.Status.READ]
    ).count()
    failed = deliveries.filter(
        status__in=[NotificationDelivery.Status.FAILED, NotificationDelivery.Status.BOUNCED]
    ).count()
    read_c = deliveries.filter(status=NotificationDelivery.Status.READ).count()
    click_c = deliveries.filter(clicked_at__isnull=False).count()

    campaign.delivered_count = delivered
    campaign.failed_count = failed
    campaign.read_count = read_c
    campaign.click_count = click_c

    if delivered > 0 and failed == 0:
        campaign.status = NotificationCampaign.Status.SENT
    elif delivered > 0 and failed > 0:
        campaign.status = NotificationCampaign.Status.PARTIALLY_DELIVERED
    elif failed > 0 and delivered == 0:
        campaign.status = NotificationCampaign.Status.FAILED
    else:
        campaign.status = NotificationCampaign.Status.SENT

    campaign.save(
        update_fields=[
            "delivered_count",
            "failed_count",
            "read_count",
            "click_count",
            "status",
            "updated_at",
        ]
    )


def dispatch_campaign(campaign_id, *, actor=None, explicit_recipients=None) -> NotificationCampaign | None:
    with transaction.atomic():
        campaign = NotificationCampaign.objects.select_for_update().filter(pk=campaign_id).first()
        if campaign is None:
            return None
        if campaign.status in (NotificationCampaign.Status.CANCELLED, NotificationCampaign.Status.SENT):
            return campaign
        campaign.status = NotificationCampaign.Status.PROCESSING
        campaign.save(update_fields=["status", "updated_at"])

    if explicit_recipients is not None:
        recipients = list(explicit_recipients)
    else:
        recipients, _ = resolve_audience_recipients(
            campaign.audience_type,
            campaign.audience_filters,
            actor or campaign.created_by,
        )

    channels = campaign.channels or [NotificationDelivery.Channel.IN_APP]
    capabilities = get_channel_capabilities()

    campaign.total_recipients = len(recipients)
    campaign.sent_at = campaign.sent_at or timezone.now()
    campaign.save(update_fields=["total_recipients", "sent_at", "updated_at"])

    # Batch processing (100 recipients per chunk)
    batch_size = 100
    for idx in range(0, len(recipients), batch_size):
        chunk = recipients[idx : idx + batch_size]
        for user in chunk:
            for ch in channels:
                _deliver_single(campaign, user, ch, capabilities)

    refresh_campaign_counters(campaign)
    NotificationAuditLog.objects.create(
        campaign=campaign,
        actor=actor or campaign.created_by,
        action="campaign_dispatched",
        details={
            "total_recipients": campaign.total_recipients,
            "delivered_count": campaign.delivered_count,
            "failed_count": campaign.failed_count,
            "status": campaign.status,
        },
    )
    return campaign


def retry_failed_deliveries(campaign_id=None) -> int:
    settings_obj = get_notification_settings()
    capabilities = get_channel_capabilities()
    qs = NotificationDelivery.objects.filter(
        status__in=[NotificationDelivery.Status.FAILED, NotificationDelivery.Status.BOUNCED],
        retry_count__lt=settings_obj.max_retries,
    ).select_related("campaign", "recipient")
    if campaign_id:
        qs = qs.filter(campaign_id=campaign_id)

    retried = 0
    touched_campaigns = set()
    for d in qs[:200]:
        d.retry_count += 1
        d.last_retry_at = timezone.now()
        d.save(update_fields=["retry_count", "last_retry_at"])
        _deliver_single(d.campaign, d.recipient, d.channel, capabilities)
        touched_campaigns.add(d.campaign)
        retried += 1

    for c in touched_campaigns:
        refresh_campaign_counters(c)
    return retried


def process_due_campaigns(now=None) -> int:
    now = now or timezone.now()
    due_ids = list(
        NotificationCampaign.objects.filter(
            status=NotificationCampaign.Status.SCHEDULED,
            scheduled_at__lte=now,
        ).values_list("pk", flat=True)[:25]
    )
    processed = 0
    for cid in due_ids:
        dispatch_campaign(cid)
        processed += 1
    retry_failed_deliveries()
    return processed


def trigger_lms_event(
    event_key: str,
    *,
    title: str,
    message_html: str,
    category: str,
    recipients: list,
    action_url: str = "",
    action_label: str = "View Details",
    priority: str = NotificationCampaign.Priority.NORMAL,
    idempotency_key: str = "",
    channels: list[str] | None = None,
    actor=None,
) -> NotificationCampaign | None:
    if not recipients:
        return None
    if idempotency_key:
        existing = NotificationCampaign.objects.filter(idempotency_key=idempotency_key).first()
        if existing:
            return existing

    clean_html = sanitize_html(message_html)
    plain = html_to_plain_text(clean_html)
    settings_obj = get_notification_settings()
    selected_channels = channels or settings_obj.default_channels or [NotificationDelivery.Channel.IN_APP]

    campaign = NotificationCampaign.objects.create(
        title=title[:220],
        message_html=clean_html,
        plain_text=plain,
        category=category,
        priority=priority,
        is_announcement=False,
        is_automated=True,
        event_key=event_key,
        action_url=action_url[:300],
        action_label=action_label[:80],
        channels=selected_channels,
        audience_type="automated_event",
        audience_filters={"event_key": event_key, "recipient_count": len(recipients)},
        status=NotificationCampaign.Status.PROCESSING,
        created_by=actor,
        idempotency_key=idempotency_key[:140],
    )
    return dispatch_campaign(campaign.pk, actor=actor, explicit_recipients=recipients)
