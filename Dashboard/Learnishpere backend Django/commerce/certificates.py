import io
import logging
import re
import secrets
from decimal import Decimal

from django.conf import settings
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.db import transaction
from django.utils import timezone
from reportlab.graphics.barcode.qr import QrCodeWidget
from reportlab.graphics.shapes import Drawing
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.pdfgen import canvas

from . import s3
from .models import (
    Certificate,
    CertificateAuditLog,
    CourseLesson,
    LessonProgress,
    StudentNotification,
)

logger = logging.getLogger(__name__)


def _course_certificate_settings(course) -> dict:
    editor = course.editor_data if isinstance(course.editor_data, dict) else {}
    toggles = editor.get("toggles") if isinstance(editor.get("toggles"), dict) else {}
    fields = editor.get("fields") if isinstance(editor.get("fields"), dict) else {}

    issue_enabled = toggles.get("Issue course certificate", True)
    eligibility_enabled = toggles.get("Certificate eligibility", True)
    raw_passing = str(fields.get("Passing percentage", "70") or "70")
    match = re.search(r"(\d+(?:\.\d+)?)", raw_passing)
    passing_pct = Decimal(match.group(1)) if match else Decimal("70")

    return {
        "enabled": bool(issue_enabled) and bool(eligibility_enabled),
        "passing_pct": passing_pct,
        "template_name": str(fields.get("Certificate template", "LearnIsphere Completion Certificate") or "LearnIsphere Completion Certificate"),
    }


def check_certificate_eligibility(student, enrollment) -> tuple[bool, str]:
    if not enrollment or not enrollment.active or enrollment.student_id != student.pk:
        return False, "Active course enrolment is required."
    course = enrollment.course
    if not course.published:
        return False, "Course is not published."

    cfg = _course_certificate_settings(course)
    if not cfg["enabled"]:
        return False, "Certificate issuance is not enabled for this course."

    published_lessons = list(
        CourseLesson.objects.filter(module__course=course, published=True).order_by("module__position", "position", "id")
    )
    if not published_lessons:
        return False, "This course has no published lessons."

    required_lessons = [l for l in published_lessons if l.is_required]
    target_lessons = required_lessons if required_lessons else published_lessons

    progress_map = {
        p.lesson_id: p
        for p in LessonProgress.objects.filter(
            student=student,
            lesson_id__in=[l.pk for l in published_lessons],
        )
    }

    for lesson in target_lessons:
        prog = progress_map.get(lesson.pk)
        if not prog or not prog.completed:
            return False, f"Complete all required lessons before claiming your certificate (pending: {lesson.title})."

    # Mandatory quiz and assignment checks
    for lesson in published_lessons:
        if lesson.lesson_type in (CourseLesson.LessonType.QUIZ, CourseLesson.LessonType.ASSIGNMENT) and lesson.is_required:
            prog = progress_map.get(lesson.pk)
            if not prog or not prog.completed:
                return False, f"Complete required assessment '{lesson.title}'."
            if lesson.lesson_type == CourseLesson.LessonType.QUIZ and prog.quiz_score is not None:
                if prog.quiz_score < cfg["passing_pct"]:
                    return False, f"Achieve at least {cfg['passing_pct']}% on '{lesson.title}'."

    return True, ""


def _generate_certificate_number(course_id: int) -> str:
    year = timezone.now().year
    rand = secrets.token_hex(4).upper()
    return f"LIS-{year}-{course_id:03d}-{rand}"


