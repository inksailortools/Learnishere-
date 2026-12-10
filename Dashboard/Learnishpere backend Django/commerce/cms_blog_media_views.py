import io
import os
import uuid
from datetime import timedelta

from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.core.paginator import Paginator
from django.db import transaction
from django.db.models import Avg, Count, Q
from django.db.models.functions import TruncDate
from django.http import JsonResponse
from django.utils import timezone
from django.utils.dateparse import parse_date, parse_datetime
from django.utils.text import slugify
from django.views.decorators.http import require_GET, require_http_methods, require_POST
from PIL import Image, UnidentifiedImageError

from accounts.models import User
from .cms_services import (
    build_blog_snapshot,
    build_visitor_hash,
    create_revision,
    ensure_cms_defaults,
    invalidate_cms_cache,
    publish_blog_post,
    record_editorial_review,
    require_cms_permission,
    restore_cms_revision,
    run_due_publications,
    sanitize_rich_blocks,
    sanitize_text,
    sanitize_url,
    sync_media_usages,
)
from .models import (
    BlogCategory,
    BlogPost,
    BlogTag,
    ContentAnalyticsEvent,
    ContentMedia,
    ContentPublicationState,
    ContentRevision,
    EditorialReview,
    MediaUsage,
    PlatformSetting,
    ScheduledPublication,
)
from .s3 import sanitize_filename
from .views import error, json_body, rate_limited_api

ALLOWED_MEDIA_MIMES = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/gif": ".gif",
    "image/svg+xml": ".svg",
    "image/x-icon": ".ico",
    "image/vnd.microsoft.icon": ".ico",
}
MAX_MEDIA_BYTES = 10 * 1024 * 1024  # 10 MB


def _can_preview(request):
    u = getattr(request, "user", None)
    if not u or not u.is_authenticated or not u.is_active:
        return False
    if u.is_superuser or u.role == User.Role.SUPER_ADMIN:
        return True
    return any(u.has_permission(c) for c in ("cms.view", "cms.edit", "cms.review", "cms.publish"))


def _serialize_media(m: ContentMedia):
    usages = [
        {
            "entity_type": u.entity_type,
            "entity_id": u.entity_id,
            "entity_label": u.entity_label,
            "field_name": u.field_name,
        }
        for u in m.usages.all()
    ]
    return {
        "id": str(m.id),
        "title": m.title or m.filename,
        "filename": m.filename,
        "storage_key": m.storage_key,
        "file_url": m.file_url,
        "webp_url": m.webp_url,
        "category": m.category,
        "mime_type": m.mime_type,
        "size_bytes": m.size_bytes,
        "width": m.width,
        "height": m.height,
        "alt_text": m.alt_text,
        "is_public": m.is_public,
        "uploaded_by": m.uploaded_by.full_name if m.uploaded_by else "System",
        "usage_count": len(usages),
        "usages": usages,
        "created_at": m.created_at.isoformat(),
    }


def _serialize_post(post: BlogPost, include_content: bool = True, include_reviews: bool = False):
    data = {
        "id": str(post.id),
        "title": post.title,
        "slug": post.slug,
        "excerpt": post.excerpt,
        "cover_image_url": post.cover_image_url,
        "thumbnail_url": post.thumbnail_url or post.cover_image_url,
        "category": (
            {"id": post.category.id, "name": post.category.name, "slug": post.category.slug}
            if post.category
            else None
        ),
        "tags": [{"id": t.id, "name": t.name, "slug": t.slug} for t in post.tags.all()],
        "author": (
            {
                "id": post.author.id,
                "name": post.author.full_name or "LearnIsphere Author",
                "bio": getattr(post.author, "bio", "") or "",
                "avatar_url": getattr(post.author, "avatar_url", "") or "",
            }
            if post.author
            else {"id": None, "name": "LearnIsphere Editorial", "bio": "", "avatar_url": ""}
        ),
        "status": post.status,
        "is_featured": post.is_featured,
        "reading_time_minutes": post.reading_time_minutes,
        "published_at": post.published_at.isoformat() if post.published_at else None,
        "scheduled_for": post.scheduled_for.isoformat() if post.scheduled_for else None,
        "seo_title": post.seo_title,
        "seo_description": post.seo_description,
        "canonical_url": post.canonical_url,
        "og_title": post.og_title,
        "og_description": post.og_description,
        "og_image_url": post.og_image_url,
        "robots_index": post.robots_index,
        "robots_follow": post.robots_follow,
        "created_at": post.created_at.isoformat(),
        "updated_at": post.updated_at.isoformat(),
    }
    if include_content:
        data["content_json"] = post.content_json or []
    if include_reviews:
        reviews = EditorialReview.objects.filter(entity_type="blog_post", entity_id=str(post.id)).select_related("reviewer")[:30]
        data["reviews"] = [
            {
                "id": rv.id,
                "action": rv.action,
                "comment": rv.comment,
                "reviewer": rv.reviewer.full_name if rv.reviewer else "System",
                "created_at": rv.created_at.isoformat(),
            }
            for rv in reviews
        ]
    return data


