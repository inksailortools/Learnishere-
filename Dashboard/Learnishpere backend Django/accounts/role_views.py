import re

from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Count
from django.http import JsonResponse
from django.utils.text import slugify
from django.views.decorators.http import require_GET, require_http_methods, require_POST

from .models import CustomRole, RoleAuditLog
from .permissions_registry import ALL_PERMISSION_CODES, MODULE_PERMISSIONS

User = get_user_model()


def error(message, status=400):
    return JsonResponse({"detail": message}, status=status)


def json_body(request):
    import json
    try:
        return json.loads(request.body.decode("utf-8") or "{}")
    except Exception:
        return None


def super_admin_required(view_func):
    from functools import wraps

    @wraps(view_func)
    def _wrapped(request, *args, **kwargs):
        if not request.user.is_authenticated:
            return error("Authentication required.", 401)
        if not (request.user.is_superuser or request.user.role == User.Role.SUPER_ADMIN):
            # Check if user has roles.manage or roles.view permission
            if hasattr(request.user, "has_permission") and request.user.has_permission("roles.view"):
                return view_func(request, *args, **kwargs)
            return error("Administrative access required.", 403)
        return view_func(request, *args, **kwargs)

    return _wrapped


def _serialize_role(role, include_users=False):
    data = {
        "id": role.pk,
        "name": role.name,
        "slug": role.slug,
        "description": role.description,
        "is_system_role": role.is_system_role,
        "is_active": role.is_active,
        "permissions": role.permissions,
        "permissions_count": len(role.permissions),
        "user_count": getattr(role, "user_count", role.assigned_users.count()),
        "created_at": role.created_at.isoformat(),
        "updated_at": role.updated_at.isoformat(),
    }
    if include_users:
        data["assigned_users"] = [
            {
                "id": u.id,
                "email": u.email,
                "full_name": u.full_name or u.email,
                "role": u.role,
                "date_joined": u.date_joined.isoformat(),
            }
            for u in role.assigned_users.all()[:50]
        ]
    return data


@require_GET
@super_admin_required
def admin_permissions_registry(request):
    return JsonResponse({
        "modules": MODULE_PERMISSIONS,
        "total_permissions": len(ALL_PERMISSION_CODES),
    })


@require_http_methods(["GET", "POST"])
@super_admin_required
def admin_roles_list(request):
    if request.method == "POST":
        data = json_body(request)
        if data is None:
            return error("Invalid JSON payload.")

        name = str(data.get("name", "")).strip()
        if not name or len(name) > 100:
            return error("Role name must be between 1 and 100 characters.")

        if CustomRole.objects.filter(name__iexact=name).exists():
            return error(f"A role named '{name}' already exists.")

        slug = slugify(name)
        base_slug = slug
        counter = 1
        while CustomRole.objects.filter(slug=slug).exists():
            slug = f"{base_slug}-{counter}"
            counter += 1

        description = str(data.get("description", "")).strip()
        permissions = data.get("permissions") or []
        if not isinstance(permissions, list):
            return error("Permissions must be a list of permission codes.")

        # Filter valid permission codes
        valid_perms = [p for p in permissions if p in ALL_PERMISSION_CODES]
        is_active = bool(data.get("is_active", True))

        role = CustomRole.objects.create(
            name=name,
            slug=slug,
            description=description,
            is_system_role=False,
            is_active=is_active,
            permissions=valid_perms,
        )

        RoleAuditLog.objects.create(
            actor=request.user,
            action="role_created",
            target_role=role,
            details={"name": name, "permissions": valid_perms},
            ip_address=request.META.get("REMOTE_ADDR"),
        )

        return JsonResponse({"role": _serialize_role(role)}, status=201)

    # GET: List roles with user counts
    roles = CustomRole.objects.annotate(user_count=Count("assigned_users")).order_by("is_system_role", "name")
    return JsonResponse({
        "results": [_serialize_role(r) for r in roles],
        "count": len(roles),
    })


