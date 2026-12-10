import re
import uuid
from decimal import Decimal

from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.utils import timezone


class Category(models.Model):
    name = models.CharField(max_length=120, unique=True)
    slug = models.SlugField(max_length=140, unique=True, db_index=True)
    previous_slugs = models.JSONField(default=list, blank=True)
    description = models.TextField(blank=True, default="")
    image_url = models.URLField(max_length=500, blank=True, default="")
    icon_name = models.CharField(max_length=40, blank=True, default="folder")
    display_order = models.PositiveIntegerField(default=0, db_index=True)
    is_active = models.BooleanField(default=True, db_index=True)

    # SEO & Open Graph
    seo_title = models.CharField(max_length=160, blank=True, default="")
    seo_description = models.CharField(max_length=320, blank=True, default="")
    seo_focus_keyword = models.CharField(max_length=120, blank=True, default="")
    canonical_url = models.URLField(max_length=500, blank=True, default="")
    og_title = models.CharField(max_length=160, blank=True, default="")
    og_description = models.CharField(max_length=320, blank=True, default="")
    og_image_url = models.URLField(max_length=500, blank=True, default="")

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("display_order", "name")
        verbose_name_plural = "Categories"

    def __str__(self):
        return self.name


class Course(models.Model):
    class Qualification(models.TextChoices):
        CERTIFICATION = "Certification", "Certification"
        DIPLOMA = "Diploma", "Diploma"
        MASTERS = "Master's", "Master's"
        SHORT_COURSE = "Short course", "Short course"
        MODULE = "Module", "Module"

    slug = models.SlugField(unique=True, max_length=160)
    title = models.CharField(max_length=200)
    category = models.CharField(max_length=120)
    category_ref = models.ForeignKey(
        Category,
        null=True,
        blank=True,
        related_name="courses",
        on_delete=models.PROTECT,
    )
    qualification = models.CharField(max_length=30, choices=Qualification.choices)
    description = models.TextField()
    overview = models.TextField(blank=True)
    cover_image_url = models.URLField(max_length=1000, blank=True)
    duration = models.CharField(max_length=80, blank=True)
    difficulty = models.CharField(max_length=40, blank=True)
    prerequisites = models.TextField(blank=True)
    learning_outcomes = models.JSONField(default=list, blank=True)
    skills = models.JSONField(default=list, blank=True)
    benefits = models.JSONField(default=list, blank=True)
    certificate_information = models.TextField(blank=True)
    editor_data = models.JSONField(default=dict, blank=True)
    instructor_name = models.CharField(max_length=160, blank=True)
    instructor_bio = models.TextField(blank=True)
    instructor_image_url = models.URLField(max_length=1000, blank=True)
    featured = models.BooleanField(default=False)
    published = models.BooleanField(default=False)
    available = models.BooleanField(default=True)
    purchase_eligible = models.BooleanField(default=True)
    selling_price = models.DecimalField(
        max_digits=12, decimal_places=2, null=True, blank=True,
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    list_price = models.DecimalField(
        max_digits=12, decimal_places=2, null=True, blank=True,
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    promotional_price = models.DecimalField(
        max_digits=12, decimal_places=2, null=True, blank=True,
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    promotion_starts_at = models.DateTimeField(null=True, blank=True)
    promotion_ends_at = models.DateTimeField(null=True, blank=True)
    currency = models.CharField(max_length=3, default="INR")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("title",)

    def __str__(self):
        return self.title

    def current_price(self, now=None):
        now = now or timezone.now()
        promotion_active = (
            self.promotional_price is not None
            and (self.promotion_starts_at is None or self.promotion_starts_at <= now)
            and (self.promotion_ends_at is None or self.promotion_ends_at > now)
        )
        return self.promotional_price if promotion_active else self.selling_price

    @property
    def can_purchase(self):
        return (
            self.published
            and self.available
            and self.purchase_eligible
            and self.current_price() is not None
        )

    def clean(self):
        super().clean()
        from django.core.exceptions import ValidationError

        if not re.fullmatch(r"[A-Z]{3}", self.currency):
            raise ValidationError({"currency": "Currency must be a three-letter ISO code."})
        if self.selling_price is not None and self.list_price is not None:
            if self.list_price < self.selling_price:
                raise ValidationError({"list_price": "List price cannot be lower than the selling price."})
        if self.promotional_price is not None:
            if self.selling_price is None:
                raise ValidationError({"promotional_price": "Set a selling price before adding a promotion."})
            if self.promotional_price > self.selling_price:
                raise ValidationError({"promotional_price": "Promotional price cannot exceed the selling price."})
        if self.promotion_starts_at and self.promotion_ends_at:
            if self.promotion_ends_at <= self.promotion_starts_at:
                raise ValidationError({"promotion_ends_at": "Promotion end must be after its start."})


class CourseModule(models.Model):
    course = models.ForeignKey(Course, related_name="modules", on_delete=models.CASCADE)
    title = models.CharField(max_length=200)
    description = models.TextField(blank=True)
    learning_objectives = models.JSONField(default=list, blank=True)
    thumbnail_url = models.URLField(max_length=1000, blank=True)
    position = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ("position", "id")
        constraints = [
            models.UniqueConstraint(fields=("course", "position"), name="unique_course_module_position")
        ]

    def __str__(self):
        return f"{self.course}: {self.title}"


class MuxVideoAsset(models.Model):
    class Status(models.TextChoices):
        WAITING_FOR_UPLOAD = "waiting_for_upload", "Waiting for upload"
        UPLOADING = "uploading", "Uploading"
        PROCESSING = "processing", "Processing"
        READY = "ready", "Ready"
        ERRORED = "errored", "Errored"
        CANCELLED = "cancelled", "Cancelled"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    course = models.ForeignKey(
        Course,
        related_name="mux_videos",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
    )
    uploaded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        related_name="uploaded_mux_videos",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
    )
    upload_id = models.CharField(max_length=120, unique=True, null=True, blank=True)
    asset_id = models.CharField(max_length=120, unique=True, null=True, blank=True)
    playback_id = models.CharField(max_length=120, blank=True)
    playback_policy = models.CharField(max_length=20, default="signed")
    status = models.CharField(
        max_length=32,
        choices=Status.choices,
        default=Status.WAITING_FOR_UPLOAD,
    )
    filename = models.CharField(max_length=255, blank=True)
    file_size = models.BigIntegerField(null=True, blank=True)
    content_type = models.CharField(max_length=100, blank=True)
    duration_seconds = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    aspect_ratio = models.CharField(max_length=32, blank=True)
    max_width = models.PositiveIntegerField(null=True, blank=True)
    max_height = models.PositiveIntegerField(null=True, blank=True)
    thumbnail_time = models.DecimalField(max_digits=8, decimal_places=2, null=True, blank=True)
    error_message = models.TextField(blank=True)
    passthrough = models.CharField(max_length=255, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    ready_at = models.DateTimeField(null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-created_at",)





    def __str__(self):
        return f"{self.filename or self.asset_id or self.upload_id} ({self.status})"

    @property
    def is_ready(self):
        return (
            self.status == self.Status.READY
            and bool(self.asset_id)
            and bool(self.playback_id)
        )


class CourseLesson(models.Model):
    class CompletionRule(models.TextChoices):
        VIEW = "view", "View lesson"
        WATCH = "watch", "Watch video"
        MARK_COMPLETE = "mark_complete", "Mark complete"

    class LessonType(models.TextChoices):
        VIDEO = "video", "Video"
        READING = "reading", "Reading"
        RESOURCE = "resource", "Resource"
        QUIZ = "quiz", "Quiz"
        ASSIGNMENT = "assignment", "Assignment"

    module = models.ForeignKey(CourseModule, related_name="lessons", on_delete=models.CASCADE)
    title = models.CharField(max_length=200)
    description = models.TextField(blank=True)
    lesson_type = models.CharField(max_length=20, choices=LessonType.choices, default=LessonType.VIDEO)
    duration = models.CharField(max_length=40, blank=True)
    position = models.PositiveIntegerField(default=0)
    is_preview = models.BooleanField(default=False)
    is_required = models.BooleanField(default=True)
    download_allowed = models.BooleanField(default=False)
    completion_rule = models.CharField(max_length=20, choices=CompletionRule.choices, default=CompletionRule.MARK_COMPLETE)
    published = models.BooleanField(default=False)
    preview_content = models.TextField(blank=True)
    preview_resource_url = models.URLField(max_length=1000, blank=True)
    protected_resource_url = models.URLField(max_length=1000, blank=True)
    mux_video = models.ForeignKey(
        MuxVideoAsset,
        null=True,
        blank=True,
        related_name="lessons",
        on_delete=models.SET_NULL,
    )

    class Meta:
        ordering = ("position", "id")
        constraints = [
            models.UniqueConstraint(fields=("module", "position"), name="unique_module_lesson_position")
        ]

    def __str__(self):
        return f"{self.module}: {self.title}"


class CourseResourceDocument(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending upload"
        UPLOADED = "uploaded", "Uploaded"
        FAILED = "failed", "Failed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    course = models.ForeignKey(
        Course,
        null=True,
        blank=True,
        related_name="documents",
        on_delete=models.CASCADE,
    )
    lesson = models.ForeignKey(
        CourseLesson,
        null=True,
        blank=True,
        related_name="documents",
        on_delete=models.SET_NULL,
    )
    uploaded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        related_name="uploaded_documents",
        on_delete=models.SET_NULL,
    )
    title = models.CharField(max_length=200)
    filename = models.CharField(max_length=255)
    s3_key = models.CharField(max_length=500, unique=True)
    content_type = models.CharField(max_length=100, default="application/pdf")
    file_size = models.BigIntegerField()
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.PENDING,
    )
    created_at = models.DateTimeField(auto_now_add=True)
    uploaded_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ("-created_at",)





    def __str__(self):
        return f"{self.title} ({self.filename})"



class Coupon(models.Model):
    class DiscountType(models.TextChoices):
        PERCENT = "percent", "Percent"
        FIXED = "fixed", "Fixed amount"

    code = models.CharField(max_length=40, unique=True)
    discount_type = models.CharField(max_length=10, choices=DiscountType.choices)
    discount_value = models.DecimalField(max_digits=10, decimal_places=2, validators=[MinValueValidator(Decimal("0.01"))])
    currency = models.CharField(max_length=3, default="INR")
    starts_at = models.DateTimeField(null=True, blank=True)
    expires_at = models.DateTimeField(null=True, blank=True)
    max_uses = models.PositiveIntegerField(null=True, blank=True)
    max_uses_per_user = models.PositiveIntegerField(null=True, blank=True)
    min_order_amount = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    max_discount_amount = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    applicable_courses = models.ManyToManyField("Course", blank=True, related_name="applicable_coupons")
    applicable_bundles = models.ManyToManyField("CourseBundle", blank=True, related_name="applicable_coupons")
    applicable_categories = models.ManyToManyField("Category", blank=True, related_name="applicable_coupons")
    new_students_only = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)
    is_archived = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("code",)

    def __str__(self):
        return self.code

    def clean(self):
        super().clean()
        self.code = self.code.strip().upper()
        from django.core.exceptions import ValidationError

        if not re.fullmatch(r"[A-Z]{3}", self.currency):
            raise ValidationError({"currency": "Currency must be a three-letter ISO code."})
        if self.discount_type == self.DiscountType.PERCENT and self.discount_value > 100:
            raise ValidationError({"discount_value": "Percentage discounts cannot exceed 100."})


class Order(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        PAID = "paid", "Paid"
        TEST_SUCCESS = "test_success", "Test purchase (no payment collected)"
        FAILED = "failed", "Failed"
        CANCELLED = "cancelled", "Cancelled"
        REFUNDED = "refunded", "Refunded"
        PARTIALLY_REFUNDED = "partially_refunded", "Partially refunded"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    student = models.ForeignKey(settings.AUTH_USER_MODEL, related_name="orders", on_delete=models.PROTECT)
    checkout_key = models.UUIDField(null=True, blank=True)
    request_fingerprint = models.CharField(max_length=64, blank=True)
    status = models.CharField(max_length=24, choices=Status.choices, default=Status.PENDING)
    is_test_purchase = models.BooleanField(default=False)
    currency = models.CharField(max_length=3)
    subtotal = models.DecimalField(max_digits=12, decimal_places=2)
    discount_amount = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0.00"))
    tax_rate = models.DecimalField(max_digits=6, decimal_places=3, default=Decimal("0.000"))
    tax_amount = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0.00"))
    total_amount = models.DecimalField(max_digits=12, decimal_places=2)
    coupon = models.ForeignKey(Coupon, null=True, blank=True, on_delete=models.SET_NULL)
    coupon_code = models.CharField(max_length=40, blank=True)
    bundle = models.ForeignKey(
        "CourseBundle",
        null=True,
        blank=True,
        related_name="orders",
        on_delete=models.PROTECT,
    )
    terms_accepted_at = models.DateTimeField()
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    paid_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ("-created_at",)




        constraints = [
            models.UniqueConstraint(
                fields=("student", "checkout_key"),
                condition=models.Q(checkout_key__isnull=False),
                name="unique_student_checkout_key",
            )
        ]

    def __str__(self):
        return f"{self.id} · {self.student.email}"


class CouponRedemption(models.Model):
    coupon = models.ForeignKey(Coupon, related_name="redemptions", on_delete=models.CASCADE)
    student = models.ForeignKey(settings.AUTH_USER_MODEL, related_name="coupon_redemptions", on_delete=models.PROTECT)
    order = models.ForeignKey(Order, related_name="coupon_redemptions", on_delete=models.CASCADE)
    discount_amount = models.DecimalField(max_digits=12, decimal_places=2)
    order_total = models.DecimalField(max_digits=12, decimal_places=2)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)
        constraints = [
            models.UniqueConstraint(fields=("coupon", "order"), name="unique_coupon_order_redemption"),
        ]

    def __str__(self):
        return f"{self.coupon.code} -> {self.order_id}"


class CouponAuditLog(models.Model):
    coupon = models.ForeignKey(Coupon, related_name="audit_logs", on_delete=models.CASCADE)
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL)
    action = models.CharField(max_length=50)
    details = models.JSONField(default=dict, blank=True)
    ip_address = models.GenericIPAddressField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)



