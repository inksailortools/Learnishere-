import { useMemo, useRef, useState, type ReactNode } from "react";
import {
  motion,
  useReducedMotion,
  useScroll,
  useTransform,
  type Variants,
} from "motion/react";
import { formatCoursePrice, type CommerceCourse, type PublicBundle } from "../lib/commerce";
import { Icon } from "./SiteIcon";

type Navigate = (to: string) => void;

/* Art-direction imagery (editorial photography, not course data). */
const SKILLS_MAIN_IMAGE =
  "https://images.unsplash.com/photo-1515378791036-0648a3ef77b2?auto=format&fit=crop&w=1400&q=80";
const SKILLS_ASIDE_IMAGE =
  "https://images.unsplash.com/photo-1456513080510-7bf3a84b82f8?auto=format&fit=crop&w=700&q=80";
const PATHS_FALLBACK_IMAGE =
  "https://images.unsplash.com/photo-1523240795612-9a054b0db644?auto=format&fit=crop&w=1400&q=80";

const EASE = [0.22, 1, 0.36, 1] as const;

function useHeroMotion() {
  const reduce = useReducedMotion();
  const container: Variants = {
    hidden: {},
    show: { transition: { staggerChildren: reduce ? 0 : 0.09, delayChildren: reduce ? 0 : 0.12 } },
  };
  const item: Variants = {
    hidden: reduce ? { opacity: 1 } : { opacity: 0, y: 18 },
    show: { opacity: 1, y: 0, transition: { duration: reduce ? 0 : 0.7, ease: EASE } },
  };
  const visual: Variants = {
    hidden: reduce ? { opacity: 1 } : { opacity: 0, scale: 0.975 },
    show: {
      opacity: 1,
      scale: 1,
      transition: { duration: reduce ? 0 : 1, ease: EASE, delay: reduce ? 0 : 0.35 },
    },
  };
  const glow: Variants = {
    hidden: { opacity: reduce ? 1 : 0 },
    show: { opacity: 1, transition: { duration: reduce ? 0 : 1.4, ease: "easeOut" } },
  };
  return { reduce, container, item, visual, glow };
}

function scrollToId(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  const top = el.getBoundingClientRect().top + window.scrollY - 88;
  window.scrollTo({ top, behavior: "smooth" });
}

