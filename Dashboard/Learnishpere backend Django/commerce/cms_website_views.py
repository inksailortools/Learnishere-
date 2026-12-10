import hashlib
import json
import re
import secrets
from datetime import datetime
from xml.sax.saxutils import escape

from django.core.cache import cache
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.paginator import Paginator
from django.core.validators import validate_email
from django.db import transaction
from django.db.models import Q
from django.http import HttpResponse, JsonResponse
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from django.utils.text import slugify
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_GET, require_http_methods, require_POST

from accounts.models import User
from .cms_services import (
    CMS_CACHE_KEY_PREFIX,
    build_page_snapshot,
    create_revision,
    ensure_cms_defaults,
    invalidate_cms_cache,
    publish_website_page,
    record_editorial_review,
    require_cms_permission,
    restore_cms_revision,
    run_due_publications,
    sanitize_color,
    sanitize_nav_items,
    sanitize_sections,
    sanitize_text,
    sanitize_url,
    sync_media_usages,
)
from .models import (
    BlogPost,
    ContactEnquiry,
    ContentMedia,
    ContentPublicationState,
    ContentRevision,
    Course,
    CourseBundle,
    EditorialReview,
    NavigationMenu,
    PlatformSetting,
    ScheduledPublication,
    SettingsAuditLog,
    WebsiteAnnouncement,
    WebsitePage,
)
from .views import error, json_body


def _client_ip(request):
    return request.META.get("HTTP_X_REAL_IP") or request.META.get("REMOTE_ADDR")


def _can_preview(request):
    u = getattr(request, "user", None)
    if not u or not u.is_authenticated or not u.is_active:
        return False
    if u.is_superuser or u.role == User.Role.SUPER_ADMIN:
        return True
    return any(u.has_permission(c) for c in ("cms.view", "cms.edit", "cms.review", "cms.publish"))


def _serialize_page(page: WebsitePage, include_sections: bool = True):
    data = {
        "id": str(page.id),
        "title": page.title,
        "slug": page.slug,
        "page_type": page.page_type,
        "excerpt": page.excerpt,
        "featured_image_url": page.featured_image_url,
        "status": page.status,
        "scheduled_for": page.scheduled_for.isoformat() if page.scheduled_for else None,
        "published_at": page.published_at.isoformat() if page.published_at else None,
        "seo_title": page.seo_title,
        "seo_description": page.seo_description,
        "canonical_url": page.canonical_url,
        "og_title": page.og_title,
        "og_description": page.og_description,
        "og_image_url": page.og_image_url,
        "robots_index": page.robots_index,
        "robots_follow": page.robots_follow,
        "author_name": page.author.full_name if page.author else "",
        "updated_by_name": page.updated_by.full_name if page.updated_by else "",
        "has_unpublished_changes": (page.draft_sections or []) != (page.published_sections or []),
        "created_at": page.created_at.isoformat(),
        "updated_at": page.updated_at.isoformat(),
    }
    if include_sections:
        data["draft_sections"] = page.draft_sections or []
        data["published_sections"] = page.published_sections or []
    return data


def _serialize_menu(menu: NavigationMenu):
    return {
        "id": menu.id,
        "name": menu.name,
        "slug": menu.slug,
        "location": menu.location,
        "draft_items": menu.draft_items or [],
        "published_items": menu.published_items or [],
        "is_active": menu.is_active,
        "has_unpublished_changes": (menu.draft_items or []) != (menu.published_items or []),
        "published_at": menu.published_at.isoformat() if menu.published_at else None,
        "updated_at": menu.updated_at.isoformat(),
    }


def _serialize_announcement(ann: WebsiteAnnouncement):
    return {
        "id": ann.id,
        "text": ann.text,
        "cta_label": ann.cta_label,
        "cta_url": ann.cta_url,
        "display_type": ann.display_type,
        "priority": ann.priority,
        "bg_color": ann.bg_color,
        "text_color": ann.text_color,
        "is_dismissible": ann.is_dismissible,
        "is_active": ann.is_active,
        "status": ann.status,
        "start_at": ann.start_at.isoformat() if ann.start_at else None,
        "end_at": ann.end_at.isoformat() if ann.end_at else None,
        "created_at": ann.created_at.isoformat(),
        "updated_at": ann.updated_at.isoformat(),
    }


def _serialize_revision(rev: ContentRevision):
    return {
        "id": str(rev.id),
        "entity_type": rev.entity_type,
        "entity_id": rev.entity_id,
        "revision_number": rev.revision_number,
        "publication_state": rev.publication_state,
        "change_summary": rev.change_summary,
        "changed_by": rev.changed_by.full_name if rev.changed_by else "System",
        "snapshot": rev.snapshot,
        "created_at": rev.created_at.isoformat(),
    }


# ==============================================================================
# PUBLIC WEBSITE CMS ENDPOINTS (SAFE, CACHED, PUBLISHED-ONLY)
# ==============================================================================


@require_GET
def public_website_config(request):
    ensure_cms_defaults()
    cache_key = f"{CMS_CACHE_KEY_PREFIX}website_config"
    cached = cache.get(cache_key)
    if cached:
        return JsonResponse(cached)

    s = PlatformSetting.get_settings()
    payload = {
        "website_name": s.website_name,
        "institute_name": s.institute_name,
        "website_description": s.website_description,
        "logo_url": s.logo_url,
        "dark_logo_url": s.dark_logo_url,
        "favicon_url": s.favicon_url,
        "primary_brand_color": s.primary_brand_color,
        "secondary_brand_color": s.secondary_brand_color,
        "footer_text": s.footer_text,
        "copyright_text": s.copyright_text,
        "footer_columns": s.footer_columns or [],
        "footer_newsletter_enabled": s.footer_newsletter_enabled,
        "footer_newsletter_title": s.footer_newsletter_title,
        "footer_newsletter_copy": s.footer_newsletter_copy,
        "legal_links": s.legal_links or [],
        "default_seo_title": s.default_seo_title,
        "default_seo_description": s.default_seo_description,
        "og_image_url": s.og_image_url,
        "canonical_domain": s.canonical_domain,
        "ga4_measurement_id": s.ga4_measurement_id,
        "gtm_container_id": s.gtm_container_id,
        "meta_pixel_id": s.meta_pixel_id,
        "google_site_verification": s.google_site_verification,
        "bing_site_verification": s.bing_site_verification,
        "maintenance_mode": s.maintenance_mode,
        "maintenance_message": s.maintenance_message,
        "social": {
            "facebook_url": s.facebook_url,
            "instagram_url": s.instagram_url,
            "linkedin_url": s.linkedin_url,
            "youtube_url": s.youtube_url,
            "twitter_x_url": s.twitter_x_url,
            "github_url": s.github_url,
            "whatsapp_number": s.whatsapp_number,
        },
        "contact": {
            "primary_email": s.primary_email,
            "support_email": s.support_email,
            "contact_phone": s.contact_phone,
            "address": s.address,
            "city": s.city,
            "country": s.country,
        },
    }
    cache.set(cache_key, payload, 120)
    return JsonResponse(payload)