class OrderItem(models.Model):
    order = models.ForeignKey(Order, related_name="items", on_delete=models.CASCADE)
    course = models.ForeignKey(Course, related_name="order_items", on_delete=models.PROTECT)
    course_title = models.CharField(max_length=200)
    unit_price = models.DecimalField(max_digits=12, decimal_places=2)
    list_price = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    currency = models.CharField(max_length=3)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=("order", "course"), name="unique_course_per_order")
        ]


class Payment(models.Model):
    class Status(models.TextChoices):
        CREATED = "created", "Created"
        AUTHORIZED = "authorized", "Authorized"
        CAPTURED = "captured", "Captured"
        TEST_SUCCESS = "test_success", "Test success"
        FAILED = "failed", "Failed"
        REFUNDED = "refunded", "Refunded"

    order = models.OneToOneField(Order, related_name="payment", on_delete=models.PROTECT)
    provider = models.CharField(max_length=20, default="razorpay")
    provider_order_id = models.CharField(max_length=100, unique=True)
    provider_payment_id = models.CharField(max_length=100, unique=True, null=True, blank=True)
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.CREATED)
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    currency = models.CharField(max_length=3)
    failure_reason = models.CharField(max_length=500, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"{self.provider_order_id} · {self.status}"


class Enrollment(models.Model):
    student = models.ForeignKey(settings.AUTH_USER_MODEL, related_name="enrollments", on_delete=models.PROTECT)
    course = models.ForeignKey(Course, related_name="enrollments", on_delete=models.PROTECT)
    order_item = models.OneToOneField(OrderItem, null=True, blank=True, related_name="enrollment", on_delete=models.PROTECT)
    enrolled_at = models.DateTimeField(auto_now_add=True)
    active = models.BooleanField(default=True)

    class Meta:
        ordering = ("-enrolled_at",)
        constraints = [
            models.UniqueConstraint(fields=("student", "course"), name="unique_student_course_enrollment")
        ]

    def __str__(self):
        return f"{self.student.email} · {self.course.title}"


class LessonProgress(models.Model):
    student = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        related_name="lesson_progress",
        on_delete=models.CASCADE,
    )
    enrollment = models.ForeignKey(
        Enrollment,
        related_name="lesson_progress",
        on_delete=models.CASCADE,
    )
    lesson = models.ForeignKey(
        CourseLesson,
        related_name="student_progress",
        on_delete=models.CASCADE,
    )
    last_watched_position = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        default=Decimal("0.00"),
    )
    total_watch_time = models.PositiveIntegerField(default=0)
    completion_percentage = models.PositiveSmallIntegerField(default=0)
    completed = models.BooleanField(default=False)
    completed_at = models.DateTimeField(null=True, blank=True)
    quiz_score = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True)
    quiz_passed = models.BooleanField(default=False)
    last_watched_at = models.DateTimeField(auto_now=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-last_watched_at",)
        constraints = [
            models.UniqueConstraint(
                fields=("student", "lesson"),
                name="unique_student_lesson_progress",
            )
        ]

    def __str__(self):
        return f"{self.student.email} · {self.lesson.title} ({self.completion_percentage}%)"


class VideoAuditLog(models.Model):
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        related_name="video_audit_logs",
        on_delete=models.SET_NULL,
    )
    action = models.CharField(max_length=80)
    mux_video = models.ForeignKey(
        MuxVideoAsset,
        null=True,
        blank=True,
        related_name="audit_logs",
        on_delete=models.SET_NULL,
    )
    lesson = models.ForeignKey(
        CourseLesson,
        null=True,
        blank=True,
        related_name="video_audit_logs",
        on_delete=models.SET_NULL,
    )
    details = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)