function SafeImage({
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
  const [current, setCurrent] = useState(src || fallback);
  return (
    <img
      src={current}
      alt={alt}
      className={className}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      onError={() => {
        if (current !== fallback) setCurrent(fallback);
      }}
    />
  );
}

function HeroButtons({
  primary,
  secondary,
}: {
  primary: { label: string; onClick: () => void };
  secondary: { label: string; onClick: () => void };
}) {
  return (
    <div className="ed-actions">
      <button type="button" className="ed-btn-primary" onClick={primary.onClick}>
        <span>{primary.label}</span>
        <span className="ed-btn-primary__icon" aria-hidden="true">
          <Icon name="arrow" size={16} />
        </span>
      </button>
      <button type="button" className="ed-btn-secondary" onClick={secondary.onClick}>
        <span className="ed-btn-secondary__ring" aria-hidden="true">
          <svg viewBox="0 0 16 16" width="12" height="12" fill="none">
            <path
              d="M8 3v10m0 0 4-4m-4 4-4-4"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
        <span>{secondary.label}</span>
      </button>
    </div>
  );
}

function Masthead({ left, right }: { left: string; right: ReactNode }) {
  return (
    <div className="ed-masthead">
      <span className="ed-masthead__label">
        <span className="ed-masthead__dot" aria-hidden="true" />
        {left}
      </span>
      <span className="ed-masthead__rule" aria-hidden="true" />
      <span className="ed-masthead__meta">{right}</span>
    </div>
  );
}

/* ───────────────────────── SHORT COURSES — "The Skills Editorial" ───────────────────────── */

export function ShortCoursesHero({
  courses,
  fallbackTracks,
  navigate,
  listId,
  stepsId,
}: {
  courses: CommerceCourse[];
  fallbackTracks: string[];
  navigate: Navigate;
  listId: string;
  stepsId: string;
}) {
  const { reduce, container, item, visual, glow } = useHeroMotion();
  const sectionRef = useRef<HTMLElement | null>(null);
  const { scrollYProgress } = useScroll({
    target: sectionRef,
    offset: ["start start", "end start"],
  });
  const imageY = useTransform(scrollYProgress, [0, 1], reduce ? [0, 0] : [0, 56]);
  const panelY = useTransform(scrollYProgress, [0, 1], reduce ? [0, 0] : [0, -28]);

  const featured = useMemo(
    () =>
      courses.find((c) => c.featured && c.purchasable) ||
      courses.find((c) => c.purchasable) ||
      courses[0],
    [courses],
  );

  const tracks = useMemo(() => {
    const fromData = Array.from(new Set(courses.map((c) => c.category).filter(Boolean)));
    return (fromData.length ? fromData : fallbackTracks).slice(0, 3);
  }, [courses, fallbackTracks]);

  const count = courses.length;

  return (
    <>
      <section ref={sectionRef} className="ed-hero ed-hero--skills" aria-labelledby="short-hero-title">
        <motion.div
          className="ed-hero__bg"
          aria-hidden="true"
          variants={glow}
          initial="hidden"
          animate="show"
        />

        <motion.div className="ed-hero__inner" variants={container} initial="hidden" animate="show">
          <motion.div variants={item}>
            <Masthead
              left="Short Courses"
              right={
                count > 0 ? (
                  <>
                    <strong>{String(count).padStart(2, "0")}</strong> focused courses available
                  </>
                ) : (
                  "Explore your next skill"
                )
              }
            />
          </motion.div>

          <div className="ed-hero__grid ed-hero__grid--skills">
            <div className="ed-copy">
              <motion.p variants={item} className="ed-eyebrow">
                Explore your next skill
              </motion.p>
              <motion.h1 variants={item} id="short-hero-title" className="ed-title">
                <span className="ed-title__line">Targeted skills,</span>
                <span className="ed-title__line">
                  built for <em className="ed-accent">momentum.</em>
                </span>
              </motion.h1>
              <motion.p variants={item} className="ed-lede">
                Focused courses that teach one practical skill at a time — with clear learning
                outcomes, published pricing and lessons designed to be applied right away.
              </motion.p>
              <motion.div variants={item}>
                <HeroButtons
                  primary={{ label: "Explore Short Courses", onClick: () => scrollToId(listId) }}
                  secondary={{ label: "How It Works", onClick: () => scrollToId(stepsId) }}
                />
              </motion.div>

              <motion.dl variants={item} className="ed-facts">
                {[
                  ["Practical learning", "Built around real tasks"],
                  ["Focused curriculum", "Only what the skill needs"],
                  ["Flexible pace", "Learn around your schedule"],
                ].map(([title, copy], idx) => (
                  <div key={title} className="ed-facts__item">
                    <dt>
                      <span className="ed-facts__num">0{idx + 1}</span>
                      {title}
                    </dt>
                    <dd>{copy}</dd>
                  </div>
                ))}
              </motion.dl>
            </div>

            <motion.div variants={visual} className="ed-skills-visual">
              <figure className="ed-skills-visual__main">
                <motion.div className="ed-parallax" style={{ y: imageY }}>
                  <SafeImage
                    eager
                    src={SKILLS_MAIN_IMAGE}
                    fallback={SKILLS_ASIDE_IMAGE}
                    alt="A learner working through a focused online lesson"
                  />
                </motion.div>
                <span className="ed-skills-visual__shade" aria-hidden="true" />
                <span className="ed-fig-label">Fig. 01</span>
                {tracks.length > 0 && (
                  <ul className="ed-track-labels" aria-label="Skill tracks">
                    {tracks.map((t) => (
                      <li key={t}>{t}</li>
                    ))}
                  </ul>
                )}
              </figure>

              <figure className="ed-skills-visual__aside" aria-hidden="true">
                <SafeImage src={SKILLS_ASIDE_IMAGE} fallback={SKILLS_MAIN_IMAGE} alt="" />
              </figure>

              <motion.aside className="ed-course-panel" style={{ y: panelY }}>
                {featured ? (
                  <>
                    <div className="ed-course-panel__head">
                      <span>Featured short course</span>
                      {featured.category && <span className="ed-chip">{featured.category}</span>}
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
                        <small>Course fee</small>
                        <strong>
                          {featured.price_available
                            ? formatCoursePrice(featured.selling_price ?? featured.price, featured.currency)
                            : "Price on request"}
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
                      <span>Popular skill tracks</span>
                    </div>
                    <ol className="ed-course-panel__list">
                      {fallbackTracks.slice(0, 4).map((t, i) => (
                        <li key={t}>
                          <span>0{i + 1}</span>
                          {t}
                        </li>
                      ))}
                    </ol>
                  </>
                )}
              </motion.aside>

              <figcaption className="ed-caption">
                Learning designed around practice, not theory alone.
              </figcaption>
            </motion.div>
          </div>
        </motion.div>
      </section>

      <section id={stepsId} className="ed-steps" aria-label="How short courses work">
        <div className="ed-steps__inner">
          {[
            ["Choose one skill", "Pick a course mapped to a specific, in-demand capability."],
            ["Learn in focused sprints", "Short modules, guided practice and clear checkpoints."],
            ["Apply it at work", "Finish with outcomes you can use and evidence you can share."],
          ].map(([title, copy], idx) => (
            <motion.article
              key={title}
              className="ed-steps__item"
              initial={reduce ? false : { opacity: 0, y: 16 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.4 }}
              transition={{ duration: 0.6, ease: EASE, delay: reduce ? 0 : idx * 0.08 }}
            >
              <span className="ed-steps__num">0{idx + 1}</span>
              <div>
                <h3>{title}</h3>
                <p>{copy}</p>
              </div>
            </motion.article>
          ))}
        </div>
      </section>
    </>
  );
}

/* ───────────────────────── COURSE BUNDLES — "Curated Learning Paths" ───────────────────────── */

const PATH_STRUCTURE = [
  ["Foundations", "Core concepts and vocabulary"],
  ["Applied practice", "Guided exercises on real tasks"],
  ["Specialisation", "Deeper tools for your focus area"],
  ["Capstone", "Bring every skill together"],
];

export function BundlesHero({
  bundles,
  loaded,
  navigate,
  listId,
  pathsId,
}: {
  bundles: PublicBundle[];
  loaded: boolean;
  navigate: Navigate;
  listId: string;
  pathsId: string;
}) {
  const { reduce, container, item, visual, glow } = useHeroMotion();
  const sectionRef = useRef<HTMLElement | null>(null);
  const { scrollYProgress } = useScroll({
    target: sectionRef,
    offset: ["start start", "end start"],
  });
  const coverY = useTransform(scrollYProgress, [0, 1], reduce ? [0, 0] : [0, 48]);

  const featured = useMemo(
    () => bundles.find((b) => b.featured) || bundles[0] || null,
    [bundles],
  );
  const steps = featured?.courses?.slice(0, 4) ?? [];
  const extra = featured ? Math.max(0, (featured.courses_count || 0) - steps.length) : 0;
  const coverImage =
    featured?.banner_image_url ||
    featured?.thumbnail_url ||
    featured?.courses?.[0]?.cover_image_url ||
    PATHS_FALLBACK_IMAGE;
  const hasSaving =
    !!featured && Number(featured.original_total) > Number(featured.selling_price || 0);

  return (
    <>
      <section ref={sectionRef} className="ed-hero ed-hero--paths" aria-labelledby="bundles-hero-title">
        <motion.div
          className="ed-hero__bg"
          aria-hidden="true"
          variants={glow}
          initial="hidden"
          animate="show"
        />

        <motion.div className="ed-hero__inner" variants={container} initial="hidden" animate="show">
          <motion.div variants={item}>
            <Masthead
              left="Course Bundles"
              right={
                loaded && bundles.length > 0 ? (
                  <>
                    <strong>{String(bundles.length).padStart(2, "0")}</strong> curated learning paths
                  </>
                ) : (
                  "Curated learning packages"
                )
              }
            />
          </motion.div>

          <div className="ed-hero__grid ed-hero__grid--paths">
            <div className="ed-copy">
              <motion.p variants={item} className="ed-eyebrow">
                Curated learning packages
              </motion.p>
              <motion.h1 variants={item} id="bundles-hero-title" className="ed-title ed-title--paths">
                <span className="ed-title__line">Build skills that</span>
                <span className="ed-title__line">
                  work better <em className="ed-accent">together.</em>
                </span>
              </motion.h1>
              <motion.p variants={item} className="ed-lede">
                Bundles combine complementary courses into one structured learning path — each
                course builds on the last, with a single enrolment and bundle pricing.
              </motion.p>
              <motion.div variants={item}>
                <HeroButtons
                  primary={{ label: "Explore Learning Bundles", onClick: () => scrollToId(listId) }}
                  secondary={{ label: "Discover Learning Paths", onClick: () => scrollToId(pathsId) }}
                />
              </motion.div>

              <motion.ul variants={item} className="ed-ledger">
                {[
                  ["Structured progression", "Courses sequenced from fundamentals to mastery"],
                  ["Bundle pricing", "One price for the complete path"],
                  ["One enrolment", "Access every included course together"],
                ].map(([title, copy]) => (
                  <li key={title}>
                    <strong>{title}</strong>
                    <span>{copy}</span>
                  </li>
                ))}
              </motion.ul>
            </div>

            <motion.div variants={visual} className="ed-path-visual">
              <figure className="ed-path-cover">
                <motion.div className="ed-parallax" style={{ y: coverY }}>
                  <SafeImage
                    key={coverImage}
                    eager
                    src={coverImage}
                    fallback={PATHS_FALLBACK_IMAGE}
                    alt={featured ? featured.name : "Learners studying together"}
                  />
                </motion.div>
                <span className="ed-path-cover__shade" aria-hidden="true" />
                {featured?.badge_label || featured?.featured ? (
                  <span className="ed-chip ed-chip--solid ed-path-cover__badge">
                    {featured.badge_label || "Featured"}
                  </span>
                ) : null}
                <figcaption className="ed-path-cover__caption">
                  <span>{featured ? "Featured bundle" : "Curated learning paths"}</span>
                  <strong>{featured ? featured.name : "Courses designed to be taken together"}</strong>
                  {featured && (
                    <em>
                      {featured.courses_count} {featured.courses_count === 1 ? "course" : "courses"}
                      {featured.discount_percent > 0 ? ` · Save ${featured.discount_percent}%` : ""}
                    </em>
                  )}
                </figcaption>
              </figure>

              <div className={`ed-path-panel ${!loaded ? "is-loading" : ""}`}>
                <div className="ed-path-panel__head">
                  <span>{featured && steps.length ? "Inside this bundle" : "How a bundle is structured"}</span>
                  <span className="ed-path-panel__count">
                    {featured && steps.length
                      ? `${String(featured.courses_count).padStart(2, "0")} courses`
                      : "04 stages"}
                  </span>
                </div>

                <ol className="ed-path-steps">
                  {featured && steps.length
                    ? steps.map((c, idx) => (
                        <li key={c.id} className="ed-path-step">
                          <span className="ed-path-step__node">{idx + 1}</span>
                          <span className="ed-path-step__thumb">
                            {c.cover_image_url ? (
                              <img src={c.cover_image_url} alt="" loading="lazy" />
                            ) : (
                              <span aria-hidden="true">{c.title.charAt(0)}</span>
                            )}
                          </span>
                          <span className="ed-path-step__text">
                            <strong>{c.title}</strong>
                            <small>
                              {[c.category, c.duration].filter(Boolean).join(" · ") || "Included course"}
                            </small>
                          </span>
                        </li>
                      ))
                    : PATH_STRUCTURE.map(([title, copy], idx) => (
                        <li key={title} className="ed-path-step">
                          <span className="ed-path-step__node">{idx + 1}</span>
                          <span className="ed-path-step__text">
                            <strong>{title}</strong>
                            <small>{copy}</small>
                          </span>
                        </li>
                      ))}
                </ol>
                {extra > 0 && steps.length > 0 && (
                  <p className="ed-path-panel__more">+ {extra} more included</p>
                )}

                <div className="ed-path-panel__foot">
                  {featured ? (
                    <>
                      <div className="ed-course-panel__price">
                        <small>Bundle price</small>
                        <strong>{formatCoursePrice(featured.selling_price, featured.currency)}</strong>
                        {hasSaving && (
                          <s>{formatCoursePrice(featured.original_total, featured.currency)}</s>
                        )}
                      </div>
                      <button
                        type="button"
                        className="ed-link-btn"
                        onClick={() => navigate(`/bundle/${featured.slug}`)}
                      >
                        View bundle <Icon name="arrow" size={14} />
                      </button>
                    </>
                  ) : (
                    <>
                      <div className="ed-course-panel__price">
                        <small>{loaded ? "New paths in curation" : "Loading bundles"}</small>
                        <strong>{loaded ? "Browse courses" : "—"}</strong>
                      </div>
                      {loaded && (
                        <button type="button" className="ed-link-btn" onClick={() => navigate("/courses")}>
                          All courses <Icon name="arrow" size={14} />
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            </motion.div>
          </div>
        </motion.div>
      </section>

      <section id={pathsId} className="ed-journey" aria-label="How learning paths work">
        <div className="ed-journey__inner">
          <div className="ed-journey__intro">
            <p className="ed-eyebrow">Learning paths</p>
            <h2>
              One path, <em className="ed-accent">four</em> deliberate stages.
            </h2>
          </div>
          <ol className="ed-journey__track">
            {PATH_STRUCTURE.map(([title, copy], idx) => (
              <motion.li
                key={title}
                initial={reduce ? false : { opacity: 0, y: 14 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.5 }}
                transition={{ duration: 0.6, ease: EASE, delay: reduce ? 0 : idx * 0.08 }}
              >
                <span className="ed-journey__node" aria-hidden="true" />
                <span className="ed-journey__num">Stage 0{idx + 1}</span>
                <strong>{title}</strong>
                <p>{copy}</p>
              </motion.li>
            ))}
          </ol>
        </div>
      </section>
    </>
  );
}