@require_GET
def public_website_homepage(request):
    ensure_cms_defaults()
    run_due_publications()
    preview = request.GET.get("preview") == "1"
    if preview and not _can_preview(request):
        return error("Unauthorized preview request.", 403)

    if not preview:
        cache_key = f"{CMS_CACHE_KEY_PREFIX}homepage"
        cached = cache.get(cache_key)
        if cached:
            return JsonResponse(cached)

    hp = WebsitePage.objects.filter(page_type=WebsitePage.PageType.HOMEPAGE).first()
    if not hp:
        return JsonResponse({"sections": [], "seo": {}})

    sections = hp.draft_sections if preview else (hp.published_sections or [])
    featured_posts = list(
        BlogPost.objects.filter(status=ContentPublicationState.PUBLISHED)
        .select_related("category", "author")
        .order_by("-is_featured", "-published_at")[:3]
    )
    payload = {
        "id": str(hp.id),
        "title": hp.title,
        "preview": preview,
        "sections": [s for s in sections if s.get("enabled", True)],
        "seo": {
            "title": hp.seo_title,
            "description": hp.seo_description,
            "canonical_url": hp.canonical_url,
            "og_title": hp.og_title,
            "og_description": hp.og_description,
            "og_image_url": hp.og_image_url,
        },
        "featured_articles": [
            {
                "id": str(p.id),
                "title": p.title,
                "slug": p.slug,
                "excerpt": p.excerpt,
                "cover_image_url": p.cover_image_url,
                "reading_time_minutes": p.reading_time_minutes,
                "published_at": p.published_at.isoformat() if p.published_at else None,
                "category": p.category.name if p.category else "Guide",
                "author_name": p.author.full_name if p.author else "LearnIsphere Editorial",
            }
            for p in featured_posts
        ],
        "published_at": hp.published_at.isoformat() if hp.published_at else None,
    }
    if not preview:
        cache.set(f"{CMS_CACHE_KEY_PREFIX}homepage", payload, 120)
    return JsonResponse(payload)


@require_GET
def public_website_menus(request):
    ensure_cms_defaults()
    cache_key = f"{CMS_CACHE_KEY_PREFIX}menus"
    cached = cache.get(cache_key)
    if cached:
        return JsonResponse(cached)

    menus = NavigationMenu.objects.filter(is_active=True)
    by_location = {}
    all_menus = []
    for m in menus:
        items = [it for it in (m.published_items or []) if it.get("visible", True)]
        if m.location not in by_location:
            by_location[m.location] = items
        all_menus.append({"slug": m.slug, "name": m.name, "location": m.location, "items": items})

    payload = {"menus": by_location, "all": all_menus}
    cache.set(cache_key, payload, 120)
    return JsonResponse(payload)


@require_GET
def public_website_announcements(request):
    ensure_cms_defaults()
    run_due_publications()
    now = timezone.now()
    anns = WebsiteAnnouncement.objects.filter(
        is_active=True,
        status=ContentPublicationState.PUBLISHED,
    ).filter(
        Q(start_at__isnull=True) | Q(start_at__lte=now)
    ).filter(
        Q(end_at__isnull=True) | Q(end_at__gte=now)
    ).order_by("-priority", "-created_at")
    return JsonResponse({
        "announcements": [_serialize_announcement(a) for a in anns],
    })


@require_GET
def public_website_page_detail(request, slug):
    ensure_cms_defaults()
    preview = request.GET.get("preview") == "1"
    if preview and not _can_preview(request):
        return error("Unauthorized preview request.", 403)

    qs = WebsitePage.objects.filter(slug=slug)
    if not preview:
        qs = qs.filter(status=ContentPublicationState.PUBLISHED)
    page = qs.first()
    if not page:
        return error("Page not found.", 404)

    sections = page.draft_sections if preview else (page.published_sections or [])
    return JsonResponse({
        "page": {
            "id": str(page.id),
            "title": page.title,
            "slug": page.slug,
            "page_type": page.page_type,
            "excerpt": page.excerpt,
            "featured_image_url": page.featured_image_url,
            "sections": [s for s in sections if s.get("enabled", True)],
            "seo": {
                "title": page.seo_title or page.title,
                "description": page.seo_description or page.excerpt,
                "canonical_url": page.canonical_url,
                "og_title": page.og_title or page.seo_title or page.title,
                "og_description": page.og_description or page.seo_description or page.excerpt,
                "og_image_url": page.og_image_url or page.featured_image_url,
                "robots_index": page.robots_index,
                "robots_follow": page.robots_follow,
            },
            "published_at": page.published_at.isoformat() if page.published_at else None,
            "preview": preview,
        }
    })