class Refund(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        PROCESSED = "processed", "Processed"
        FAILED = "failed", "Failed"

    order = models.ForeignKey(Order, related_name="refunds", on_delete=models.PROTECT)
    provider_refund_id = models.CharField(max_length=100, unique=True, null=True, blank=True)
    amount = models.DecimalField(max_digits=12, decimal_places=2, validators=[MinValueValidator(Decimal("0.01"))])
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.PENDING)
    reason = models.CharField(max_length=500, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    processed_at = models.DateTimeField(null=True, blank=True)


class WebhookEvent(models.Model):
    event_id = models.CharField(max_length=255, unique=True)
    event_type = models.CharField(max_length=100)
    processed_at = models.DateTimeField(auto_now_add=True)


class StudentDailyActivity(models.Model):
    student = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        related_name="daily_activities",
        on_delete=models.CASCADE,
    )
    date = models.DateField(default=timezone.localdate)
    watch_time_seconds = models.PositiveIntegerField(default=0)
    lessons_completed = models.PositiveIntegerField(default=0)
    last_active_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-date",)
        constraints = [
            models.UniqueConstraint(
                fields=("student", "date"),
                name="unique_student_daily_activity",
            )
        ]

    def __str__(self):
        return f"{self.student.email} · {self.date} ({self.watch_time_seconds}s, {self.lessons_completed} lessons)"


class AchievementDefinition(models.Model):
    class Category(models.TextChoices):
        CONSISTENCY = "consistency", "Learning consistency"
        COURSE_COMPLETION = "course_completion", "Course completion"
        LESSON_COMPLETION = "lesson_completion", "Lesson completion"
        STUDY_TIME = "study_time", "Study time"
        QUIZ_PERFORMANCE = "quiz_performance", "Quiz performance"
        MILESTONE = "milestone", "Learning milestones"
        STREAK = "streak", "Learning streaks"

    class CriteriaType(models.TextChoices):
        LESSONS_COMPLETED = "lessons_completed", "Completed lessons count"
        COURSES_ENROLLED = "courses_enrolled", "Enrolled courses count"
        COURSES_COMPLETED = "courses_completed", "Completed courses count"
        STUDY_MINUTES = "study_minutes", "Verified study minutes"
        STREAK_DAYS = "streak_days", "Consecutive streak days"
        QUIZZES_PASSED = "quizzes_passed", "Passed quizzes count"
        PERFECT_QUIZ = "perfect_quiz", "Perfect quiz scores (100%)"

    class Rarity(models.TextChoices):
        COMMON = "common", "Common"
        RARE = "rare", "Rare"
        EPIC = "epic", "Epic"
        LEGENDARY = "legendary", "Legendary"

    slug = models.SlugField(unique=True, max_length=100)
    title = models.CharField(max_length=120)
    description = models.TextField()
    category = models.CharField(max_length=32, choices=Category.choices, default=Category.MILESTONE)
    criteria_type = models.CharField(max_length=32, choices=CriteriaType.choices)
    threshold = models.PositiveIntegerField(default=1, validators=[MinValueValidator(1)])
    points = models.PositiveIntegerField(default=100)
    rarity = models.CharField(max_length=20, choices=Rarity.choices, default=Rarity.COMMON)
    icon_name = models.CharField(max_length=40, default="award")
    is_active = models.BooleanField(default=True)
    display_order = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("display_order", "id")

    def __str__(self):
        return f"{self.title} ({self.criteria_type} >= {self.threshold})"


class StudentAchievement(models.Model):
    student = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        related_name="achievements",
        on_delete=models.CASCADE,
    )
    achievement = models.ForeignKey(
        AchievementDefinition,
        related_name="student_records",
        on_delete=models.CASCADE,
    )
    current_progress = models.PositiveIntegerField(default=0)
    target_value = models.PositiveIntegerField(default=1)
    earned = models.BooleanField(default=False)
    earned_at = models.DateTimeField(null=True, blank=True)
    notified_at = models.DateTimeField(null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-earned", "achievement__display_order", "achievement__id")
        constraints = [
            models.UniqueConstraint(
                fields=("student", "achievement"),
                name="unique_student_achievement",
            )
        ]

    def __str__(self):
        state = "Earned" if self.earned else f"{self.current_progress}/{self.target_value}"
        return f"{self.student.email} · {self.achievement.title} ({state})"


class StudentNotification(models.Model):
    class Kind(models.TextChoices):
        ACHIEVEMENT = "achievement", "Achievement"
        CERTIFICATE = "certificate", "Certificate"
        COURSE = "course", "Course"
        LIVE_CLASS = "live_class", "Live Class"
        PAYMENT = "payment", "Payment"
        SECURITY = "security", "Security"
        SYSTEM = "system", "System"

    student = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        related_name="notifications",
        on_delete=models.CASCADE,
    )
    campaign = models.ForeignKey(
        "NotificationCampaign",
        null=True,
        blank=True,
        related_name="in_app_notifications",
        on_delete=models.SET_NULL,
    )
    kind = models.CharField(max_length=24, choices=Kind.choices, default=Kind.SYSTEM)
    category = models.CharField(max_length=40, blank=True, default="general")
    priority = models.CharField(max_length=20, blank=True, default="normal")
    title = models.CharField(max_length=200)
    message = models.TextField()
    icon = models.CharField(max_length=40, blank=True, default="bell")
    action_url = models.CharField(max_length=300, blank=True, default="")
    metadata = models.JSONField(default=dict, blank=True)
    dedupe_key = models.CharField(max_length=160, blank=True, default="", db_index=True)
    is_read = models.BooleanField(default=False)
    read_at = models.DateTimeField(null=True, blank=True)
    clicked_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)




        indexes = [
            models.Index(fields=("student", "is_read", "-created_at")),
        ]

    def __str__(self):
        return f"{self.student.email} · {self.title}"


class Certificate(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        ISSUED = "issued", "Issued"
        FAILED = "failed", "Failed"
        REVOKED = "revoked", "Revoked"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    student = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        related_name="certificates",
        on_delete=models.PROTECT,
    )
    course = models.ForeignKey(
        Course,
        related_name="certificates",
        on_delete=models.PROTECT,
    )
    enrollment = models.OneToOneField(
        Enrollment,
        related_name="certificate",
        on_delete=models.PROTECT,
    )
    certificate_number = models.CharField(max_length=40, unique=True, db_index=True)
    verification_token = models.CharField(max_length=64, unique=True, db_index=True)
    student_name_snapshot = models.CharField(max_length=200)
    course_title_snapshot = models.CharField(max_length=200)
    qualification_snapshot = models.CharField(max_length=80, blank=True, default="")
    issuer_name = models.CharField(max_length=160, default="LearnIsphere")
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.PENDING)
    s3_key = models.CharField(max_length=500, blank=True, default="")
    local_storage_path = models.CharField(max_length=500, blank=True, default="")
    pdf_size_bytes = models.PositiveIntegerField(default=0)
    generation_error = models.TextField(blank=True, default="")
    completion_date = models.DateTimeField()
    issued_at = models.DateTimeField(null=True, blank=True)
    revoked_at = models.DateTimeField(null=True, blank=True)
    revoked_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        related_name="revoked_certificates",
        on_delete=models.SET_NULL,
    )
    revocation_reason = models.CharField(max_length=500, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-issued_at", "-created_at")
        constraints = [
            models.UniqueConstraint(
                fields=("student", "course"),
                name="unique_student_course_certificate",
            )
        ]

    def __str__(self):
        return f"{self.certificate_number} · {self.student_name_snapshot} · {self.status}"


class CertificateAuditLog(models.Model):
    certificate = models.ForeignKey(
        Certificate,
        related_name="audit_logs",
        on_delete=models.CASCADE,
    )
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        related_name="certificate_audit_logs",
        on_delete=models.SET_NULL,
    )
    action = models.CharField(max_length=60)
    details = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)




