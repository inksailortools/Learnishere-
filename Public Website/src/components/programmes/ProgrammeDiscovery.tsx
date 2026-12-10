import { useEffect, useMemo, useRef, useState } from "react";
import { motion, useReducedMotion, useScroll, useTransform } from "motion/react";
import { formatCoursePrice, type CommerceCourse } from "../../lib/commerce";
import {
  DEFAULT_PROGRAMME_FILTERS,
  getDisciplineVisual,
  getNumericPrice,
  getProgrammeImage,
  parseDurationWeeks,
  PROGRAMME_TYPES,
  type ProgrammeFilters,
} from "../../lib/programmes";
import { ABOUT_EASE, EditorialImageReveal, MaskedLine } from "../AboutMotion";
import { Icon } from "../SiteIcon";

type Navigate = (to: string) => void;

const HERO_IMAGE =
  "https://images.unsplash.com/photo-1522071820081-009f0129c71c?auto=format&fit=crop&w=1400&q=82";

export function scrollToSection(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  const top = el.getBoundingClientRect().top + window.scrollY - 88;
  window.scrollTo({ top, behavior: "smooth" });
}

/* ───────────────────────── 1. PROGRAMMES HERO ───────────────────────── */

export function ProgrammesHero({ totalCount }: { totalCount: number }) {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLElement | null>(null);
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ["start start", "end start"],
  });
  const imageY = useTransform(scrollYProgress, [0, 1], reduce ? [0, 0] : [0, 34]);

  return (
    <section
      ref={ref}
      className="ed-hero ed-hero--programmes-v2"
      aria-labelledby="programmes-hero-title"
    >
      <div className="ed-hero__bg" aria-hidden="true" />
      <div className="ed-hero__inner">
        <motion.div
          className="ed-masthead"
          initial={reduce ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: reduce ? 0 : 0.5, ease: ABOUT_EASE }}
        >
          <span className="ed-masthead__label">
            <span className="ed-masthead__dot" aria-hidden="true" />
            Career Accelerator Programmes
          </span>
          <span className="ed-masthead__rule" aria-hidden="true" />
          <span className="ed-masthead__meta">
            {totalCount > 0 ? (
              <>
                <strong>{String(totalCount).padStart(2, "0")}</strong> published programmes
              </>
            ) : (
              "Structured Professional Pathways"
            )}
          </span>
        </motion.div>

        <div className="pr-hero-grid">
          <div>
            <motion.p
              className="ed-eyebrow"
              initial={reduce ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: reduce ? 0 : 0.5, delay: reduce ? 0 : 0.06 }}
            >
              Career Accelerator Programmes
            </motion.p>

            <h1 id="programmes-hero-title" className="ab-hero-title">
              <MaskedLine delay={0.1}>Build capability.</MaskedLine>
              <MaskedLine delay={0.2}>
                Move your career <em className="ed-accent">forward.</em>
              </MaskedLine>
            </h1>

            <motion.p
              className="ed-lede"
              initial={reduce ? false : { opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{
                duration: reduce ? 0 : 0.65,
                ease: ABOUT_EASE,
                delay: reduce ? 0 : 0.28,
              }}
            >
              Structured professional learning designed around practical skills,
              meaningful application and your next chapter.
            </motion.p>

            <motion.div
              className="ed-actions"
              initial={reduce ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{
                duration: reduce ? 0 : 0.6,
                ease: ABOUT_EASE,
                delay: reduce ? 0 : 0.36,
              }}
            >
              <button
                type="button"
                className="ed-btn-primary"
                onClick={() => scrollToSection("programme-catalogue")}
              >
                <span>Explore Programmes</span>
                <span className="ed-btn-primary__icon" aria-hidden="true">
                  <Icon name="arrow" size={16} />
                </span>
              </button>
              <button
                type="button"
                className="ed-btn-secondary"
                onClick={() => scrollToSection("programme-finder")}
              >
                <span className="ed-btn-secondary__ring" aria-hidden="true">
                  <Icon name="search" size={13} />
                </span>
                <span>Find My Programme</span>
              </button>
            </motion.div>
          </div>

          <motion.figure className="pr-hero-figure" style={{ y: imageY }}>
            <EditorialImageReveal
              eager
              src={HERO_IMAGE}
              alt="Professionals collaborating on an applied learning project in natural daylight"
              className="pr-hero-frame"
            />
            <figcaption className="ab-hero-caption">
              <span className="ab-hero-caption__index">01</span>
              <span>
                Structured pathways with published curriculum, fees, and completion
                requirements.
              </span>
            </figcaption>
          </motion.figure>
        </div>
      </div>
    </section>
  );
}