# ==============================================================================
# CENTRALIZED MEDIA LIBRARY APIs
# ==============================================================================


@require_GET
@require_cms_permission("cms.view", "cms.media", "cms.edit")
def admin_media_list(request):
    q = (request.GET.get("q") or "").strip()
    category = (request.GET.get("category") or "").strip()
    qs = ContentMedia.objects.select_related("uploaded_by").prefetch_related("usages").all()
    if q:
        qs = qs.filter(Q(title__icontains=q) | Q(filename__icontains=q) | Q(alt_text__icontains=q))
    if category:
        qs = qs.filter(category=category)
    paginator = Paginator(qs, 24)
    page_obj = paginator.get_page(request.GET.get("page") or 1)
    return JsonResponse({
        "results": [_serialize_media(m) for m in page_obj.object_list],
        "total": paginator.count,
        "page": page_obj.number,
        "pages": paginator.num_pages,
    })


@require_POST
@require_cms_permission("cms.media", "cms.edit")
def admin_media_upload(request):
    uploaded = request.FILES.get("file")
    if uploaded is None:
        return error("Select an image file to upload.")
    if uploaded.size > MAX_MEDIA_BYTES:
        return error("Image must be 10 MB or smaller.")

    raw_bytes = uploaded.read()
    mime = (getattr(uploaded, "content_type", "") or "").split(";")[0].strip().lower()
    ext = os.path.splitext(uploaded.name or "")[1].lower()
    if mime not in ALLOWED_MEDIA_MIMES and ext not in {".jpg", ".jpeg", ".png", ".webp", ".gif", ".svg", ".ico"}:
        return error("Unsupported image format. Upload PNG, JPG, WEBP, GIF, SVG, or ICO.")

    width = 0
    height = 0
    webp_bytes = None
    is_svg_or_ico = ext in {".svg", ".ico"} or mime in {"image/svg+xml", "image/x-icon", "image/vnd.microsoft.icon"}

    if not is_svg_or_ico:
        try:
            with Image.open(io.BytesIO(raw_bytes)) as img:
                img.verify()
            with Image.open(io.BytesIO(raw_bytes)) as img2:
                width, height = img2.size
                if img2.format == "JPEG":
                    mime = "image/jpeg"
                    ext = ".jpg"
                elif img2.format == "PNG":
                    mime = "image/png"
                    ext = ".png"
                elif img2.format == "WEBP":
                    mime = "image/webp"
                    ext = ".webp"
                elif img2.format == "GIF":
                    mime = "image/gif"
                    ext = ".gif"
                if img2.format in {"JPEG", "PNG"}:
                    buf = io.BytesIO()
                    converted = img2.convert("RGBA" if img2.mode in {"RGBA", "LA", "P"} else "RGB")
                    converted.save(buf, format="WEBP", quality=84, method=4)
                    webp_bytes = buf.getvalue()
        except (UnidentifiedImageError, Exception):
            return error("Invalid or corrupted image file.")

    category = request.POST.get("category") or ContentMedia.Category.GENERAL
    if category not in {c[0] for c in ContentMedia.Category.choices}:
        category = ContentMedia.Category.GENERAL

    safe_name = sanitize_filename(uploaded.name or f"asset{ext}")
    if not os.path.splitext(safe_name)[1]:
        safe_name = f"{safe_name}{ext}"

    storage_key = f"cms-media/{category}/{uuid.uuid4().hex}-{safe_name}"
    saved_path = default_storage.save(storage_key, ContentFile(raw_bytes))
    file_url = f"/api/media/{saved_path}"

    webp_url = ""
    if webp_bytes:
        webp_key = f"cms-media/{category}/webp/{uuid.uuid4().hex}-{os.path.splitext(safe_name)[0]}.webp"
        saved_webp = default_storage.save(webp_key, ContentFile(webp_bytes))
        webp_url = f"/api/media/{saved_webp}"

    media = ContentMedia.objects.create(
        title=sanitize_text(request.POST.get("title") or os.path.splitext(safe_name)[0], 200),
        filename=safe_name,
        storage_key=saved_path,
        file_url=file_url,
        webp_url=webp_url,
        category=category,
        mime_type=mime or "image/png",
        size_bytes=len(raw_bytes),
        width=width,
        height=height,
        alt_text=sanitize_text(request.POST.get("alt_text") or "", 255),
        is_public=True,
        uploaded_by=request.user,
    )
    return JsonResponse({"media": _serialize_media(media)}, status=201)