@require_GET
def public_sitemap_xml(request):
    ensure_cms_defaults()
    ps = PlatformSetting.get_settings()
    base = (ps.canonical_domain or f"{request.scheme}://{request.get_host()}").rstrip("/")

    urls = [
        (f"{base}/", timezone.now().date().isoformat(), "daily", "1.0"),
        (f"{base}/courses", timezone.now().date().isoformat(), "daily", "0.9"),
        (f"{base}/bundles", timezone.now().date().isoformat(), "weekly", "0.8"),
        (f"{base}/resources", timezone.now().date().isoformat(), "daily", "0.9"),
    ]
    for p in WebsitePage.objects.filter(status=ContentPublicationState.PUBLISHED, robots_index=True).exclude(page_type=WebsitePage.PageType.HOMEPAGE):
        lastmod = (p.updated_at or timezone.now()).date().isoformat()
        urls.append((f"{base}/{p.slug}", lastmod, "weekly", "0.7"))
    for c in Course.objects.filter(published=True):
        lastmod = (c.updated_at or timezone.now()).date().isoformat()
        urls.append((f"{base}/course/{c.slug}", lastmod, "weekly", "0.8"))
    for b in CourseBundle.objects.filter(status=CourseBundle.Status.PUBLISHED):
        lastmod = (b.updated_at or timezone.now()).date().isoformat()
        urls.append((f"{base}/bundle/{b.slug}", lastmod, "weekly", "0.8"))
    for post in BlogPost.objects.filter(status=ContentPublicationState.PUBLISHED, robots_index=True):
        lastmod = (post.updated_at or post.published_at or timezone.now()).date().isoformat()
        urls.append((f"{base}/resources/{post.slug}", lastmod, "weekly", "0.8"))

    seen = set()
    entries = []
    for loc, lastmod, changefreq, priority in urls:
        if loc in seen:
            continue
        seen.add(loc)
        entries.append(
            f"  <url>\n"
            f"    <loc>{escape(loc)}</loc>\n"
            f"    <lastmod>{escape(lastmod)}</lastmod>\n"
            f"    <changefreq>{changefreq}</changefreq>\n"
            f"    <priority>{priority}</priority>\n"
            f"  </url>"
        )

    xml = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        + "\n".join(entries)
        + "\n</urlset>\n"
    )
    return HttpResponse(xml, content_type="application/xml; charset=utf-8")


@require_GET
def public_robots_txt(request):
    ps = PlatformSetting.get_settings()
    base = (ps.canonical_domain or f"{request.scheme}://{request.get_host()}").rstrip("/")
    lines = [
        line for line in (ps.robots_txt_content or "").splitlines()
        if not line.strip().lower().startswith("allow: /admin")
        and not line.strip().lower().startswith("allow: /dashboard")
    ]
    body = "\n".join(lines).strip()
    if "Disallow: /admin/" not in body:
        body += "\nDisallow: /admin/\nDisallow: /dashboard/"
    if "Sitemap:" not in body:
        body += f"\nSitemap: {base}/api/public/sitemap.xml\n"
    return HttpResponse(body, content_type="text/plain; charset=utf-8")


# ==============================================================================
# ADMIN WEBSITE CMS OVERVIEW, SETTINGS, HOMEPAGE BUILDER & PUBLISHING
# ==============================================================================


@require_GET
@require_cms_permission("cms.view", "cms.settings", "cms.edit")
def admin_website_overview(request):
    ensure_cms_defaults()
    run_due_publications()
    ps = PlatformSetting.get_settings()
    hp = WebsitePage.objects.filter(page_type=WebsitePage.PageType.HOMEPAGE).first()
    hp_sections = hp.draft_sections if hp else []
    configured_integrations = sum(
        1 for val in (ps.ga4_measurement_id, ps.gtm_container_id, ps.meta_pixel_id, ps.google_site_verification, ps.custom_head_scripts)
        if val and str(val).strip()
    )
    recent_revs = ContentRevision.objects.filter(
        entity_type__in=["homepage", "page", "navigation", "website_settings"]
    ).select_related("changed_by")[:8]

    return JsonResponse({
        "metrics": {
            "published_pages": WebsitePage.objects.filter(status=ContentPublicationState.PUBLISHED).count(),
            "draft_pages": WebsitePage.objects.filter(status=ContentPublicationState.DRAFT).count(),
            "homepage_sections": len(hp_sections),
            "homepage_enabled_sections": sum(1 for s in hp_sections if s.get("enabled", True)),
            "active_menus": NavigationMenu.objects.filter(is_active=True).count(),
            "active_announcements": WebsiteAnnouncement.objects.filter(is_active=True, status=ContentPublicationState.PUBLISHED).count(),
            "published_articles": BlogPost.objects.filter(status=ContentPublicationState.PUBLISHED).count(),
            "configured_integrations": configured_integrations,
            "media_assets": ContentMedia.objects.count(),
            "last_published_at": ps.website_last_published_at.isoformat() if ps.website_last_published_at else None,
        },
        "recent_revisions": [_serialize_revision(r) for r in recent_revs],
    })