/* ───────────────────────── 2. EDUCATIONAL TRANSPARENCY STRIP ───────────────────────── */

export function ProgrammeTrustStrip({
  totalCount,
  disciplinesCount,
}: {
  totalCount: number;
  disciplinesCount: number;
}) {
  const items = [
    {
      label: "Structured Learning Pathways",
      value:
        totalCount > 0
          ? `${totalCount} published ${totalCount === 1 ? "programme" : "programmes"}`
          : "Diploma, Master's-level & Certification",
    },
    {
      label: "Disciplines Covered",
      value:
        disciplinesCount > 0
          ? `${disciplinesCount} active subject areas`
          : "Cross-functional professional tracks",
    },
    {
      label: "Transparent Programme Fees",
      value: "Published upfront before enrolment",
    },
    {
      label: "Clear Completion Criteria",
      value: "Requirements stated per programme",
    },
  ];

  return (
    <section className="pr-trust-strip" aria-label="Educational transparency overview">
      <div className="ab-inner">
        <dl className="pr-trust-grid">
          {items.map((item) => (
            <div key={item.label} className="pr-trust-item">
              <dt>{item.label}</dt>
              <dd>{item.value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

/* ───────────────────────── 3. PROGRAMME PATHWAY SELECTOR ───────────────────────── */

const PATHWAY_DEFINITIONS = [
  {
    type: "Diploma" as const,
    title: "Diploma Programmes",
    image:
      "https://images.unsplash.com/photo-1517048676732-d65bc937f952?auto=format&fit=crop&w=1000&q=82",
    description:
      "Comprehensive, multi-module pathways built for learners seeking broad, applied capability across a core discipline.",
    learnerProfile: "Career switchers & professionals building foundational depth",
    learningDepth: "Extended multi-module curriculum with applied projects",
    credentialNote:
      "Awarded as a LearnIsphere Diploma upon meeting published completion requirements.",
  },
  {
    type: "Master's" as const,
    title: "Master's-Level Training",
    image:
      "https://images.unsplash.com/photo-1573497491208-6b1acb260507?auto=format&fit=crop&w=1000&q=82",
    description:
      "Advanced professional training focused on deeper specialisation, strategic problem-solving, and senior practice.",
    learnerProfile: "Experienced practitioners advancing into specialised roles",
    learningDepth: "Advanced analytical & architectural coursework",
    credentialNote:
      "Professional training programme; award and recognition details are stated individually (not an accredited academic degree unless explicitly verified).",
  },
  {
    type: "Certification" as const,
    title: "Professional Certifications",
    image:
      "https://images.unsplash.com/photo-1542744173-8e7e53415bb0?auto=format&fit=crop&w=1000&q=82",
    description:
      "Focused preparation and structured assessment around a clearly defined professional skill area or enterprise toolset.",
    learnerProfile: "Working professionals validating targeted capability",
    learningDepth: "Focused, role-relevant modules & assessments",
    credentialNote:
      "Certificate eligibility and assessment requirements are specified on each programme page.",
  },
];

export function ProgrammePathwaySelector({
  programmes,
  activeType,
  onSelectType,
}: {
  programmes: CommerceCourse[];
  activeType: string;
  onSelectType: (type: string) => void;
}) {
  return (
    <section className="ab-section ab-ivory" aria-labelledby="pathway-selector-title">
      <div className="ab-inner">
        <div className="ab-section-head ab-section-head--ivory">
          <div>
            <p className="ab-eyebrow ab-eyebrow--ivory">Programme Pathways</p>
            <h2 id="pathway-selector-title" className="ab-h2 ab-h2--ivory">
              Different ambitions. Different pathways.
            </h2>
          </div>
          <p className="pr-head-copy--ivory">
            Choose the depth and structure that match where you are in your career—every
            pathway publishes its exact scope and completion criteria.
          </p>
        </div>

        <div className="pr-pathway-grid">
          {PATHWAY_DEFINITIONS.map((pw) => {
            const count = programmes.filter(
              (c) => (c.type || "").toLowerCase() === pw.type.toLowerCase(),
            ).length;
            const isAvailable = count > 0;
            const isSelected = activeType === pw.type;

            return (
              <article
                key={pw.type}
                className={`pr-pathway-card ${isSelected ? "is-selected" : ""}`}
              >
                <div className="pr-pathway-card__media">
                  <img src={pw.image} alt={pw.title} loading="lazy" decoding="async" />
                  <span className="pr-pathway-card__status">
                    {isAvailable
                      ? `${count} ${count === 1 ? "programme" : "programmes"} available`
                      : "Currently in curation"}
                  </span>
                </div>

                <div className="pr-pathway-card__body">
                  <h3>{pw.title}</h3>
                  <p className="pr-pathway-card__desc">{pw.description}</p>

                  <dl className="pr-pathway-card__meta">
                    <div>
                      <dt>Intended for</dt>
                      <dd>{pw.learnerProfile}</dd>
                    </div>
                    <div>
                      <dt>Depth</dt>
                      <dd>{pw.learningDepth}</dd>
                    </div>
                    <div>
                      <dt>Credential</dt>
                      <dd>{pw.credentialNote}</dd>
                    </div>
                  </dl>

                  <div className="pr-pathway-card__foot">
                    {isAvailable ? (
                      <button
                        type="button"
                        className="pr-pathway-btn"
                        onClick={() => {
                          onSelectType(pw.type);
                          scrollToSection("programme-catalogue");
                        }}
                      >
                        <span>Explore {pw.type}s</span>
                        <Icon name="arrow" size={14} />
                      </button>
                    ) : (
                      <span className="pr-pathway-unavailable">
                        No {pw.type} programmes published yet — explore Diploma or
                        Certification tracks.
                      </span>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}

/* ───────────────────────── 4. FILTER BAR & PROGRAMME CARDS ───────────────────────── */

export function ProgrammeCard({
  course,
  compared,
  compareFull,
  onToggleCompare,
  navigate,
}: {
  course: CommerceCourse;
  compared: boolean;
  compareFull: boolean;
  onToggleCompare: (course: CommerceCourse) => void;
  navigate: Navigate;
}) {
  const image = getProgrammeImage(course);
  const hasRealDiscount =
    course.price_available &&
    course.list_price &&
    course.selling_price &&
    Number(course.list_price) > Number(course.selling_price);

  return (
    <motion.article layout="position" className="pr-card">
      <div className="pr-card__media">
        <img
          src={image}
          alt={course.title}
          width={640}
          height={400}
          loading="lazy"
          decoding="async"
        />
        <span className="pr-card__type">{course.type}</span>
      </div>

      <div className="pr-card__body">
        <div className="pr-card__eyebrow">
          <span>{course.category}</span>
          {course.duration && (
            <>
              <span aria-hidden="true">·</span>
              <span>{course.duration}</span>
            </>
          )}
        </div>

        <h3 className="pr-card__title">{course.title}</h3>
        <p className="pr-card__desc">{course.overview || course.description}</p>

        <dl className="pr-card__specs">
          {(course.level || course.difficulty) && (
            <div>
              <dt>Level</dt>
              <dd>{course.level || course.difficulty}</dd>
            </div>
          )}
          <div>
            <dt>Format</dt>
            <dd>Online self-paced</dd>
          </div>
          <div>
            <dt>Credential</dt>
            <dd>{course.qualification || course.type}</dd>
          </div>
        </dl>

        <div className="pr-card__foot">
          <div className="pr-card__price">
            <small>Published fee</small>
            <div className="pr-card__price-row">
              <strong>
                {course.price_available
                  ? formatCoursePrice(
                      course.selling_price ?? course.price,
                      course.currency,
                    )
                  : "Price unavailable"}
              </strong>
              {hasRealDiscount && (
                <s>{formatCoursePrice(course.list_price, course.currency)}</s>
              )}
            </div>
          </div>

          <div className="pr-card__actions">
            <button
              type="button"
              className={`pr-compare-toggle ${compared ? "is-active" : ""}`}
              disabled={!compared && compareFull}
              onClick={() => onToggleCompare(course)}
              aria-pressed={compared}
              title={
                !compared && compareFull
                  ? "Maximum 3 programmes can be compared"
                  : compared
                  ? "Remove from comparison"
                  : "Add to compare"
              }
            >
              {compared ? "Comparing ✓" : "+ Compare"}
            </button>

            <button
              type="button"
              className="pr-view-btn"
              onClick={() => navigate(`/course/${course.slug}`)}
            >
              <span>View Programme</span>
              <Icon name="arrow" size={14} />
            </button>
          </div>
        </div>
      </div>
    </motion.article>
  );
}

export function ProgrammeCatalogue({
  programmes,
  loading,
  filters,
  onChangeFilters,
  onResetFilters,
  comparedSlugs,
  onToggleCompare,
  navigate,
}: {
  programmes: CommerceCourse[];
  loading: boolean;
  filters: ProgrammeFilters;
  onChangeFilters: (next: ProgrammeFilters) => void;
  onResetFilters: () => void;
  comparedSlugs: string[];
  onToggleCompare: (course: CommerceCourse) => void;
  navigate: Navigate;
}) {
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  const availableTypes = useMemo(
    () =>
      PROGRAMME_TYPES.filter((t) =>
        programmes.some((c) => (c.type || "").toLowerCase() === t.toLowerCase()),
      ),
    [programmes],
  );

  const disciplines = useMemo(
    () => Array.from(new Set(programmes.map((c) => c.category).filter(Boolean))).sort(),
    [programmes],
  );

  const levels = useMemo(
    () =>
      Array.from(
        new Set(programmes.map((c) => c.level || c.difficulty).filter(Boolean)),
      ),
    [programmes],
  );

  const hasDurations = useMemo(
    () => programmes.some((c) => parseDurationWeeks(c.duration) !== null),
    [programmes],
  );

  const hasPrices = useMemo(
    () => programmes.some((c) => getNumericPrice(c) !== null),
    [programmes],
  );

  const filtered = useMemo(() => {
    const query = filters.q.trim().toLowerCase();
    const list = programmes.filter((c) => {
      if (
        filters.type !== "All" &&
        (c.type || "").toLowerCase() !== filters.type.toLowerCase()
      ) {
        return false;
      }
      if (
        filters.discipline !== "All" &&
        c.category.toLowerCase() !== filters.discipline.toLowerCase()
      ) {
        return false;
      }
      if (filters.level !== "All") {
        const lvl = (c.level || c.difficulty || "").toLowerCase();
        if (lvl !== filters.level.toLowerCase()) return false;
      }
      if (filters.duration !== "All") {
        const weeks = parseDurationWeeks(c.duration);
        if (weeks === null) return false;
        if (filters.duration === "short" && weeks > 8) return false;
        if (filters.duration === "medium" && (weeks <= 8 || weeks > 16)) return false;
        if (filters.duration === "extended" && weeks <= 16) return false;
      }
      if (filters.budget !== "All") {
        const price = getNumericPrice(c);
        if (price === null) return false;
        if (filters.budget === "under10k" && price > 10000) return false;
        if (filters.budget === "under25k" && price > 25000) return false;
        if (filters.budget === "over25k" && price <= 25000) return false;
      }
      if (query) {
        const hay = `${c.title} ${c.category} ${c.description} ${c.overview} ${c.qualification}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });

    const sorted = [...list];
    if (filters.sort === "price_asc") {
      sorted.sort(
        (a, b) => (getNumericPrice(a) ?? Infinity) - (getNumericPrice(b) ?? Infinity),
      );
    } else if (filters.sort === "price_desc") {
      sorted.sort(
        (a, b) => (getNumericPrice(b) ?? -1) - (getNumericPrice(a) ?? -1),
      );
    } else if (filters.sort === "duration_asc") {
      sorted.sort(
        (a, b) =>
          (parseDurationWeeks(a.duration) ?? Infinity) -
          (parseDurationWeeks(b.duration) ?? Infinity),
      );
    } else if (filters.sort === "duration_desc") {
      sorted.sort(
        (a, b) =>
          (parseDurationWeeks(b.duration) ?? -1) -
          (parseDurationWeeks(a.duration) ?? -1),
      );
    }
    return sorted;
  }, [programmes, filters]);

  const activeFilterCount = [
    filters.q.trim() !== "",
    filters.type !== "All",
    filters.discipline !== "All",
    filters.level !== "All",
    filters.duration !== "All",
    filters.budget !== "All",
  ].filter(Boolean).length;

  useEffect(() => {
    if (!mobileFiltersOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileFiltersOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileFiltersOpen]);

  const setField = (key: keyof ProgrammeFilters, value: string) => {
    onChangeFilters({ ...filters, [key]: value });
  };

  const renderFilterControls = () => (
    <div className="pr-filter-controls">
      <label className="pr-search-field">
        <Icon name="search" size={15} />
        <input
          type="search"
          value={filters.q}
          onChange={(e) => setField("q", e.target.value)}
          placeholder="Search programme or subject…"
          aria-label="Search programmes by title or subject"
        />
      </label>

      {availableTypes.length > 0 && (
        <select
          value={filters.type}
          onChange={(e) => setField("type", e.target.value)}
          aria-label="Filter by programme type"
        >
          <option value="All">All Types</option>
          {availableTypes.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      )}

      {disciplines.length > 1 && (
        <select
          value={filters.discipline}
          onChange={(e) => setField("discipline", e.target.value)}
          aria-label="Filter by subject discipline"
        >
          <option value="All">All Disciplines</option>
          {disciplines.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
      )}

      {levels.length > 1 && (
        <select
          value={filters.level}
          onChange={(e) => setField("level", e.target.value)}
          aria-label="Filter by experience level"
        >
          <option value="All">All Levels</option>
          {levels.map((lvl) => (
            <option key={lvl} value={lvl}>
              {lvl}
            </option>
          ))}
        </select>
      )}

      {hasDurations && (
        <select
          value={filters.duration}
          onChange={(e) => setField("duration", e.target.value)}
          aria-label="Filter by duration"
        >
          <option value="All">Any Duration</option>
          <option value="short">Up to 8 weeks</option>
          <option value="medium">9–16 weeks</option>
          <option value="extended">16+ weeks</option>
        </select>
      )}

      {hasPrices && (
        <select
          value={filters.budget}
          onChange={(e) => setField("budget", e.target.value)}
          aria-label="Filter by price range"
        >
          <option value="All">Any Fee</option>
          <option value="under10k">Up to ₹10,000</option>
          <option value="under25k">Up to ₹25,000</option>
          <option value="over25k">Above ₹25,000</option>
        </select>
      )}

      <select
        value={filters.sort}
        onChange={(e) => setField("sort", e.target.value)}
        aria-label="Sort programmes"
      >
        <option value="featured">Sort: Featured</option>
        <option value="price_asc">Fee: Low to High</option>
        <option value="price_desc">Fee: High to Low</option>
        <option value="duration_asc">Duration: Shortest first</option>
        <option value="duration_desc">Duration: Longest first</option>
      </select>
    </div>
  );

  return (
    <section
      id="programme-catalogue"
      className="ab-section ab-forest"
      aria-labelledby="programme-catalogue-heading"
    >
      <div className="ab-inner">
        <div className="pr-catalogue-head">
          <div>
            <p className="ed-eyebrow">Published Catalogue</p>
            <h2 id="programme-catalogue-heading" className="ab-h2">
              Explore available <em className="ed-accent">programmes.</em>
            </h2>
          </div>

          <div className="pr-catalogue-meta">
            <p className="pr-result-count" aria-live="polite">
              {loading ? (
                "Loading published programmes…"
              ) : (
                <>
                  Showing <strong>{filtered.length}</strong> of{" "}
                  <strong>{programmes.length}</strong> programmes
                </>
              )}
            </p>
            {activeFilterCount > 0 && (
              <button
                type="button"
                className="pr-clear-btn"
                onClick={onResetFilters}
              >
                Clear filters ({activeFilterCount})
              </button>
            )}
          </div>
        </div>

        {/* Sticky Desktop Filter Toolbar */}
        <div className="pr-sticky-toolbar hidden md:block">
          {renderFilterControls()}
        </div>

        {/* Mobile Filter Trigger */}
        <div className="pr-mobile-bar md:hidden">
          <label className="pr-search-field flex-1">
            <Icon name="search" size={15} />
            <input
              type="search"
              value={filters.q}
              onChange={(e) => setField("q", e.target.value)}
              placeholder="Search programmes…"
              aria-label="Search programmes"
            />
          </label>
          <button
            type="button"
            className="pr-mobile-filter-btn"
            onClick={() => setMobileFiltersOpen(true)}
            aria-expanded={mobileFiltersOpen}
          >
            Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}
          </button>
        </div>

        {/* Accessible Mobile Filter Drawer */}
        {mobileFiltersOpen && (
          <div
            className="pr-drawer-backdrop md:hidden"
            role="dialog"
            aria-modal="true"
            aria-label="Programme filters"
            onClick={() => setMobileFiltersOpen(false)}
          >
            <div className="pr-drawer" onClick={(e) => e.stopPropagation()}>
              <div className="pr-drawer__head">
                <h3>Filter &amp; Sort Programmes</h3>
                <button
                  type="button"
                  onClick={() => setMobileFiltersOpen(false)}
                  aria-label="Close filters"
                >
                  <Icon name="close" size={18} />
                </button>
              </div>
              {renderFilterControls()}
              <div className="pr-drawer__foot">
                <button
                  type="button"
                  className="pr-clear-btn"
                  onClick={() => {
                    onResetFilters();
                    setMobileFiltersOpen(false);
                  }}
                >
                  Reset all
                </button>
                <button
                  type="button"
                  className="ed-btn-primary"
                  onClick={() => setMobileFiltersOpen(false)}
                >
                  <span>Show {filtered.length} results</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Results Grid */}
        {loading ? (
          <div className="prog-empty">Loading published programmes…</div>
        ) : filtered.length === 0 ? (
          <div className="prog-empty">
            <h3>No programmes match these filters</h3>
            <p>
              Try clearing one or more filters, or explore our full course catalogue and
              guidance options.
            </p>
            <div className="prog-empty__actions">
              {activeFilterCount > 0 && (
                <button
                  type="button"
                  className="ed-btn-primary"
                  onClick={() => onChangeFilters(DEFAULT_PROGRAMME_FILTERS)}
                >
                  <span>Clear All Filters</span>
                </button>
              )}
              <button
                type="button"
                className="ed-btn-secondary"
                onClick={() => navigate("/courses")}
              >
                <span>Browse All Courses</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="pr-grid">
            {filtered.map((course) => (
              <ProgrammeCard
                key={course.slug}
                course={course}
                compared={comparedSlugs.includes(course.slug)}
                compareFull={comparedSlugs.length >= 3}
                onToggleCompare={onToggleCompare}
                navigate={navigate}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
