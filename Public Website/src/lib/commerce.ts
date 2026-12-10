export type CourseLesson = {
  id: number;
  title: string;
  description: string;
  type: "video" | "reading" | "resource" | "quiz" | "assignment";
  duration: string;
  is_preview: boolean;
  preview_available: boolean;
  preview_content: string;
};

export type CourseModule = {
  id: number;
  title: string;
  description: string;
  lessons: CourseLesson[];
};

export type CommerceCourse = {
  id: number;
  slug: string;
  title: string;
  category: string;
  qualification: string;
  type: string;
  description: string;
  overview: string;
  image: string;
  duration: string;
  level: string;
  difficulty: string;
  featured: boolean;
  price: string | null;
  selling_price: string | null;
  list_price: string | null;
  currency: string;
  discount_amount: string;
  discount_percent: number;
  price_available: boolean;
  available: boolean;
  purchase_eligible: boolean;
  purchasable: boolean;
  outcomes: string[];
  learning_outcomes: string[];
  skills: string[];
  benefits: string[];
  prerequisites: string;
  certificate_information: string;
  instructor: { name: string; bio: string; image: string };
  modules?: CourseModule[];
};

export type CheckoutQuote = {
  currency: string;
  items: {
    course_id: number;
    slug?: string;
    title: string;
    image?: string;
    duration?: string;
    qualification?: string;
    instructor_name?: string;
    unit_price: string;
    list_price?: string | null;
    currency: string;
  }[];
  subtotal: string;
  discount_amount: string;
  tax_rate: string;
  tax_amount: string;
  total_amount: string;
  coupon_code: string;
  test_mode?: boolean;
};

type ApiErrorBody = { detail?: string };

export class CommerceApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "CommerceApiError";
  }
}

async function csrfToken() {
  const response = await fetch("/api/auth/csrf/", { credentials: "same-origin" });
  if (!response.ok) throw new CommerceApiError("Unable to start a secure session.", response.status);
  const body = (await response.json()) as { csrfToken?: string };
  if (!body.csrfToken) throw new CommerceApiError("Unable to start a secure session.", response.status);
  return body.csrfToken;
}

async function request<T>(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  if (init.body) {
    headers.set("Content-Type", "application/json");
    headers.set("X-CSRFToken", await csrfToken());
  }
  const response = await fetch(`/api/${path}`, {
    ...init,
    headers,
    credentials: "same-origin",
  });
  const body = (await response.json().catch(() => ({}))) as T & ApiErrorBody;
  if (!response.ok) {
    throw new CommerceApiError(body.detail || "The request could not be completed.", response.status);
  }
  return body;
}

export type CheckoutOrder = {
  id: string;
  status: string;
  is_test_purchase?: boolean;
  payment_mode?: "TEST" | "LIVE";
  enrollment_status?: string;
  currency: string;
  subtotal: string;
  discount_amount: string;
  tax_amount: string;
  total_amount: string;
  created_at?: string;
  paid_at?: string | null;
  items?: {
    course_id: number;
    slug: string;
    title: string;
    image: string;
    unit_price: string;
    list_price: string | null;
    currency: string;
    enrolled?: boolean;
  }[];
};