@require_http_methods(["GET", "PATCH"])
@require_cms_permission("cms.view", "cms.settings", "cms.integrations", "cms.seo")
def admin_website_settings(request):
    ensure_cms_defaults()
    s = PlatformSetting.get_settings()

    if request.method == "GET":
        is_super = request.user.is_superuser or request.user.role == User.Role.SUPER_ADMIN or request.user.has_permission("cms.integrations")
        return JsonResponse({
            "settings": {
                "website_name": s.website_name,
                "website_description": s.website_description,
                "logo_url": s.logo_url,
                "dark_logo_url": s.dark_logo_url,
                "favicon_url": s.favicon_url,
                "primary_brand_color": s.primary_brand_color,
                "secondary_brand_color": s.secondary_brand_color,
                "footer_text": s.footer_text,
                "copyright_text": s.copyright_text,
                "footer_columns": s.footer_columns or [],
                "footer_newsletter_enabled": s.footer_newsletter_enabled,
                "footer_newsletter_title": s.footer_newsletter_title,
                "footer_newsletter_copy": s.footer_newsletter_copy,
                "legal_links": s.legal_links or [],
                "default_seo_title": s.default_seo_title,
                "default_seo_description": s.default_seo_description,
                "og_image_url": s.og_image_url,
                "canonical_domain": s.canonical_domain,
                "robots_txt_content": s.robots_txt_content,
                "ga4_measurement_id": s.ga4_measurement_id,
                "gtm_container_id": s.gtm_container_id,
                "meta_pixel_id": s.meta_pixel_id,
                "google_site_verification": s.google_site_verification,
                "bing_site_verification": s.bing_site_verification,
                "custom_head_scripts": s.custom_head_scripts if is_super else "",
                "custom_body_start_scripts": s.custom_body_start_scripts if is_super else "",
                "custom_body_end_scripts": s.custom_body_end_scripts if is_super else "",
                "auto_publish_on_approval": s.auto_publish_on_approval,
                "website_last_published_at": s.website_last_published_at.isoformat() if s.website_last_published_at else None,
            }
        })

    if not (request.user.is_superuser or request.user.role == User.Role.SUPER_ADMIN or request.user.has_permission("cms.settings") or request.user.has_permission("cms.seo") or request.user.has_permission("cms.integrations")):
        return error("You do not have permission to modify website settings.", 403)

    body = json_body(request)
    if body is None:
        return error("Invalid JSON payload.")

    script_fields = {"custom_head_scripts", "custom_body_start_scripts", "custom_body_end_scripts"}
    if any(k in body for k in script_fields):
        if not (request.user.is_superuser or request.user.role == User.Role.SUPER_ADMIN):
            return error("Only Super Admin can modify custom script injections.", 403)

    changes = {}
    text_fields = {
        "website_name": 150,
        "website_description": 1000,
        "footer_text": 1000,
        "copyright_text": 200,
        "footer_newsletter_title": 150,
        "footer_newsletter_copy": 500,
        "default_seo_title": 200,
        "default_seo_description": 1000,
        "ga4_measurement_id": 40,
        "gtm_container_id": 40,
        "meta_pixel_id": 40,
        "google_site_verification": 120,
        "bing_site_verification": 120,
    }
    for f, max_len in text_fields.items():
        if f in body:
            val = sanitize_text(body[f], max_len)
            setattr(s, f, val)
            changes[f] = val

    url_fields = {"logo_url", "dark_logo_url", "favicon_url", "og_image_url", "canonical_domain"}
    for f in url_fields:
        if f in body:
            val = sanitize_url(str(body[f]), allow_relative=(f != "canonical_domain"))
            if body[f] and not val:
                return error(f"Invalid URL for {f}.")
            setattr(s, f, val)
            changes[f] = val

    for cf in ("primary_brand_color", "secondary_brand_color"):
        if cf in body:
            val = sanitize_color(str(body[cf]), getattr(s, cf))
            setattr(s, cf, val)
            changes[cf] = val

    for bf in ("footer_newsletter_enabled", "auto_publish_on_approval"):
        if bf in body:
            val = bool(body[bf])
            setattr(s, bf, val)
            changes[bf] = val

    if "robots_txt_content" in body:
        raw_robots = str(body["robots_txt_content"])[:4000]
        if "Allow: /admin" in raw_robots or "Allow: /dashboard" in raw_robots:
            return error("Unsafe robots.txt rule: cannot expose /admin or /dashboard.")
        s.robots_txt_content = raw_robots
        changes["robots_txt_content"] = "updated"

    if "footer_columns" in body and isinstance(body["footer_columns"], list):
        cols = []
        for col in body["footer_columns"][:6]:
            if isinstance(col, dict):
                cols.append({
                    "title": sanitize_text(col.get("title", ""), 60),
                    "links": [
                        {"label": sanitize_text(lk.get("label", ""), 60), "url": sanitize_url(lk.get("url", "")) or "/"}
                        for lk in (col.get("links") or [])[:12]
                        if isinstance(lk, dict) and sanitize_text(lk.get("label", ""), 60)
                    ],
                })
        s.footer_columns = cols
        changes["footer_columns"] = len(cols)

    if "legal_links" in body and isinstance(body["legal_links"], list):
        s.legal_links = [
            {"label": sanitize_text(lk.get("label", ""), 60), "url": sanitize_url(lk.get("url", "")) or "/"}
            for lk in body["legal_links"][:10]
            if isinstance(lk, dict) and sanitize_text(lk.get("label", ""), 60)
        ]
        changes["legal_links"] = len(s.legal_links)

    for sf in script_fields:
        if sf in body:
            setattr(s, sf, str(body[sf])[:12000])
            changes[sf] = "updated"

    s.save()
    SettingsAuditLog.objects.create(
        actor=request.user,
        section="website_settings",
        changes=changes,
        ip_address=_client_ip(request),
    )
    invalidate_cms_cache()
    return JsonResponse({"detail": "Website settings updated.", "changes": changes})


@require_http_methods(["GET", "PATCH"])
@require_cms_permission("cms.view", "cms.edit")
def admin_website_homepage(request):
    ensure_cms_defaults()
    hp = WebsitePage.objects.filter(page_type=WebsitePage.PageType.HOMEPAGE).first()

    if request.method == "GET":
        revs = ContentRevision.objects.filter(entity_type="homepage", entity_id=str(hp.id))[:20]
        return JsonResponse({
            "homepage": _serialize_page(hp),
            "revisions": [_serialize_revision(r) for r in revs],
        })

    if not (request.user.is_superuser or request.user.role == User.Role.SUPER_ADMIN or request.user.has_permission("cms.edit")):
        return error("Permission denied to edit homepage.", 403)

    body = json_body(request)
    if body is None:
        return error("Invalid JSON payload.")

    if "sections" in body:
        hp.draft_sections = sanitize_sections(body["sections"])
    if "title" in body:
        hp.title = sanitize_text(body["title"], 200) or hp.title
    for f in ("seo_title", "seo_description", "canonical_url", "og_title", "og_description", "og_image_url"):
        if f in body:
            val = sanitize_url(body[f]) if ("url" in f or "image" in f) else sanitize_text(body[f], 500)
            setattr(hp, f, val)
    hp.updated_by = request.user
    hp.save()
    sync_media_usages("homepage", str(hp.id), hp.title, [hp.draft_sections, hp.published_sections])
    return JsonResponse({"homepage": _serialize_page(hp), "detail": "Homepage draft saved."})


@require_POST
@require_cms_permission("cms.publish")
def admin_website_publish(request):
    ensure_cms_defaults()
    body = json_body(request) or {}
    summary = sanitize_text(body.get("summary", "Published homepage changes"), 255)
    hp = WebsitePage.objects.filter(page_type=WebsitePage.PageType.HOMEPAGE).first()
    if not hp:
        return error("Homepage record not found.", 404)
    rev = publish_website_page(hp, actor=request.user, summary=summary)
    return JsonResponse({
        "detail": "Homepage published to live website.",
        "homepage": _serialize_page(hp),
        "revision": _serialize_revision(rev),
    })