def generate_certificate_pdf_bytes(certificate: Certificate) -> bytes:
    buffer = io.BytesIO()
    width, height = landscape(A4)
    c = canvas.Canvas(buffer, pagesize=landscape(A4))
    c.setTitle(f"LearnIsphere Certificate - {certificate.certificate_number}")
    c.setAuthor(certificate.issuer_name)

    # Background & Border
    c.setFillColor(colors.HexColor("#061315"))
    c.rect(0, 0, width, height, fill=1, stroke=0)

    # Outer accent border
    c.setStrokeColor(colors.HexColor("#2BFFFF"))
    c.setLineWidth(2.2)
    c.rect(24, 24, width - 48, height - 48, fill=0, stroke=1)

    # Inner subtle border
    c.setStrokeColor(colors.HexColor("#787FDA"))
    c.setLineWidth(0.9)
    c.rect(34, 34, width - 68, height - 68, fill=0, stroke=1)

    # Top Brand Header
    c.setFillColor(colors.HexColor("#2BFFFF"))
    c.setFont("Helvetica-Bold", 13)
    c.drawCentredString(width / 2, height - 76, "LEARNISPHERE")

    c.setFillColor(colors.HexColor("#94A3B8"))
    c.setFont("Helvetica", 9)
    c.drawCentredString(width / 2, height - 92, "PROFESSIONAL LEARNING & SKILL DEVELOPMENT")

    # Certificate Title
    c.setFillColor(colors.white)
    c.setFont("Helvetica-Bold", 30)
    c.drawCentredString(width / 2, height - 142, "CERTIFICATE OF COMPLETION")

    c.setStrokeColor(colors.HexColor("#2BFFFF"))
    c.setLineWidth(1.2)
    c.line(width / 2 - 120, height - 156, width / 2 + 120, height - 156)

    # Presented to
    c.setFillColor(colors.HexColor("#CBD5E1"))
    c.setFont("Helvetica", 12)
    c.drawCentredString(width / 2, height - 192, "This is proudly presented to")

    # Student Full Name
    c.setFillColor(colors.HexColor("#2BFFFF"))
    c.setFont("Helvetica-Bold", 28)
    c.drawCentredString(width / 2, height - 232, certificate.student_name_snapshot[:60])

    # Completion wording
    c.setFillColor(colors.HexColor("#CBD5E1"))
    c.setFont("Helvetica", 12)
    c.drawCentredString(width / 2, height - 266, "for successfully completing all curriculum requirements for")

    # Course Title
    c.setFillColor(colors.white)
    c.setFont("Helvetica-Bold", 20)
    c.drawCentredString(width / 2, height - 300, certificate.course_title_snapshot[:72])

    if certificate.qualification_snapshot:
        c.setFillColor(colors.HexColor("#AA89ED"))
        c.setFont("Helvetica-Bold", 11)
        c.drawCentredString(width / 2, height - 322, f"Programme Type: {certificate.qualification_snapshot}")

    # Metadata Footer Row
    issue_str = (certificate.issued_at or timezone.now()).strftime("%B %d, %Y")
    completion_str = certificate.completion_date.strftime("%B %d, %Y")
    verify_url = f"{settings.PUBLIC_SITE_ORIGIN}/verify-certificate/{certificate.verification_token}"

    # Left: Dates & Issuer
    c.setFillColor(colors.HexColor("#94A3B8"))
    c.setFont("Helvetica", 9)
    c.drawString(64, 120, f"Completion Date: {completion_str}")
    c.drawString(64, 104, f"Issue Date: {issue_str}")
    c.drawString(64, 88, f"Certificate ID: {certificate.certificate_number}")
    c.drawString(64, 72, f"Issued By: {certificate.issuer_name}")

    # Center: Authorized Signature Area
    c.setStrokeColor(colors.HexColor("#475569"))
    c.setLineWidth(0.8)
    c.line(width / 2 - 90, 96, width / 2 + 90, 96)
    c.setFillColor(colors.white)
    c.setFont("Helvetica-Bold", 10)
    c.drawCentredString(width / 2, 80, certificate.issuer_name)
    c.setFillColor(colors.HexColor("#94A3B8"))
    c.setFont("Helvetica", 8)
    c.drawCentredString(width / 2, 68, "Authorized Programme Issuer")

    # Right: QR Code linking to verification page
    qr_widget = QrCodeWidget(verify_url)
    bounds = qr_widget.getBounds()
    qr_w = bounds[2] - bounds[0]
    qr_h = bounds[3] - bounds[1]
    target_size = 76
    drawing = Drawing(target_size, target_size, transform=[target_size / qr_w, 0, 0, target_size / qr_h, 0, 0])
    drawing.add(qr_widget)

    # White backing box for QR scan reliability
    c.setFillColor(colors.white)
    c.rect(width - 144, 62, 82, 82, fill=1, stroke=0)
    drawing.drawOn(c, width - 141, 65)

    c.setFillColor(colors.HexColor("#94A3B8"))
    c.setFont("Helvetica", 7.5)
    c.drawRightString(width - 62, 50, "Scan to verify authenticity")

    c.showPage()
    c.save()
    return buffer.getvalue()


