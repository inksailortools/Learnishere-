from decimal import Decimal
from django.contrib.auth import get_user_model
from django.test import TestCase, Client
from django.utils import timezone
from datetime import timedelta

from accounts.models import CustomRole
from commerce.models import (
    Category,
    Coupon,
    CouponRedemption,
    Course,
    CourseBundle,
    CourseReview,
    Enrollment,
    Order,
    OrderItem,
    PlatformSetting,
    ReviewReport,
)

User = get_user_model()


class FourModulesTestCase(TestCase):
    def setUp(self):
        self.client = Client()
        self.admin = User.objects.create_superuser(
            email="admin_audit@example.com",
            password="StrongPassword123!",
            full_name="Admin Audit",
        )
        self.student = User.objects.create_user(
            email="student_audit@example.com",
            password="StrongPassword123!",
            full_name="Student Audit",
            role=User.Role.STUDENT,
            is_email_verified=True,
        )
        self.student2 = User.objects.create_user(
            email="student2_audit@example.com",
            password="StrongPassword123!",
            full_name="Student Two",
            role=User.Role.STUDENT,
            is_email_verified=True,
        )

        self.category = Category.objects.create(
            name="Cloud Engineering",
            slug="cloud-engineering",
        )
        self.course = Course.objects.create(
            title="Full-Stack Cloud Architect",
            slug="full-stack-cloud-architect",
            qualification="Degree",
            selling_price=Decimal("4999.00"),
            currency="INR",
            published=True,
            available=True,
            purchase_eligible=True,
            category=self.category,
        )

        # Seed roles and settings
        CustomRole.seed_default_roles()
        PlatformSetting.get_settings()

    # ==========================================
    # MODULE 1: COUPONS & DISCOUNTS TESTS
    # ==========================================
    def test_coupon_crud_and_restrictions(self):
        self.client.force_login(self.admin)

        # 1. Create Coupon
        resp = self.client.post(
            "/api/admin/coupons/",
            data={
                "code": "LAUNCH50",
                "discount_type": "percent",
                "discount_value": "50.00",
                "min_order_amount": "1000.00",
                "max_discount_amount": "3000.00",
                "max_uses": 10,
                "max_uses_per_user": 1,
                "new_students_only": True,
                "applicable_course_ids": [self.course.id],
            },
            content_type="application/json",
        )
        self.assertEqual(resp.status_code, 201)
        coupon_id = resp.json()["coupon"]["id"]

        # 2. Detail & Update
        resp = self.client.get(f"/api/admin/coupons/{coupon_id}/")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()["coupon"]["code"], "LAUNCH50")

        resp = self.client.patch(
            f"/api/admin/coupons/{coupon_id}/",
            data={"max_uses": 20, "is_active": True},
            content_type="application/json",
        )
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()["coupon"]["max_uses"], 20)

        # 3. Analytics API
        resp = self.client.get("/api/admin/coupons/analytics/")
        self.assertEqual(resp.status_code, 200)
        self.assertIn("overview", resp.json())
        self.assertGreaterEqual(resp.json()["overview"]["total_coupons"], 1)

    def test_coupon_validation_and_redemption_rules(self):
        from commerce.views import _coupon_discount
        now = timezone.now()

        # Inactive coupon
        c_inactive = Coupon.objects.create(
            code="INACTIVE10",
            discount_type=Coupon.DiscountType.PERCENT,
            discount_value=Decimal("10.00"),
            is_active=False,
        )
        with self.assertRaises(ValueError) as ctx:
            _coupon_discount(c_inactive, Decimal("2000.00"), self.student, now)
        self.assertIn("not active", str(ctx.exception).lower())

        # Expired coupon
        c_expired = Coupon.objects.create(
            code="EXPIRED10",
            discount_type=Coupon.DiscountType.PERCENT,
            discount_value=Decimal("10.00"),
            expires_at=now - timedelta(days=1),
            is_active=True,
        )
        with self.assertRaises(ValueError) as ctx:
            _coupon_discount(c_expired, Decimal("2000.00"), self.student, now)
        self.assertIn("expired", str(ctx.exception).lower())

        # Min order amount
        c_min = Coupon.objects.create(
            code="MIN5000",
            discount_type=Coupon.DiscountType.FIXED,
            discount_value=Decimal("500.00"),
            min_order_amount=Decimal("5000.00"),
            is_active=True,
        )
        with self.assertRaises(ValueError) as ctx:
            _coupon_discount(c_min, Decimal("3000.00"), self.student, now)
        self.assertIn("minimum order amount", str(ctx.exception).lower())

        # Safe archival on deletion with redemptions
        c_redeemed = Coupon.objects.create(
            code="USED100",
            discount_type=Coupon.DiscountType.FIXED,
            discount_value=Decimal("100.00"),
            is_active=True,
        )
        order = Order.objects.create(
            student=self.student,
            currency="INR",
            subtotal=Decimal("4999.00"),
            total_amount=Decimal("4899.00"),
            discount_amount=Decimal("100.00"),
            status=Order.Status.PAID,
            coupon=c_redeemed,
            terms_accepted_at=now,
        )
        CouponRedemption.objects.create(
            coupon=c_redeemed,
            student=self.student,
            order=order,
            discount_amount=Decimal("100.00"),
            order_total=Decimal("4899.00"),
        )
        self.client.force_login(self.admin)
        del_resp = self.client.delete(f"/api/admin/coupons/{c_redeemed.id}/")
        self.assertEqual(del_resp.status_code, 200)
        self.assertTrue(del_resp.json()["archived"])
        c_redeemed.refresh_from_db()
        self.assertTrue(c_redeemed.is_archived)
        self.assertFalse(c_redeemed.is_active)

    # ==========================================
    # MODULE 2: REVIEWS & FEEDBACK TESTS
    # ==========================================
    def test_reviews_submission_and_moderation(self):
        # 1. Un-enrolled student cannot review
        self.client.force_login(self.student)
        resp = self.client.post(
            f"/api/courses/{self.course.slug}/reviews/submit/",
            data={"rating": 5, "title": "Great course!", "content": "Mastered everything in depth."},
            content_type="application/json",
        )
        self.assertEqual(resp.status_code, 403)

        # Enroll student
        order = Order.objects.create(
            student=self.student,
            currency="INR",
            subtotal=Decimal("4999.00"),
            total_amount=Decimal("4999.00"),
            status=Order.Status.PAID,
            terms_accepted_at=timezone.now(),
        )
        item = OrderItem.objects.create(
            order=order,
            course=self.course,
            course_title=self.course.title,
            unit_price=Decimal("4999.00"),
            currency="INR",
        )
        Enrollment.objects.create(student=self.student, course=self.course, order_item=item)

        # 2. Enrolled student submits review
        resp = self.client.post(
            f"/api/courses/{self.course.slug}/reviews/submit/",
            data={"rating": 5, "title": "Exceptional curriculum", "content": "The hands-on lessons were truly outstanding."},
            content_type="application/json",
        )
        self.assertEqual(resp.status_code, 201)
        review_id = resp.json()["review"]["id"]

        # 3. Public reviews list contains approved review
        resp = self.client.get(f"/api/courses/{self.course.slug}/reviews/")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()["statistics"]["total_reviews"], 1)
        self.assertEqual(resp.json()["statistics"]["average_rating"], 5.0)

        # 4. Another student reports review
        self.client.force_login(self.student2)
        resp = self.client.post(
            f"/api/reviews/{review_id}/report/",
            data={"reason": "Spam", "description": "Looks suspicious"},
            content_type="application/json",
        )
        self.assertEqual(resp.status_code, 200)

        # 5. Admin moderates review
        self.client.force_login(self.admin)
        resp = self.client.get("/api/admin/reviews/")
        self.assertEqual(resp.status_code, 200)
        self.assertGreaterEqual(resp.json()["overview"]["total_reviews"], 1)

        resp = self.client.post(
            f"/api/admin/reviews/{review_id}/moderate/",
            data={"action": "hide", "notes": "Hidden for temporary review"},
            content_type="application/json",
        )
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()["review"]["status"], "hidden")

    # ==========================================
    # MODULE 3: GENERAL SETTINGS TESTS
    # ==========================================
    def test_general_settings(self):
        # 1. Public settings check (no internal credentials exposed)
        resp = self.client.get("/api/public/settings/")
        self.assertEqual(resp.status_code, 200)
        pub = resp.json()["settings"]
        self.assertEqual(pub["institute_name"], "LearnIsphere")
        self.assertNotIn("gst_number", pub)
        self.assertNotIn("sender_email", pub)

        # 2. Admin settings check
        self.client.force_login(self.admin)
        resp = self.client.get("/api/admin/settings/")
        self.assertEqual(resp.status_code, 200)
        self.assertIn("gst_number", resp.json()["settings"])

        # 3. Patch profile section
        resp = self.client.patch(
            "/api/admin/settings/profile/",
            data={"institute_name": "LearnIsphere Global Academy", "contact_phone": "+91 99999 88888"},
            content_type="application/json",
        )
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()["settings"]["institute_name"], "LearnIsphere Global Academy")

        # 4. Patch branding & platform
        resp = self.client.patch(
            "/api/admin/settings/branding/",
            data={"primary_brand_color": "#00ffcc"},
            content_type="application/json",
        )
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()["settings"]["primary_brand_color"], "#00ffcc")

    # ==========================================
    # MODULE 4: ROLES & PERMISSIONS TESTS
    # ==========================================
    def test_roles_and_permissions(self):
        self.client.force_login(self.admin)

        # 1. Permissions registry
        resp = self.client.get("/api/admin/roles/permissions/")
        self.assertEqual(resp.status_code, 200)
        self.assertGreater(resp.json()["total_permissions"], 20)

        # 2. List seeded roles
        resp = self.client.get("/api/admin/roles/")
        self.assertEqual(resp.status_code, 200)
        self.assertGreaterEqual(resp.json()["count"], 10)

        # 3. Create Custom Role
        resp = self.client.post(
            "/api/admin/roles/",
            data={
                "name": "Audit Curriculum Specialist",
                "description": "Reviews curriculum and moderates feedback",
                "permissions": ["courses.view", "reviews.view", "reviews.moderate"],
            },
            content_type="application/json",
        )
        self.assertEqual(resp.status_code, 201)
        custom_role_id = resp.json()["role"]["id"]

        # 4. Assign role to user
        resp = self.client.post(
            f"/api/admin/users/{self.student2.id}/assign-role/",
            data={"role_id": custom_role_id},
            content_type="application/json",
        )
        self.assertEqual(resp.status_code, 200)

        # Verify dynamic permission check on user model
        self.student2.refresh_from_db()
        self.assertTrue(self.student2.has_permission("reviews.moderate"))
        self.assertFalse(self.student2.has_permission("payments.refund"))

        # 5. Cannot delete system role
        super_admin_role = CustomRole.objects.get(slug="super-admin")
        resp = self.client.delete(f"/api/admin/roles/{super_admin_role.id}/")
        self.assertEqual(resp.status_code, 400)