@require_http_methods(["GET", "PATCH", "DELETE"])
@require_cms_permission("cms.view", "cms.media")
def admin_media_detail(request, media_id):
    media = ContentMedia.objects.prefetch_related("usages").filter(id=media_id).first()
    if not media:
        return error("Media asset not found.", 404)

    if request.method == "GET":
        return JsonResponse({"media": _serialize_media(media)})

    if request.method == "DELETE":
        if not (request.user.is_superuser or request.user.role == User.Role.SUPER_ADMIN or request.user.has_permission("cms.media")):
            return error("Permission denied.", 403)
        usages = media.usages.all()
        if usages.exists() and request.GET.get("force") != "1":
            return JsonResponse(
                {
                    "detail": f"Cannot delete asset while referenced in {usages.count()} place(s).",
                    "usages": [
                        {"entity_type": u.entity_type, "entity_label": u.entity_label}
                        for u in usages
                    ],
                },
                status=409,
            )
        if media.storage_key and default_storage.exists(media.storage_key):
            default_storage.delete(media.storage_key)
        media.delete()
        return JsonResponse({"detail": "Media asset deleted."})

    if not (request.user.is_superuser or request.user.role == User.Role.SUPER_ADMIN or request.user.has_permission("cms.media")):
        return error("Permission denied.", 403)
    body = json_body(request) or {}
    if "title" in body:
        media.title = sanitize_text(body["title"], 200) or media.title
    if "alt_text" in body:
        media.alt_text = sanitize_text(body["alt_text"], 255)
    if "category" in body and body["category"] in {c[0] for c in ContentMedia.Category.choices}:
        media.category = body["category"]
    media.save()
    return JsonResponse({"media": _serialize_media(media)})


# ==============================================================================
# PUBLIC BLOG & ANALYTICS TRACKING APIs
# ==============================================================================


@require_GET
def public_blog_list(request):
    ensure_cms_defaults()
    run_due_publications()
    q = (request.GET.get("q") or "").strip()
    cat_slug = (request.GET.get("category") or "").strip()
    tag_slug = (request.GET.get("tag") or "").strip()

    qs = (
        BlogPost.objects.filter(status=ContentPublicationState.PUBLISHED)
        .select_related("category", "author")
        .prefetch_related("tags")
        .order_by("-is_featured", "-published_at")
    )
    if q:
        qs = qs.filter(Q(title__icontains=q) | Q(excerpt__icontains=q))
    if cat_slug:
        qs = qs.filter(category__slug=cat_slug)
    if tag_slug:
        qs = qs.filter(tags__slug=tag_slug)

    paginator = Paginator(qs.distinct(), 12)
    page_obj = paginator.get_page(request.GET.get("page") or 1)
    featured = (
        BlogPost.objects.filter(status=ContentPublicationState.PUBLISHED, is_featured=True)
        .select_related("category", "author")
        .prefetch_related("tags")
        .first()
    )

    return JsonResponse({
        "featured": _serialize_post(featured, include_content=False) if featured else None,
        "results": [_serialize_post(p, include_content=False) for p in page_obj.object_list],
        "total": paginator.count,
        "page": page_obj.number,
        "pages": paginator.num_pages,
    })


@require_GET
def public_blog_categories(request):
    ensure_cms_defaults()
    cats = BlogCategory.objects.filter(is_active=True).annotate(
        article_count=Count("posts", filter=Q(posts__status=ContentPublicationState.PUBLISHED))
    )
    return JsonResponse({
        "results": [
            {
                "id": c.id,
                "name": c.name,
                "slug": c.slug,
                "description": c.description,
                "image_url": c.image_url,
                "article_count": c.article_count,
            }
            for c in cats
        ]
    })


@require_GET
def public_blog_tags(request):
    tags = BlogTag.objects.annotate(
        usage_count=Count("posts", filter=Q(posts__status=ContentPublicationState.PUBLISHED))
    ).filter(usage_count__gt=0)
    return JsonResponse({
        "results": [{"id": t.id, "name": t.name, "slug": t.slug, "usage_count": t.usage_count} for t in tags]
    })


@require_GET
def public_blog_detail(request, slug):
    ensure_cms_defaults()
    run_due_publications()
    preview = request.GET.get("preview") == "1"
    if preview and not _can_preview(request):
        return error("Unauthorized preview request.", 403)

    qs = BlogPost.objects.select_related("category", "author").prefetch_related("tags").filter(slug=slug)
    if not preview:
        qs = qs.filter(status=ContentPublicationState.PUBLISHED)
    post = qs.first()
    if not post:
        return error("Article not found.", 404)

    tag_ids = list(post.tags.values_list("id", flat=True))
    related_qs = (
        BlogPost.objects.filter(status=ContentPublicationState.PUBLISHED)
        .exclude(id=post.id)
        .select_related("category", "author")
        .prefetch_related("tags")
    )
    if post.category_id or tag_ids:
        related_qs = related_qs.filter(Q(category_id=post.category_id) | Q(tags__id__in=tag_ids)).distinct()
    related = list(related_qs[:3])

    return JsonResponse({
        "article": _serialize_post(post, include_content=True),
        "related": [_serialize_post(r, include_content=False) for r in related],
        "preview": preview,
    })