class LiveClass(models.Model):
    class Status(models.TextChoices):
        ACTIVE = "active", "Active"
        PAUSED = "paused", "Paused"
        ARCHIVED = "archived", "Archived"

    class Visibility(models.TextChoices):
        ENROLLED = "enrolled", "Enrolled students"
        PUBLIC_PREVIEW = "public_preview", "Course preview"
        PRIVATE = "private", "Private invite"

    title = models.CharField(max_length=200)
    description = models.TextField(blank=True)
    course = models.ForeignKey(
        Course,
        related_name="live_classes",
        on_delete=models.PROTECT,
    )
    instructor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        related_name="instructed_live_classes",
        on_delete=models.PROTECT,
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        related_name="created_live_classes",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
    )
    category = models.CharField(max_length=80, blank=True, default="Live workshop")
    timezone = models.CharField(max_length=64, default="Asia/Kolkata")
    duration_minutes = models.PositiveIntegerField(default=60, validators=[MinValueValidator(5)])
    recurrence_rule = models.CharField(max_length=120, blank=True, default="")
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.ACTIVE)
    visibility = models.CharField(max_length=20, choices=Visibility.choices, default=Visibility.ENROLLED)
    max_participants = models.PositiveIntegerField(default=100, validators=[MinValueValidator(1)])
    allow_student_camera = models.BooleanField(default=True)
    allow_student_microphone = models.BooleanField(default=True)
    allow_student_chat = models.BooleanField(default=True)
    allow_screen_sharing = models.BooleanField(default=False)
    recording_enabled = models.BooleanField(default=True)
    attendance_threshold_pct = models.PositiveSmallIntegerField(default=60)
    min_attendance_minutes = models.PositiveSmallIntegerField(default=10)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-created_at",)



    def __str__(self):
        return f"{self.title} ({self.course.title})"


class LiveSession(models.Model):
    class Status(models.TextChoices):
        SCHEDULED = "scheduled", "Scheduled"
        LIVE = "live", "Live"
        COMPLETED = "completed", "Completed"
        CANCELLED = "cancelled", "Cancelled"
        RESCHEDULED = "rescheduled", "Rescheduled"
        FAILED = "failed", "Failed"

    class RecordingStatus(models.TextChoices):
        NONE = "none", "None"
        PENDING = "pending", "Pending"
        PROCESSING = "processing", "Processing"
        AVAILABLE = "available", "Available"
        UNAVAILABLE = "unavailable", "Unavailable"
        FAILED = "failed", "Failed"

    live_class = models.ForeignKey(
        LiveClass,
        related_name="sessions",
        on_delete=models.CASCADE,
    )
    scheduled_start = models.DateTimeField(db_index=True)
    scheduled_end = models.DateTimeField()
    actual_start = models.DateTimeField(null=True, blank=True)
    actual_end = models.DateTimeField(null=True, blank=True)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.SCHEDULED, db_index=True)
    provider = models.CharField(max_length=32, default="livekit")
    provider_room_id = models.CharField(max_length=160, unique=True, db_index=True)
    recording_status = models.CharField(
        max_length=20,
        choices=RecordingStatus.choices,
        default=RecordingStatus.NONE,
    )
    cancellation_reason = models.CharField(max_length=500, blank=True, default="")
    ended_by = models.CharField(max_length=24, blank=True, default="")
    end_reason = models.CharField(max_length=500, blank=True, default="")
    join_window_minutes = models.PositiveSmallIntegerField(default=15)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("scheduled_start",)
        indexes = [
            models.Index(fields=("status", "scheduled_start")),
        ]

    def __str__(self):
        return f"{self.live_class.title} · {self.scheduled_start.isoformat()} ({self.status})"


class LiveClassAttendance(models.Model):
    class AttendanceStatus(models.TextChoices):
        PRESENT = "present", "Present"
        LATE = "late", "Late"
        PARTIAL = "partial", "Partial Attendance"
        ABSENT = "absent", "Absent"

    session = models.ForeignKey(
        LiveSession,
        related_name="attendances",
        on_delete=models.CASCADE,
    )
    student = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        related_name="live_attendances",
        on_delete=models.CASCADE,
    )
    joined_at = models.DateTimeField(null=True, blank=True)
    last_seen_at = models.DateTimeField(null=True, blank=True)
    left_at = models.DateTimeField(null=True, blank=True)
    total_verified_attendance_seconds = models.PositiveIntegerField(default=0)
    attendance_status = models.CharField(
        max_length=20,
        choices=AttendanceStatus.choices,
        default=AttendanceStatus.ABSENT,
    )
    attendance_percentage = models.PositiveSmallIntegerField(default=0)
    eligible = models.BooleanField(default=False)
    join_count = models.PositiveIntegerField(default=0)
    currently_connected = models.BooleanField(default=False)
    corrected_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        related_name="corrected_live_attendances",
        on_delete=models.SET_NULL,
    )
    correction_note = models.CharField(max_length=300, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-updated_at",)
        constraints = [
            models.UniqueConstraint(
                fields=("session", "student"),
                name="unique_session_student_attendance",
            )
        ]


class LiveClassReminder(models.Model):
    class ReminderType(models.TextChoices):
        H24 = "24h", "24 hours before"
        H1 = "1h", "1 hour before"
        M15 = "15m", "15 minutes before"

    class NotificationStatus(models.TextChoices):
        PENDING = "pending", "Pending"
        SENT = "sent", "Sent"
        FAILED = "failed", "Failed"
        CANCELLED = "cancelled", "Cancelled"

    student = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        related_name="live_reminders",
        on_delete=models.CASCADE,
    )
    session = models.ForeignKey(
        LiveSession,
        related_name="reminders",
        on_delete=models.CASCADE,
    )
    reminder_type = models.CharField(max_length=12, choices=ReminderType.choices, default=ReminderType.M15)
    scheduled_notification_time = models.DateTimeField(db_index=True)
    notification_status = models.CharField(
        max_length=16,
        choices=NotificationStatus.choices,
        default=NotificationStatus.PENDING,
    )
    sent_at = models.DateTimeField(null=True, blank=True)
    error_message = models.CharField(max_length=300, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("scheduled_notification_time",)
        constraints = [
            models.UniqueConstraint(
                fields=("student", "session", "reminder_type"),
                name="unique_student_session_reminder",
            )
        ]


class LiveRecording(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        PROCESSING = "processing", "Processing"
        READY = "ready", "Ready"
        FAILED = "failed", "Failed"
        REVOKED = "revoked", "Revoked"

    session = models.ForeignKey(
        LiveSession,
        related_name="recordings",
        on_delete=models.CASCADE,
    )
    provider = models.CharField(max_length=32, default="livekit")
    provider_recording_id = models.CharField(max_length=160, unique=True, null=True, blank=True)
    mux_video = models.ForeignKey(
        MuxVideoAsset,
        null=True,
        blank=True,
        related_name="live_recordings",
        on_delete=models.SET_NULL,
    )
    recording_status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING)
    duration_seconds = models.PositiveIntegerField(default=0)
    storage_reference = models.CharField(max_length=500, blank=True, default="")
    processing_error = models.TextField(blank=True, default="")
    revoked_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-created_at",)




class LiveClassAuditLog(models.Model):
    live_class = models.ForeignKey(
        LiveClass,
        null=True,
        blank=True,
        related_name="audit_logs",
        on_delete=models.CASCADE,
    )
    session = models.ForeignKey(
        LiveSession,
        null=True,
        blank=True,
        related_name="audit_logs",
        on_delete=models.CASCADE,
    )
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        related_name="live_class_audit_logs",
        on_delete=models.SET_NULL,
    )
    action = models.CharField(max_length=60)
    details = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)




