import os
import re
from decimal import Decimal, InvalidOperation

from django.core.files.storage import default_storage
from django.http import JsonResponse
from django.utils import timezone
from django.views.decorators.http import require_GET, require_http_methods, require_POST

from .models import PlatformSetting, SettingsAuditLog
from .views import error, json_body, super_admin

ALLOWED_IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".svg", ".ico"}
ALLOWED_IMAGE_MIMES = {"image/png", "image/jpeg", "image/webp", "image/svg+xml", "image/x-icon", "image/vnd.microsoft.icon"}
MAX_ASSET_BYTES = 3 * 1024 * 1024  # 3 MB


def _serialize_public_settings(s):
    return {
        "institute_name": s.institute_name,
        "website_name": s.website_name,
        "logo_url": s.logo_url,
        "dark_logo_url": s.dark_logo_url,
        "favicon_url": s.favicon_url,
        "primary_email": s.primary_email,
        "support_email": s.support_email,
        "contact_phone": s.contact_phone,
        "alternate_phone": s.alternate_phone,
        "address": s.address,
        "city": s.city,
        "state": s.state,
        "country": s.country,
        "postal_code": s.postal_code,
        "timezone": s.timezone,
        "default_language": s.default_language,
        "website_description": s.website_description,
        # Branding
        "primary_brand_color": s.primary_brand_color,
        "secondary_brand_color": s.secondary_brand_color,
        "footer_text": s.footer_text,
        "copyright_text": s.copyright_text,
        "default_seo_title": s.default_seo_title,
        "default_seo_description": s.default_seo_description,
        "og_image_url": s.og_image_url,
        # Currency
        "default_currency": s.default_currency,
        "currency_symbol": s.currency_symbol,
        # Social
        "facebook_url": s.facebook_url,
        "instagram_url": s.instagram_url,
        "linkedin_url": s.linkedin_url,
        "youtube_url": s.youtube_url,
        "twitter_x_url": s.twitter_x_url,
        "whatsapp_number": s.whatsapp_number,
        "github_url": s.github_url,
        # Platform controls
        "maintenance_mode": s.maintenance_mode,
        "maintenance_message": s.maintenance_message,
        "student_registration_enabled": s.student_registration_enabled,
        "instructor_registration_enabled": s.instructor_registration_enabled,
        "course_reviews_enabled": s.course_reviews_enabled,
        "public_catalogue_enabled": s.public_catalogue_enabled,
    }


def _serialize_admin_settings(s):
    data = _serialize_public_settings(s)
    # Administrative & Invoicing & Email specifics
    data.update({
        "tax_enabled": s.tax_enabled,
        "gst_number": s.gst_number,
        "business_legal_name": s.business_legal_name,
        "business_address": s.business_address,
        "invoice_prefix": s.invoice_prefix,
        "invoice_footer_text": s.invoice_footer_text,
        "default_tax_rate": str(s.default_tax_rate),
        "sender_name": s.sender_name,
        "sender_email": s.sender_email,
        "support_email_recipient": s.support_email_recipient,
        "student_welcome_email": s.student_welcome_email,
        "course_completion_email": s.course_completion_email,
        "payment_receipt_email": s.payment_receipt_email,
        "marketing_emails_enabled": s.marketing_emails_enabled,
        "updated_at": s.updated_at.isoformat() if s.updated_at else None,
    })
    return data


@require_GET
def public_settings(request):
    s = PlatformSetting.get_settings()
    return JsonResponse({"settings": _serialize_public_settings(s)})


@require_GET
@super_admin
def admin_settings_get(request):
    s = PlatformSetting.get_settings()
    audit_logs = [
        {
            "id": log.id,
            "section": log.section,
            "actor": log.actor.email if log.actor else "System",
            "changes": log.changes,
            "created_at": log.created_at.isoformat(),
        }
        for log in SettingsAuditLog.objects.select_related("actor")[:20]
    ]
    return JsonResponse({
        "settings": _serialize_admin_settings(s),
        "audit_logs": audit_logs,
    })


