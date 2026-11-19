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
        from .models import OrderItem, Refund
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

    def test_achievements_and_notifications_lifecycle(self):
        from .models import AchievementDefinition, Enrollment, StudentAchievement, StudentNotification

        # Unauthenticated rejected
        self.assertEqual(self.client.get("/api/enrollments/achievements/").status_code, 401)
        # Student cannot access admin achievement endpoints
        self.assertEqual(self.client_a.get("/api/admin/achievements/").status_code, 403)

        enrollment, _ = Enrollment.objects.get_or_create(
            student=self.student_a,
            course=self.course,
            defaults={"active": True},
        )

        # Before completing lessons: First Step is not earned
        res0 = self.client_a.get("/api/enrollments/achievements/")
        self.assertEqual(res0.status_code, 200)
        first_step_0 = next(a for a in res0.json()["achievements"] if a["slug"] == "first-step")
        self.assertFalse(first_step_0["earned"])

        # Complete lesson 1 -> First Step earned automatically + notification created once
        self.client_a.post(
            f"/api/enrollments/my-courses/{enrollment.pk}/lessons/{self.lesson_1.pk}/progress/",
            data=json.dumps({"position_seconds": 0, "watch_time_delta": 10, "completed": True}),
            content_type="application/json",
        )
        res1 = self.client_a.get("/api/enrollments/achievements/")
        self.assertEqual(res1.status_code, 200)
        first_step_1 = next(a for a in res1.json()["achievements"] if a["slug"] == "first-step")
        self.assertTrue(first_step_1["earned"])

        # Re-evaluating / refreshing does not duplicate awards or notifications
        self.client_a.get("/api/enrollments/achievements/")
        self.assertEqual(
            StudentAchievement.objects.filter(student=self.student_a, achievement__slug="first-step", earned=True).count(),
            1,
        )
        self.assertEqual(
            StudentNotification.objects.filter(student=self.student_a, dedupe_key="achievement:first-step").count(),
            1,
        )

        # Admin can create custom achievement definition
        admin_create = self.admin_client.post(
            "/api/admin/achievements/",
            data=json.dumps({
                "title": "Two Lessons Pro",
                "slug": "two-lessons-pro",
                "description": "Complete 2 lessons.",
                "category": "lesson_completion",
                "criteria_type": "lessons_completed",
                "threshold": 2,
                "points": 150,
                "rarity": "rare",
            }),
            content_type="application/json",
        )
        self.assertEqual(admin_create.status_code, 201)
        self.assertTrue(AchievementDefinition.objects.filter(slug="two-lessons-pro").exists())

    def test_automatic_certificates_security_and_verification(self):
        from unittest.mock import patch
        from .models import Certificate, Enrollment

        # Unauthenticated rejected
        self.assertEqual(self.client.get("/api/enrollments/certificates/").status_code, 401)
        self.assertEqual(self.client_a.get("/api/admin/certificates/").status_code, 403)

        enrollment, _ = Enrollment.objects.get_or_create(
            student=self.student_a,
            course=self.course,
            defaults={"active": True},
        )

        # Complete only 1 of 2 lessons -> NOT eligible yet
        self.client_a.post(
            f"/api/enrollments/my-courses/{enrollment.pk}/lessons/{self.lesson_1.pk}/progress/",
            data=json.dumps({"position_seconds": 0, "watch_time_delta": 10, "completed": True}),
            content_type="application/json",
        )
        self.assertEqual(Certificate.objects.filter(student=self.student_a, course=self.course).count(), 0)

        # Simulate PDF generation failure on completing lesson 2 -> recorded safely as failed, retryable
        with patch("commerce.certificates.generate_certificate_pdf_bytes", side_effect=RuntimeError("PDF engine busy")):
            self.client_a.post(
                f"/api/enrollments/my-courses/{enrollment.pk}/lessons/{self.lesson_2.pk}/progress/",
                data=json.dumps({"position_seconds": 0, "watch_time_delta": 10, "completed": True}),
                content_type="application/json",
            )
        failed_cert = Certificate.objects.get(student=self.student_a, course=self.course)
        self.assertEqual(failed_cert.status, Certificate.Status.FAILED)

        # Safe retry succeeds without duplicating certificate
        retry_res = self.client_a.post(f"/api/enrollments/certificates/{failed_cert.pk}/retry/")
        self.assertEqual(retry_res.status_code, 200)
        failed_cert.refresh_from_db()
        self.assertEqual(failed_cert.status, Certificate.Status.ISSUED)
        self.assertEqual(Certificate.objects.filter(student=self.student_a, course=self.course).count(), 1)

        # Owner can download PDF; other student B is blocked (403)
        self.assertEqual(self.client_a.get(f"/api/enrollments/certificates/{failed_cert.pk}/download/").status_code, 200)
        self.assertEqual(self.client_b.get(f"/api/enrollments/certificates/{failed_cert.pk}/download/").status_code, 403)

        # Public verification returns valid without exposing email
        verify_ok = self.client.get(f"/api/certificates/verify/{failed_cert.verification_token}/")
        self.assertEqual(verify_ok.status_code, 200)
        v_body = verify_ok.json()
        self.assertEqual(v_body["status"], "valid")
        self.assertEqual(v_body["student_name"], "Student A")
        self.assertNotIn("student_email", v_body)
        self.assertNotIn("email", v_body)

        # Admin revokes certificate -> verification returns revoked & download blocked
        rev = self.admin_client.post(
            f"/api/admin/certificates/{failed_cert.pk}/revoke/",
            data=json.dumps({"reason": "Policy test"}),
            content_type="application/json",
        )
        self.assertEqual(rev.status_code, 200)
        verify_rev = self.client.get(f"/api/certificates/verify/{failed_cert.verification_token}/")
        self.assertEqual(verify_rev.status_code, 200)
        self.assertEqual(verify_rev.json()["status"], "revoked")
        self.assertEqual(self.client_a.get(f"/api/enrollments/certificates/{failed_cert.pk}/download/").status_code, 403)
        self.assertEqual(self.client.get("/api/certificates/verify/nonexistent-token-999/").status_code, 404)


