from datetime import timedelta
import hashlib
import secrets

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.mail import EmailMultiAlternatives
from django.db import transaction
from django.db.models import Avg, Q
from django.http import JsonResponse
from django.utils import timezone
from django.views.decorators.http import require_GET, require_http_methods, require_POST

from .models import (
    Course,
    CourseInstructorAssignment,
    CourseLesson,
    CourseModule,
    Enrollment,
    InstructorAuditLog,
    InstructorInvitation,
    InstructorProfile,
    LessonProgress,
    LiveClass,
    LiveClassAttendance,
    LiveSession,
    NotificationCampaign,
    StudentDailyActivity,
)
from .notifications_engine import instructor_assigned_course_ids
from .views import error, json_body, rate_limited_api, super_admin

User = get_user_model()


def _instructor_or_admin(view_fn):
    def wrapped(request, *args, **kwargs):
        if not request.user.is_authenticated or not request.user.is_active:
            return error("Authentication required.", 401)
        if request.user.role not in (User.Role.INSTRUCTOR, User.Role.SUPER_ADMIN):
            return error("Instructor access is required.", 403)
        return view_fn(request, *args, **kwargs)
    return wrapped


def _initials(name: str) -> str:
    parts = [p for p in (name or "").strip().split() if p]
    if not parts:
        return "IN"
    if len(parts) == 1:
        return parts[0][:2].upper()
    return (parts[0][0] + parts[1][0]).upper()


def _hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def _send_invitation_email(user, raw_token: str, expires_hours: int) -> tuple[bool, str]:
    origin = getattr(settings, "PUBLIC_SITE_ORIGIN", "http://localhost:8443").rstrip("/")
    invite_url = f"{origin}/instructor-invite?token={raw_token}"
    email_backend = getattr(settings, "EMAIL_BACKEND", "")
    email_host = getattr(settings, "EMAIL_HOST", "")
    if not (email_host or "locmem" in email_backend or "console" in email_backend):
        return False, invite_url
    try:
        subject = "You are invited to teach on LearnIsphere"
        text = (
            f"Hi {user.full_name or user.email},\n\n"
            f"You have been invited as an Instructor on LearnIsphere. "
            f"Activate your account and set your password within {expires_hours} hours:\n{invite_url}\n"
        )
        html = (
            f"<p>Hi <strong>{user.full_name or user.email}</strong>,</p>"
            f"<p>You have been invited as an Instructor on <strong>LearnIsphere</strong>.</p>"
            f'<p><a href="{invite_url}" style="display:inline-block;padding:12px 20px;border-radius:10px;background:#2bffff;color:#020707;font-weight:700;text-decoration:none;">Activate Instructor Account</a></p>'
            f"<p>This link expires in {expires_hours} hours and can only be used once.</p>"
        )
        msg = EmailMultiAlternatives(
            subject=subject,
            body=text,
            from_email=getattr(settings, "DEFAULT_FROM_EMAIL", "no-reply@learnisphere.local"),
            to=[user.email],
        )
        msg.attach_alternative(html, "text/html")
        msg.send(fail_silently=False)
        return True, invite_url
    except Exception:
        return False, invite_url