# ==============================================================================
# ADMIN WEBSITE PAGES CRUD & PUBLISHING WORKFLOW
# ==============================================================================


@require_http_methods(["GET", "POST"])
@require_cms_permission("cms.view", "cms.edit")
def admin_pages_list(request):
    ensure_cms_defaults()
    if request.method == "GET":
        q = (request.GET.get("q") or "").strip()
        status_filter = (request.GET.get("status") or "").strip()
        qs = WebsitePage.objects.select_related("author", "updated_by").all()
        if q:
            qs = qs.filter(Q(title__icontains=q) | Q(slug__icontains=q))
        if status_filter:
            qs = qs.filter(status=status_filter)
        return JsonResponse({"results": [_serialize_page(p, include_sections=False) for p in qs]})

    if not (request.user.is_superuser or request.user.role == User.Role.SUPER_ADMIN or request.user.has_permission("cms.edit")):
        return error("Permission denied to create pages.", 403)

    body = json_body(request)
    if body is None:
        return error("Invalid JSON payload.")
    title = sanitize_text(body.get("title", ""), 200)
    if not title:
        return error("Page title is required.")
    raw_slug = sanitize_text(body.get("slug", "") or slugify(title), 160)
    slug = slugify(raw_slug)
    if not slug:
        return error("Valid URL slug is required.")
    if WebsitePage.objects.filter(slug=slug).exists():
        return error("A page with this slug already exists.", 409)

    ptype = body.get("page_type", WebsitePage.PageType.STANDARD)
    if ptype not in {WebsitePage.PageType.STANDARD, WebsitePage.PageType.LANDING, WebsitePage.PageType.LEGAL}:
        ptype = WebsitePage.PageType.STANDARD

    sections = sanitize_sections(body.get("sections", []))
    page = WebsitePage.objects.create(
        title=title,
        slug=slug,
        page_type=ptype,
        excerpt=sanitize_text(body.get("excerpt", ""), 600),
        featured_image_url=sanitize_url(body.get("featured_image_url", "")),
        draft_sections=sections,
        status=ContentPublicationState.DRAFT,
        seo_title=sanitize_text(body.get("seo_title", ""), 200),
        seo_description=sanitize_text(body.get("seo_description", ""), 500),
        canonical_url=sanitize_url(body.get("canonical_url", "")),
        robots_index=bool(body.get("robots_index", True)),
        robots_follow=bool(body.get("robots_follow", True)),
        author=request.user,
        updated_by=request.user,
    )
    create_revision("page", str(page.id), build_page_snapshot(page), "draft", request.user, "Created page draft")
    return JsonResponse({"page": _serialize_page(page)}, status=201)


@require_http_methods(["GET", "PATCH", "DELETE"])
@require_cms_permission("cms.view", "cms.edit")
def admin_page_detail(request, page_id):
    page = WebsitePage.objects.filter(id=page_id).select_related("author", "updated_by").first()
    if not page:
        return error("Page not found.", 404)

    if request.method == "GET":
        revs = ContentRevision.objects.filter(
            entity_type="homepage" if page.page_type == WebsitePage.PageType.HOMEPAGE else "page",
            entity_id=str(page.id),
        )[:25]
        reviews = EditorialReview.objects.filter(
            entity_type="homepage" if page.page_type == WebsitePage.PageType.HOMEPAGE else "page",
            entity_id=str(page.id),
        ).select_related("reviewer")[:25]
        return JsonResponse({
            "page": _serialize_page(page),
            "revisions": [_serialize_revision(r) for r in revs],
            "reviews": [
                {
                    "id": rv.id,
                    "action": rv.action,
                    "comment": rv.comment,
                    "reviewer": rv.reviewer.full_name if rv.reviewer else "System",
                    "created_at": rv.created_at.isoformat(),
                }
                for rv in reviews
            ],
        })

    if request.method == "DELETE":
        if not (request.user.is_superuser or request.user.role == User.Role.SUPER_ADMIN or request.user.has_permission("cms.publish")):
            return error("Permission denied to delete pages.", 403)
        if page.page_type == WebsitePage.PageType.HOMEPAGE:
            return error("The primary homepage cannot be deleted.", 400)
        page.delete()
        invalidate_cms_cache()
        return JsonResponse({"detail": "Page deleted."})

    if not (request.user.is_superuser or request.user.role == User.Role.SUPER_ADMIN or request.user.has_permission("cms.edit")):
        return error("Permission denied to update pages.", 403)

    body = json_body(request)
    if body is None:
        return error("Invalid JSON payload.")

    if "title" in body:
        page.title = sanitize_text(body["title"], 200) or page.title
    if "slug" in body and page.page_type != WebsitePage.PageType.HOMEPAGE:
        new_slug = slugify(sanitize_text(body["slug"], 160))
        if new_slug and new_slug != page.slug:
            if WebsitePage.objects.filter(slug=new_slug).exclude(id=page.id).exists():
                return error("Slug already in use.", 409)
            page.slug = new_slug
    if "excerpt" in body:
        page.excerpt = sanitize_text(body["excerpt"], 600)
    if "featured_image_url" in body:
        page.featured_image_url = sanitize_url(body["featured_image_url"])
    if "sections" in body:
        page.draft_sections = sanitize_sections(body["sections"])
    for f in ("seo_title", "seo_description", "canonical_url", "og_title", "og_description", "og_image_url"):
        if f in body:
            val = sanitize_url(body[f]) if ("url" in f or "image" in f) else sanitize_text(body[f], 500)
            setattr(page, f, val)
    if "robots_index" in body:
        page.robots_index = bool(body["robots_index"])
    if "robots_follow" in body:
        page.robots_follow = bool(body["robots_follow"])

    page.updated_by = request.user
    page.save()
    sync_media_usages("page", str(page.id), page.title, [page.draft_sections, page.featured_image_url])
    return JsonResponse({"page": _serialize_page(page), "detail": "Page draft saved."})