@require_POST
@rate_limited_api(limit=90, period=300)
def public_blog_track_event(request):
    body = json_body(request) or {}
    etype = str(body.get("event_type", "")).strip()
    valid_types = {c[0] for c in ContentAnalyticsEvent.EventType.choices}
    if etype not in valid_types:
        return error("Invalid event_type.")

    ua = (request.META.get("HTTP_USER_AGENT") or "").lower()
    if any(bot in ua for bot in ("bot", "crawler", "spider", "headless", "curl/")):
        return JsonResponse({"tracked": False, "reason": "filtered"})

    vhash = build_visitor_hash(request)
    post = None
    if body.get("slug"):
        post = BlogPost.objects.filter(slug=str(body["slug"]), status=ContentPublicationState.PUBLISHED).first()

    category = None
    if body.get("category_slug"):
        category = BlogCategory.objects.filter(slug=str(body["category_slug"])).first()

    # Event deduplication for article_view within 15 minutes per visitor + post
    if etype == ContentAnalyticsEvent.EventType.ARTICLE_VIEW and post:
        cutoff = timezone.now() - timedelta(minutes=15)
        if ContentAnalyticsEvent.objects.filter(
            event_type=etype,
            post=post,
            visitor_hash=vhash,
            created_at__gte=cutoff,
        ).exists():
            return JsonResponse({"tracked": False, "deduplicated": True})

    eng_sec = max(0, min(int(body.get("engagement_seconds", 0) or 0), 3600))
    ContentAnalyticsEvent.objects.create(
        event_type=etype,
        post=post,
        category=category,
        visitor_hash=vhash,
        search_query=sanitize_text(body.get("search_query", ""), 160),
        referrer=sanitize_text(body.get("referrer", ""), 300),
        engagement_seconds=eng_sec,
    )
    return JsonResponse({"tracked": True})


# ==============================================================================
# ADMIN BLOG CRUD, EDITORIAL WORKFLOW, REVISIONS & CATEGORIES/TAGS
# ==============================================================================


@require_http_methods(["GET", "POST"])
@require_cms_permission("cms.view", "cms.edit")
def admin_blog_list(request):
    ensure_cms_defaults()
    run_due_publications()
    if request.method == "GET":
        q = (request.GET.get("q") or "").strip()
        status_filter = (request.GET.get("status") or "").strip()
        cat_id = (request.GET.get("category_id") or "").strip()

        qs = BlogPost.objects.select_related("category", "author").prefetch_related("tags").all()
        if q:
            qs = qs.filter(Q(title__icontains=q) | Q(slug__icontains=q) | Q(excerpt__icontains=q))
        if status_filter:
            qs = qs.filter(status=status_filter)
        if cat_id.isdigit():
            qs = qs.filter(category_id=int(cat_id))

        paginator = Paginator(qs.order_by("-updated_at"), 20)
        page_obj = paginator.get_page(request.GET.get("page") or 1)
        counts = {
            "total": BlogPost.objects.count(),
            "published": BlogPost.objects.filter(status=ContentPublicationState.PUBLISHED).count(),
            "in_review": BlogPost.objects.filter(status=ContentPublicationState.IN_REVIEW).count(),
            "draft": BlogPost.objects.filter(status=ContentPublicationState.DRAFT).count(),
            "scheduled": BlogPost.objects.filter(status=ContentPublicationState.SCHEDULED).count(),
        }
        return JsonResponse({
            "results": [_serialize_post(p, include_content=False) for p in page_obj.object_list],
            "counts": counts,
            "total": paginator.count,
            "page": page_obj.number,
            "pages": paginator.num_pages,
        })

    if not (request.user.is_superuser or request.user.role == User.Role.SUPER_ADMIN or request.user.has_permission("cms.edit")):
        return error("Permission denied to create articles.", 403)

    body = json_body(request)
    if body is None:
        return error("Invalid JSON payload.")
    title = sanitize_text(body.get("title", ""), 240)
    if not title:
        return error("Article title is required.")
    slug = slugify(sanitize_text(body.get("slug", "") or title, 200))
    if not slug:
        return error("Valid article slug is required.")
    if BlogPost.objects.filter(slug=slug).exists():
        base_slug = slug
        counter = 2
        while BlogPost.objects.filter(slug=f"{base_slug}-{counter}").exists():
            counter += 1
        slug = f"{base_slug}-{counter}"

    blocks, rtime = sanitize_rich_blocks(body.get("content_json", []))
    cat = BlogCategory.objects.filter(id=body.get("category_id")).first() if body.get("category_id") else None

    post = BlogPost.objects.create(
        title=title,
        slug=slug,
        excerpt=sanitize_text(body.get("excerpt", ""), 800),
        content_json=blocks,
        cover_image_url=sanitize_url(body.get("cover_image_url", "")),
        thumbnail_url=sanitize_url(body.get("thumbnail_url", "")),
        author=request.user,
        created_by=request.user,
        updated_by=request.user,
        category=cat,
        status=ContentPublicationState.DRAFT,
        is_featured=bool(body.get("is_featured", False)),
        reading_time_minutes=rtime,
        seo_title=sanitize_text(body.get("seo_title", ""), 200),
        seo_description=sanitize_text(body.get("seo_description", ""), 500),
        canonical_url=sanitize_url(body.get("canonical_url", "")),
        og_title=sanitize_text(body.get("og_title", ""), 200),
        og_description=sanitize_text(body.get("og_description", ""), 500),
        og_image_url=sanitize_url(body.get("og_image_url", "")),
        robots_index=bool(body.get("robots_index", True)),
        robots_follow=bool(body.get("robots_follow", True)),
    )
    if isinstance(body.get("tag_names"), list):
        tags = []
        for tname in body["tag_names"][:15]:
            clean = sanitize_text(tname, 80)
            if clean:
                tag, _ = BlogTag.objects.get_or_create(slug=slugify(clean), defaults={"name": clean})
                tags.append(tag)
        post.tags.set(tags)

    create_revision("blog_post", str(post.id), build_blog_snapshot(post), "draft", request.user, "Created article draft")
    sync_media_usages("blog_post", str(post.id), post.title, [post.content_json, post.cover_image_url, post.thumbnail_url])
    return JsonResponse({"article": _serialize_post(post, include_reviews=True)}, status=201)


