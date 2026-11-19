from django.db import migrations


DEFAULT_ACHIEVEMENTS = [
    {
        "slug": "first-step",
        "title": "First Step",
        "description": "Complete your very first lesson and ignite your learning journey.",
        "category": "lesson_completion",
        "criteria_type": "lessons_completed",
        "threshold": 1,
        "points": 100,
        "rarity": "common",
        "icon_name": "book-open",
        "display_order": 1,
    },
    {
        "slug": "quick-learner",
        "title": "Quick Learner",
        "description": "Complete 10 verified lessons across your enrolled courses.",
        "category": "lesson_completion",
        "criteria_type": "lessons_completed",
        "threshold": 10,
        "points": 250,
        "rarity": "rare",
        "icon_name": "zap",
        "display_order": 2,
    },
    {
        "slug": "learning-explorer",
        "title": "Learning Explorer",
        "description": "Enrol in at least 2 courses to broaden your expertise.",
        "category": "milestone",
        "criteria_type": "courses_enrolled",
        "threshold": 2,
        "points": 200,
        "rarity": "common",
        "icon_name": "compass",
        "display_order": 3,
    },
    {
        "slug": "course-finisher",
        "title": "Course Finisher",
        "description": "Complete 100% of a course curriculum and earn your completion.",
        "category": "course_completion",
        "criteria_type": "courses_completed",
        "threshold": 1,
        "points": 500,
        "rarity": "epic",
        "icon_name": "award",
        "display_order": 4,
    },
    {
        "slug": "knowledge-master",
        "title": "Knowledge Master",
        "description": "Pass a qualifying course assessment or quiz.",
        "category": "quiz_performance",
        "criteria_type": "quizzes_passed",
        "threshold": 1,
        "points": 300,
        "rarity": "rare",
        "icon_name": "target",
        "display_order": 5,
    },
    {
        "slug": "consistent-learner",
        "title": "Consistent Learner",
        "description": "Maintain a 7-day verified learning streak.",
        "category": "streak",
        "criteria_type": "streak_days",
        "threshold": 7,
        "points": 400,
        "rarity": "epic",
        "icon_name": "flame",
        "display_order": 6,
    },
    {
        "slug": "dedicated-student",
        "title": "Dedicated Student",
        "description": "Accumulate 120 minutes (2 hours) of verified study time.",
        "category": "study_time",
        "criteria_type": "study_minutes",
        "threshold": 120,
        "points": 350,
        "rarity": "rare",
        "icon_name": "clock",
        "display_order": 7,
    },
    {
        "slug": "learning-champion",
        "title": "Learning Champion",
        "description": "Complete 3 full courses to achieve elite mastery.",
        "category": "course_completion",
        "criteria_type": "courses_completed",
        "threshold": 3,
        "points": 1000,
        "rarity": "legendary",
        "icon_name": "trophy",
        "display_order": 8,
    },
]


def seed_achievements(apps, schema_editor):
    AchievementDefinition = apps.get_model("commerce", "AchievementDefinition")
    for item in DEFAULT_ACHIEVEMENTS:
        AchievementDefinition.objects.get_or_create(slug=item["slug"], defaults=item)


def unseed_achievements(apps, schema_editor):
    AchievementDefinition = apps.get_model("commerce", "AchievementDefinition")
    AchievementDefinition.objects.filter(slug__in=[item["slug"] for item in DEFAULT_ACHIEVEMENTS]).delete()


class Migration(migrations.Migration):
    dependencies = [
        ("commerce", "0008_achievementdefinition_lessonprogress_quiz_passed_and_more"),
    ]

    operations = [
        migrations.RunPython(seed_achievements, reverse_code=unseed_achievements),
    ]
