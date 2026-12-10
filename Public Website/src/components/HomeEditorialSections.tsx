import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { faqs, instructors } from "../data";
import type { CommerceCourse } from "../lib/commerce";
import { isProgrammeCourse, parseDurationWeeks } from "../lib/programmes";
import { ABOUT_EASE } from "./AboutMotion";

type NavigateFn = (to: string) => void;

type ToolkitDiscipline = {
  id: string;
  label: string;
  eyebrow: string;
  summary: string;
  matchKeywords: string[];
  tools: { name: string; role: string }[];
  pathwayNote: string;
};

const TOOLKIT_DISCIPLINES: ToolkitDiscipline[] = [
  {
    id: "ai-automation",
    label: "AI & Automation",
    eyebrow: "INTELLIGENT WORKFLOWS",
    summary:
      "Design practical AI-assisted workflows, prompt architectures, and automation pipelines that solve real operational problems.",
    matchKeywords: ["ai", "automation", "genai", "prompt", "machine"],
    tools: [
      { name: "Prompt Engineering", role: "Structured reasoning & evaluation" },
      { name: "Workflow Automation", role: "API triggers & multi-step agents" },
      { name: "Python & APIs", role: "Custom scripting & integration" },
      { name: "LLM Evaluation", role: "Reliability & output guardrails" },
      { name: "Knowledge Retrieval", role: "Grounded document workflows" },
      { name: "No-Code Orchestration", role: "Rapid business process automation" },
    ],
    pathwayNote: "Applied in short courses and career accelerator tracks.",
  },
  {
    id: "web-development",
    label: "Web Development",
    eyebrow: "MODERN ENGINEERING",
    summary:
      "Build responsive, accessible, production-ready web applications with clean architecture and modern frontend-to-backend tooling.",
    matchKeywords: ["web", "react", "wordpress", "frontend", "javascript"],
    tools: [
      { name: "Semantic HTML & CSS", role: "Accessible layout foundations" },
      { name: "TypeScript & React", role: "Component architecture & state" },
      { name: "REST & APIs", role: "Data fetching & integration" },
      { name: "WordPress CMS", role: "Structured publishing & themes" },
      { name: "Git & Workflows", role: "Version control & code review" },
      { name: "Web Performance", role: "Core vitals & responsive QA" },
    ],
    pathwayNote: "Hands-on builds with portfolio-ready deliverables.",
  },
  {
    id: "ui-ux-design",
    label: "UI/UX & Product Design",
    eyebrow: "HUMAN-CENTRED SYSTEMS",
    summary:
      "Move from user research and wireframes to cohesive design systems and interactive prototypes ready for engineering handoff.",
    matchKeywords: ["ui", "ux", "design", "product", "figma"],
    tools: [
      { name: "Figma Systems", role: "Tokens, variants & auto-layout" },
      { name: "User Research", role: "Interviews & journey mapping" },
      { name: "Information Architecture", role: "Navigation & content hierarchy" },
      { name: "Interactive Prototyping", role: "Usability testing flows" },
      { name: "Accessibility (WCAG)", role: "Contrast, focus & semantics" },
      { name: "Design Handoff", role: "Specs & component documentation" },
    ],
    pathwayNote: "Focused on product thinking and real interface critiques.",
  },
  {
    id: "data-analytics",
    label: "Data & Analytics",
    eyebrow: "DECISION INTELLIGENCE",
    summary:
      "Turn raw datasets into clear visual narratives, structured queries, and decision-ready business reporting.",
    matchKeywords: ["data", "analytics", "sql", "bi", "power"],
    tools: [
      { name: "SQL Querying", role: "Joins, aggregations & CTEs" },
      { name: "Spreadsheet Modelling", role: "Forecasting & pivot analysis" },
      { name: "Data Cleaning", role: "Validation & schema hygiene" },
      { name: "BI Dashboards", role: "Executive KPI storytelling" },
      { name: "Statistical Thinking", role: "Trends, cohorts & variance" },
      { name: "Metric Frameworks", role: "Connecting data to outcomes" },
    ],
    pathwayNote: "Built around realistic datasets and reporting briefs.",
  },
  {
    id: "cloud-devops",
    label: "Cloud & DevOps",
    eyebrow: "RELIABLE INFRASTRUCTURE",
    summary:
      "Understand cloud architecture, deployment pipelines, and operational reliability for modern software teams.",
    matchKeywords: ["cloud", "devops", "aws", "docker", "kubernetes"],
    tools: [
      { name: "Cloud Foundations", role: "Compute, storage & networking" },
      { name: "CI/CD Pipelines", role: "Automated testing & releases" },
      { name: "Containers", role: "Portable runtime environments" },
      { name: "Infrastructure as Code", role: "Repeatable provisioning" },
      { name: "Monitoring & Logs", role: "Observability & incident triage" },
      { name: "Security Hygiene", role: "IAM, secrets & least privilege" },
    ],
    pathwayNote: "Practical architecture labs and deployment workflows.",
  },
  {
    id: "business-analysis",
    label: "Business Analysis",
    eyebrow: "STRATEGIC CLARITY",
    summary:
      "Bridge stakeholders and delivery teams with structured requirements, process mapping, and measurable business cases.",
    matchKeywords: ["business", "analysis", "sap", "product", "strategy", "marketing"],
    tools: [
      { name: "Requirements Elicitation", role: "User stories & acceptance criteria" },
      { name: "Process Modelling", role: "As-is / to-be workflow mapping" },
      { name: "Stakeholder Alignment", role: "Workshops & prioritization" },
      { name: "Root-Cause Analysis", role: "Structured problem framing" },
      { name: "Agile Delivery", role: "Backlogs, sprints & reviews" },
      { name: "Impact Assessment", role: "KPIs & post-launch evaluation" },
    ],
    pathwayNote: "Grounded in real stakeholder scenarios and documentation.",
  },
];