@require_http_methods(["PATCH"])
@super_admin
def admin_settings_patch(request, section):
    s = PlatformSetting.get_settings()
    data = json_body(request)
    if data is None:
        return error("Invalid JSON payload.")

    changes = {}

    if section == "profile":
        fields = [
            "institute_name", "website_name", "logo_url", "dark_logo_url", "favicon_url",
            "primary_email", "support_email", "contact_phone", "alternate_phone",
            "address", "city", "state", "country", "postal_code",
            "timezone", "default_language", "website_description",
        ]
        for field in fields:
            if field in data:
                val = str(data[field]).strip()
                old_val = getattr(s, field)
                if old_val != val:
                    changes[field] = {"from": old_val, "to": val}
                    setattr(s, field, val)

    elif section == "branding":
        fields = [
            "primary_brand_color", "secondary_brand_color", "logo_url", "dark_logo_url",
            "favicon_url", "footer_text", "copyright_text", "default_seo_title",
            "default_seo_description", "og_image_url",
        ]
        for field in fields:
            if field in data:
                val = str(data[field]).strip()
                old_val = getattr(s, field)
                if old_val != val:
                    changes[field] = {"from": old_val, "to": val}
                    setattr(s, field, val)

    elif section == "invoicing":
        str_fields = [
            "default_currency", "currency_symbol", "gst_number",
            "business_legal_name", "business_address", "invoice_prefix", "invoice_footer_text",
        ]
        for field in str_fields:
            if field in data:
                val = str(data[field]).strip()
                old_val = getattr(s, field)
                if old_val != val:
                    changes[field] = {"from": old_val, "to": val}
                    setattr(s, field, val)

        if "tax_enabled" in data:
            val = bool(data["tax_enabled"])
            if s.tax_enabled != val:
                changes["tax_enabled"] = {"from": s.tax_enabled, "to": val}
                s.tax_enabled = val

        if "default_tax_rate" in data:
            try:
                rate = Decimal(str(data["default_tax_rate"])).quantize(Decimal("0.01"))
                if rate < 0 or rate > 100:
                    return error("Tax rate must be between 0 and 100.")
                if s.default_tax_rate != rate:
                    changes["default_tax_rate"] = {"from": str(s.default_tax_rate), "to": str(rate)}
                    s.default_tax_rate = rate
            except (InvalidOperation, TypeError):
                return error("Enter a valid tax rate percentage.")

    elif section == "email":
        str_fields = ["sender_name", "sender_email", "support_email_recipient"]
        for field in str_fields:
            if field in data:
                val = str(data[field]).strip()
                old_val = getattr(s, field)
                if old_val != val:
                    changes[field] = {"from": old_val, "to": val}
                    setattr(s, field, val)

        bool_fields = [
            "student_welcome_email", "course_completion_email",
            "payment_receipt_email", "marketing_emails_enabled",
        ]
        for field in bool_fields:
            if field in data:
                val = bool(data[field])
                old_val = getattr(s, field)
                if old_val != val:
                    changes[field] = {"from": old_val, "to": val}
                    setattr(s, field, val)

    elif section == "social":
        fields = [
            "facebook_url", "instagram_url", "linkedin_url", "youtube_url",
            "twitter_x_url", "whatsapp_number", "github_url",
        ]
        for field in fields:
            if field in data:
                val = str(data[field]).strip()
                old_val = getattr(s, field)
                if old_val != val:
                    changes[field] = {"from": old_val, "to": val}
                    setattr(s, field, val)

    elif section == "platform":
        bool_fields = [
            "maintenance_mode", "student_registration_enabled",
            "instructor_registration_enabled", "course_reviews_enabled",
            "public_catalogue_enabled",
        ]
        for field in bool_fields:
            if field in data:
                val = bool(data[field])
                old_val = getattr(s, field)
                if old_val != val:
                    changes[field] = {"from": old_val, "to": val}
                    setattr(s, field, val)

        if "maintenance_message" in data:
            val = str(data["maintenance_message"]).strip()
            if s.maintenance_message != val:
                changes["maintenance_message"] = {"from": s.maintenance_message, "to": val}
                s.maintenance_message = val
    else:
        return error(f"Invalid settings section '{section}'.", 400)

    if changes:
        s.save()
        SettingsAuditLog.objects.create(
            actor=request.user,
            section=section,
            changes=changes,
            ip_address=request.META.get("REMOTE_ADDR"),
        )

    return JsonResponse({
        "message": f"{section.capitalize()} settings updated successfully.",
        "settings": _serialize_admin_settings(s),
    })


@require_POST
@super_admin
def admin_settings_upload_asset(request):
    file = request.FILES.get("file")
    if not file:
        return error("No file uploaded.")

    if file.size > MAX_ASSET_BYTES:
        return error("Asset exceeds maximum 3MB file size limit.")

    ext = os.path.splitext(file.name)[1].lower()
    if ext not in ALLOWED_IMAGE_EXTS:
        return error(f"Invalid file extension. Allowed: {', '.join(sorted(ALLOWED_IMAGE_EXTS))}")

    if file.content_type not in ALLOWED_IMAGE_MIMES and "image" not in file.content_type:
        return error("Invalid file MIME type.")

    filename = f"branding/{timezone.now().strftime('%Y%m%d%H%M%S')}_{file.name}"
    saved_path = default_storage.save(filename, file)
    url = default_storage.url(saved_path)

    return JsonResponse({
        "message": "Asset uploaded successfully.",
        "url": url,
    }, status=201)
