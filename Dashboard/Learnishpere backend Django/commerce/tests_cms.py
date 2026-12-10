import io
import json
from datetime import timedelta

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client, TestCase
from django.utils import timezone
from PIL import Image

from accounts.models import CustomRole, User
from commerce.cms_services import run_due_publications
from commerce.models import (
    BlogCategory,
    BlogPost,
    ContentAnalyticsEvent,
    ContentMedia,
    ContentPublicationState,
    ContentRevision,
    PlatformSetting,
    ScheduledPublication,
)


class EnterpriseCmsIntegrationTests(TestCase):
    def setUp(self):
        self.client = Client()
        self.admin = User.objects.create_user(
            email="cms-admin@learnisphere.com",
            password="StrongPassword123!",
            full_name="CMS Super Admin",
            role=User.Role.SUPER_ADMIN,
            is_staff=True,
            is_email_verified=True,
        )
        self.student = User.objects.create_user(
            email="cms-student@learnisphere.com",
            password="StrongPassword123!",
            full_name="CMS Student",
            role=User.Role.STUDENT,
            is_email_verified=True,
        )
        self.editor_role = CustomRole.objects.create(
            name="Test Content Editor",
            slug="test-content-editor",
            permissions=["cms.view", "cms.edit", "cms.media", "cms.seo"],
        )
        self.editor = User.objects.create_user(
            email="cms-editor@learnisphere.com",
            password="StrongPassword123!",
            full_name="CMS Editor",
            role=User.Role.INSTRUCTOR,
            custom_role=self.editor_role,
            is_email_verified=True,
        )

    def test_workflow_a_homepage_builder_publish_and_rollback(self):
        self.client.force_login(self.admin)

        # 1. Fetch initial homepage
        res = self.client.get("/api/admin/website/homepage/")
        self.assertEqual(res.status_code, 200)
        hp = res.json()["homepage"]
        sections = hp["draft_sections"]
        self.assertGreaterEqual(len(sections), 10)

        # 2. Edit hero heading & reorder sections (save draft)
        hero = next(s for s in sections if s["type"] == "hero")
        original_heading = hero["content"]["heading"]
        hero["content"]["heading"] = "Updated Enterprise Hero Headline"
        reordered = [sections[1], sections[0], *sections[2:]]

        patch_res = self.client.patch(
            "/api/admin/website/homepage/",
            data=json.dumps({"sections": reordered}),
            content_type="application/json",
        )
        self.assertEqual(patch_res.status_code, 200)

        # Public homepage must still show original published heading until published
        pub_before = self.client.get("/api/public/website/homepage/").json()
        pub_hero_before = next(s for s in pub_before["sections"] if s["type"] == "hero")
        self.assertEqual(pub_hero_before["content"]["heading"], original_heading)

        # 3. Publish homepage
        pub_res = self.client.post(
            "/api/admin/website/publish/",
            data=json.dumps({"summary": "Published new hero"}),
            content_type="application/json",
        )
        self.assertEqual(pub_res.status_code, 200)

        pub_after = self.client.get("/api/public/website/homepage/").json()
        pub_hero_after = next(s for s in pub_after["sections"] if s["type"] == "hero")
        self.assertEqual(pub_hero_after["content"]["heading"], "Updated Enterprise Hero Headline")

        # 4. Rollback to initial revision #1
        rev_list = self.client.get("/api/admin/website/revisions/?entity_type=homepage").json()["results"]
        first_rev = min(rev_list, key=lambda r: r["revision_number"])
        restore_res = self.client.post(f"/api/admin/website/revisions/{first_rev['id']}/restore/")
        self.assertEqual(restore_res.status_code, 200)

        pub_restored = self.client.get("/api/public/website/homepage/").json()
        pub_hero_restored = next(s for s in pub_restored["sections"] if s["type"] == "hero")
        self.assertEqual(pub_hero_restored["content"]["heading"], original_heading)

    def test_workflow_b_editorial_publishing_sanitization_sitemap_and_analytics(self):
        cat = BlogCategory.objects.create(name="Architecture", slug="architecture")
        self.client.force_login(self.editor)

        # Editor creates draft with XSS attempt inside text
        create_res = self.client.post(
            "/api/admin/blog/",
            data=json.dumps({
                "title": "Enterprise CMS Architecture",
                "excerpt": "How to build a modular CMS.",
                "category_id": cat.id,
                "content_json": [
                    {"id": "b1", "type": "heading", "level": 2, "text": "Core Design"},
                    {"id": "b2", "type": "paragraph", "text": "<script>alert(1)</script>Clean architectural patterns."},
                ],
                "seo_title": "Enterprise CMS Architecture — LearnIsphere",
                "seo_description": "Deep dive into modular CMS design.",
            }),
            content_type="application/json",
        )
        self.assertEqual(create_res.status_code, 201)
        article = create_res.json()["article"]
        post_id = article["id"]
        slug = article["slug"]

        # Verify script tag was sanitized out
        para_text = article["content_json"][1]["text"]
        self.assertNotIn("<script>", para_text)
        self.assertIn("Clean architectural patterns.", para_text)

        # Draft must NOT be public
        anon_client = Client()
        self.assertEqual(anon_client.get(f"/api/blog/{slug}/").status_code, 404)

        # Submit for review
        sub_res = self.client.post(
            f"/api/admin/blog/{post_id}/submit-review/",
            data=json.dumps({"comment": "Ready for review"}),
            content_type="application/json",
        )
        self.assertEqual(sub_res.status_code, 200)
        self.assertEqual(sub_res.json()["article"]["status"], "in_review")

        # Editor cannot publish directly (missing cms.publish)
        forbidden_pub = self.client.post(f"/api/admin/blog/{post_id}/publish/", data="{}", content_type="application/json")
        self.assertEqual(forbidden_pub.status_code, 403)

        # Super admin approves & publishes
        self.client.force_login(self.admin)
        self.client.post(
            f"/api/admin/blog/{post_id}/approve/",
            data=json.dumps({"action": "approve", "comment": "Looks great"}),
            content_type="application/json",
        )
        pub_res = self.client.post(f"/api/admin/blog/{post_id}/publish/", data="{}", content_type="application/json")
        self.assertEqual(pub_res.status_code, 200)

        # Now public and in sitemap.xml
        pub_detail = anon_client.get(f"/api/blog/{slug}/")
        self.assertEqual(pub_detail.status_code, 200)
        sitemap = anon_client.get("/api/public/sitemap.xml")
        self.assertEqual(sitemap.status_code, 200)
        self.assertIn(f"/resources/{slug}", sitemap.content.decode("utf-8"))

        # Track view twice (second within 15 min should deduplicate)
        t1 = anon_client.post(
            "/api/blog/analytics/track/",
            data=json.dumps({"event_type": "article_view", "slug": slug}),
            content_type="application/json",
        )
        self.assertTrue(t1.json()["tracked"])
        t2 = anon_client.post(
            "/api/blog/analytics/track/",
            data=json.dumps({"event_type": "article_view", "slug": slug}),
            content_type="application/json",
        )
        self.assertFalse(t2.json()["tracked"])
        self.assertEqual(ContentAnalyticsEvent.objects.filter(post_id=post_id).count(), 1)

    def test_workflow_c_media_upload_usage_tracking_and_delete_guard(self):
        self.client.force_login(self.admin)
        buf = io.BytesIO()
        Image.new("RGB", (120, 80), color=(125, 128, 220)).save(buf, format="PNG")
        buf.seek(0)
        img_file = SimpleUploadedFile("hero-banner.png", buf.read(), content_type="image/png")

        up_res = self.client.post("/api/admin/media/upload/", {"file": img_file, "category": "article_cover"})
        self.assertEqual(up_res.status_code, 201)
        media = up_res.json()["media"]
        self.assertEqual(media["width"], 120)
        self.assertEqual(media["height"], 80)
        self.assertTrue(media["webp_url"].endswith(".webp"))

        # Reference media in a BlogPost
        post_res = self.client.post(
            "/api/admin/blog/",
            data=json.dumps({
                "title": "Media Referenced Guide",
                "cover_image_url": media["webp_url"],
                "content_json": [{"id": "b1", "type": "paragraph", "text": "Content"}],
            }),
            content_type="application/json",
        )
        self.assertEqual(post_res.status_code, 201)

        # Deletion must be blocked with 409 while referenced
        del_res = self.client.delete(f"/api/admin/media/{media['id']}/")
        self.assertEqual(del_res.status_code, 409)

    def test_workflow_d_scheduled_publication_idempotency(self):
        self.client.force_login(self.admin)
        create_res = self.client.post(
            "/api/admin/blog/",
            data=json.dumps({
                "title": "Scheduled Launch Guide",
                "content_json": [{"id": "b1", "type": "paragraph", "text": "Scheduled body"}],
            }),
            content_type="application/json",
        )
        post_id = create_res.json()["article"]["id"]
        slug = create_res.json()["article"]["slug"]

        future_time = (timezone.now() + timedelta(minutes=10)).isoformat()
        sched_res = self.client.post(
            f"/api/admin/blog/{post_id}/schedule/",
            data=json.dumps({"scheduled_for": future_time}),
            content_type="application/json",
        )
        self.assertEqual(sched_res.status_code, 200)

        # Before scheduled time, article must remain private
        self.assertEqual(Client().get(f"/api/blog/{slug}/").status_code, 404)

        # Move job to due and run scheduler twice — idempotent
        ScheduledPublication.objects.filter(id=sched_res.json()["scheduled_job_id"]).update(
            scheduled_for=timezone.now() - timedelta(minutes=1)
        )
        r1 = run_due_publications()
        self.assertEqual(r1["succeeded"], 1)
        r2 = run_due_publications()
        self.assertEqual(r2["processed"], 0)

        self.assertEqual(Client().get(f"/api/blog/{slug}/").status_code, 200)

    def test_rbac_and_public_config_security(self):
        # Student cannot access admin CMS endpoints
        self.client.force_login(self.student)
        self.assertEqual(self.client.get("/api/admin/website/overview/").status_code, 403)
        self.assertEqual(self.client.get("/api/admin/blog/").status_code, 403)

        # Non-super-admin cannot inject custom scripts
        self.client.force_login(self.editor)
        res = self.client.patch(
            "/api/admin/website/settings/",
            data=json.dumps({"custom_head_scripts": "<script>evil()</script>"}),
            content_type="application/json",
        )
        self.assertEqual(res.status_code, 403)

        # Public website config must never expose private SMTP or custom scripts
        ps = PlatformSetting.get_settings()
        ps.smtp_password = "super-secret-smtp-password"
        ps.custom_head_scripts = "<script>console.log('admin')</script>"
        ps.save()
        pub_cfg = Client().get("/api/public/website/config/").json()
        self.assertNotIn("smtp_password", pub_cfg)
        self.assertNotIn("custom_head_scripts", pub_cfg)