def _instructor_summary(user) -> dict:
    prof, _ = InstructorProfile.objects.get_or_create(user=user)
    cids = instructor_assigned_course_ids(user)
    enrolled_students = (
        Enrollment.objects.filter(course_id__in=cids, active=True)
        .values("student_id")
        .distinct()
        .count()
        if cids
        else 0
    )
    sessions_qs = LiveSession.objects.filter(live_class__instructor=user)
    completed_classes = sessions_qs.filter(status=LiveSession.Status.COMPLETED).count()
    upcoming_classes = sessions_qs.filter(
        status__in=[LiveSession.Status.SCHEDULED, LiveSession.Status.RESCHEDULED, LiveSession.Status.LIVE]
    ).count()

    avg_completion = 0
    if cids:
        avg_completion = int(
            round(
                LessonProgress.objects.filter(enrollment__course_id__in=cids, enrollment__active=True).aggregate(
                    avg=Avg("completion_percentage")
                )["avg"]
                or 0
            )
        )

    if not user.is_active and prof.invitation_status == InstructorProfile.InvitationStatus.PENDING:
        status_key = "invitation_pending"
        status_label = "Invitation Pending"
    elif not user.is_active and prof.invitation_status == InstructorProfile.InvitationStatus.EXPIRED:
        status_key = "invitation_expired"
        status_label = "Invitation Expired"
    elif user.is_active:
        status_key = "active"
        status_label = "Active"
    else:
        status_key = "inactive"
        status_label = "Inactive"

    return {
        "id": user.pk,
        "full_name": user.full_name or user.email,
        "email": user.email,
        "initials": _initials(user.full_name or user.email),
        "phone": prof.phone,
        "bio": user.bio,
        "specialization": prof.specialization,
        "qualifications": prof.qualifications,
        "years_experience": prof.years_experience,
        "expertise": prof.expertise,
        "designation": prof.designation,
        "is_active": user.is_active,
        "invitation_status": prof.invitation_status,
        "status_key": status_key,
        "status_label": status_label,
        "assigned_courses_count": len(cids),
        "enrolled_students_count": enrolled_students,
        "completed_classes_count": completed_classes,
        "upcoming_classes_count": upcoming_classes,
        "course_completion_rate": avg_completion,
        "joined_date": user.date_joined.date().isoformat(),
    }


