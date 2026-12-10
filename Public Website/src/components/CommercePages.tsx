import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { authApi, AuthApiError, type AuthUser } from "../lib/auth";
import {
  commerceApi,
  CommerceApiError,
  formatCoursePrice,
  loadRazorpay,
  type CheckoutOrder,
  type CheckoutQuote,
  type CommerceCourse,
} from "../lib/commerce";
import { getNumericPrice, getProgrammeImage } from "../lib/programmes";
import { CourseCard } from "./CourseCard";
import { Icon } from "./SiteIcon";

type Navigate = (to: string) => void;

function CoursePrice({ course }: { course: CommerceCourse }) {
  return (
    <div className="cd-price">
      {course.price_available ? (
        <>
          <strong>{formatCoursePrice(course.price, course.currency)}</strong>
          {course.list_price && course.price && Number(course.list_price) > Number(course.price) && (
            <span className="cd-price__discount">
              <s>{formatCoursePrice(course.list_price, course.currency)}</s>
              {course.discount_percent > 0 && <small>Save {course.discount_percent}%</small>}
            </span>
          )}
        </>
      ) : (
        <strong className="cd-price__unavailable">Price currently unavailable</strong>
      )}
    </div>
  );
}

const COURSE_FAQS = [
  {
    q: "How is this course delivered?",
    a: "Once your enrolment and payment are verified, course modules and lessons unlock inside your LearnIsphere Student Dashboard so you can progress at your own pace.",
  },
  {
    q: "Can I preview a lesson before enrolling?",
    a: "Where lessons are marked for preview in the curriculum above, you can open and review them directly before purchasing.",
  },
  {
    q: "What will I receive after completion?",
    a: "Certificate eligibility and completion requirements are configured per course. Completing the published requirements unlocks your verifiable LearnIsphere completion record.",
  },
  {
    q: "How can I get guidance before enrolling?",
    a: "You can reach out to our team via the Contact page if you have questions about prerequisites, curriculum scope, or team training.",
  },
];

function scrollToSection(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  const top = el.getBoundingClientRect().top + window.scrollY - 128;
  window.scrollTo({ top, behavior: "smooth" });
}