def _store_certificate_pdf(certificate: Certificate, pdf_bytes: bytes) -> None:
    filename = f"{certificate.certificate_number}.pdf"
    if s3.configured():
        s3_key = f"private/certificates/student-{certificate.student_id}/{filename}"
        s3.upload_private_bytes(s3_key=s3_key, data=pdf_bytes, content_type="application/pdf")
        certificate.s3_key = s3_key
        certificate.local_storage_path = ""
    else:
        rel_path = f"private_certificates/student-{certificate.student_id}/{filename}"
        if default_storage.exists(rel_path):
            default_storage.delete(rel_path)
        saved_path = default_storage.save(rel_path, ContentFile(pdf_bytes))
        certificate.local_storage_path = saved_path
        certificate.s3_key = ""
    certificate.pdf_size_bytes = len(pdf_bytes)


def issue_certificate_for_enrollment(enrollment, *, actor=None, force_retry: bool = False) -> Certificate | None:
    """
    Idempotently verify eligibility and issue a certificate + PDF for an enrollment.
    If PDF generation fails, persists status='failed' so retry is safe without duplicating records.
    """
    eligible, reason = check_certificate_eligibility(enrollment.student, enrollment)
    if not eligible:
        return None

    now = timezone.now()
    with transaction.atomic():
        cert = Certificate.objects.select_for_update().filter(
            student=enrollment.student,
            course=enrollment.course,
        ).first()

        if cert is not None:
            if cert.status == Certificate.Status.ISSUED or cert.status == Certificate.Status.REVOKED:
                return cert
            if cert.status == Certificate.Status.FAILED and not force_retry:
                return cert
        else:
            cert = Certificate.objects.create(
                student=enrollment.student,
                course=enrollment.course,
                enrollment=enrollment,
                certificate_number=_generate_certificate_number(enrollment.course_id),
                verification_token=secrets.token_urlsafe(24),
                student_name_snapshot=(enrollment.student.full_name or enrollment.student.email)[:200],
                course_title_snapshot=enrollment.course.title[:200],
                qualification_snapshot=enrollment.course.qualification or "",
                issuer_name="LearnIsphere",
                status=Certificate.Status.PENDING,
                completion_date=now,
            )

        try:
            cert.issued_at = cert.issued_at or now
            pdf_bytes = generate_certificate_pdf_bytes(cert)
            _store_certificate_pdf(cert, pdf_bytes)
            cert.status = Certificate.Status.ISSUED
            cert.generation_error = ""
            cert.save()
            CertificateAuditLog.objects.create(
                certificate=cert,
                actor=actor or enrollment.student,
                action="retried" if force_retry else "issued",
                details={"storage": "s3" if cert.s3_key else "local_private", "size_bytes": cert.pdf_size_bytes},
            )
            prefs = enrollment.student.get_notification_preferences() if hasattr(enrollment.student, "get_notification_preferences") else {}
            if prefs.get("in_app_notifications", True) and prefs.get("certificate_notifications", True):
                dedupe_key = f"certificate:{cert.certificate_number}"
                if not StudentNotification.objects.filter(student=enrollment.student, dedupe_key=dedupe_key).exists():
                    StudentNotification.objects.create(
                        student=enrollment.student,
                        kind=StudentNotification.Kind.CERTIFICATE,
                        title="Certificate Issued!",
                        message=f"Your certificate for '{cert.course_title_snapshot}' ({cert.certificate_number}) is ready to view and download.",
                        icon="award",
                        metadata={
                            "certificate_id": str(cert.pk),
                            "certificate_number": cert.certificate_number,
                            "course_slug": enrollment.course.slug,
                        },
                        dedupe_key=dedupe_key,
                    )
        except Exception as exc:
            logger.exception("Failed to generate or store PDF for certificate %s.", cert.certificate_number)
            cert.status = Certificate.Status.FAILED
            cert.generation_error = str(exc)[:500]
            cert.save()
            CertificateAuditLog.objects.create(
                certificate=cert,
                actor=actor or enrollment.student,
                action="pdf_failed",
                details={"error": cert.generation_error},
            )

        return cert