@require_POST
@require_cms_permission("cms.edit")
def admin_page_submit_review(request, page_id):
    page = WebsitePage.objects.filter(id=page_id).first()
    if not page:
        return error("Page not found.", 404)
    body = json_body(request) or {}
    page.status = ContentPublicationState.IN_REVIEW
    page.updated_by = request.user
    page.save(update_fields=["status", "updated_by", "updated_at"])
    record_editorial_review("page", str(page.id), request.user, EditorialReview.Action.SUBMITTED, body.get("comment", ""))
    return JsonResponse({"page": _serialize_page(page), "detail": "Submitted for editorial review."})


@require_POST
@require_cms_permission("cms.publish")
def admin_page_publish(request, page_id):
    page = WebsitePage.objects.filter(id=page_id).first()
    if not page:
        return error("Page not found.", 404)
    body = json_body(request) or {}
    rev = publish_website_page(page, actor=request.user, summary=body.get("summary", "Published page"))
    return JsonResponse({"page": _serialize_page(page), "revision": _serialize_revision(rev)})


@require_POST
@require_cms_permission("cms.publish")
def admin_page_schedule(request, page_id):
    page = WebsitePage.objects.filter(id=page_id).first()
    if not page:
        return error("Page not found.", 404)
    body = json_body(request) or {}
    dt = parse_datetime(str(body.get("scheduled_for", "")))
    if not dt:
        return error("Provide a valid ISO scheduled_for datetime.")
    if timezone.is_naive(dt):
        dt = timezone.make_aware(dt)
    page.status = ContentPublicationState.SCHEDULED
    page.scheduled_for = dt
    page.save(update_fields=["status", "scheduled_for", "updated_at"])
    job = ScheduledPublication.objects.create(
        entity_type="homepage" if page.page_type == WebsitePage.PageType.HOMEPAGE else "page",
        entity_id=str(page.id),
        entity_title=page.title,
        scheduled_for=dt,
        created_by=request.user,
    )
    return JsonResponse({"page": _serialize_page(page), "scheduled_job_id": str(job.id)})


# ==============================================================================
# NAVIGATION MENUS & ANNOUNCEMENTS
# ==============================================================================


@require_http_methods(["GET", "POST"])
@require_cms_permission("cms.view", "cms.settings")
def admin_menus_list(request):
    ensure_cms_defaults()
    if request.method == "GET":
        return JsonResponse({"results": [_serialize_menu(m) for m in NavigationMenu.objects.all()]})

    if not (request.user.is_superuser or request.user.role == User.Role.SUPER_ADMIN or request.user.has_permission("cms.settings")):
        return error("Permission denied.", 403)
    body = json_body(request) or {}
    name = sanitize_text(body.get("name", ""), 120)
    if not name:
        return error("Menu name is required.")
    slug = slugify(body.get("slug") or name)
    if NavigationMenu.objects.filter(slug=slug).exists():
        return error("Menu slug already exists.", 409)
    location = body.get("location", NavigationMenu.Location.CUSTOM)
    if location not in {NavigationMenu.Location.HEADER, NavigationMenu.Location.FOOTER, NavigationMenu.Location.CUSTOM}:
        location = NavigationMenu.Location.CUSTOM
    items = sanitize_nav_items(body.get("items", []))
    menu = NavigationMenu.objects.create(
        name=name,
        slug=slug,
        location=location,
        draft_items=items,
        published_items=items if body.get("publish") else [],
        published_at=timezone.now() if body.get("publish") else None,
        updated_by=request.user,
    )
    invalidate_cms_cache()
    return JsonResponse({"menu": _serialize_menu(menu)}, status=201)


@require_http_methods(["PATCH", "DELETE"])
@require_cms_permission("cms.settings")
def admin_menu_detail(request, menu_id):
    menu = NavigationMenu.objects.filter(id=menu_id).first()
    if not menu:
        return error("Menu not found.", 404)
    if request.method == "DELETE":
        if menu.slug in {"header-main", "footer-main"}:
            return error("Primary header/footer menus cannot be deleted.", 400)
        menu.delete()
        invalidate_cms_cache()
        return JsonResponse({"detail": "Menu deleted."})

    body = json_body(request) or {}
    if "name" in body:
        menu.name = sanitize_text(body["name"], 120) or menu.name
    if "is_active" in body:
        menu.is_active = bool(body["is_active"])
    if "items" in body:
        menu.draft_items = sanitize_nav_items(body["items"])
    menu.updated_by = request.user
    menu.save()
    return JsonResponse({"menu": _serialize_menu(menu), "detail": "Menu draft saved."})


@require_POST
@require_cms_permission("cms.publish", "cms.settings")
def admin_menu_publish(request, menu_id):
    menu = NavigationMenu.objects.filter(id=menu_id).first()
    if not menu:
        return error("Menu not found.", 404)
    menu.published_items = list(menu.draft_items or [])
    menu.published_at = timezone.now()
    menu.updated_by = request.user
    menu.save()
    rev = create_revision(
        "navigation",
        str(menu.id),
        {"name": menu.name, "location": menu.location, "items": menu.published_items},
        "published",
        request.user,
        f"Published menu {menu.name}",
    )
    invalidate_cms_cache()
    return JsonResponse({"menu": _serialize_menu(menu), "revision": _serialize_revision(rev)})


@require_http_methods(["GET", "POST"])
@require_cms_permission("cms.view", "cms.settings")
def admin_announcements_list(request):
    ensure_cms_defaults()
    if request.method == "GET":
        anns = WebsiteAnnouncement.objects.all()
        return JsonResponse({"results": [_serialize_announcement(a) for a in anns]})

    if not (request.user.is_superuser or request.user.role == User.Role.SUPER_ADMIN or request.user.has_permission("cms.settings") or request.user.has_permission("cms.edit")):
        return error("Permission denied.", 403)
    body = json_body(request) or {}
    text = sanitize_text(body.get("text", ""), 280)
    if not text:
        return error("Announcement text is required.")

    start_at = parse_datetime(str(body["start_at"])) if body.get("start_at") else None
    end_at = parse_datetime(str(body["end_at"])) if body.get("end_at") else None
    if start_at and timezone.is_naive(start_at):
        start_at = timezone.make_aware(start_at)
    if end_at and timezone.is_naive(end_at):
        end_at = timezone.make_aware(end_at)

    ann = WebsiteAnnouncement.objects.create(
        text=text,
        cta_label=sanitize_text(body.get("cta_label", ""), 80),
        cta_url=sanitize_url(body.get("cta_url", "")),
        display_type=body.get("display_type") if body.get("display_type") in {"bar", "banner", "pill"} else "bar",
        priority=int(body.get("priority", 0) or 0),
        bg_color=sanitize_color(body.get("bg_color", ""), "#14131c"),
        text_color=sanitize_color(body.get("text_color", ""), "#ffffff"),
        is_dismissible=bool(body.get("is_dismissible", True)),
        is_active=bool(body.get("is_active", True)),
        status=body.get("status") if body.get("status") in {"draft", "published", "archived"} else "published",
        start_at=start_at,
        end_at=end_at,
        created_by=request.user,
    )
    invalidate_cms_cache()
    return JsonResponse({"announcement": _serialize_announcement(ann)}, status=201)


