import os
import uuid

from django.core.files.storage import default_storage
from django.db import transaction
from django.db.models import Count, Q
from django.http import JsonResponse
from django.utils.text import slugify
from django.views.decorators.http import require_GET, require_http_methods, require_POST

from .models import Category, Course
from .views import error, json_body, super_admin

ALLOWED_IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".svg"}
ALLOWED_IMAGE_MIMES = {"image/png", "image/jpeg", "image/webp", "image/svg+xml"}
MAX_IMAGE_BYTES = 2 * 1024 * 1024  # 2 MB


def _category_payload(cat: Category, *, courses_count: int | None = None, include_admin: bool = True) -> dict:
    count = courses_count if courses_count is not None else getattr(cat, "annotated_courses_count", cat.courses.count())
    data = {
        "id": cat.pk,
        "name": cat.name,
        "slug": cat.slug,
        "previous_slugs": cat.previous_slugs or [],
        "description": cat.description,
        "image_url": cat.image_url,
        "icon_name": cat.icon_name,
        "display_order": cat.display_order,
        "is_active": cat.is_active,
        "courses_count": count,
        "seo_title": cat.seo_title,
        "seo_description": cat.seo_description,
        "seo_focus_keyword": cat.seo_focus_keyword,
        "canonical_url": cat.canonical_url,
        "og_title": cat.og_title,
        "og_description": cat.og_description,
        "og_image_url": cat.og_image_url,
    }
    if include_admin:
        data["created_at"] = cat.created_at.isoformat()
        data["updated_at"] = cat.updated_at.isoformat()
    return data


@require_http_methods(["GET", "POST"])
@super_admin
def admin_categories_list(request):
    if request.method == "POST":
        data = json_body(request) or {}
        name = str(data.get("name") or "").strip()[:120]
        if not name:
            return error("Category name is required.")

        raw_slug = str(data.get("slug") or "").strip()
        slug = slugify(raw_slug or name)[:140]
        if not slug:
            return error("A valid URL slug is required.")

        if Category.objects.filter(name__iexact=name).exists():
            return error("A category with this name already exists.", 409)
        if Category.objects.filter(slug__iexact=slug).exists():
            return error("A category with this URL slug already exists.", 409)

        cat = Category.objects.create(
            name=name,
            slug=slug,
            description=str(data.get("description") or "").strip(),
            image_url=str(data.get("image_url") or "").strip()[:500],
            icon_name=str(data.get("icon_name") or "folder").strip()[:40],
            display_order=max(0, int(data.get("display_order") or 0)),
            is_active=bool(data.get("is_active", True)),
            seo_title=str(data.get("seo_title") or "").strip()[:160],
            seo_description=str(data.get("seo_description") or "").strip()[:320],
            seo_focus_keyword=str(data.get("seo_focus_keyword") or "").strip()[:120],
            canonical_url=str(data.get("canonical_url") or "").strip()[:500],
            og_title=str(data.get("og_title") or "").strip()[:160],
            og_description=str(data.get("og_description") or "").strip()[:320],
            og_image_url=str(data.get("og_image_url") or "").strip()[:500],
        )
        return JsonResponse({"category": _category_payload(cat, courses_count=0)}, status=201)

    # GET: Search, filter, sort, paginate + real KPIs
    qs = Category.objects.annotate(annotated_courses_count=Count("courses"))
    q = (request.GET.get("q") or "").strip()
    if q:
        qs = qs.filter(Q(name__icontains=q) | Q(slug__icontains=q) | Q(description__icontains=q))

    status_filter = (request.GET.get("status") or "").strip().lower()
    if status_filter == "active":
        qs = qs.filter(is_active=True)
    elif status_filter == "inactive":
        qs = qs.filter(is_active=False)

    sort = (request.GET.get("sort") or "display_order").strip().lower()
    if sort == "name":
        qs = qs.order_by("name")
    elif sort == "newest":
        qs = qs.order_by("-created_at")
    elif sort == "courses":
        qs = qs.order_by("-annotated_courses_count", "name")
    else:
        qs = qs.order_by("display_order", "name")

    try:
        page = max(1, int(request.GET.get("page") or 1))
    except ValueError:
        page = 1
    try:
        page_size = min(100, max(5, int(request.GET.get("page_size") or 15)))
    except ValueError:
        page_size = 15

    total = qs.count()
    offset = (page - 1) * page_size
    results = [_category_payload(c) for c in qs[offset : offset + page_size]]

    total_categories = Category.objects.count()
    active_categories = Category.objects.filter(is_active=True).count()
    total_assigned_courses = Course.objects.filter(category_ref__isnull=False).count()

    return JsonResponse(
        {
            "kpis": {
                "total_categories": total_categories,
                "active_categories": active_categories,
                "inactive_categories": max(0, total_categories - active_categories),
                "total_assigned_courses": total_assigned_courses,
            },
            "total": total,
            "page": page,
            "page_size": page_size,
            "results": results,
        }
    )