@require_http_methods(["GET", "PATCH", "DELETE"])
@super_admin_required
def admin_role_detail(request, role_id):
    role = CustomRole.objects.prefetch_related("assigned_users").filter(pk=role_id).first()
    if not role:
        return error("Role not found.", 404)

    if request.method == "GET":
        return JsonResponse({"role": _serialize_role(role, include_users=True)})

    if request.method == "PATCH":
        data = json_body(request)
        if data is None:
            return error("Invalid payload.")

        changes = {}
        with transaction.atomic():
            if "name" in data and not role.is_system_role:
                new_name = str(data["name"]).strip()
                if not new_name or len(new_name) > 100:
                    return error("Role name must be between 1 and 100 characters.")
                if CustomRole.objects.filter(name__iexact=new_name).exclude(pk=role.pk).exists():
                    return error(f"Role '{new_name}' already exists.")
                if role.name != new_name:
                    changes["name"] = {"from": role.name, "to": new_name}
                    role.name = new_name

            if "description" in data:
                desc = str(data["description"]).strip()
                if role.description != desc:
                    changes["description"] = {"from": role.description, "to": desc}
                    role.description = desc

            if "permissions" in data:
                new_perms = [p for p in data["permissions"] if p in ALL_PERMISSION_CODES]
                if role.is_system_role and role.slug == "super-admin":
                    # Super admin must retain full access
                    new_perms = ALL_PERMISSION_CODES
                changes["permissions"] = {"from": role.permissions, "to": new_perms}
                role.permissions = new_perms

            if "is_active" in data:
                if role.is_system_role and role.slug == "super-admin":
                    return error("The Super Admin system role cannot be deactivated.")
                act = bool(data["is_active"])
                if role.is_active != act:
                    changes["is_active"] = {"from": role.is_active, "to": act}
                    role.is_active = act

            role.save()

            RoleAuditLog.objects.create(
                actor=request.user,
                action="role_updated",
                target_role=role,
                details=changes,
                ip_address=request.META.get("REMOTE_ADDR"),
            )

        return JsonResponse({"role": _serialize_role(role, include_users=True)})

    if request.method == "DELETE":
        if role.is_system_role:
            return error("Protected system roles cannot be deleted.", 400)

        with transaction.atomic():
            assigned_count = role.assigned_users.count()
            if assigned_count > 0:
                # Safely detach users from this role
                role.assigned_users.update(custom_role=None)

            name = role.name
            RoleAuditLog.objects.create(
                actor=request.user,
                action="role_deleted",
                target_role=None,
                details={"deleted_role_name": name, "detached_users_count": assigned_count},
                ip_address=request.META.get("REMOTE_ADDR"),
            )
            role.delete()

        return JsonResponse({"message": f"Role '{name}' was deleted.", "detached_users": assigned_count})


@require_POST
@super_admin_required
def admin_role_duplicate(request, role_id):
    original = CustomRole.objects.filter(pk=role_id).first()
    if not original:
        return error("Role not found.", 404)

    base_name = f"Copy of {original.name}"
    name = base_name
    counter = 1
    while CustomRole.objects.filter(name__iexact=name).exists():
        name = f"{base_name} ({counter})"
        counter += 1

    slug = slugify(name)
    base_slug = slug
    counter = 1
    while CustomRole.objects.filter(slug=slug).exists():
        slug = f"{base_slug}-{counter}"
        counter += 1

    new_role = CustomRole.objects.create(
        name=name,
        slug=slug,
        description=f"Duplicated from {original.name}. {original.description}".strip(),
        is_system_role=False,
        is_active=True,
        permissions=list(original.permissions),
    )

    RoleAuditLog.objects.create(
        actor=request.user,
        action="role_duplicated",
        target_role=new_role,
        details={"source_role": original.name, "new_role": new_role.name},
        ip_address=request.META.get("REMOTE_ADDR"),
    )

    return JsonResponse({
        "message": f"Role '{original.name}' duplicated as '{new_role.name}'.",
        "role": _serialize_role(new_role),
    }, status=201)


@require_POST
@super_admin_required
def admin_user_assign_role(request, user_id):
    target_user = User.objects.filter(pk=user_id).first()
    if not target_user:
        return error("User not found.", 404)

    data = json_body(request)
    if data is None:
        return error("Invalid payload.")

    role_id = data.get("role_id")
    if role_id in (None, ""):
        # Revoke custom role
        old_role_name = target_user.custom_role.name if target_user.custom_role else "None"
        target_user.custom_role = None
        target_user.save(update_fields=("custom_role",))
        RoleAuditLog.objects.create(
            actor=request.user,
            action="user_role_revoked",
            target_user=target_user,
            details={"previous_role": old_role_name},
            ip_address=request.META.get("REMOTE_ADDR"),
        )
        return JsonResponse({"message": f"Role revoked from {target_user.email}."})

    role = CustomRole.objects.filter(pk=role_id, is_active=True).first()
    if not role:
        return error("Active role not found.", 404)

    # Super Admin protection
    if role.slug == "super-admin" and not (request.user.is_superuser or request.user.role == User.Role.SUPER_ADMIN):
        return error("Only Super Administrators can assign the Super Admin role.", 403)

    target_user.custom_role = role
    target_user.save(update_fields=("custom_role",))

    RoleAuditLog.objects.create(
        actor=request.user,
        action="user_role_assigned",
        target_role=role,
        target_user=target_user,
        details={"assigned_role": role.name},
        ip_address=request.META.get("REMOTE_ADDR"),
    )

    return JsonResponse({
        "message": f"Role '{role.name}' assigned to {target_user.email}.",
        "user": {
            "id": target_user.id,
            "email": target_user.email,
            "full_name": target_user.full_name,
            "custom_role": role.name,
        },
    })
