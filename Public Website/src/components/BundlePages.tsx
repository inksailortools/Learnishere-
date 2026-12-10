import { FormEvent, useEffect, useState } from "react";
import { authApi, AuthApiError, type AuthUser } from "../lib/auth";
import {
  commerceApi,
  formatCoursePrice,
  loadRazorpay,
  type BundleCheckoutQuote,
  type CheckoutOrder,
  type PublicBundle,
} from "../lib/commerce";
import { Icon } from "./SiteIcon";
import { BundlesHero } from "./EditorialHeroes";

type Navigate = (to: string) => void;

export function HomeBundlesSection({ navigate }: { navigate: Navigate }) {
  const [bundles, setBundles] = useState<PublicBundle[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    commerceApi
      .listBundles({ sort: "featured" })
      .then((res) => {
        if (active) setBundles(res.results || []);
      })
      .catch(() => {
        if (active) setBundles([]);
      })
      .finally(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  if (!loaded || bundles.length === 0) {
    return null;
  }

  return (
    <section className="section">
      <div
        className="section-heading"
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "flex-end",
          justifyContent: "space-between",
          gap: "16px",
          marginBottom: "28px",
        }}
      >
        <div>
          <span className="eyebrow">Curated Learning Packages</span>
          <h2>Explore Learning Bundles</h2>
          <p>
            Learn more, save more. Explore carefully curated course collections designed to help you achieve your
            learning goals.
          </p>
        </div>
        {bundles.length > 3 && (
          <button className="text-link" onClick={() => navigate("/bundles")}>
            View All Bundles <Icon name="arrow" size={16} />
          </button>
        )}
      </div>

      <div className="course-grid">
        {bundles.slice(0, 6).map((b) => (
          <article className="course-card" key={b.id}>
            <div className="course-card-media" style={{ position: "relative" }}>
              {b.thumbnail_url ? (
                <img src={b.thumbnail_url} alt={b.name} />
              ) : (
                <div
                  style={{
                    height: "190px",
                    display: "grid",
                    placeItems: "center",
                    background: "linear-gradient(135deg, #eef2ff, #e0f2fe)",
                    color: "#4338ca",
                    fontWeight: 700,
                  }}
                >
                  {b.courses_count} {b.courses_count === 1 ? "Course" : "Courses"}
                </div>
              )}
              {(b.badge_label || b.featured) && (
                <span
                  className="eyebrow"
                  style={{
                    position: "absolute",
                    top: 12,
                    left: 12,
                    background: "#111827",
                    color: "#fff",
                    padding: "4px 10px",
                    borderRadius: 999,
                  }}
                >
                  {b.badge_label || "Featured"}
                </span>
              )}
            </div>
            <div className="course-card-body">
              <span className="eyebrow">
                {b.courses_count} {b.courses_count === 1 ? "Course" : "Courses"} Included
              </span>
              <h3>{b.name}</h3>
              <p>{b.short_description || b.full_description}</p>
              <div className="course-pricing" style={{ marginTop: 12 }}>
                <strong>{formatCoursePrice(b.selling_price, b.currency)}</strong>
                {Number(b.original_total) > Number(b.selling_price || 0) && (
                  <span className="course-price-discount">
                    <s>{formatCoursePrice(b.original_total, b.currency)}</s>
                    {b.discount_percent > 0 && <small>Save {b.discount_percent}%</small>}
                  </span>
                )}
              </div>
              <div className="card-actions" style={{ marginTop: 14 }}>
                <button type="button" className="hm-btn-lime hm-btn-sm" onClick={() => navigate(`/bundle/${b.slug}`)}>
                  <span>View Bundle</span>
                  <Icon name="arrow" size={14} />
                </button>
              </div>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

export function BundlesCataloguePage({ navigate }: { navigate: Navigate }) {
  const [bundles, setBundles] = useState<PublicBundle[]>([]);
  const [heroBundles, setHeroBundles] = useState<PublicBundle[]>([]);
  const [heroLoaded, setHeroLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState("featured");

  useEffect(() => {
    document.title = "Course Bundles | LearnIsphere";
    let active = true;
    const isDefaultQuery = !q.trim() && sort === "featured";
    setLoading(true);
    commerceApi
      .listBundles({ q: q.trim() || undefined, sort })
      .then((res) => {
        if (!active) return;
        setBundles(res.results || []);
        if (isDefaultQuery) setHeroBundles(res.results || []);
      })
      .catch((e: unknown) => {
        if (active) setErr(e instanceof Error ? e.message : "Could not load bundles.");
      })
      .finally(() => {
        if (!active) return;
        setLoading(false);
        if (isDefaultQuery) setHeroLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [q, sort]);

  return (
    <main className="inner-page">
      <BundlesHero
        bundles={heroBundles}
        loaded={heroLoaded}
        navigate={navigate}
        listId="bundle-catalogue"
        pathsId="how-learning-paths-work"
      />

      <section className="section" id="bundle-catalogue">
        <div className="filter-bar" style={{ display: "flex", flexWrap: "wrap", gap: "12px", marginBottom: "28px" }}>
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search course bundles..."
            aria-label="Search course bundles"
            style={{ flex: "1 1 260px", padding: "10px 14px", borderRadius: "10px", border: "1px solid var(--border, #d8dee9)" }}
          />
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value)}
            aria-label="Sort bundles"
            style={{ padding: "10px 14px", borderRadius: "10px", border: "1px solid var(--border, #d8dee9)" }}
          >
            <option value="featured">Sort: Featured</option>
            <option value="discount">Sort: Highest Savings</option>
            <option value="price_asc">Sort: Price Low to High</option>
            <option value="price_desc">Sort: Price High to Low</option>
          </select>
        </div>

        {loading ? (
          <p>Loading course bundles...</p>
        ) : err ? (
          <div className="empty-state" role="alert">
            <h3>Bundles unavailable</h3>
            <p>{err}</p>
          </div>
        ) : bundles.length === 0 ? (
          <div className="empty-state">
            <h3>No matching bundles found</h3>
            <p>Check back soon or browse our individual courses.</p>
            <button type="button" className="ed-btn-primary" onClick={() => navigate("/courses")}>
              <span>Browse Courses</span>
              <span className="ed-btn-primary__icon" aria-hidden="true">
                <Icon name="arrow" size={16} />
              </span>
            </button>
          </div>
        ) : (
          <div className="course-grid">
            {bundles.map((b) => (
              <article className="course-card" key={b.id}>
                <div className="course-card-media" style={{ position: "relative" }}>
                  {b.thumbnail_url ? (
                    <img src={b.thumbnail_url} alt={b.name} />
                  ) : (
                    <div
                      style={{
                        height: "190px",
                        display: "grid",
                        placeItems: "center",
                        background: "linear-gradient(135deg, #eef2ff, #e0f2fe)",
                        color: "#4338ca",
                        fontWeight: 700,
                      }}
                    >
                      {b.courses_count} Courses
                    </div>
                  )}
                  {b.badge_label && (
                    <span className="eyebrow" style={{ position: "absolute", top: 12, left: 12, background: "#111827", color: "#fff", padding: "4px 10px", borderRadius: 999 }}>
                      {b.badge_label}
                    </span>
                  )}
                </div>
                <div className="course-card-body">
                  <span className="eyebrow">
                    {b.courses_count} {b.courses_count === 1 ? "Course" : "Courses"} Included
                  </span>
                  <h3>{b.name}</h3>
                  <p>{b.short_description || b.full_description}</p>
                  <div className="course-pricing" style={{ marginTop: 12 }}>
                    <strong>{formatCoursePrice(b.selling_price, b.currency)}</strong>
                    {Number(b.original_total) > Number(b.selling_price || 0) && (
                      <span className="course-price-discount">
                        <s>{formatCoursePrice(b.original_total, b.currency)}</s>
                        {b.discount_percent > 0 && <small>Save {b.discount_percent}%</small>}
                      </span>
                    )}
                  </div>
                  <div className="card-actions" style={{ marginTop: 14, display: "flex", gap: 10 }}>
                    <button type="button" className="hm-btn-lime hm-btn-sm" onClick={() => navigate(`/bundle/${b.slug}`)}>
                      <span>View Bundle</span>
                      <Icon name="arrow" size={14} />
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}

export function BundleDetailPage({
  slug,
  navigate,
}: {
  slug: string;
  navigate: Navigate;
}) {
  const [bundle, setBundle] = useState<PublicBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");

  useEffect(() => {
    let active = true;
    setLoading(true);
    setErr("");
    commerceApi
      .getBundle(slug)
      .then((res) => {
        if (!active) return;
        const b = res.bundle;
        setBundle(b);

        // Apply SEO & Open Graph tags
        document.title = b.seo_title || `${b.name} | LearnIsphere`;
        const setMeta = (attr: "name" | "property", key: string, val: string) => {
          if (!val) return;
          let el = document.head.querySelector(`meta[${attr}="${key}"]`);
          if (!el) {
            el = document.createElement("meta");
            el.setAttribute(attr, key);
            document.head.appendChild(el);
          }
          el.setAttribute("content", val);
        };
        setMeta("name", "description", b.seo_description || b.short_description);
        setMeta("name", "keywords", b.seo_focus_keyword);
        setMeta("property", "og:title", b.og_title || b.seo_title || b.name);
        setMeta("property", "og:description", b.og_description || b.seo_description || b.short_description);
        setMeta("property", "og:image", b.og_image_url || b.banner_image_url || b.thumbnail_url);

        if (b.canonical_url) {
          let link = document.head.querySelector('link[rel="canonical"]');
          if (!link) {
            link = document.createElement("link");
            link.setAttribute("rel", "canonical");
            document.head.appendChild(link);
          }
          link.setAttribute("href", b.canonical_url);
        }
      })
      .catch((e: unknown) => {
        if (active) setErr(e instanceof Error ? e.message : "Bundle could not be loaded.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [slug]);

  if (loading) {
    return (
      <main className="inner-page">
        <section className="section checkout-message">
          <p>Loading course bundle...</p>
        </section>
      </main>
    );
  }

  if (err || !bundle) {
    return (
      <main className="inner-page">
        <section className="section empty-state" role="alert">
          <h2>Bundle unavailable</h2>
          <p>{err || "This bundle could not be found."}</p>
          <button className="button secondary" onClick={() => navigate("/bundles")}>
            All Bundles
          </button>
        </section>
      </main>
    );
  }

  return (
    <main className="inner-page">
      <section className="course-hero">
        <div className="course-hero-copy">
          <button className="breadcrumb" onClick={() => navigate("/bundles")}>
            Course Bundles <span>/</span> {bundle.name}
          </button>
          {bundle.badge_label && <span className="eyebrow">{bundle.badge_label}</span>}
          <h1>{bundle.name}</h1>
          <p>{bundle.full_description || bundle.short_description}</p>
          <div className="course-hero-meta">
            <span>
              <Icon name="globe" />
              {bundle.courses_count} {bundle.courses_count === 1 ? "Course" : "Courses"} Included
            </span>
            {bundle.discount_percent > 0 && (
              <span>
                <Icon name="check" />
                Save {formatCoursePrice(bundle.discount_amount, bundle.currency)} ({bundle.discount_percent}% OFF)
              </span>
            )}
          </div>

          <div className="course-hero-price">
            <div className="course-pricing">
              <strong>{formatCoursePrice(bundle.selling_price, bundle.currency)}</strong>
              {Number(bundle.original_total) > Number(bundle.selling_price || 0) && (
                <span className="course-price-discount">
                  <s>{formatCoursePrice(bundle.original_total, bundle.currency)}</s>
                  <small>Save {bundle.discount_percent}%</small>
                </span>
              )}
            </div>
          </div>

          <div className="hero-actions">
            <button className="button" onClick={() => navigate(`/bundle/${bundle.slug}/checkout`)}>
              Buy Bundle <Icon name="arrow" />
            </button>
            <button className="button secondary" onClick={() => navigate("/bundles")}>
              Explore All Bundles
            </button>
          </div>
        </div>

        {(bundle.banner_image_url || bundle.thumbnail_url) && (
          <div className="course-hero-media">
            <img src={bundle.banner_image_url || bundle.thumbnail_url} alt={bundle.name} />
          </div>
        )}
      </section>

      <section className="section">
        <div style={{ marginBottom: 24 }}>
          <span className="eyebrow">Structured Learning Path</span>
          <h2>Included Courses ({bundle.courses_count})</h2>
          <p>Enrol once to unlock immediate access to every course listed below.</p>
        </div>

        <div className="course-grid">
          {bundle.courses.map((c, idx) => (
            <article className="course-card" key={c.id}>
              {c.cover_image_url && (
                <div className="course-card-media">
                  <img src={c.cover_image_url} alt={c.title} />
                </div>
              )}
              <div className="course-card-body">
                <span className="eyebrow">
                  Step {idx + 1} · {c.category}
                </span>
                <h3>{c.title}</h3>
                <p>{c.description}</p>
                <div style={{ marginTop: 10, fontSize: "0.875rem", opacity: 0.8 }}>
                  {c.instructor_name && <span>Instructor: {c.instructor_name} · </span>}
                  {c.individual_price && (
                    <span>Individual value: {formatCoursePrice(c.individual_price, c.currency)}</span>
                  )}
                </div>
                <div className="card-actions" style={{ marginTop: 14 }}>
                  <button className="button secondary" onClick={() => navigate(`/course/${c.slug}`)}>
                    Course Details
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      </section>
    </main>
  );
}

export function BundleCheckoutPage({
  slug,
  navigate,
}: {
  slug: string;
  navigate: Navigate;
}) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [quote, setQuote] = useState<BundleCheckoutQuote | null>(null);
  const [couponInput, setCouponInput] = useState("");
  const [couponCode, setCouponCode] = useState("");
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [paidOrder, setPaidOrder] = useState<CheckoutOrder | null>(null);
  const [orderNotice, setOrderNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    authApi
      .me()
      .then((res) => {
        if (active) setUser(res);
      })
      .catch((reason: unknown) => {
        if (!active) return;
        if (reason instanceof AuthApiError && reason.status === 401) setUser(null);
        else setError(reason instanceof Error ? reason.message : "Could not check account.");
      })
      .finally(() => {
        if (active) setAuthChecked(true);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!authChecked || !user || paidOrder) return;
    let active = true;
    setError("");
    commerceApi
      .bundleCheckoutQuote(slug, couponCode)
      .then((res) => {
        if (active) setQuote(res);
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : "Could not calculate bundle quote.");
      });
    return () => {
      active = false;
    };
  }, [authChecked, user, slug, couponCode, paidOrder]);

  const signIn = (mode: "login" | "register") => {
    window.sessionStorage.setItem("learnisphere-post-auth-route", `/bundle/${slug}/checkout`);
    navigate(`/${mode}`);
  };

  const applyCoupon = (e: FormEvent) => {
    e.preventDefault();
    setCouponCode(couponInput.trim().toUpperCase());
  };

  const removeCoupon = () => {
    setCouponCode("");
    setCouponInput("");
  };

  const payBundle = async () => {
    if (!termsAccepted) {
      setError("Please accept the purchase terms before continuing.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const idempotencyKey = window.crypto.randomUUID();
      const result = await commerceApi.bundleCheckout(slug, couponCode, idempotencyKey);
      if (result.test_mode || result.order.is_test_purchase) {
        setPaidOrder(result.order);
        setOrderNotice(result.detail || "Congratulations! Your bundle courses have been enrolled.");
        setBusy(false);
        return;
      }
      if (!result.gateway) throw new Error("Payment gateway initialization failed.");
      await loadRazorpay();
      if (!window.Razorpay) throw new Error("Razorpay checkout is unavailable.");
      const rzp = new window.Razorpay({
        key: result.gateway.key_id,
        order_id: result.gateway.order_id,
        amount: result.gateway.amount,
        currency: result.gateway.currency,
        name: "LearnIsphere",
        description: quote?.bundle.name || "Course Bundle",
        prefill: { name: user?.full_name, email: user?.email },
        handler: async (resp) => {
          try {
            const verified = await commerceApi.verifyPayment(
              result.order.id,
              resp.razorpay_payment_id,
              resp.razorpay_signature,
            );
            setPaidOrder(verified.order);
            setOrderNotice(verified.detail);
          } catch (vErr: unknown) {
            setError(vErr instanceof Error ? vErr.message : "Payment verification failed.");
          } finally {
            setBusy(false);
          }
        },
        modal: {
          ondismiss: () => {
            setBusy(false);
          },
        },
      });
      rzp.on("payment.failed", (resp) => {
        setError(resp.error?.description || "Payment failed. Please try again.");
        setBusy(false);
      });
      rzp.open();
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : "Bundle checkout failed.");
      setBusy(false);
    }
  };

  if (paidOrder) {
    return (
      <main className="inner-page">
        <section className="section checkout-confirmation">
          <div className="confirmation-card">
            <div className="confirmation-badge-row">
              <span className="confirmation-status-pill">
                <Icon name="check" size={15} /> Bundle Enrolment Confirmed
              </span>
              {paidOrder.is_test_purchase && (
                <span className="test-mode-pill">TEST MODE – No real payment required</span>
              )}
            </div>
            <h1>Welcome to {quote?.bundle.name || "your Course Bundle"}!</h1>
            <p className="confirmation-subtitle">{orderNotice}</p>

            <div className="confirmation-courses">
              {(paidOrder.items || []).map((item) => (
                <article className="confirmation-course-item" key={item.course_id}>
                  {item.image && <img src={item.image} alt={item.title} />}
                  <div className="confirmation-course-copy">
                    <span className="eyebrow">Unlocked Course</span>
                    <h2>{item.title}</h2>
                  </div>
                </article>
              ))}
            </div>

            <div className="confirmation-actions">
              <button
                className="button"
                onClick={() => window.location.assign("/dashboard/student?tab=my-courses")}
              >
                Start Learning <Icon name="arrow" />
              </button>
              <button className="button secondary" onClick={() => navigate("/bundles")}>
                Back to Bundles
              </button>
            </div>
          </div>
        </section>
      </main>
    );
  }

  if (!authChecked) {
    return (
      <main className="inner-page">
        <section className="section checkout-message">
          <p>Checking your account…</p>
        </section>
      </main>
    );
  }

  if (!user) {
    return (
      <main className="inner-page">
        <section className="page-hero">
          <span className="eyebrow">Secure Bundle Checkout</span>
          <h1>Sign in to purchase this bundle.</h1>
          <p>Create or sign in to your student account so we can unlock all included courses immediately after payment.</p>
        </section>
        <section className="section checkout-message">
          <div className="hero-actions">
            <button className="button" onClick={() => signIn("login")}>
              Sign in to Checkout
            </button>
            <button className="button secondary" onClick={() => signIn("register")}>
              Create Student Account
            </button>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="inner-page">
      <section className="page-hero checkout-hero">
        <span className="eyebrow">LearnIsphere Bundle Checkout</span>
        <h1>{quote?.bundle.name || "Complete your bundle enrolment"}</h1>
        {quote?.test_mode && (
          <div className="checkout-test-banner" role="status">
            <span className="test-dot" aria-hidden="true" />
            <div>
              <strong>Payment Test Mode Enabled</strong>
              <p>Orders confirm immediately without collecting real payment.</p>
            </div>
          </div>
        )}
      </section>

      <section className="section">
        {error && (
          <div className="empty-state" role="alert" style={{ marginBottom: 20 }}>
            <p>{error}</p>
          </div>
        )}

        {quote && (
          <div style={{ display: "grid", gap: 24, gridTemplateColumns: "repeat(auto-fit, minmax(290px, 1fr))" }}>
            <div>
              <h3>Included Courses ({quote.items.length})</h3>
              <ul style={{ listStyle: "none", padding: 0, display: "grid", gap: 10 }}>
                {quote.items.map((item) => (
                  <li
                    key={item.course_id}
                    style={{
                      padding: 12,
                      borderRadius: 10,
                      border: "1px solid var(--border, #e2e8f0)",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                    }}
                  >
                    <div>
                      <strong>{item.title}</strong>
                      {item.already_owned && (
                        <div style={{ fontSize: 12, color: "#059669" }}>Already owned · progress preserved</div>
                      )}
                    </div>
                    <span>{formatCoursePrice(item.individual_price, item.currency)}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div style={{ padding: 20, borderRadius: 14, border: "1px solid var(--border, #e2e8f0)" }}>
              <h3>Order Summary</h3>
              <form onSubmit={applyCoupon} style={{ display: "flex", gap: 8, margin: "12px 0" }}>
                <input
                  type="text"
                  value={couponInput}
                  onChange={(e) => setCouponInput(e.target.value)}
                  placeholder="Coupon code"
                  style={{ flex: 1, padding: "8px 12px", borderRadius: 8, border: "1px solid #cbd5e1" }}
                />
                {couponCode ? (
                  <button className="button secondary" type="button" onClick={removeCoupon}>
                    Remove
                  </button>
                ) : (
                  <button className="button secondary" type="submit">
                    Apply
                  </button>
                )}
              </form>

              <dl style={{ display: "grid", gap: 8, margin: "16px 0" }}>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <dt>Individual Value</dt>
                  <dd><s>{formatCoursePrice(quote.bundle.original_total, quote.currency)}</s></dd>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <dt>Bundle Price</dt>
                  <dd>{formatCoursePrice(quote.subtotal, quote.currency)}</dd>
                </div>
                {Number(quote.discount_amount) > 0 && (
                  <div style={{ display: "flex", justifyContent: "space-between", color: "#059669" }}>
                    <dt>Coupon Discount ({quote.coupon_code})</dt>
                    <dd>-{formatCoursePrice(quote.discount_amount, quote.currency)}</dd>
                  </div>
                )}
                {Number(quote.tax_amount) > 0 && (
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <dt>Tax ({quote.tax_rate}%)</dt>
                    <dd>{formatCoursePrice(quote.tax_amount, quote.currency)}</dd>
                  </div>
                )}
                <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 700, fontSize: "1.1rem", borderTop: "1px solid #e2e8f0", paddingTop: 10 }}>
                  <dt>Total Payable</dt>
                  <dd>{formatCoursePrice(quote.total_amount, quote.currency)}</dd>
                </div>
              </dl>

              <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, marginBottom: 14 }}>
                <input
                  type="checkbox"
                  checked={termsAccepted}
                  onChange={(e) => setTermsAccepted(e.target.checked)}
                />
                <span>I accept the LearnIsphere enrolment and refund terms.</span>
              </label>

              <button className="button" disabled={busy} onClick={payBundle} style={{ width: "100%" }}>
                {busy ? "Processing..." : `Pay ${formatCoursePrice(quote.total_amount, quote.currency)}`}
              </button>
            </div>
          </div>
        )}
      </section>
    </main>
  );
}
