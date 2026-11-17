import json
import tempfile
import uuid
from decimal import Decimal
from urllib.parse import urlparse
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client, TestCase, override_settings
from django.utils import timezone

from .models import Course, CourseLesson, CourseModule, Coupon, Enrollment, Order

User = get_user_model()


@override_settings(
    RAZORPAY_KEY_ID="rzp_test_key",
    RAZORPAY_KEY_SECRET="test-secret",
    RAZORPAY_WEBHOOK_SECRET="test-webhook-secret",
    COMMERCE_TAX_RATE="0",
    PAYMENT_TEST_MODE=False,
)
class CommerceTests(TestCase):
    def setUp(self):
        self.student = User.objects.create_user(
            email="student@example.com",
            full_name="Student",
            password="Secure-Learning-Password-938!",
            is_email_verified=True,
        )
        self.course = Course.objects.create(
            slug="business-analysis",
            title="Business Analysis",
            category="Business",
            qualification=Course.Qualification.CERTIFICATION,
            description="A course description.",
            published=True,
            selling_price=Decimal("40.00"),
            list_price=Decimal("50.00"),
            currency="INR",
        )
        CourseModule.objects.create(course=self.course, title="Foundations", position=1)
        self.client.force_login(self.student)

    def start_checkout(self, *, payload=None, key=None):
        request = {
            "course_ids": [self.course.pk],
            "terms_accepted": True,
            "total": "0.01",
        }
        request.update(payload or {})
        with patch("commerce.views.payments.create_order", return_value="order_gateway_1") as create_order:
            response = self.client.post(
                "/api/checkout/",
                data=json.dumps(request),
                content_type="application/json",
                HTTP_IDEMPOTENCY_KEY=key or str(uuid.uuid4()),
            )
        return response, create_order

    def test_public_catalogue_returns_real_price_or_unavailable_without_placeholder_copy(self):
        response = self.client.get("/api/courses/")
        self.assertEqual(response.status_code, 200)
        course = next(
            item for item in response.json()["results"] if item["slug"] == self.course.slug
        )
        self.assertEqual(course["price"], "40.00")
        self.assertEqual(course["list_price"], "50.00")
        self.assertEqual(course["discount_percent"], 20)

        self.course.selling_price = None
        self.course.list_price = None
        self.course.save(update_fields=("selling_price", "list_price"))
        course = next(
            item
            for item in self.client.get("/api/courses/").json()["results"]
            if item["slug"] == self.course.slug
        )
        self.assertIsNone(course["price"])
        self.assertFalse(course["purchasable"])
        self.assertNotIn("Pricing available on enquiry", json.dumps(course))

    def test_checkout_uses_database_price_and_verifies_payment_before_enrollment(self):
        response, create_order = self.start_checkout()
        self.assertEqual(response.status_code, 201)
        order_payload = response.json()["order"]
        order = Order.objects.get(pk=order_payload["id"])
        self.assertEqual(order.total_amount, Decimal("40.00"))
        self.assertEqual(create_order.call_args.args[0].total_amount, Decimal("40.00"))
        self.assertEqual(Enrollment.objects.count(), 0)

        provider_payment = {
            "id": "payment_gateway_1",
            "order_id": "order_gateway_1",
            "amount": 4000,
            "currency": "INR",
            "status": "captured",
        }
        with (
            patch("commerce.views.payments.verify_checkout_signature", return_value=True),
            patch("commerce.views.payments.fetch_payment", return_value=provider_payment),
        ):
            verified = self.client.post(
                "/api/payments/verify/",
                {
                    "order_id": str(order.pk),
                    "payment_id": provider_payment["id"],
                    "signature": "valid",
                },
                content_type="application/json",
            )
        self.assertEqual(verified.status_code, 200)
        self.assertEqual(Enrollment.objects.count(), 1)
        self.assertEqual(Order.objects.get(pk=order.pk).status, Order.Status.PAID)

        with (
            patch("commerce.views.payments.verify_checkout_signature", return_value=True),
            patch("commerce.views.payments.fetch_payment", return_value=provider_payment),
        ):
            repeated = self.client.post(
                "/api/payments/verify/",
                {
                    "order_id": str(order.pk),
                    "payment_id": provider_payment["id"],
                    "signature": "valid",
                },
                content_type="application/json",
            )
        self.assertEqual(repeated.status_code, 200)
        self.assertEqual(Enrollment.objects.count(), 1)

    def test_checkout_rejects_unavailable_or_already_owned_courses(self):
        self.course.selling_price = None
        self.course.save(update_fields=("selling_price",))
        response, _ = self.start_checkout()
        self.assertEqual(response.status_code, 409)
        self.assertEqual(Order.objects.count(), 0)

        self.course.selling_price = Decimal("40.00")
        self.course.save(update_fields=("selling_price",))
        Enrollment.objects.create(
            student=self.student,
            course=self.course,
            order_item=self._paid_order_item(),
        )
        response, _ = self.start_checkout()
        self.assertEqual(response.status_code, 409)

    def _paid_order_item(self):
        order = Order.objects.create(
            student=self.student,
            currency="INR",
            subtotal=Decimal("40.00"),
            total_amount=Decimal("40.00"),
            terms_accepted_at=timezone.now(),
        )
        from .models import OrderItem

        return OrderItem.objects.create(
            order=order,
            course=self.course,
            course_title=self.course.title,
            unit_price=Decimal("40.00"),
            currency="INR",
        )

    def test_invalid_payment_signature_never_grants_access(self):
        response, _ = self.start_checkout()
        order_id = response.json()["order"]["id"]
        with patch("commerce.views.payments.verify_checkout_signature", return_value=False):
            rejected = self.client.post(
                "/api/payments/verify/",
                {"order_id": order_id, "payment_id": "payment_gateway_1", "signature": "invalid"},
                content_type="application/json",
            )
        self.assertEqual(rejected.status_code, 400)
        self.assertEqual(Enrollment.objects.count(), 0)
        self.assertEqual(Order.objects.get(pk=order_id).status, Order.Status.PENDING)

    def test_paid_resources_are_only_returned_to_an_active_enrolled_student(self):
        module = self.course.modules.first()
        lesson = CourseLesson.objects.create(
            module=module,
            title="Paid lesson",
            published=True,
            protected_resource_url="https://media.example.test/private-video.mp4",
        )
        endpoint = f"/api/enrollments/my-courses/{self.student.pk}/lessons/{lesson.pk}/"
        anonymous = Client().get(endpoint)
        self.assertEqual(anonymous.status_code, 401)

        other_student = User.objects.create_user(
            email="other@example.com",
            full_name="Other Student",
            password="Secure-Learning-Password-948!",
            is_email_verified=True,
        )
        other_client = Client()
        other_client.force_login(other_student)
        self.assertEqual(other_client.get(endpoint).status_code, 404)

        enrollment = Enrollment.objects.create(
            student=self.student,
            course=self.course,
            order_item=self._paid_order_item(),
        )
        endpoint = f"/api/enrollments/my-courses/{enrollment.pk}/lessons/{lesson.pk}/"
        response = self.client.get(endpoint)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["lesson"]["resource_url"], lesson.protected_resource_url)

    def test_public_course_detail_only_exposes_enabled_preview_resources(self):
        module = self.course.modules.first()
        preview = CourseLesson.objects.create(
            module=module,
            title="Free preview",
            published=True,
            is_preview=True,
            preview_content="Preview text",
            preview_resource_url="https://media.example.test/preview.mp4",
            protected_resource_url="https://media.example.test/private-video.mp4",
        )
        paid = CourseLesson.objects.create(
            module=module,
            title="Paid lesson",
            published=True,
            protected_resource_url="https://media.example.test/private-video.mp4",
            position=1,
        )
        response = self.client.get(f"/api/courses/{self.course.slug}/")
        serialized = json.dumps(response.json())
        self.assertIn("Preview text", serialized)
        self.assertNotIn(preview.preview_resource_url, serialized)
        self.assertNotIn(paid.protected_resource_url, serialized)

        private_preview = self.client.get(
            f"/api/courses/{self.course.slug}/lessons/{paid.pk}/preview/"
        )
        self.assertEqual(private_preview.status_code, 404)
        public_preview = self.client.get(
            f"/api/courses/{self.course.slug}/lessons/{preview.pk}/preview/"
        )
        self.assertEqual(public_preview.status_code, 200)
        self.assertEqual(public_preview.json()["lesson"]["resource_url"], preview.preview_resource_url)

    def test_admin_commerce_api_rejects_student_accounts(self):
        response = self.client.get("/api/admin/courses/")
        self.assertEqual(response.status_code, 403)

    def test_super_admin_can_manage_curriculum_without_exposing_paid_resources(self):
        create_module = self.client.post(
            f"/api/admin/courses/{self.course.pk}/modules/",
            {"title": "New module", "description": "Module overview"},
            content_type="application/json",
        )
        self.assertEqual(create_module.status_code, 403)

        admin = User.objects.create_user(
            email="superadmin@example.com",
            full_name="Super Admin",
            password="Secure-Learning-Password-948!",
            role=User.Role.SUPER_ADMIN,
            is_staff=True,
            is_superuser=True,
            is_email_verified=True,
        )
        admin_client = Client()
        admin_client.force_login(admin)
        course_data = next(
            item
            for item in admin_client.get("/api/admin/courses/").json()["results"]
            if item["id"] == self.course.pk
        )
        self.assertEqual(course_data["enrollment_count"], 0)
        self.assertTrue(course_data["updated_at"])

        create_module = admin_client.post(
            f"/api/admin/courses/{self.course.pk}/modules/",
            {
                "title": "New module",
                "description": "Module overview",
                "learning_objectives": ["Plan an analysis"],
                "thumbnail_url": "https://media.example.test/module.jpg",
            },
            content_type="application/json",
        )
        self.assertEqual(create_module.status_code, 201)
        module_id = create_module.json()["module"]["id"]
        self.assertEqual(create_module.json()["module"]["learning_objectives"], ["Plan an analysis"])
        update_module = admin_client.post(
            f"/api/admin/modules/{module_id}/",
            {"title": "Updated module", "description": "Revised module overview"},
            content_type="application/json",
        )
        self.assertEqual(update_module.status_code, 200)
        self.assertEqual(update_module.json()["module"]["title"], "Updated module")
        reorder_modules = admin_client.post(
            f"/api/admin/courses/{self.course.pk}/modules/reorder/",
            {"module_ids": [module_id, self.course.modules.first().pk]},
            content_type="application/json",
        )
        self.assertEqual(reorder_modules.status_code, 200)
        self.assertEqual(reorder_modules.json()["modules"][0]["id"], module_id)
        create_lesson = admin_client.post(
            f"/api/admin/modules/{module_id}/lessons/",
            {
                "title": "Draft lesson",
                "type": "video",
                "duration": "12 minutes",
                "published": True,
                "is_required": False,
                "download_allowed": True,
                "completion_rule": "watch",
                "protected_resource_url": "https://media.example.test/private-video.mp4",
            },
            content_type="application/json",
        )
        self.assertEqual(create_lesson.status_code, 201)
        lesson_id = create_lesson.json()["lesson"]["id"]
        self.assertTrue(create_lesson.json()["lesson"]["download_allowed"])
        second_lesson = admin_client.post(
            f"/api/admin/modules/{module_id}/lessons/",
            {"title": "Second lesson", "type": "reading"},
            content_type="application/json",
        )
        self.assertEqual(second_lesson.status_code, 201)
        second_lesson_id = second_lesson.json()["lesson"]["id"]
        reorder_lessons = admin_client.post(
            f"/api/admin/modules/{module_id}/lessons/reorder/",
            {"lesson_ids": [second_lesson_id, lesson_id]},
            content_type="application/json",
        )
        self.assertEqual(reorder_lessons.status_code, 200)
        self.assertEqual(reorder_lessons.json()["lessons"][0]["id"], second_lesson_id)
        update_lesson = admin_client.post(
            f"/api/admin/lessons/{lesson_id}/",
            {"title": "Published lesson"},
            content_type="application/json",
        )
        self.assertEqual(update_lesson.status_code, 200)
        self.assertEqual(update_lesson.json()["lesson"]["title"], "Published lesson")
        Enrollment.objects.create(
            student=self.student,
            course=self.course,
            order_item=self._paid_order_item(),
        )
        course_data = next(
            item
            for item in admin_client.get("/api/admin/courses/").json()["results"]
            if item["id"] == self.course.pk
        )
        self.assertEqual(course_data["enrollment_count"], 1)

        public_detail = self.client.get(f"/api/courses/{self.course.slug}/")
        self.assertEqual(public_detail.status_code, 200)
        self.assertNotIn(
            "https://media.example.test/private-video.mp4",
            json.dumps(public_detail.json()),
        )
        delete_module = admin_client.post(
            f"/api/admin/modules/{module_id}/",
            {"delete": True},
            content_type="application/json",
        )
        self.assertEqual(delete_module.status_code, 200)
        self.assertFalse(CourseModule.objects.filter(pk=module_id).exists())

    def test_course_editor_metadata_is_admin_only(self):
        admin = User.objects.create_user(
            email="editor@example.com",
            full_name="Course Editor",
            password="Secure-Learning-Password-948!",
            role=User.Role.SUPER_ADMIN,
            is_staff=True,
            is_superuser=True,
            is_email_verified=True,
        )
        admin_client = Client()
        admin_client.force_login(admin)
        metadata = {
            "fields": {
                "SEO title": "Business Analysis Course",
                "Passing percentage": "75%",
                "Enable quizzes": True,
            },
            "course_type": "Self-paced",
        }
        response = admin_client.post(
            f"/api/admin/courses/{self.course.pk}/",
            {"editor_data": metadata},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["course"]["editor_data"], metadata)

        public_detail = self.client.get(f"/api/courses/{self.course.slug}/")
        self.assertEqual(public_detail.status_code, 200)
        self.assertNotIn("editor_data", public_detail.json())

        invalid = admin_client.post(
            f"/api/admin/courses/{self.course.pk}/",
            {"editor_data": ["not", "an", "object"]},
            content_type="application/json",
        )
        self.assertEqual(invalid.status_code, 400)

    def test_admin_can_create_featured_course_with_boolean_value(self):
        admin = User.objects.create_user(
            email="featured-editor@example.com",
            full_name="Featured Course Editor",
            password="Secure-Learning-Password-949!",
            role=User.Role.SUPER_ADMIN,
            is_staff=True,
            is_superuser=True,
            is_email_verified=True,
        )
        admin_client = Client()
        admin_client.force_login(admin)

        response = admin_client.post(
            "/api/admin/courses/create/",
            {
                "title": "Featured Course",
                "slug": "featured-course",
                "category": "Business",
                "qualification": Course.Qualification.CERTIFICATION,
                "description": "A test course description.",
                "featured": True,
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 201, response.content.decode())
        self.assertTrue(response.json()["course"]["featured"])
        self.assertTrue(Course.objects.get(slug="featured-course").featured)

    def test_admin_course_upload_accepts_valid_images_and_rejects_other_content(self):
        forbidden = self.client.post("/api/admin/uploads/", {"kind": "image"})
        self.assertEqual(forbidden.status_code, 403)

        admin = User.objects.create_user(
            email="upload-admin@example.com",
            full_name="Upload Admin",
            password="Secure-Learning-Password-948!",
            role=User.Role.SUPER_ADMIN,
            is_staff=True,
            is_superuser=True,
            is_email_verified=True,
        )
        admin_client = Client()
        admin_client.force_login(admin)
        with tempfile.TemporaryDirectory() as media_root, override_settings(MEDIA_ROOT=media_root):
            image_bytes = b"\x89PNG\r\n\x1a\n" + b"\x00" * 8
            response = admin_client.post(
                "/api/admin/uploads/",
                {
                    "kind": "image",
                    "file": SimpleUploadedFile("cover.png", image_bytes, content_type="image/png"),
                },
            )
            self.assertEqual(response.status_code, 201)
            media_url = urlparse(response.json()["url"]).path
            media = admin_client.get(media_url)
            self.assertEqual(media.status_code, 200)
            self.assertEqual(b"".join(media.streaming_content), image_bytes)

            pdf_response = admin_client.post(
                "/api/admin/uploads/",
                {
                    "kind": "document",
                    "file": SimpleUploadedFile("lesson.pdf", b"%PDF-1.4\ncontent", content_type="application/pdf"),
                },
            )
            self.assertEqual(pdf_response.status_code, 201)

            rejected = admin_client.post(
                "/api/admin/uploads/",
                {
                    "kind": "image",
                    "file": SimpleUploadedFile("not-an-image.png", b"<script>", content_type="image/png"),
                },
            )
            self.assertEqual(rejected.status_code, 400)

    def test_coupon_discount_and_tax_are_calculated_server_side(self):
        Coupon.objects.create(
            code="SAVE10",
            discount_type=Coupon.DiscountType.PERCENT,
            discount_value=Decimal("10.00"),
            currency="INR",
            is_active=True,
        )
        with override_settings(COMMERCE_TAX_RATE="18"):
            response, _ = self.start_checkout(
                payload={"coupon_code": "save10"},
            )
        self.assertEqual(response.status_code, 201)
        order = Order.objects.get(pk=response.json()["order"]["id"])
        self.assertEqual(order.subtotal, Decimal("40.00"))
        self.assertEqual(order.discount_amount, Decimal("4.00"))
        self.assertEqual(order.tax_amount, Decimal("6.48"))
        self.assertEqual(order.total_amount, Decimal("42.48"))

    def test_checkout_requires_authenticated_verified_student(self):
        self.client.logout()
        response, _ = self.start_checkout()
        self.assertEqual(response.status_code, 401)

    def test_signed_webhook_is_idempotent(self):
        response, _ = self.start_checkout()
        order = Order.objects.get(pk=response.json()["order"]["id"])
        event = {
            "event": "payment.captured",
            "payload": {
                "payment": {
                    "entity": {
                        "id": "payment_gateway_2",
                        "order_id": "order_gateway_1",
                        "amount": 4000,
                        "currency": "INR",
                        "status": "captured",
                    }
                }
            },
        }
        with patch("commerce.views.payments.verify_webhook_signature", return_value=True):
            first = self.client.post(
                "/api/payments/webhook/",
                data=json.dumps(event),
                content_type="application/json",
                HTTP_X_RAZORPAY_EVENT_ID="evt_1",
                HTTP_X_RAZORPAY_SIGNATURE="valid",
            )
            duplicate = self.client.post(
                "/api/payments/webhook/",
                data=json.dumps(event),
                content_type="application/json",
                HTTP_X_RAZORPAY_EVENT_ID="evt_1",
                HTTP_X_RAZORPAY_SIGNATURE="valid",
            )
        self.assertEqual(first.status_code, 200)
        self.assertEqual(duplicate.status_code, 200)
        self.assertEqual(Enrollment.objects.filter(student=self.student, course=self.course).count(), 1)
        self.assertEqual(Order.objects.get(pk=order.pk).status, Order.Status.PAID)


class MuxAndS3IntegrationTests(TestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        import base64
        from cryptography.hazmat.primitives import serialization
        from cryptography.hazmat.primitives.asymmetric import rsa

        private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        pem = private_key.private_bytes(
            encoding=serialization.Encoding.PEM,
            format=serialization.PrivateFormat.PKCS8,
            encryption_algorithm=serialization.NoEncryption(),
        )
        cls.signing_key_b64 = base64.b64encode(pem).decode("ascii")

    def setUp(self):
        self.admin = User.objects.create_user(
            email="mux-admin@example.com",
            full_name="Mux Admin",
            password="Secure-Learning-Password-948!",
            role=User.Role.SUPER_ADMIN,
            is_staff=True,
            is_superuser=True,
            is_email_verified=True,
        )
        self.student = User.objects.create_user(
            email="mux-student@example.com",
            full_name="Enrolled Student",
            password="Secure-Learning-Password-948!",
            is_email_verified=True,
        )
        self.other_student = User.objects.create_user(
            email="unenrolled@example.com",
            full_name="Unenrolled Student",
            password="Secure-Learning-Password-948!",
            is_email_verified=True,
        )
        self.course = Course.objects.create(
            slug="mux-architecture-course",
            title="Mux Architecture Course",
            category="Engineering",
            qualification=Course.Qualification.CERTIFICATION,
            description="Course with Mux video lessons and S3 PDFs.",
            published=True,
            selling_price=Decimal("999.00"),
            currency="INR",
        )
        self.module = CourseModule.objects.create(
            course=self.course,
            title="Module 1",
            position=1,
        )
        self.lesson = CourseLesson.objects.create(
            module=self.module,
            title="Video Lesson 1",
            lesson_type=CourseLesson.LessonType.VIDEO,
            completion_rule=CourseLesson.CompletionRule.WATCH,
            published=True,
            download_allowed=False,
            position=1,
        )
        self.enrollment = Enrollment.objects.create(
            student=self.student,
            course=self.course,
            active=True,
        )
        self.admin_client = Client()
        self.admin_client.force_login(self.admin)
        self.student_client = Client()
        self.student_client.force_login(self.student)
        self.other_client = Client()
        self.other_client.force_login(self.other_student)

    def _mux_signature(self, body_bytes: bytes, secret: str = "mux-webhook-secret") -> str:
        import hashlib
        import hmac
        import time

        ts = str(int(time.time()))
        payload = f"{ts}.".encode("utf-8") + body_bytes
        sig = hmac.new(secret.encode("utf-8"), payload, hashlib.sha256).hexdigest()
        return f"t={ts},v1={sig}"

    def test_admin_direct_upload_validation_and_lifecycle(self):
        from .models import MuxVideoAsset

        with override_settings(
            MUX_TOKEN_ID="mux_token_id",
            MUX_TOKEN_SECRET="mux_token_secret",
            MUX_WEBHOOK_SECRET="mux-webhook-secret",
            MUX_SIGNING_KEY_ID="signing_kid_1",
            MUX_SIGNING_PRIVATE_KEY=self.signing_key_b64,
            MUX_MAX_UPLOAD_SIZE_BYTES=50 * 1024 * 1024,
        ):
            # Reject invalid file type
            bad_res = self.admin_client.post(
                "/api/admin/mux/uploads/",
                data=json.dumps({
                    "filename": "malware.exe",
                    "content_type": "application/octet-stream",
                    "file_size": 1024,
                }),
                content_type="application/json",
            )
            self.assertEqual(bad_res.status_code, 400)

            # Reject oversized file
            oversized = self.admin_client.post(
                "/api/admin/mux/uploads/",
                data=json.dumps({
                    "filename": "huge.mp4",
                    "content_type": "video/mp4",
                    "file_size": 100 * 1024 * 1024,
                }),
                content_type="application/json",
            )
            self.assertEqual(oversized.status_code, 400)

            # Valid Direct Upload creation
            with patch(
                "commerce.views.mux.create_direct_upload",
                return_value={
                    "upload_id": "mux_upload_101",
                    "upload_url": "https://storage.googleapis.com/mux-direct-upload-test",
                    "status": "waiting",
                    "timeout": 3600,
                },
            ):
                created = self.admin_client.post(
                    "/api/admin/mux/uploads/",
                    data=json.dumps({
                        "filename": "intro-lecture.mp4",
                        "content_type": "video/mp4",
                        "file_size": 12 * 1024 * 1024,
                        "course_id": self.course.pk,
                        "lesson_id": self.lesson.pk,
                    }),
                    content_type="application/json",
                )
            self.assertEqual(created.status_code, 201, created.content.decode())
            video_id = created.json()["video"]["id"]
            self.assertEqual(created.json()["upload_id"], "mux_upload_101")

            # Duplicate upload protection
            dup = self.admin_client.post(
                "/api/admin/mux/uploads/",
                data=json.dumps({
                    "filename": "intro-lecture.mp4",
                    "content_type": "video/mp4",
                    "file_size": 12 * 1024 * 1024,
                    "course_id": self.course.pk,
                    "lesson_id": self.lesson.pk,
                }),
                content_type="application/json",
            )
            self.assertEqual(dup.status_code, 409)

            # Browser finishes uploading -> transitions to PROCESSING, never directly to READY
            completed = self.admin_client.post(
                f"/api/admin/mux/uploads/{video_id}/",
                data=json.dumps({"action": "upload_completed"}),
                content_type="application/json",
            )
            self.assertEqual(completed.status_code, 200)
            self.assertEqual(completed.json()["video"]["status"], MuxVideoAsset.Status.PROCESSING)
            self.assertFalse(completed.json()["video"]["ready"])

            # Student cannot play while video is still processing
            blocked_play = self.student_client.post(
                f"/api/enrollments/my-courses/{self.enrollment.pk}/lessons/{self.lesson.pk}/playback-token/",
                data=json.dumps({}),
                content_type="application/json",
            )
            self.assertEqual(blocked_play.status_code, 409)

            # Mux webhook with invalid signature is rejected
            webhook_payload = {
                "id": "mux_evt_ready_1",
                "type": "video.asset.ready",
                "data": {
                    "id": "mux_asset_202",
                    "upload_id": "mux_upload_101",
                    "status": "ready",
                    "duration": 120.5,
                    "aspect_ratio": "16:9",
                    "playback_ids": [{"id": "mux_playback_signed_303", "policy": "signed"}],
                    "tracks": [{"type": "video", "max_width": 1920, "max_height": 1080}],
                },
            }
            raw_webhook = json.dumps(webhook_payload).encode("utf-8")
            bad_webhook = self.client.post(
                "/api/webhooks/mux/",
                data=raw_webhook,
                content_type="application/json",
                HTTP_MUX_SIGNATURE="t=12345,v1=invalidsig",
            )
            self.assertEqual(bad_webhook.status_code, 400)

            # Valid Mux webhook marks asset READY and is idempotent
            sig_header = self._mux_signature(raw_webhook)
            ok_webhook = self.client.post(
                "/api/webhooks/mux/",
                data=raw_webhook,
                content_type="application/json",
                HTTP_MUX_SIGNATURE=sig_header,
            )
            self.assertEqual(ok_webhook.status_code, 200)
            dup_webhook = self.client.post(
                "/api/webhooks/mux/",
                data=raw_webhook,
                content_type="application/json",
                HTTP_MUX_SIGNATURE=sig_header,
            )
            self.assertEqual(dup_webhook.status_code, 200)

            asset = MuxVideoAsset.objects.get(pk=video_id)
            self.assertEqual(asset.status, MuxVideoAsset.Status.READY)
            self.assertTrue(asset.is_ready)
            self.assertEqual(asset.playback_id, "mux_playback_signed_303")
            self.assertEqual(asset.max_width, 1920)

            # Unauthenticated user cannot request playback token
            anon_token = Client().post(
                f"/api/enrollments/my-courses/{self.enrollment.pk}/lessons/{self.lesson.pk}/playback-token/"
            )
            self.assertEqual(anon_token.status_code, 401)

            # Unenrolled student cannot request playback token
            unenrolled_token = self.other_client.post(
                f"/api/enrollments/my-courses/{self.enrollment.pk}/lessons/{self.lesson.pk}/playback-token/",
                data=json.dumps({}),
                content_type="application/json",
            )
            self.assertEqual(unenrolled_token.status_code, 403)

            # Enrolled student receives signed RS256 playback tokens
            student_token = self.student_client.post(
                f"/api/enrollments/my-courses/{self.enrollment.pk}/lessons/{self.lesson.pk}/playback-token/",
                data=json.dumps({}),
                content_type="application/json",
            )
            self.assertEqual(student_token.status_code, 200)
            pb = student_token.json()["playback"]
            self.assertEqual(pb["playback_id"], "mux_playback_signed_303")
            self.assertEqual(len(pb["playback_token"].split(".")), 3)
            self.assertEqual(len(pb["thumbnail_token"].split(".")), 3)

            # Prevent accidental deletion of video used by a published course
            del_blocked = self.admin_client.post(
                f"/api/admin/mux/uploads/{video_id}/",
                data=json.dumps({"action": "delete", "confirm": True}),
                content_type="application/json",
            )
            self.assertEqual(del_blocked.status_code, 409)

    def test_student_progress_tracking_and_completion_validation(self):
        from .models import MuxVideoAsset

        video = MuxVideoAsset.objects.create(
            course=self.course,
            upload_id="up_prog_1",
            asset_id="as_prog_1",
            playback_id="pb_prog_1",
            status=MuxVideoAsset.Status.READY,
            duration_seconds=Decimal("100.00"),
        )
        self.lesson.mux_video = video
        self.lesson.save(update_fields=("mux_video",))

        progress_url = f"/api/enrollments/my-courses/{self.enrollment.pk}/lessons/{self.lesson.pk}/progress/"

        # Reject premature completion at 10 seconds out of 100 seconds
        premature = self.student_client.post(
            progress_url,
            data=json.dumps({
                "position_seconds": 10,
                "watch_time_delta": 10,
                "completed": True,
            }),
            content_type="application/json",
        )
        self.assertEqual(premature.status_code, 409)

        # Save mid-way progress (45s / 100s = 45%)
        mid = self.student_client.post(
            progress_url,
            data=json.dumps({
                "position_seconds": 45,
                "watch_time_delta": 25,
            }),
            content_type="application/json",
        )
        self.assertEqual(mid.status_code, 200)
        self.assertEqual(mid.json()["progress"]["last_watched_position"], 45.0)
        self.assertEqual(mid.json()["progress"]["completion_percentage"], 45)
        self.assertFalse(mid.json()["progress"]["completed"])

        # Complete video at 92s / 100s
        done = self.student_client.post(
            progress_url,
            data=json.dumps({
                "position_seconds": 92,
                "watch_time_delta": 20,
                "completed": True,
            }),
            content_type="application/json",
        )
        self.assertEqual(done.status_code, 200)
        self.assertTrue(done.json()["progress"]["completed"])
        self.assertEqual(done.json()["course_progress"]["progress_percentage"], 100)

    def test_private_s3_pdf_upload_and_enrolled_student_access(self):
        with override_settings(
            AWS_S3_BUCKET_NAME="learnisphere-private-docs",
            AWS_S3_REGION="ap-south-1",
            AWS_ACCESS_KEY_ID="AKIAIOSFODNN7EXAMPLE",
            AWS_SECRET_ACCESS_KEY="wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
        ):
            with patch(
                "commerce.views.s3.create_presigned_upload_url",
                return_value={
                    "upload_url": "https://learnisphere-private-docs.s3.amazonaws.com/presigned-put",
                    "s3_key": "private/courses/1/notes.pdf",
                    "bucket": "learnisphere-private-docs",
                    "content_type": "application/pdf",
                    "expires_at": 1999999999,
                },
            ):
                presign = self.admin_client.post(
                    "/api/admin/s3/presign-upload/",
                    data=json.dumps({
                        "filename": "lecture-notes.pdf",
                        "title": "Lecture 1 Notes",
                        "content_type": "application/pdf",
                        "file_size": 250000,
                        "course_id": self.course.pk,
                        "lesson_id": self.lesson.pk,
                    }),
                    content_type="application/json",
                )
            self.assertEqual(presign.status_code, 201)
            doc_id = presign.json()["document"]["id"]

            with patch(
                "commerce.views.s3.verify_uploaded_object",
                return_value={"content_length": 250000, "content_type": "application/pdf", "etag": "abc"},
            ):
                confirmed = self.admin_client.post(
                    f"/api/admin/s3/documents/{doc_id}/",
                    data=json.dumps({"action": "confirm", "lesson_id": self.lesson.pk}),
                    content_type="application/json",
                )
            self.assertEqual(confirmed.status_code, 200)
            self.assertEqual(confirmed.json()["document"]["status"], "uploaded")

            # Unenrolled student cannot access the S3 document
            denied = self.other_client.get(
                f"/api/enrollments/my-courses/{self.enrollment.pk}/documents/{doc_id}/access/"
            )
            self.assertEqual(denied.status_code, 403)

            # Enrolled student can view inline presigned S3 URL
            with patch(
                "commerce.views.s3.create_presigned_download_url",
                return_value={
                    "url": "https://learnisphere-private-docs.s3.amazonaws.com/presigned-get",
                    "expires_at": 1999999999,
                    "disposition": "inline",
                    "filename": "lecture-notes.pdf",
                    "content_type": "application/pdf",
                },
            ):
                allowed = self.student_client.get(
                    f"/api/enrollments/my-courses/{self.enrollment.pk}/documents/{doc_id}/access/"
                )
            self.assertEqual(allowed.status_code, 200)
            self.assertIn("presigned-get", allowed.json()["access"]["url"])
            self.assertIn("watermark", allowed.json())
            self.assertEqual(allowed.json()["watermark"]["student_email"], "mux-student@example.com")
            self.assertEqual(allowed.headers.get("Cache-Control"), "no-store, private")
            self.assertEqual(allowed.headers.get("X-Content-Type-Options"), "nosniff")

            # Download is blocked when lesson.download_allowed is False
            dl_blocked = self.student_client.get(
                f"/api/enrollments/my-courses/{self.enrollment.pk}/documents/{doc_id}/access/?download=1"
            )
            self.assertEqual(dl_blocked.status_code, 403)

    def test_drm_multi_scheme_and_forensic_watermarking(self):
        from .models import MuxVideoAsset

        video = MuxVideoAsset.objects.create(
            course=self.course,
            upload_id="up_drm_test_1",
            asset_id="as_drm_test_1",
            playback_id="pb_drm_test_1",
            status=MuxVideoAsset.Status.READY,
            duration_seconds=Decimal("120.00"),
        )
        self.lesson.mux_video = video
        self.lesson.save(update_fields=("mux_video",))

        with override_settings(
            MUX_SIGNING_KEY_ID="test_signing_key_id",
            MUX_SIGNING_PRIVATE_KEY=self.signing_key_b64,
            MUX_ENVIRONMENT="test",
        ):
            resp = self.student_client.get(
                f"/api/enrollments/my-courses/{self.enrollment.pk}/lessons/{self.lesson.pk}/playback-token/"
            )
            self.assertEqual(resp.status_code, 200)
            data = resp.json()

            # Verify forensic watermark metadata bound to student identity
            self.assertIn("watermark", data)
            watermark = data["watermark"]
            self.assertEqual(watermark["student_email"], "mux-student@example.com")
            self.assertEqual(watermark["student_name"], "Enrolled Student")
            self.assertEqual(watermark["student_id"], self.student.pk)
            self.assertTrue(watermark["drm_protected"])
            self.assertTrue(len(watermark["session_nonce"]) >= 16)

            # Verify multi-DRM endpoints in playback bundle
            playback = data["playback"]
            self.assertIn("drm", playback)
            drm = playback["drm"]
            self.assertTrue(drm["enabled"])
            self.assertIn("widevine", drm)
            self.assertIn("fairplay", drm)
            self.assertIn("playready", drm)
            self.assertIn("widevine?token=", drm["widevine"]["license_url"])
            self.assertIn("fairplay?token=", drm["fairplay"]["license_url"])
            self.assertIn("fairplay.cer", drm["fairplay"]["certificate_url"])
            self.assertIn("playready?token=", drm["playready"]["license_url"])

            # Verify security policy
            self.assertIn("security", data)
            self.assertTrue(data["security"]["screen_capture_protection"])
            self.assertTrue(data["security"]["dynamic_watermark"])

            # Revoke enrollment -> access immediately blocked
            self.enrollment.active = False
            self.enrollment.save(update_fields=("active",))
            revoked_resp = self.student_client.get(
                f"/api/enrollments/my-courses/{self.enrollment.pk}/lessons/{self.lesson.pk}/playback-token/"
            )
            self.assertEqual(revoked_resp.status_code, 403)


@override_settings(
    PAYMENT_TEST_MODE=True,
    COMMERCE_TAX_RATE="0",
)
class TestPurchaseModeTests(TestCase):
    def setUp(self):
        self.student_a = User.objects.create_user(
            email="student.a@example.com",
            full_name="Student A",
            password="Secure-Learning-Password-938!",
            is_email_verified=True,
        )
        self.student_b = User.objects.create_user(
            email="student.b@example.com",
            full_name="Student B",
            password="Secure-Learning-Password-938!",
            is_email_verified=True,
        )
        self.admin = User.objects.create_user(
            email="admin.testmode@example.com",
            full_name="Platform Admin",
            password="Secure-Learning-Password-938!",
            role=User.Role.SUPER_ADMIN,
            is_email_verified=True,
            is_staff=True,
        )
        self.course = Course.objects.create(
            slug="sap-btp-enterprise",
            title="SAP BTP Enterprise Integration",
            category="SAP",
            qualification=Course.Qualification.CERTIFICATION,
            description="Enterprise integration on SAP BTP.",
            instructor_name="Vikram Kulkarni",
            published=True,
            available=True,
            purchase_eligible=True,
            selling_price=Decimal("24999.00"),
            list_price=Decimal("32999.00"),
            currency="INR",
        )
        self.module = CourseModule.objects.create(
            course=self.course, title="Module 1: Architecture", position=1
        )
        self.lesson_1 = CourseLesson.objects.create(
            module=self.module,
            title="1.1 Core Architecture Walkthrough",
            description="Overview of SAP BTP architecture.",
            lesson_type=CourseLesson.LessonType.VIDEO,
            duration="20 min",
            preview_content="Key takeaways for SAP BTP architecture.",
            published=True,
            position=1,
        )
        self.lesson_2 = CourseLesson.objects.create(
            module=self.module,
            title="1.2 Study Guide & Quiz",
            description="Knowledge check.",
            lesson_type=CourseLesson.LessonType.QUIZ,
            duration="10 min",
            preview_content="Assessment notes.",
            published=True,
            position=2,
        )
        self.client_a = Client()
        self.client_a.force_login(self.student_a)
        self.client_b = Client()
        self.client_b.force_login(self.student_b)
        self.admin_client = Client()
        self.admin_client.force_login(self.admin)

    def test_simulated_purchase_journey_and_isolation(self):
        # 1. Quote returns test_mode=True and keeps original course price visible
        quote_res = self.client_a.post(
            "/api/checkout/quote/",
            data=json.dumps({"course_ids": [self.course.pk]}),
            content_type="application/json",
        )
        self.assertEqual(quote_res.status_code, 200)
        quote_data = quote_res.json()
        self.assertTrue(quote_data["test_mode"])
        self.assertEqual(quote_data["total_amount"], "24999.00")
        self.assertEqual(quote_data["items"][0]["list_price"], "32999.00")

        # 2. Complete simulated purchase without calling Razorpay
        with patch("commerce.views.payments.create_order") as gateway_mock:
            checkout_res = self.client_a.post(
                "/api/checkout/",
                data=json.dumps({
                    "course_ids": [self.course.pk],
                    "terms_accepted": True,
                }),
                content_type="application/json",
                HTTP_IDEMPOTENCY_KEY=str(uuid.uuid4()),
            )
            gateway_mock.assert_not_called()

        self.assertEqual(checkout_res.status_code, 201)
        body = checkout_res.json()
        self.assertTrue(body["test_mode"])
        self.assertEqual(
            body["detail"], "Congratulations! Your course has been successfully enrolled."
        )
        self.assertEqual(body["order"]["status"], "test_success")
        self.assertTrue(body["order"]["is_test_purchase"])
        self.assertEqual(body["order"]["payment_mode"], "TEST")
        self.assertEqual(body["order"]["enrollment_status"], "Active")

        # 3. Real DB enrollment created for Student A
        enrollment = Enrollment.objects.get(student=self.student_a, course=self.course)
        self.assertTrue(enrollment.active)

        # 4. Duplicate purchase of same course is prevented
        dup_res = self.client_a.post(
            "/api/checkout/",
            data=json.dumps({
                "course_ids": [self.course.pk],
                "terms_accepted": True,
            }),
            content_type="application/json",
            HTTP_IDEMPOTENCY_KEY=str(uuid.uuid4()),
        )
        self.assertEqual(dup_res.status_code, 409)

        # 5. Purchased course immediately appears on Student A's dashboard
        my_courses_a = self.client_a.get("/api/enrollments/my-courses/")
        self.assertEqual(my_courses_a.status_code, 200)
        results_a = my_courses_a.json()["results"]
        self.assertEqual(len(results_a), 1)
        self.assertEqual(results_a[0]["slug"], "sap-btp-enterprise")
        self.assertEqual(results_a[0]["progress_percentage"], 0)
        self.assertEqual(results_a[0]["total_lessons_count"], 2)

        # 6. Student B cannot see Student A's enrolled courses or open Student A's lessons
        my_courses_b = self.client_b.get("/api/enrollments/my-courses/")
        self.assertEqual(my_courses_b.status_code, 200)
        self.assertEqual(my_courses_b.json()["results"], [])

        forbidden_lesson = self.client_b.get(
            f"/api/enrollments/my-courses/{enrollment.pk}/lessons/{self.lesson_1.pk}/"
        )
        self.assertEqual(forbidden_lesson.status_code, 404)

        # 7. Student A opens lesson and marks it complete -> progress updates to 50%
        lesson_open = self.client_a.get(
            f"/api/enrollments/my-courses/{enrollment.pk}/lessons/{self.lesson_1.pk}/"
        )
        self.assertEqual(lesson_open.status_code, 200)
        self.assertEqual(
            lesson_open.json()["lesson"]["content"],
            "Key takeaways for SAP BTP architecture.",
        )

        prog_res = self.client_a.post(
            f"/api/enrollments/my-courses/{enrollment.pk}/lessons/{self.lesson_1.pk}/progress/",
            data=json.dumps({"position_seconds": 0, "watch_time_delta": 15, "completed": True}),
            content_type="application/json",
        )
        self.assertEqual(prog_res.status_code, 200)
        self.assertEqual(prog_res.json()["course_progress"]["progress_percentage"], 50)
        self.assertEqual(prog_res.json()["course_progress"]["completed_lessons_count"], 1)

        # 8. Admin order list shows TEST mode and excludes test purchase from real_revenue_total
        admin_orders = self.admin_client.get("/api/admin/orders/")
        self.assertEqual(admin_orders.status_code, 200)
        admin_body = admin_orders.json()
        self.assertEqual(admin_body["summary"]["real_revenue_total"], "0.00")
        self.assertEqual(admin_body["summary"]["real_orders_count"], 0)
        self.assertEqual(admin_body["summary"]["test_orders_count"], 1)
        self.assertEqual(admin_body["results"][0]["payment_mode"], "TEST")
        self.assertEqual(admin_body["results"][0]["enrollment_status"], "Active")

    def test_student_activity_analytics_streak_and_milestones(self):
        from .models import Enrollment, LessonProgress, StudentDailyActivity
        from django.utils import timezone
        from datetime import timedelta

        # Ensure enrolled
        enrollment, _ = Enrollment.objects.get_or_create(
            student=self.student_a,
            course=self.course,
            defaults={"active": True},
        )

        # 1. Initially student has zero streak
        res = self.client_a.get("/api/enrollments/activity-analytics/")
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertIn("streak", data)
        self.assertIn("weekly_activity", data)
        self.assertIn("heatmap", data)
        self.assertIn("milestones", data)
        self.assertEqual(len(data["weekly_activity"]["days"]), 7)
        self.assertEqual(len(data["heatmap"]["cells"]), 154)

        # 2. Simulate activity across 3 consecutive days
        today = timezone.localdate()
        StudentDailyActivity.objects.create(
            student=self.student_a,
            date=today - timedelta(days=2),
            watch_time_seconds=600,
            lessons_completed=1,
        )
        StudentDailyActivity.objects.create(
            student=self.student_a,
            date=today - timedelta(days=1),
            watch_time_seconds=900,
            lessons_completed=1,
        )

        # Progress update today via endpoint
        prog_res = self.client_a.post(
            f"/api/enrollments/my-courses/{enrollment.pk}/lessons/{self.lesson_1.pk}/progress/",
            data=json.dumps({"position_seconds": 60, "watch_time_delta": 45, "completed": True}),
            content_type="application/json",
        )
        self.assertEqual(prog_res.status_code, 200)

        # 3. Check updated analytics
        res2 = self.client_a.get("/api/enrollments/activity-analytics/")
        self.assertEqual(res2.status_code, 200)
        data2 = res2.json()

        # Streak should now be 3 (2 days ago, yesterday, today)
        self.assertEqual(data2["streak"]["current_streak"], 3)
        self.assertTrue(data2["streak"]["is_active_today"])
        self.assertTrue(data2["streak"]["streak_alive"])

        # Heatmap active days count
        self.assertGreaterEqual(data2["heatmap"]["active_days_count"], 3)

        # Milestones: since 1 lesson is completed out of 2 in course_a (50%)
        # Tier 1 ("First Step") and Tier 2 ("Momentum Builder") and Tier 3 ("Halfway Hero")
        self.assertGreaterEqual(data2["milestones"]["completed_lessons"], 1)
        self.assertEqual(data2["milestones"]["current_milestone"]["title"], "Halfway Hero")
        self.assertFalse(data2["milestones"]["all_milestones"][4]["achieved"])  # Master not achieved yet