class LiveClassesTests(TestCase):
    def setUp(self):
        from .models import OrderItem, Refund
        self.admin = User.objects.create_user(
            email="live.admin@example.com",
            full_name="Live Admin",
            password="Secure-Learning-Password-938!",
            role=User.Role.SUPER_ADMIN,
            is_email_verified=True,
            is_staff=True,
        )
        self.instructor = User.objects.create_user(
            email="live.instructor@example.com",
            full_name="Prof. Vikram",
            password="Secure-Learning-Password-938!",
            role=User.Role.INSTRUCTOR,
            is_email_verified=True,
        )
        self.student_enrolled = User.objects.create_user(
            email="live.student1@example.com",
            full_name="Enrolled Learner",
            password="Secure-Learning-Password-938!",
            is_email_verified=True,
        )
        self.student_other = User.objects.create_user(
            email="live.student2@example.com",
            full_name="Unenrolled Learner",
            password="Secure-Learning-Password-938!",
            is_email_verified=True,
        )
        self.course = Course.objects.create(
            slug="live-react-course",
            title="Modern React Engineering",
            category="Frontend",
            qualification=Course.Qualification.CERTIFICATION,
            description="React course.",
            published=True,
            available=True,
            purchase_eligible=True,
            selling_price=Decimal("4999.00"),
            currency="INR",
        )
        Enrollment.objects.create(student=self.student_enrolled, course=self.course, active=True)

        self.admin_client = Client()
        self.admin_client.force_login(self.admin)
        self.instructor_client = Client()
        self.instructor_client.force_login(self.instructor)
        self.enrolled_client = Client()
        self.enrolled_client.force_login(self.student_enrolled)
        self.other_client = Client()
        self.other_client.force_login(self.student_other)

    def test_live_class_lifecycle_permissions_attendance_and_ics(self):
        from datetime import timedelta
        from unittest.mock import patch
        from django.utils import timezone
        from .models import LiveClassAttendance, LiveClassReminder, LiveSession

        start_dt = (timezone.now() + timedelta(minutes=5)).isoformat()

        # 1. Student cannot create a live class; student cannot be assigned as instructor
        self.assertEqual(
            self.enrolled_client.post(
                "/api/live-classes/admin/",
                data=json.dumps({"title": "Hack", "course_id": self.course.pk, "scheduled_start": start_dt}),
                content_type="application/json",
            ).status_code,
            403,
        )
        self.assertEqual(
            self.admin_client.post(
                "/api/live-classes/admin/",
                data=json.dumps({
                    "title": "Bad Inst",
                    "course_id": self.course.pk,
                    "instructor_id": self.student_enrolled.pk,
                    "scheduled_start": start_dt,
                }),
                content_type="application/json",
            ).status_code,
            400,
        )

        # 2. Admin creates live class
        create_res = self.admin_client.post(
            "/api/live-classes/admin/",
            data=json.dumps({
                "title": "React Architecture Live Lab",
                "description": "Deep dive into React state.",
                "course_id": self.course.pk,
                "instructor_id": self.instructor.pk,
                "scheduled_start": start_dt,
                "duration_minutes": 60,
                "timezone": "Asia/Kolkata",
                "allow_student_chat": True,
                "recording_enabled": True,
            }),
            content_type="application/json",
        )
        self.assertEqual(create_res.status_code, 201)
        session_id = create_res.json()["session"]["id"]

        # Schedule conflict for same instructor rejected (409)
        conflict_res = self.admin_client.post(
            "/api/live-classes/admin/",
            data=json.dumps({
                "title": "Overlapping Session",
                "course_id": self.course.pk,
                "instructor_id": self.instructor.pk,
                "scheduled_start": start_dt,
                "duration_minutes": 45,
            }),
            content_type="application/json",
        )
        self.assertEqual(conflict_res.status_code, 409)

        # 3. Enrolment isolation: enrolled student sees class; unenrolled does not
        self.assertEqual(len(self.enrolled_client.get("/api/live-classes/student/").json()["results"]), 1)
        self.assertEqual(len(self.other_client.get("/api/live-classes/student/").json()["results"]), 0)
        self.assertEqual(self.other_client.get(f"/api/live-classes/sessions/{session_id}/details/").status_code, 404)

        # 4. Idempotent reminders & .ics export
        r1 = self.enrolled_client.post(
            f"/api/live-classes/sessions/{session_id}/reminders/",
            data=json.dumps({"reminder_type": "15m"}),
            content_type="application/json",
        )
        r2 = self.enrolled_client.post(
            f"/api/live-classes/sessions/{session_id}/reminders/",
            data=json.dumps({"reminder_type": "15m"}),
            content_type="application/json",
        )
        self.assertEqual(r1.status_code, 200)
        self.assertEqual(r2.status_code, 200)
        self.assertEqual(LiveClassReminder.objects.filter(student=self.student_enrolled, session_id=session_id).count(), 1)

        ics = self.enrolled_client.get(f"/api/live-classes/sessions/{session_id}/calendar.ics")
        self.assertEqual(ics.status_code, 200)
        self.assertIn("BEGIN:VEVENT", ics.content.decode("utf-8"))

        # 5. Student cannot start session; assigned instructor CAN start session
        self.assertEqual(self.enrolled_client.post(f"/api/live-classes/sessions/{session_id}/start/").status_code, 403)
        with override_settings(
            LIVEKIT_URL="wss://livekit.example.com",
            LIVEKIT_API_KEY="lk_test_key",
            LIVEKIT_API_SECRET="lk_test_secret_1234567890",
        ), patch("commerce.livekit.create_room", return_value={}), patch("commerce.livekit.delete_room", return_value={}):
            start_res = self.instructor_client.post(f"/api/live-classes/sessions/{session_id}/start/")
            self.assertEqual(start_res.status_code, 200)
            self.assertTrue(start_res.json()["connection"]["permissions"]["is_instructor"])

            # Unenrolled student cannot join
            self.assertEqual(self.other_client.post(f"/api/live-classes/sessions/{session_id}/join/").status_code, 403)

            # Enrolled student joins -> gets least-privilege student token (never instructor)
            join_res = self.enrolled_client.post(f"/api/live-classes/sessions/{session_id}/join/")
            self.assertEqual(join_res.status_code, 200)
            self.assertFalse(join_res.json()["connection"]["permissions"]["is_instructor"])
            self.assertEqual(LiveClassAttendance.objects.get(session_id=session_id, student=self.student_enrolled).join_count, 1)

            # Student leaves & instructor ends session
            leave_res = self.enrolled_client.post(f"/api/live-classes/sessions/{session_id}/leave/")
            self.assertEqual(leave_res.status_code, 200)
            end_res = self.instructor_client.post(f"/api/live-classes/sessions/{session_id}/end/")
            self.assertEqual(end_res.status_code, 200)
            self.assertEqual(end_res.json()["session"]["status"], LiveSession.Status.COMPLETED)

            # Cannot join completed session
            self.assertEqual(self.enrolled_client.post(f"/api/live-classes/sessions/{session_id}/join/").status_code, 409)

    def test_livekit_webhook_signature_and_recording_access(self):
        from datetime import timedelta
        from django.utils import timezone
        from . import livekit
        from .models import LiveClass, LiveSession, MuxVideoAsset, StudentNotification

        lc = LiveClass.objects.create(
            title="Webhook Test Class",
            course=self.course,
            instructor=self.instructor,
            created_by=self.admin,
            duration_minutes=60,
        )
        sess = LiveSession.objects.create(
            live_class=lc,
            scheduled_start=timezone.now() - timedelta(hours=1),
            scheduled_end=timezone.now(),
            status=LiveSession.Status.LIVE,
            provider_room_id="ls-live-webhooktest1",
        )

        # Missing/invalid webhook signature rejected
        with override_settings(LIVEKIT_WEBHOOK_SECRET="lk_webhook_secret"):
            self.assertEqual(
                self.client.post(
                    "/api/live-classes/webhooks/livekit/",
                    data=json.dumps({"id": "evt_1", "event": "room_finished", "room": {"name": sess.provider_room_id}}),
                    content_type="application/json",
                ).status_code,
                403,
            )

        # Valid signed LiveKit webhook processed idempotently
        body = json.dumps({"id": "evt_1", "event": "room_finished", "room": {"name": sess.provider_room_id}}).encode("utf-8")
        import hashlib, base64, time
        sha = base64.b64encode(hashlib.sha256(body).digest()).decode("ascii")
        jwt_tok = livekit._sign_hs256_jwt({"iss": "lk_test_key", "exp": int(time.time()) + 60, "sha256": sha}, "lk_webhook_secret")
        with override_settings(LIVEKIT_WEBHOOK_SECRET="lk_webhook_secret"):
            wh1 = self.client.post("/api/live-classes/webhooks/livekit/", data=body, content_type="application/json", HTTP_AUTHORIZATION=f"Bearer {jwt_tok}")
            wh2 = self.client.post("/api/live-classes/webhooks/livekit/", data=body, content_type="application/json", HTTP_AUTHORIZATION=f"Bearer {jwt_tok}")
            self.assertEqual(wh1.status_code, 200)
            self.assertEqual(wh2.status_code, 200)
        sess.refresh_from_db()
        self.assertEqual(sess.status, LiveSession.Status.COMPLETED)

        # Attach Mux recording -> enrolled student gets signed bundle; unenrolled blocked; revoke blocks all
        mv = MuxVideoAsset.objects.create(
            filename="recording-1.mp4",
            course=self.course,
            status=MuxVideoAsset.Status.READY,
            asset_id="asset_live_1",
            playback_id="pb_live_1",
            playback_policy="signed",
        )
        att_res = self.admin_client.post(
            f"/api/live-classes/sessions/{sess.pk}/recording/",
            data=json.dumps({"action": "attach", "mux_video_id": str(mv.pk)}),
            content_type="application/json",
        )
        self.assertEqual(att_res.status_code, 200)
        self.assertTrue(StudentNotification.objects.filter(student=self.student_enrolled, dedupe_key=f"live-recording:{sess.pk}:{self.student_enrolled.pk}").exists())
        self.assertEqual(self.other_client.get(f"/api/live-classes/sessions/{sess.pk}/recording-playback/").status_code, 404)

        # Revoke recording -> enrolled student blocked
        self.admin_client.post(
            f"/api/live-classes/sessions/{sess.pk}/recording/",
            data=json.dumps({"action": "revoke"}),
            content_type="application/json",
        )
        self.assertEqual(self.enrolled_client.get(f"/api/live-classes/sessions/{sess.pk}/recording-playback/").status_code, 404)

    def test_scheduler_auto_termination_idempotency_and_ended_reasons(self):
        from datetime import timedelta
        from .live_lifecycle import reconcile_expired_live_sessions, terminate_live_session
        from .models import LiveClass, LiveSession, StudentNotification

        lc = LiveClass.objects.create(
            title="Scheduler Lifecycle Class",
            course=self.course,
            instructor=self.instructor,
            created_by=self.admin,
            duration_minutes=60,
        )
        now = timezone.now()
        expired_sess = LiveSession.objects.create(
            live_class=lc,
            scheduled_start=now - timedelta(minutes=65),
            scheduled_end=now - timedelta(minutes=5),
            actual_start=now - timedelta(minutes=65),
            status=LiveSession.Status.LIVE,
            provider_room_id="ls-live-expired-1",
        )
        active_sess = LiveSession.objects.create(
            live_class=lc,
            scheduled_start=now - timedelta(minutes=10),
            scheduled_end=now + timedelta(minutes=50),
            actual_start=now - timedelta(minutes=10),
            status=LiveSession.Status.LIVE,
            provider_room_id="ls-live-active-1",
        )

        with patch("commerce.livekit.delete_room", return_value={}):
            ended_count, _ = reconcile_expired_live_sessions(now=now)
            self.assertEqual(ended_count, 1)

            # Duplicate scheduler call must be idempotent
            ended_again, _ = reconcile_expired_live_sessions(now=now)
            self.assertEqual(ended_again, 0)
            _, terminated_dup = terminate_live_session(
                expired_sess.pk,
                ended_by="administrator",
                end_reason="Duplicate end",
            )
            self.assertFalse(terminated_dup)

        expired_sess.refresh_from_db()
        active_sess.refresh_from_db()
        self.assertEqual(expired_sess.status, LiveSession.Status.COMPLETED)
        self.assertEqual(expired_sess.ended_by, "scheduler")
        self.assertEqual(
            expired_sess.end_reason,
            "This live class has ended because its scheduled time is over.",
        )
        self.assertIsNotNone(expired_sess.actual_end)
        # Ending one session must not affect another live session in the same course
        self.assertEqual(active_sess.status, LiveSession.Status.LIVE)

        # Single notification created for enrolled student
        notif_qs = StudentNotification.objects.filter(
            student=self.student_enrolled,
            dedupe_key=f"class-ended:{expired_sess.pk}:{self.student_enrolled.pk}",
        )
        self.assertEqual(notif_qs.count(), 1)
        self.assertEqual(notif_qs.first().metadata.get("event_type"), "CLASS_ENDED")

        # Student joining after end is blocked with 409 and end_reason
        join_res = self.enrolled_client.post(f"/api/live-classes/sessions/{expired_sess.pk}/join/")
        self.assertEqual(join_res.status_code, 409)
        self.assertIn("scheduled time is over", join_res.json()["detail"])

        # Student detail endpoint returns ended metadata
        det_res = self.enrolled_client.get(f"/api/live-classes/sessions/{expired_sess.pk}/details/")
        self.assertEqual(det_res.status_code, 200)
        self.assertEqual(det_res.json()["session"]["status"], LiveSession.Status.COMPLETED)
        self.assertEqual(det_res.json()["session"]["ended_by"], "scheduler")

        # Instructor ending active_sess records instructor end_reason
        with patch("commerce.livekit.delete_room", return_value={}):
            inst_end = self.instructor_client.post(f"/api/live-classes/sessions/{active_sess.pk}/end/")
            self.assertEqual(inst_end.status_code, 200)
            self.assertEqual(inst_end.json()["session"]["ended_by"], "instructor")
            self.assertEqual(
                inst_end.json()["session"]["end_reason"],
                "Your instructor has ended this live class.",
            )

    def test_admin_overview_analytics_and_students(self):
        # Student cannot access admin overview/analytics/students
        self.assertEqual(self.enrolled_client.get("/api/admin/overview/").status_code, 403)
        self.assertEqual(self.enrolled_client.get("/api/admin/analytics/").status_code, 403)
        self.assertEqual(self.enrolled_client.get("/api/admin/students/").status_code, 403)

        # Admin overview & analytics return 200 with structured keys
        ov = self.admin_client.get("/api/admin/overview/?range=30d")
        self.assertEqual(ov.status_code, 200)
        self.assertIn("kpis", ov.json())
        self.assertIn("revenue_series", ov.json())
        self.assertIn("engagement_pulse", ov.json())

        an = self.admin_client.get("/api/admin/analytics/?range=30d")
        self.assertEqual(an.status_code, 200)
        self.assertIn("summary", an.json())
        self.assertIn("top_courses", an.json())

        # Admin can list, create, inspect, and toggle student status
        create_res = self.admin_client.post(
            "/api/admin/students/",
            data=json.dumps({"full_name": "New Learner", "email": "newlearner@example.com"}),
            content_type="application/json",
        )
        self.assertEqual(create_res.status_code, 201)
        new_id = create_res.json()["student"]["id"]

        list_res = self.admin_client.get("/api/admin/students/?q=newlearner")
        self.assertEqual(list_res.status_code, 200)
        self.assertEqual(len(list_res.json()["results"]), 1)

        det_res = self.admin_client.get(f"/api/admin/students/{new_id}/")
        self.assertEqual(det_res.status_code, 200)
        self.assertEqual(det_res.json()["student"]["email"], "newlearner@example.com")

        patch_res = self.admin_client.patch(
            f"/api/admin/students/{new_id}/",
            data=json.dumps({"is_active": False}),
            content_type="application/json",
        )
        self.assertEqual(patch_res.status_code, 200)
        self.assertFalse(patch_res.json()["is_active"])


