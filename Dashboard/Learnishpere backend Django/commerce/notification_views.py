import csv
from datetime import datetime, timedelta
import io
import json

from django.contrib.auth import get_user_model
from django.core.exceptions import PermissionDenied
from django.db.models import Q, Sum
from django.http import HttpResponse, JsonResponse
from django.utils import timezone
from django.utils.dateparse import parse_date, parse_datetime
from django.views.decorators.http import require_GET, require_http_methods, require_POST

from .models import (
    Course,
    NotificationAuditLog,
    NotificationCampaign,
    NotificationDelivery,
    NotificationTemplate,
    PushSubscription,
)
from .notifications_engine import (
    dispatch_campaign,
    ensure_default_templates,
    get_channel_capabilities,
    get_notification_settings,
    html_to_plain_text,
    instructor_assigned_course_ids,
    resolve_audience_recipients,
    retry_failed_deliveries,
    sanitize_html,
)
from .views import authenticated_student, error, json_body, rate_limited_api, super_admin

User = get_user_model()


def _admin_or_instructor(view_fn):
    def wrapped(request, *args, **kwargs):
        if not request.user.is_authenticated:
            return error("Authentication required.", 401)
        if request.user.role not in (User.Role.SUPER_ADMIN, User.Role.INSTRUCTOR):
            return error("Administrator or instructor access is required.", 403)
        return view_fn(request, *args, **kwargs)
    return wrapped


def _campaign_queryset_for_user(user):
    qs = NotificationCampaign.objects.select_related("created_by")
    if user.role == User.Role.INSTRUCTOR:
        return qs.filter(created_by=user)
    return qs


def _campaign_payload(c: NotificationCampaign) -> dict:
    delivered = c.delivered_count
    total = c.total_recipients
    rate = round((delivered / total) * 100, 1) if total > 0 else 0.0
    ctr = round((c.click_count / delivered) * 100, 1) if delivered > 0 else 0.0
    read_rate = round((c.read_count / delivered) * 100, 1) if delivered > 0 else 0.0
    return {
        "id": str(c.id),
        "title": c.title,
        "message_html": c.message_html,
        "plain_text": c.plain_text,
        "category": c.category,
        "category_label": c.get_category_display(),
        "priority": c.priority,
        "priority_label": c.get_priority_display(),
        "is_announcement": c.is_announcement,
        "is_automated": c.is_automated,
        "event_key": c.event_key,
        "banner_image_url": c.banner_image_url,
        "thumbnail_url": c.thumbnail_url,
        "attachments": c.attachments,
        "action_url": c.action_url,
        "action_label": c.action_label,
        "channels": c.channels,
        "audience_type": c.audience_type,
        "audience_filters": c.audience_filters,
        "status": c.status,
        "status_label": c.get_status_display(),
        "scheduled_at": c.scheduled_at.isoformat() if c.scheduled_at else None,
        "timezone_name": c.timezone_name,
        "sent_at": c.sent_at.isoformat() if c.sent_at else None,
        "created_by": (c.created_by.full_name or c.created_by.email) if c.created_by else "System Automation",
        "created_at": c.created_at.isoformat(),
        "total_recipients": total,
        "delivered_count": delivered,
        "failed_count": c.failed_count,
        "read_count": c.read_count,
        "click_count": c.click_count,
        "delivery_rate": rate,
        "read_rate": read_rate,
        "ctr": ctr,
    }