export const commerceApi = {
  listCourses: async () => {
    const body = await request<{ results: CommerceCourse[] }>("courses/");
    return body.results;
  },
  getCourse: async (slug: string) => {
    const body = await request<{ course: CommerceCourse }>(`courses/${encodeURIComponent(slug)}/`);
    return body.course;
  },
  quote: (courseIds: number[], couponCode: string) =>
    request<CheckoutQuote>("checkout/quote/", {
      method: "POST",
      body: JSON.stringify({ course_ids: courseIds, coupon_code: couponCode }),
    }),
  checkout: (courseIds: number[], couponCode: string, idempotencyKey: string) =>
    request<{
      test_mode?: boolean;
      detail?: string;
      order: CheckoutOrder;
      gateway?: { key_id: string; order_id: string; amount: number; currency: string };
    }>("checkout/", {
      method: "POST",
      headers: { "Idempotency-Key": idempotencyKey },
      body: JSON.stringify({
        course_ids: courseIds,
        coupon_code: couponCode,
        terms_accepted: true,
      }),
    }),
  verifyPayment: (orderId: string, paymentId: string, signature: string) =>
    request<{ order: CheckoutOrder; detail: string }>("payments/verify/", {
      method: "POST",
      body: JSON.stringify({ order_id: orderId, payment_id: paymentId, signature }),
    }),
  cancelOrder: (orderId: string) =>
    request<{ detail: string }>(`orders/${encodeURIComponent(orderId)}/cancel/`, {
      method: "POST",
      body: JSON.stringify({}),
    }),
  previewLesson: (slug: string, lessonId: number) =>
    request<{
      lesson: { title: string; description: string; content: string; resource_url: string };
    }>(`courses/${encodeURIComponent(slug)}/lessons/${lessonId}/preview/`),
  listBundles: (params?: { q?: string; sort?: string; badge?: string }) => {
    const qs = new URLSearchParams();
    if (params?.q) qs.set("q", params.q);
    if (params?.sort) qs.set("sort", params.sort);
    if (params?.badge) qs.set("badge", params.badge);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<{ results: PublicBundle[] }>(`bundles/${suffix}`, { cache: "no-store" });
  },
  getBundle: (slug: string) =>
    request<{ bundle: PublicBundle }>(`bundles/${encodeURIComponent(slug)}/`, { cache: "no-store" }),
  bundleCheckoutQuote: (slug: string, couponCode: string) =>
    request<BundleCheckoutQuote>(`bundles/${encodeURIComponent(slug)}/checkout-quote/`, {
      method: "POST",
      body: JSON.stringify({ coupon_code: couponCode }),
    }),
  bundleCheckout: (slug: string, couponCode: string, idempotencyKey: string) =>
    request<{
      test_mode?: boolean;
      detail?: string;
      order: CheckoutOrder;
      gateway?: { key_id: string; order_id: string; amount: number; currency: string };
    }>(`bundles/${encodeURIComponent(slug)}/checkout/`, {
      method: "POST",
      headers: { "Idempotency-Key": idempotencyKey },
      body: JSON.stringify({ coupon_code: couponCode, terms_accepted: true }),
    }),
  getCourseReviews: (slug: string) =>
    request<{
      course: { id: number; title: string; slug: string };
      statistics: {
        average_rating: number;
        total_reviews: number;
        rating_distribution: Record<string, number>;
      };
      results: Array<{
        id: number;
        rating: number;
        title: string;
        content: string;
        status: string;
        is_verified_enrollment: boolean;
        student_name: string;
        created_at: string;
      }>;
    }>(`courses/${encodeURIComponent(slug)}/reviews/`, { cache: "no-store" }),
  getStudentReviewStatus: (slug: string) =>
    request<{
      is_authenticated: boolean;
      is_enrolled: boolean;
      my_review: {
        id: number;
        rating: number;
        title: string;
        content: string;
        created_at: string;
      } | null;
    }>(`courses/${encodeURIComponent(slug)}/reviews/my/`, { cache: "no-store" }),
  submitCourseReview: (slug: string, payload: { rating: number; title: string; content: string }) =>
    request<{ message: string; review: unknown }>(`courses/${encodeURIComponent(slug)}/reviews/submit/`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  reportCourseReview: (reviewId: number, reason: string, description?: string) =>
    request<{ message: string }>(`reviews/${reviewId}/report/`, {
      method: "POST",
      body: JSON.stringify({ reason, description }),
    }),
  getPublicSettings: () =>
    request<{
      settings: {
        institute_name: string;
        website_name: string;
        logo_url: string;
        favicon_url: string;
        primary_email: string;
        support_email: string;
        contact_phone: string;
        address: string;
        city: string;
        state: string;
        country: string;
        default_currency: string;
        currency_symbol: string;
        facebook_url: string;
        instagram_url: string;
        linkedin_url: string;
        youtube_url: string;
        twitter_x_url: string;
        whatsapp_number: string;
        github_url: string;
        footer_text: string;
        copyright_text: string;
        default_seo_title: string;
        default_seo_description: string;
        maintenance_mode: boolean;
        maintenance_message: string;
        course_reviews_enabled: boolean;
      };
    }>("public/settings/", { cache: "no-store" }),

  getWebsiteConfig: () =>
    request<{
      website_name: string;
      institute_name: string;
      website_description: string;
      logo_url: string;
      favicon_url: string;
      footer_text: string;
      copyright_text: string;
      footer_columns: { title: string; links: { label: string; url: string }[] }[];
      footer_newsletter_enabled: boolean;
      footer_newsletter_title: string;
      footer_newsletter_copy: string;
      legal_links: { label: string; url: string }[];
      default_seo_title: string;
      default_seo_description: string;
      canonical_domain: string;
      ga4_measurement_id: string;
      gtm_container_id: string;
      meta_pixel_id: string;
      maintenance_mode: boolean;
      maintenance_message: string;
      social: Record<string, string>;
      contact: Record<string, string>;
    }>("public/website/config/", { cache: "no-store" }),

  getWebsiteHomepage: (preview = false) =>
    request<{
      id: string;
      title: string;
      preview: boolean;
      sections: {
        id: string;
        type: string;
        title: string;
        enabled: boolean;
        visibility: { desktop: boolean; tablet: boolean; mobile: boolean };
        design: Record<string, string>;
        content: Record<string, any>;
      }[];
      seo: Record<string, string>;
      featured_articles: PublicBlogPost[];
    }>(`public/website/homepage/${preview ? "?preview=1" : ""}`, { cache: "no-store" }),

  getWebsiteMenus: () =>
    request<{
      menus: Record<string, { id: string; label: string; url: string; new_tab: boolean; visible: boolean }[]>;
    }>("public/website/menus/", { cache: "no-store" }),

  getWebsiteAnnouncements: () =>
    request<{
      announcements: {
        id: number;
        text: string;
        cta_label: string;
        cta_url: string;
        display_type: string;
        bg_color: string;
        text_color: string;
        is_dismissible: boolean;
      }[];
    }>("public/website/announcements/", { cache: "no-store" }),

  listBlogPosts: (params?: { q?: string; category?: string; tag?: string; page?: number }) => {
    const query = new URLSearchParams();
    if (params?.q) query.set("q", params.q);
    if (params?.category) query.set("category", params.category);
    if (params?.tag) query.set("tag", params.tag);
    if (params?.page) query.set("page", String(params.page));
    const qs = query.toString();
    return request<{
      featured: PublicBlogPost | null;
      results: PublicBlogPost[];
      total: number;
      page: number;
      pages: number;
    }>(`blog/${qs ? `?${qs}` : ""}`, { cache: "no-store" });
  },

  listBlogCategories: () =>
    request<{
      results: { id: number; name: string; slug: string; description: string; article_count: number }[];
    }>("blog/categories/", { cache: "no-store" }),

  getBlogPost: (slug: string, preview = false) =>
    request<{
      article: PublicBlogPost;
      related: PublicBlogPost[];
      preview: boolean;
    }>(`blog/${encodeURIComponent(slug)}/${preview ? "?preview=1" : ""}`, { cache: "no-store" }),

  trackBlogEvent: (payload: {
    event_type: string;
    slug?: string;
    category_slug?: string;
    search_query?: string;
    engagement_seconds?: number;
  }) => {
    void fetch("/api/blog/analytics/track/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => {});
  },
};

export type PublicBlogBlock = {
  id: string;
  type: "heading" | "paragraph" | "list" | "quote" | "image" | "table" | "code" | "divider" | "video" | "callout";
  level?: number;
  text?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  link_url?: string;
  link_label?: string;
  style?: "ordered" | "unordered";
  items?: string[];
  citation?: string;
  url?: string;
  alt?: string;
  caption?: string;
  headers?: string[];
  rows?: string[][];
  language?: string;
  code?: string;
  tone?: "info" | "tip" | "warning";
  title?: string;
};

export type PublicBlogPost = {
  id: string;
  title: string;
  slug: string;
  excerpt: string;
  content_json?: PublicBlogBlock[];
  cover_image_url: string;
  thumbnail_url?: string;
  category: { id: number; name: string; slug: string } | null;
  tags?: { id: number; name: string; slug: string }[];
  author: { id: number | null; name: string; bio?: string; avatar_url?: string };
  reading_time_minutes: number;
  published_at: string | null;
  seo_title?: string;
  seo_description?: string;
  canonical_url?: string;
  og_title?: string;
  og_description?: string;
  og_image_url?: string;
};

export type PublicBundleCourse = {
  id: number;
  slug: string;
  title: string;
  category: string;
  instructor_name: string;
  cover_image_url: string;
  description: string;
  duration: string;
  difficulty: string;
  qualification: string;
  individual_price: string | null;
  currency: string;
};

export type PublicBundle = {
  id: number;
  name: string;
  slug: string;
  previous_slugs: string[];
  short_description: string;
  full_description: string;
  thumbnail_url: string;
  banner_image_url: string;
  badge_label: string;
  featured: boolean;
  original_total: string;
  bundle_price: string | null;
  promotional_price: string | null;
  selling_price: string | null;
  offer_active: boolean;
  discount_amount: string;
  discount_percent: number;
  currency: string;
  courses_count: number;
  courses: PublicBundleCourse[];
  seo_title: string;
  seo_description: string;
  seo_focus_keyword: string;
  canonical_url: string;
  og_title: string;
  og_description: string;
  og_image_url: string;
};

export type BundleCheckoutQuote = {
  currency: string;
  test_mode?: boolean;
  bundle: {
    id: number;
    slug: string;
    name: string;
    thumbnail_url: string;
    original_total: string;
    selling_price: string;
    discount_percent: number;
  };
  already_owned_count: number;
  items: {
    course_id: number;
    slug: string;
    title: string;
    image: string;
    instructor_name: string;
    individual_price: string | null;
    already_owned: boolean;
    currency: string;
  }[];
  subtotal: string;
  discount_amount: string;
  tax_rate: string;
  tax_amount: string;
  total_amount: string;
  coupon_code: string;
};

export function formatCoursePrice(amount: string | null, currency: string) {
  if (amount === null) return "Price currently unavailable";
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  }).format(Number(amount));
}

export function readCart() {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem("learnisphere-cart") || "[]");
    if (Array.isArray(value) && value.every((slug) => typeof slug === "string")) return value as string[];
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
  }
  return [];
}

export async function loadRazorpay() {
  if (window.Razorpay) return;
  await new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Secure payment checkout could not be loaded."));
    document.body.appendChild(script);
  });
}

declare global {
  interface Window {
    Razorpay?: new (options: {
      key: string;
      order_id: string;
      amount: number;
      currency: string;
      name: string;
      description: string;
      prefill?: { name?: string; email?: string };
      handler: (response: {
        razorpay_order_id: string;
        razorpay_payment_id: string;
        razorpay_signature: string;
      }) => void;
      modal?: { ondismiss?: () => void };
    }) => { open: () => void; on: (event: string, callback: (response: { error?: { description?: string } }) => void) => void };
  }
}
