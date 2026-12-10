import hashlib
import math
import re
from functools import wraps
from urllib.parse import urlparse

from django.core.cache import cache
from django.db import transaction
from django.db.models import Max
from django.utils import timezone
from django.utils.html import strip_tags
from django.utils.text import slugify

from accounts.models import User
from .models import (
    BlogCategory,
    BlogPost,
    BlogTag,
    ContentMedia,
    ContentPublicationState,
    ContentRevision,
    EditorialReview,
    MediaUsage,
    NavigationMenu,
    PlatformSetting,
    ScheduledPublication,
    WebsiteAnnouncement,
    WebsitePage,
)
from .views import error

CMS_CACHE_KEY_PREFIX = "learnisphere:cms:v1:"
ALLOWED_URL_SCHEMES = {"http", "https", "mailto", "tel"}
ALLOWED_SECTION_TYPES = {
    "announcement_banner",
    "hero",
    "featured_courses",
    "course_categories",
    "learning_benefits",
    "why_choose_us",
    "statistics",
    "testimonials",
    "featured_instructors",
    "corporate_learning",
    "featured_articles",
    "cta",
    "newsletter",
    "custom_content",
}


def invalidate_cms_cache():
    for suffix in (
        "website_config",
        "homepage",
        "menus",
        "announcements",
        "sitemap",
        "blog_list",
    ):
        cache.delete(f"{CMS_CACHE_KEY_PREFIX}{suffix}")


def require_cms_permission(*perm_codes):
    """Enforce RBAC permissions for CMS endpoints. Super Admin always passes."""
    def decorator(view):
        @wraps(view)
        def wrapped(request, *args, **kwargs):
            user = request.user
            if not user.is_authenticated or not user.is_active:
                return error("Authentication required.", 401)
            if user.is_superuser or user.role == User.Role.SUPER_ADMIN:
                return view(request, *args, **kwargs)
            if any(user.has_permission(code) for code in perm_codes):
                return view(request, *args, **kwargs)
            return error("You do not have permission to perform this CMS action.", 403)
        return wrapped
    return decorator


def sanitize_text(value, max_len=None) -> str:
    if value is None:
        return ""
    cleaned = strip_tags(str(value)).strip()
    if max_len and len(cleaned) > max_len:
        cleaned = cleaned[:max_len]
    return cleaned


def sanitize_url(url: str, allow_relative: bool = True) -> str:
    if not isinstance(url, str):
        return ""
    raw = url.strip()
    if not raw:
        return ""
    if allow_relative and raw.startswith("/") and not raw.startswith("//"):
        return raw
    if raw.startswith("#"):
        return raw
    parsed = urlparse(raw)
    if parsed.scheme.lower() in ALLOWED_URL_SCHEMES:
        return raw
    return ""


def sanitize_color(value: str, fallback: str = "") -> str:
    if not isinstance(value, str):
        return fallback
    val = value.strip()
    if re.fullmatch(r"#[0-9a-fA-F]{3,8}", val):
        return val
    if re.fullmatch(r"rgba?\([0-9.,\s%]+\)", val):
        return val
    return fallback


def sanitize_nav_items(items, depth=0):
    if not isinstance(items, list) or depth > 3:
        return []
    result = []
    for idx, item in enumerate(items[:40]):
        if not isinstance(item, dict):
            continue
        label = sanitize_text(item.get("label", ""), 80)
        url = sanitize_url(item.get("url", ""))
        if not label:
            continue
        children = sanitize_nav_items(item.get("children", []), depth + 1)
        result.append({
            "id": sanitize_text(item.get("id") or f"nav-{depth}-{idx}", 64),
            "label": label,
            "url": url or "/",
            "icon": sanitize_text(item.get("icon", ""), 40),
            "new_tab": bool(item.get("new_tab", False)),
            "visible": bool(item.get("visible", True)),
            "children": children,
        })
    return result