class EnterpriseNotificationSystemTests(TestCase):
    def setUp(self):
        from .models import OrderItem, Refund
        self.admin = User.objects.create_user(
            email="notifadmin@example.com",
            password="StrongPassword123!",
            full_name="Notif Admin",
            role=User.Role.SUPER_ADMIN,
            is_email_verified=True,
        )
        self.instructor = User.objects.create_user(
            email="notifinst@example.com",
            password="StrongPassword123!",
            full_name="Notif Instructor",
            role=User.Role.INSTRUCTOR,
            is_email_verified=True,
        )
        self.student_enrolled = User.objects.create_user(
            email="notifstu1@example.com",
            password="StrongPassword123!",
            full_name="Enrolled Learner",
            role=User.Role.STUDENT,
            is_email_verified=True,
        )
        self.student_other = User.objects.create_user(
            email="notifstu2@example.com",
            password="StrongPassword123!",
            full_name="Other Learner",
            role=User.Role.STUDENT,
            is_email_verified=True,
        )
        self.course = Course.objects.create(
            slug="notif-course",
            title="Notification Mastery",
            category="Systems",
            qualification=Course.Qualification.CERTIFICATION,
            description="Course for notification testing",
            instructor_name=self.instructor.full_name,
            published=True,
        )
        Enrollment.objects.create(student=self.student_enrolled, course=self.course, active=True)

        self.admin_client = Client()
        self.admin_client.force_login(self.admin)
        self.inst_client = Client()
        self.inst_client.force_login(self.instructor)
        self.stu_client = Client()
        self.stu_client.force_login(self.student_enrolled)
        self.other_client = Client()
        self.other_client.force_login(self.student_other)

    def test_announcement_lifecycle_rbac_tracking_and_scheduler(self):
        from datetime import timedelta
        from .models import NotificationCampaign, NotificationDelivery, StudentNotification
        from .notifications_engine import process_due_campaigns

        # 1. Student blocked from admin/instructor notification APIs
        self.assertEqual(self.stu_client.get("/api/notifications/dashboard/").status_code, 403)
        self.assertEqual(self.stu_client.post("/api/notifications/campaigns/").status_code, 403)

        # 2. Instructor cannot send institute-wide all_students announcement
        bad_inst = self.inst_client.post(
            "/api/notifications/campaigns/",
            data=json.dumps({
                "title": "Global Broadcast",
                "message_html": "<p>Unauthorized</p>",
                "audience_type": "all_students",
                "action": "send",
            }),
            content_type="application/json",
        )
        self.assertEqual(bad_inst.status_code, 403)

        # 3. Instructor CAN send to enrolled students of their assigned course (and XSS script stripped)
        good_inst = self.inst_client.post(
            "/api/notifications/campaigns/",
            data=json.dumps({
                "title": "Course Update",
                "message_html": "<p>Hello class!</p><script>alert(1)</script>",
                "category": "course",
                "channels": ["in_app"],
                "audience_type": "specific_courses",
                "audience_filters": {"course_ids": [self.course.pk]},
                "action": "send",
                "idempotency_key": "inst-camp-1",
            }),
            content_type="application/json",
        )
        self.assertEqual(good_inst.status_code, 201)
        camp_id = good_inst.json()["campaign"]["id"]
        self.assertEqual(good_inst.json()["campaign"]["total_recipients"], 1)
        self.assertEqual(good_inst.json()["campaign"]["delivered_count"], 1)
        self.assertNotIn("<script>", good_inst.json()["campaign"]["message_html"])

        # Idempotency prevents duplicate send
        dup_inst = self.inst_client.post(
            "/api/notifications/campaigns/",
            data=json.dumps({
                "title": "Course Update",
                "message_html": "<p>Hello class!</p>",
                "audience_type": "specific_courses",
                "audience_filters": {"course_ids": [self.course.pk]},
                "action": "send",
                "idempotency_key": "inst-camp-1",
            }),
            content_type="application/json",
        )
        self.assertEqual(dup_inst.status_code, 200)
        self.assertTrue(dup_inst.json()["duplicate"])

        # Unenrolled student did NOT receive it; enrolled student DID
        self.assertEqual(self.other_client.get("/api/enrollments/notifications/").json()["unread_count"], 0)
        stu_list = self.stu_client.get("/api/enrollments/notifications/")
        self.assertEqual(stu_list.status_code, 200)
        self.assertEqual(stu_list.json()["unread_count"], 1)
        notif_id = stu_list.json()["notifications"][0]["id"]

        # Student marks read & clicks -> updates campaign read_count & click_count
        self.assertEqual(
            self.stu_client.post(
                f"/api/enrollments/notifications/{notif_id}/click/"
            ).status_code,
            200,
        )
        camp = NotificationCampaign.objects.get(pk=camp_id)
        self.assertEqual(camp.read_count, 1)
        self.assertEqual(camp.click_count, 1)

        # 4. Admin draft -> edit -> duplicate -> scheduled auto-dispatch
        draft = self.admin_client.post(
            "/api/notifications/campaigns/",
            data=json.dumps({
                "title": "Scheduled Maintenance",
                "message_html": "<p>System maintenance tonight.</p>",
                "category": "system",
                "channels": ["in_app"],
                "audience_type": "all_students",
                "action": "draft",
            }),
            content_type="application/json",
        )
        self.assertEqual(draft.status_code, 201)
        d_id = draft.json()["campaign"]["id"]

        dup = self.admin_client.post(f"/api/notifications/campaigns/{d_id}/duplicate/")
        self.assertEqual(dup.status_code, 201)

        # Schedule for past-due via DB to simulate scheduler wakeup
        past_due = NotificationCampaign.objects.get(pk=d_id)
        past_due.status = NotificationCampaign.Status.SCHEDULED
        past_due.scheduled_at = timezone.now() - timedelta(minutes=1)
        past_due.save()
        processed = process_due_campaigns()
        self.assertGreaterEqual(processed, 1)
        past_due.refresh_from_db()
        self.assertEqual(past_due.status, NotificationCampaign.Status.SENT)

        # Dashboard & CSV export return 200
        self.assertEqual(self.admin_client.get("/api/notifications/dashboard/?range=30d").status_code, 200)
        self.assertEqual(self.admin_client.get(f"/api/notifications/campaigns/{camp_id}/export/").status_code, 200)