@require_http_methods(["GET", "POST"])
@super_admin
def admin_instructors_list(request):
    if request.method == "POST":
        data = json_body(request) or {}
        first_name = str(data.get("first_name") or "").strip()
        last_name = str(data.get("last_name") or "").strip()
        full_name = str(data.get("full_name") or f"{first_name} {last_name}".strip()).strip()[:150]
        email = str(data.get("email") or "").strip().lower()
        if not full_name or not email or "@" not in email:
            return error("Valid full name and email address are required.")
        if User.objects.filter(email__iexact=email).exists():
            return error("An account with this email address already exists.", 409)

        send_invite = bool(data.get("send_invitation", True))
        expires_hours = max(1, min(336, int(data.get("expiry_hours") or 72)))
        course_ids = [int(c) for c in (data.get("course_ids") or []) if str(c).isdigit()]
        assign_role = str(data.get("assignment_role") or CourseInstructorAssignment.Role.PRIMARY)
        if assign_role not in CourseInstructorAssignment.Role.values:
            assign_role = CourseInstructorAssignment.Role.PRIMARY

        raw_token = secrets.token_urlsafe(32)
        with transaction.atomic():
            inst = User.objects.create_user(
                email=email,
                password=secrets.token_urlsafe(24),
                full_name=full_name,
                role=User.Role.INSTRUCTOR,
                bio=str(data.get("bio") or "")[:600],
                is_active=not send_invite,
                is_email_verified=not send_invite,
            )
            InstructorProfile.objects.create(
                user=inst,
                phone=str(data.get("phone") or "")[:32],
                specialization=str(data.get("specialization") or "")[:160],
                qualifications=str(data.get("qualifications") or "")[:250],
                years_experience=max(0, int(data.get("years_experience") or 0)),
                expertise=data.get("expertise") if isinstance(data.get("expertise"), list) else [],
                designation=str(data.get("designation") or "Instructor")[:120],
                invitation_status=(
                    InstructorProfile.InvitationStatus.PENDING
                    if send_invite
                    else InstructorProfile.InvitationStatus.ACCEPTED
                ),
            )
            for cid in course_ids:
                course = Course.objects.filter(pk=cid).first()
                if course:
                    CourseInstructorAssignment.objects.get_or_create(
                        course=course,
                        instructor=inst,
                        defaults={"role": assign_role, "assigned_by": request.user, "is_active": True},
                    )
                    if assign_role == CourseInstructorAssignment.Role.PRIMARY and not course.instructor_name:
                        course.instructor_name = full_name
                        course.save(update_fields=["instructor_name"])

            if send_invite:
                InstructorInvitation.objects.create(
                    instructor=inst,
                    token_hash=_hash_token(raw_token),
                    status=InstructorInvitation.Status.PENDING,
                    expires_at=timezone.now() + timedelta(hours=expires_hours),
                    invited_by=request.user,
                )

            InstructorAuditLog.objects.create(
                instructor=inst,
                actor=request.user,
                action="instructor_created",
                details={"send_invite": send_invite, "course_ids": course_ids},
            )

        email_sent, invite_url = (False, "")
        if send_invite:
            email_sent, invite_url = _send_invitation_email(inst, raw_token, expires_hours)

        return JsonResponse(
            {
                "instructor": _instructor_summary(inst),
                "invitation_sent": email_sent,
                "invitation_url": invite_url if send_invite else "",
            },
            status=201,
        )

    # GET: Paginated, searchable, filterable directory + real KPIs
    qs = User.objects.filter(role=User.Role.INSTRUCTOR).select_related("instructor_profile")
    q = (request.GET.get("q") or "").strip()
    if q:
        qs = qs.filter(Q(full_name__icontains=q) | Q(email__icontains=q))

    status_filter = (request.GET.get("status") or "").strip().lower()
    if status_filter == "active":
        qs = qs.filter(is_active=True)
    elif status_filter == "inactive":
        qs = qs.filter(is_active=False)
    elif status_filter == "invitation_pending":
        qs = qs.filter(instructor_profile__invitation_status=InstructorProfile.InvitationStatus.PENDING)
    elif status_filter == "invitation_expired":
        qs = qs.filter(instructor_profile__invitation_status=InstructorProfile.InvitationStatus.EXPIRED)

    course_id = request.GET.get("course_id")
    if course_id and str(course_id).isdigit():
        cid = int(course_id)
        qs = qs.filter(
            Q(course_assignments__course_id=cid, course_assignments__is_active=True)
            | Q(taught_live_classes__course_id=cid)
        ).distinct()

    sort = (request.GET.get("sort") or "name").strip().lower()
    if sort == "newest":
        qs = qs.order_by("-date_joined")
    else:
        qs = qs.order_by("full_name", "email")

    try:
        page = max(1, int(request.GET.get("page") or 1))
    except ValueError:
        page = 1
    page_size = 15
    total = qs.count()
    offset = (page - 1) * page_size
    results = [_instructor_summary(u) for u in qs[offset : offset + page_size]]

    if sort == "courses":
        results.sort(key=lambda r: r["assigned_courses_count"], reverse=True)
    elif sort == "students":
        results.sort(key=lambda r: r["enrolled_students_count"], reverse=True)

    all_inst = User.objects.filter(role=User.Role.INSTRUCTOR)
    total_inst = all_inst.count()
    active_inst = all_inst.filter(is_active=True).count()
    pending_inv = InstructorProfile.objects.filter(
        user__role=User.Role.INSTRUCTOR,
        invitation_status=InstructorProfile.InvitationStatus.PENDING,
    ).count()
    assigned_courses = CourseInstructorAssignment.objects.filter(is_active=True).values("course_id").distinct().count()
    assigned_cids = list(CourseInstructorAssignment.objects.filter(is_active=True).values_list("course_id", flat=True))
    students_under = (
        Enrollment.objects.filter(course_id__in=assigned_cids, active=True).values("student_id").distinct().count()
        if assigned_cids
        else 0
    )
    total_live = LiveSession.objects.filter(live_class__instructor__role=User.Role.INSTRUCTOR).count()
    avg_comp = int(
        round(
            LessonProgress.objects.filter(enrollment__course_id__in=assigned_cids).aggregate(
                avg=Avg("completion_percentage")
            )["avg"]
            or 0
        )
        if assigned_cids
        else 0
    )

    courses_opt = [{"id": c.pk, "title": c.title, "category": c.category} for c in Course.objects.all().order_by("title")]

    return JsonResponse(
        {
            "kpis": {
                "total_instructors": total_inst,
                "active_instructors": active_inst,
                "inactive_instructors": max(0, total_inst - active_inst),
                "pending_invitations": pending_inv,
                "total_assigned_courses": assigned_courses,
                "total_students": students_under,
                "total_live_classes": total_live,
                "avg_completion_rate": avg_comp,
            },
            "courses": courses_opt,
            "total": total,
            "page": page,
            "page_size": page_size,
            "results": results,
        }
    )


