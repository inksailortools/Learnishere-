import { useMemo, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { formatCoursePrice, type CommerceCourse } from "../../lib/commerce";
import {
  getDisciplineVisual,
  recommendProgrammes,
  type FinderAnswers,
} from "../../lib/programmes";
import { ABOUT_EASE, EditorialImageReveal, SignatureRibbonMark } from "../AboutMotion";
import { Icon } from "../SiteIcon";
import { scrollToSection } from "./ProgrammeDiscovery";

type Navigate = (to: string) => void;

/* ───────────────────────── 6. INTERACTIVE PROGRAMME FINDER ───────────────────────── */

export function ProgrammeFinder({
  programmes,
  onApplyDisciplineFilter,
  navigate,
}: {
  programmes: CommerceCourse[];
  onApplyDisciplineFilter: (discipline: string) => void;
  navigate: Navigate;
}) {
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

  const [answers, setAnswers] = useState<FinderAnswers>({
    discipline: "Any",
    level: "Any",
    objective: "Any",
    commitment: "Any",
    budget: "Any",
  });
  const [submitted, setSubmitted] = useState(false);

  const recommendations = useMemo(
    () => (submitted ? recommendProgrammes(programmes, answers) : []),
    [submitted, programmes, answers],
  );

  return (
    <section
      id="programme-finder"
      className="ab-section ab-ivory"
      aria-labelledby="finder-title"
    >
      <div className="ab-inner">
        <div className="pr-finder-grid">
          <div className="pr-finder-intro">
            <p className="ab-eyebrow ab-eyebrow--ivory">Guided Selection</p>
            <h2 id="finder-title" className="ab-h2 ab-h2--ivory">
              Find your next direction.
            </h2>
            <p className="pr-head-copy--ivory" style={{ marginTop: 18 }}>
              Answer up to five brief questions to match your goals, experience level,
              and schedule against our published programmes—no email required.
            </p>
          </div>

          <form
            className="pr-finder-form"
            onSubmit={(e) => {
              e.preventDefault();
              setSubmitted(true);
            }}
          >
            <div className="pr-finder-fields">
              <label>
                <span>1. What subject or career direction interests you?</span>
                <select
                  value={answers.discipline}
                  onChange={(e) =>
                    setAnswers({ ...answers, discipline: e.target.value })
                  }
                >
                  <option value="Any">Open to any discipline</option>
                  {disciplines.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                <span>2. What is your current experience level?</span>
                <select
                  value={answers.level}
                  onChange={(e) => setAnswers({ ...answers, level: e.target.value })}
                >
                  <option value="Any">Any level</option>
                  {(levels.length > 0
                    ? levels
                    : ["Beginner", "Intermediate", "All levels"]
                  ).map((lvl) => (
                    <option key={lvl} value={lvl}>
                      {lvl}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                <span>3. What is your primary learning objective?</span>
                <select
                  value={answers.objective}
                  onChange={(e) =>
                    setAnswers({ ...answers, objective: e.target.value })
                  }
                >
                  <option value="Any">Flexible — show best overall matches</option>
                  <option value="Comprehensive pathway">
                    Comprehensive foundation (Diploma)
                  </option>
                  <option value="Targeted credential">
                    Focused skill credential (Certification)
                  </option>
                  <option value="Advanced specialisation">
                    Advanced specialisation (Master&apos;s-level)
                  </option>
                </select>
              </label>

              <label>
                <span>4. How much time can you commit?</span>
                <select
                  value={answers.commitment}
                  onChange={(e) =>
                    setAnswers({ ...answers, commitment: e.target.value })
                  }
                >
                  <option value="Any">Flexible timeline</option>
                  <option value="short">Shorter focus (up to 8 weeks)</option>
                  <option value="medium">Moderate pace (9–16 weeks)</option>
                  <option value="extended">Extended depth (16+ weeks)</option>
                </select>
              </label>

              <label className="pr-finder-field--full">
                <span>5. What is your preferred budget?</span>
                <select
                  value={answers.budget}
                  onChange={(e) => setAnswers({ ...answers, budget: e.target.value })}
                >
                  <option value="Any">Show all published fee tiers</option>
                  <option value="10000">Up to ₹10,000</option>
                  <option value="25000">Up to ₹25,000</option>
                  <option value="60000">Up to ₹60,000</option>
                </select>
              </label>
            </div>

            <div className="pr-finder-actions">
              <button type="submit" className="pr-finder-submit">
                <span>Show Matching Programmes</span>
                <Icon name="arrow" size={15} />
              </button>
              {submitted && (
                <button
                  type="button"
                  className="pr-finder-reset"
                  onClick={() => {
                    setAnswers({
                      discipline: "Any",
                      level: "Any",
                      objective: "Any",
                      commitment: "Any",
                      budget: "Any",
                    });
                    setSubmitted(false);
                  }}
                >
                  Reset answers
                </button>
              )}
            </div>

            {submitted && (
              <div className="pr-finder-results" aria-live="polite">
                {recommendations.length > 0 ? (
                  <>
                    <p className="pr-finder-results__title">
                      Recommended based on your selections:
                    </p>
                    <div className="pr-finder-cards">
                      {recommendations.map(({ course, reasons }) => (
                        <article key={course.slug} className="pr-finder-rec">
                          <div className="pr-finder-rec__top">
                            <span>
                              {course.type} · {course.category}
                            </span>
                            <strong>
                              {course.price_available
                                ? formatCoursePrice(
                                    course.selling_price ?? course.price,
                                    course.currency,
                                  )
                                : "Fee unavailable"}
                            </strong>
                          </div>
                          <h3>{course.title}</h3>
                          <ul className="pr-finder-rec__reasons">
                            {reasons.slice(0, 3).map((r) => (
                              <li key={r}>{r}</li>
                            ))}
                          </ul>
                          <button
                            type="button"
                            className="pr-pathway-btn"
                            onClick={() => navigate(`/course/${course.slug}`)}
                          >
                            <span>View Programme</span>
                            <Icon name="arrow" size={14} />
                          </button>
                        </article>
                      ))}
                    </div>
                  </>
                ) : (
                  <div className="pr-finder-empty">
                    <p>
                      No single programme matched all five criteria simultaneously. You
                      can widen your filter in the catalogue or speak with our team for
                      individual guidance.
                    </p>
                    <div className="pr-finder-empty__btns">
                      {answers.discipline !== "Any" && (
                        <button
                          type="button"
                          className="pr-pathway-btn"
                          onClick={() => {
                            onApplyDisciplineFilter(answers.discipline);
                            scrollToSection("programme-catalogue");
                          }}
                        >
                          <span>Filter by {answers.discipline}</span>
                          <Icon name="arrow" size={14} />
                        </button>
                      )}
                      <button
                        type="button"
                        className="pr-pathway-btn"
                        onClick={() => navigate("/contact")}
                      >
                        <span>Request Programme Guidance</span>
                        <Icon name="arrow" size={14} />
                      </button>
                    </div>
                  </div>
                )}

                <p className="pr-finder-guidance-note">
                  Want to discuss your goals with someone?{" "}
                  <button type="button" onClick={() => navigate("/contact")}>
                    Speak with our programme guidance team →
                  </button>
                </p>
              </div>
            )}
          </form>
        </div>
      </div>
    </section>
  );
}

/* ───────────────────────── 7. CAREER DIRECTION DISCOVERY ───────────────────────── */

export function CareerPathways({
  programmes,
  onSelectDiscipline,
}: {
  programmes: CommerceCourse[];
  onSelectDiscipline: (discipline: string) => void;
}) {
  const directions = useMemo(() => {
    const map = new Map<string, CommerceCourse[]>();
    for (const p of programmes) {
      if (!p.category) continue;
      const list = map.get(p.category) || [];
      list.push(p);
      map.set(p.category, list);
    }
    return Array.from(map.entries()).map(([name, list]) => {
      const visual = getDisciplineVisual(name);
      const capabilities = Array.from(
        new Set(list.flatMap((c) => c.skills || c.outcomes || []).filter(Boolean)),
      ).slice(0, 3);
      return {
        name,
        count: list.length,
        image: visual.image,
        subtitle: visual.label,
        capabilities,
      };
    });
  }, [programmes]);

  if (directions.length === 0) return null;

  return (
    <section className="ab-section ab-forest-alt" aria-labelledby="career-directions-title">
      <div className="ab-inner">
        <div className="ab-section-head">
          <div>
            <p className="ed-eyebrow">Explore By Direction</p>
            <h2 id="career-directions-title" className="ab-h2">
              Discover programmes by{" "}
              <em className="ed-accent">professional interest.</em>
            </h2>
          </div>
          <p className="ab-section-head__copy">
            Browse active subject areas in the published catalogue and filter directly to
            programmes aligned with your field.
          </p>
        </div>

        <div className="pr-directions-grid">
          {directions.map((dir) => (
            <button
              key={dir.name}
              type="button"
              className="pr-direction-card"
              onClick={() => {
                onSelectDiscipline(dir.name);
                scrollToSection("programme-catalogue");
              }}
            >
              <div className="pr-direction-card__media">
                <img src={dir.image} alt={dir.name} loading="lazy" decoding="async" />
                <span className="pr-direction-card__shade" aria-hidden="true" />
                <span className="pr-direction-card__count">
                  {dir.count} {dir.count === 1 ? "programme" : "programmes"}
                </span>
              </div>
              <div className="pr-direction-card__body">
                <div className="pr-direction-card__top">
                  <h3>{dir.name}</h3>
                  <Icon name="arrow" size={16} />
                </div>
                <p>{dir.subtitle}</p>
                {dir.capabilities.length > 0 && (
                  <ul className="pr-direction-card__tags">
                    {dir.capabilities.map((cap) => (
                      <li key={cap}>{cap}</li>
                    ))}
                  </ul>
                )}
              </div>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ───────────────────────── 8. LEARNING EXPERIENCE (5 STAGES) ───────────────────────── */

const JOURNEY_STEPS = [
  {
    num: "01",
    title: "Choose your programme",
    copy: "Review published outcomes, prerequisites, modules, and fees before enrolling.",
  },
  {
    num: "02",
    title: "Begin structured learning",
    copy: "Once payment is verified, access your modules and study roadmap in the Student Dashboard.",
  },
  {
    num: "03",
    title: "Apply your knowledge",
    copy: "Work through practical lessons and structured exercises grounded in real-world scenarios.",
  },
  {
    num: "04",
    title: "Complete relevant assessments",
    copy: "Finish required checkpoints and assessments configured for your specific programme.",
  },
  {
    num: "05",
    title: "Receive applicable completion evidence",
    copy: "Earn a verifiable LearnIsphere completion record when all published requirements are met.",
  },
];

export function LearningJourney() {
  const reduce = useReducedMotion();
  return (
    <section className="ab-section ab-ivory" aria-labelledby="learning-journey-title">
      <div className="ab-inner">
        <div className="ab-section-head ab-section-head--ivory">
          <div>
            <p className="ab-eyebrow ab-eyebrow--ivory">Your Learning Experience</p>
            <h2 id="learning-journey-title" className="ab-h2 ab-h2--ivory">
              What to expect from enrolment to completion.
            </h2>
          </div>
          <p className="pr-head-copy--ivory">
            Every stage of the LearnIsphere experience is transparent before you enrol.
          </p>
        </div>

        <ol className="pr-journey-five">
          {JOURNEY_STEPS.map((step, idx) => (
            <motion.li
              key={step.num}
              className="pr-journey-five__item"
              initial={reduce ? false : { opacity: 0, y: 14 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.3 }}
              transition={{
                duration: reduce ? 0 : 0.5,
                ease: ABOUT_EASE,
                delay: reduce ? 0 : idx * 0.06,
              }}
            >
              <span className="pr-journey-five__num">{step.num}</span>
              <h3>{step.title}</h3>
              <p>{step.copy}</p>
            </motion.li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/* ───────────────────────── 9. QUALIFICATIONS & TRANSPARENCY ───────────────────────── */

export function QualificationTransparency({ navigate }: { navigate: Navigate }) {
  return (
    <section
      id="programme-structure"
      className="ab-section ab-forest"
      aria-labelledby="transparency-title"
    >
      <div className="ab-inner">
        <div className="prog-structure__grid">
          <div>
            <p className="ed-eyebrow">Qualifications &amp; Recognition</p>
            <h2 id="transparency-title" className="ab-h2">
              Transparent standards on every{" "}
              <em className="ed-accent">programme.</em>
            </h2>
            <p className="ab-manifesto-sub" style={{ marginTop: 18 }}>
              We distinguish clearly between Diploma, Master&apos;s-level professional
              training, and Certification programmes. LearnIsphere does not claim
              government recognition or university degree equivalence unless explicitly
              verified on an individual programme record.
            </p>
            <div style={{ marginTop: 24 }}>
              <button
                type="button"
                className="ed-link-btn"
                onClick={() => navigate("/verify-certificate/sample")}
              >
                Certificate verification portal <Icon name="arrow" size={14} />
              </button>
            </div>
          </div>

          <ul className="prog-standards-list">
            {[
              [
                "Awarding & Recognition Status",
                "Stated individually on each programme detail page. No programme is described as accredited unless officially supported.",
              ],
              [
                "Completion & Assessment Requirements",
                "A purchase alone never guarantees a certificate—learners must satisfy the configured module and assessment criteria.",
              ],
              [
                "Entry Requirements & Eligibility",
                "Any recommended prerequisites or prior experience are published transparently on the programme page.",
              ],
              [
                "Diploma vs. Certification",
                "Diplomas cover broader, multi-module professional pathways; Certifications focus on targeted practice and defined capabilities.",
              ],
            ].map(([title, copy], idx) => (
              <li key={title}>
                <span className="prog-standards-list__num">0{idx + 1}</span>
                <div>
                  <strong>{title}</strong>
                  <p>{copy}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

/* ───────────────────────── 10. WHY LEARNISPHERE ───────────────────────── */

export function WhyLearnIsphere() {
  return (
    <section className="ab-section ab-ivory" aria-labelledby="why-title">
      <div className="ab-inner">
        <div className="ab-purpose-grid">
          <EditorialImageReveal
            parallax
            src="https://images.unsplash.com/photo-1517245386807-bb43f82c33c4?auto=format&fit=crop&w=1200&q=82"
            alt="Professionals collaborating in a focused seminar environment"
            className="ab-purpose-media"
          />

          <div>
            <p className="ab-eyebrow ab-eyebrow--ivory">Why LearnIsphere</p>
            <h2 id="why-title" className="ab-h2 ab-h2--ivory">
              Designed for clarity, application, and trust.
            </h2>
            <ul className="pr-why-list">
              <li>
                <strong>Clear learning pathways</strong> — Programmes are organised
                around structured progression rather than disconnected videos.
              </li>
              <li>
                <strong>Practical application</strong> — Concepts connect directly to
                realistic workflows and exercises.
              </li>
              <li>
                <strong>Transparent information</strong> — Curriculum modules, fees, and
                completion expectations are published upfront.
              </li>
              <li>
                <strong>Accessible digital delivery</strong> — Study seamlessly across
                desktop, tablet, and mobile devices.
              </li>
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ───────────────────────── 11. PROGRAMME FAQS ───────────────────────── */

const PROGRAMME_FAQS = [
  {
    q: "What is the difference between a diploma and professional certification?",
    a: "Diploma programmes cover broader, multi-module capability across a discipline, while Professional Certifications focus on targeted skills and structured assessment around a defined practice area.",
  },
  {
    q: "How do I choose the right programme?",
    a: "Use the interactive Programme Finder above to narrow options by subject, level, timeline, and budget, or compare up to three programmes side-by-side before visiting their detail pages.",
  },
  {
    q: "What are the entry requirements?",
    a: "Prerequisites vary by programme and are listed clearly on each programme's detail page and inside our side-by-side comparison tool.",
  },
  {
    q: "How are programmes delivered and can I learn while working?",
    a: "Once your enrolment and payment are verified, your programme modules become available inside the LearnIsphere Student Dashboard so you can progress around your schedule.",
  },
  {
    q: "What is included in the programme fee?",
    a: "Each published programme fee covers access to the structured curriculum modules and assessments configured for that programme. Any specific terms are shown before checkout.",
  },
  {
    q: "What qualification or completion evidence will I receive?",
    a: "Certificate eligibility and completion requirements are configured per programme. A purchase alone never guarantees a certificate; completing required criteria unlocks your verifiable completion record.",
  },
  {
    q: "Can I speak to someone before enrolling?",
    a: "Yes. Visit our Contact page to send an enquiry to our programme guidance team before making a decision.",
  },
];

export function ProgrammeFAQ({ navigate }: { navigate: Navigate }) {
  const [openIdx, setOpenIdx] = useState<number | null>(0);

  return (
    <section className="ab-section ab-forest-alt" aria-labelledby="prog-faq-title">
      <div className="ab-inner">
        <div className="ab-commit-grid">
          <div className="ab-commit-intro">
            <p className="ed-eyebrow">Enrolment Questions</p>
            <h2 id="prog-faq-title" className="ab-h2">
              Frequently asked <em className="ed-accent">questions.</em>
            </h2>
            <p className="ab-manifesto-sub">
              Clear answers on programme differences, delivery, fees, and completion
              requirements.
            </p>
            <div className="ab-commit-links">
              <button
                type="button"
                className="ed-link-btn"
                onClick={() => navigate("/contact")}
              >
                Ask a specific question <Icon name="arrow" size={14} />
              </button>
            </div>
          </div>

          <ul className="ab-commit-list">
            {PROGRAMME_FAQS.map((item, idx) => {
              const isOpen = openIdx === idx;
              return (
                <li
                  key={item.q}
                  className={`ab-commit-item ${isOpen ? "is-open" : ""}`}
                >
                  <button
                    type="button"
                    className="ab-commit-trigger"
                    aria-expanded={isOpen}
                    onClick={() => setOpenIdx(isOpen ? null : idx)}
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
        </div>
      </div>
    </section>
  );
}

/* ───────────────────────── 12. CLOSING GUIDANCE CTA ───────────────────────── */

export function ProgrammeGuidanceCTA({ navigate }: { navigate: Navigate }) {
  return (
    <section className="ab-closing" aria-labelledby="prog-closing-title">
      <div className="ab-inner ab-closing__grid">
        <div>
          <p className="ed-eyebrow">Next Step</p>
          <h2 id="prog-closing-title" className="ab-closing__title">
            Your next chapter deserves the{" "}
            <em className="ed-accent">right direction.</em>
          </h2>
          <p className="ab-closing__copy">
            Explore structured professional learning or speak with our team to understand
            which programme aligns with your ambitions.
          </p>

          <div className="ab-closing__actions">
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
              onClick={() => navigate("/contact")}
            >
              <span className="ed-btn-secondary__ring" aria-hidden="true">
                <Icon name="arrow" size={13} />
              </span>
              <span>Get Programme Guidance</span>
            </button>
          </div>
        </div>

        <div className="ab-closing__signature">
          <SignatureRibbonMark variant="lime" />
        </div>
      </div>
    </section>
  );
}
