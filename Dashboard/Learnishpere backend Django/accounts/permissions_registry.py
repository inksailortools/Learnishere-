"""
Registry of granular permissions and default role templates for LearnIsphere.
"""

MODULE_PERMISSIONS = {
    "Dashboard": [
        {"code": "dashboard.view", "name": "View Dashboard", "description": "Access the primary administrative analytics and dashboard summary"},
        {"code": "dashboard.analytics", "name": "View Deep Analytics", "description": "Access in-depth academic and financial analytics"},
    ],
    "Students": [
        {"code": "students.view", "name": "View Students", "description": "View student list, profiles, and learning progress"},
        {"code": "students.create", "name": "Create Students", "description": "Register and invite new students"},
        {"code": "students.update", "name": "Update Students", "description": "Edit student accounts and preferences"},
        {"code": "students.delete", "name": "Delete Students", "description": "Deactivate or remove student accounts"},
    ],
    "Instructors": [
        {"code": "instructors.view", "name": "View Instructors", "description": "View instructor list and teaching performance"},
        {"code": "instructors.manage", "name": "Manage Instructors", "description": "Approve, edit, or adjust instructor profiles"},
        {"code": "instructors.invite", "name": "Invite Instructors", "description": "Send invitations to onboard new instructors"},
    ],
    "Courses": [
        {"code": "courses.view", "name": "View Courses", "description": "Browse all draft, archived, and published courses"},
        {"code": "courses.create", "name": "Create Courses", "description": "Author new courses and curriculum frameworks"},
        {"code": "courses.update", "name": "Edit Courses", "description": "Modify course content, pricing, and settings"},
        {"code": "courses.delete", "name": "Delete Courses", "description": "Archive or remove courses"},
        {"code": "courses.publish", "name": "Publish Courses", "description": "Change course status from draft to published"},
    ],
    "Lessons": [
        {"code": "lessons.view", "name": "View Lessons", "description": "View lessons, resources, and video assets"},
        {"code": "lessons.create", "name": "Create Lessons", "description": "Add lessons and upload video/document materials"},
        {"code": "lessons.update", "name": "Edit Lessons", "description": "Edit lesson metadata, order, and resources"},
        {"code": "lessons.delete", "name": "Delete Lessons", "description": "Remove lessons and related assets"},
    ],
    "Categories & Bundles": [
        {"code": "categories.manage", "name": "Manage Categories", "description": "Create, edit, and reorganize course categories"},
        {"code": "bundles.manage", "name": "Manage Course Bundles", "description": "Create and configure course bundles and pricing"},
    ],
    "Enrollments": [
        {"code": "enrollments.view", "name": "View Enrollments", "description": "Inspect student enrollment records and course access"},
        {"code": "enrollments.manage", "name": "Manage Enrollments", "description": "Manually grant or revoke course enrollments"},
    ],
    "Payments": [
        {"code": "payments.view", "name": "View Financials", "description": "Inspect orders, transactions, and revenue summaries"},
        {"code": "payments.refund", "name": "Process Refunds", "description": "Initiate and approve course order refunds"},
    ],
    "Coupons": [
        {"code": "coupons.view", "name": "View Coupons", "description": "Inspect coupon codes, rules, and redemption metrics"},
        {"code": "coupons.create", "name": "Create Coupons", "description": "Create new discount coupons and promotions"},
        {"code": "coupons.update", "name": "Edit Coupons", "description": "Modify coupon rules, dates, and limits"},
        {"code": "coupons.delete", "name": "Archive Coupons", "description": "Deactivate or archive coupons"},
    ],
    "Reviews": [
        {"code": "reviews.view", "name": "View Reviews", "description": "Read all student reviews and rating feedback"},
        {"code": "reviews.moderate", "name": "Moderate Reviews", "description": "Approve, reject, or hide student reviews"},
        {"code": "reviews.delete", "name": "Delete Reviews", "description": "Permanently remove inappropriate reviews"},
    ],
    "Live Classes": [
        {"code": "live_classes.view", "name": "View Live Classes", "description": "View upcoming and past live classes"},
        {"code": "live_classes.manage", "name": "Manage Live Classes", "description": "Schedule, edit, and cancel live classes"},
        {"code": "live_classes.host", "name": "Host Live Classes", "description": "Start live streaming sessions as host/instructor"},
    ],
    "Notifications": [
        {"code": "notifications.view", "name": "View Notifications", "description": "View notification logs and campaigns"},
        {"code": "notifications.send", "name": "Send Notifications", "description": "Dispatch announcements and push campaigns"},
    ],
    "Roles & Permissions": [
        {"code": "roles.view", "name": "View Roles", "description": "View role configurations and assigned staff members"},
        {"code": "roles.create", "name": "Create Roles", "description": "Design new custom roles with bespoke permissions"},
        {"code": "roles.update", "name": "Edit Roles", "description": "Adjust role permissions and descriptions"},
        {"code": "roles.delete", "name": "Delete Roles", "description": "Remove custom non-system roles"},
        {"code": "roles.assign", "name": "Assign Roles", "description": "Assign or change staff user roles"},
    ],
    "General Settings": [
        {"code": "settings.view", "name": "View Settings", "description": "Inspect platform, branding, and billing settings"},
        {"code": "settings.update", "name": "Update Settings", "description": "Modify institute profile, branding, and configurations"},
    ],
    "Website CMS & Blog": [
        {"code": "cms.view", "name": "View CMS & Content", "description": "Read-only access to website pages, blog articles, media, and revisions"},
        {"code": "cms.edit", "name": "Edit CMS & Articles", "description": "Create and edit website pages, homepage sections, and blog drafts"},
        {"code": "cms.review", "name": "Review Editorial Content", "description": "Review submitted articles/pages, add notes, approve or reject"},
        {"code": "cms.publish", "name": "Publish & Rollback Content", "description": "Publish, schedule, unpublish, archive, and rollback CMS content"},
        {"code": "cms.media", "name": "Manage Media Library", "description": "Upload, edit metadata, and manage shared CMS media assets"},
        {"code": "cms.seo", "name": "Manage SEO & Sitemap", "description": "Configure global SEO, page/article metadata, and sitemap settings"},
        {"code": "cms.settings", "name": "Manage Website Settings", "description": "Manage navigation menus, announcements, footer, and website pages"},
        {"code": "cms.integrations", "name": "Manage Integrations & Scripts", "description": "Configure analytics IDs and custom head/body scripts (Super Admin)"},
        {"code": "cms.analytics", "name": "View Content Analytics", "description": "Inspect real article views, engagement, and category performance"},
    ],
}