@require_http_methods(["PATCH", "DELETE"])
@require_cms_permission("cms.settings", "cms.edit")
def admin_announcement_detail(request, ann_id):
    ann = WebsiteAnnouncement.objects.filter(id=ann_id).first()
    if not ann:
        return error("Announcement not found.", 404)
    if request.method == "DELETE":
        ann.delete()
        invalidate_cms_cache()
        return JsonResponse({"detail": "Announcement deleted."})

    body = json_body(request) or {}
    if "text" in body:
        ann.text = sanitize_text(body["text"], 280) or ann.text
    if "cta_label" in body:
        ann.cta_label = sanitize_text(body["cta_label"], 80)
    if "cta_url" in body:
        ann.cta_url = sanitize_url(body["cta_url"])
    if "priority" in body:
        ann.priority = int(body["priority"] or 0)
    if "bg_color" in body:
        ann.bg_color = sanitize_color(body["bg_color"], ann.bg_color)
    if "text_color" in body:
        ann.text_color = sanitize_color(body["text_color"], ann.text_color)
    if "is_dismissible" in body:
        ann.is_dismissible = bool(body["is_dismissible"])
    if "is_active" in body:
        ann.is_active = bool(body["is_active"])
    if "status" in body and body["status"] in {"draft", "published", "archived"}:
        ann.status = body["status"]
    if "start_at" in body:
        dt = parse_datetime(str(body["start_at"])) if body["start_at"] else None
        ann.start_at = timezone.make_aware(dt) if (dt and timezone.is_naive(dt)) else dt
    if "end_at" in body:
        dt = parse_datetime(str(body["end_at"])) if body["end_at"] else None
        ann.end_at = timezone.make_aware(dt) if (dt and timezone.is_naive(dt)) else dt
    ann.save()
    invalidate_cms_cache()
    return JsonResponse({"announcement": _serialize_announcement(ann)})


# ==============================================================================
# SHARED REVISIONS, ROLLBACK, SCHEDULED JOBS & SEO OVERVIEW
# ==============================================================================


@require_GET
@require_cms_permission("cms.view")
def admin_website_revisions(request):
    entity_type = (request.GET.get("entity_type") or "").strip()
    entity_id = (request.GET.get("entity_id") or "").strip()
    qs = ContentRevision.objects.select_related("changed_by").all()
    if entity_type:
        qs = qs.filter(entity_type=entity_type)
    if entity_id:
        qs = qs.filter(entity_id=entity_id)
    paginator = Paginator(qs, 30)
    page_obj = paginator.get_page(request.GET.get("page") or 1)
    return JsonResponse({
        "results": [_serialize_revision(r) for r in page_obj.object_list],
        "total": paginator.count,
        "page": page_obj.number,
        "pages": paginator.num_pages,
    })


@require_POST
@require_cms_permission("cms.publish")
def admin_website_revision_restore(request, rev_id):
    rev = ContentRevision.objects.filter(id=rev_id).first()
    if not rev:
        return error("Revision not found.", 404)
    new_rev = restore_cms_revision(rev, actor=request.user)
    return JsonResponse({
        "detail": f"Restored revision #{rev.revision_number} as new revision #{new_rev.revision_number}.",
        "revision": _serialize_revision(new_rev),
    })


@require_GET
@require_cms_permission("cms.view")
def admin_scheduled_jobs(request):
    jobs = ScheduledPublication.objects.select_related("created_by").order_by("-created_at")[:50]
    return JsonResponse({
        "results": [
            {
                "id": str(j.id),
                "entity_type": j.entity_type,
                "entity_id": j.entity_id,
                "entity_title": j.entity_title,
                "scheduled_for": j.scheduled_for.isoformat(),
                "status": j.status,
                "attempts": j.attempts,
                "last_error": j.last_error,
                "executed_at": j.executed_at.isoformat() if j.executed_at else None,
                "created_by": j.created_by.full_name if j.created_by else "System",
                "created_at": j.created_at.isoformat(),
            }
            for j in jobs
        ]
    })


@require_POST
@require_cms_permission("cms.publish")
def admin_scheduled_run_due(request):
    res = run_due_publications()
    return JsonResponse({"detail": "Scheduled publisher executed.", **res})


@require_POST
@require_cms_permission("cms.publish")
def admin_scheduled_cancel(request, job_id):
    job = ScheduledPublication.objects.filter(id=job_id).first()
    if not job:
        return error("Scheduled job not found.", 404)
    if job.status != ScheduledPublication.Status.PENDING:
        return error("Only pending scheduled jobs can be cancelled.", 400)
    job.status = ScheduledPublication.Status.CANCELLED
    job.save(update_fields=["status", "updated_at"])
    return JsonResponse({"detail": "Scheduled publication cancelled."})