@require_http_methods(["GET", "PATCH"])
@super_admin
def admin_instructor_detail(request, instructor_id):
    inst = User.objects.filter(pk=instructor_id, role=User.Role.INSTRUCTOR).first()
    if inst is None:
        return error("Instructor not found.", 404)

    if request.method == "PATCH":
        data = json_body(request) or {}
        prof, _ = InstructorProfile.objects.get_or_create(user=inst)
        if "full_name" in data and str(data["full_name"]).strip():
            inst.full_name = str(data["full_name"]).strip()[:150]
        if "bio" in data:
            inst.bio = str(data["bio"])[:600]
        inst.save(update_fields=["full_name", "bio"])

        for field, max_len in (("phone", 32), ("specialization", 160), ("qualifications", 250), ("designation", 120)):
            if field in data:
                setattr(prof, field, str(data[field] or "")[:max_len])
        if "years_experience" in data:
            prof.years_experience = max(0, int(data["years_experience"] or 0))
        if "expertise" in data and isinstance(data["expertise"], list):
            prof.expertise = data["expertise"]
        prof.save()

        InstructorAuditLog.objects.create(instructor=inst, actor=request.user, action="instructor_updated")
        return JsonResponse({"instructor": _instructor_summary(inst)})

    assignments = [
        {
            "course_id": a.course_id,
            "course_title": a.course.title,
            "category": a.course.category,
            "role": a.role,
            "assigned_at": a.assigned_at.date().isoformat(),
            "student_count": Enrollment.objects.filter(course=a.course, active=True).count(),
            "published": a.course.published,
        }
        for a in CourseInstructorAssignment.objects.filter(instructor=inst, is_active=True).select_related("course")
    ]
    recent_classes = [
        {
            "id": s.pk,
            "title": s.live_class.title,
            "status": s.status,
            "scheduled_start": s.scheduled_start.isoformat(),
        }
        for s in LiveSession.objects.filter(live_class__instructor=inst).select_related("live_class").order_by("-scheduled_start")[:6]
    ]
    recent_announcements = [
        {"id": str(c.id), "title": c.title, "created_at": c.created_at.isoformat()}
        for c in NotificationCampaign.objects.filter(created_by=inst).order_by("-created_at")[:5]
    ]
    return JsonResponse(
        {
            "instructor": _instructor_summary(inst),
            "assignments": assignments,
            "recent_classes": recent_classes,
            "recent_announcements": recent_announcements,
        }
    )


@require_POST
@super_admin
def admin_instructor_activate(request, instructor_id):
    inst = User.objects.filter(pk=instructor_id, role=User.Role.INSTRUCTOR).first()
    if inst is None:
        return error("Instructor not found.", 404)
    inst.is_active = True
    inst.is_email_verified = True
    inst.save(update_fields=["is_active", "is_email_verified"])
    prof, _ = InstructorProfile.objects.get_or_create(user=inst)
    prof.invitation_status = InstructorProfile.InvitationStatus.ACCEPTED
    prof.save(update_fields=["invitation_status"])
    InstructorAuditLog.objects.create(instructor=inst, actor=request.user, action="instructor_activated")
    return JsonResponse({"instructor": _instructor_summary(inst)})


@require_POST
@super_admin
def admin_instructor_deactivate(request, instructor_id):
    inst = User.objects.filter(pk=instructor_id, role=User.Role.INSTRUCTOR).first()
    if inst is None:
        return error("Instructor not found.", 404)
    inst.is_active = False
    inst.save(update_fields=["is_active"])
    InstructorAuditLog.objects.create(instructor=inst, actor=request.user, action="instructor_deactivated")
    return JsonResponse({"instructor": _instructor_summary(inst)})


@require_http_methods(["GET", "POST"])
@super_admin
def admin_instructor_courses(request, instructor_id):
    inst = User.objects.filter(pk=instructor_id, role=User.Role.INSTRUCTOR).first()
    if inst is None:
        return error("Instructor not found.", 404)

    if request.method == "POST":
        data = json_body(request) or {}
        course_id = data.get("course_id")
        role = str(data.get("role") or CourseInstructorAssignment.Role.PRIMARY)
        if role not in CourseInstructorAssignment.Role.values:
            role = CourseInstructorAssignment.Role.PRIMARY
        course = Course.objects.filter(pk=course_id).first()
        if course is None:
            return error("Course not found.", 404)

        CourseInstructorAssignment.objects.update_or_create(
            course=course,
            instructor=inst,
            defaults={"role": role, "assigned_by": request.user, "is_active": True},
        )
        InstructorAuditLog.objects.create(
            instructor=inst,
            actor=request.user,
            action="course_assigned",
            details={"course_id": course.pk, "role": role},
        )

    assignments = [
        {
            "course_id": a.course_id,
            "course_title": a.course.title,
            "category": a.course.category,
            "role": a.role,
            "assigned_at": a.assigned_at.date().isoformat(),
            "student_count": Enrollment.objects.filter(course=a.course, active=True).count(),
        }
        for a in CourseInstructorAssignment.objects.filter(instructor=inst, is_active=True).select_related("course")
    ]
    return JsonResponse({"assignments": assignments})