class NotificationCampaign(models.Model):
    class Category(models.TextChoices):
        GENERAL = "general", "General Announcement"
        COURSE = "course", "Course Announcement"
        ACADEMIC = "academic", "Academic Announcement"
        LIVE_CLASS = "live_class", "Live Class Announcement"
        ASSIGNMENT = "assignment", "Assignment Announcement"
        QUIZ = "quiz", "Quiz / Examination Announcement"
        PAYMENT = "payment", "Payment Announcement"
        CERTIFICATE = "certificate", "Certificate Announcement"
        SYSTEM = "system", "System Announcement"
        EMERGENCY = "emergency", "Emergency Announcement"

    class Priority(models.TextChoices):
        NORMAL = "normal", "Normal"
        IMPORTANT = "important", "Important"
        URGENT = "urgent", "Urgent"
        CRITICAL = "critical", "Critical"

    class Status(models.TextChoices):
        DRAFT = "draft", "Draft"
        SCHEDULED = "scheduled", "Scheduled"
        PROCESSING = "processing", "Processing"
        SENT = "sent", "Sent"
        PARTIALLY_DELIVERED = "partially_delivered", "Partially Delivered"
        FAILED = "failed", "Failed"
        CANCELLED = "cancelled", "Cancelled"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    title = models.CharField(max_length=220)
    message_html = models.TextField()
    plain_text = models.TextField(blank=True, default="")
    category = models.CharField(max_length=32, choices=Category.choices, default=Category.GENERAL, db_index=True)
    priority = models.CharField(max_length=20, choices=Priority.choices, default=Priority.NORMAL, db_index=True)
    is_announcement = models.BooleanField(default=True, db_index=True)
    is_automated = models.BooleanField(default=False, db_index=True)
    event_key = models.CharField(max_length=80, blank=True, default="", db_index=True)
    banner_image_url = models.URLField(max_length=500, blank=True, default="")
    thumbnail_url = models.URLField(max_length=500, blank=True, default="")
    attachments = models.JSONField(default=list, blank=True)
    action_url = models.CharField(max_length=300, blank=True, default="")
    action_label = models.CharField(max_length=80, blank=True, default="")
    channels = models.JSONField(default=list, blank=True)
    audience_type = models.CharField(max_length=60, default="all_students", db_index=True)
    audience_filters = models.JSONField(default=dict, blank=True)
    status = models.CharField(max_length=24, choices=Status.choices, default=Status.DRAFT, db_index=True)
    scheduled_at = models.DateTimeField(null=True, blank=True, db_index=True)
    timezone_name = models.CharField(max_length=64, default="UTC")
    sent_at = models.DateTimeField(null=True, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        related_name="notification_campaigns",
        on_delete=models.SET_NULL,
    )
    idempotency_key = models.CharField(max_length=140, blank=True, default="", db_index=True)
    total_recipients = models.PositiveIntegerField(default=0)
    delivered_count = models.PositiveIntegerField(default=0)
    failed_count = models.PositiveIntegerField(default=0)
    read_count = models.PositiveIntegerField(default=0)
    click_count = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-created_at",)


        indexes = [
            models.Index(fields=("status", "scheduled_at")),
            models.Index(fields=("created_by", "-created_at")),
        ]

    def __str__(self):
        return f"{self.title} ({self.status})"


class NotificationDelivery(models.Model):
    class Channel(models.TextChoices):
        IN_APP = "in_app", "In-App"
        EMAIL = "email", "Email"
        PUSH = "push", "Browser Push"

    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        QUEUED = "queued", "Queued"
        PROCESSING = "processing", "Processing"
        DELIVERED = "delivered", "Delivered"
        READ = "read", "Read"
        FAILED = "failed", "Failed"
        BOUNCED = "bounced", "Bounced"
        CANCELLED = "cancelled", "Cancelled"

    campaign = models.ForeignKey(
        NotificationCampaign,
        related_name="deliveries",
        on_delete=models.CASCADE,
    )
    recipient = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        related_name="notification_deliveries",
        on_delete=models.CASCADE,
    )
    channel = models.CharField(max_length=16, choices=Channel.choices, db_index=True)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING, db_index=True)
    provider_message_id = models.CharField(max_length=160, blank=True, default="")
    failure_reason = models.CharField(max_length=500, blank=True, default="")
    retry_count = models.PositiveSmallIntegerField(default=0)
    last_retry_at = models.DateTimeField(null=True, blank=True)
    delivered_at = models.DateTimeField(null=True, blank=True)
    read_at = models.DateTimeField(null=True, blank=True)
    clicked_at = models.DateTimeField(null=True, blank=True)
    metadata = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-created_at",)


        constraints = [
            models.UniqueConstraint(
                fields=("campaign", "recipient", "channel"),
                name="unique_campaign_recipient_channel",
            )
        ]
        indexes = [
            models.Index(fields=("status", "channel")),
        ]


class NotificationTemplate(models.Model):
    key = models.CharField(max_length=80, unique=True)
    name = models.CharField(max_length=160)
    category = models.CharField(max_length=32, default=NotificationCampaign.Category.GENERAL)
    subject_template = models.CharField(max_length=220)
    body_html_template = models.TextField()
    variables = models.JSONField(default=list, blank=True)
    is_active = models.BooleanField(default=True)
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
    )
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("name",)


class NotificationSettings(models.Model):
    default_channels = models.JSONField(default=list, blank=True)
    default_reminder_intervals = models.JSONField(default=list, blank=True)
    retention_days = models.PositiveIntegerField(default=365)
    max_retries = models.PositiveSmallIntegerField(default=3)
    retry_backoff_seconds = models.PositiveIntegerField(default=60)
    allow_instructor_announcements = models.BooleanField(default=True)
    updated_at = models.DateTimeField(auto_now=True)


class PushSubscription(models.Model):
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        related_name="push_subscriptions",
        on_delete=models.CASCADE,
    )
    endpoint = models.TextField()
    p256dh = models.CharField(max_length=255, blank=True, default="")
    auth = models.CharField(max_length=255, blank=True, default="")
    user_agent = models.CharField(max_length=255, blank=True, default="")
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=("user", "endpoint"), name="unique_user_push_endpoint")
        ]


class NotificationAuditLog(models.Model):
    campaign = models.ForeignKey(
        NotificationCampaign,
        null=True,
        blank=True,
        related_name="audit_logs",
        on_delete=models.CASCADE,
    )
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
    )
    action = models.CharField(max_length=60)
    details = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)




class InstructorProfile(models.Model):
    class InvitationStatus(models.TextChoices):
        PENDING = "pending", "Invitation Pending"
        ACCEPTED = "accepted", "Active"
        EXPIRED = "expired", "Invitation Expired"
        CANCELLED = "cancelled", "Cancelled"

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        related_name="instructor_profile",
        on_delete=models.CASCADE,
    )
    phone = models.CharField(max_length=32, blank=True, default="")
    specialization = models.CharField(max_length=160, blank=True, default="")
    qualifications = models.CharField(max_length=250, blank=True, default="")
    years_experience = models.PositiveSmallIntegerField(default=0)
    expertise = models.JSONField(default=list, blank=True)
    designation = models.CharField(max_length=120, blank=True, default="Instructor")
    invitation_status = models.CharField(
        max_length=20,
        choices=InvitationStatus.choices,
        default=InvitationStatus.ACCEPTED,
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"InstructorProfile({self.user.email})"


class CourseInstructorAssignment(models.Model):
    class Role(models.TextChoices):
        PRIMARY = "primary", "Primary Instructor"
        CO_INSTRUCTOR = "co_instructor", "Additional Instructor"

    course = models.ForeignKey(
        Course,
        related_name="instructor_assignments",
        on_delete=models.CASCADE,
    )
    instructor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        related_name="course_assignments",
        on_delete=models.CASCADE,
    )
    role = models.CharField(max_length=20, choices=Role.choices, default=Role.PRIMARY)
    assigned_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        related_name="assigned_instructor_courses",
        on_delete=models.SET_NULL,
    )
    is_active = models.BooleanField(default=True, db_index=True)
    assigned_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-assigned_at",)
        constraints = [
            models.UniqueConstraint(
                fields=("course", "instructor"),
                name="unique_course_instructor_assignment",
            )
        ]


class InstructorInvitation(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        ACCEPTED = "accepted", "Accepted"
        EXPIRED = "expired", "Expired"
        CANCELLED = "cancelled", "Cancelled"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    instructor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        related_name="instructor_invitations",
        on_delete=models.CASCADE,
    )
    token_hash = models.CharField(max_length=128, unique=True, db_index=True)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING, db_index=True)
    expires_at = models.DateTimeField()
    accepted_at = models.DateTimeField(null=True, blank=True)
    invited_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        related_name="sent_instructor_invitations",
        on_delete=models.SET_NULL,
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)




class InstructorAuditLog(models.Model):
    instructor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        related_name="instructor_audit_logs",
        on_delete=models.SET_NULL,
    )
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        related_name="performed_instructor_audits",
        on_delete=models.SET_NULL,
    )
    action = models.CharField(max_length=60)
    details = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)