@require_http_methods(["GET", "PATCH", "DELETE"])
@require_cms_permission("cms.view", "cms.edit")
def admin_blog_detail(request, post_id):
    post = BlogPost.objects.select_related("category", "author").prefetch_related("tags").filter(id=post_id).first()
    if not post:
        return error("Article not found.", 404)

    if request.method == "GET":
        return JsonResponse({"article": _serialize_post(post, include_content=True, include_reviews=True)})

    if request.method == "DELETE":
        if not (request.user.is_superuser or request.user.role == User.Role.SUPER_ADMIN or request.user.has_permission("cms.publish")):
            return error("Permission denied to delete articles.", 403)
        post.delete()
        invalidate_cms_cache()
        return JsonResponse({"detail": "Article deleted."})

    if not (request.user.is_superuser or request.user.role == User.Role.SUPER_ADMIN or request.user.has_permission("cms.edit")):
        return error("Permission denied to edit articles.", 403)

    body = json_body(request)
    if body is None:
        return error("Invalid JSON payload.")

    if "title" in body:
        post.title = sanitize_text(body["title"], 240) or post.title
    if "slug" in body:
        new_slug = slugify(sanitize_text(body["slug"], 200))
        if new_slug and new_slug != post.slug:
            if BlogPost.objects.filter(slug=new_slug).exclude(id=post.id).exists():
                return error("Article slug already exists.", 409)
            post.slug = new_slug
    if "excerpt" in body:
        post.excerpt = sanitize_text(body["excerpt"], 800)
    if "content_json" in body:
        blocks, rtime = sanitize_rich_blocks(body["content_json"])
        post.content_json = blocks
        post.reading_time_minutes = rtime
    if "cover_image_url" in body:
        post.cover_image_url = sanitize_url(body["cover_image_url"])
    if "thumbnail_url" in body:
        post.thumbnail_url = sanitize_url(body["thumbnail_url"])
    if "category_id" in body:
        post.category = BlogCategory.objects.filter(id=body["category_id"]).first() if body["category_id"] else None
    if "is_featured" in body:
        post.is_featured = bool(body["is_featured"])
    for f in ("seo_title", "seo_description", "canonical_url", "og_title", "og_description", "og_image_url"):
        if f in body:
            val = sanitize_url(body[f]) if ("url" in f or "image" in f) else sanitize_text(body[f], 500)
            setattr(post, f, val)
    if "robots_index" in body:
        post.robots_index = bool(body["robots_index"])
    if "robots_follow" in body:
        post.robots_follow = bool(body["robots_follow"])

    post.updated_by = request.user
    post.save()

    if isinstance(body.get("tag_names"), list):
        tags = []
        for tname in body["tag_names"][:15]:
            clean = sanitize_text(tname, 80)
            if clean:
                tag, _ = BlogTag.objects.get_or_create(slug=slugify(clean), defaults={"name": clean})
                tags.append(tag)
        post.tags.set(tags)

    sync_media_usages("blog_post", str(post.id), post.title, [post.content_json, post.cover_image_url, post.thumbnail_url])
    if post.status == ContentPublicationState.PUBLISHED:
        invalidate_cms_cache()
    return JsonResponse({"article": _serialize_post(post, include_content=True, include_reviews=True), "detail": "Saved."})