class AdminReportsTests(TestCase):
    def setUp(self):
        from .models import OrderItem, Refund
        self.admin = User.objects.create_user(
            email="repadmin@example.com",
            password="StrongPassword123!",
            full_name="Report Admin",
            role=User.Role.SUPER_ADMIN,
            is_staff=True,
            is_email_verified=True,
        )
        self.student = User.objects.create_user(
            email="repstu@example.com",
            password="StrongPassword123!",
            full_name="Report Student",
            role=User.Role.STUDENT,
            is_email_verified=True,
        )
        self.course = Course.objects.create(
            slug="rep-course",
            title="Report Mastery",
            category="Analytics",
            qualification=Course.Qualification.CERTIFICATION,
            description="Course for reports",
            instructor_name="Dr. Report",
            published=True,
        )
        self.enr = Enrollment.objects.create(student=self.student, course=self.course, active=True)

        self.paid_order = Order.objects.create(
            student=self.student,
            status=Order.Status.PAID,
            currency="INR",
            subtotal=Decimal("5000.00"),
            discount_amount=Decimal("500.00"),
            total_amount=Decimal("4500.00"),
            coupon_code="SAVE500",
            terms_accepted_at=timezone.now(),
        )
        OrderItem.objects.create(
            order=self.paid_order,
            course=self.course,
            course_title=self.course.title,
            unit_price=Decimal("4500.00"),
            currency="INR",
        )
        Order.objects.create(
            student=self.student,
            status=Order.Status.PENDING,
            currency="INR",
            subtotal=Decimal("2000.00"),
            total_amount=Decimal("2000.00"),
            terms_accepted_at=timezone.now(),
        )
        Refund.objects.create(
            order=self.paid_order,
            amount=Decimal("500.00"),
            status=Refund.Status.PROCESSED,
            reason="Partial adjustment",
        )

        self.admin_client = Client()
        self.admin_client.force_login(self.admin)
        self.stu_client = Client()
        self.stu_client.force_login(self.student)

    def test_reports_permissions_calculations_and_exports(self):
        # 1. Student blocked
        self.assertEqual(self.stu_client.get("/api/admin/reports/overview/").status_code, 403)
        self.assertEqual(self.stu_client.get("/api/admin/reports/export/pdf/?report_type=revenue").status_code, 403)

        # 2. Invalid custom date range rejected
        bad_date = self.admin_client.get(
            "/api/admin/reports/overview/?period=custom&start_date=2026-11-10&end_date=2026-11-01"
        )
        self.assertEqual(bad_date.status_code, 400)

        # 3. Overview & Revenue accuracy (pending order excluded, refund subtracted)
        ov = self.admin_client.get("/api/admin/reports/overview/?period=30d")
        self.assertEqual(ov.status_code, 200)
        self.assertEqual(ov.json()["kpis"]["financial"]["gross_revenue"], 4500.0)
        self.assertEqual(ov.json()["kpis"]["financial"]["net_revenue"], 4000.0)

        rev = self.admin_client.get("/api/admin/reports/revenue/?period=30d")
        self.assertEqual(rev.status_code, 200)
        self.assertEqual(rev.json()["summary"]["gross_revenue"], 4500.0)
        self.assertEqual(rev.json()["summary"]["total_refunds"], 500.0)
        self.assertEqual(rev.json()["summary"]["net_revenue"], 4000.0)
        self.assertEqual(rev.json()["summary"]["pending_orders"], 1)

        # 4. Student Progress, Attendance, Notifications endpoints return 200
        self.assertEqual(self.admin_client.get("/api/admin/reports/student-progress/?period=30d").status_code, 200)
        self.assertEqual(self.admin_client.get("/api/admin/reports/attendance/?period=30d").status_code, 200)
        self.assertEqual(self.admin_client.get("/api/admin/reports/notifications/?period=30d").status_code, 200)

        # 5. CSV & PDF exports
        csv_res = self.admin_client.get("/api/admin/reports/export/csv/?report_type=revenue&period=30d")
        self.assertEqual(csv_res.status_code, 200)
        csv_body = b"".join(csv_res.streaming_content).decode("utf-8")
        self.assertIn("Report Mastery", csv_body)

        pdf_res = self.admin_client.get("/api/admin/reports/export/pdf/?report_type=revenue&period=30d")
        self.assertEqual(pdf_res.status_code, 200)
        self.assertTrue(pdf_res.content.startswith(b"%PDF-"))


class InstructorPortalAndManagementTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user(
            email="instadmin@example.com",
            password="StrongPassword123!",
            full_name="Inst Admin",
            role=User.Role.SUPER_ADMIN,
            is_staff=True,
            is_email_verified=True,
        )
        self.student = User.objects.create_user(
            email="inststu1@example.com",
            password="StrongPassword123!",
            full_name="Inst Student",
            role=User.Role.STUDENT,
            is_email_verified=True,
        )
        self.other_student = User.objects.create_user(
            email="inststu2@example.com",
            password="StrongPassword123!",
            full_name="Other Student",
            role=User.Role.STUDENT,
            is_email_verified=True,
        )
        self.assigned_course = Course.objects.create(
            slug="inst-assigned-course",
            title="Assigned Course",
            category="Engineering",
            qualification=Course.Qualification.CERTIFICATION,
            description="Assigned course",
            published=True,
        )
        self.unassigned_course = Course.objects.create(
            slug="inst-unassigned-course",
            title="Unassigned Course",
            category="Design",
            qualification=Course.Qualification.CERTIFICATION,
            description="Unassigned course",
            published=True,
        )
        Enrollment.objects.create(student=self.student, course=self.assigned_course, active=True)
        Enrollment.objects.create(student=self.other_student, course=self.unassigned_course, active=True)

        self.admin_client = Client()
        self.admin_client.force_login(self.admin)
        self.stu_client = Client()
        self.stu_client.force_login(self.student)

    def test_admin_instructor_invitation_assignment_and_portal_rbac(self):
        # 1. Student blocked from admin & instructor endpoints
        self.assertEqual(self.stu_client.get("/api/admin/instructors/").status_code, 403)
        self.assertEqual(self.stu_client.get("/api/instructor/overview/").status_code, 403)

        # 2. Admin creates & invites instructor with assigned_course
        create_res = self.admin_client.post(
            "/api/admin/instructors/",
            data=json.dumps({
                "first_name": "Kavya",
                "last_name": "Menon",
                "email": "kavya@example.com",
                "specialization": "Distributed Systems",
                "course_ids": [self.assigned_course.pk],
                "send_invitation": True,
            }),
            content_type="application/json",
        )
        self.assertEqual(create_res.status_code, 201)
        inst_id = create_res.json()["instructor"]["id"]
        invite_url = create_res.json()["invitation_url"]
        token = invite_url.split("token=")[-1]

        # Duplicate email blocked
        dup_res = self.admin_client.post(
            "/api/admin/instructors/",
            data=json.dumps({"full_name": "Dup", "email": "kavya@example.com"}),
            content_type="application/json",
        )
        self.assertEqual(dup_res.status_code, 409)

        # 3. Validate & accept invitation token (single-use)
        val_res = self.client.get(f"/api/auth/instructor-invitation/?token={token}")
        self.assertEqual(val_res.status_code, 200)
        acc_res = self.client.post(
            "/api/auth/instructor-invitation/",
            data=json.dumps({"token": token, "password": "InstructorStrongPassword123!"}),
            content_type="application/json",
        )
        self.assertEqual(acc_res.status_code, 200)
        # Reusing token fails
        self.assertEqual(
            self.client.get(f"/api/auth/instructor-invitation/?token={token}").status_code,
            404,
        )

        # 4. Instructor logs in & accesses scoped portal APIs
        inst_user = User.objects.get(pk=inst_id)
        inst_client = Client()
        inst_client.force_login(inst_user)

        self.assertEqual(inst_client.get("/api/admin/instructors/").status_code, 403)
        self.assertEqual(inst_client.get("/api/instructor/overview/").status_code, 200)

        courses_res = inst_client.get("/api/instructor/courses/")
        self.assertEqual(courses_res.status_code, 200)
        self.assertEqual(len(courses_res.json()["results"]), 1)
        self.assertEqual(courses_res.json()["results"][0]["id"], self.assigned_course.pk)

        # Cannot access unassigned course or unrelated student
        self.assertEqual(inst_client.get(f"/api/instructor/courses/{self.unassigned_course.pk}/").status_code, 403)
        self.assertEqual(inst_client.get(f"/api/instructor/students/{self.other_student.pk}/progress/").status_code, 403)

        # Can access enrolled student in assigned course
        self.assertEqual(inst_client.get(f"/api/instructor/students/{self.student.pk}/progress/").status_code, 200)
        self.assertEqual(inst_client.get("/api/instructor/analytics/").status_code, 200)

        # 5. Admin can deactivate & reactivate instructor
        self.assertEqual(self.admin_client.post(f"/api/admin/instructors/{inst_id}/deactivate/").status_code, 200)
        self.assertEqual(inst_client.get("/api/instructor/overview/").status_code, 401)
        self.assertEqual(self.admin_client.post(f"/api/admin/instructors/{inst_id}/activate/").status_code, 200)


class CategoriesManagementTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user(
            email="catadmin@example.com",
            password="StrongPassword123!",
            full_name="Cat Admin",
            role=User.Role.SUPER_ADMIN,
            is_staff=True,
            is_email_verified=True,
        )
        self.student = User.objects.create_user(
            email="catstu@example.com",
            password="StrongPassword123!",
            full_name="Cat Student",
            role=User.Role.STUDENT,
            is_email_verified=True,
        )
        self.admin_client = Client()
        self.admin_client.force_login(self.admin)
        self.stu_client = Client()
        self.stu_client.force_login(self.student)

    def test_category_crud_seo_course_integration_public_visibility_and_safe_delete(self):
        from .models import Category

        # 1. Student blocked from admin categories
        self.assertEqual(self.stu_client.get("/api/admin/categories/").status_code, 403)
        self.assertEqual(self.stu_client.post("/api/admin/categories/").status_code, 403)

        # 2. Admin creates two categories
        c1 = self.admin_client.post(
            "/api/admin/categories/",
            data=json.dumps({
                "name": "Cloud Engineering",
                "description": "Cloud & DevOps",
                "seo_title": "Cloud Engineering Courses",
                "display_order": 1,
            }),
            content_type="application/json",
        )
        self.assertEqual(c1.status_code, 201)
        c1_id = c1.json()["category"]["id"]
        self.assertEqual(c1.json()["category"]["slug"], "cloud-engineering")

        # Duplicate name/slug rejected
        dup = self.admin_client.post(
            "/api/admin/categories/",
            data=json.dumps({"name": "Cloud Engineering"}),
            content_type="application/json",
        )
        self.assertEqual(dup.status_code, 409)

        c2 = self.admin_client.post(
            "/api/admin/categories/",
            data=json.dumps({"name": "Platform Security", "display_order": 2}),
            content_type="application/json",
        )
        self.assertEqual(c2.status_code, 201)
        c2_id = c2.json()["category"]["id"]

        # 3. Create course linked to c1
        course_res = self.admin_client.post(
            "/api/admin/courses/create/",
            data=json.dumps({
                "slug": "cloud-101",
                "title": "Cloud 101",
                "category_id": c1_id,
                "category": "Cloud Engineering",
                "qualification": Course.Qualification.CERTIFICATION,
                "description": "Intro to cloud",
                "published": True,
            }),
            content_type="application/json",
        )
        self.assertEqual(course_res.status_code, 201)
        course_id = course_res.json()["course"]["id"]

        # 4. Update c1 name & slug -> course.category synced & previous_slugs tracked
        upd = self.admin_client.patch(
            f"/api/admin/categories/{c1_id}/",
            data=json.dumps({"name": "Cloud & DevOps", "slug": "cloud-devops"}),
            content_type="application/json",
        )
        self.assertEqual(upd.status_code, 200)
        self.assertIn("cloud-engineering", upd.json()["category"]["previous_slugs"])
        self.assertEqual(Course.objects.get(pk=course_id).category, "Cloud & DevOps")

        # 5. Deactivate c2 -> hidden from public /api/categories/
        self.assertEqual(self.admin_client.post(f"/api/admin/categories/{c2_id}/toggle-status/").status_code, 200)
        pub = self.client.get("/api/categories/")
        self.assertEqual(pub.status_code, 200)
        pub_slugs = [x["slug"] for x in pub.json()["results"]]
        self.assertIn("cloud-devops", pub_slugs)
        self.assertNotIn("platform-security", pub_slugs)

        # Reactivate c2, then safe-delete c1 by reassigning to c2
        self.admin_client.post(f"/api/admin/categories/{c2_id}/toggle-status/")
        blocked_del = self.admin_client.delete(f"/api/admin/categories/{c1_id}/")
        self.assertEqual(blocked_del.status_code, 409)

        safe_del = self.admin_client.delete(
            f"/api/admin/categories/{c1_id}/",
            data=json.dumps({"reassign_to_id": c2_id}),
            content_type="application/json",
        )
        self.assertEqual(safe_del.status_code, 200)
        self.assertEqual(safe_del.json()["reassigned_count"], 1)
        self.assertEqual(Course.objects.get(pk=course_id).category_ref_id, c2_id)
        self.assertFalse(Category.objects.filter(pk=c1_id).exists())