class CourseBundle(models.Model):
    class Status(models.TextChoices):
        DRAFT = "draft", "Draft"
        PUBLISHED = "published", "Published"
        SCHEDULED = "scheduled", "Scheduled"
        UNPUBLISHED = "unpublished", "Unpublished"
        ARCHIVED = "archived", "Archived"

    name = models.CharField(max_length=200)
    slug = models.SlugField(max_length=220, unique=True)
    previous_slugs = models.JSONField(default=list, blank=True)
    short_description = models.CharField(max_length=320, blank=True)
    full_description = models.TextField(blank=True)
    thumbnail_url = models.CharField(max_length=500, blank=True)
    banner_image_url = models.CharField(max_length=500, blank=True)
    badge_label = models.CharField(max_length=60, blank=True)
    display_order = models.PositiveIntegerField(default=0)
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.DRAFT,
        db_index=True,
    )
    featured = models.BooleanField(default=False, db_index=True)
    scheduled_publish_at = models.DateTimeField(null=True, blank=True, db_index=True)
    published_at = models.DateTimeField(null=True, blank=True)

    bundle_price = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        null=True,
        blank=True,
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    promotional_price = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        null=True,
        blank=True,
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    offer_starts_at = models.DateTimeField(null=True, blank=True)
    offer_ends_at = models.DateTimeField(null=True, blank=True)
    currency = models.CharField(max_length=3, default="INR")
    allow_higher_than_individual = models.BooleanField(default=False)

    # SEO & Open Graph
    seo_title = models.CharField(max_length=160, blank=True)
    seo_description = models.CharField(max_length=320, blank=True)
    seo_focus_keyword = models.CharField(max_length=120, blank=True)
    canonical_url = models.CharField(max_length=500, blank=True)
    og_title = models.CharField(max_length=160, blank=True)
    og_description = models.CharField(max_length=320, blank=True)
    og_image_url = models.CharField(max_length=500, blank=True)

    courses = models.ManyToManyField(
        Course,
        through="BundleCourse",
        related_name="bundles",
        blank=True,
    )

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("display_order", "-updated_at", "name")
        indexes = [
            models.Index(fields=("status", "featured")),
            models.Index(fields=("status", "scheduled_publish_at")),
        ]

    def __str__(self):
        return self.name

    def active_price(self, now=None):
        now = now or timezone.now()
        promo_active = (
            self.promotional_price is not None
            and (self.offer_starts_at is None or self.offer_starts_at <= now)
            and (self.offer_ends_at is None or self.offer_ends_at > now)
        )
        return self.promotional_price if promo_active else self.bundle_price


class BundleCourse(models.Model):
    bundle = models.ForeignKey(
        CourseBundle,
        related_name="bundle_courses",
        on_delete=models.CASCADE,
    )
    course = models.ForeignKey(
        Course,
        related_name="bundle_memberships",
        on_delete=models.PROTECT,
    )
    display_order = models.PositiveIntegerField(default=0)
    added_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("display_order", "id")
        constraints = [
            models.UniqueConstraint(
                fields=("bundle", "course"),
                name="unique_course_per_bundle",
            )
        ]

    def __str__(self):
        return f"{self.bundle.name} -> {self.course.title}"


class BundlePurchase(models.Model):
    order = models.OneToOneField(
        Order,
        related_name="bundle_purchase",
        on_delete=models.PROTECT,
    )
    bundle = models.ForeignKey(
        CourseBundle,
        related_name="purchases",
        on_delete=models.PROTECT,
    )
    student = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        related_name="bundle_purchases",
        on_delete=models.PROTECT,
    )
    bundle_name_snapshot = models.CharField(max_length=200)
    bundle_slug_snapshot = models.SlugField(max_length=220)
    original_total_snapshot = models.DecimalField(max_digits=12, decimal_places=2)
    bundle_price_snapshot = models.DecimalField(max_digits=12, decimal_places=2)
    discount_amount_snapshot = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0.00"))
    currency = models.CharField(max_length=3, default="INR")
    included_courses_snapshot = models.JSONField(default=list, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)
        indexes = [
            models.Index(fields=("bundle", "created_at")),
            models.Index(fields=("student", "created_at")),
        ]

    def __str__(self):
        return f"{self.bundle_name_snapshot} · {self.student.email}"


class CourseReview(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending Moderation"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"
        HIDDEN = "hidden", "Hidden"

    student = models.ForeignKey(settings.AUTH_USER_MODEL, related_name="course_reviews", on_delete=models.CASCADE)
    course = models.ForeignKey(Course, related_name="reviews", on_delete=models.CASCADE)
    lesson = models.ForeignKey(CourseLesson, null=True, blank=True, related_name="reviews", on_delete=models.SET_NULL)
    rating = models.PositiveSmallIntegerField(validators=[MinValueValidator(1), MaxValueValidator(5)])
    title = models.CharField(max_length=200, blank=True, default="")
    content = models.TextField(max_length=3000)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.APPROVED)
    is_verified_enrollment = models.BooleanField(default=True)
    moderated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        related_name="moderated_reviews",
        on_delete=models.SET_NULL,
    )
    moderated_at = models.DateTimeField(null=True, blank=True)
    admin_notes = models.TextField(blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-created_at",)
        constraints = [
            models.UniqueConstraint(fields=("student", "course"), name="unique_student_course_review"),
        ]

    def __str__(self):
        return f"{self.course.title} - {self.rating}★ by {self.student.email}"


class ReviewReport(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        RESOLVED = "resolved", "Resolved"
        DISMISSED = "dismissed", "Dismissed"

    review = models.ForeignKey(CourseReview, related_name="reports", on_delete=models.CASCADE)
    reporter = models.ForeignKey(settings.AUTH_USER_MODEL, related_name="submitted_review_reports", on_delete=models.CASCADE)
    reason = models.CharField(max_length=100)
    description = models.TextField(blank=True, default="")
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING)
    resolved_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL)
    resolved_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)
        constraints = [
            models.UniqueConstraint(fields=("review", "reporter"), name="unique_review_reporter"),
        ]

    def __str__(self):
        return f"Report on review #{self.review_id} by {self.reporter.email}"


class ReviewAuditLog(models.Model):
    review = models.ForeignKey(CourseReview, related_name="audit_logs", on_delete=models.CASCADE)
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL)
    action = models.CharField(max_length=50)
    notes = models.TextField(blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)