ALL_PERMISSION_CODES = [
    perm["code"]
    for module_perms in MODULE_PERMISSIONS.values()
    for perm in module_perms
]

# 10 Default Role Templates
DEFAULT_ROLE_TEMPLATES = [
    {
        "name": "Super Admin",
        "slug": "super-admin",
        "description": "Unrestricted platform-wide administrative authority across all modules, financials, and system configurations.",
        "is_system_role": True,
        "permissions": ALL_PERMISSION_CODES,
    },
    {
        "name": "Institute Admin",
        "slug": "institute-admin",
        "description": "Complete operational administration for day-to-day academic, student, and revenue management.",
        "is_system_role": False,
        "permissions": [
            code for code in ALL_PERMISSION_CODES
            if not code.startswith("roles.delete")
        ],
    },
    {
        "name": "Academic Manager",
        "slug": "academic-manager",
        "description": "Oversees curriculum quality, courses, lessons, categories, bundles, and live class schedules.",
        "is_system_role": False,
        "permissions": [
            "dashboard.view", "students.view", "instructors.view", "instructors.manage",
            "courses.view", "courses.create", "courses.update", "courses.publish",
            "lessons.view", "lessons.create", "lessons.update",
            "categories.manage", "bundles.manage", "live_classes.view", "live_classes.manage",
            "reviews.view", "reviews.moderate", "notifications.view",
        ],
    },
    {
        "name": "Instructor",
        "slug": "instructor",
        "description": "Course authoring, curriculum development, live class hosting, and teaching analytics.",
        "is_system_role": True,
        "permissions": [
            "dashboard.view", "students.view",
            "courses.view", "courses.create", "courses.update",
            "lessons.view", "lessons.create", "lessons.update",
            "live_classes.view", "live_classes.manage", "live_classes.host",
            "reviews.view",
        ],
    },
    {
        "name": "Teaching Assistant",
        "slug": "teaching-assistant",
        "description": "Supports instructors with lesson reviews, student queries, live sessions, and feedback monitoring.",
        "is_system_role": False,
        "permissions": [
            "dashboard.view", "students.view", "courses.view", "lessons.view",
            "live_classes.view", "reviews.view",
        ],
    },
    {
        "name": "Student Support Executive",
        "slug": "student-support",
        "description": "Assists learners with enrollment verification, profile queries, payments, and general assistance.",
        "is_system_role": False,
        "permissions": [
            "dashboard.view", "students.view", "students.update", "enrollments.view",
            "payments.view", "reviews.view", "notifications.view",
        ],
    },
    {
        "name": "Finance Manager",
        "slug": "finance-manager",
        "description": "Manages commercial transactions, revenue reports, refunds, coupon codes, and billing settings.",
        "is_system_role": False,
        "permissions": [
            "dashboard.view", "dashboard.analytics", "payments.view", "payments.refund",
            "coupons.view", "coupons.create", "coupons.update", "coupons.delete",
            "settings.view",
        ],
    },
    {
        "name": "Content Manager",
        "slug": "content-manager",
        "description": "Manages public course listings, categories, bundles, blog content, media uploads, and SEO.",
        "is_system_role": False,
        "permissions": [
            "dashboard.view", "courses.view", "courses.create", "courses.update",
            "lessons.view", "lessons.create", "lessons.update",
            "categories.manage", "bundles.manage", "reviews.view",
            "cms.view", "cms.edit", "cms.media", "cms.seo", "cms.analytics",
        ],
    },
    {
        "name": "Content Editor",
        "slug": "content-editor",
        "description": "Authors and edits blog articles, website pages, and media assets, and submits them for review.",
        "is_system_role": False,
        "permissions": [
            "dashboard.view", "cms.view", "cms.edit", "cms.media", "cms.seo",
        ],
    },
    {
        "name": "Content Reviewer",
        "slug": "content-reviewer",
        "description": "Reviews and moderates student reviews, blog articles, and website page submissions.",
        "is_system_role": False,
        "permissions": [
            "dashboard.view", "courses.view", "lessons.view",
            "reviews.view", "reviews.moderate", "reviews.delete",
            "cms.view", "cms.review", "cms.analytics",
        ],
    },
    {
        "name": "Content Publisher",
        "slug": "content-publisher",
        "description": "Publishes, schedules, archives, and rolls back approved articles, pages, and website settings.",
        "is_system_role": False,
        "permissions": [
            "dashboard.view", "cms.view", "cms.edit", "cms.review", "cms.publish",
            "cms.media", "cms.seo", "cms.settings", "cms.analytics",
        ],
    },
    {
        "name": "CMS Viewer",
        "slug": "cms-viewer",
        "description": "Read-only access to CMS pages, articles, media library, and content performance analytics.",
        "is_system_role": False,
        "permissions": [
            "dashboard.view", "cms.view", "cms.analytics",
        ],
    },
    {
        "name": "Student",
        "slug": "student",
        "description": "Enrolled learner with access to curriculum, live classes, certificates, and course reviews.",
        "is_system_role": True,
        "permissions": [],
    },
]