@require_http_methods(["DELETE"])
@super_admin
def admin_instructor_course_remove(request, instructor_id, course_id):
    inst = User.objects.filter(pk=instructor_id, role=User.Role.INSTRUCTOR).first()
    if inst is None:
        return error("Instructor not found.", 404)
    CourseInstructorAssignment.objects.filter(instructor=inst, course_id=course_id).update(is_active=False)
    InstructorAuditLog.objects.create(
        instructor=inst,
        actor=request.user,
        action="course_removed",
        details={"course_id": course_id},
    )
    return JsonResponse({"removed": True})


@require_GET
@super_admin
def admin_instructor_analytics(request, instructor_id):
    inst = User.objects.filter(pk=instructor_id, role=User.Role.INSTRUCTOR).first()
    if inst is None:
        return error("Instructor not found.", 404)
    return JsonResponse(_compute_instructor_analytics(inst))


@require_POST
@super_admin
@rate_limited_api(limit=30, period=300)
def admin_instructor_resend_invitation(request, instructor_id):
    inst = User.objects.filter(pk=instructor_id, role=User.Role.INSTRUCTOR).first()
    if inst is None:
        return error("Instructor not found.", 404)
    raw_token = secrets.token_urlsafe(32)
    with transaction.atomic():
        InstructorInvitation.objects.filter(
            instructor=inst,
            status=InstructorInvitation.Status.PENDING,
        ).update(status=InstructorInvitation.Status.CANCELLED)
        InstructorInvitation.objects.create(
            instructor=inst,
            token_hash=_hash_token(raw_token),
            status=InstructorInvitation.Status.PENDING,
            expires_at=timezone.now() + timedelta(hours=72),
            invited_by=request.user,
        )
        prof, _ = InstructorProfile.objects.get_or_create(user=inst)
        prof.invitation_status = InstructorProfile.InvitationStatus.PENDING
        prof.save(update_fields=["invitation_status"])
        InstructorAuditLog.objects.create(instructor=inst, actor=request.user, action="invitation_resent")

    email_sent, invite_url = _send_invitation_email(inst, raw_token, 72)
    return JsonResponse({"invitation_sent": email_sent, "invitation_url": invite_url})


@require_POST
@super_admin
def admin_instructor_cancel_invitation(request, instructor_id):
    inst = User.objects.filter(pk=instructor_id, role=User.Role.INSTRUCTOR).first()
    if inst is None:
        return error("Instructor not found.", 404)
    InstructorInvitation.objects.filter(
        instructor=inst,
        status=InstructorInvitation.Status.PENDING,
    ).update(status=InstructorInvitation.Status.CANCELLED)
    prof, _ = InstructorProfile.objects.get_or_create(user=inst)
    prof.invitation_status = InstructorProfile.InvitationStatus.CANCELLED
    prof.save(update_fields=["invitation_status"])
    InstructorAuditLog.objects.create(instructor=inst, actor=request.user, action="invitation_cancelled")
    return JsonResponse({"cancelled": True})


