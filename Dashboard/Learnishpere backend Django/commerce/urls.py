from django.urls import path

from accounts import role_views
from . import (
    admin_analytics_views,
    bundle_views,
    category_views,
    cms_blog_media_views,
    cms_website_views,
    coupon_views,
    instructor_views,
    live_views,
    notification_views,
    review_views,
    settings_views,
    views,
)
from .reports import views as report_views

urlpatterns = [
    path("admin/uploads/", views.admin_upload, name="admin-course-upload"),
    path("media/<path:storage_path>", views.course_media, name="course-media"),
    path("courses/", views.course_list, name="course-list"),
    path("courses/<slug:slug>/", views.course_detail, name="course-detail"),
    path("courses/<slug:slug>/pricing/", views.course_pricing, name="course-pricing"),
    path("courses/<slug:slug>/lessons/<int:lesson_id>/preview/", views.lesson_preview, name="lesson-preview"),
    path("courses/<slug:slug>/enroll-free/", views.enroll_free_course, name="course-enroll-free"),
    path("checkout/quote/", views.checkout_quote, name="checkout-quote"),
    path("checkout/", views.checkout, name="checkout"),
    path("payments/verify/", views.verify_payment, name="payment-verify"),
    path("payments/webhook/", views.payment_webhook, name="payment-webhook"),
    path("webhooks/mux/", views.mux_webhook, name="mux-webhook"),
    path("orders/", views.order_list, name="order-list"),
    path("orders/<uuid:order_id>/", views.order_detail, name="order-detail"),
    path("orders/<uuid:order_id>/cancel/", views.cancel_order, name="order-cancel"),
    path("enrollments/my-courses/", views.my_courses, name="my-courses"),
    path("enrollments/activity-analytics/", views.student_activity_analytics, name="student-activity-analytics"),
    path("enrollments/achievements/", views.student_achievements_list, name="student-achievements-list"),
    path("enrollments/notifications/", views.student_notifications_list, name="student-notifications-list"),
    path("enrollments/notifications/read/", views.student_notifications_mark_read, name="student-notifications-mark-read"),
    path("enrollments/notifications/<int:notif_id>/click/", views.student_notifications_track_click, name="student-notifications-click"),
    path("enrollments/certificates/", views.student_certificates_list, name="student-certificates-list"),
    path("enrollments/certificates/<uuid:cert_id>/download/", views.student_certificate_download, name="student-certificate-download"),
    path("enrollments/certificates/<uuid:cert_id>/retry/", views.student_certificate_retry, name="student-certificate-retry"),
    path("certificates/verify/<str:identifier>/", views.public_verify_certificate, name="public-verify-certificate"),
    path("enrollments/my-courses/<int:enrollment_id>/lessons/<int:lesson_id>/", views.enrolled_lesson, name="enrolled-lesson"),
    path("enrollments/my-courses/<int:enrollment_id>/lessons/<int:lesson_id>/playback-token/", views.lesson_playback_token, name="lesson-playback-token"),
    path("enrollments/my-courses/<int:enrollment_id>/lessons/<int:lesson_id>/progress/", views.lesson_progress_view, name="lesson-progress"),
    path("enrollments/my-courses/<int:enrollment_id>/documents/<uuid:document_id>/access/", views.student_s3_document_access, name="student-s3-document-access"),
    path("admin/courses/", views.admin_course_list, name="admin-course-list"),
    path("admin/courses/create/", views.admin_course_list_post, name="admin-course-create"),
    path("admin/courses/<int:course_id>/", views.admin_course_detail, name="admin-course-detail"),
    path("admin/courses/<int:course_id>/modules/", views.admin_course_modules, name="admin-course-modules"),
    path("admin/courses/<int:course_id>/modules/reorder/", views.admin_course_module_order, name="admin-course-module-order"),
    path("admin/modules/<int:module_id>/", views.admin_module_detail, name="admin-module-detail"),
    path("admin/modules/<int:module_id>/lessons/reorder/", views.admin_module_lesson_order, name="admin-module-lesson-order"),
    path("admin/modules/<int:module_id>/lessons/", views.admin_module_lessons, name="admin-module-lessons"),
    path("admin/lessons/<int:lesson_id>/", views.admin_lesson_detail, name="admin-lesson-detail"),
    path("admin/mux/videos/", views.admin_mux_video_list, name="admin-mux-video-list"),
    path("admin/mux/uploads/", views.admin_mux_create_upload, name="admin-mux-create-upload"),
    path("admin/mux/uploads/<uuid:video_id>/", views.admin_mux_video_detail, name="admin-mux-video-detail"),
    path("admin/s3/presign-upload/", views.admin_s3_presign_upload, name="admin-s3-presign-upload"),
    path("admin/s3/documents/<uuid:document_id>/", views.admin_s3_document_detail, name="admin-s3-document-detail"),
    path("admin/s3/documents/<uuid:document_id>/access/", views.admin_s3_document_access, name="admin-s3-document-access"),
    # Coupons & Discounts
    path("admin/coupons/", coupon_views.admin_coupon_list, name="admin-coupon-list"),
    path("admin/coupons/analytics/", coupon_views.admin_coupon_analytics, name="admin-coupon-analytics"),
    path("admin/coupons/<int:coupon_id>/", coupon_views.admin_coupon_detail, name="admin-coupon-detail"),

    # Reviews & Feedback (Public, Student, Admin)
    path("courses/<slug:slug>/reviews/", review_views.course_reviews_list, name="course-reviews-list"),
    path("courses/<slug:slug>/reviews/my/", review_views.student_course_review_status, name="student-course-review-status"),
    path("courses/<slug:slug>/reviews/submit/", review_views.submit_course_review, name="course-review-submit"),
    path("reviews/<int:review_id>/report/", review_views.report_course_review, name="course-review-report"),
    path("admin/reviews/", review_views.admin_reviews_list, name="admin-reviews-list"),
    path("admin/reviews/<int:review_id>/", review_views.admin_review_detail, name="admin-review-detail"),
    path("admin/reviews/<int:review_id>/moderate/", review_views.admin_review_moderate, name="admin-review-moderate"),
    path("admin/reviews/<int:review_id>/delete/", review_views.admin_review_delete, name="admin-review-delete"),
    path("admin/reviews/reports/<int:report_id>/resolve/", review_views.admin_report_resolve, name="admin-report-resolve"),

    # Platform Settings (Public, Admin)
    path("public/settings/", settings_views.public_settings, name="public-settings"),
    path("admin/settings/", settings_views.admin_settings_get, name="admin-settings-get"),
    path("admin/settings/upload-asset/", settings_views.admin_settings_upload_asset, name="admin-settings-upload-asset"),
    path("admin/settings/<str:section>/", settings_views.admin_settings_patch, name="admin-settings-patch"),

    # Roles & Permissions (Admin)
    path("admin/roles/permissions/", role_views.admin_permissions_registry, name="admin-permissions-registry"),
    path("admin/roles/", role_views.admin_roles_list, name="admin-roles-list"),
    path("admin/roles/<int:role_id>/", role_views.admin_role_detail, name="admin-role-detail"),
    path("admin/roles/<int:role_id>/duplicate/", role_views.admin_role_duplicate, name="admin-role-duplicate"),
    path("admin/users/<int:user_id>/assign-role/", role_views.admin_user_assign_role, name="admin-user-assign-role"),
    path("admin/orders/", views.admin_order_list, name="admin-order-list"),
    path("admin/orders/<uuid:order_id>/refunds/", views.admin_refund, name="admin-order-refund"),
    path("admin/enrollments/", views.admin_enrollment_list, name="admin-enrollment-list"),
    path("admin/achievements/", views.admin_achievement_list, name="admin-achievement-list"),
    path("admin/achievements/<int:achievement_id>/", views.admin_achievement_detail, name="admin-achievement-detail"),
    path("admin/certificates/", views.admin_certificate_list, name="admin-certificate-list"),
    path("admin/certificates/<uuid:cert_id>/revoke/", views.admin_certificate_revoke, name="admin-certificate-revoke"),
    path("admin/certificates/<uuid:cert_id>/reinstate/", views.admin_certificate_reinstate, name="admin-certificate-reinstate"),
    path("admin/certificates/<uuid:cert_id>/retry/", views.admin_certificate_retry, name="admin-certificate-retry"),

    # Admin Overview, Analytics & Students
    path("admin/overview/", admin_analytics_views.admin_overview, name="admin-overview"),
    path("admin/analytics/", admin_analytics_views.admin_analytics, name="admin-analytics"),
    path("admin/students/", admin_analytics_views.admin_students_list, name="admin-students-list"),
    path("admin/students/<int:student_id>/", admin_analytics_views.admin_student_detail, name="admin-student-detail"),

    # Public Categories
    path("categories/", category_views.public_categories_list, name="public-categories-list"),

    # Admin Categories Management
    path("admin/categories/", category_views.admin_categories_list, name="admin-categories-list"),
    path("admin/categories/upload-image/", category_views.admin_category_upload_image, name="admin-category-upload-image"),
    path("admin/categories/<int:cat_id>/", category_views.admin_category_detail, name="admin-category-detail"),
    path("admin/categories/<int:cat_id>/toggle-status/", category_views.admin_category_toggle_status, name="admin-category-toggle-status"),

    # Public & Checkout Course Bundles
    path("bundles/", bundle_views.public_bundles_list, name="public-bundles-list"),
    path("bundles/<slug:slug>/", bundle_views.public_bundle_detail, name="public-bundle-detail"),
    path("bundles/<slug:slug>/checkout-quote/", bundle_views.bundle_checkout_quote, name="bundle-checkout-quote"),
    path("bundles/<slug:slug>/checkout/", bundle_views.bundle_checkout, name="bundle-checkout"),

    # Admin Course Bundles Management
    path("admin/bundles/", bundle_views.admin_bundles_list, name="admin-bundles-list"),
    path("admin/bundles/available-courses/", bundle_views.admin_bundle_available_courses, name="admin-bundle-available-courses"),
    path("admin/bundles/upload-image/", bundle_views.admin_bundle_upload_image, name="admin-bundle-upload-image"),
    path("admin/bundles/<int:bundle_id>/", bundle_views.admin_bundle_detail, name="admin-bundle-detail"),
    path("admin/bundles/<int:bundle_id>/publish/", bundle_views.admin_bundle_publish, name="admin-bundle-publish"),
    path("admin/bundles/<int:bundle_id>/unpublish/", bundle_views.admin_bundle_unpublish, name="admin-bundle-unpublish"),
    path("admin/bundles/<int:bundle_id>/archive/", bundle_views.admin_bundle_archive, name="admin-bundle-archive"),
    path("admin/bundles/<int:bundle_id>/duplicate/", bundle_views.admin_bundle_duplicate, name="admin-bundle-duplicate"),
    path("admin/bundles/<int:bundle_id>/analytics/", bundle_views.admin_bundle_analytics, name="admin-bundle-analytics"),

    # Admin Reports & Business Intelligence
    path("admin/reports/options/", report_views.report_options, name="admin-reports-options"),
    path("admin/reports/overview/", report_views.report_overview, name="admin-reports-overview"),
    path("admin/reports/revenue/", report_views.report_revenue, name="admin-reports-revenue"),
    path("admin/reports/student-progress/", report_views.report_student_progress, name="admin-reports-student-progress"),
    path("admin/reports/attendance/", report_views.report_attendance, name="admin-reports-attendance"),
    path("admin/reports/notifications/", report_views.report_notifications, name="admin-reports-notifications"),
    path("admin/reports/export/csv/", report_views.report_export_csv, name="admin-reports-export-csv"),
    path("admin/reports/export/pdf/", report_views.report_export_pdf, name="admin-reports-export-pdf"),

    # Admin Instructor Management
    path("admin/instructors/", instructor_views.admin_instructors_list, name="admin-instructors-list"),
    path("admin/instructors/<int:instructor_id>/", instructor_views.admin_instructor_detail, name="admin-instructor-detail"),
    path("admin/instructors/<int:instructor_id>/activate/", instructor_views.admin_instructor_activate, name="admin-instructor-activate"),
    path("admin/instructors/<int:instructor_id>/deactivate/", instructor_views.admin_instructor_deactivate, name="admin-instructor-deactivate"),
    path("admin/instructors/<int:instructor_id>/courses/", instructor_views.admin_instructor_courses, name="admin-instructor-courses"),
    path("admin/instructors/<int:instructor_id>/courses/<int:course_id>/", instructor_views.admin_instructor_course_remove, name="admin-instructor-course-remove"),
    path("admin/instructors/<int:instructor_id>/analytics/", instructor_views.admin_instructor_analytics, name="admin-instructor-analytics"),
    path("admin/instructors/<int:instructor_id>/resend-invitation/", instructor_views.admin_instructor_resend_invitation, name="admin-instructor-resend-invite"),
    path("admin/instructors/<int:instructor_id>/cancel-invitation/", instructor_views.admin_instructor_cancel_invitation, name="admin-instructor-cancel-invite"),

    # Instructor Invitation Acceptance & Dedicated Instructor Portal APIs
    path("auth/instructor-invitation/", instructor_views.instructor_invitation_accept, name="instructor-invitation-accept"),
    path("instructor/overview/", instructor_views.instructor_overview, name="instructor-overview"),
    path("instructor/courses/", instructor_views.instructor_courses_list, name="instructor-courses-list"),
    path("instructor/courses/<int:course_id>/", instructor_views.instructor_course_detail, name="instructor-course-detail"),
    path("instructor/students/", instructor_views.instructor_students_list, name="instructor-students-list"),
    path("instructor/students/<int:student_id>/progress/", instructor_views.instructor_student_progress, name="instructor-student-progress"),
    path("instructor/analytics/", instructor_views.instructor_analytics, name="instructor-analytics"),

    # Enterprise Notification & Communication Management System
    path("notifications/dashboard/", notification_views.notifications_dashboard, name="notifications-dashboard"),
    path("notifications/options/", notification_views.notifications_options, name="notifications-options"),
    path("notifications/preview-audience/", notification_views.notifications_preview_audience, name="notifications-preview-audience"),
    path("notifications/campaigns/", notification_views.notifications_campaigns_list, name="notifications-campaigns-list"),
    path("notifications/campaigns/<uuid:campaign_id>/", notification_views.notifications_campaign_detail, name="notifications-campaign-detail"),
    path("notifications/campaigns/<uuid:campaign_id>/duplicate/", notification_views.notifications_campaign_duplicate, name="notifications-campaign-duplicate"),
    path("notifications/campaigns/<uuid:campaign_id>/retry/", notification_views.notifications_campaign_retry, name="notifications-campaign-retry"),
    path("notifications/campaigns/<uuid:campaign_id>/deliveries/", notification_views.notifications_campaign_deliveries, name="notifications-campaign-deliveries"),
    path("notifications/campaigns/<uuid:campaign_id>/export/", notification_views.notifications_campaign_export, name="notifications-campaign-export"),
    path("notifications/deliveries/failed/", notification_views.notifications_failed_deliveries, name="notifications-failed-deliveries"),
    path("notifications/templates/", notification_views.notifications_templates_list, name="notifications-templates-list"),
    path("notifications/templates/<int:tpl_id>/", notification_views.notifications_template_detail, name="notifications-template-detail"),
    path("notifications/settings/", notification_views.notifications_settings_view, name="notifications-settings"),
    path("notifications/push/subscribe/", notification_views.notifications_push_subscribe, name="notifications-push-subscribe"),
    path("notifications/push/unsubscribe/", notification_views.notifications_push_unsubscribe, name="notifications-push-unsubscribe"),

    # Live Classes (Admin, Instructor, Student, Webhook)
    path("live-classes/admin/options/", live_views.admin_live_options, name="live-admin-options"),
    path("live-classes/admin/analytics/", live_views.admin_live_analytics, name="live-admin-analytics"),
    path("live-classes/admin/", live_views.admin_live_class_list, name="live-admin-list"),
    path("live-classes/admin/<int:session_id>/", live_views.admin_live_class_detail, name="live-admin-detail"),
    path("live-classes/admin/<int:session_id>/cancel/", live_views.admin_live_session_cancel, name="live-admin-cancel"),
    path("live-classes/admin/<int:session_id>/reschedule/", live_views.admin_live_session_reschedule, name="live-admin-reschedule"),
    path("live-classes/sessions/<int:session_id>/start/", live_views.admin_live_session_start, name="live-session-start"),
    path("live-classes/sessions/<int:session_id>/end/", live_views.admin_live_session_end, name="live-session-end"),
    path("live-classes/sessions/<int:session_id>/attendance/", live_views.admin_live_session_attendance, name="live-session-attendance"),
    path("live-classes/sessions/<int:session_id>/recording/", live_views.admin_live_session_recording, name="live-session-recording"),
    path("live-classes/student/", live_views.student_live_classes, {"scope": "all"}, name="live-student-all"),
    path("live-classes/student/upcoming/", live_views.student_live_classes, {"scope": "upcoming"}, name="live-student-upcoming"),
    path("live-classes/student/live-now/", live_views.student_live_classes, {"scope": "live_now"}, name="live-student-live-now"),
    path("live-classes/student/past/", live_views.student_live_classes, {"scope": "past"}, name="live-student-past"),
    path("live-classes/student/recordings/", live_views.student_live_classes, {"scope": "recordings"}, name="live-student-recordings"),
    path("live-classes/student/attendance/", live_views.student_live_classes, {"scope": "attendance"}, name="live-student-attendance"),
    path("live-classes/sessions/<int:session_id>/details/", live_views.student_live_session_details, name="live-session-details"),
    path("live-classes/sessions/<int:session_id>/join/", live_views.student_live_session_join, name="live-session-join"),
    path("live-classes/sessions/<int:session_id>/leave/", live_views.student_live_session_leave, name="live-session-leave"),
    path("live-classes/sessions/<int:session_id>/reminders/", live_views.student_live_session_reminders, name="live-session-reminders"),
    path("live-classes/sessions/<int:session_id>/calendar.ics", live_views.student_live_session_calendar_ics, name="live-session-calendar-ics"),
    path("live-classes/sessions/<int:session_id>/recording-playback/", live_views.student_live_recording_playback, name="live-session-recording-playback"),
    path("live-classes/webhooks/livekit/", live_views.livekit_webhook, name="livekit-webhook"),

    # ==========================================================================
    # ENTERPRISE WEBSITE CMS, VISUAL BUILDER, BLOG, MEDIA, SEO & ANALYTICS
    # ==========================================================================
    # Public Website CMS & SEO
    path("public/contact/", cms_website_views.public_contact_submit, name="public-contact-submit"),
    path("public/website/config/", cms_website_views.public_website_config, name="public-website-config"),
    path("public/website/homepage/", cms_website_views.public_website_homepage, name="public-website-homepage"),
    path("public/website/menus/", cms_website_views.public_website_menus, name="public-website-menus"),
    path("public/website/announcements/", cms_website_views.public_website_announcements, name="public-website-announcements"),
    path("public/website/pages/<slug:slug>/", cms_website_views.public_website_page_detail, name="public-website-page-detail"),
    path("public/sitemap.xml", cms_website_views.public_sitemap_xml, name="public-sitemap-xml"),
    path("public/robots.txt", cms_website_views.public_robots_txt, name="public-robots-txt"),

    # Admin Website CMS
    path("admin/website/overview/", cms_website_views.admin_website_overview, name="admin-website-overview"),
    path("admin/website/settings/", cms_website_views.admin_website_settings, name="admin-website-settings"),
    path("admin/website/homepage/", cms_website_views.admin_website_homepage, name="admin-website-homepage"),
    path("admin/website/publish/", cms_website_views.admin_website_publish, name="admin-website-publish"),
    path("admin/website/revisions/", cms_website_views.admin_website_revisions, name="admin-website-revisions"),
    path("admin/website/revisions/<uuid:rev_id>/restore/", cms_website_views.admin_website_revision_restore, name="admin-website-revision-restore"),

    # Admin Website Pages
    path("admin/pages/", cms_website_views.admin_pages_list, name="admin-pages-list"),
    path("admin/pages/<uuid:page_id>/", cms_website_views.admin_page_detail, name="admin-page-detail"),
    path("admin/pages/<uuid:page_id>/submit-review/", cms_website_views.admin_page_submit_review, name="admin-page-submit-review"),
    path("admin/pages/<uuid:page_id>/publish/", cms_website_views.admin_page_publish, name="admin-page-publish"),
    path("admin/pages/<uuid:page_id>/schedule/", cms_website_views.admin_page_schedule, name="admin-page-schedule"),

    # Admin Navigation & Announcements
    path("admin/website/menus/", cms_website_views.admin_menus_list, name="admin-menus-list"),
    path("admin/website/menus/<int:menu_id>/", cms_website_views.admin_menu_detail, name="admin-menu-detail"),
    path("admin/website/menus/<int:menu_id>/publish/", cms_website_views.admin_menu_publish, name="admin-menu-publish"),
    path("admin/website/announcements/", cms_website_views.admin_announcements_list, name="admin-announcements-list"),
    path("admin/website/announcements/<int:ann_id>/", cms_website_views.admin_announcement_detail, name="admin-announcement-detail"),

    # Scheduled Publishing & SEO Audit
    path("admin/cms/scheduled/", cms_website_views.admin_scheduled_jobs, name="admin-cms-scheduled"),
    path("admin/cms/scheduled/run-due/", cms_website_views.admin_scheduled_run_due, name="admin-cms-scheduled-run-due"),
    path("admin/cms/scheduled/<uuid:job_id>/cancel/", cms_website_views.admin_scheduled_cancel, name="admin-cms-scheduled-cancel"),
    path("admin/cms/seo/", cms_website_views.admin_cms_seo_audit, name="admin-cms-seo-audit"),

    # Public Blog & Content Analytics Tracking
    path("blog/", cms_blog_media_views.public_blog_list, name="public-blog-list"),
    path("blog/categories/", cms_blog_media_views.public_blog_categories, name="public-blog-categories"),
    path("blog/tags/", cms_blog_media_views.public_blog_tags, name="public-blog-tags"),
    path("blog/analytics/track/", cms_blog_media_views.public_blog_track_event, name="public-blog-track"),
    path("blog/<slug:slug>/", cms_blog_media_views.public_blog_detail, name="public-blog-detail"),

    # Admin Blog & Editorial Workflow
    path("admin/blog/", cms_blog_media_views.admin_blog_list, name="admin-blog-list"),
    path("admin/blog/categories/", cms_blog_media_views.admin_blog_categories_list, name="admin-blog-categories-list"),
    path("admin/blog/categories/<int:cat_id>/", cms_blog_media_views.admin_blog_category_detail, name="admin-blog-category-detail"),
    path("admin/blog/tags/", cms_blog_media_views.admin_blog_tags_list, name="admin-blog-tags-list"),
    path("admin/blog/tags/<int:tag_id>/", cms_blog_media_views.admin_blog_tag_detail, name="admin-blog-tag-detail"),
    path("admin/blog/<uuid:post_id>/", cms_blog_media_views.admin_blog_detail, name="admin-blog-detail"),
    path("admin/blog/<uuid:post_id>/submit-review/", cms_blog_media_views.admin_blog_submit_review, name="admin-blog-submit-review"),
    path("admin/blog/<uuid:post_id>/approve/", cms_blog_media_views.admin_blog_approve, name="admin-blog-approve"),
    path("admin/blog/<uuid:post_id>/publish/", cms_blog_media_views.admin_blog_publish, name="admin-blog-publish"),
    path("admin/blog/<uuid:post_id>/schedule/", cms_blog_media_views.admin_blog_schedule, name="admin-blog-schedule"),
    path("admin/blog/<uuid:post_id>/archive/", cms_blog_media_views.admin_blog_archive, name="admin-blog-archive"),
    path("admin/blog/<uuid:post_id>/revisions/", cms_blog_media_views.admin_blog_revisions, name="admin-blog-revisions"),
    path("admin/blog/<uuid:post_id>/revisions/<uuid:revision_id>/restore/", cms_blog_media_views.admin_blog_revision_restore, name="admin-blog-revision-restore"),

    # Centralized Media Library
    path("admin/media/", cms_blog_media_views.admin_media_list, name="admin-media-list"),
    path("admin/media/upload/", cms_blog_media_views.admin_media_upload, name="admin-media-upload"),
    path("admin/media/<uuid:media_id>/", cms_blog_media_views.admin_media_detail, name="admin-media-detail"),

    # Content Analytics
    path("admin/cms/analytics/overview/", cms_blog_media_views.admin_cms_analytics_overview, name="admin-cms-analytics-overview"),
    path("admin/cms/analytics/articles/", cms_blog_media_views.admin_cms_analytics_articles, name="admin-cms-analytics-articles"),
    path("admin/cms/analytics/categories/", cms_blog_media_views.admin_cms_analytics_categories, name="admin-cms-analytics-categories"),
    path("admin/cms/analytics/timeline/", cms_blog_media_views.admin_cms_analytics_timeline, name="admin-cms-analytics-timeline"),
]
