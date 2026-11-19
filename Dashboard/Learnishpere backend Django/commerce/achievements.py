from datetime import timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.db import transaction
from django.db.models import Sum
from django.utils import timezone

from .models import (
    AchievementDefinition,
    CourseLesson,
    Enrollment,
    LessonProgress,
    StudentAchievement,
    StudentDailyActivity,
    StudentNotification,
)


def student_local_date(student, dt=None):
    tz_name = getattr(student, "timezone", "UTC") or "UTC"
    try:
        tz = ZoneInfo(tz_name)
    except ZoneInfoNotFoundError:
        tz = ZoneInfo("UTC")
    if dt is None:
        return timezone.now().astimezone(tz).date()
    if timezone.is_naive(dt):
        dt = timezone.make_aware(dt, ZoneInfo("UTC"))
    return dt.astimezone(tz).date()


def compute_verified_student_metrics(student) -> dict:
    active_enrollments = list(
        Enrollment.objects.filter(student=student, active=True).select_related("course")
    )
    courses_enrolled = len(active_enrollments)

    completed_lessons_qs = LessonProgress.objects.filter(
        student=student,
        completed=True,
        lesson__published=True,
    )
    lessons_completed = completed_lessons_qs.values("lesson_id").distinct().count()

    quizzes_passed = LessonProgress.objects.filter(
        student=student,
        lesson__published=True,
        lesson__lesson_type=CourseLesson.LessonType.QUIZ,
        completed=True,
    ).filter(
        # Either quiz_passed is explicitly True or quiz lesson was completed without failing score
        quiz_score__isnull=True
    ).count() + LessonProgress.objects.filter(
        student=student,
        lesson__published=True,
        quiz_passed=True,
    ).exclude(
        lesson__lesson_type=CourseLesson.LessonType.QUIZ,
        completed=True,
        quiz_score__isnull=True,
    ).count()

    perfect_quiz = LessonProgress.objects.filter(
        student=student,
        lesson__published=True,
        quiz_score__gte=Decimal("100.00"),
    ).count()

    courses_completed = 0
    for enr in active_enrollments:
        published = CourseLesson.objects.filter(module__course=enr.course, published=True)
        required = published.filter(is_required=True)
        target_qs = required if required.exists() else published
        target_count = target_qs.count()
        if target_count > 0:
            done_count = LessonProgress.objects.filter(
                student=student,
                lesson__in=target_qs,
                completed=True,
            ).count()
            if done_count >= target_count:
                courses_completed += 1

    daily_watch = (
        StudentDailyActivity.objects.filter(student=student).aggregate(
            total=Sum("watch_time_seconds")
        )["total"]
        or 0
    )
    progress_watch = (
        LessonProgress.objects.filter(student=student).aggregate(
            total=Sum("total_watch_time")
        )["total"]
        or 0
    )
    study_minutes = max(daily_watch, progress_watch) // 60

    # Streak days from verified daily activities
    activities = list(StudentDailyActivity.objects.filter(student=student))
    active_dates = sorted(
        {
            act.date
            for act in activities
            if act.watch_time_seconds >= 30 or act.lessons_completed > 0
        }
    )
    longest_streak = 0
    if active_dates:
        temp = 1
        longest_streak = 1
        for i in range(1, len(active_dates)):
            if active_dates[i] == active_dates[i - 1] + timedelta(days=1):
                temp += 1
                if temp > longest_streak:
                    longest_streak = temp
            else:
                temp = 1

    return {
        "lessons_completed": lessons_completed,
        "courses_enrolled": courses_enrolled,
        "courses_completed": courses_completed,
        "study_minutes": study_minutes,
        "streak_days": longest_streak,
        "quizzes_passed": quizzes_passed,
        "perfect_quiz": perfect_quiz,
    }