class PlatformSetting(models.Model):
    # 1. Institute Profile
    institute_name = models.CharField(max_length=150, default="LearnIsphere")
    website_name = models.CharField(max_length=150, default="LearnIsphere LMS")
    logo_url = models.URLField(max_length=500, blank=True, default="")
    dark_logo_url = models.URLField(max_length=500, blank=True, default="")
    favicon_url = models.URLField(max_length=500, blank=True, default="")
    primary_email = models.EmailField(default="contact@learnisphere.com")
    support_email = models.EmailField(default="support@learnisphere.com")
    contact_phone = models.CharField(max_length=30, blank=True, default="+91 98765 43210")
    alternate_phone = models.CharField(max_length=30, blank=True, default="")
    address = models.CharField(max_length=255, blank=True, default="Knowledge Park")
    city = models.CharField(max_length=100, blank=True, default="Bengaluru")
    state = models.CharField(max_length=100, blank=True, default="Karnataka")
    country = models.CharField(max_length=100, blank=True, default="India")
    postal_code = models.CharField(max_length=20, blank=True, default="560100")
    timezone = models.CharField(max_length=50, default="Asia/Kolkata")
    default_language = models.CharField(max_length=20, default="English")
    website_description = models.TextField(blank=True, default="Next-generation career-accelerating learning platform.")

    # 2. Branding & Appearance
    primary_brand_color = models.CharField(max_length=20, default="#2bffff")
    secondary_brand_color = models.CharField(max_length=20, default="#0a192f")
    footer_text = models.TextField(blank=True, default="Empowering ambitious learners worldwide with high-impact skills.")
    copyright_text = models.CharField(max_length=200, default="© 2026 LearnIsphere. All rights reserved.")
    default_seo_title = models.CharField(max_length=200, default="LearnIsphere – Skills That Move Careers Forward")
    default_seo_description = models.TextField(blank=True, default="Master in-demand skills in tech, design, AI and data analytics.")
    og_image_url = models.URLField(max_length=500, blank=True, default="")

    # 3. Payment & Invoicing
    default_currency = models.CharField(max_length=3, default="INR")
    currency_symbol = models.CharField(max_length=5, default="₹")
    tax_enabled = models.BooleanField(default=True)
    gst_number = models.CharField(max_length=30, blank=True, default="29ABCDE1234F1Z5")
    business_legal_name = models.CharField(max_length=200, default="LearnIsphere Technologies Pvt. Ltd.")
    business_address = models.TextField(blank=True, default="Outer Ring Road, Bengaluru, Karnataka 560103")
    invoice_prefix = models.CharField(max_length=15, default="LSP-INV-")
    invoice_footer_text = models.TextField(blank=True, default="Thank you for learning with LearnIsphere. For billing inquiries, email billing@learnisphere.com")
    default_tax_rate = models.DecimalField(max_digits=5, decimal_places=2, default=Decimal("18.00"))

    # 4. Email & Notifications
    sender_name = models.CharField(max_length=100, default="LearnIsphere Support")
    sender_email = models.EmailField(default="no-reply@learnisphere.com")
    support_email_recipient = models.EmailField(default="support@learnisphere.com")
    student_welcome_email = models.BooleanField(default=True)
    course_completion_email = models.BooleanField(default=True)
    payment_receipt_email = models.BooleanField(default=True)
    marketing_emails_enabled = models.BooleanField(default=False)

    # 5. Social Media Links
    facebook_url = models.URLField(blank=True, default="https://facebook.com/learnisphere")
    instagram_url = models.URLField(blank=True, default="https://instagram.com/learnisphere")
    linkedin_url = models.URLField(blank=True, default="https://linkedin.com/company/learnisphere")
    youtube_url = models.URLField(blank=True, default="https://youtube.com/@learnisphere")
    twitter_x_url = models.URLField(blank=True, default="https://x.com/learnisphere")
    whatsapp_number = models.CharField(max_length=30, blank=True, default="+919876543210")
    github_url = models.URLField(blank=True, default="https://github.com/learnisphere")

    # 6. Platform Configuration
    maintenance_mode = models.BooleanField(default=False)
    maintenance_message = models.TextField(blank=True, default="LearnIsphere is currently undergoing scheduled maintenance. We will be back online shortly!")
    student_registration_enabled = models.BooleanField(default=True)
    instructor_registration_enabled = models.BooleanField(default=True)
    course_reviews_enabled = models.BooleanField(default=True)
    public_catalogue_enabled = models.BooleanField(default=True)

    # 7. Website CMS, SEO, Footer & Integrations (extends PlatformSetting without duplicating settings)
    canonical_domain = models.URLField(max_length=255, blank=True, default="")
    robots_txt_content = models.TextField(
        blank=True,
        default="User-agent: *\nAllow: /\nDisallow: /admin/\nDisallow: /dashboard/\nDisallow: /api/admin/\n",
    )
    ga4_measurement_id = models.CharField(max_length=40, blank=True, default="")
    gtm_container_id = models.CharField(max_length=40, blank=True, default="")
    meta_pixel_id = models.CharField(max_length=40, blank=True, default="")
    google_site_verification = models.CharField(max_length=120, blank=True, default="")
    bing_site_verification = models.CharField(max_length=120, blank=True, default="")
    custom_head_scripts = models.TextField(blank=True, default="")
    custom_body_start_scripts = models.TextField(blank=True, default="")
    custom_body_end_scripts = models.TextField(blank=True, default="")
    footer_columns = models.JSONField(default=list, blank=True)
    footer_newsletter_enabled = models.BooleanField(default=True)
    footer_newsletter_title = models.CharField(max_length=150, blank=True, default="Stay ahead with LearnIsphere")
    footer_newsletter_copy = models.TextField(blank=True, default="Get weekly guides, new pathways, and cohort updates.")
    legal_links = models.JSONField(default=list, blank=True)
    auto_publish_on_approval = models.BooleanField(default=False)
    website_last_published_at = models.DateTimeField(null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"{self.institute_name} Settings"

    @classmethod
    def get_settings(cls):
        settings_obj, _ = cls.objects.get_or_create(id=1)
        return settings_obj


class SettingsAuditLog(models.Model):
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL)
    section = models.CharField(max_length=50)
    changes = models.JSONField(default=dict, blank=True)
    ip_address = models.GenericIPAddressField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)


# ==============================================================================
# ENTERPRISE WEBSITE CMS, VISUAL BUILDER, MEDIA LIBRARY, BLOG & ANALYTICS
# ==============================================================================


class ContentMedia(models.Model):
    class Category(models.TextChoices):
        HOMEPAGE = "homepage", "Homepage Images"
        ARTICLE_COVER = "article_cover", "Article Covers"
        ARTICLE_INLINE = "article_inline", "Article Inline Images"
        CATEGORY = "category", "Category Images"
        LOGO = "logo", "Logos"
        ICON = "icon", "Icons"
        GENERAL = "general", "General Assets"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    title = models.CharField(max_length=200, blank=True, default="")
    filename = models.CharField(max_length=255)
    storage_key = models.CharField(max_length=500, unique=True)
    file_url = models.CharField(max_length=500)
    webp_url = models.CharField(max_length=500, blank=True, default="")
    category = models.CharField(max_length=32, choices=Category.choices, default=Category.GENERAL, db_index=True)
    mime_type = models.CharField(max_length=100)
    size_bytes = models.PositiveIntegerField(default=0)
    width = models.PositiveIntegerField(default=0)
    height = models.PositiveIntegerField(default=0)
    alt_text = models.CharField(max_length=255, blank=True, default="")
    is_public = models.BooleanField(default=True, db_index=True)
    uploaded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="uploaded_cms_media",
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-created_at",)
        indexes = [
            models.Index(fields=["category", "-created_at"]),
        ]

    def __str__(self):
        return self.title or self.filename


class MediaUsage(models.Model):
    media = models.ForeignKey(ContentMedia, on_delete=models.CASCADE, related_name="usages")
    entity_type = models.CharField(max_length=40, db_index=True)
    entity_id = models.CharField(max_length=100, db_index=True)
    entity_label = models.CharField(max_length=220, blank=True, default="")
    field_name = models.CharField(max_length=80, default="image")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = (("media", "entity_type", "entity_id", "field_name"),)
        indexes = [
            models.Index(fields=["entity_type", "entity_id"]),
        ]


class ContentPublicationState(models.TextChoices):
    DRAFT = "draft", "Draft"
    IN_REVIEW = "in_review", "In Review"
    APPROVED = "approved", "Approved"
    PUBLISHED = "published", "Published"
    SCHEDULED = "scheduled", "Scheduled"
    REJECTED = "rejected", "Rejected"
    ARCHIVED = "archived", "Archived"