/* -------------------------------------------------------------------------- */
/* 1. Faculty-style Mentors & Practitioners Showcase                          */
/* -------------------------------------------------------------------------- */
export function HomeFacultyShowcase({ navigate }: { navigate: NavigateFn }) {
  const [activeIndex, setActiveIndex] = useState(0);
  const reduce = useReducedMotion();
  const activeMentor = instructors[activeIndex] ?? instructors[0];

  if (!activeMentor) return null;

  return (
    <section className="hm-section hm-faculty-section" aria-labelledby="hm-faculty-heading">
      <div className="hm-container">
        <div className="hm-section-head">
          <div>
            <p className="hm-eyebrow">THE PEOPLE BEHIND YOUR PROGRESS</p>
            <h2 id="hm-faculty-heading" className="hm-h2">
              Learn from people who <span className="hm-serif-accent">do.</span>
            </h2>
          </div>
          <p className="hm-head-copy">
            Practitioners and educators focused on structured clarity, practical feedback, and
            real-world capability.
          </p>
        </div>

        <div className="hm-faculty-grid">
          {/* Featured Mentor Portrait & Bio */}
          <div className="hm-faculty-stage">
            <AnimatePresence mode="wait">
              <motion.article
                key={activeMentor.name}
                initial={reduce ? false : { opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduce ? undefined : { opacity: 0, y: -8 }}
                transition={{ duration: reduce ? 0 : 0.35, ease: ABOUT_EASE }}
                className="hm-faculty-featured"
              >
                <div className="hm-faculty-portrait-wrap">
                  <img
                    src={activeMentor.image}
                    alt={`${activeMentor.name}, ${activeMentor.area}`}
                    className="hm-faculty-portrait"
                    loading="lazy"
                  />
                  <div className="hm-faculty-portrait-scrim" aria-hidden="true" />
                  <span className="hm-faculty-index">
                    {String(activeIndex + 1).padStart(2, "0")} /{" "}
                    {String(instructors.length).padStart(2, "0")}
                  </span>
                </div>

                <div className="hm-faculty-details">
                  <span className="hm-faculty-role">{activeMentor.area}</span>
                  <h3 className="hm-faculty-name">{activeMentor.name}</h3>
                  <p className="hm-faculty-bio">
                    Guiding learners through structured {activeMentor.area.toLowerCase()} modules,
                    applied exercises, and practical portfolio reviews.
                  </p>

                  <div className="hm-faculty-actions">
                    <button
                      type="button"
                      className="hm-btn-lime"
                      onClick={() => navigate("/courses")}
                    >
                      Explore Courses
                      <span aria-hidden="true">→</span>
                    </button>
                    <button
                      type="button"
                      className="hm-btn-ghost"
                      onClick={() => navigate("/about")}
                    >
                      Our Teaching Approach
                    </button>
                  </div>
                </div>
              </motion.article>
            </AnimatePresence>
          </div>

          {/* Selectable Mentor List */}
          <div className="hm-faculty-list" role="tablist" aria-label="Select a mentor">
            {instructors.map((mentor, idx) => {
              const selected = idx === activeIndex;
              return (
                <button
                  key={mentor.name}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  className={`hm-faculty-item ${selected ? "is-active" : ""}`}
                  onClick={() => setActiveIndex(idx)}
                >
                  <img
                    src={mentor.image}
                    alt=""
                    aria-hidden="true"
                    className="hm-faculty-thumb"
                    loading="lazy"
                  />
                  <div className="hm-faculty-item-text">
                    <span className="hm-faculty-item-num">
                      {String(idx + 1).padStart(2, "0")}
                    </span>
                    <strong className="hm-faculty-item-name">{mentor.name}</strong>
                    <span className="hm-faculty-item-role">{mentor.area}</span>
                  </div>
                  <span className="hm-faculty-item-arrow" aria-hidden="true">
                    →
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* 2. The LearnIsphere Standard (Replaces Blue Outcomes Panel)                */
/* -------------------------------------------------------------------------- */
const STANDARD_PILLARS = [
  {
    num: "01",
    title: "Structured Learning Pathways",
    body: "Step-by-step modules that progress from core foundations to applied project work.",
  },
  {
    num: "02",
    title: "Practical Application",
    body: "Hands-on exercises and realistic briefs designed to build usable capability, not passive theory.",
  },
  {
    num: "03",
    title: "Practitioner Perspectives",
    body: "Curriculum shaped around how modern teams actually plan, build, analyse, and ship work.",
  },
  {
    num: "04",
    title: "Transparent Information",
    body: "Clear duration, prerequisites, syllabus scope, and published fees visible before you enrol.",
  },
];

export function HomeStandardSection({
  courses,
  navigate,
  onOpenNavigator,
}: {
  courses: CommerceCourse[];
  navigate: NavigateFn;
  onOpenNavigator: () => void;
}) {
  const categoriesCount = useMemo(() => {
    const set = new Set(courses.map((c) => (c.category || "").trim()).filter(Boolean));
    return set.size;
  }, [courses]);

  const programmesCount = useMemo(
    () => courses.filter((c) => isProgrammeCourse(c)).length,
    [courses],
  );

  return (
    <section className="hm-section hm-standard-section" aria-labelledby="hm-standard-heading">
      <div className="hm-container">
        <div className="hm-standard-layout">
          <div className="hm-standard-intro">
            <p className="hm-eyebrow">THE LEARNISPHERE STANDARD</p>
            <h2 id="hm-standard-heading" className="hm-h2">
              Built around learning.
              <br />
              Focused on <span className="hm-serif-accent">progress.</span>
            </h2>
            <p className="hm-lead-copy">
              Every course and career programme is designed for clarity, structured practice, and
              honest expectations—without inflated claims or guesswork.
            </p>

            <div className="hm-cta-row">
              <button type="button" className="hm-btn-lime" onClick={onOpenNavigator}>
                Find My Learning Path
                <span aria-hidden="true">→</span>
              </button>
              <button
                type="button"
                className="hm-btn-ghost"
                onClick={() => navigate("/programmes")}
              >
                Explore Programmes
              </button>
            </div>
          </div>

          <div className="hm-standard-grid">
            {STANDARD_PILLARS.map((pillar) => (
              <div key={pillar.num} className="hm-standard-cell">
                <span className="hm-cell-num">{pillar.num}</span>
                <h3 className="hm-cell-title">{pillar.title}</h3>
                <p className="hm-cell-body">{pillar.body}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="hm-standard-strip" aria-label="Published catalogue overview">
          <div className="hm-strip-item">
            <span className="hm-strip-value">
              {courses.length > 0 ? courses.length : "Curated"}
            </span>
            <span className="hm-strip-label">
              {courses.length > 0 ? "Published Courses & Programmes" : "Structured Catalogue"}
            </span>
          </div>
          <div className="hm-strip-item">
            <span className="hm-strip-value">
              {categoriesCount > 0 ? categoriesCount : "Multiple"}
            </span>
            <span className="hm-strip-label">Learning Disciplines</span>
          </div>
          <div className="hm-strip-item">
            <span className="hm-strip-value">
              {programmesCount > 0 ? programmesCount : "Focused"}
            </span>
            <span className="hm-strip-label">Career Accelerator Tracks</span>
          </div>
          <div className="hm-strip-item">
            <span className="hm-strip-value">100%</span>
            <span className="hm-strip-label">Upfront Fees & Syllabus Scope</span>
          </div>
        </div>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* 3. Interactive Technology & Toolkit Explorer                               */
/* -------------------------------------------------------------------------- */
export function HomeToolkitExplorer({
  courses,
  navigate,
  onOpenNavigator,
}: {
  courses: CommerceCourse[];
  navigate: NavigateFn;
  onOpenNavigator: () => void;
}) {
  const [activeId, setActiveId] = useState(TOOLKIT_DISCIPLINES[0].id);
  const reduce = useReducedMotion();
  const activeDiscipline =
    TOOLKIT_DISCIPLINES.find((d) => d.id === activeId) ?? TOOLKIT_DISCIPLINES[0];

  const matchingCourses = useMemo(() => {
    const kws = activeDiscipline.matchKeywords;
    const matched = courses.filter((course) => {
      const hay = `${course.title} ${course.category} ${course.description} ${(course.skills || []).join(" ")}`.toLowerCase();
      return kws.some((k) => hay.includes(k));
    });
    return matched.slice(0, 3);
  }, [courses, activeDiscipline]);

  return (
    <section className="hm-section hm-toolkit-section" aria-labelledby="hm-toolkit-heading">
      <div className="hm-container">
        <div className="hm-section-head">
          <div>
            <p className="hm-eyebrow">THE MODERN PROFESSIONAL TOOLKIT</p>
            <h2 id="hm-toolkit-heading" className="hm-h2">
              The tools behind <span className="hm-serif-accent">real-world capability.</span>
            </h2>
          </div>
          <p className="hm-head-copy">
            Explore the core frameworks, tools, and workflows taught across our disciplines—and
            jump straight to the courses that cover them.
          </p>
        </div>

        <div className="hm-toolkit-tabs" role="tablist" aria-label="Select a learning discipline">
          {TOOLKIT_DISCIPLINES.map((disc) => {
            const selected = disc.id === activeDiscipline.id;
            return (
              <button
                key={disc.id}
                type="button"
                role="tab"
                aria-selected={selected}
                className={`hm-toolkit-tab ${selected ? "is-active" : ""}`}
                onClick={() => setActiveId(disc.id)}
              >
                <span className="cb-roll-title">
                  <span data-text={disc.label}>{disc.label}</span>
                </span>
              </button>
            );
          })}
        </div>

        <AnimatePresence mode="wait">
          <motion.div
            key={activeDiscipline.id}
            role="tabpanel"
            initial={reduce ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduce ? undefined : { opacity: 0, y: -6 }}
            transition={{ duration: reduce ? 0 : 0.28, ease: ABOUT_EASE }}
            className="hm-toolkit-panel"
          >
            <div className="hm-toolkit-left">
              <p className="hm-eyebrow">{activeDiscipline.eyebrow}</p>
              <h3 className="hm-toolkit-title">{activeDiscipline.label}</h3>
              <p className="hm-toolkit-summary">{activeDiscipline.summary}</p>
              <p className="hm-toolkit-note">{activeDiscipline.pathwayNote}</p>

              <div className="hm-toolkit-tools-grid">
                {activeDiscipline.tools.map((tool) => (
                  <div key={tool.name} className="hm-tool-chip">
                    <span className="hm-tool-name">{tool.name}</span>
                    <span className="hm-tool-role">{tool.role}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="hm-toolkit-right">
              <div className="hm-toolkit-right-head">
                <span className="hm-eyebrow">RELEVANT COURSES & TRACKS</span>
                <button
                  type="button"
                  className="hm-text-link"
                  onClick={() => navigate("/courses")}
                >
                  View All →
                </button>
              </div>

              {matchingCourses.length > 0 ? (
                <div className="hm-toolkit-courses">
                  {matchingCourses.map((course) => (
                    <button
                      key={course.id}
                      type="button"
                      className="hm-toolkit-course-row"
                      onClick={() =>
                        navigate(
                          isProgrammeCourse(course)
                            ? `/programmes/${course.slug}`
                            : `/courses/${course.slug}`,
                        )
                      }
                    >
                      <div>
                        <span className="hm-toolkit-course-meta">
                          {course.category} · {course.duration || course.level}
                        </span>
                        <strong className="hm-toolkit-course-title">{course.title}</strong>
                      </div>
                      <span className="hm-toolkit-course-arrow" aria-hidden="true">
                        →
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="hm-toolkit-empty">
                  <p>
                    Explore our full published catalogue or use the Learning Navigator to match
                    your goals.
                  </p>
                </div>
              )}

              <div className="hm-toolkit-cta-box">
                <span>Not sure where to start in {activeDiscipline.label}?</span>
                <button type="button" className="hm-btn-ghost" onClick={onOpenNavigator}>
                  <span className="cb-roll-title">
                    <span data-text="Open Learning Navigator →">Open Learning Navigator →</span>
                  </span>
                </button>
              </div>
            </div>
          </motion.div>
        </AnimatePresence>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* 4. Split Editorial FAQ Section                                             */
/* -------------------------------------------------------------------------- */
export function HomeSplitFaq({
  navigate,
  onOpenNavigator,
}: {
  navigate: NavigateFn;
  onOpenNavigator: () => void;
}) {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  return (
    <section className="hm-section hm-faq-section" aria-labelledby="hm-faq-heading">
      <div className="hm-container">
        <div className="hm-faq-split">
          <div className="hm-faq-left">
            <p className="hm-eyebrow">FREQUENTLY ASKED QUESTIONS</p>
            <h2 id="hm-faq-heading" className="hm-h2">
              Good questions.
              <br />
              <span className="hm-serif-accent">Clear answers.</span>
            </h2>
            <p className="hm-lead-copy">
              Practical details on course structure, prerequisites, time commitments, and how to
              choose the right learning path.
            </p>
            <div className="hm-cta-row">
              <button type="button" className="hm-btn-lime" onClick={() => navigate("/contact")}>
                Speak With Our Team
                <span aria-hidden="true">→</span>
              </button>
              <button type="button" className="hm-btn-ghost" onClick={onOpenNavigator}>
                Find My Learning Path
              </button>
            </div>
          </div>

          <div className="hm-faq-list">
            {faqs.map(([question, answer], idx) => {
              const isOpen = openIndex === idx;
              const panelId = `hm-faq-panel-${idx}`;
              const btnId = `hm-faq-btn-${idx}`;
              return (
                <div key={question} className={`hm-faq-row ${isOpen ? "is-open" : ""}`}>
                  <button
                    id={btnId}
                    type="button"
                    className="hm-faq-trigger"
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                    onClick={() => setOpenIndex(isOpen ? null : idx)}
                  >
                    <span className="hm-faq-num">{String(idx + 1).padStart(2, "0")}</span>
                    <span className="hm-faq-question">{question}</span>
                    <span className="hm-faq-icon" aria-hidden="true">
                      {isOpen ? "−" : "+"}
                    </span>
                  </button>
                  {isOpen && (
                    <div id={panelId} role="region" aria-labelledby={btnId} className="hm-faq-answer">
                      <p>{answer}</p>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* 5. LearnIsphere Learning Navigator Modal                                   */
/* -------------------------------------------------------------------------- */
const OBJECTIVES = [
  "Build job-ready capability",
  "Switch or advance my career",
  "Learn a focused skill quickly",
  "Follow a structured programme",
] as const;

const LEVELS = ["Any level", "Beginner", "Intermediate", "Advanced"] as const;
const TIME_OPTIONS = [
  "Any duration",
  "Short (≤ 6 weeks)",
  "Medium (6–16 weeks)",
  "Comprehensive (16+ weeks)",
] as const;

export function HomeLearningNavigatorModal({
  open,
  onClose,
  courses,
  navigate,
}: {
  open: boolean;
  onClose: () => void;
  courses: CommerceCourse[];
  navigate: NavigateFn;
}) {
  const [objective, setObjective] = useState<string>(OBJECTIVES[0]);
  const [subject, setSubject] = useState<string>("All Disciplines");
  const [level, setLevel] = useState<string>("Any level");
  const [timeFrame, setTimeFrame] = useState<string>("Any duration");
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  const categories = useMemo(() => {
    const unique = Array.from(
      new Set(courses.map((c) => (c.category || "").trim()).filter(Boolean)),
    );
    return ["All Disciplines", ...unique];
  }, [courses]);

  useEffect(() => {
    if (!open) return;
    closeBtnRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const recommendations = useMemo(() => {
    if (courses.length === 0) return [];
    const scored = courses.map((course) => {
      let score = 0;
      const reasons: string[] = [];

      if (subject !== "All Disciplines") {
        if ((course.category || "").toLowerCase() === subject.toLowerCase()) {
          score += 5;
          reasons.push(`Matches ${course.category}`);
        }
      }

      if (level !== "Any level") {
        if ((course.level || "").toLowerCase().includes(level.toLowerCase())) {
          score += 3;
          reasons.push(`${course.level} friendly`);
        }
      }

      const weeks = parseDurationWeeks(course.duration);
      if (timeFrame !== "Any duration" && weeks !== null) {
        if (timeFrame.startsWith("Short") && weeks <= 6) {
          score += 3;
          reasons.push(`Fits ${course.duration}`);
        } else if (timeFrame.startsWith("Medium") && weeks > 6 && weeks <= 16) {
          score += 3;
          reasons.push(`Fits ${course.duration}`);
        } else if (timeFrame.startsWith("Comprehensive") && weeks > 16) {
          score += 3;
          reasons.push(`In-depth ${course.duration}`);
        }
      }

      const isProg = isProgrammeCourse(course);
      if (
        (objective === "Follow a structured programme" ||
          objective === "Switch or advance my career") &&
        isProg
      ) {
        score += 2;
        reasons.push("Structured career programme");
      } else if (objective === "Learn a focused skill quickly" && !isProg) {
        score += 2;
        reasons.push("Focused skill course");
      }

      if (course.featured) score += 1;

      return {
        course,
        score,
        reason:
          reasons.length > 0
            ? reasons.join(" · ")
            : `${course.category} · ${course.duration || course.level}`,
      };
    });

    return scored.sort((a, b) => b.score - a.score).slice(0, 3);
  }, [courses, subject, level, timeFrame, objective]);

  if (!open) return null;

  return (
    <div
      className="hm-nav-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="hm-nav-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="hm-nav-title"
      >
        <div className="hm-nav-header">
          <div>
            <p className="hm-eyebrow">LEARNISPHERE LEARNING NAVIGATOR</p>
            <h2 id="hm-nav-title" className="hm-nav-title">
              Where do you want to go next?
            </h2>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            className="hm-nav-close"
            aria-label="Close Learning Navigator"
            onClick={onClose}
          >
            ✕
          </button>
        </div>

        <div className="hm-nav-controls">
          <div className="hm-nav-field">
            <label htmlFor="hm-nav-objective">Primary Objective</label>
            <select
              id="hm-nav-objective"
              value={objective}
              onChange={(e) => setObjective(e.target.value)}
            >
              {OBJECTIVES.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>

          <div className="hm-nav-field">
            <label htmlFor="hm-nav-subject">Subject Interest</label>
            <select
              id="hm-nav-subject"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
            >
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div className="hm-nav-field">
            <label htmlFor="hm-nav-level">Experience Level</label>
            <select id="hm-nav-level" value={level} onChange={(e) => setLevel(e.target.value)}>
              {LEVELS.map((lvl) => (
                <option key={lvl} value={lvl}>
                  {lvl}
                </option>
              ))}
            </select>
          </div>

          <div className="hm-nav-field">
            <label htmlFor="hm-nav-time">Available Time</label>
            <select
              id="hm-nav-time"
              value={timeFrame}
              onChange={(e) => setTimeFrame(e.target.value)}
            >
              {TIME_OPTIONS.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="hm-nav-results">
          <div className="hm-nav-results-head">
            <span>RECOMMENDED FROM OUR PUBLISHED CATALOGUE</span>
            <span>{recommendations.length} matches</span>
          </div>

          <div className="hm-nav-cards">
            {recommendations.map(({ course, reason }) => {
              const href = isProgrammeCourse(course)
                ? `/programmes/${course.slug}`
                : `/courses/${course.slug}`;
              return (
                <div key={course.id} className="hm-nav-card">
                  <div className="hm-nav-card-meta">
                    <span>{course.type || course.category}</span>
                    {course.duration && <span>{course.duration}</span>}
                  </div>
                  <h3 className="hm-nav-card-title">{course.title}</h3>
                  <p className="hm-nav-card-reason">{reason}</p>
                  <button
                    type="button"
                    className="hm-btn-lime hm-btn-sm"
                    onClick={() => {
                      onClose();
                      navigate(href);
                    }}
                  >
                    {isProgrammeCourse(course) ? "View Programme" : "View Course"} →
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        <div className="hm-nav-footer">
          <span>Want personal guidance before deciding?</span>
          <button
            type="button"
            className="hm-text-link"
            onClick={() => {
              onClose();
              navigate("/contact");
            }}
          >
            Speak With Our Team →
          </button>
        </div>
      </div>
    </div>
  );
}