@require_http_methods(["GET", "PATCH", "DELETE"])
@super_admin
def admin_category_detail(request, cat_id):
    cat = Category.objects.filter(pk=cat_id).first()
    if cat is None:
        return error("Category not found.", 404)

    if request.method == "GET":
        return JsonResponse({"category": _category_payload(cat)})

    if request.method == "DELETE":
        data = json_body(request) or {}
        reassign_to_id = data.get("reassign_to_id") or request.GET.get("reassign_to_id")
        assigned_count = cat.courses.count()

        if assigned_count > 0:
            if not reassign_to_id or str(reassign_to_id) == str(cat.pk):
                return JsonResponse(
                    {
                        "detail": f"Cannot delete '{cat.name}' because {assigned_count} course(s) are assigned to it. Reassign them first.",
                        "courses_count": assigned_count,
                    },
                    status=409,
                )
            target = Category.objects.filter(pk=reassign_to_id, is_active=True).first()
            if target is None:
                return error("Target active category for reassignment was not found.", 404)

            with transaction.atomic():
                Course.objects.filter(category_ref=cat).update(category_ref=target, category=target.name)
                cat.delete()
            return JsonResponse({"deleted": True, "reassigned_count": assigned_count})

        cat.delete()
        return JsonResponse({"deleted": True, "reassigned_count": 0})

    # PATCH
    data = json_body(request) or {}
    old_name = cat.name
    old_slug = cat.slug

    if "name" in data:
        new_name = str(data["name"] or "").strip()[:120]
        if not new_name:
            return error("Category name cannot be empty.")
        if Category.objects.filter(name__iexact=new_name).exclude(pk=cat.pk).exists():
            return error("A category with this name already exists.", 409)
        cat.name = new_name

    if "slug" in data:
        new_slug = slugify(str(data["slug"] or ""))[:140]
        if not new_slug:
            return error("URL slug cannot be empty.")
        if Category.objects.filter(slug__iexact=new_slug).exclude(pk=cat.pk).exists():
            return error("A category with this URL slug already exists.", 409)
        if new_slug != old_slug:
            prev = list(cat.previous_slugs or [])
            if old_slug not in prev:
                prev.append(old_slug)
            cat.previous_slugs = prev[-10:]
            cat.slug = new_slug

    for field, max_len in (
        ("description", 2000),
        ("image_url", 500),
        ("icon_name", 40),
        ("seo_title", 160),
        ("seo_description", 320),
        ("seo_focus_keyword", 120),
        ("canonical_url", 500),
        ("og_title", 160),
        ("og_description", 320),
        ("og_image_url", 500),
    ):
        if field in data:
            setattr(cat, field, str(data[field] or "").strip()[:max_len])

    if "display_order" in data:
        cat.display_order = max(0, int(data["display_order"] or 0))
    if "is_active" in data:
        cat.is_active = bool(data["is_active"])

    with transaction.atomic():
        cat.save()
        if cat.name != old_name:
            Course.objects.filter(category_ref=cat).update(category=cat.name)

    return JsonResponse({"category": _category_payload(cat)})


@require_POST
@super_admin
def admin_category_toggle_status(request, cat_id):
    cat = Category.objects.filter(pk=cat_id).first()
    if cat is None:
        return error("Category not found.", 404)
    cat.is_active = not cat.is_active
    cat.save(update_fields=["is_active", "updated_at"])
    return JsonResponse({"category": _category_payload(cat)})


@require_POST
@super_admin
def admin_category_upload_image(request):
    file_obj = request.FILES.get("file")
    if file_obj is None:
        return error("No image file uploaded.")
    ext = os.path.splitext(file_obj.name or "")[1].lower()
    if ext not in ALLOWED_IMAGE_EXTS:
        return error("Unsupported image format. Allowed: PNG, JPG, JPEG, WEBP, SVG.")
    if file_obj.content_type and file_obj.content_type.lower() not in ALLOWED_IMAGE_MIMES:
        return error("Invalid image MIME type.")
    if file_obj.size > MAX_IMAGE_BYTES:
        return error("Image size must be 2 MB or less.")

    filename = f"categories/{uuid.uuid4().hex}{ext}"
    saved_path = default_storage.save(filename, file_obj)
    try:
        url = default_storage.url(saved_path)
    except Exception:
        url = f"/media/{saved_path}"
    return JsonResponse({"url": url})


@require_GET
def public_categories_list(request):
    qs = (
        Category.objects.filter(is_active=True)
        .annotate(annotated_courses_count=Count("courses", filter=Q(courses__published=True)))
        .order_by("display_order", "name")
    )
    return JsonResponse(
        {
            "results": [
                _category_payload(c, include_admin=False)
                for c in qs
            ]
        }
    )