class ContentRevision(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    entity_type = models.CharField(max_length=40, db_index=True)
    entity_id = models.CharField(max_length=100, db_index=True)
    revision_number = models.PositiveIntegerField(default=1)
    snapshot = models.JSONField(default=dict)
    publication_state = models.CharField(max_length=24, default="published", db_index=True)
    change_summary = models.CharField(max_length=255, blank=True, default="")
    changed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="cms_revisions",
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ("-revision_number", "-created_at")
        unique_together = (("entity_type", "entity_id", "revision_number"),)
        indexes = [
            models.Index(fields=["entity_type", "entity_id", "-revision_number"]),
        ]


class EditorialReview(models.Model):
    class Action(models.TextChoices):
        SUBMITTED = "submitted", "Submitted for Review"
        COMMENT = "comment", "Reviewer Comment"
        CHANGES_REQUESTED = "changes_requested", "Changes Requested"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"
        PUBLISHED = "published", "Published"
        SCHEDULED = "scheduled", "Scheduled"
        UNPUBLISHED = "unpublished", "Unpublished"
        ARCHIVED = "archived", "Archived"
        ROLLBACK = "rollback", "Rolled Back"

    entity_type = models.CharField(max_length=40, db_index=True)
    entity_id = models.CharField(max_length=100, db_index=True)
    reviewer = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="editorial_reviews",
    )
    action = models.CharField(max_length=32, choices=Action.choices)
    comment = models.TextField(blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ("-created_at",)
        indexes = [
            models.Index(fields=["entity_type", "entity_id", "-created_at"]),
        ]


class ScheduledPublication(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        PROCESSING = "processing", "Processing"
        COMPLETED = "completed", "Completed"
        FAILED = "failed", "Failed"
        CANCELLED = "cancelled", "Cancelled"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    entity_type = models.CharField(max_length=40, db_index=True)
    entity_id = models.CharField(max_length=100, db_index=True)
    entity_title = models.CharField(max_length=220, blank=True, default="")
    scheduled_for = models.DateTimeField(db_index=True)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING, db_index=True)
    attempts = models.PositiveSmallIntegerField(default=0)
    last_error = models.TextField(blank=True, default="")
    executed_at = models.DateTimeField(null=True, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="scheduled_cms_jobs",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("scheduled_for",)
        indexes = [
            models.Index(fields=["status", "scheduled_for"]),
            models.Index(fields=["entity_type", "entity_id"]),
        ]


class WebsitePage(models.Model):
    class PageType(models.TextChoices):
        HOMEPAGE = "homepage", "Homepage"
        STANDARD = "standard", "Standard Page"
        LANDING = "landing", "Landing Page"
        LEGAL = "legal", "Legal Page"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    title = models.CharField(max_length=200)
    slug = models.SlugField(max_length=160, unique=True, db_index=True)
    page_type = models.CharField(max_length=20, choices=PageType.choices, default=PageType.STANDARD, db_index=True)
    excerpt = models.TextField(blank=True, default="")
    featured_image = models.ForeignKey(
        ContentMedia,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="featured_on_pages",
    )
    featured_image_url = models.CharField(max_length=500, blank=True, default="")
    draft_sections = models.JSONField(default=list, blank=True)
    published_sections = models.JSONField(default=list, blank=True)
    status = models.CharField(
        max_length=24,
        choices=ContentPublicationState.choices,
        default=ContentPublicationState.DRAFT,
        db_index=True,
    )
    scheduled_for = models.DateTimeField(null=True, blank=True)
    published_at = models.DateTimeField(null=True, blank=True, db_index=True)
    seo_title = models.CharField(max_length=200, blank=True, default="")
    seo_description = models.TextField(blank=True, default="")
    canonical_url = models.CharField(max_length=500, blank=True, default="")
    og_title = models.CharField(max_length=200, blank=True, default="")
    og_description = models.TextField(blank=True, default="")
    og_image_url = models.CharField(max_length=500, blank=True, default="")
    robots_index = models.BooleanField(default=True)
    robots_follow = models.BooleanField(default=True)
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="authored_website_pages",
    )
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="updated_website_pages",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("page_type", "title")

    def __str__(self):
        return f"{self.title} (/{self.slug})"


class NavigationMenu(models.Model):
    class Location(models.TextChoices):
        HEADER = "header", "Header Navigation"
        FOOTER = "footer", "Footer Navigation"
        CUSTOM = "custom", "Custom Menu"

    name = models.CharField(max_length=120)
    slug = models.SlugField(max_length=120, unique=True)
    location = models.CharField(max_length=20, choices=Location.choices, default=Location.HEADER, db_index=True)
    draft_items = models.JSONField(default=list, blank=True)
    published_items = models.JSONField(default=list, blank=True)
    is_active = models.BooleanField(default=True, db_index=True)
    published_at = models.DateTimeField(null=True, blank=True)
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="updated_nav_menus",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("location", "name")

    def __str__(self):
        return f"{self.name} ({self.location})"


class WebsiteAnnouncement(models.Model):
    class DisplayType(models.TextChoices):
        BAR = "bar", "Top Bar"
        BANNER = "banner", "Hero Banner"
        PILL = "pill", "Floating Pill"

    text = models.CharField(max_length=280)
    cta_label = models.CharField(max_length=80, blank=True, default="")
    cta_url = models.CharField(max_length=500, blank=True, default="")
    display_type = models.CharField(max_length=20, choices=DisplayType.choices, default=DisplayType.BAR)
    priority = models.IntegerField(default=0, db_index=True)
    bg_color = models.CharField(max_length=32, blank=True, default="#14131c")
    text_color = models.CharField(max_length=32, blank=True, default="#ffffff")
    is_dismissible = models.BooleanField(default=True)
    is_active = models.BooleanField(default=True, db_index=True)
    status = models.CharField(
        max_length=24,
        choices=ContentPublicationState.choices,
        default=ContentPublicationState.PUBLISHED,
        db_index=True,
    )
    start_at = models.DateTimeField(null=True, blank=True)
    end_at = models.DateTimeField(null=True, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="created_announcements",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-priority", "-created_at")

    def __str__(self):
        return self.text[:60]


class BlogCategory(models.Model):
    name = models.CharField(max_length=120, unique=True)
    slug = models.SlugField(max_length=140, unique=True)
    description = models.TextField(blank=True, default="")
    image_url = models.CharField(max_length=500, blank=True, default="")
    display_order = models.PositiveIntegerField(default=0)
    is_active = models.BooleanField(default=True, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("display_order", "name")

    def __str__(self):
        return self.name


class BlogTag(models.Model):
    name = models.CharField(max_length=80, unique=True)
    slug = models.SlugField(max_length=100, unique=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("name",)

    def __str__(self):
        return self.name


class BlogPost(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    title = models.CharField(max_length=240)
    slug = models.SlugField(max_length=200, unique=True, db_index=True)
    excerpt = models.TextField(blank=True, default="")
    content_json = models.JSONField(default=list, blank=True)
    cover_image = models.ForeignKey(
        ContentMedia,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="cover_for_posts",
    )
    cover_image_url = models.CharField(max_length=500, blank=True, default="")
    thumbnail_url = models.CharField(max_length=500, blank=True, default="")
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="blog_posts",
    )
    category = models.ForeignKey(
        BlogCategory,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="posts",
    )
    tags = models.ManyToManyField(BlogTag, blank=True, related_name="posts")
    status = models.CharField(
        max_length=24,
        choices=ContentPublicationState.choices,
        default=ContentPublicationState.DRAFT,
        db_index=True,
    )
    is_featured = models.BooleanField(default=False, db_index=True)
    reading_time_minutes = models.PositiveSmallIntegerField(default=1)
    published_at = models.DateTimeField(null=True, blank=True, db_index=True)
    scheduled_for = models.DateTimeField(null=True, blank=True)
    seo_title = models.CharField(max_length=200, blank=True, default="")
    seo_description = models.TextField(blank=True, default="")
    canonical_url = models.CharField(max_length=500, blank=True, default="")
    og_title = models.CharField(max_length=200, blank=True, default="")
    og_description = models.TextField(blank=True, default="")
    og_image_url = models.CharField(max_length=500, blank=True, default="")
    robots_index = models.BooleanField(default=True)
    robots_follow = models.BooleanField(default=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="created_blog_posts",
    )
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="updated_blog_posts",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-published_at", "-created_at")
        indexes = [
            models.Index(fields=["status", "-published_at"]),
            models.Index(fields=["category", "status"]),
            models.Index(fields=["is_featured", "status"]),
        ]

    def __str__(self):
        return self.title


class ContentAnalyticsEvent(models.Model):
    class EventType(models.TextChoices):
        ARTICLE_VIEW = "article_view", "Article View"
        ARTICLE_ENGAGEMENT = "article_engagement", "Article Engagement"
        RELATED_CLICK = "related_click", "Related Article Click"
        CATEGORY_CLICK = "category_click", "Category Click"
        RESOURCE_SEARCH = "resource_search", "Resource Search"
        NEWSLETTER_CLICK = "newsletter_click", "Newsletter CTA Click"

    event_type = models.CharField(max_length=32, choices=EventType.choices, db_index=True)
    post = models.ForeignKey(
        BlogPost,
        null=True,
        blank=True,
        on_delete=models.CASCADE,
        related_name="analytics_events",
    )
    category = models.ForeignKey(
        BlogCategory,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="analytics_events",
    )
    visitor_hash = models.CharField(max_length=64, db_index=True)
    search_query = models.CharField(max_length=160, blank=True, default="")
    referrer = models.CharField(max_length=300, blank=True, default="")
    engagement_seconds = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ("-created_at",)
        indexes = [
            models.Index(fields=["event_type", "-created_at"]),
            models.Index(fields=["post", "event_type", "-created_at"]),
        ]




class ContactEnquiry(models.Model):
    class Category(models.TextChoices):
        LEARNING_GUIDANCE = "learning_guidance", "Learning Guidance"
        LEARNER_SUPPORT = "learner_support", "Learner Support"
        BUSINESS_PARTNERSHIPS = "business_partnerships", "Business & Partnerships"
        GENERAL_ENQUIRY = "general_enquiry", "General Enquiry"

    class Status(models.TextChoices):
        NEW = "new", "New"
        IN_REVIEW = "in_review", "In Review"
        RESPONDED = "responded", "Responded"
        CLOSED = "closed", "Closed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    reference_code = models.CharField(max_length=24, unique=True, db_index=True)
    category = models.CharField(max_length=32, choices=Category.choices, db_index=True)
    full_name = models.CharField(max_length=140)
    email = models.EmailField(max_length=200, db_index=True)
    phone = models.CharField(max_length=40, blank=True, default="")
    area_of_interest = models.CharField(max_length=140, blank=True, default="")
    preferred_course = models.CharField(max_length=200, blank=True, default="")
    learning_objective = models.CharField(max_length=200, blank=True, default="")
    support_topic = models.CharField(max_length=140, blank=True, default="")
    account_reference = models.CharField(max_length=140, blank=True, default="")
    organisation_name = models.CharField(max_length=180, blank=True, default="")
    partnership_type = models.CharField(max_length=140, blank=True, default="")
    subject = models.CharField(max_length=200, blank=True, default="")
    message = models.TextField(max_length=4000)
    privacy_acknowledged = models.BooleanField(default=False)
    marketing_consent = models.BooleanField(default=False)
    ip_hash = models.CharField(max_length=64, blank=True, default="", db_index=True)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.NEW, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ("-created_at",)
        indexes = [
            models.Index(fields=["category", "-created_at"]),
            models.Index(fields=["status", "-created_at"]),
        ]

    def __str__(self):
        return f"{self.reference_code} ({self.category})"