@require_POST
@require_cms_permission("cms.edit")
def admin_blog_submit_review(request, post_id):
    post = BlogPost.objects.filter(id=post_id).first()
    if not post:
        return error("Article not found.", 404)
    body = json_body(request) or {}
    post.status = ContentPublicationState.IN_REVIEW
    post.updated_by = request.user
    post.save(update_fields=["status", "updated_by", "updated_at"])
    record_editorial_review("blog_post", str(post.id), request.user, EditorialReview.Action.SUBMITTED, body.get("comment", ""))
    return JsonResponse({"article": _serialize_post(post, include_reviews=True), "detail": "Submitted for review."})


@require_POST
@require_cms_permission("cms.review")
def admin_blog_approve(request, post_id):
    post = BlogPost.objects.filter(id=post_id).first()
    if not post:
        return error("Article not found.", 404)
    body = json_body(request) or {}
    action = str(body.get("action", "approve")).strip().lower()
    comment = sanitize_text(body.get("comment", ""), 2000)

    if action == "approve":
        ps = PlatformSetting.get_settings()
        if ps.auto_publish_on_approval:
            publish_blog_post(post, actor=request.user, summary="Auto-published on editorial approval")
            return JsonResponse({"article": _serialize_post(post, include_reviews=True), "detail": "Approved and published."})
        post.status = ContentPublicationState.APPROVED
        post.updated_by = request.user
        post.save(update_fields=["status", "updated_by", "updated_at"])
        record_editorial_review("blog_post", str(post.id), request.user, EditorialReview.Action.APPROVED, comment)
        return JsonResponse({"article": _serialize_post(post, include_reviews=True), "detail": "Article approved for publishing."})
    elif action == "request_changes":
        post.status = ContentPublicationState.DRAFT
        post.updated_by = request.user
        post.save(update_fields=["status", "updated_by", "updated_at"])
        record_editorial_review("blog_post", str(post.id), request.user, EditorialReview.Action.CHANGES_REQUESTED, comment)
        return JsonResponse({"article": _serialize_post(post, include_reviews=True), "detail": "Changes requested."})
    elif action == "reject":
        post.status = ContentPublicationState.REJECTED
        post.updated_by = request.user
        post.save(update_fields=["status", "updated_by", "updated_at"])
        record_editorial_review("blog_post", str(post.id), request.user, EditorialReview.Action.REJECTED, comment)
        return JsonResponse({"article": _serialize_post(post, include_reviews=True), "detail": "Article rejected."})
    else:
        record_editorial_review("blog_post", str(post.id), request.user, EditorialReview.Action.COMMENT, comment)
        return JsonResponse({"article": _serialize_post(post, include_reviews=True), "detail": "Reviewer note added."})


@require_POST
@require_cms_permission("cms.publish")
def admin_blog_publish(request, post_id):
    post = BlogPost.objects.filter(id=post_id).first()
    if not post:
        return error("Article not found.", 404)
    body = json_body(request) or {}
    rev = publish_blog_post(post, actor=request.user, summary=body.get("summary", "Published article"))
    return JsonResponse({"article": _serialize_post(post, include_reviews=True), "revision_id": str(rev.id)})


@require_POST
@require_cms_permission("cms.publish")
def admin_blog_schedule(request, post_id):
    post = BlogPost.objects.filter(id=post_id).first()
    if not post:
        return error("Article not found.", 404)
    body = json_body(request) or {}
    dt = parse_datetime(str(body.get("scheduled_for", "")))
    if not dt:
        return error("Provide a valid ISO scheduled_for datetime.")
    if timezone.is_naive(dt):
        dt = timezone.make_aware(dt)
    post.status = ContentPublicationState.SCHEDULED
    post.scheduled_for = dt
    post.save(update_fields=["status", "scheduled_for", "updated_at"])
    job = ScheduledPublication.objects.create(
        entity_type="blog_post",
        entity_id=str(post.id),
        entity_title=post.title,
        scheduled_for=dt,
        created_by=request.user,
    )
    record_editorial_review("blog_post", str(post.id), request.user, EditorialReview.Action.SCHEDULED, f"Scheduled for {dt.isoformat()}")
    return JsonResponse({"article": _serialize_post(post, include_reviews=True), "scheduled_job_id": str(job.id)})