@require_GET
@_admin_or_instructor
def notifications_dashboard(request):
    range_key = (request.GET.get("range") or "30d").strip().lower()
    now = timezone.now()
    today = timezone.localdate()

    if range_key == "custom":
        start_d = parse_date(request.GET.get("start") or "") or (today - timedelta(days=30))
        end_d = parse_date(request.GET.get("end") or "") or today
    else:
        days_map = {"today": 1, "7d": 7, "30d": 30, "90d": 90}
        days = days_map.get(range_key, 30)
        start_d = today - timedelta(days=days - 1)
        end_d = today

    base_qs = _campaign_queryset_for_user(request.user)
    scoped_qs = base_qs.filter(created_at__date__gte=start_d, created_at__date__lte=end_d)

    deliveries_qs = NotificationDelivery.objects.filter(
        campaign__in=scoped_qs
    )

    total_notifications = scoped_qs.count()
    successfully_delivered = deliveries_qs.filter(
        status__in=[NotificationDelivery.Status.DELIVERED, NotificationDelivery.Status.READ]
    ).count()
    read_notifications = deliveries_qs.filter(status=NotificationDelivery.Status.READ).count()
    unread_notifications = max(0, successfully_delivered - read_notifications)
    failed_notifications = deliveries_qs.filter(
        status__in=[NotificationDelivery.Status.FAILED, NotificationDelivery.Status.BOUNCED]
    ).count()
    scheduled_notifications = base_qs.filter(status=NotificationCampaign.Status.SCHEDULED).count()
    clicks = deliveries_qs.filter(clicked_at__isnull=False).count()
    ctr = round((clicks / successfully_delivered) * 100, 1) if successfully_delivered > 0 else 0.0
    requiring_attention = base_qs.filter(
        status__in=[NotificationCampaign.Status.FAILED, NotificationCampaign.Status.PARTIALLY_DELIVERED]
    ).count()

    # Interactive time-series (7 buckets across date range)
    total_days = max(1, (end_d - start_d).days + 1)
    buckets = min(10, max(5, total_days))
    step = max(1, total_days // buckets)
    series = []
    for i in range(buckets):
        b_start = start_d + timedelta(days=i * step)
        b_end = min(end_d, b_start + timedelta(days=step - 1))
        if b_start > end_d:
            break
        b_del = deliveries_qs.filter(created_at__date__gte=b_start, created_at__date__lte=b_end)
        series.append(
            {
                "label": b_end.strftime("%d %b"),
                "delivered": b_del.filter(
                    status__in=[NotificationDelivery.Status.DELIVERED, NotificationDelivery.Status.READ]
                ).count(),
                "failed": b_del.filter(
                    status__in=[NotificationDelivery.Status.FAILED, NotificationDelivery.Status.BOUNCED]
                ).count(),
                "read": b_del.filter(status=NotificationDelivery.Status.READ).count(),
                "email": b_del.filter(channel=NotificationDelivery.Channel.EMAIL).count(),
                "in_app": b_del.filter(channel=NotificationDelivery.Channel.IN_APP).count(),
            }
        )

    recent_notifications = [_campaign_payload(c) for c in scoped_qs[:6]]
    scheduled_list = [_campaign_payload(c) for c in base_qs.filter(status=NotificationCampaign.Status.SCHEDULED).order_by("scheduled_at")[:5]]
    recent_announcements = [_campaign_payload(c) for c in base_qs.filter(is_announcement=True)[:5]]
    attention_list = [
        _campaign_payload(c)
        for c in base_qs.filter(
            status__in=[NotificationCampaign.Status.FAILED, NotificationCampaign.Status.PARTIALLY_DELIVERED]
        )[:5]
    ]
    top_performing = [
        _campaign_payload(c)
        for c in base_qs.filter(is_announcement=True, delivered_count__gt=0).order_by("-read_count", "-click_count")[:5]
    ]
    failed_deliveries = [
        {
            "id": d.pk,
            "campaign_id": str(d.campaign_id),
            "campaign_title": d.campaign.title,
            "recipient_name": d.recipient.full_name or d.recipient.email,
            "recipient_email": d.recipient.email if request.user.role == User.Role.SUPER_ADMIN else "",
            "channel": d.channel,
            "failure_reason": d.failure_reason or "Delivery failed",
            "retry_count": d.retry_count,
            "updated_at": d.updated_at.isoformat(),
        }
        for d in NotificationDelivery.objects.filter(
            campaign__in=base_qs,
            status__in=[NotificationDelivery.Status.FAILED, NotificationDelivery.Status.BOUNCED],
        )
        .select_related("campaign", "recipient")
        .order_by("-updated_at")[:10]
    ]

    return JsonResponse(
        {
            "kpis": {
                "total_notifications": total_notifications,
                "successfully_delivered": successfully_delivered,
                "read_notifications": read_notifications,
                "unread_notifications": unread_notifications,
                "failed_notifications": failed_notifications,
                "scheduled_notifications": scheduled_notifications,
                "click_through_rate": ctr,
                "requiring_attention": requiring_attention,
            },
            "series": series,
            "recent_notifications": recent_notifications,
            "scheduled_list": scheduled_list,
            "recent_announcements": recent_announcements,
            "attention_list": attention_list,
            "top_performing": top_performing,
            "failed_deliveries": failed_deliveries,
            "capabilities": get_channel_capabilities(),
        }
    )


@require_GET
@_admin_or_instructor
def notifications_options(request):
    is_admin = request.user.role == User.Role.SUPER_ADMIN
    course_qs = Course.objects.all() if is_admin else Course.objects.filter(id__in=instructor_assigned_course_ids(request.user))
    courses = [
        {"id": c.pk, "title": c.title, "category": c.category, "slug": c.slug}
        for c in course_qs.order_by("title")
    ]
    categories = sorted({c["category"] for c in courses if c["category"]})

    if is_admin:
        students = [
            {"id": u.pk, "name": u.full_name or u.email, "email": u.email}
            for u in User.objects.filter(role=User.Role.STUDENT, is_active=True).order_by("full_name")[:200]
        ]
        instructors = [
            {"id": u.pk, "name": u.full_name or u.email, "email": u.email}
            for u in User.objects.filter(role=User.Role.INSTRUCTOR, is_active=True).order_by("full_name")[:100]
        ]
    else:
        course_ids = [c["id"] for c in courses]
        students = [
            {"id": u.pk, "name": u.full_name or u.email, "email": u.email}
            for u in User.objects.filter(
                role=User.Role.STUDENT,
                is_active=True,
                enrollments__course_id__in=course_ids,
                enrollments__active=True,
            )
            .distinct()
            .order_by("full_name")[:200]
        ]
        instructors = []

    return JsonResponse(
        {
            "role": request.user.role,
            "capabilities": get_channel_capabilities(),
            "courses": courses,
            "categories": categories,
            "students": students,
            "instructors": instructors,
            "categories_choices": [
                {"value": k, "label": v} for k, v in NotificationCampaign.Category.choices
            ],
            "priority_choices": [
                {"value": k, "label": v} for k, v in NotificationCampaign.Priority.choices
            ],
        }
    )


@require_POST
@_admin_or_instructor
def notifications_preview_audience(request):
    data = json_body(request) or {}
    audience_type = str(data.get("audience_type") or "all_students")
    audience_filters = data.get("audience_filters") or {}
    try:
        users, label = resolve_audience_recipients(audience_type, audience_filters, request.user)
    except PermissionDenied as exc:
        return error(str(exc), 403)

    return JsonResponse(
        {
            "estimated_count": len(users),
            "audience_label": label,
            "sample_recipients": [
                {"id": u.pk, "name": u.full_name or u.email, "email": u.email}
                for u in users[:30]
            ],
        }
    )


@require_http_methods(["GET", "POST"])
@_admin_or_instructor
@rate_limited_api(limit=90, period=300)
def notifications_campaigns_list(request):
    if request.method == "GET":
        qs = _campaign_queryset_for_user(request.user)
        tab = (request.GET.get("tab") or "all").strip().lower()
        if tab == "announcements":
            qs = qs.filter(is_announcement=True)
        elif tab == "scheduled":
            qs = qs.filter(status=NotificationCampaign.Status.SCHEDULED)
        elif tab == "drafts":
            qs = qs.filter(status=NotificationCampaign.Status.DRAFT)
        elif tab == "automated":
            qs = qs.filter(is_automated=True)

        q = (request.GET.get("q") or "").strip()
        if q:
            qs = qs.filter(Q(title__icontains=q) | Q(plain_text__icontains=q))
        cat = (request.GET.get("category") or "").strip()
        if cat:
            qs = qs.filter(category=cat)
        prio = (request.GET.get("priority") or "").strip()
        if prio:
            qs = qs.filter(priority=prio)
        st = (request.GET.get("status") or "").strip()
        if st:
            qs = qs.filter(status=st)
        ch = (request.GET.get("channel") or "").strip()
        if ch:
            qs = qs.filter(channels__contains=[ch])

        page = max(1, int(request.GET.get("page") or 1))
        page_size = min(50, max(5, int(request.GET.get("page_size") or 15)))
        total = qs.count()
        offset = (page - 1) * page_size
        items = [_campaign_payload(c) for c in qs[offset : offset + page_size]]
        return JsonResponse(
            {
                "total": total,
                "page": page,
                "page_size": page_size,
                "results": items,
            }
        )

    # POST: Create Draft, Schedule, or Send Immediately
    data = json_body(request) or {}
    title = str(data.get("title") or "").strip()[:220]
    raw_html = str(data.get("message_html") or data.get("message") or "").strip()
    if not title or not raw_html:
        return error("Announcement title and message are required.")

    clean_html = sanitize_html(raw_html)
    plain = html_to_plain_text(clean_html)
    if not plain:
        return error("Message content cannot be empty.")

    category = str(data.get("category") or NotificationCampaign.Category.GENERAL)
    if category not in NotificationCampaign.Category.values:
        category = NotificationCampaign.Category.GENERAL
    priority = str(data.get("priority") or NotificationCampaign.Priority.NORMAL)
    if priority not in NotificationCampaign.Priority.values:
        priority = NotificationCampaign.Priority.NORMAL

    channels = [c for c in (data.get("channels") or ["in_app"]) if c in NotificationDelivery.Channel.values]
    if not channels:
        channels = [NotificationDelivery.Channel.IN_APP]

    audience_type = str(data.get("audience_type") or ("specific_courses" if request.user.role == User.Role.INSTRUCTOR else "all_students"))
    audience_filters = data.get("audience_filters") or {}

    try:
        recipients, _ = resolve_audience_recipients(audience_type, audience_filters, request.user)
    except PermissionDenied as exc:
        return error(str(exc), 403)

    action = str(data.get("action") or "send").strip().lower()
    if action in ("send", "schedule") and len(recipients) == 0:
        return error("No eligible recipients matched the selected audience.")

    idempotency_key = str(data.get("idempotency_key") or "").strip()[:140]
    if idempotency_key:
        existing = NotificationCampaign.objects.filter(idempotency_key=idempotency_key).first()
        if existing:
            return JsonResponse({"campaign": _campaign_payload(existing), "duplicate": True})

    scheduled_at = None
    if action == "schedule":
        sched_raw = str(data.get("scheduled_at") or "").strip()
        scheduled_at = parse_datetime(sched_raw) if sched_raw else None
        if scheduled_at is None:
            return error("A valid scheduled date and time is required.")
        if timezone.is_naive(scheduled_at):
            scheduled_at = timezone.make_aware(scheduled_at, timezone.get_current_timezone())
        if scheduled_at <= timezone.now():
            return error("Scheduled time must be in the future.")

    initial_status = (
        NotificationCampaign.Status.DRAFT
        if action == "draft"
        else NotificationCampaign.Status.SCHEDULED
        if action == "schedule"
        else NotificationCampaign.Status.PROCESSING
    )

    campaign = NotificationCampaign.objects.create(
        title=title,
        message_html=clean_html,
        plain_text=plain,
        category=category,
        priority=priority,
        is_announcement=True,
        is_automated=False,
        banner_image_url=str(data.get("banner_image_url") or "")[:500],
        thumbnail_url=str(data.get("thumbnail_url") or "")[:500],
        attachments=data.get("attachments") if isinstance(data.get("attachments"), list) else [],
        action_url=str(data.get("action_url") or "")[:300],
        action_label=str(data.get("action_label") or "")[:80],
        channels=channels,
        audience_type=audience_type,
        audience_filters=audience_filters,
        status=initial_status,
        scheduled_at=scheduled_at,
        timezone_name=str(data.get("timezone_name") or "UTC")[:64],
        created_by=request.user,
        idempotency_key=idempotency_key,
        total_recipients=len(recipients),
    )

    NotificationAuditLog.objects.create(
        campaign=campaign,
        actor=request.user,
        action=f"campaign_{action}",
        details={"audience_type": audience_type, "channels": channels, "recipients": len(recipients)},
    )

    if action == "send":
        campaign = dispatch_campaign(campaign.pk, actor=request.user, explicit_recipients=recipients) or campaign

    return JsonResponse({"campaign": _campaign_payload(campaign)}, status=201)


@require_http_methods(["GET", "PATCH", "DELETE"])
@_admin_or_instructor
def notifications_campaign_detail(request, campaign_id):
    campaign = _campaign_queryset_for_user(request.user).filter(pk=campaign_id).first()
    if campaign is None:
        return error("Notification campaign not found.", 404)

    if request.method == "GET":
        deliveries = campaign.deliveries.all()
        channel_breakdown = {}
        for ch in (NotificationDelivery.Channel.IN_APP, NotificationDelivery.Channel.EMAIL, NotificationDelivery.Channel.PUSH):
            ch_qs = deliveries.filter(channel=ch)
            if ch_qs.exists():
                channel_breakdown[ch] = {
                    "total": ch_qs.count(),
                    "delivered": ch_qs.filter(status__in=[NotificationDelivery.Status.DELIVERED, NotificationDelivery.Status.READ]).count(),
                    "read": ch_qs.filter(status=NotificationDelivery.Status.READ).count(),
                    "failed": ch_qs.filter(status__in=[NotificationDelivery.Status.FAILED, NotificationDelivery.Status.BOUNCED]).count(),
                }
        return JsonResponse({"campaign": _campaign_payload(campaign), "channel_breakdown": channel_breakdown})

    if request.method == "DELETE":
        if campaign.status != NotificationCampaign.Status.DRAFT:
            return error("Only draft announcements can be deleted. Cancel scheduled announcements instead.", 409)
        campaign.delete()
        return JsonResponse({"deleted": True})

    data = json_body(request) or {}
    op = str(data.get("op") or "").strip().lower()
    if op == "cancel":
        if campaign.status not in (NotificationCampaign.Status.SCHEDULED, NotificationCampaign.Status.DRAFT):
            return error("Only scheduled or draft announcements can be cancelled.", 409)
        campaign.status = NotificationCampaign.Status.CANCELLED
        campaign.save(update_fields=["status", "updated_at"])
        NotificationAuditLog.objects.create(campaign=campaign, actor=request.user, action="campaign_cancelled")
        return JsonResponse({"campaign": _campaign_payload(campaign)})

    if campaign.status not in (NotificationCampaign.Status.DRAFT, NotificationCampaign.Status.SCHEDULED):
        return error("Sent notifications cannot be edited. Duplicate this announcement to create a new revision.", 409)

    if "title" in data:
        campaign.title = str(data["title"]).strip()[:220] or campaign.title
    if "message_html" in data or "message" in data:
        clean_html = sanitize_html(str(data.get("message_html") or data.get("message") or ""))
        if clean_html:
            campaign.message_html = clean_html
            campaign.plain_text = html_to_plain_text(clean_html)
    if "category" in data and data["category"] in NotificationCampaign.Category.values:
        campaign.category = data["category"]
    if "priority" in data and data["priority"] in NotificationCampaign.Priority.values:
        campaign.priority = data["priority"]
    if "channels" in data and isinstance(data["channels"], list):
        campaign.channels = [c for c in data["channels"] if c in NotificationDelivery.Channel.values] or campaign.channels
    if "scheduled_at" in data and data["scheduled_at"]:
        dt = parse_datetime(str(data["scheduled_at"]))
        if dt:
            if timezone.is_naive(dt):
                dt = timezone.make_aware(dt, timezone.get_current_timezone())
            campaign.scheduled_at = dt
    campaign.save()

    if op == "send":
        campaign = dispatch_campaign(campaign.pk, actor=request.user) or campaign
    return JsonResponse({"campaign": _campaign_payload(campaign)})


@require_POST
@_admin_or_instructor
def notifications_campaign_duplicate(request, campaign_id):
    source = _campaign_queryset_for_user(request.user).filter(pk=campaign_id).first()
    if source is None:
        return error("Notification campaign not found.", 404)

    copy = NotificationCampaign.objects.create(
        title=f"{source.title[:205]} (Copy)",
        message_html=source.message_html,
        plain_text=source.plain_text,
        category=source.category,
        priority=source.priority,
        is_announcement=True,
        is_automated=False,
        banner_image_url=source.banner_image_url,
        thumbnail_url=source.thumbnail_url,
        attachments=source.attachments,
        action_url=source.action_url,
        action_label=source.action_label,
        channels=source.channels,
        audience_type=source.audience_type,
        audience_filters=source.audience_filters,
        status=NotificationCampaign.Status.DRAFT,
        timezone_name=source.timezone_name,
        created_by=request.user,
    )
    return JsonResponse({"campaign": _campaign_payload(copy)}, status=201)


@require_POST
@_admin_or_instructor
def notifications_campaign_retry(request, campaign_id):
    campaign = _campaign_queryset_for_user(request.user).filter(pk=campaign_id).first()
    if campaign is None:
        return error("Notification campaign not found.", 404)
    retried = retry_failed_deliveries(campaign_id=campaign.pk)
    campaign.refresh_from_db()
    return JsonResponse({"retried": retried, "campaign": _campaign_payload(campaign)})


@require_GET
@_admin_or_instructor
def notifications_campaign_deliveries(request, campaign_id):
    campaign = _campaign_queryset_for_user(request.user).filter(pk=campaign_id).first()
    if campaign is None:
        return error("Notification campaign not found.", 404)

    qs = campaign.deliveries.select_related("recipient").order_by("-updated_at")
    st = (request.GET.get("status") or "").strip()
    if st:
        qs = qs.filter(status=st)
    ch = (request.GET.get("channel") or "").strip()
    if ch:
        qs = qs.filter(channel=ch)
    q = (request.GET.get("q") or "").strip()
    if q:
        qs = qs.filter(Q(recipient__full_name__icontains=q) | Q(recipient__email__icontains=q))

    is_admin = request.user.role == User.Role.SUPER_ADMIN
    rows = [
        {
            "id": d.pk,
            "recipient_name": d.recipient.full_name or d.recipient.email,
            "recipient_email": d.recipient.email if is_admin else "",
            "channel": d.channel,
            "status": d.status,
            "delivered_at": d.delivered_at.isoformat() if d.delivered_at else None,
            "read_at": d.read_at.isoformat() if d.read_at else None,
            "clicked_at": d.clicked_at.isoformat() if d.clicked_at else None,
            "failure_reason": d.failure_reason,
            "retry_count": d.retry_count,
        }
        for d in qs[:100]
    ]
    return JsonResponse({"total": qs.count(), "results": rows})


@require_GET
@_admin_or_instructor
def notifications_campaign_export(request, campaign_id):
    campaign = _campaign_queryset_for_user(request.user).filter(pk=campaign_id).first()
    if campaign is None:
        return error("Notification campaign not found.", 404)

    buf = io.StringIO()
    writer = csv.writer(buf)
    is_admin = request.user.role == User.Role.SUPER_ADMIN
    writer.writerow(["Recipient", "Email" if is_admin else "Role", "Channel", "Status", "Delivered At", "Read At", "Clicked At", "Failure Reason"])
    for d in campaign.deliveries.select_related("recipient").all():
        writer.writerow([
            d.recipient.full_name or d.recipient.email,
            d.recipient.email if is_admin else d.recipient.role,
            d.channel,
            d.status,
            d.delivered_at.isoformat() if d.delivered_at else "",
            d.read_at.isoformat() if d.read_at else "",
            d.clicked_at.isoformat() if d.clicked_at else "",
            d.failure_reason,
        ])
    resp = HttpResponse(buf.getvalue(), content_type="text/csv; charset=utf-8")
    resp["Content-Disposition"] = f'attachment; filename="notification-{campaign.pk}-deliveries.csv"'
    return resp


@require_GET
@_admin_or_instructor
def notifications_failed_deliveries(request):
    base_qs = _campaign_queryset_for_user(request.user)
    qs = (
        NotificationDelivery.objects.filter(
            campaign__in=base_qs,
            status__in=[NotificationDelivery.Status.FAILED, NotificationDelivery.Status.BOUNCED],
        )
        .select_related("campaign", "recipient")
        .order_by("-updated_at")
    )
    is_admin = request.user.role == User.Role.SUPER_ADMIN
    rows = [
        {
            "id": d.pk,
            "campaign_id": str(d.campaign_id),
            "campaign_title": d.campaign.title,
            "recipient_name": d.recipient.full_name or d.recipient.email,
            "recipient_email": d.recipient.email if is_admin else "",
            "channel": d.channel,
            "status": d.status,
            "failure_reason": d.failure_reason,
            "retry_count": d.retry_count,
            "updated_at": d.updated_at.isoformat(),
        }
        for d in qs[:100]
    ]
    return JsonResponse({"total": qs.count(), "results": rows})


@require_http_methods(["GET", "POST"])
@_admin_or_instructor
def notifications_templates_list(request):
    ensure_default_templates()
    if request.method == "GET":
        items = [
            {
                "id": t.pk,
                "key": t.key,
                "name": t.name,
                "category": t.category,
                "subject_template": t.subject_template,
                "body_html_template": t.body_html_template,
                "variables": t.variables,
                "is_active": t.is_active,
                "updated_at": t.updated_at.isoformat(),
            }
            for t in NotificationTemplate.objects.all()
        ]
        return JsonResponse({"results": items})

    if request.user.role != User.Role.SUPER_ADMIN:
        return error("Only administrators can create templates.", 403)
    data = json_body(request) or {}
    key = str(data.get("key") or "").strip().lower().replace(" ", "_")[:80]
    name = str(data.get("name") or "").strip()[:160]
    subj = str(data.get("subject_template") or "").strip()[:220]
    body = sanitize_html(str(data.get("body_html_template") or ""))
    if not key or not name or not subj or not body:
        return error("Key, name, subject, and body are required.")
    tpl, _ = NotificationTemplate.objects.update_or_create(
        key=key,
        defaults={
            "name": name,
            "category": str(data.get("category") or NotificationCampaign.Category.GENERAL),
            "subject_template": subj,
            "body_html_template": body,
            "variables": data.get("variables") if isinstance(data.get("variables"), list) else [],
            "updated_by": request.user,
        },
    )
    return JsonResponse({"id": tpl.pk, "key": tpl.key}, status=201)


@require_http_methods(["PATCH"])
@super_admin
def notifications_template_detail(request, tpl_id):
    tpl = NotificationTemplate.objects.filter(pk=tpl_id).first()
    if tpl is None:
        return error("Template not found.", 404)
    data = json_body(request) or {}
    if "subject_template" in data:
        tpl.subject_template = str(data["subject_template"]).strip()[:220]
    if "body_html_template" in data:
        tpl.body_html_template = sanitize_html(str(data["body_html_template"]))
    if "is_active" in data:
        tpl.is_active = bool(data["is_active"])
    tpl.updated_by = request.user
    tpl.save()
    return JsonResponse({"id": tpl.pk, "updated_at": tpl.updated_at.isoformat()})


@require_http_methods(["GET", "PATCH"])
@super_admin
def notifications_settings_view(request):
    s = get_notification_settings()
    if request.method == "PATCH":
        data = json_body(request) or {}
        if "default_channels" in data and isinstance(data["default_channels"], list):
            s.default_channels = [c for c in data["default_channels"] if c in NotificationDelivery.Channel.values]
        if "default_reminder_intervals" in data and isinstance(data["default_reminder_intervals"], list):
            s.default_reminder_intervals = [int(x) for x in data["default_reminder_intervals"] if str(x).isdigit()]
        if "retention_days" in data:
            s.retention_days = max(7, min(3650, int(data["retention_days"])))
        if "max_retries" in data:
            s.max_retries = max(0, min(10, int(data["max_retries"])))
        if "allow_instructor_announcements" in data:
            s.allow_instructor_announcements = bool(data["allow_instructor_announcements"])
        s.save()
    return JsonResponse(
        {
            "settings": {
                "default_channels": s.default_channels,
                "default_reminder_intervals": s.default_reminder_intervals,
                "retention_days": s.retention_days,
                "max_retries": s.max_retries,
                "retry_backoff_seconds": s.retry_backoff_seconds,
                "allow_instructor_announcements": s.allow_instructor_announcements,
            },
            "capabilities": get_channel_capabilities(),
        }
    )


@require_POST
@authenticated_student
def notifications_push_subscribe(request):
    data = json_body(request) or {}
    endpoint = str(data.get("endpoint") or "").strip()
    keys = data.get("keys") if isinstance(data.get("keys"), dict) else {}
    if not endpoint:
        return error("Push subscription endpoint is required.")
    sub, _ = PushSubscription.objects.update_or_create(
        user=request.user,
        endpoint=endpoint,
        defaults={
            "p256dh": str(keys.get("p256dh") or "")[:255],
            "auth": str(keys.get("auth") or "")[:255],
            "user_agent": request.META.get("HTTP_USER_AGENT", "")[:255],
            "is_active": True,
        },
    )
    return JsonResponse({"subscribed": True, "id": sub.pk})


@require_POST
@authenticated_student
def notifications_push_unsubscribe(request):
    data = json_body(request) or {}
    endpoint = str(data.get("endpoint") or "").strip()
    qs = PushSubscription.objects.filter(user=request.user)
    if endpoint:
        qs = qs.filter(endpoint=endpoint)
    qs.update(is_active=False)
    return JsonResponse({"subscribed": False})