@require_http_methods(["GET", "POST"])
def instructor_invitation_accept(request):
    if request.method == "GET":
        token = (request.GET.get("token") or "").strip()
        if not token:
            return error("Invitation token is required.")
        inv = InstructorInvitation.objects.select_related("instructor").filter(
            token_hash=_hash_token(token)
        ).first()
        if inv is None or inv.status != InstructorInvitation.Status.PENDING:
            return error("This invitation link is invalid or has already been used.", 404)
        if inv.expires_at <= timezone.now():
            inv.status = InstructorInvitation.Status.EXPIRED
            inv.save(update_fields=["status"])
            return error("This invitation link has expired.", 410)
        return JsonResponse(
            {
                "valid": True,
                "email": inv.instructor.email,
                "full_name": inv.instructor.full_name,
                "expires_at": inv.expires_at.isoformat(),
            }
        )

    data = json_body(request) or {}
    token = str(data.get("token") or "").strip()
    password = str(data.get("password") or "")
    if not token or len(password) < 12:
        return error("Valid token and a password of at least 12 characters are required.")

    with transaction.atomic():
        inv = (
            InstructorInvitation.objects.select_for_update()
            .select_related("instructor")
            .filter(token_hash=_hash_token(token))
            .first()
        )
        if inv is None or inv.status != InstructorInvitation.Status.PENDING:
            return error("This invitation link is invalid or has already been used.", 404)
        if inv.expires_at <= timezone.now():
            inv.status = InstructorInvitation.Status.EXPIRED
            inv.save(update_fields=["status"])
            return error("This invitation link has expired.", 410)

        inst = inv.instructor
        inst.set_password(password)
        inst.is_active = True
        inst.is_email_verified = True
        inst.save(update_fields=["password", "is_active", "is_email_verified"])

        inv.status = InstructorInvitation.Status.ACCEPTED
        inv.accepted_at = timezone.now()
        inv.save(update_fields=["status", "accepted_at"])

        prof, _ = InstructorProfile.objects.get_or_create(user=inst)
        prof.invitation_status = InstructorProfile.InvitationStatus.ACCEPTED
        prof.save(update_fields=["invitation_status"])

        InstructorAuditLog.objects.create(instructor=inst, actor=inst, action="invitation_accepted")

    return JsonResponse({"activated": True, "email": inst.email})


def _compute_instructor_analytics(inst) -> dict:
    cids = instructor_assigned_course_ids(inst)
    courses_qs = Course.objects.filter(id__in=cids)
    enr_qs = Enrollment.objects.filter(course_id__in=cids, active=True)
    total_students = enr_qs.values("student_id").distinct().count() if cids else 0
    sessions_qs = LiveSession.objects.filter(live_class__instructor=inst)
    total_live = sessions_qs.count()
    completed_live = sessions_qs.filter(status=LiveSession.Status.COMPLETED).count()
    upcoming_live = sessions_qs.filter(
        status__in=[LiveSession.Status.SCHEDULED, LiveSession.Status.RESCHEDULED, LiveSession.Status.LIVE]
    ).count()

    att_qs = LiveClassAttendance.objects.filter(session__in=sessions_qs)
    tot_att = att_qs.count()
    pres_att = att_qs.filter(
        attendance_status__in=[LiveClassAttendance.AttendanceStatus.PRESENT, LiveClassAttendance.AttendanceStatus.LATE]
    ).count()
    avg_att = round((pres_att / tot_att) * 100, 1) if tot_att > 0 else 0.0

    course_perf = []
    for c in courses_qs:
        c_enrs = Enrollment.objects.filter(course=c, active=True)
        c_tot = c_enrs.count()
        total_lessons = CourseLesson.objects.filter(module__course=c).count()
        comp_cnt = 0
        prog_sum = 0
        for e in c_enrs[:200]:
            done = LessonProgress.objects.filter(enrollment=e, completed=True).count()
            pct = min(100, int(round((done / total_lessons) * 100))) if total_lessons > 0 else 0
            prog_sum += pct
            if total_lessons > 0 and done >= total_lessons:
                comp_cnt += 1
        c_sess = LiveSession.objects.filter(live_class__course=c, live_class__instructor=inst)
        c_att = LiveClassAttendance.objects.filter(session__in=c_sess)
        c_att_rate = (
            round(
                (
                    c_att.filter(
                        attendance_status__in=[LiveClassAttendance.AttendanceStatus.PRESENT, LiveClassAttendance.AttendanceStatus.LATE]
                    ).count()
                    / c_att.count()
                )
                * 100,
                1,
            )
            if c_att.count() > 0
            else 0.0
        )
        course_perf.append(
            {
                "id": c.pk,
                "title": c.title,
                "category": c.category,
                "enrolled_students": c_tot,
                "completed_students": comp_cnt,
                "average_progress": round(prog_sum / min(c_tot, 200), 1) if c_tot > 0 else 0.0,
                "completion_rate": round((comp_cnt / c_tot) * 100, 1) if c_tot > 0 else 0.0,
                "attendance_rate": c_att_rate,
            }
        )

    avg_completion = round(sum(x["average_progress"] for x in course_perf) / len(course_perf), 1) if course_perf else 0.0
    announcements_sent = NotificationCampaign.objects.filter(created_by=inst).count()

    return {
        "kpis": {
            "assigned_courses": len(cids),
            "total_students": total_students,
            "avg_completion_rate": avg_completion,
            "avg_attendance_rate": avg_att,
            "total_live_classes": total_live,
            "completed_live_classes": completed_live,
            "upcoming_live_classes": upcoming_live,
            "announcements_sent": announcements_sent,
        },
        "course_performance": course_perf,
    }