@require_POST
@require_cms_permission("cms.publish")
def admin_blog_archive(request, post_id):
    post = BlogPost.objects.filter(id=post_id).first()
    if not post:
        return error("Article not found.", 404)
    post.status = ContentPublicationState.ARCHIVED
    post.updated_by = request.user
    post.save(update_fields=["status", "updated_by", "updated_at"])
    record_editorial_review("blog_post", str(post.id), request.user, EditorialReview.Action.ARCHIVED, "Article archived")
    invalidate_cms_cache()
    return JsonResponse({"article": _serialize_post(post, include_reviews=True)})


@require_GET
@require_cms_permission("cms.view")
def admin_blog_revisions(request, post_id):
    revs = ContentRevision.objects.filter(entity_type="blog_post", entity_id=str(post_id)).select_related("changed_by")[:30]
    return JsonResponse({
        "results": [
            {
                "id": str(r.id),
                "revision_number": r.revision_number,
                "publication_state": r.publication_state,
                "change_summary": r.change_summary,
                "changed_by": r.changed_by.full_name if r.changed_by else "System",
                "snapshot": r.snapshot,
                "created_at": r.created_at.isoformat(),
            }
            for r in revs
        ]
    })


@require_POST
@require_cms_permission("cms.publish")
def admin_blog_revision_restore(request, post_id, revision_id):
    rev = ContentRevision.objects.filter(id=revision_id, entity_type="blog_post", entity_id=str(post_id)).first()
    if not rev:
        return error("Revision not found.", 404)
    new_rev = restore_cms_revision(rev, actor=request.user)
    post = BlogPost.objects.select_related("category", "author").prefetch_related("tags").get(id=post_id)
    return JsonResponse({
        "detail": f"Restored revision #{rev.revision_number} as new revision #{new_rev.revision_number}.",
        "article": _serialize_post(post, include_reviews=True),
    })


@require_http_methods(["GET", "POST"])
@require_cms_permission("cms.view", "cms.edit")
def admin_blog_categories_list(request):
    ensure_cms_defaults()
    if request.method == "GET":
        cats = BlogCategory.objects.annotate(post_count=Count("posts")).order_by("display_order", "name")
        return JsonResponse({
            "results": [
                {
                    "id": c.id,
                    "name": c.name,
                    "slug": c.slug,
                    "description": c.description,
                    "image_url": c.image_url,
                    "display_order": c.display_order,
                    "is_active": c.is_active,
                    "post_count": c.post_count,
                }
                for c in cats
            ]
        })

    body = json_body(request) or {}
    name = sanitize_text(body.get("name", ""), 120)
    if not name:
        return error("Category name is required.")
    slug = slugify(body.get("slug") or name)
    if BlogCategory.objects.filter(slug=slug).exists():
        return error("Category already exists.", 409)
    cat = BlogCategory.objects.create(
        name=name,
        slug=slug,
        description=sanitize_text(body.get("description", ""), 400),
        image_url=sanitize_url(body.get("image_url", "")),
        display_order=int(body.get("display_order", 0) or 0),
        is_active=bool(body.get("is_active", True)),
    )
    invalidate_cms_cache()
    return JsonResponse({"category": {"id": cat.id, "name": cat.name, "slug": cat.slug}}, status=201)


@require_http_methods(["PATCH", "DELETE"])
@require_cms_permission("cms.edit")
def admin_blog_category_detail(request, cat_id):
    cat = BlogCategory.objects.filter(id=cat_id).first()
    if not cat:
        return error("Category not found.", 404)
    if request.method == "DELETE":
        cat.delete()
        invalidate_cms_cache()
        return JsonResponse({"detail": "Category deleted."})
    body = json_body(request) or {}
    if "name" in body:
        cat.name = sanitize_text(body["name"], 120) or cat.name
    if "description" in body:
        cat.description = sanitize_text(body["description"], 400)
    if "is_active" in body:
        cat.is_active = bool(body["is_active"])
    if "display_order" in body:
        cat.display_order = int(body["display_order"] or 0)
    cat.save()
    invalidate_cms_cache()
    return JsonResponse({"category": {"id": cat.id, "name": cat.name, "slug": cat.slug, "is_active": cat.is_active}})


@require_http_methods(["GET", "POST"])
@require_cms_permission("cms.view", "cms.edit")
def admin_blog_tags_list(request):
    if request.method == "GET":
        tags = BlogTag.objects.annotate(usage_count=Count("posts")).order_by("name")
        return JsonResponse({"results": [{"id": t.id, "name": t.name, "slug": t.slug, "usage_count": t.usage_count} for t in tags]})
    body = json_body(request) or {}
    name = sanitize_text(body.get("name", ""), 80)
    if not name:
        return error("Tag name is required.")
    tag, _ = BlogTag.objects.get_or_create(slug=slugify(name), defaults={"name": name})
    return JsonResponse({"tag": {"id": tag.id, "name": tag.name, "slug": tag.slug}}, status=201)


