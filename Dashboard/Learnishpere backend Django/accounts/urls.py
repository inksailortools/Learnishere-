from django.urls import path
from . import role_views, views

urlpatterns = [
    path("csrf/", views.csrf_token, name="auth-csrf"),
    path("register/", views.register, name="auth-register"),
    path("login/", views.login_view, name="auth-login"),
    path("google/", views.google_login, name="auth-google"),
    path("google/link/", views.google_link, name="auth-google-link"),
    path("logout/", views.logout_view, name="auth-logout"),
    path("logout-all/", views.logout_all_sessions, name="auth-logout-all"),
    path("change-password/", views.change_password, name="auth-change-password"),
    path("me/", views.me, name="auth-me"),
    path("me/avatar/", views.me_avatar, name="auth-me-avatar"),
    path("avatar/<str:filename>", views.serve_avatar, name="auth-serve-avatar"),
    path("verify-email/", views.verify_email, name="auth-verify-email"),
    path("resend-verification/", views.resend_verification, name="auth-resend-verification"),
    path("forgot-password/", views.forgot_password, name="auth-forgot-password"),
    path("reset-password/", views.reset_password, name="auth-reset-password"),

    # Roles & Permissions
    path("admin/roles/permissions/", role_views.admin_permissions_registry, name="auth-admin-permissions-registry"),
    path("admin/roles/", role_views.admin_roles_list, name="auth-admin-roles-list"),
    path("admin/roles/<int:role_id>/", role_views.admin_role_detail, name="auth-admin-role-detail"),
    path("admin/roles/<int:role_id>/duplicate/", role_views.admin_role_duplicate, name="auth-admin-role-duplicate"),
    path("admin/users/<int:user_id>/assign-role/", role_views.admin_user_assign_role, name="auth-admin-user-assign-role"),
]