export function CourseDetailPage({
  course,
  allCourses = [],
  navigate,
  addToCart,
  buyNow,
}: {
  course: CommerceCourse;
  allCourses?: CommerceCourse[];
  navigate: Navigate;
  addToCart: (course: CommerceCourse) => void;
  buyNow: (course: CommerceCourse) => void;
}) {
  const [detailCourse, setDetailCourse] = useState<CommerceCourse | null>(null);
  const [detailError, setDetailError] = useState("");
  const [previewLesson, setPreviewLesson] = useState<number | null>(null);
  const [preview, setPreview] = useState<{
    title: string;
    description: string;
    content: string;
    resource_url: string;
  } | null>(null);
  const [previewError, setPreviewError] = useState("");
  const [previewLoading, setPreviewLoading] = useState(false);
  const [openModules, setOpenModules] = useState<Record<number, boolean>>({});
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [activeAnchor, setActiveAnchor] = useState<string>("overview");
  const schemaRef = useRef<HTMLScriptElement | null>(null);

  const activeCourse = detailCourse?.slug === course.slug ? detailCourse : course;
  const heroImage = getProgrammeImage(activeCourse);
  const outcomes = activeCourse.learning_outcomes || activeCourse.outcomes || [];
  const totalLessons = useMemo(
    () =>
      (activeCourse.modules || []).reduce(
        (sum, m) => sum + (m.lessons?.length || 0),
        0,
      ),
    [activeCourse.modules],
  );

  const relatedCourses = useMemo(() => {
    const others = allCourses.filter((c) => c.slug !== activeCourse.slug);
    const sameCat = others.filter(
      (c) => c.category.toLowerCase() === activeCourse.category.toLowerCase(),
    );
    const sameLevel = others.filter(
      (c) =>
        c.category.toLowerCase() !== activeCourse.category.toLowerCase() &&
        (c.level || c.difficulty) === (activeCourse.level || activeCourse.difficulty),
    );
    return [...sameCat, ...sameLevel].slice(0, 3);
  }, [allCourses, activeCourse]);

  const navSections = useMemo(() => {
    const list: { id: string; label: string }[] = [{ id: "overview", label: "Overview" }];
    if (outcomes.length > 0) list.push({ id: "outcomes", label: "Outcomes" });
    list.push({ id: "curriculum", label: "Curriculum" });
    list.push({ id: "instructor", label: "Instructor" });
    list.push({ id: "credential", label: "Credential" });
    list.push({ id: "reviews", label: "Reviews" });
    return list;
  }, [outcomes.length]);

  useEffect(() => {
    let active = true;
    setDetailError("");
    commerceApi.getCourse(course.slug).then(
      (result) => {
        if (active) {
          setDetailCourse(result);
          if (result.modules?.[0]) {
            setOpenModules({ [result.modules[0].id]: true });
          }
        }
      },
      (reason: unknown) => {
        if (active)
          setDetailError(
            reason instanceof Error ? reason.message : "Course details could not be loaded.",
          );
      },
    );
    return () => {
      active = false;
    };
  }, [course.slug]);

  // Active section tracking for sticky course nav
  useEffect(() => {
    const els = navSections
      .map((s) => document.getElementById(s.id))
      .filter((el): el is HTMLElement => Boolean(el));
    if (els.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setActiveAnchor(entry.target.id);
        }
      },
      { rootMargin: "-25% 0px -60% 0px", threshold: 0 },
    );
    els.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [navSections]);

  // SEO + BreadcrumbList + Course JSON-LD
  useEffect(() => {
    const prevTitle = document.title;
    const title = `${activeCourse.title} | LearnIsphere`;
    const description =
      (activeCourse.overview || activeCourse.description || "").slice(0, 160) ||
      `Explore ${activeCourse.title} at LearnIsphere.`;
    const canonicalUrl = `${window.location.origin}/course/${activeCourse.slug}`;

    document.title = title;

    const setMeta = (attr: "name" | "property", key: string, val: string) => {
      let el = document.head.querySelector(`meta[${attr}="${key}"]`);
      if (!el) {
        el = document.createElement("meta");
        el.setAttribute(attr, key);
        document.head.appendChild(el);
      }
      el.setAttribute("content", val);
    };

    setMeta("name", "description", description);
    setMeta("property", "og:title", title);
    setMeta("property", "og:description", description);
    setMeta("property", "og:type", "website");
    setMeta("property", "og:url", canonicalUrl);

    let canonical = document.head.querySelector('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement("link");
      canonical.setAttribute("rel", "canonical");
      document.head.appendChild(canonical);
    }
    canonical.setAttribute("href", canonicalUrl);

    const numericPrice = getNumericPrice(activeCourse);
    const script = document.createElement("script");
    script.type = "application/ld+json";
    script.text = JSON.stringify({
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "BreadcrumbList",
          itemListElement: [
            { "@type": "ListItem", position: 1, name: "Home", item: window.location.origin },
            {
              "@type": "ListItem",
              position: 2,
              name: "Courses",
              item: `${window.location.origin}/courses`,
            },
            {
              "@type": "ListItem",
              position: 3,
              name: activeCourse.title,
              item: canonicalUrl,
            },
          ],
        },
        {
          "@type": "Course",
          name: activeCourse.title,
          description: activeCourse.description,
          provider: {
            "@type": "Organization",
            name: "LearnIsphere",
            sameAs: window.location.origin,
          },
          ...(numericPrice !== null
            ? {
                offers: {
                  "@type": "Offer",
                  price: numericPrice,
                  priceCurrency: activeCourse.currency || "INR",
                  availability: activeCourse.purchasable
                    ? "https://schema.org/InStock"
                    : "https://schema.org/OutOfStock",
                },
              }
            : {}),
        },
      ],
    });
    document.head.appendChild(script);
    schemaRef.current = script;

    return () => {
      document.title = prevTitle;
      if (schemaRef.current && schemaRef.current.parentNode) {
        schemaRef.current.parentNode.removeChild(schemaRef.current);
      }
    };
  }, [activeCourse]);

  const showPreview = async (lessonId: number) => {
    setPreviewLesson(lessonId);
    setPreview(null);
    setPreviewError("");
    setPreviewLoading(true);
    try {
      const response = await commerceApi.previewLesson(activeCourse.slug, lessonId);
      setPreview(response.lesson);
    } catch (reason) {
      setPreviewError(reason instanceof Error ? reason.message : "The preview could not be loaded.");
    } finally {
      setPreviewLoading(false);
    }
  };

  const expandAllModules = () => {
    const next: Record<number, boolean> = {};
    (activeCourse.modules || []).forEach((m) => {
      next[m.id] = true;
    });
    setOpenModules(next);
  };

  const collapseAllModules = () => setOpenModules({});

  if (detailError) {
    return (
      <main className="inner-page">
        <section className="section empty-state" role="alert">
          <h2>Course details are unavailable</h2>
          <p>{detailError}</p>
          <button className="cc-btn-secondary" onClick={() => window.location.reload()}>
            Try again
          </button>
        </section>
      </main>
    );
  }

  return (
    <main className="cd-page">
      {/* ─── Asymmetric Course Detail Hero ─── */}
      <section className="cd-hero" aria-labelledby="course-detail-title">
        <div className="cd-inner cd-hero__grid">
          <div className="cd-hero__copy">
            <nav className="cat-breadcrumb" aria-label="Breadcrumb">
              <button type="button" onClick={() => navigate("/courses")}>
                Courses
              </button>
              <span aria-hidden="true">/</span>
              <span className="cat-breadcrumb__current">{activeCourse.category}</span>
            </nav>

            <span className="ed-eyebrow" style={{ marginTop: 20 }}>
              {activeCourse.qualification || activeCourse.type}
            </span>

            <h1 id="course-detail-title" className="cd-hero__title">
              {activeCourse.title}
            </h1>

            <p className="cd-hero__lede">{activeCourse.description}</p>

            <dl className="cd-hero__facts">
              <div>
                <dt>Duration</dt>
                <dd>{activeCourse.duration || "Flexible schedule"}</dd>
              </div>
              <div>
                <dt>Level</dt>
                <dd>{activeCourse.difficulty || activeCourse.level || "All levels"}</dd>
              </div>
              <div>
                <dt>Format</dt>
                <dd>Online self-paced</dd>
              </div>
              <div>
                <dt>Instructor</dt>
                <dd>{activeCourse.instructor?.name || "LearnIsphere Faculty"}</dd>
              </div>
            </dl>

            <div className="cd-hero__links">
              <button
                type="button"
                className="ed-link-btn"
                onClick={() => scrollToSection("curriculum")}
              >
                Explore curriculum ({activeCourse.modules?.length || 0} modules){" "}
                <Icon name="arrow" size={14} />
              </button>
            </div>
          </div>

          <div className="cd-hero__card">
            <div className="cd-hero__media">
              <img src={heroImage} alt={activeCourse.title} loading="eager" decoding="async" />
              <span className="cc-card__type">{activeCourse.type}</span>
            </div>

            <div className="cd-hero__purchase">
              <div>
                <span className="cd-hero__fee-label">Published course fee</span>
                <CoursePrice course={activeCourse} />
              </div>

              <div className="cd-hero__btns">
                <button
                  type="button"
                  className="cc-btn-primary cc-btn-primary--lg"
                  disabled={!activeCourse.purchasable}
                  onClick={() => buyNow(activeCourse)}
                >
                  <span>Enrol Now</span>
                  <Icon name="arrow" size={15} />
                </button>
                <button
                  type="button"
                  className="cc-btn-secondary cc-btn-secondary--lg"
                  disabled={!activeCourse.purchasable}
                  onClick={() => addToCart(activeCourse)}
                >
                  Add to Cart
                </button>
              </div>

              {!activeCourse.purchasable && (
                <p className="cd-unpurchasable">
                  Enrolment opens once pricing is published by the academic team.
                </p>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* ─── Sticky Section Anchor Bar ─── */}
      <nav className="cd-section-nav" aria-label="Course sections">
        <div className="cd-inner cd-section-nav__inner">
          {navSections.map((sec) => (
            <button
              key={sec.id}
              type="button"
              onClick={() => scrollToSection(sec.id)}
              className={activeAnchor === sec.id ? "is-active" : ""}
              aria-current={activeAnchor === sec.id ? "true" : undefined}
            >
              {sec.label}
            </button>
          ))}
        </div>
      </nav>

      {/* ─── Main 2-Column Content + Sticky Enrolment Panel ─── */}
      <div className="cd-inner cd-body-grid">
        <div className="cd-main-col">
          {/* Overview */}
          <section id="overview" className="cd-section">
            <span className="ed-eyebrow">Course Overview</span>
            <h2 className="cd-h2">What this course covers</h2>
            <p className="cd-prose">
              {activeCourse.overview && activeCourse.overview !== activeCourse.description
                ? activeCourse.overview
                : `${activeCourse.title} provides structured modules, guided activities, and clear checkpoints designed to build practical capability in ${activeCourse.category}.`}
            </p>
          </section>

          {/* Learning Outcomes */}
          {outcomes.length > 0 && (
            <section id="outcomes" className="cd-section">
              <span className="ed-eyebrow">Learning Outcomes</span>
              <h2 className="cd-h2">What you will be able to do</h2>
              <ul className="cd-outcomes-list">
                {outcomes.map((outcome) => (
                  <li key={outcome}>
                    <span className="cd-outcomes-check" aria-hidden="true">
                      <Icon name="check" size={16} />
                    </span>
                    <span>{outcome}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Skills You Will Develop */}
          {!!activeCourse.skills?.length && (
            <section className="cd-section">
              <span className="ed-eyebrow">Capabilities</span>
              <h2 className="cd-h2">Skills you will develop</h2>
              <ul className="cd-skills-list">
                {activeCourse.skills.map((skill) => (
                  <li key={skill}>{skill}</li>
                ))}
              </ul>
            </section>
          )}

          {/* Who This Course Is For */}
          <section className="cd-section">
            <span className="ed-eyebrow">Suitability</span>
            <h2 className="cd-h2">Who this course is for</h2>
            <dl className="cd-suitability-grid">
              <div>
                <dt>Experience Level</dt>
                <dd>{activeCourse.difficulty || activeCourse.level || "All levels"}</dd>
              </div>
              <div>
                <dt>Time Commitment</dt>
                <dd>{activeCourse.duration || "Self-paced schedule"}</dd>
              </div>
              <div>
                <dt>Prerequisites</dt>
                <dd>
                  {activeCourse.prerequisites?.trim() ||
                    "No prior formal prerequisites specified for this course."}
                </dd>
              </div>
            </dl>
          </section>

          {/* Practical Learning Experience (only if benefits exist) */}
          {!!activeCourse.benefits?.length && (
            <section className="cd-section">
              <span className="ed-eyebrow">Practical Learning</span>
              <h2 className="cd-h2">How practice is built in</h2>
              <ul className="cd-outcomes-list">
                {activeCourse.benefits.map((b) => (
                  <li key={b}>
                    <span className="cd-outcomes-check" aria-hidden="true">
                      <Icon name="check" size={16} />
                    </span>
                    <span>{b}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Interactive Curriculum */}
          <section id="curriculum" className="cd-section">
            <div className="cd-curriculum-head">
              <div>
                <span className="ed-eyebrow">Course Curriculum</span>
                <h2 className="cd-h2">Modules &amp; lessons</h2>
                <p className="cd-curriculum-meta">
                  {activeCourse.modules?.length || 0} modules
                  {totalLessons > 0 ? ` · ${totalLessons} lessons` : ""}
                  {activeCourse.duration ? ` · ${activeCourse.duration}` : ""}
                </p>
              </div>

              {!!activeCourse.modules?.length && (
                <div className="cd-curriculum-controls">
                  <button type="button" onClick={expandAllModules}>
                    Expand All
                  </button>
                  <button type="button" onClick={collapseAllModules}>
                    Collapse All
                  </button>
                </div>
              )}
            </div>

            {activeCourse.modules?.length ? (
              <div className="cd-modules">
                {activeCourse.modules.map((mod, idx) => {
                  const isOpen = !!openModules[mod.id];
                  return (
                    <div key={mod.id} className={`cd-module ${isOpen ? "is-open" : ""}`}>
                      <button
                        type="button"
                        className="cd-module__trigger"
                        aria-expanded={isOpen}
                        onClick={() =>
                          setOpenModules((prev) => ({ ...prev, [mod.id]: !isOpen }))
                        }
                      >
                        <span className="cd-module__num">
                          {String(idx + 1).padStart(2, "0")}
                        </span>
                        <div className="cd-module__head">
                          <h3>{mod.title}</h3>
                          <span>
                            {mod.lessons.length}{" "}
                            {mod.lessons.length === 1 ? "lesson" : "lessons"}
                          </span>
                        </div>
                        <span className="cd-module__toggle" aria-hidden="true">
                          {isOpen ? "−" : "+"}
                        </span>
                      </button>

                      {isOpen && (
                        <div className="cd-module__body">
                          {mod.description && (
                            <p className="cd-module__desc">{mod.description}</p>
                          )}
                          {mod.lessons.length > 0 ? (
                            <ul className="cd-lessons">
                              {mod.lessons.map((lesson) => (
                                <li key={lesson.id} className="cd-lesson">
                                  <div>
                                    <strong>{lesson.title}</strong>
                                    <span>
                                      {lesson.type}
                                      {lesson.duration ? ` · ${lesson.duration}` : ""}
                                    </span>
                                  </div>
                                  {lesson.preview_available ? (
                                    <button
                                      type="button"
                                      className="cd-preview-btn"
                                      onClick={() => void showPreview(lesson.id)}
                                    >
                                      Preview Lesson
                                    </button>
                                  ) : (
                                    <span className="cd-lesson__locked">
                                      Included on enrolment
                                    </span>
                                  )}
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p className="cd-module__desc">
                              Lessons for this module are being finalised.
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="cd-prose">The course team is preparing the curriculum.</p>
            )}

            {previewLesson !== null && (
              <div className="cd-lesson-preview" role="region" aria-live="polite">
                <div className="cd-lesson-preview__head">
                  <span>Lesson Preview</span>
                  <button
                    type="button"
                    onClick={() => setPreviewLesson(null)}
                    aria-label="Close preview"
                  >
                    Close ×
                  </button>
                </div>
                {previewLoading ? (
                  <p>Loading preview…</p>
                ) : previewError ? (
                  <p className="auth-feedback error">{previewError}</p>
                ) : (
                  preview && (
                    <div className="cd-lesson-preview__body">
                      <h3>{preview.title}</h3>
                      {preview.description && <p>{preview.description}</p>}
                      {preview.content && (
                        <div className="cd-lesson-preview__content">{preview.content}</div>
                      )}
                      {preview.resource_url && (
                        <video controls preload="metadata" src={preview.resource_url}>
                          Your browser does not support video playback.
                        </video>
                      )}
                      {!preview.content && !preview.resource_url && (
                        <p>This preview has not been configured yet.</p>
                      )}
                    </div>
                  )
                )}
              </div>
            )}
          </section>

          {/* Instructor Profile */}
          <section id="instructor" className="cd-section">
            <span className="ed-eyebrow">Faculty &amp; Instruction</span>
            <h2 className="cd-h2">Course Instructor</h2>
            <div className="cd-instructor">
              {activeCourse.instructor?.image ? (
                <img
                  src={activeCourse.instructor.image}
                  alt={activeCourse.instructor.name}
                  className="cd-instructor__img"
                  loading="lazy"
                />
              ) : (
                <div className="cd-instructor__monogram" aria-hidden="true">
                  {(activeCourse.instructor?.name || "L").charAt(0)}
                </div>
              )}
              <div>
                <h3>{activeCourse.instructor?.name || "LearnIsphere Faculty"}</h3>
                <p className="cd-instructor__role">{activeCourse.category} Instructor</p>
                <p className="cd-prose">
                  {activeCourse.instructor?.bio ||
                    "Curriculum designed and maintained by the LearnIsphere subject faculty."}
                </p>
              </div>
            </div>
          </section>

          {/* Credential & Certificate Information */}
          <section id="credential" className="cd-section">
            <span className="ed-eyebrow">Credential &amp; Recognition</span>
            <h2 className="cd-h2">Completion &amp; Certificate Details</h2>
            <div className="cd-credential-box">
              <dl className="cd-suitability-grid">
                <div>
                  <dt>Credential Type</dt>
                  <dd>{activeCourse.qualification || activeCourse.type}</dd>
                </div>
                <div>
                  <dt>Issuing Organisation</dt>
                  <dd>LearnIsphere</dd>
                </div>
              </dl>
              <p className="cd-prose" style={{ marginTop: 14 }}>
                {activeCourse.certificate_information ||
                  "Certificate eligibility and completion requirements are stated per course. A purchase alone never guarantees a certificate."}
              </p>
            </div>
          </section>

          {/* Student Reviews (Deep Forest Theme) */}
          <div id="reviews">
            <CourseReviewsSection slug={activeCourse.slug} />
          </div>

          {/* Course-Specific FAQs */}
          <section className="cd-section">
            <span className="ed-eyebrow">Common Questions</span>
            <h2 className="cd-h2">Course FAQs</h2>
            <ul className="ab-commit-list" style={{ marginTop: 18 }}>
              {COURSE_FAQS.map((item, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <li key={item.q} className={`ab-commit-item ${isOpen ? "is-open" : ""}`}>
                    <button
                      type="button"
                      className="ab-commit-trigger"
                      aria-expanded={isOpen}
                      onClick={() => setOpenFaq(isOpen ? null : idx)}
                    >
                      <span className="ab-commit-trigger__num">0{idx + 1}</span>
                      <span className="ab-commit-trigger__title">{item.q}</span>
                      <span className="ab-commit-trigger__plus" aria-hidden="true">
                        {isOpen ? "−" : "+"}
                      </span>
                    </button>
                    {isOpen && (
                      <div className="ab-commit-panel">
                        <p>{item.a}</p>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        </div>

        {/* Desktop Sticky Enrolment Sidebar */}
        <aside className="cd-enrol-col" aria-label="Course enrolment summary">
          <div className="cd-enrol-sticky">
            <span className="cd-enrol-sticky__kicker">Enrolment Summary</span>
            <CoursePrice course={activeCourse} />
            <dl className="cd-enrol-sticky__list">
              <div>
                <dt>Duration</dt>
                <dd>{activeCourse.duration || "Flexible"}</dd>
              </div>
              <div>
                <dt>Level</dt>
                <dd>{activeCourse.difficulty || activeCourse.level || "All levels"}</dd>
              </div>
              <div>
                <dt>Format</dt>
                <dd>Online self-paced</dd>
              </div>
              <div>
                <dt>Instructor</dt>
                <dd>{activeCourse.instructor?.name || "LearnIsphere Faculty"}</dd>
              </div>
              <div>
                <dt>Credential</dt>
                <dd>{activeCourse.qualification || activeCourse.type}</dd>
              </div>
            </dl>
            <div className="cd-enrol-sticky__actions">
              <button
                type="button"
                className="cc-btn-primary cc-btn-primary--full"
                disabled={!activeCourse.purchasable}
                onClick={() => buyNow(activeCourse)}
              >
                <span>Enrol Now</span>
                <Icon name="arrow" size={15} />
              </button>
              <button
                type="button"
                className="cc-btn-secondary cc-btn-secondary--full"
                disabled={!activeCourse.purchasable}
                onClick={() => addToCart(activeCourse)}
              >
                Add to Cart
              </button>
            </div>
            {!activeCourse.purchasable && (
              <p className="cd-unpurchasable">
                Purchasing is unavailable until pricing is published.
              </p>
            )}
          </div>
        </aside>
      </div>

      {/* ─── Related Courses ─── */}
      {relatedCourses.length > 0 && (
        <section className="cd-related" aria-labelledby="related-courses-title">
          <div className="cd-inner">
            <span className="ed-eyebrow">Continue Exploring</span>
            <h2 id="related-courses-title" className="cd-h2" style={{ marginBottom: 28 }}>
              Related courses &amp; pathways
            </h2>
            <div className={`cc-grid cc-grid--${Math.min(3, relatedCourses.length)}`}>
              {relatedCourses.map((rc) => (
                <CourseCard
                  key={rc.slug}
                  course={rc}
                  navigate={navigate}
                  addToCart={addToCart}
                />
              ))}
            </div>
          </div>
        </section>
      )}

      {/* ─── Final Enrolment CTA ─── */}
      <section className="cd-closing" aria-labelledby="cd-closing-title">
        <div className="cd-inner cd-closing__inner">
          <div>
            <span className="ed-eyebrow">Ready To Begin</span>
            <h2 id="cd-closing-title" className="ab-closing__title">
              Take the next step in your{" "}
              <em className="ed-accent">learning journey.</em>
            </h2>
            <p className="cd-closing__meta">
              {activeCourse.title}
              {activeCourse.price_available
                ? ` · ${formatCoursePrice(activeCourse.price, activeCourse.currency)}`
                : ""}
            </p>
          </div>
          <div className="cd-closing__actions">
            <button
              type="button"
              className="cc-btn-primary cc-btn-primary--lg"
              disabled={!activeCourse.purchasable}
              onClick={() => buyNow(activeCourse)}
            >
              <span>Enrol Now</span>
              <Icon name="arrow" size={15} />
            </button>
            <button
              type="button"
              className="cc-btn-secondary cc-btn-secondary--lg"
              onClick={() => navigate("/contact")}
            >
              Get Guidance
            </button>
          </div>
        </div>
      </section>

      {/* Mobile Bottom Enrolment Bar */}
      <div className="cd-mobile-bar lg:hidden">
        <div>
          <small>Published fee</small>
          <strong>
            {activeCourse.price_available
              ? formatCoursePrice(activeCourse.price, activeCourse.currency)
              : "Unavailable"}
          </strong>
        </div>
        <button
          type="button"
          className="cc-btn-primary"
          disabled={!activeCourse.purchasable}
          onClick={() => buyNow(activeCourse)}
        >
          <span>Enrol Now</span>
          <Icon name="arrow" size={14} />
        </button>
      </div>
    </main>
  );
}

function CourseReviewsSection({ slug }: { slug: string }) {
  const [reviewsData, setReviewsData] = useState<{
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
      student_name: string;
      is_verified_enrollment: boolean;
      created_at: string;
    }>;
  } | null>(null);

  const [studentStatus, setStudentStatus] = useState<{
    is_authenticated: boolean;
    is_enrolled: boolean;
    my_review: {
      id: number;
      rating: number;
      title: string;
      content: string;
    } | null;
  } | null>(null);

  const [loading, setLoading] = useState(true);
  const [showReviewForm, setShowReviewForm] = useState(false);
  const [rating, setRating] = useState(5);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  const loadReviews = useCallback(() => {
    Promise.all([
      commerceApi.getCourseReviews(slug).catch(() => null),
      commerceApi.getStudentReviewStatus(slug).catch(() => null),
    ]).then(([rData, sData]) => {
      if (rData) setReviewsData(rData);
      if (sData) {
        setStudentStatus(sData);
        if (sData.my_review) {
          setRating(sData.my_review.rating);
          setTitle(sData.my_review.title || "");
          setContent(sData.my_review.content || "");
        }
      }
      setLoading(false);
    });
  }, [slug]);

  useEffect(() => {
    loadReviews();
  }, [loadReviews]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg("");
    setFeedbackMsg("");
    try {
      const res = await commerceApi.submitCourseReview(slug, { rating, title, content });
      setFeedbackMsg(res.message || "Thank you! Your review has been saved.");
      setShowReviewForm(false);
      loadReviews();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to submit review.");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <section className="cd-section">
        <p className="cd-prose">Loading course reviews…</p>
      </section>
    );
  }

  const stats = reviewsData?.statistics;
  const reviews = reviewsData?.results || [];
  const dist = stats?.rating_distribution || {};

  return (
    <section className="cd-section" aria-labelledby="course-reviews-title">
      <div className="cd-reviews-head">
        <div>
          <span className="ed-eyebrow">Learner Feedback</span>
          <h2 id="course-reviews-title" className="cd-h2">
            Student Reviews &amp; Ratings
          </h2>
        </div>

        {studentStatus?.is_enrolled && (
          <button
            className="cc-btn-secondary"
            type="button"
            onClick={() => setShowReviewForm(!showReviewForm)}
          >
            {showReviewForm
              ? "Cancel"
              : studentStatus.my_review
              ? "Edit Your Review"
              : "Write a Review"}
          </button>
        )}
      </div>

      {feedbackMsg && <div className="cd-alert cd-alert--ok">{feedbackMsg}</div>}
      {errorMsg && <div className="cd-alert cd-alert--err">{errorMsg}</div>}

      {showReviewForm && (
        <form onSubmit={handleSubmit} className="cd-review-form">
          <h3>
            {studentStatus?.my_review
              ? "Update Your Review"
              : "Share Your Learning Experience"}
          </h3>

          <div className="cd-review-stars">
            {[1, 2, 3, 4, 5].map((star) => (
              <button
                key={star}
                type="button"
                onClick={() => setRating(star)}
                className={star <= rating ? "is-lit" : ""}
                aria-label={`${star} stars`}
              >
                ★
              </button>
            ))}
            <span>{rating} / 5</span>
          </div>

          <input
            type="text"
            placeholder="Review headline (optional)"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={200}
          />

          <textarea
            rows={4}
            required
            placeholder="What did you learn? How did the lessons help your progression?"
            value={content}
            onChange={(e) => setContent(e.target.value)}
          />

          <button className="cc-btn-primary" type="submit" disabled={submitting}>
            {submitting ? "Saving Review…" : "Publish Review"}
          </button>
        </form>
      )}

      {stats && stats.total_reviews > 0 ? (
        <div className="cd-reviews-summary">
          <div className="cd-reviews-summary__score">
            <strong>{stats.average_rating.toFixed(1)}</strong>
            <span>
              {"★".repeat(Math.round(stats.average_rating))}
              {"☆".repeat(5 - Math.round(stats.average_rating))}
            </span>
            <small>
              Based on {stats.total_reviews} verified learner review
              {stats.total_reviews === 1 ? "" : "s"}
            </small>
          </div>

          <div className="cd-reviews-bars">
            {[5, 4, 3, 2, 1].map((s) => {
              const count = dist[String(s)] || dist[s] || 0;
              const pct = stats.total_reviews > 0 ? (count / stats.total_reviews) * 100 : 0;
              return (
                <div key={s} className="cd-reviews-bar">
                  <span>{s} ★</span>
                  <div>
                    <i style={{ width: `${pct}%` }} />
                  </div>
                  <small>{count}</small>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="cd-reviews-empty">
          <p>Learner feedback will appear here as verified reviews become available.</p>
        </div>
      )}

      {reviews.length > 0 && (
        <div className="cd-reviews-list">
          {reviews.map((r) => (
            <article key={r.id} className="cd-review-card">
              <div className="cd-review-card__top">
                <div className="cd-review-card__stars">
                  <span>
                    {"★".repeat(r.rating)}
                    {"☆".repeat(5 - r.rating)}
                  </span>
                  {r.title && <strong>{r.title}</strong>}
                </div>
                {r.is_verified_enrollment && (
                  <span className="cd-verified-badge">✓ Verified Learner</span>
                )}
              </div>
              <p>{r.content}</p>
              <div className="cd-review-card__meta">
                <span>{r.student_name}</span>
                <span>·</span>
                <span>{new Date(r.created_at).toLocaleDateString()}</span>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

export function CartPage({
  courses,
  cartSlugs,
  removeFromCart,
  navigate,
}: {
  courses: CommerceCourse[];
  cartSlugs: string[];
  removeFromCart: (slug: string) => void;
  navigate: Navigate;
}) {
  const items = cartSlugs.map((slug) => courses.find((course) => course.slug === slug));
  const hasUnavailableItem = items.some((course) => !course || !course.purchasable);
  return (
    <main className="inner-page">
      <section className="page-hero">
        <span className="eyebrow">Your selection</span>
        <h1>Your learning cart.</h1>
        <p>Course prices and availability are confirmed by LearnIsphere at checkout.</p>
      </section>
      <section className="section cart-layout">
        {cartSlugs.length === 0 ? (
          <div className="empty-state">
            <h2>Your cart is empty</h2>
            <p>Browse the catalogue to find a course for your next step.</p>
            <button className="button" onClick={() => navigate("/courses")}>Explore courses</button>
          </div>
        ) : (
          <>
            <div className="cart-items">
              {items.map((course, index) => (
                <article className="cart-item" key={`${cartSlugs[index]}-${index}`}>
                  {course ? (
                    <>
                      <img src={course.image} alt="" />
                      <div className="cart-item-copy">
                        <span className="course-category">{course.category}</span>
                        <h2>{course.title}</h2>
                        <p>{course.qualification} · {course.duration}</p>
                      </div>
                      <CoursePrice course={course} />
                    </>
                  ) : (
                    <div className="cart-item-copy">
                      <h2>Course no longer available</h2>
                      <p>{cartSlugs[index]}</p>
                    </div>
                  )}
                  <button className="text-link" onClick={() => removeFromCart(cartSlugs[index])}>Remove</button>
                </article>
              ))}
            </div>
            <aside className="enrol-card cart-summary">
              <small>ORDER SUMMARY</small>
              <dl>
                <div><dt>Courses</dt><dd>{cartSlugs.length}</dd></div>
                <div><dt>Pricing</dt><dd>Confirmed at checkout</dd></div>
              </dl>
              {hasUnavailableItem && <p>Remove unavailable courses or select a published course before checkout.</p>}
              <button
                className="button"
                disabled={hasUnavailableItem}
                onClick={() => navigate("/checkout")}
              >
                Continue to checkout <Icon name="arrow" />
              </button>
              <button className="button secondary" onClick={() => navigate("/courses")}>Continue shopping</button>
            </aside>
          </>
        )}
      </section>
    </main>
  );
}

export function CheckoutPage({
  courses,
  cartSlugs,
  clearCart,
  navigate,
}: {
  courses: CommerceCourse[];
  cartSlugs: string[];
  clearCart: () => void;
  navigate: Navigate;
}) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [couponCode, setCouponCode] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState("");
  const [quote, setQuote] = useState<CheckoutQuote | null>(null);
  const [couponError, setCouponError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(true);
  const [paidOrder, setPaidOrder] = useState<CheckoutOrder | null>(null);
  const [enrolledSnapshot, setEnrolledSnapshot] = useState<CommerceCourse[]>([]);
  const [orderNotice, setOrderNotice] = useState("");
  const selectedCourses = useMemo(
    () => cartSlugs.map((slug) => courses.find((course) => course.slug === slug)),
    [cartSlugs, courses],
  );
  const validCourses = useMemo(
    () => selectedCourses.filter((course): course is CommerceCourse => Boolean(course)),
    [selectedCourses],
  );
  const courseIds = validCourses.map((course) => course.id);
  const courseIdKey = courseIds.join(",");

  useEffect(() => {
    authApi.me().then(
      (profile) => {
        if (profile.role === "student") setUser(profile);
        else setError("Only a student account can complete course checkout.");
      },
      (reason: unknown) => {
        if (reason instanceof AuthApiError && reason.status === 401) {
          window.localStorage.setItem("learnisphere:return-to", "/checkout");
          navigate("/login?next=%2Fcheckout");
          return;
        }
        setError(reason instanceof Error ? reason.message : "Your account could not be checked.");
      },
    ).finally(() => setAuthChecked(true));
  }, []);

  useEffect(() => {
    if (!user || !courseIdKey) return;
    commerceApi.quote(courseIds, appliedCoupon).then(
      (result) => {
        setQuote(result);
        setCouponError("");
      },
      (reason: unknown) => {
        setQuote(null);
        setCouponError(reason instanceof Error ? reason.message : "Your order total could not be calculated.");
      },
    );
  }, [user, courseIdKey, appliedCoupon]);

  const signIn = (page: "login" | "register") => {
    window.localStorage.setItem("learnisphere:return-to", "/checkout");
    navigate(`/${page}?next=%2Fcheckout`);
  };

  const pay = async () => {
    setError("");
    setOrderNotice("");
    if (!acceptedTerms) {
      setError("Accept the purchase terms before continuing.");
      return;
    }
    if (courseIds.length !== selectedCourses.length || courseIds.length === 0) {
      setError("Remove unavailable courses from your cart before checkout.");
      return;
    }
    setBusy(true);
    try {
      const snapshot = [...validCourses];
      if (quote?.test_mode) {
        const response = await commerceApi.checkout(courseIds, appliedCoupon, crypto.randomUUID());
        setEnrolledSnapshot(snapshot);
        setPaidOrder(response.order);
        setOrderNotice(response.detail || "Congratulations! Your course has been successfully enrolled.");
        setQuote(null);
        clearCart();
        setBusy(false);
        return;
      }

      await loadRazorpay();
      const response = await commerceApi.checkout(courseIds, appliedCoupon, crypto.randomUUID());
      if (response.test_mode || !response.gateway) {
        setEnrolledSnapshot(snapshot);
        setPaidOrder(response.order);
        setOrderNotice(response.detail || "Congratulations! Your course has been successfully enrolled.");
        setQuote(null);
        clearCart();
        setBusy(false);
        return;
      }
      if (!window.Razorpay) throw new Error("Secure payment checkout is unavailable.");
      const gateway = response.gateway;
      const checkout = new window.Razorpay({
        key: gateway.key_id,
        order_id: gateway.order_id,
        amount: gateway.amount,
        currency: gateway.currency,
        name: "LearnIsphere",
        description: response.order.id,
        prefill: user ? { name: user.full_name, email: user.email } : undefined,
        handler: (result) => {
          if (result.razorpay_order_id !== gateway.order_id) {
            setError("The payment response did not match this order.");
            setBusy(false);
            return;
          }
          commerceApi.verifyPayment(
            response.order.id,
            result.razorpay_payment_id,
            result.razorpay_signature,
          ).then(
            (verified) => {
              setEnrolledSnapshot(snapshot);
              setPaidOrder(verified.order);
              setOrderNotice(verified.detail);
              setQuote(null);
              clearCart();
              setBusy(false);
            },
            (reason: unknown) => {
              setError(reason instanceof Error ? reason.message : "Payment verification failed.");
              setBusy(false);
            },
          );
        },
        modal: {
          ondismiss: () => {
            commerceApi.cancelOrder(response.order.id).then(
              () => setOrderNotice("Checkout was cancelled. Your cart is still available."),
              (reason: unknown) => setError(reason instanceof Error ? reason.message : "The checkout status could not be updated."),
            ).finally(() => setBusy(false));
          },
        },
      });
      checkout.on("payment.failed", (result) => {
        setError(result.error?.description || "Payment failed. Your course access has not been granted.");
        setBusy(false);
      });
      checkout.open();
    } catch (reason) {
      setError(
        reason instanceof CommerceApiError
          ? reason.message
          : reason instanceof Error
            ? reason.message
            : "Checkout could not be started.",
      );
      setBusy(false);
    }
  };

  if (paidOrder) {
    const isTestOrder = Boolean(paidOrder.is_test_purchase || paidOrder.status === "test_success" || paidOrder.payment_mode === "TEST");
    const orderItems = paidOrder.items?.length
      ? paidOrder.items
      : enrolledSnapshot.map((course) => ({
          course_id: course.id,
          slug: course.slug,
          title: course.title,
          image: course.image,
          unit_price: course.price || "0.00",
          list_price: course.list_price,
          currency: course.currency,
          enrolled: true,
        }));
    const primarySlug = orderItems[0]?.slug || enrolledSnapshot[0]?.slug || "";
    const enrollmentDate = new Date(paidOrder.paid_at || paidOrder.created_at || Date.now()).toLocaleDateString("en-IN", {
      day: "numeric",
      month: "long",
      year: "numeric",
    });

    return (
      <main className="inner-page">
        <section className="section payment-confirmation-shell">
          <div className="payment-confirmation-card">
            <div className="confirmation-badge-row">
              <span className="confirmation-status-pill">
                <Icon name="check" size={15} /> Enrolment Confirmed
              </span>
              {isTestOrder && (
                <span className="test-mode-pill">TEST MODE – No real payment required</span>
              )}
            </div>
            <h1>Congratulations! Your course has been successfully enrolled.</h1>
            <p className="confirmation-subtitle">
              {orderNotice && orderNotice !== "Congratulations! Your course has been successfully enrolled."
                ? orderNotice
                : "Your course access is now active in your Student Dashboard. You can begin watching lessons immediately."}
            </p>

            <div className="confirmation-courses">
              {orderItems.map((item) => (
                <article className="confirmation-course-item" key={item.course_id}>
                  {item.image && <img src={item.image} alt={item.title} />}
                  <div className="confirmation-course-copy">
                    <span className="eyebrow">Enrolled Course</span>
                    <h2>{item.title}</h2>
                    <p>Full curriculum access · Certificate included</p>
                  </div>
                  <div className="confirmation-course-price">
                    <strong>{formatCoursePrice(item.unit_price, item.currency)}</strong>
                  </div>
                </article>
              ))}
            </div>

            <dl className="confirmation-meta-grid">
              <div>
                <dt>Order Reference</dt>
                <dd>{paidOrder.id}</dd>
              </div>
              <div>
                <dt>Enrollment Date</dt>
                <dd>{enrollmentDate}</dd>
              </div>
              <div>
                <dt>Payment Status</dt>
                <dd className={isTestOrder ? "status-test" : "status-paid"}>
                  {isTestOrder ? "Test Purchase – No Payment Collected" : "Paid & Verified"}
                </dd>
              </div>
              <div>
                <dt>Course Value</dt>
                <dd>{formatCoursePrice(paidOrder.total_amount, paidOrder.currency)}</dd>
              </div>
            </dl>

            <div className="confirmation-actions">
              <button
                className="button"
                onClick={() => {
                  const target = primarySlug
                    ? `/dashboard/student?tab=my-courses&course=${encodeURIComponent(primarySlug)}`
                    : "/dashboard/student?tab=my-courses";
                  window.location.assign(target);
                }}
              >
                Start Learning <Icon name="arrow" />
              </button>
              <button
                className="button secondary"
                onClick={() => {
                  window.location.assign("/dashboard/student");
                }}
              >
                Go to My Dashboard
              </button>
            </div>
          </div>
        </section>
      </main>
    );
  }

  if (!authChecked) {
    return <main className="inner-page"><section className="section checkout-message"><p>Checking your account…</p></section></main>;
  }

  if (!user) {
    return (
      <main className="inner-page">
        <section className="page-hero">
          <span className="eyebrow">Secure checkout</span>
          <h1>{error ? "Student account required." : "Sign in to continue to checkout."}</h1>
          <p>{error || "Your selected course is saved while you sign in or create a student account."}</p>
        </section>
        <section className="section checkout-message">
          {!error && (
            <div className="hero-actions">
              <button className="button" onClick={() => signIn("login")}>Sign in to Checkout</button>
              <button className="button secondary" onClick={() => signIn("register")}>Create Student Account</button>
            </div>
          )}
        </section>
      </main>
    );
  }

  if (!cartSlugs.length) {
    return (
      <main className="inner-page">
        <section className="section empty-state">
          <h1>Your cart is empty</h1>
          <p>Select a course to begin your enrolment.</p>
          <button className="button" onClick={() => navigate("/courses")}>Explore courses</button>
        </section>
      </main>
    );
  }

  const listTotal = validCourses.reduce(
    (sum, course) => sum + Number(course.list_price || course.price || 0),
    0,
  );
  const sellingSubtotal = validCourses.reduce(
    (sum, course) => sum + Number(course.price || 0),
    0,
  );
  const catalogSavings = Math.max(0, listTotal - sellingSubtotal);
  const isTestMode = Boolean(quote?.test_mode);

  return (
    <main className="inner-page">
      <section className="page-hero checkout-hero">
        <span className="eyebrow">LearnIsphere Enrolment Checkout</span>
        <h1>Complete your course enrolment.</h1>
        <p>Review your selected programme, student details, and verified pricing below.</p>
        {isTestMode && (
          <div className="checkout-test-banner" role="status">
            <span className="test-dot" aria-hidden="true" />
            <div>
              <strong>TEST MODE – No real payment required</strong>
              <span>Simulated purchase mode is active. Clicking Complete Purchase will enroll your account immediately without charging any card or payment method.</span>
            </div>
          </div>
        )}
      </section>
      <section className="section checkout-layout">
        <div className="checkout-form">
          <div className="checkout-section-card">
            <span className="eyebrow">Selected programme{validCourses.length > 1 ? "s" : ""}</span>
            <div className="checkout-course-cards">
              {selectedCourses.map((course, index) => (
                <article className="checkout-course-card" key={`${cartSlugs[index]}-${index}`}>
                  {course ? (
                    <>
                      <img src={course.image} alt={course.title} />
                      <div className="checkout-course-info">
                        <span className="course-category">{course.category} · {course.qualification}</span>
                        <h2>{course.title}</h2>
                        <p>
                          Instructor: {course.instructor?.name || "LearnIsphere Faculty"}
                          {course.duration ? ` · ${course.duration}` : ""}
                          {course.difficulty ? ` · ${course.difficulty}` : ""}
                        </p>
                      </div>
                      <div className="checkout-course-pricing">
                        <strong>{formatCoursePrice(course.price, course.currency)}</strong>
                        {course.list_price && course.price && Number(course.list_price) > Number(course.price) && (
                          <s>{formatCoursePrice(course.list_price, course.currency)}</s>
                        )}
                      </div>
                    </>
                  ) : (
                    <div className="checkout-course-info">
                      <h2>Unavailable course</h2>
                      <p>Please remove this course from your cart before continuing.</p>
                    </div>
                  )}
                </article>
              ))}
            </div>
          </div>

          <div className="checkout-account">
            <span className="eyebrow">Student information</span>
            <div className="checkout-student-grid">
              <div>
                <small>Full Name</small>
                <strong>{user.full_name}</strong>
              </div>
              <div>
                <small>Email Address</small>
                <span>{user.email}</span>
              </div>
              <div>
                <small>Account Role</small>
                <span>Verified Student</span>
              </div>
            </div>
          </div>

          <label className="checkout-coupon">
            Promotional / Coupon code (optional)
            <span>
              <input value={couponCode} onChange={(event) => setCouponCode(event.target.value.toUpperCase())} maxLength={40} placeholder="Enter a coupon code" />
              {appliedCoupon ? (
                <button className="button secondary" type="button" onClick={() => { setAppliedCoupon(""); setCouponCode(""); }}>Remove</button>
              ) : (
                <button className="button secondary" type="button" onClick={() => setAppliedCoupon(couponCode.trim())}>Apply</button>
              )}
            </span>
          </label>
          {couponError && <p className="auth-feedback error" role="alert">{couponError}</p>}

          <label className="checkout-terms">
            <input type="checkbox" checked={acceptedTerms} onChange={(event) => setAcceptedTerms(event.target.checked)} />
            <span>I agree to the LearnIsphere Enrolment Terms and Conditions.</span>
          </label>
          {error && <p className="auth-feedback error" role="alert">{error}</p>}
          {orderNotice && <p className="auth-feedback success" role="status">{orderNotice}</p>}

          <button className="button checkout-pay" disabled={busy || !quote || !acceptedTerms} onClick={() => void pay()}>
            {busy
              ? isTestMode
                ? "Completing simulated purchase…"
                : "Starting secure payment…"
              : isTestMode
                ? "Complete Purchase"
                : "Complete Purchase"}
            <Icon name="arrow" />
          </button>
          <p className="checkout-security">
            {isTestMode
              ? "TEST MODE – No real payment required. No card details are collected and no money is charged."
              : "Payments are processed securely via Razorpay. LearnIsphere never stores card numbers or CVVs."}
          </p>
        </div>

        <aside className="enrol-card checkout-summary">
          <small>ORDER SUMMARY</small>
          {isTestMode && (
            <div className="summary-test-pill">
              TEST MODE – No real payment required
            </div>
          )}
          <div className="checkout-summary-items">
            {selectedCourses.map((course, index) => (
              <div className="checkout-item" key={`${cartSlugs[index]}-${index}`}>
                {course ? (
                  <>
                    <div>
                      <span>{course.title}</span>
                      {course.list_price && course.price && Number(course.list_price) > Number(course.price) && (
                        <small className="summary-list-price">Original: {formatCoursePrice(course.list_price, course.currency)}</small>
                      )}
                    </div>
                    <strong>{formatCoursePrice(course.price, course.currency)}</strong>
                  </>
                ) : (
                  <span>Unavailable course · remove it from your cart.</span>
                )}
              </div>
            ))}
          </div>
          {quote ? (
            <dl>
              {catalogSavings > 0 && (
                <>
                  <div><dt>Original Price</dt><dd><s>{formatCoursePrice(String(listTotal), quote.currency)}</s></dd></div>
                  <div className="summary-discount-row"><dt>Programme Scholarship / Discount</dt><dd>−{formatCoursePrice(String(catalogSavings), quote.currency)}</dd></div>
                </>
              )}
              <div><dt>Course Price (Subtotal)</dt><dd>{formatCoursePrice(quote.subtotal, quote.currency)}</dd></div>
              {Number(quote.discount_amount) > 0 && (
                <div className="summary-discount-row"><dt>Coupon Discount</dt><dd>−{formatCoursePrice(quote.discount_amount, quote.currency)}</dd></div>
              )}
              {Number(quote.tax_amount) > 0 && (
                <div><dt>Tax ({quote.tax_rate}%)</dt><dd>{formatCoursePrice(quote.tax_amount, quote.currency)}</dd></div>
              )}
              <div className="checkout-total">
                <dt>Final Payable Amount</dt>
                <dd>{formatCoursePrice(quote.total_amount, quote.currency)}</dd>
              </div>
            </dl>
          ) : <p>{couponError || "Calculating your verified total…"}</p>}
        </aside>
      </section>
    </main>
  );
}