def sanitize_rich_blocks(blocks) -> tuple[list, int]:
    """Validate structured JSON rich-text blocks and compute reading time in minutes."""
    if not isinstance(blocks, list):
        return [], 1
    cleaned_blocks = []
    word_count = 0

    for idx, block in enumerate(blocks[:200]):
        if not isinstance(block, dict):
            continue
        btype = str(block.get("type", "paragraph")).strip().lower()
        bid = sanitize_text(block.get("id") or f"blk-{idx}", 64)

        if btype == "heading":
            level = int(block.get("level", 2) or 2)
            level = max(1, min(level, 4))
            text = sanitize_text(block.get("text", ""), 300)
            if not text:
                continue
            word_count += len(text.split())
            cleaned_blocks.append({"id": bid, "type": "heading", "level": level, "text": text})
        elif btype == "paragraph":
            text = sanitize_text(block.get("text", ""), 8000)
            if not text:
                continue
            word_count += len(text.split())
            cleaned_blocks.append({
                "id": bid,
                "type": "paragraph",
                "text": text,
                "bold": bool(block.get("bold", False)),
                "italic": bool(block.get("italic", False)),
                "underline": bool(block.get("underline", False)),
                "link_url": sanitize_url(block.get("link_url", "")),
                "link_label": sanitize_text(block.get("link_label", ""), 120),
            })
        elif btype == "list":
            style = "ordered" if block.get("style") == "ordered" else "unordered"
            raw_items = block.get("items", [])
            items = [sanitize_text(x, 500) for x in raw_items[:50] if sanitize_text(x, 500)]
            if not items:
                continue
            word_count += sum(len(x.split()) for x in items)
            cleaned_blocks.append({"id": bid, "type": "list", "style": style, "items": items})
        elif btype == "quote":
            text = sanitize_text(block.get("text", ""), 2000)
            if not text:
                continue
            word_count += len(text.split())
            cleaned_blocks.append({
                "id": bid,
                "type": "quote",
                "text": text,
                "citation": sanitize_text(block.get("citation", ""), 160),
            })
        elif btype == "image":
            url = sanitize_url(block.get("url", ""))
            if not url:
                continue
            cleaned_blocks.append({
                "id": bid,
                "type": "image",
                "url": url,
                "media_id": sanitize_text(block.get("media_id", ""), 64),
                "alt": sanitize_text(block.get("alt", ""), 255),
                "caption": sanitize_text(block.get("caption", ""), 300),
            })
        elif btype == "table":
            headers = [sanitize_text(h, 120) for h in (block.get("headers") or [])[:12]]
            rows = []
            for row in (block.get("rows") or [])[:40]:
                if isinstance(row, list):
                    rows.append([sanitize_text(c, 300) for c in row[:12]])
            word_count += sum(len(h.split()) for h in headers) + sum(len(c.split()) for r in rows for c in r)
            cleaned_blocks.append({"id": bid, "type": "table", "headers": headers, "rows": rows})
        elif btype == "code":
            code = str(block.get("code", ""))[:15000]
            if not code.strip():
                continue
            word_count += max(5, len(code.split()) // 2)
            cleaned_blocks.append({
                "id": bid,
                "type": "code",
                "language": sanitize_text(block.get("language", "plaintext"), 32) or "plaintext",
                "code": code,
            })
        elif btype == "divider":
            cleaned_blocks.append({"id": bid, "type": "divider"})
        elif btype == "video":
            url = sanitize_url(block.get("url", ""), allow_relative=False)
            if not url:
                continue
            cleaned_blocks.append({
                "id": bid,
                "type": "video",
                "url": url,
                "caption": sanitize_text(block.get("caption", ""), 250),
            })
        elif btype == "callout":
            text = sanitize_text(block.get("text", ""), 2000)
            if not text:
                continue
            tone = block.get("tone") if block.get("tone") in {"info", "tip", "warning"} else "info"
            word_count += len(text.split())
            cleaned_blocks.append({
                "id": bid,
                "type": "callout",
                "tone": tone,
                "title": sanitize_text(block.get("title", ""), 140),
                "text": text,
            })

    reading_time = max(1, math.ceil(word_count / 200))
    return cleaned_blocks, reading_time


def sanitize_sections(sections) -> list:
    if not isinstance(sections, list):
        return []
    cleaned = []
    for idx, sec in enumerate(sections[:40]):
        if not isinstance(sec, dict):
            continue
        stype = str(sec.get("type", "custom_content")).strip().lower()
        if stype not in ALLOWED_SECTION_TYPES:
            stype = "custom_content"
        sid = sanitize_text(sec.get("id") or f"sec-{idx}-{stype}", 64)
        title = sanitize_text(sec.get("title") or stype.replace("_", " ").title(), 120)
        vis_raw = sec.get("visibility") if isinstance(sec.get("visibility"), dict) else {}
        visibility = {
            "desktop": bool(vis_raw.get("desktop", True)),
            "tablet": bool(vis_raw.get("tablet", True)),
            "mobile": bool(vis_raw.get("mobile", True)),
        }
        design_raw = sec.get("design") if isinstance(sec.get("design"), dict) else {}
        design = {
            "background_color": sanitize_color(design_raw.get("background_color", ""), ""),
            "text_color": sanitize_color(design_raw.get("text_color", ""), ""),
            "image_position": design_raw.get("image_position") if design_raw.get("image_position") in {"left", "right", "background", "top"} else "right",
            "text_alignment": design_raw.get("text_alignment") if design_raw.get("text_alignment") in {"left", "center", "right"} else "left",
            "padding": design_raw.get("padding") if design_raw.get("padding") in {"compact", "normal", "spacious"} else "normal",
            "content_width": design_raw.get("content_width") if design_raw.get("content_width") in {"narrow", "standard", "wide"} else "standard",
        }
        content_raw = sec.get("content") if isinstance(sec.get("content"), dict) else {}
        content = {}
        for k, v in content_raw.items():
            key = sanitize_text(k, 60)
            if not key:
                continue
            if isinstance(v, bool):
                content[key] = v
            elif isinstance(v, (int, float)):
                content[key] = v
            elif isinstance(v, str):
                if "url" in key or "image" in key or "video" in key or key in {"primary_cta_href", "secondary_cta_href"}:
                    content[key] = sanitize_url(v)
                else:
                    content[key] = sanitize_text(v, 4000)
            elif isinstance(v, list):
                safe_list = []
                for item in v[:24]:
                    if isinstance(item, dict):
                        safe_item = {}
                        for ik, iv in item.items():
                            ikey = sanitize_text(ik, 50)
                            if isinstance(iv, str):
                                safe_item[ikey] = sanitize_url(iv) if ("url" in ikey or "image" in ikey) else sanitize_text(iv, 1000)
                            elif isinstance(iv, (int, float, bool)):
                                safe_item[ikey] = iv
                        safe_list.append(safe_item)
                    elif isinstance(item, str):
                        safe_list.append(sanitize_text(item, 500))
                content[key] = safe_list

        cleaned.append({
            "id": sid,
            "type": stype,
            "title": title,
            "enabled": bool(sec.get("enabled", True)),
            "visibility": visibility,
            "design": design,
            "content": content,
        })
    return cleaned


def _extract_media_urls_from_value(val, urls=None):
    if urls is None:
        urls = set()
    if isinstance(val, str):
        if "/api/media/" in val:
            urls.add(val.strip())
    elif isinstance(val, dict):
        for v in val.values():
            _extract_media_urls_from_value(v, urls)
    elif isinstance(val, list):
        for v in val:
            _extract_media_urls_from_value(v, urls)
    return urls


def sync_media_usages(entity_type: str, entity_id: str, entity_label: str, payloads: list):
    """Keep MediaUsage references accurate so used assets cannot be accidentally deleted."""
    MediaUsage.objects.filter(entity_type=entity_type, entity_id=str(entity_id)).delete()
    urls = set()
    for p in payloads:
        _extract_media_urls_from_value(p, urls)
    if not urls:
        return
    media_items = ContentMedia.objects.filter(file_url__in=urls) | ContentMedia.objects.filter(webp_url__in=urls)
    for m in media_items.distinct():
        MediaUsage.objects.get_or_create(
            media=m,
            entity_type=entity_type,
            entity_id=str(entity_id),
            field_name="content",
            defaults={"entity_label": entity_label[:220]},
        )


def create_revision(entity_type: str, entity_id: str, snapshot: dict, publication_state: str, actor=None, summary: str = ""):
    last_num = (
        ContentRevision.objects.filter(entity_type=entity_type, entity_id=str(entity_id))
        .aggregate(m=Max("revision_number"))
        .get("m")
        or 0
    )
    return ContentRevision.objects.create(
        entity_type=entity_type,
        entity_id=str(entity_id),
        revision_number=last_num + 1,
        snapshot=snapshot,
        publication_state=publication_state,
        change_summary=sanitize_text(summary, 255) or f"Revision #{last_num + 1}",
        changed_by=actor if (actor and getattr(actor, "is_authenticated", False)) else None,
    )


def record_editorial_review(entity_type: str, entity_id: str, reviewer, action: str, comment: str = ""):
    return EditorialReview.objects.create(
        entity_type=entity_type,
        entity_id=str(entity_id),
        reviewer=reviewer if (reviewer and getattr(reviewer, "is_authenticated", False)) else None,
        action=action,
        comment=sanitize_text(comment, 2000),
    )


def build_page_snapshot(page: WebsitePage) -> dict:
    return {
        "title": page.title,
        "slug": page.slug,
        "page_type": page.page_type,
        "excerpt": page.excerpt,
        "featured_image_url": page.featured_image_url,
        "sections": page.published_sections or page.draft_sections,
        "seo_title": page.seo_title,
        "seo_description": page.seo_description,
        "canonical_url": page.canonical_url,
        "og_title": page.og_title,
        "og_description": page.og_description,
        "og_image_url": page.og_image_url,
        "robots_index": page.robots_index,
        "robots_follow": page.robots_follow,
    }


def build_blog_snapshot(post: BlogPost) -> dict:
    return {
        "title": post.title,
        "slug": post.slug,
        "excerpt": post.excerpt,
        "content_json": post.content_json,
        "cover_image_url": post.cover_image_url,
        "thumbnail_url": post.thumbnail_url,
        "category_id": post.category_id,
        "tag_ids": list(post.tags.values_list("id", flat=True)),
        "is_featured": post.is_featured,
        "reading_time_minutes": post.reading_time_minutes,
        "seo_title": post.seo_title,
        "seo_description": post.seo_description,
        "canonical_url": post.canonical_url,
        "og_title": post.og_title,
        "og_description": post.og_description,
        "og_image_url": post.og_image_url,
        "robots_index": post.robots_index,
        "robots_follow": post.robots_follow,
    }


@transaction.atomic
def publish_website_page(page: WebsitePage, actor=None, summary: str = "Published page") -> ContentRevision:
    now = timezone.now()
    page.published_sections = list(page.draft_sections or [])
    page.status = ContentPublicationState.PUBLISHED
    if not page.published_at:
        page.published_at = now
    page.scheduled_for = None
    if actor and getattr(actor, "is_authenticated", False):
        page.updated_by = actor
    page.save()

    rev_type = "homepage" if page.page_type == WebsitePage.PageType.HOMEPAGE else "page"
    rev = create_revision(
        entity_type=rev_type,
        entity_id=str(page.id),
        snapshot=build_page_snapshot(page),
        publication_state=ContentPublicationState.PUBLISHED,
        actor=actor,
        summary=summary,
    )
    record_editorial_review(rev_type, str(page.id), actor, EditorialReview.Action.PUBLISHED, summary)
    sync_media_usages(rev_type, str(page.id), page.title, [page.published_sections, page.featured_image_url])

    ps = PlatformSetting.get_settings()
    ps.website_last_published_at = now
    ps.save(update_fields=["website_last_published_at"])
    invalidate_cms_cache()
    return rev


@transaction.atomic
def publish_blog_post(post: BlogPost, actor=None, summary: str = "Published article") -> ContentRevision:
    now = timezone.now()
    post.status = ContentPublicationState.PUBLISHED
    if not post.published_at:
        post.published_at = now
    post.scheduled_for = None
    if actor and getattr(actor, "is_authenticated", False):
        post.updated_by = actor
    post.save()

    rev = create_revision(
        entity_type="blog_post",
        entity_id=str(post.id),
        snapshot=build_blog_snapshot(post),
        publication_state=ContentPublicationState.PUBLISHED,
        actor=actor,
        summary=summary,
    )
    record_editorial_review("blog_post", str(post.id), actor, EditorialReview.Action.PUBLISHED, summary)
    sync_media_usages("blog_post", str(post.id), post.title, [post.content_json, post.cover_image_url, post.thumbnail_url])
    invalidate_cms_cache()
    return rev


@transaction.atomic
def restore_cms_revision(revision: ContentRevision, actor=None) -> ContentRevision:
    """Restore an older revision cleanly by applying its snapshot and creating a new rollback revision."""
    snap = revision.snapshot or {}
    now = timezone.now()

    if revision.entity_type in {"homepage", "page"}:
        page = WebsitePage.objects.select_for_update().get(id=revision.entity_id)
        page.title = snap.get("title", page.title)
        page.excerpt = snap.get("excerpt", page.excerpt)
        page.featured_image_url = snap.get("featured_image_url", page.featured_image_url)
        page.draft_sections = snap.get("sections", [])
        page.published_sections = snap.get("sections", [])
        page.seo_title = snap.get("seo_title", page.seo_title)
        page.seo_description = snap.get("seo_description", page.seo_description)
        page.canonical_url = snap.get("canonical_url", page.canonical_url)
        page.og_title = snap.get("og_title", page.og_title)
        page.og_description = snap.get("og_description", page.og_description)
        page.og_image_url = snap.get("og_image_url", page.og_image_url)
        page.robots_index = bool(snap.get("robots_index", True))
        page.robots_follow = bool(snap.get("robots_follow", True))
        page.status = ContentPublicationState.PUBLISHED
        page.published_at = page.published_at or now
        if actor and getattr(actor, "is_authenticated", False):
            page.updated_by = actor
        page.save()
        new_rev = create_revision(
            entity_type=revision.entity_type,
            entity_id=str(page.id),
            snapshot=build_page_snapshot(page),
            publication_state="rollback",
            actor=actor,
            summary=f"Rolled back to revision #{revision.revision_number}",
        )
        record_editorial_review(
            revision.entity_type,
            str(page.id),
            actor,
            EditorialReview.Action.ROLLBACK,
            f"Restored revision #{revision.revision_number}",
        )
        ps = PlatformSetting.get_settings()
        ps.website_last_published_at = now
        ps.save(update_fields=["website_last_published_at"])
        invalidate_cms_cache()
        return new_rev

    if revision.entity_type == "blog_post":
        post = BlogPost.objects.select_for_update().get(id=revision.entity_id)
        post.title = snap.get("title", post.title)
        post.excerpt = snap.get("excerpt", post.excerpt)
        post.content_json = snap.get("content_json", [])
        post.cover_image_url = snap.get("cover_image_url", post.cover_image_url)
        post.thumbnail_url = snap.get("thumbnail_url", post.thumbnail_url)
        if snap.get("category_id"):
            post.category_id = snap["category_id"]
        post.is_featured = bool(snap.get("is_featured", False))
        post.reading_time_minutes = int(snap.get("reading_time_minutes", post.reading_time_minutes) or 1)
        post.seo_title = snap.get("seo_title", post.seo_title)
        post.seo_description = snap.get("seo_description", post.seo_description)
        post.canonical_url = snap.get("canonical_url", post.canonical_url)
        post.og_title = snap.get("og_title", post.og_title)
        post.og_description = snap.get("og_description", post.og_description)
        post.og_image_url = snap.get("og_image_url", post.og_image_url)
        post.robots_index = bool(snap.get("robots_index", True))
        post.robots_follow = bool(snap.get("robots_follow", True))
        post.status = ContentPublicationState.PUBLISHED
        post.published_at = post.published_at or now
        if actor and getattr(actor, "is_authenticated", False):
            post.updated_by = actor
        post.save()
        if isinstance(snap.get("tag_ids"), list):
            post.tags.set(BlogTag.objects.filter(id__in=snap["tag_ids"]))
        new_rev = create_revision(
            entity_type="blog_post",
            entity_id=str(post.id),
            snapshot=build_blog_snapshot(post),
            publication_state="rollback",
            actor=actor,
            summary=f"Rolled back to revision #{revision.revision_number}",
        )
        record_editorial_review(
            "blog_post",
            str(post.id),
            actor,
            EditorialReview.Action.ROLLBACK,
            f"Restored revision #{revision.revision_number}",
        )
        invalidate_cms_cache()
        return new_rev

    if revision.entity_type == "navigation":
        menu = NavigationMenu.objects.select_for_update().get(id=revision.entity_id)
        items = snap.get("items", [])
        menu.draft_items = items
        menu.published_items = items
        menu.published_at = now
        if actor and getattr(actor, "is_authenticated", False):
            menu.updated_by = actor
        menu.save()
        new_rev = create_revision(
            entity_type="navigation",
            entity_id=str(menu.id),
            snapshot={"name": menu.name, "location": menu.location, "items": menu.published_items},
            publication_state="rollback",
            actor=actor,
            summary=f"Rolled back navigation to revision #{revision.revision_number}",
        )
        invalidate_cms_cache()
        return new_rev

    raise ValueError(f"Unsupported revision entity type: {revision.entity_type}")


def run_due_publications() -> dict:
    """Idempotent background/cron job runner for all due ScheduledPublication entries."""
    now = timezone.now()
    due_ids = list(
        ScheduledPublication.objects.filter(
            status=ScheduledPublication.Status.PENDING,
            scheduled_for__lte=now,
        ).values_list("id", flat=True)
    )
    processed = 0
    succeeded = 0
    failed = 0

    for job_id in due_ids:
        with transaction.atomic():
            updated = ScheduledPublication.objects.filter(
                id=job_id,
                status=ScheduledPublication.Status.PENDING,
            ).update(status=ScheduledPublication.Status.PROCESSING, updated_at=now)
            if not updated:
                continue
            job = ScheduledPublication.objects.select_for_update().get(id=job_id)
            processed += 1
            job.attempts += 1
            try:
                if job.entity_type == "blog_post":
                    post = BlogPost.objects.select_for_update().get(id=job.entity_id)
                    publish_blog_post(post, actor=job.created_by, summary="Scheduled automatic publication")
                elif job.entity_type in {"page", "homepage"}:
                    page = WebsitePage.objects.select_for_update().get(id=job.entity_id)
                    publish_website_page(page, actor=job.created_by, summary="Scheduled automatic publication")
                elif job.entity_type == "announcement":
                    ann = WebsiteAnnouncement.objects.select_for_update().get(id=job.entity_id)
                    ann.status = ContentPublicationState.PUBLISHED
                    ann.is_active = True
                    ann.save(update_fields=["status", "is_active", "updated_at"])
                    invalidate_cms_cache()
                else:
                    raise ValueError(f"Unknown scheduled entity_type: {job.entity_type}")

                job.status = ScheduledPublication.Status.COMPLETED
                job.executed_at = timezone.now()
                job.last_error = ""
                job.save(update_fields=["status", "executed_at", "last_error", "attempts", "updated_at"])
                succeeded += 1
            except Exception as exc:
                job.status = ScheduledPublication.Status.FAILED
                job.last_error = str(exc)[:1000]
                job.save(update_fields=["status", "last_error", "attempts", "updated_at"])
                failed += 1

    return {"processed": processed, "succeeded": succeeded, "failed": failed}


def build_visitor_hash(request) -> str:
    ip = request.META.get("HTTP_X_REAL_IP") or request.META.get("REMOTE_ADDR", "")
    ua = request.META.get("HTTP_USER_AGENT", "")[:200]
    day_salt = timezone.now().strftime("%Y-%m-%d")
    raw = f"{ip}|{ua}|{day_salt}".encode("utf-8", errors="ignore")
    return hashlib.sha256(raw).hexdigest()


DEFAULT_HOMEPAGE_SECTIONS = [
    {
        "id": "sec-announcement",
        "type": "announcement_banner",
        "title": "Announcement Banner",
        "enabled": True,
        "visibility": {"desktop": True, "tablet": True, "mobile": True},
        "design": {"background_color": "", "text_color": "", "text_alignment": "center", "padding": "compact", "content_width": "wide", "image_position": "background"},
        "content": {"mode": "dynamic_announcements"},
    },
    {
        "id": "sec-hero",
        "type": "hero",
        "title": "Hero Section",
        "enabled": True,
        "visibility": {"desktop": True, "tablet": True, "mobile": True},
        "design": {"background_color": "", "text_color": "", "text_alignment": "left", "padding": "spacious", "content_width": "wide", "image_position": "right"},
        "content": {
            "eyebrow": "Built for focused career growth",
            "heading": "Master skills that move careers forward.",
            "description": "Structured programmes, hands-on practice, and mentor guidance designed to turn curiosity into real capability.",
            "primary_cta_label": "Explore courses",
            "primary_cta_href": "/courses",
            "secondary_cta_label": "View programmes",
            "secondary_cta_href": "/programmes",
            "desktop_image_url": "",
            "mobile_image_url": "",
            "video_url": "",
            "overlay_opacity": 40,
        },
    },
    {
        "id": "sec-categories",
        "type": "course_categories",
        "title": "Course Categories",
        "enabled": True,
        "visibility": {"desktop": True, "tablet": True, "mobile": True},
        "design": {"background_color": "", "text_color": "", "text_alignment": "left", "padding": "normal", "content_width": "standard", "image_position": "top"},
        "content": {
            "eyebrow": "Explore your direction",
            "heading": "Skills that move careers forward.",
            "description": "Choose a focused starting point, then build capability through structured practice.",
        },
    },
    {
        "id": "sec-featured-courses",
        "type": "featured_courses",
        "title": "Featured Courses",
        "enabled": True,
        "visibility": {"desktop": True, "tablet": True, "mobile": True},
        "design": {"background_color": "", "text_color": "", "text_alignment": "left", "padding": "normal", "content_width": "standard", "image_position": "top"},
        "content": {
            "eyebrow": "Featured programmes",
            "heading": "Deep learning. Practical outcomes.",
            "description": "Structured programmes designed to help you apply new knowledge with clarity.",
        },
    },
    {
        "id": "sec-benefits",
        "type": "learning_benefits",
        "title": "Learning Benefits",
        "enabled": True,
        "visibility": {"desktop": True, "tablet": True, "mobile": True},
        "design": {"background_color": "", "text_color": "", "text_alignment": "left", "padding": "normal", "content_width": "standard", "image_position": "right"},
        "content": {
            "eyebrow": "Structured learning",
            "heading": "A calmer, clearer way to master real skills.",
            "description": "Every lesson pairs concise instruction with guided practice and verified feedback.",
        },
    },
    {
        "id": "sec-why-choose-us",
        "type": "why_choose_us",
        "title": "Why Choose Us",
        "enabled": True,
        "visibility": {"desktop": True, "tablet": True, "mobile": True},
        "design": {"background_color": "", "text_color": "", "text_alignment": "left", "padding": "normal", "content_width": "standard", "image_position": "left"},
        "content": {
            "eyebrow": "Why LearnIsphere",
            "heading": "Built for practitioners, not passive watching.",
            "description": "Real projects, mentor checkpoints, and industry-aligned curricula.",
        },
    },
    {
        "id": "sec-statistics",
        "type": "statistics",
        "title": "Statistics",
        "enabled": True,
        "visibility": {"desktop": True, "tablet": True, "mobile": True},
        "design": {"background_color": "", "text_color": "", "text_alignment": "center", "padding": "compact", "content_width": "standard", "image_position": "top"},
        "content": {
            "items": [
                {"label": "Active Learners", "value": "12,400+"},
                {"label": "Completion Rate", "value": "91%"},
                {"label": "Career Transitions", "value": "3,200+"},
                {"label": "Mentor Sessions", "value": "18,000+"},
            ]
        },
    },
    {
        "id": "sec-testimonials",
        "type": "testimonials",
        "title": "Testimonials",
        "enabled": True,
        "visibility": {"desktop": True, "tablet": True, "mobile": True},
        "design": {"background_color": "", "text_color": "", "text_alignment": "left", "padding": "normal", "content_width": "standard", "image_position": "left"},
        "content": {
            "eyebrow": "Learner stories",
            "heading": "Trusted by ambitious professionals.",
        },
    },
    {
        "id": "sec-instructors",
        "type": "featured_instructors",
        "title": "Featured Instructors",
        "enabled": True,
        "visibility": {"desktop": True, "tablet": True, "mobile": True},
        "design": {"background_color": "", "text_color": "", "text_alignment": "left", "padding": "normal", "content_width": "standard", "image_position": "top"},
        "content": {
            "eyebrow": "Meet your guides",
            "heading": "Learn with experienced practitioners.",
            "description": "Industry leaders who have shipped real products and mentored teams at scale.",
        },
    },
    {
        "id": "sec-corporate",
        "type": "corporate_learning",
        "title": "Corporate Learning",
        "enabled": True,
        "visibility": {"desktop": True, "tablet": True, "mobile": True},
        "design": {"background_color": "", "text_color": "", "text_alignment": "left", "padding": "normal", "content_width": "standard", "image_position": "right"},
        "content": {
            "eyebrow": "For teams & organizations",
            "heading": "Upskill engineering and product teams together.",
            "description": "Custom cohorts, team analytics, and dedicated mentorship for modern companies.",
            "cta_label": "Talk to our team",
            "cta_href": "/contact",
        },
    },
    {
        "id": "sec-articles",
        "type": "featured_articles",
        "title": "Featured Articles",
        "enabled": True,
        "visibility": {"desktop": True, "tablet": True, "mobile": True},
        "design": {"background_color": "", "text_color": "", "text_alignment": "left", "padding": "normal", "content_width": "standard", "image_position": "top"},
        "content": {
            "eyebrow": "Resources & guides",
            "heading": "Ideas to support your next step.",
            "description": "Practical frameworks, career guides, and engineering essays.",
        },
    },
    {
        "id": "sec-cta",
        "type": "cta",
        "title": "CTA Section",
        "enabled": True,
        "visibility": {"desktop": True, "tablet": True, "mobile": True},
        "design": {"background_color": "#7D80DC", "text_color": "#ffffff", "text_alignment": "center", "padding": "normal", "content_width": "standard", "image_position": "background"},
        "content": {
            "eyebrow": "YOUR NEXT STEP",
            "heading": "Build the future you can see.",
            "description": "Explore practical learning designed to turn curiosity into confidence.",
            "primary_cta_label": "Explore learning paths",
            "primary_cta_href": "/courses",
            "secondary_cta_label": "Talk to our team",
            "secondary_cta_href": "/contact",
            "spotlight_color": "#DE5928",
        },
    },
    {
        "id": "sec-newsletter",
        "type": "newsletter",
        "title": "Newsletter Section",
        "enabled": True,
        "visibility": {"desktop": True, "tablet": True, "mobile": True},
        "design": {"background_color": "", "text_color": "", "text_alignment": "center", "padding": "compact", "content_width": "narrow", "image_position": "top"},
        "content": {
            "eyebrow": "Weekly digest",
            "heading": "Stay sharp with curated learning notes.",
            "description": "One practical guide every week. No spam, unsubscribe anytime.",
        },
    },
]


def ensure_cms_defaults():
    """Idempotently seed baseline Website CMS & Blog records if empty."""
    now = timezone.now()

    if not WebsitePage.objects.filter(page_type=WebsitePage.PageType.HOMEPAGE).exists():
        hp = WebsitePage.objects.create(
            title="Homepage",
            slug="home",
            page_type=WebsitePage.PageType.HOMEPAGE,
            excerpt="LearnIsphere primary public homepage",
            draft_sections=DEFAULT_HOMEPAGE_SECTIONS,
            published_sections=DEFAULT_HOMEPAGE_SECTIONS,
            status=ContentPublicationState.PUBLISHED,
            published_at=now,
            seo_title="LearnIsphere — Skills That Move Careers Forward",
            seo_description="Structured programmes, hands-on practice, and mentor guidance designed to turn curiosity into real capability.",
        )
        create_revision("homepage", str(hp.id), build_page_snapshot(hp), "published", None, "Initial homepage baseline")

    default_pages = [
        ("About Us", "about", "standard", "Learning should create forward motion."),
        ("Contact Us", "contact", "standard", "Good questions are a great place to start."),
        ("Privacy Policy", "privacy-policy", "legal", "How LearnIsphere collects, uses, and protects learner data."),
        ("Terms & Conditions", "terms", "legal", "Terms governing use of the LearnIsphere platform and programmes."),
        ("Refund Policy", "refund-policy", "legal", "Transparent refund eligibility and timeline for course purchases."),
        ("Corporate Training", "corporate-training", "landing", "Team cohorts and enterprise capability programmes."),
    ]
    for title, slug, ptype, excerpt in default_pages:
        if not WebsitePage.objects.filter(slug=slug).exists():
            WebsitePage.objects.create(
                title=title,
                slug=slug,
                page_type=ptype,
                excerpt=excerpt,
                draft_sections=[{
                    "id": f"sec-{slug}-main",
                    "type": "custom_content",
                    "title": title,
                    "enabled": True,
                    "visibility": {"desktop": True, "tablet": True, "mobile": True},
                    "design": {"background_color": "", "text_color": "", "text_alignment": "left", "padding": "normal", "content_width": "standard", "image_position": "top"},
                    "content": {"eyebrow": title, "heading": title, "description": excerpt},
                }],
                published_sections=[{
                    "id": f"sec-{slug}-main",
                    "type": "custom_content",
                    "title": title,
                    "enabled": True,
                    "visibility": {"desktop": True, "tablet": True, "mobile": True},
                    "design": {"background_color": "", "text_color": "", "text_alignment": "left", "padding": "normal", "content_width": "standard", "image_position": "top"},
                    "content": {"eyebrow": title, "heading": title, "description": excerpt},
                }],
                status=ContentPublicationState.PUBLISHED,
                published_at=now,
                seo_title=f"{title} — LearnIsphere",
                seo_description=excerpt,
            )

    if not NavigationMenu.objects.filter(location=NavigationMenu.Location.HEADER).exists():
        header_items = [
            {"id": "nav-courses", "label": "Courses", "url": "/courses", "icon": "", "new_tab": False, "visible": True, "children": []},
            {"id": "nav-bundles", "label": "Bundles", "url": "/bundles", "icon": "", "new_tab": False, "visible": True, "children": []},
            {"id": "nav-programmes", "label": "Programmes", "url": "/programmes", "icon": "", "new_tab": False, "visible": True, "children": []},
            {"id": "nav-short", "label": "Short courses", "url": "/short-courses", "icon": "", "new_tab": False, "visible": True, "children": []},
            {"id": "nav-resources", "label": "Resources", "url": "/resources", "icon": "", "new_tab": False, "visible": True, "children": []},
            {"id": "nav-about", "label": "About", "url": "/about", "icon": "", "new_tab": False, "visible": True, "children": []},
        ]
        NavigationMenu.objects.create(
            name="Primary Header Menu",
            slug="header-main",
            location=NavigationMenu.Location.HEADER,
            draft_items=header_items,
            published_items=header_items,
            is_active=True,
            published_at=now,
        )

    if not NavigationMenu.objects.filter(location=NavigationMenu.Location.FOOTER).exists():
        footer_items = [
            {"id": "f-courses", "label": "All courses", "url": "/courses", "icon": "", "new_tab": False, "visible": True, "children": []},
            {"id": "f-bundles", "label": "Course bundles", "url": "/bundles", "icon": "", "new_tab": False, "visible": True, "children": []},
            {"id": "f-programmes", "label": "Programmes", "url": "/programmes", "icon": "", "new_tab": False, "visible": True, "children": []},
            {"id": "f-resources", "label": "Resources & Blog", "url": "/resources", "icon": "", "new_tab": False, "visible": True, "children": []},
            {"id": "f-about", "label": "About us", "url": "/about", "icon": "", "new_tab": False, "visible": True, "children": []},
            {"id": "f-contact", "label": "Contact", "url": "/contact", "icon": "", "new_tab": False, "visible": True, "children": []},
        ]
        NavigationMenu.objects.create(
            name="Primary Footer Menu",
            slug="footer-main",
            location=NavigationMenu.Location.FOOTER,
            draft_items=footer_items,
            published_items=footer_items,
            is_active=True,
            published_at=now,
        )

    if not WebsiteAnnouncement.objects.exists():
        WebsiteAnnouncement.objects.bulk_create([
            WebsiteAnnouncement(
                text="New pathways for ambitious learners worldwide.",
                cta_label="Explore the catalogue",
                cta_url="/courses",
                priority=30,
                status=ContentPublicationState.PUBLISHED,
                is_active=True,
            ),
            WebsiteAnnouncement(
                text="Live cohort-based programmes starting this month.",
                cta_label="View programmes",
                cta_url="/programmes",
                priority=20,
                status=ContentPublicationState.PUBLISHED,
                is_active=True,
            ),
            WebsiteAnnouncement(
                text="Upskill fast with hands-on industry short courses.",
                cta_label="Browse short courses",
                cta_url="/short-courses",
                priority=10,
                status=ContentPublicationState.PUBLISHED,
                is_active=True,
            ),
        ])

    if not BlogCategory.objects.exists():
        cats = [
            ("Career Guides", "career-guides", "Frameworks for choosing pathways and advancing your career.", 1),
            ("Study Habits", "study-habits", "Sustainable routines for focused learning.", 2),
            ("Engineering & AI", "engineering-ai", "Modern software architecture and responsible AI workflows.", 3),
            ("Design & Product", "design-product", "Portfolio storytelling, design systems, and feedback.", 4),
        ]
        for name, slug, desc, order in cats:
            BlogCategory.objects.create(name=name, slug=slug, description=desc, display_order=order, is_active=True)

    if not BlogPost.objects.exists():
        cat_career = BlogCategory.objects.filter(slug="career-guides").first()
        cat_habits = BlogCategory.objects.filter(slug="study-habits").first()
        cat_ai = BlogCategory.objects.filter(slug="engineering-ai").first()
        cat_design = BlogCategory.objects.filter(slug="design-product").first()
        author = User.objects.filter(role=User.Role.SUPER_ADMIN).first()

        starter_posts = [
            (
                "Choosing the right learning pathway",
                "choosing-the-right-learning-pathway",
                "A practical framework for connecting your current skills, goals and available time.",
                cat_career,
                True,
                6,
                [
                    {"id": "b1", "type": "heading", "level": 2, "text": "Start from the outcome you want to ship"},
                    {"id": "b2", "type": "paragraph", "text": "Selecting a course or programme works best when you anchor on concrete capability rather than trendy tools. Map your current baseline, target role, and weekly study bandwidth before committing."},
                    {"id": "b3", "type": "list", "style": "ordered", "items": ["Audit your current core strengths and gaps.", "Pick one primary track for the next 8–12 weeks.", "Verify that projects mirror real industry deliverables."]},
                ],
            ),
            (
                "How to build a sustainable study routine",
                "how-to-build-a-sustainable-study-routine",
                "Simple ways to protect focus and keep moving when life gets busy.",
                cat_habits,
                False,
                5,
                [
                    {"id": "b1", "type": "heading", "level": 2, "text": "Consistency beats marathon weekends"},
                    {"id": "b2", "type": "paragraph", "text": "Four focused 45-minute sessions per week outperform a single rushed Sunday cram. Protect your calendar with a repeatable trigger and a clear next lesson."},
                ],
            ),
            (
                "From course project to portfolio story",
                "from-course-project-to-portfolio-story",
                "Turn the work you complete into a clear account of your decisions and growth.",
                cat_design,
                False,
                8,
                [
                    {"id": "b1", "type": "heading", "level": 2, "text": "Document tradeoffs, not just screenshots"},
                    {"id": "b2", "type": "paragraph", "text": "Hiring managers want to see why you chose a particular architecture, layout, or data model. Frame every project around problem, constraint, execution, and measurable outcome."},
                ],
            ),
            (
                "What to check before choosing a programme",
                "what-to-check-before-choosing-a-programme",
                "Questions to ask about outcomes, recognition, support and completion requirements.",
                cat_career,
                False,
                7,
                [
                    {"id": "b1", "type": "heading", "level": 2, "text": "Evaluate support and feedback loops"},
                    {"id": "b2", "type": "paragraph", "text": "Look beyond syllabus headlines: inspect mentor availability, assessment rigor, and whether completion credentials can be independently verified."},
                ],
            ),
            (
                "A beginner’s guide to responsible AI use",
                "beginners-guide-to-responsible-ai-use",
                "Use AI tools thoughtfully while protecting privacy, quality and human judgement.",
                cat_ai,
                False,
                9,
                [
                    {"id": "b1", "type": "heading", "level": 2, "text": "Treat AI as a collaborator, not an autopilot"},
                    {"id": "b2", "type": "paragraph", "text": "Responsible engineering and analysis require verifying every output, keeping sensitive data out of untrusted prompts, and maintaining deep fundamentals."},
                ],
            ),
            (
                "Making feedback part of your practice",
                "making-feedback-part-of-your-practice",
                "A repeatable way to receive, evaluate and apply useful feedback.",
                cat_design,
                False,
                5,
                [
                    {"id": "b1", "type": "heading", "level": 2, "text": "Separate critique from ego"},
                    {"id": "b2", "type": "paragraph", "text": "Ask reviewers specific questions about clarity, performance, or edge cases so every iteration builds real professional judgement."},
                ],
            ),
        ]
        for title, slug, excerpt, cat, feat, rtime, blocks in starter_posts:
            post = BlogPost.objects.create(
                title=title,
                slug=slug,
                excerpt=excerpt,
                content_json=blocks,
                author=author,
                created_by=author,
                updated_by=author,
                category=cat,
                status=ContentPublicationState.PUBLISHED,
                is_featured=feat,
                reading_time_minutes=rtime,
                published_at=now,
                seo_title=f"{title} — LearnIsphere Resources",
                seo_description=excerpt,
            )
            create_revision("blog_post", str(post.id), build_blog_snapshot(post), "published", author, "Initial guide published")
