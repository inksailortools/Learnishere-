import { useEffect, useRef } from "react";
import { motion, AnimatePresence, useReducedMotion } from "motion/react";
import { Icon } from "./SiteIcon";
import type { CommerceCourse } from "../lib/commerce";

type Navigate = (to: string) => void;

type MegaCat = { name: string; slug: string; short?: string; count?: number };

const PROGRAMMES_FEATURE_IMAGE =
  "https://images.unsplash.com/photo-1522071820081-009f0129c71c?auto=format&fit=crop&w=900&q=80";

const EASE = [0.22, 1, 0.36, 1] as const;

export function DesktopMegaMenu({
  openMenu,
  onClose,
  onKeepOpen,
  onScheduleClose,
  navigate,
  categories,
  courses,
}: {
  openMenu: "courses" | "programmes" | null;
  onClose: () => void;
  onKeepOpen: () => void;
  onScheduleClose: () => void;
  navigate: Navigate;
  categories: MegaCat[];
  courses: CommerceCourse[];
}) {
  const reduce = useReducedMotion();
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openMenu) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [openMenu, onClose]);

  const go = (to: string) => {
    onClose();
    navigate(to);
  };

  const featuredCourse =
    courses.find((c) => c.featured && c.purchasable) || courses[0] || null;

  return (
    <AnimatePresence>
      {openMenu && (
        <>
          {/* Opaque-toned backdrop scrim so hero headings never visually compete */}
          <motion.div
            key="mega-scrim"
            className="nav-mega-scrim"
            aria-hidden="true"
            initial={reduce ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduce ? 0 : 0.22 }}
            onClick={onClose}
          />

          <motion.div
            key={`mega-${openMenu}`}
            ref={panelRef}
            role="region"
            aria-label={
              openMenu === "programmes"
                ? "Programmes navigation menu"
                : "Courses navigation menu"
            }
            className="nav-mega-panel"
            onMouseEnter={onKeepOpen}
            onMouseLeave={onScheduleClose}
            initial={reduce ? false : { opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: -6 }}
            transition={{ duration: reduce ? 0 : 0.24, ease: EASE }}
          >
            <div className="nav-mega-inner">
              {openMenu === "programmes" ? (
                <div className="nav-mega-grid nav-mega-grid--programmes-compact">
                  {/* Focused Programmes List */}
                  <div className="nav-mega-col">
                    <div className="nav-mega-head">
                      <p className="nav-mega-kicker">Career Accelerator Programmes</p>
                      <button
                        type="button"
                        className="ed-link-btn"
                        onClick={() => go("/programmes")}
                      >
                        View All <Icon name="arrow" size={14} />
                      </button>
                    </div>
                    <ul className="nav-mega-list nav-mega-list--bordered">
                      <li>
                        <button type="button" onClick={() => go("/programmes")}>
                          <strong>Professional Diploma Programmes</strong>
                          <span>Extended applied learning for deep role readiness</span>
                        </button>
                      </li>
                      <li>
                        <button type="button" onClick={() => go("/programmes")}>
                          <strong>Master&apos;s-Level Professional Training</strong>
                          <span>Advanced pathways with individual award details</span>
                        </button>
                      </li>
                      <li>
                        <button type="button" onClick={() => go("/programmes")}>
                          <strong>Professional Certifications</strong>
                          <span>Focused preparation around defined areas of practice</span>
                        </button>
                      </li>
                    </ul>
                  </div>

                  {/* Featured Editorial Spotlight */}
                  <div className="nav-mega-feature">
                    <div className="nav-mega-feature__media">
                      <img
                        src={PROGRAMMES_FEATURE_IMAGE}
                        alt="Learners collaborating in a structured cohort"
                        loading="lazy"
                      />
                      <span className="nav-mega-feature__shade" aria-hidden="true" />
                      <span className="nav-mega-feature__tag">Flagship Track</span>
                    </div>
                    <div className="nav-mega-feature__body">
                      <h3>Build skills for the next stage of your career.</h3>
                      <p>
                        Explore structured professional programmes crafted around real projects and
                        verifiable outcomes.
                      </p>
                      <button
                        type="button"
                        className="ed-link-btn"
                        onClick={() => go("/programmes")}
                      >
                        Explore Programmes <Icon name="arrow" size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="nav-mega-grid nav-mega-grid--courses">
                  <div className="nav-mega-col nav-mega-col--wide">
                    <div className="nav-mega-head">
                      <p className="nav-mega-kicker">Explore by Discipline</p>
                      <button
                        type="button"
                        className="ed-link-btn"
                        onClick={() => go("/courses")}
                      >
                        All Courses <Icon name="arrow" size={14} />
                      </button>
                    </div>
                    <div className="nav-mega-disciplines">
                      {categories.slice(0, 10).map((cat) => (
                        <button
                          key={cat.slug}
                          type="button"
                          className="nav-mega-discipline"
                          onClick={() => go(`/courses/${cat.slug}`)}
                        >
                          <span className="nav-mega-discipline__name">{cat.name}</span>
                          {typeof cat.count === "number" && cat.count > 0 && (
                            <span className="nav-mega-discipline__count">
                              {String(cat.count).padStart(2, "0")}
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="nav-mega-feature">
                    <div className="nav-mega-feature__media">
                      <img
                        src={
                          featuredCourse?.image ||
                          "https://images.unsplash.com/photo-1515378791036-0648a3ef77b2?auto=format&fit=crop&w=900&q=80"
                        }
                        alt={featuredCourse?.title || "Featured LearnIsphere course"}
                        loading="lazy"
                      />
                      <span className="nav-mega-feature__shade" aria-hidden="true" />
                      <span className="nav-mega-feature__tag">
                        {featuredCourse?.category || "Course Catalogue"}
                      </span>
                    </div>
                    <div className="nav-mega-feature__body">
                      <h3>
                        {featuredCourse?.title ||
                          "Find the learning that fits your next move."}
                      </h3>
                      <p>
                        {featuredCourse?.description ||
                          "Compare published course outcomes, duration, and curriculum across all disciplines."}
                      </p>
                      <button
                        type="button"
                        className="ed-link-btn"
                        onClick={() =>
                          go(featuredCourse ? `/course/${featuredCourse.slug}` : "/courses")
                        }
                      >
                        {featuredCourse ? "View Course" : "Browse Catalogue"}{" "}
                        <Icon name="arrow" size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}

export function MobileNavDrawer({
  open,
  onClose,
  navigate,
  categories,
  loggedIn,
}: {
  open: boolean;
  onClose: () => void;
  navigate: Navigate;
  categories: MegaCat[];
  loggedIn: boolean;
}) {
  const reduce = useReducedMotion();

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const go = (to: string) => {
    onClose();
    navigate(to);
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-label="Mobile navigation"
          className="nav-mobile-drawer lg:hidden"
          initial={reduce ? false : { opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reduce ? { opacity: 0 } : { opacity: 0, y: -8 }}
          transition={{ duration: reduce ? 0 : 0.22, ease: EASE }}
        >
          <div className="nav-mobile-drawer__group">
            <p className="nav-mega-kicker">Programmes &amp; Pathways</p>
            <button type="button" onClick={() => go("/programmes")}>
              Career Accelerator Programmes
            </button>
            <button type="button" onClick={() => go("/bundles")}>
              Course Bundles
            </button>
            <button type="button" onClick={() => go("/short-courses")}>
              Short Courses
            </button>
            <button type="button" onClick={() => go("/courses")}>
              Full Course Catalogue
            </button>
          </div>

          <div className="nav-mobile-drawer__group">
            <p className="nav-mega-kicker">Disciplines</p>
            <div className="nav-mobile-drawer__chips">
              {categories.slice(0, 8).map((cat) => (
                <button
                  key={cat.slug}
                  type="button"
                  onClick={() => go(`/courses/${cat.slug}`)}
                >
                  {cat.name}
                </button>
              ))}
            </div>
          </div>

          <div className="nav-mobile-drawer__group">
            <p className="nav-mega-kicker">Resources &amp; Platform</p>
            <button type="button" onClick={() => go("/resources")}>
              The LearnIsphere Journal
            </button>
            <button type="button" onClick={() => go("/about")}>
              About LearnIsphere
            </button>
            <button type="button" onClick={() => go("/contact")}>
              Speak With an Advisor
            </button>
          </div>

          {!loggedIn && (
            <div className="nav-mobile-drawer__footer">
              <button
                type="button"
                className="ed-btn-primary w-full justify-between"
                onClick={() => go("/login")}
              >
                <span>Log in to LearnIsphere</span>
                <span className="ed-btn-primary__icon" aria-hidden="true">
                  <Icon name="arrow" size={16} />
                </span>
              </button>
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