@require_http_methods(["DELETE"])
@require_cms_permission("cms.edit")
def admin_blog_tag_detail(request, tag_id):
    tag = BlogTag.objects.filter(id=tag_id).first()
    if not tag:
        return error("Tag not found.", 404)
    tag.delete()
    return JsonResponse({"detail": "Tag deleted."})


# ==============================================================================
# REAL CONTENT PERFORMANCE ANALYTICS APIs
# ==============================================================================


def _analytics_date_window(request):
    rng = (request.GET.get("range") or "30d").lower()
    now = timezone.now()
    if rng == "today":
        start = now.replace(hour=0, minute=0, second=0, microsecond=0)
        end = now
    elif rng == "7d":
        start = now - timedelta(days=7)
        end = now
    elif rng == "90d":
        start = now - timedelta(days=90)
        end = now
    elif rng == "custom":
        sd = parse_date(request.GET.get("start_date") or "")
        ed = parse_date(request.GET.get("end_date") or "")
        start = timezone.make_aware(timezone.datetime.combine(sd, timezone.datetime.min.time())) if sd else (now - timedelta(days=30))
        end = timezone.make_aware(timezone.datetime.combine(ed, timezone.datetime.max.time())) if ed else now
    else:
        start = now - timedelta(days=30)
        end = now
    return start, end


@require_GET
@require_cms_permission("cms.analytics", "cms.view")
def admin_cms_analytics_overview(request):
    start, end = _analytics_date_window(request)
    qs = ContentAnalyticsEvent.objects.filter(created_at__gte=start, created_at__lte=end)
    views_qs = qs.filter(event_type=ContentAnalyticsEvent.EventType.ARTICLE_VIEW)
    eng_avg = qs.filter(event_type=ContentAnalyticsEvent.EventType.ARTICLE_ENGAGEMENT, engagement_seconds__gt=0).aggregate(avg=Avg("engagement_seconds")).get("avg") or 0

    return JsonResponse({
        "total_views": views_qs.count(),
        "unique_daily_visitors": views_qs.values("visitor_hash").distinct().count(),
        "avg_engagement_seconds": round(float(eng_avg), 1),
        "searches": qs.filter(event_type=ContentAnalyticsEvent.EventType.RESOURCE_SEARCH).count(),
        "newsletter_clicks": qs.filter(event_type=ContentAnalyticsEvent.EventType.NEWSLETTER_CLICK).count(),
        "related_clicks": qs.filter(event_type=ContentAnalyticsEvent.EventType.RELATED_CLICK).count(),
        "published_articles": BlogPost.objects.filter(status=ContentPublicationState.PUBLISHED).count(),
    })


@require_GET
@require_cms_permission("cms.analytics", "cms.view")
def admin_cms_analytics_articles(request):
    start, end = _analytics_date_window(request)
    rows = (
        ContentAnalyticsEvent.objects.filter(
            created_at__gte=start,
            created_at__lte=end,
            event_type=ContentAnalyticsEvent.EventType.ARTICLE_VIEW,
            post__isnull=False,
        )
        .values("post_id", "post__title", "post__slug", "post__category__name")
        .annotate(views=Count("id"), unique_visitors=Count("visitor_hash", distinct=True))
        .order_by("-views")[:20]
    )
    return JsonResponse({"results": list(rows)})


@require_GET
@require_cms_permission("cms.analytics", "cms.view")
def admin_cms_analytics_categories(request):
    start, end = _analytics_date_window(request)
    rows = (
        ContentAnalyticsEvent.objects.filter(
            created_at__gte=start,
            created_at__lte=end,
            post__category__isnull=False,
        )
        .values("post__category__name", "post__category__slug")
        .annotate(events=Count("id"))
        .order_by("-events")[:15]
    )
    return JsonResponse({"results": list(rows)})


@require_GET
@require_cms_permission("cms.analytics", "cms.view")
def admin_cms_analytics_timeline(request):
    start, end = _analytics_date_window(request)
    rows = (
        ContentAnalyticsEvent.objects.filter(
            created_at__gte=start,
            created_at__lte=end,
            event_type=ContentAnalyticsEvent.EventType.ARTICLE_VIEW,
        )
        .annotate(day=TruncDate("created_at"))
        .values("day")
        .annotate(views=Count("id"), unique_visitors=Count("visitor_hash", distinct=True))
        .order_by("day")
    )
    return JsonResponse({
        "results": [
            {"date": r["day"].isoformat() if r["day"] else "", "views": r["views"], "unique_visitors": r["unique_visitors"]}
            for r in rows
        ]
    })