@require_GET
@require_cms_permission("cms.view", "cms.seo")
def admin_cms_seo_audit(request):
    ensure_cms_defaults()
    pages = WebsitePage.objects.all()
    posts = BlogPost.objects.all()
    courses = Course.objects.filter(published=True)

    page_issues = []
    for p in pages:
        missing = []
        if not (p.seo_title or "").strip():
            missing.append("seo_title")
        if not (p.seo_description or "").strip():
            missing.append("seo_description")
        page_issues.append({
            "type": "page",
            "id": str(p.id),
            "title": p.title,
            "slug": f"/{p.slug}" if p.page_type != WebsitePage.PageType.HOMEPAGE else "/",
            "status": p.status,
            "robots_index": p.robots_index,
            "seo_title": p.seo_title,
            "seo_description": p.seo_description,
            "missing": missing,
        })

    post_issues = []
    for post in posts:
        missing = []
        if not (post.seo_title or "").strip():
            missing.append("seo_title")
        if not (post.seo_description or "").strip():
            missing.append("seo_description")
        post_issues.append({
            "type": "blog_post",
            "id": str(post.id),
            "title": post.title,
            "slug": f"/resources/{post.slug}",
            "status": post.status,
            "robots_index": post.robots_index,
            "seo_title": post.seo_title,
            "seo_description": post.seo_description,
            "missing": missing,
        })

    indexed_count = (
        pages.filter(status=ContentPublicationState.PUBLISHED, robots_index=True).count()
        + posts.filter(status=ContentPublicationState.PUBLISHED, robots_index=True).count()
        + courses.count()
    )
    missing_meta_count = sum(1 for x in page_issues + post_issues if x["missing"])

    return JsonResponse({
        "summary": {
            "indexed_urls": indexed_count,
            "total_pages": pages.count(),
            "total_articles": posts.count(),
            "missing_metadata": missing_meta_count,
            "sitemap_url": "/api/public/sitemap.xml",
            "robots_url": "/api/public/robots.txt",
        },
        "items": page_issues + post_issues,
    })


@csrf_exempt
@require_POST
def public_contact_submit(request):
    try:
        payload = json_body(request)
    except Exception:
        return error("Invalid request payload.", 400)

    # Honeypot spam trap: bots filling hidden `website` field get a silent 200 without DB write
    if str(payload.get("website") or "").strip():
        return JsonResponse({
            "ok": True,
            "reference_code": "INQ-RECEIVED",
            "submitted_at": timezone.now().isoformat(),
        })

    client_ip = _client_ip(request) or "unknown"
    ip_hash = hashlib.sha256(client_ip.encode("utf-8")).hexdigest()
    rate_key = f"contact_rate:{ip_hash}"
    hits = cache.get(rate_key, 0)
    if hits >= 8:
        return error("Too many enquiries submitted recently. Please wait a few minutes before trying again.", 429)

    category = sanitize_text(str(payload.get("category") or ""), max_len=32)
    valid_categories = set(ContactEnquiry.Category.values)
    if category not in valid_categories:
        return error("Please select a valid enquiry category.", 400)

    full_name = sanitize_text(str(payload.get("full_name") or ""), max_len=140)
    email = sanitize_text(str(payload.get("email") or ""), max_len=200).lower()
    phone = sanitize_text(str(payload.get("phone") or ""), max_len=40)
    message = sanitize_text(str(payload.get("message") or ""), max_len=4000)

    area_of_interest = sanitize_text(str(payload.get("area_of_interest") or ""), max_len=140)
    preferred_course = sanitize_text(str(payload.get("preferred_course") or ""), max_len=200)
    learning_objective = sanitize_text(str(payload.get("learning_objective") or ""), max_len=200)
    support_topic = sanitize_text(str(payload.get("support_topic") or ""), max_len=140)
    account_reference = sanitize_text(str(payload.get("account_reference") or ""), max_len=140)
    organisation_name = sanitize_text(str(payload.get("organisation_name") or ""), max_len=180)
    partnership_type = sanitize_text(str(payload.get("partnership_type") or ""), max_len=140)
    subject = sanitize_text(str(payload.get("subject") or ""), max_len=200)

    privacy_acknowledged = bool(payload.get("privacy_acknowledged"))
    marketing_consent = bool(payload.get("marketing_consent"))

    field_errors = {}
    if len(full_name) < 2:
        field_errors["full_name"] = "Please enter your full name (at least 2 characters)."
    try:
        validate_email(email)
    except DjangoValidationError:
        field_errors["email"] = "Please enter a valid email address."

    if phone and not re.match(r"^[+\d\s().-]{6,30}$", phone):
        field_errors["phone"] = "Please enter a valid phone number."

    if len(message) < 10:
        field_errors["message"] = "Please share a brief message (at least 10 characters)."

    if not privacy_acknowledged:
        field_errors["privacy_acknowledged"] = "Please acknowledge our Privacy Policy to submit your enquiry."

    if category == ContactEnquiry.Category.LEARNING_GUIDANCE and not area_of_interest:
        field_errors["area_of_interest"] = "Please select an area of interest."
    elif category == ContactEnquiry.Category.LEARNER_SUPPORT and not support_topic:
        field_errors["support_topic"] = "Please select a support topic."
    elif category == ContactEnquiry.Category.BUSINESS_PARTNERSHIPS and len(organisation_name) < 2:
        field_errors["organisation_name"] = "Please enter your organisation name."
    elif category == ContactEnquiry.Category.GENERAL_ENQUIRY and len(subject) < 3:
        field_errors["subject"] = "Please enter a subject for your enquiry."

    if field_errors:
        return JsonResponse({"error": "Please review the highlighted fields.", "fields": field_errors}, status=400)

    reference_code = f"INQ-{secrets.token_hex(4).upper()}"
    while ContactEnquiry.objects.filter(reference_code=reference_code).exists():
        reference_code = f"INQ-{secrets.token_hex(4).upper()}"

    enquiry = ContactEnquiry.objects.create(
        reference_code=reference_code,
        category=category,
        full_name=full_name,
        email=email,
        phone=phone,
        area_of_interest=area_of_interest,
        preferred_course=preferred_course,
        learning_objective=learning_objective,
        support_topic=support_topic,
        account_reference=account_reference,
        organisation_name=organisation_name,
        partnership_type=partnership_type,
        subject=subject,
        message=message,
        privacy_acknowledged=True,
        marketing_consent=marketing_consent,
        ip_hash=ip_hash,
    )

    cache.set(rate_key, hits + 1, 600)

    return JsonResponse(
        {
            "ok": True,
            "reference_code": enquiry.reference_code,
            "category": enquiry.category,
            "submitted_at": enquiry.created_at.isoformat(),
        },
        status=201,
    )