def evaluate_student_achievements(student) -> list[dict]:
    """
    Idempotently evaluate and award achievements for a student on the server.
    Returns list of newly earned achievement dicts.
    """
    metrics = compute_verified_student_metrics(student)
    definitions = list(AchievementDefinition.objects.filter(is_active=True).order_by("display_order", "id"))
    if not definitions:
        return []

    prefs = student.get_notification_preferences() if hasattr(student, "get_notification_preferences") else {}
    allow_notif = prefs.get("in_app_notifications", True) and prefs.get("achievement_notifications", True)
    now = timezone.now()
    newly_earned = []

    with transaction.atomic():
        for defn in definitions:
            current_val = int(metrics.get(defn.criteria_type, 0) or 0)
            target_val = max(1, int(defn.threshold or 1))
            record, _ = StudentAchievement.objects.select_for_update().get_or_create(
                student=student,
                achievement=defn,
                defaults={
                    "current_progress": min(current_val, target_val),
                    "target_value": target_val,
                },
            )
            changed = False
            new_progress = min(current_val, target_val) if record.earned else min(current_val, target_val)
            if record.earned:
                new_progress = target_val
            if record.current_progress != new_progress:
                record.current_progress = new_progress
                changed = True
            if record.target_value != target_val:
                record.target_value = target_val
                changed = True

            if not record.earned and current_val >= target_val:
                record.earned = True
                record.current_progress = target_val
                record.earned_at = now
                changed = True
                newly_earned.append(
                    {
                        "slug": defn.slug,
                        "title": defn.title,
                        "description": defn.description,
                        "icon_name": defn.icon_name,
                        "points": defn.points,
                        "rarity": defn.rarity,
                    }
                )

            if record.earned and record.notified_at is None:
                dedupe_key = f"achievement:{defn.slug}"
                if allow_notif and not StudentNotification.objects.filter(
                    student=student, dedupe_key=dedupe_key
                ).exists():
                    StudentNotification.objects.create(
                        student=student,
                        kind=StudentNotification.Kind.ACHIEVEMENT,
                        title=f"Achievement Unlocked: {defn.title}",
                        message=defn.description,
                        icon=defn.icon_name,
                        metadata={
                            "achievement_slug": defn.slug,
                            "points": defn.points,
                            "rarity": defn.rarity,
                        },
                        dedupe_key=dedupe_key,
                    )
                record.notified_at = now
                changed = True

            if changed:
                record.save()

    return newly_earned


def get_student_achievements_payload(student) -> dict:
    newly_earned = evaluate_student_achievements(student)
    records = (
        StudentAchievement.objects.filter(student=student, achievement__is_active=True)
        .select_related("achievement")
        .order_by("-earned", "achievement__display_order", "achievement__id")
    )

    items = []
    earned_count = 0
    total_points = 0
    for rec in records:
        defn = rec.achievement
        if rec.earned:
            earned_count += 1
            total_points += defn.points
        pct = min(100, round((rec.current_progress / max(1, rec.target_value)) * 100))
        items.append(
            {
                "id": defn.pk,
                "slug": defn.slug,
                "title": defn.title,
                "description": defn.description,
                "category": defn.category,
                "category_label": defn.get_category_display(),
                "criteria_type": defn.criteria_type,
                "threshold": defn.threshold,
                "points": defn.points,
                "rarity": defn.rarity,
                "icon_name": defn.icon_name,
                "current_progress": rec.current_progress,
                "target_value": rec.target_value,
                "progress_percentage": 100 if rec.earned else pct,
                "earned": rec.earned,
                "earned_at": rec.earned_at.isoformat() if rec.earned_at else None,
            }
        )

    level = max(1, (total_points // 500) + 1)
    level_titles = [
        "Curious Starter",
        "Focused Explorer",
        "Dedicated Builder",
        "Knowledge Seeker",
        "Skill Strategist",
        "Master Scholar",
    ]
    level_title = level_titles[min(level - 1, len(level_titles) - 1)]
    current_level_floor = (level - 1) * 500
    next_level_points = level * 500
    level_progress_pct = min(100, round(((total_points - current_level_floor) / 500) * 100))

    return {
        "summary": {
            "earned_count": earned_count,
            "total_count": len(items),
            "total_points": total_points,
            "level": level,
            "level_title": level_title,
            "next_level_points": next_level_points,
            "level_progress_pct": level_progress_pct,
        },
        "achievements": items,
        "newly_earned": newly_earned,
    }