@require_GET
@_instructor_or_admin
def instructor_overview(request):
    inst = request.user
    analytics = _compute_instructor_analytics(inst)
    cids = instructor_assigned_course_ids(inst)

    courses = []
    for c in Course.objects.filter(id__in=cids).order_by("title"):
        c_enr = Enrollment.objects.filter(course=c, active=True).count()
        next_live = (
            LiveSession.objects.filter(
                live_class__course=c,
                status__in=[LiveSession.Status.SCHEDULED, LiveSession.Status.RESCHEDULED, LiveSession.Status.LIVE],
            )
            .order_by("scheduled_start")
            .first()
        )
        courses.append(
            {
                "id": c.pk,
                "slug": c.slug,
                "title": c.title,
                "category": c.category,
                "cover_image_url": c.cover_image_url,
                "enrolled_students": c_enr,
                "published": c.published,
                "next_live_at": next_live.scheduled_start.isoformat() if next_live else None,
            }
        )

    upcoming_classes = [
        {
            "id": s.pk,
            "title": s.live_class.title,
            "course": s.live_class.course.title,
            "scheduled_start": s.scheduled_start.isoformat(),
            "status": s.status,
        }
        for s in LiveSession.objects.filter(
            live_class__instructor=inst,
            status__in=[LiveSession.Status.SCHEDULED, LiveSession.Status.RESCHEDULED, LiveSession.Status.LIVE],
        )
        .select_related("live_class", "live_class__course")
        .order_by("scheduled_start")[:5]
    ]

    recent_activity = [
        {
            "student_name": lp.student.full_name or lp.student.email,
            "course": lp.enrollment.course.title,
            "lesson": lp.lesson.title,
            "completed": lp.completed,
            "updated_at": lp.last_watched_at.isoformat(),
        }
        for lp in LessonProgress.objects.filter(enrollment__course_id__in=cids)
        .select_related("student", "enrollment__course", "lesson")
        .order_by("-last_watched_at")[:8]
    ]

    return JsonResponse(
        {
            **analytics,
            "courses": courses,
            "upcoming_classes": upcoming_classes,
            "recent_activity": recent_activity,
        }
    )


@require_GET
@_instructor_or_admin
def instructor_courses_list(request):
    cids = instructor_assigned_course_ids(request.user)
    items = []
    for c in Course.objects.filter(id__in=cids).order_by("title"):
        total_lessons = CourseLesson.objects.filter(module__course=c).count()
        enrs = Enrollment.objects.filter(course=c, active=True).count()
        items.append(
            {
                "id": c.pk,
                "slug": c.slug,
                "title": c.title,
                "category": c.category,
                "description": c.description,
                "cover_image_url": c.cover_image_url,
                "published": c.published,
                "total_lessons": total_lessons,
                "enrolled_students": enrs,
            }
        )
    return JsonResponse({"results": items})


