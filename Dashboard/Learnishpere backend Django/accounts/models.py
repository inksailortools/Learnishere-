from django.contrib.auth.models import AbstractUser, BaseUserManager
from django.db import models


class UserManager(BaseUserManager):
    use_in_migrations = True

    def create_user(self, email, password=None, **extra_fields):
        if not email:
            raise ValueError("An email address is required.")
        email = self.normalize_email(email).strip().lower()
        user = self.model(email=email, **extra_fields)
        if password:
            user.set_password(password)
        else:
            user.set_unusable_password()
        user.save(using=self._db)
        return user

    def create_superuser(self, email, password=None, **extra_fields):
        extra_fields.setdefault("role", User.Role.SUPER_ADMIN)
        extra_fields.setdefault("is_staff", True)
        extra_fields.setdefault("is_superuser", True)
        extra_fields.setdefault("is_email_verified", True)
        extra_fields.setdefault("is_active", True)
        if not extra_fields.get("is_staff") or not extra_fields.get("is_superuser"):
            raise ValueError("Superusers must have staff and superuser status.")
        return self.create_user(email, password, **extra_fields)


DEFAULT_NOTIFICATION_PREFERENCES = {
    "course_announcements": True,
    "course_updates": True,
    "learning_reminders": True,
    "achievement_notifications": True,
    "certificate_notifications": True,
    "live_class_reminders": True,
    "assignment_reminders": True,
    "quiz_notifications": True,
    "promotional_notifications": True,
    "security_notifications": True,
    "email_notifications": True,
    "in_app_notifications": True,
    "browser_push_notifications": False,
}


def default_notification_preferences():
    return dict(DEFAULT_NOTIFICATION_PREFERENCES)


class User(AbstractUser):
    class Role(models.TextChoices):
        STUDENT = "student", "Student"
        INSTRUCTOR = "instructor", "Instructor"
        SUPER_ADMIN = "super_admin", "Super Admin"

    username = None
    email = models.EmailField(unique=True)
    pending_email = models.EmailField(blank=True, default="")
    full_name = models.CharField(max_length=200)
    role = models.CharField(max_length=20, choices=Role.choices, default=Role.STUDENT)
    is_email_verified = models.BooleanField(default=False)
    terms_accepted_at = models.DateTimeField(null=True, blank=True)
    google_sub = models.CharField(max_length=255, unique=True, null=True, blank=True)

    # Profile & Learning Preferences
    phone = models.CharField(max_length=32, blank=True, default="")
    country = models.CharField(max_length=100, blank=True, default="")
    timezone = models.CharField(max_length=64, default="UTC")
    preferred_language = models.CharField(max_length=32, default="English")
    bio = models.TextField(blank=True, default="")
    avatar_storage_path = models.CharField(max_length=255, blank=True, default="")
    daily_goal_minutes = models.PositiveSmallIntegerField(default=30)
    weekly_goal_hours = models.PositiveSmallIntegerField(default=5)
    notification_preferences = models.JSONField(default=default_notification_preferences, blank=True)
    session_version = models.PositiveIntegerField(default=1)

    USERNAME_FIELD = "email"
    REQUIRED_FIELDS = []
    objects = UserManager()

    def get_notification_preferences(self):
        prefs = dict(DEFAULT_NOTIFICATION_PREFERENCES)
        if isinstance(self.notification_preferences, dict):
            for key in DEFAULT_NOTIFICATION_PREFERENCES:
                if key in self.notification_preferences and isinstance(self.notification_preferences[key], bool):
                    prefs[key] = self.notification_preferences[key]
        # Security & account notifications are mandatory
        prefs["security_notifications"] = True
        return prefs

    def __str__(self):
        return self.email
