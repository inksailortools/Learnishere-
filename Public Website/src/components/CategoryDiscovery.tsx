import { useMemo, useRef, useState } from "react";
import {
  motion,
  useReducedMotion,
  useScroll,
  useTransform,
  type Variants,
} from "motion/react";
import { formatCoursePrice, type CommerceCourse } from "../lib/commerce";
import { getCategoryEditorial } from "../lib/categoryEditorial";
import { Icon } from "./SiteIcon";

type Navigate = (to: string) => void;

const EASE = [0.22, 1, 0.36, 1] as const;

function scrollToId(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  const top = el.getBoundingClientRect().top + window.scrollY - 88;
  window.scrollTo({ top, behavior: "smooth" });
}

function renderAccentLine(line: string, accentWord: string) {
  if (!accentWord) return line;
  const idx = line.toLowerCase().indexOf(accentWord.toLowerCase());
  if (idx === -1) return line;
  const before = line.slice(0, idx);
  const match = line.slice(idx, idx + accentWord.length);
  const after = line.slice(idx + accentWord.length);
  return (
    <>
      {before}
      <em className="ed-accent">{match}</em>
      {after}
    </>
  );
}

function SafeImg({
  src,
  fallback,
  alt,
  className,
  eager,
}: {
  src: string;
  fallback: string;
  alt: string;
  className?: string;
  eager?: boolean;
}) {
  const [url, setUrl] = useState(src || fallback);
  return (
    <img
      src={url}
      alt={alt}
      className={className}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      onError={() => {
        if (url !== fallback) setUrl(fallback);
      }}
    />
  );
}

/* ───────────────────────── LEARNING CATEGORY EDITORIAL HERO ───────────────────────── */