@require_http_methods(["GET", "PATCH"])
@_instructor_or_admin
def instructor_course_detail(request, course_id):
    cids = instructor_assigned_course_ids(request.user)
    if request.user.role != User.Role.SUPER_ADMIN and course_id not in cids:
        return error("You do not have access to this course.", 403)
    course = Course.objects.filter(pk=course_id).first()
    if course is None:
        return error("Course not found.", 404)

    if request.method == "PATCH":
        data = json_body(request) or {}
        if "overview" in data:
            course.overview = str(data["overview"])
        if "learning_outcomes" in data and isinstance(data["learning_outcomes"], list):
            course.learning_outcomes = data["learning_outcomes"]
        course.save(update_fields=["overview", "learning_outcomes", "updated_at"])

    modules = [
        {
            "id": m.pk,
            "title": m.title,
            "lessons": [{"id": l.pk, "title": l.title, "duration": l.duration} for l in m.lessons.all().order_by("display_order", "id")],
        }
        for m in CourseModule.objects.filter(course=course).prefetch_related("lessons").order_by("display_order", "id")
    ]
    return JsonResponse(
        {
            "course": {
                "id": course.pk,
                "title": course.title,
                "category": course.category,
                "description": course.description,
                "overview": course.overview,
                "learning_outcomes": course.learning_outcomes,
                "published": course.published,
                "enrolled_students": Enrollment.objects.filter(course=course, active=True).count(),
            },
            "modules": modules,
        }
    )


@require_GET
@_instructor_or_admin
def instructor_students_list(request):
    cids = instructor_assigned_course_ids(request.user)
    if not cids:
        return JsonResponse({"total": 0, "results": []})

    qs = Enrollment.objects.filter(course_id__in=cids, active=True).select_related("student", "course")
    course_filter = request.GET.get("course_id")
    if course_filter and str(course_filter).isdigit():
        cid = int(course_filter)
        if request.user.role != User.Role.SUPER_ADMIN and cid not in cids:
            return error("Unauthorized course filter.", 403)
        qs = qs.filter(course_id=cid)

    q = (request.GET.get("q") or "").strip()
    if q:
        qs = qs.filter(Q(student__full_name__icontains=q) | Q(student__email__icontains=q))

    try:
        page = max(1, int(request.GET.get("page") or 1))
    except ValueError:
        page = 1
    page_size = 15
    total = qs.count()
    offset = (page - 1) * page_size

    rows = []
    for e in qs.order_by("-enrolled_at")[offset : offset + page_size]:
        total_lessons = CourseLesson.objects.filter(module__course=e.course).count()
        done_lessons = LessonProgress.objects.filter(enrollment=e, completed=True).count()
        pct = min(100, int(round((done_lessons / total_lessons) * 100))) if total_lessons > 0 else 0
        last_act = StudentDailyActivity.objects.filter(student=e.student).order_by("-date").first()
        rows.append(
            {
                "student_id": e.student_id,
                "student_name": e.student.full_name or e.student.email,
                "email": e.student.email,
                "course_id": e.course_id,
                "course_title": e.course.title,
                "enrolled_at": e.enrolled_at.date().isoformat(),
                "last_activity": last_act.date.isoformat() if last_act else None,
                "lessons_completed": done_lessons,
                "total_lessons": total_lessons,
                "progress_pct": pct,
                "status": "Completed" if pct >= 100 else "In Progress" if pct > 0 else "Not Started",
            }
        )
    return JsonResponse({"total": total, "page": page, "page_size": page_size, "results": rows})


@require_GET
@_instructor_or_admin
def instructor_student_progress(request, student_id):
    cids = instructor_assigned_course_ids(request.user)
    enrs = Enrollment.objects.filter(student_id=student_id, course_id__in=cids, active=True).select_related("student", "course")
    if not enrs.exists():
        return error("Student is not enrolled in any of your assigned courses.", 403)
    stu = enrs.first().student
    courses = []
    for e in enrs:
        total_lessons = CourseLesson.objects.filter(module__course=e.course).count()
        done_lessons = LessonProgress.objects.filter(enrollment=e, completed=True).count()
        pct = min(100, int(round((done_lessons / total_lessons) * 100))) if total_lessons > 0 else 0
        courses.append(
            {
                "course_id": e.course_id,
                "course_title": e.course.title,
                "progress_pct": pct,
                "lessons_completed": done_lessons,
                "total_lessons": total_lessons,
            }
        )
    return JsonResponse(
        {
            "student": {"id": stu.pk, "full_name": stu.full_name or stu.email, "email": stu.email},
            "courses": courses,
        }
    )


@require_GET
@_instructor_or_admin
def instructor_analytics(request):
    return JsonResponse(_compute_instructor_analytics(request.user))