class CourseBundlesTests(TestCase):
    def setUp(self):
        from django.utils import timezone

        self.admin = User.objects.create_user(
            email="bundle-admin@example.com",
            password="StrongPassword123!",
            full_name="Bundle Admin",
            role=User.Role.SUPER_ADMIN,
            is_staff=True,
            is_superuser=True,
            is_active=True,
            is_email_verified=True,
        )
        self.student = User.objects.create_user(
            email="bundle-student@example.com",
            password="StrongPassword123!",
            full_name="Bundle Student",
            role=User.Role.STUDENT,
            is_active=True,
            is_email_verified=True,
        )
        self.admin_client = Client()
        self.admin_client.force_login(self.admin)
        self.student_client = Client()
        self.student_client.force_login(self.student)

        self.c1 = Course.objects.create(
            slug="bundle-course-1",
            title="Course One",
            category="Development",
            qualification=Course.Qualification.CERTIFICATION,
            description="Course One Desc",
            selling_price=Decimal("1999.00"),
            published=True,
            available=True,
            purchase_eligible=True,
        )
        self.c2 = Course.objects.create(
            slug="bundle-course-2",
            title="Course Two",
            category="Development",
            qualification=Course.Qualification.CERTIFICATION,
            description="Course Two Desc",
            selling_price=Decimal("1999.00"),
            published=True,
            available=True,
            purchase_eligible=True,
        )
        self.c3 = Course.objects.create(
            slug="bundle-course-3",
            title="Course Three",
            category="Design",
            qualification=Course.Qualification.CERTIFICATION,
            description="Course Three Desc",
            selling_price=Decimal("1999.00"),
            published=True,
            available=True,
            purchase_eligible=True,
        )

    def test_bundle_lifecycle_checkout_razorpay_webhook_refund_and_analytics(self):
        from datetime import timedelta
        from unittest.mock import patch
        from django.core.management import call_command
        from django.test import override_settings
        from django.utils import timezone
        from .models import BundlePurchase, Coupon, CourseBundle, Enrollment, Order

        # 0. No bundles exist -> public API returns empty list with no-store cache header
        empty_pub = self.client.get("/api/bundles/")
        self.assertEqual(empty_pub.status_code, 200)
        self.assertEqual(empty_pub.json()["results"], [])
        self.assertIn("no-store", empty_pub.headers.get("Cache-Control", ""))

        # 1. Student blocked from admin endpoints
        self.assertEqual(self.student_client.get("/api/admin/bundles/").status_code, 403)

        # 2. Validation: price > original total rejected
        bad_res = self.admin_client.post(
            "/api/admin/bundles/",
            data=json.dumps({
                "name": "Overpriced Bundle",
                "slug": "overpriced-bundle",
                "short_description": "Test",
                "course_ids": [self.c1.pk],
                "bundle_price": "2500.00",
                "status": "draft",
            }),
            content_type="application/json",
        )
        self.assertEqual(bad_res.status_code, 400)

        # 3. Create valid bundle with ordered courses & SEO
        create_res = self.admin_client.post(
            "/api/admin/bundles/",
            data=json.dumps({
                "name": "Full Stack Career Bundle",
                "slug": "full-stack-career-bundle",
                "short_description": "Master full-stack engineering in 3 courses.",
                "full_description": "Comprehensive 3-course path.",
                "badge_label": "Best Value",
                "featured": True,
                "course_ids": [self.c2.pk, self.c1.pk, self.c3.pk],
                "bundle_price": "2999.00",
                "seo_title": "Full Stack Career Bundle | LearnIsphere",
                "seo_description": "Save 50% on 3 core courses.",
                "status": "draft",
            }),
            content_type="application/json",
        )
        self.assertEqual(create_res.status_code, 201)
        b_id = create_res.json()["bundle"]["id"]
        self.assertEqual([c["id"] for c in create_res.json()["bundle"]["courses"]], [self.c2.pk, self.c1.pk, self.c3.pk])
        self.assertEqual(create_res.json()["bundle"]["original_total"], "5997.00")
        self.assertEqual(create_res.json()["bundle"]["discount_percent"], 50)

        # Draft not visible publicly
        self.assertEqual(self.client.get("/api/bundles/").json()["results"], [])
        self.assertEqual(self.client.get("/api/bundles/full-stack-career-bundle/").status_code, 404)

        # Future scheduled bundle not visible publicly
        future_dt = (timezone.now() + timedelta(days=2)).isoformat()
        self.admin_client.patch(
            f"/api/admin/bundles/{b_id}/",
            data=json.dumps({"status": "scheduled", "scheduled_publish_at": future_dt}),
            content_type="application/json",
        )
        self.assertEqual(self.client.get("/api/bundles/").json()["results"], [])
        self.assertEqual(self.client.get("/api/bundles/full-stack-career-bundle/").status_code, 404)

        # 4. Scheduled publication via management command
        past_dt = (timezone.now() - timedelta(minutes=5)).isoformat()
        sched_res = self.admin_client.patch(
            f"/api/admin/bundles/{b_id}/",
            data=json.dumps({"status": "scheduled", "scheduled_publish_at": past_dt}),
            content_type="application/json",
        )
        self.assertEqual(sched_res.status_code, 200)
        call_command("publish_scheduled_bundles")
        self.assertEqual(CourseBundle.objects.get(pk=b_id).status, CourseBundle.Status.PUBLISHED)

        # 5. Public listing & slug update with previous_slugs
        pub_list = self.client.get("/api/bundles/")
        self.assertEqual(pub_list.status_code, 200)
        self.assertEqual(len(pub_list.json()["results"]), 1)
        self.admin_client.patch(
            f"/api/admin/bundles/{b_id}/",
            data=json.dumps({"slug": "full-stack-pro-bundle"}),
            content_type="application/json",
        )
        self.assertEqual(self.client.get("/api/bundles/full-stack-career-bundle/").status_code, 200)

        # 6. Duplicate bundle creates draft with no orders
        dup_res = self.admin_client.post(
            f"/api/admin/bundles/{b_id}/duplicate/",
            data=json.dumps({}),
            content_type="application/json",
        )
        self.assertEqual(dup_res.status_code, 201)
        dup_id = dup_res.json()["bundle"]["id"]
        self.assertEqual(dup_res.json()["bundle"]["status"], "draft")
        self.assertEqual(dup_res.json()["bundle"]["courses_count"], 3)

        # Hard delete succeeds for unused duplicate (and courses remain intact)
        self.assertEqual(self.admin_client.delete(f"/api/admin/bundles/{dup_id}/").status_code, 200)
        self.assertEqual(Course.objects.filter(pk__in=[self.c1.pk, self.c2.pk, self.c3.pk]).count(), 3)

        # 7. Student already owns c1 before purchasing bundle
        Enrollment.objects.create(student=self.student, course=self.c1, active=True)
        Coupon.objects.create(
            code="BUNDLE10",
            discount_type=Coupon.DiscountType.PERCENT,
            discount_value=Decimal("10.00"),
            currency="INR",
            is_active=True,
        )

        # Quote with coupon
        quote_res = self.student_client.post(
            "/api/bundles/full-stack-pro-bundle/checkout-quote/",
            data=json.dumps({"coupon_code": "BUNDLE10"}),
            content_type="application/json",
        )
        self.assertEqual(quote_res.status_code, 200)
        self.assertEqual(quote_res.json()["already_owned_count"], 1)
        self.assertEqual(quote_res.json()["discount_amount"], "299.90")

        # 8. Live Razorpay bundle checkout + signature verify + duplicate webhook idempotency
        with override_settings(PAYMENT_TEST_MODE=False, RAZORPAY_KEY_ID="rzp_test_123", RAZORPAY_KEY_SECRET="secret_123", RAZORPAY_WEBHOOK_SECRET="whsec_123", COMMERCE_TAX_RATE="0"):
            with (
                patch("commerce.payments.configured", return_value=True),
                patch("commerce.payments.create_order", return_value="order_rzp_bundle_1"),
                patch("commerce.payments.verify_checkout_signature", return_value=True),
                patch(
                    "commerce.payments.fetch_payment",
                    return_value={
                        "id": "pay_rzp_bundle_1",
                        "order_id": "order_rzp_bundle_1",
                        "amount": 269910,
                        "currency": "INR",
                        "status": "captured",
                    },
                ),
            ):
                chk_res = self.student_client.post(
                    "/api/bundles/full-stack-pro-bundle/checkout/",
                    data=json.dumps({"coupon_code": "BUNDLE10", "terms_accepted": True}),
                    content_type="application/json",
                    HTTP_IDEMPOTENCY_KEY=str(uuid.uuid4()),
                )
                self.assertEqual(chk_res.status_code, 201)
                order_id = chk_res.json()["order"]["id"]
                self.assertEqual(chk_res.json()["gateway"]["amount"], 269910)

                ver_res = self.student_client.post(
                    "/api/payments/verify/",
                    data=json.dumps({
                        "order_id": order_id,
                        "payment_id": "pay_rzp_bundle_1",
                        "signature": "sig_valid",
                    }),
                    content_type="application/json",
                )
                self.assertEqual(ver_res.status_code, 200)

            # Student now owns all 3 courses without duplicate enrollments
            self.assertEqual(Enrollment.objects.filter(student=self.student, active=True).count(), 3)
            self.assertEqual(BundlePurchase.objects.filter(bundle_id=b_id, student=self.student).count(), 1)

            # Duplicate webhook does not fail or duplicate enrollments
            wh_body = json.dumps({
                "event": "payment.captured",
                "payload": {
                    "payment": {
                        "entity": {
                            "id": "pay_rzp_bundle_1",
                            "order_id": "order_rzp_bundle_1",
                            "amount": 269910,
                            "currency": "INR",
                            "status": "captured",
                        }
                    }
                },
            }).encode()
            with patch("commerce.payments.verify_webhook_signature", return_value=True):
                w1 = self.client.post("/api/payments/webhook/", data=wh_body, content_type="application/json", HTTP_X_RAZORPAY_EVENT_ID="evt_bundle_1", HTTP_X_RAZORPAY_SIGNATURE="sig")
                w2 = self.client.post("/api/payments/webhook/", data=wh_body, content_type="application/json", HTTP_X_RAZORPAY_EVENT_ID="evt_bundle_1", HTTP_X_RAZORPAY_SIGNATURE="sig")
                self.assertEqual(w1.status_code, 200)
                self.assertEqual(w2.status_code, 200)

        # 9. Student My Courses includes bundle metadata
        my_res = self.student_client.get("/api/enrollments/my-courses/")
        self.assertEqual(my_res.status_code, 200)
        self.assertEqual(len(my_res.json()["bundles"]), 1)

        # 10. Admin Analytics & Safe Delete blocked (409)
        ana_res = self.admin_client.get(f"/api/admin/bundles/{b_id}/analytics/")
        self.assertEqual(ana_res.status_code, 200)
        self.assertEqual(ana_res.json()["successful_purchases"], 1)
        self.assertEqual(ana_res.json()["net_revenue"], "2699.10")

        csv_res = self.admin_client.get(f"/api/admin/bundles/{b_id}/analytics/?export=csv")
        self.assertEqual(csv_res.status_code, 200)
        self.assertIn("text/csv", csv_res["Content-Type"])

        blocked_del = self.admin_client.delete(f"/api/admin/bundles/{b_id}/")
        self.assertEqual(blocked_del.status_code, 409)

        # 10b. Unpublish bundle -> disappears from public APIs while preserving existing enrollments
        self.assertEqual(self.admin_client.post(f"/api/admin/bundles/{b_id}/unpublish/").status_code, 200)
        self.assertEqual(self.client.get("/api/bundles/").json()["results"], [])
        self.assertEqual(self.client.get("/api/bundles/full-stack-pro-bundle/").status_code, 404)
        self.assertEqual(Enrollment.objects.filter(student=self.student, active=True).count(), 3)

        # 11. Full Refund revokes bundle-granted enrollments (c2, c3) while preserving pre-owned c1
        with patch("commerce.payments.create_refund", return_value={"id": "rfnd_bundle_1", "status": "processed"}):
            ref_res = self.admin_client.post(
                f"/api/admin/orders/{order_id}/refunds/",
                data=json.dumps({"reason": "Student requested refund"}),
                content_type="application/json",
            )
            self.assertEqual(ref_res.status_code, 201)
        self.assertEqual(Order.objects.get(pk=order_id).status, Order.Status.REFUNDED)
        self.assertTrue(Enrollment.objects.get(student=self.student, course=self.c1).active)
        self.assertFalse(Enrollment.objects.get(student=self.student, course=self.c2).active)
        self.assertFalse(Enrollment.objects.get(student=self.student, course=self.c3).active)