export function CategoryEditorialHero({
  slug,
  name,
  description,
  categoryImageUrl,
  matchingCourses,
  navigate,
  catalogueId,
}: {
  slug: string;
  name: string;
  description?: string;
  categoryImageUrl?: string;
  matchingCourses: CommerceCourse[];
  navigate: Navigate;
  catalogueId: string;
}) {
  const reduce = useReducedMotion();
  const sectionRef = useRef<HTMLElement | null>(null);
  const { scrollYProgress } = useScroll({
    target: sectionRef,
    offset: ["start start", "end start"],
  });
  const imageY = useTransform(scrollYProgress, [0, 1], reduce ? [0, 0] : [0, 48]);

  const editorial = useMemo(() => getCategoryEditorial(slug, name), [slug, name]);
  const featured = useMemo(
    () =>
      matchingCourses.find((c) => c.featured && c.purchasable) ||
      matchingCourses.find((c) => c.purchasable) ||
      matchingCourses[0] ||
      null,
    [matchingCourses],
  );

  const heroImage = categoryImageUrl || editorial.image;
  const levels = useMemo(
    () =>
      Array.from(
        new Set(
          matchingCourses
            .map((c) => c.level || c.difficulty)
            .filter(Boolean),
        ),
      ).slice(0, 2),
    [matchingCourses],
  );

  const container: Variants = {
    hidden: {},
    show: {
      transition: {
        staggerChildren: reduce ? 0 : 0.08,
        delayChildren: reduce ? 0 : 0.08,
      },
    },
  };
  const item: Variants = {
    hidden: reduce ? { opacity: 1 } : { opacity: 0, y: 16 },
    show: { opacity: 1, y: 0, transition: { duration: reduce ? 0 : 0.65, ease: EASE } },
  };
  const visual: Variants = {
    hidden: reduce ? { opacity: 1 } : { opacity: 0, scale: 0.98 },
    show: {
      opacity: 1,
      scale: 1,
      transition: { duration: reduce ? 0 : 0.85, ease: EASE, delay: reduce ? 0 : 0.2 },
    },
  };

  return (
    <section
      ref={sectionRef}
      className="ed-hero ed-hero--category"
      style={{ "--cat-glow": editorial.lightingAccent } as React.CSSProperties}
      aria-labelledby="category-hero-title"
    >
      <div className="ed-hero__bg" aria-hidden="true" />

      <motion.div
        className="ed-hero__inner"
        variants={container}
        initial="hidden"
        animate="show"
      >
        {/* Breadcrumb + Live Discipline Masthead */}
        <motion.div variants={item} className="ed-masthead">
          <nav className="cat-breadcrumb" aria-label="Breadcrumb">
            <button type="button" onClick={() => navigate("/")}>
              Home
            </button>
            <span aria-hidden="true">/</span>
            <button type="button" onClick={() => navigate("/courses")}>
              Courses
            </button>
            <span aria-hidden="true">/</span>
            <span className="cat-breadcrumb__current">{name}</span>
          </nav>
          <span className="ed-masthead__rule" aria-hidden="true" />
          <span className="ed-masthead__meta">
            {matchingCourses.length > 0 ? (
              <>
                <strong>{String(matchingCourses.length).padStart(2, "0")}</strong>{" "}
                {matchingCourses.length === 1 ? "course" : "courses"} published
              </>
            ) : (
              editorial.eyebrow
            )}
          </span>
        </motion.div>

        <div className="ed-hero__grid ed-hero__grid--category">
          {/* Left Content */}
          <div className="ed-copy">
            <motion.p variants={item} className="ed-eyebrow">
              {editorial.eyebrow} · {name}
            </motion.p>

            <motion.h1 variants={item} id="category-hero-title" className="ed-title">
              {editorial.headlineLines.map((line) => (
                <span key={line} className="ed-title__line">
                  {renderAccentLine(line, editorial.accentWord)}
                </span>
              ))}
            </motion.h1>

            <motion.p variants={item} className="ed-lede">
              {description && description.trim().length > 24
                ? description
                : editorial.description}
            </motion.p>

            <motion.div variants={item} className="ed-actions">
              <button
                type="button"
                className="ed-btn-primary"
                onClick={() => scrollToId(catalogueId)}
              >
                <span>{editorial.ctaLabel}</span>
                <span className="ed-btn-primary__icon" aria-hidden="true">
                  <Icon name="arrow" size={16} />
                </span>
              </button>
              <button
                type="button"
                className="ed-btn-secondary"
                onClick={() => navigate("/bundles")}
              >
                <span className="ed-btn-secondary__ring" aria-hidden="true">
                  <Icon name="arrow" size={13} />
                </span>
                <span>View Learning Paths</span>
              </button>
            </motion.div>

            {/* Category Pillars / Real Metadata */}
            <motion.dl variants={item} className="ed-facts">
              <div className="ed-facts__item">
                <dt>
                  <span className="ed-facts__num">01</span>
                  Discipline Focus
                </dt>
                <dd>{editorial.focusAreas[0]}</dd>
              </div>
              <div className="ed-facts__item">
                <dt>
                  <span className="ed-facts__num">02</span>
                  Core Practice
                </dt>
                <dd>{editorial.focusAreas[1]}</dd>
              </div>
              <div className="ed-facts__item">
                <dt>
                  <span className="ed-facts__num">03</span>
                  {levels.length > 0 ? "Available Levels" : "Applied Scope"}
                </dt>
                <dd>{levels.length > 0 ? levels.join(" · ") : editorial.focusAreas[2]}</dd>
              </div>
            </motion.dl>
          </div>

          {/* Right Editorial Visual Composition */}
          <motion.div variants={visual} className="cat-hero-visual">
            <figure className="cat-hero-visual__frame">
              <motion.div className="ed-parallax" style={{ y: imageY }}>
                <SafeImg
                  eager
                  src={heroImage}
                  fallback={editorial.secondaryImage}
                  alt={`${name} learning discipline`}
                />
              </motion.div>
              <span className="cat-hero-visual__shade" aria-hidden="true" />
              <ul className="ed-track-labels" aria-label={`${name} focus areas`}>
                {editorial.focusAreas.map((area) => (
                  <li key={area}>{area}</li>
                ))}
              </ul>
            </figure>

            <aside className="cat-hero-panel">
              {featured ? (
                <>
                  <div className="ed-course-panel__head">
                    <span>Featured in {name}</span>
                    {featured.type && <span className="ed-chip">{featured.type}</span>}
                  </div>
                  <h2 className="ed-course-panel__title">{featured.title}</h2>
                  <ul className="ed-course-panel__meta">
                    {featured.duration && (
                      <li>
                        <Icon name="clock" size={14} /> {featured.duration}
                      </li>
                    )}
                    {(featured.level || featured.difficulty) && (
                      <li>{featured.level || featured.difficulty}</li>
                    )}
                  </ul>
                  <div className="ed-course-panel__foot">
                    <div className="ed-course-panel__price">
                      <small>Published fee</small>
                      <strong>
                        {featured.price_available
                          ? formatCoursePrice(
                              featured.selling_price ?? featured.price,
                              featured.currency,
                            )
                          : "Details inside"}
                      </strong>
                    </div>
                    <button
                      type="button"
                      className="ed-link-btn"
                      onClick={() => navigate(`/course/${featured.slug}`)}
                    >
                      View course <Icon name="arrow" size={14} />
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="ed-course-panel__head">
                    <span>Discipline Overview</span>
                    <span className="ed-chip">{name}</span>
                  </div>
                  <p className="cat-hero-panel__empty">
                    Review curriculum structure, skill outcomes, and upcoming cohorts in{" "}
                    {name}.
                  </p>
                  <div className="ed-course-panel__foot">
                    <div className="ed-course-panel__price">
                      <small>Catalogue</small>
                      <strong>All Courses</strong>
                    </div>
                    <button
                      type="button"
                      className="ed-link-btn"
                      onClick={() => navigate("/courses")}
                    >
                      Browse all <Icon name="arrow" size={14} />
                    </button>
                  </div>
                </>
              )}
            </aside>
          </motion.div>
        </div>
      </motion.div>
    </section>
  );
}

/* ───────────────────────── HOME: EXPLORE OUR DISCIPLINES GRID ───────────────────────── */

export type DisciplineCardItem = {
  slug: string;
  name: string;
  short: string;
  image_url?: string;
  courses_count?: number;
};

export function DisciplinesDiscoverySection({
  items,
  courses,
  navigate,
}: {
  items: DisciplineCardItem[];
  courses: CommerceCourse[];
  navigate: Navigate;
}) {
  const reduce = useReducedMotion();

  const enriched = useMemo(
    () =>
      items.slice(0, 8).map((cat) => {
        const editorial = getCategoryEditorial(cat.slug, cat.name);
        const liveCount =
          typeof cat.courses_count === "number"
            ? cat.courses_count
            : courses.filter(
                (c) => c.category.toLowerCase() === cat.name.toLowerCase(),
              ).length;
        return {
          ...cat,
          image: cat.image_url || editorial.image,
          fallbackImage: editorial.secondaryImage,
          copy: cat.short || editorial.description,
          count: liveCount,
        };
      }),
    [items, courses],
  );

  return (
    <section className="disc-section" aria-labelledby="disciplines-heading">
      <div className="ed-hero__inner">
        <div className="disc-header">
          <div>
            <p className="ed-eyebrow">Explore Our Disciplines</p>
            <h2 id="disciplines-heading" className="disc-title">
              Find the field that <em className="ed-accent">moves you forward.</em>
            </h2>
          </div>
          <div className="disc-header__right">
            <p>
              Discover practical and professional learning opportunities across today&apos;s
              most relevant disciplines.
            </p>
            <button
              type="button"
              className="ed-link-btn"
              onClick={() => navigate("/courses")}
            >
              View full catalogue <Icon name="arrow" size={15} />
            </button>
          </div>
        </div>

        <div className="disc-grid">
          {enriched.map((cat, index) => {
            const isFeatured = index < 2;
            return (
              <motion.article
                key={cat.slug}
                className={`disc-card ${isFeatured ? "disc-card--lead" : ""}`}
                initial={reduce ? false : { opacity: 0, y: 18 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{
                  duration: reduce ? 0 : 0.55,
                  ease: EASE,
                  delay: reduce ? 0 : Math.min(index, 3) * 0.06,
                }}
              >
                <button
                  type="button"
                  className="disc-card__btn"
                  onClick={() => navigate(`/courses/${cat.slug}`)}
                >
                  <div className="disc-card__media">
                    <SafeImg
                      src={cat.image}
                      fallback={cat.fallbackImage}
                      alt={cat.name}
                    />
                    <span className="disc-card__shade" aria-hidden="true" />
                    {cat.count > 0 && (
                      <span className="disc-card__count">
                        {cat.count} {cat.count === 1 ? "Course" : "Courses"}
                      </span>
                    )}
                  </div>
                  <div className="disc-card__body">
                    <div className="disc-card__top">
                      <h3>{cat.name}</h3>
                      <span className="disc-card__arrow" aria-hidden="true">
                        <Icon name="arrow" size={16} />
                      </span>
                    </div>
                    <p>{cat.copy}</p>
                  </div>
                </button>
              </motion.article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
