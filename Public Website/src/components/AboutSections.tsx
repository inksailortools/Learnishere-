import { useEffect, useRef, useState } from "react";
import {
  motion,
  useMotionValueEvent,
  useReducedMotion,
  useScroll,
  useTransform,
} from "motion/react";
import {
  ABOUT_EASE,
  EditorialImageReveal,
  MaskedLine,
  SignatureRibbonMark,
} from "./AboutMotion";
import { Icon } from "./SiteIcon";

type Navigate = (to: string) => void;

export const ABOUT_PHOTOS = {
  // Candid collaborative learning & human-centric documentary imagery
  hero: "https://images.unsplash.com/photo-1521737604893-d14cc237f11d?auto=format&fit=crop&w=1400&q=82",
  whoWeAre: "/about-who-we-are.jpg",
  mission: "https://images.unsplash.com/photo-1587135991058-8816b028691f?auto=format&fit=crop&w=1400&q=82",
  vision: "https://images.unsplash.com/photo-1517048676732-d65bc937f952?auto=format&fit=crop&w=1400&q=82",
  understand: "https://images.unsplash.com/photo-1550592704-6c76defa9985?auto=format&fit=crop&w=1400&q=82",
  apply: "https://images.unsplash.com/photo-1517245386807-bb43f82c33c4?auto=format&fit=crop&w=1400&q=82",
  reflect: "https://images.unsplash.com/photo-1573497491208-6b1acb260507?auto=format&fit=crop&w=1400&q=82",
  progress: "https://images.unsplash.com/photo-1579017308347-e53e0d2fc5e9?auto=format&fit=crop&w=1400&q=82",
  clarity: "https://images.unsplash.com/photo-1761322572550-967ea8c0bfd9?auto=format&fit=crop&w=1400&q=82",
  practice: "https://images.unsplash.com/photo-1542744173-8e7e53415bb0?auto=format&fit=crop&w=1400&q=82",
  integrity: "https://images.unsplash.com/photo-1524178232363-1fb2b075b655?auto=format&fit=crop&w=1400&q=82",
  access: "https://images.unsplash.com/photo-1523240795612-9a054b0db644?auto=format&fit=crop&w=1400&q=82",
  cinematicBreak: "https://images.unsplash.com/photo-1522202176988-66273c2fd55f?auto=format&fit=crop&w=1600&q=82",
  purpose: "https://images.unsplash.com/photo-1573497491208-6b1acb260507?auto=format&fit=crop&w=1200&q=82",
  globalMain: "https://images.unsplash.com/photo-1523240795612-9a054b0db644?auto=format&fit=crop&w=1400&q=82",
  globalDetail: "https://images.unsplash.com/photo-1550592704-6c76defa9985?auto=format&fit=crop&w=900&q=82",
  ecoProgrammes: "https://images.unsplash.com/photo-1517245386807-bb43f82c33c4?auto=format&fit=crop&w=1200&q=82",
  ecoCourses: "https://images.unsplash.com/photo-1587135991058-8816b028691f?auto=format&fit=crop&w=1000&q=82",
  ecoJournal: "https://images.unsplash.com/photo-1550592704-6c76defa9985?auto=format&fit=crop&w=1000&q=82",
};

function scrollToId(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  const top = el.getBoundingClientRect().top + window.scrollY - 84;
  window.scrollTo({ top, behavior: "smooth" });
}

/* ───────────────────────── 01. CINEMATIC HERO ───────────────────────── */

export function AboutHero({ navigate }: { navigate: Navigate }) {
  const reduce = useReducedMotion();
  const heroRef = useRef<HTMLElement | null>(null);
  const { scrollYProgress } = useScroll({
    target: heroRef,
    offset: ["start start", "end start"],
  });

  const frameScale = useTransform(scrollYProgress, [0, 1], reduce ? [1, 1] : [1, 1.05]);
  const frameY = useTransform(scrollYProgress, [0, 1], reduce ? [0, 0] : [0, 36]);

  return (
    <section
      id="about-hero"
      ref={heroRef}
      className="ed-hero ed-hero--about"
      aria-labelledby="about-hero-title"
    >
      <div className="ed-hero__bg" aria-hidden="true" />
      <div className="ed-hero__inner">
        <motion.div
          className="ed-masthead"
          initial={reduce ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: reduce ? 0 : 0.55, ease: ABOUT_EASE }}
        >
          <span className="ed-masthead__label">
            <span className="ed-masthead__dot" aria-hidden="true" />
            About LearnIsphere
          </span>
          <span className="ed-masthead__rule" aria-hidden="true" />
          <span className="ed-masthead__meta">Purposeful Professional Learning</span>
        </motion.div>

        <div className="ab-hero-grid">
          <div className="ab-hero-copy">
            <motion.p
              className="ed-eyebrow"
              initial={reduce ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: reduce ? 0 : 0.55, delay: reduce ? 0 : 0.08 }}
            >
              About LearnIsphere
            </motion.p>

            <h1 id="about-hero-title" className="ab-hero-title">
              <MaskedLine delay={0.12}>Learning with purpose.</MaskedLine>
              <MaskedLine delay={0.22}>
                Progress with <em className="ed-accent">confidence.</em>
              </MaskedLine>
            </h1>

            <motion.p
              className="ed-lede"
              initial={reduce ? false : { opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: reduce ? 0 : 0.65, ease: ABOUT_EASE, delay: reduce ? 0 : 0.32 }}
            >
              We are building a global learning experience that connects knowledge with
              practical capability, helping ambitious individuals move forward with clarity
              and confidence.
            </motion.p>

            <motion.div
              className="ed-actions"
              initial={reduce ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: reduce ? 0 : 0.6, ease: ABOUT_EASE, delay: reduce ? 0 : 0.4 }}
            >
              <button
                type="button"
                className="ed-btn-primary"
                onClick={() => navigate("/programmes")}
              >
                <span>Explore Our Programmes</span>
                <span className="ed-btn-primary__icon" aria-hidden="true">
                  <Icon name="arrow" size={16} />
                </span>
              </button>
              <button
                type="button"
                className="ed-btn-secondary"
                onClick={() => scrollToId("learning-philosophy")}
              >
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
                <span>Discover Our Approach</span>
              </button>
            </motion.div>

            <motion.div
              className="ab-scroll-cue"
              initial={reduce ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: reduce ? 0 : 0.6, delay: reduce ? 0 : 0.55 }}
            >
              <span className="ab-scroll-cue__line" aria-hidden="true" />
              <span>Scroll to read the story</span>
            </motion.div>
          </div>

          <motion.figure
            className="ab-hero-figure"
            style={{ y: frameY, scale: frameScale }}
          >
            <EditorialImageReveal
              eager
              src={ABOUT_PHOTOS.hero}
              alt="Professionals collaborating in a candid learning discussion"
              className="ab-hero-frame"
            />
            <figcaption className="ab-hero-caption">
              <span className="ab-hero-caption__index">01</span>
              <span>Designed around real people, real ambitions and meaningful progress.</span>
            </figcaption>
          </motion.figure>
        </div>
      </div>
    </section>
  );
}

/* ───────────────────────── 03. SCROLL BRAND MANIFESTO ───────────────────────── */

const MANIFESTO_LINES = [
  { text: "Knowledge creates", accent: "possibility." },
  { text: "Capability creates", accent: "progress." },
  { text: "Learning creates", accent: "forward motion." },
];

export function ScrollManifesto() {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLElement | null>(null);
  const [activeLine, setActiveLine] = useState(0);

  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ["start 65%", "end 45%"],
  });

  useMotionValueEvent(scrollYProgress, "change", (v) => {
    if (v < 0.34) setActiveLine(0);
    else if (v < 0.68) setActiveLine(1);
    else setActiveLine(2);
  });

  return (
    <section
      ref={ref}
      className="ab-manifesto-band"
      aria-label="LearnIsphere brand manifesto"
    >
      <div className="ab-inner ab-manifesto-band__inner">
        <div className="ab-manifesto-band__top">
          <p className="ed-eyebrow">What Drives LearnIsphere</p>
          <SignatureRibbonMark variant="lime" className="ab-manifesto-band__mark" />
        </div>

        <div className="ab-manifesto-lines">
          {MANIFESTO_LINES.map((line, idx) => {
            const isCurrent = reduce ? true : activeLine === idx;
            const isPast = !reduce && idx < activeLine;
            return (
              <p
                key={line.accent}
                className={`ab-manifesto-line ${isCurrent ? "is-current" : ""} ${
                  isPast ? "is-past" : ""
                }`}
              >
                {line.text} <em className="ed-accent">{line.accent}</em>
              </p>
            );
          })}
        </div>
      </div>
    </section>
  );
}

/* ───────────────────────── 04. STICKY MISSION & VISION ───────────────────────── */

const MV_ITEMS = [
  {
    num: "01",
    label: "Our Mission",
    text: "To make professional learning more accessible, practical and purposeful through thoughtfully designed educational experiences that support meaningful development.",
    image: ABOUT_PHOTOS.mission,
    alt: "Focused learner reading and writing structured notes",
  },
  {
    num: "02",
    label: "Our Vision",
    text: "To build a globally accessible learning platform where individuals can develop relevant capabilities, embrace new opportunities and pursue lifelong progress.",
    image: ABOUT_PHOTOS.vision,
    alt: "Professionals discussing ideas together in a collaborative session",
  },
];

export function StickyMissionVision() {
  const [activeIdx, setActiveIdx] = useState(0);
  const refs = useRef<(HTMLElement | null)[]>([]);

  useEffect(() => {
    const els = refs.current.filter((e): e is HTMLElement => Boolean(e));
    if (els.length === 0) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const idx = Number((entry.target as HTMLElement).dataset.mvIndex || 0);
            setActiveIdx(idx);
          }
        }
      },
      { rootMargin: "-35% 0px -45% 0px", threshold: 0 },
    );
    els.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  const current = MV_ITEMS[activeIdx] || MV_ITEMS[0];

  return (
    <section className="ab-section ab-ivory" aria-labelledby="mv-heading">
      <div className="ab-inner">
        <div className="ab-sticky-mv">
          <div className="ab-sticky-mv__left">
            <p className="ab-eyebrow ab-eyebrow--ivory">Direction &amp; Intent</p>
            <h2 id="mv-heading" className="ab-h2 ab-h2--ivory">
              Institutional purpose, built for the long term.
            </h2>

            <div className="ab-sticky-mv__visual" aria-hidden="true">
              {MV_ITEMS.map((item, idx) => (
                <img
                  key={item.num}
                  src={item.image}
                  alt={item.alt}
                  className={activeIdx === idx ? "is-visible" : ""}
                />
              ))}
              <span className="ab-sticky-mv__chapter">Chapter {current.num}</span>
            </div>
          </div>

          <div className="ab-sticky-mv__right">
            {MV_ITEMS.map((item, idx) => (
              <article
                key={item.num}
                ref={(el) => {
                  refs.current[idx] = el;
                }}
                data-mv-index={idx}
                className={`ab-mv-chapter ${activeIdx === idx ? "is-active" : ""}`}
              >
                <span className="ab-mv-num">{item.num}</span>
                <div className="ab-mv-content">
                  <h3>{item.label}</h3>
                  <p>{item.text}</p>
                </div>
              </article>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

/* ───────────────────────── 05. INTERACTIVE LEARNING METHODOLOGY ───────────────────────── */

const JOURNEY_STAGES = [
  {
    num: "01",
    title: "Understand",
    copy: "Build a strong foundation through clearly structured concepts and relevant knowledge.",
    image: ABOUT_PHOTOS.understand,
    alt: "Focused individual study and structured note-taking",
  },
  {
    num: "02",
    title: "Apply",
    copy: "Connect learning with practical activities, meaningful exercises and real-world contexts.",
    image: ABOUT_PHOTOS.apply,
    alt: "Learners collaborating on a practical exercise",
  },
  {
    num: "03",
    title: "Reflect",
    copy: "Strengthen understanding through assessments, reflection and opportunities to identify areas for improvement.",
    image: ABOUT_PHOTOS.reflect,
    alt: "Mentor and learner reviewing work thoughtfully",
  },
  {
    num: "04",
    title: "Progress",
    copy: "Develop confidence and build capabilities that support continued professional growth.",
    image: ABOUT_PHOTOS.progress,
    alt: "Professional moving forward with confidence in their workspace",
  },
];

export function StickyLearningJourney() {
  const [activeStage, setActiveStage] = useState(0);
  const stageRefs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    if (!mq.matches) return;
    const els = stageRefs.current.filter((e): e is HTMLButtonElement => Boolean(e));
    if (els.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const idx = Number((entry.target as HTMLElement).dataset.stageIdx || 0);
            setActiveStage(idx);
          }
        }
      },
      { rootMargin: "-35% 0px -45% 0px", threshold: 0 },
    );

    els.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  const current = JOURNEY_STAGES[activeStage] || JOURNEY_STAGES[0];
  const progressPct = ((activeStage + 1) / JOURNEY_STAGES.length) * 100;

  return (
    <section
      id="learning-philosophy"
      className="ab-section ab-forest"
      aria-labelledby="philosophy-title"
    >
      <div className="ab-inner">
        <div className="ab-section-head">
          <div>
            <p className="ed-eyebrow">Our Learning Philosophy</p>
            <h2 id="philosophy-title" className="ab-h2">
              From understanding to{" "}
              <em className="ed-accent">real-world capability.</em>
            </h2>
          </div>
          <p className="ab-section-head__copy">
            Our learning approach connects structured knowledge with practical application,
            helping learners develop understanding that extends beyond the classroom.
          </p>
        </div>

        <div className="ab-journey-grid">
          {/* Interactive Stage List */}
          <div className="ab-journey-list" role="tablist" aria-label="Learning methodology stages">
            <div className="ab-journey-progress" aria-hidden="true">
              <div
                className="ab-journey-progress__fill"
                style={{ height: `${progressPct}%` }}
              />
            </div>

            {JOURNEY_STAGES.map((stage, idx) => {
              const isActive = activeStage === idx;
              const isDone = idx < activeStage;
              return (
                <button
                  key={stage.num}
                  ref={(el) => {
                    stageRefs.current[idx] = el;
                  }}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  data-stage-idx={idx}
                  onClick={() => setActiveStage(idx)}
                  className={`ab-journey-step ${isActive ? "is-active" : ""} ${
                    isDone ? "is-done" : ""
                  }`}
                >
                  <span className="ab-journey-step__num">{stage.num}</span>
                  <div className="ab-journey-step__body">
                    <h3>{stage.title}</h3>
                    <p>{stage.copy}</p>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Sticky Contextual Visual Panel */}
          <div className="ab-journey-visual">
            <div className="ab-journey-visual__frame">
              {JOURNEY_STAGES.map((stage, idx) => (
                <img
                  key={stage.num}
                  src={stage.image}
                  alt={stage.alt}
                  className={activeStage === idx ? "is-visible" : ""}
                />
              ))}
              <div className="ab-journey-visual__caption">
                <span>
                  Stage {current.num} · {current.title}
                </span>
                <p>{current.copy}</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ───────────────────────── 06. INTERACTIVE CORE VALUES ───────────────────────── */

const VALUE_ITEMS = [
  {
    num: "01",
    title: "Clarity",
    copy: "Know where you are going and what each step is designed to achieve.",
    image: ABOUT_PHOTOS.clarity,
    alt: "Focused study notes and clear planning",
  },
  {
    num: "02",
    title: "Practice",
    copy: "Turn concepts into capability through meaningful activities and projects.",
    image: ABOUT_PHOTOS.practice,
    alt: "Hands-on collaborative workshop session",
  },
  {
    num: "03",
    title: "Integrity",
    copy: "Describe programme recognition, outcomes and evidence responsibly.",
    image: ABOUT_PHOTOS.integrity,
    alt: "Thoughtful academic discussion in a seminar room",
  },
  {
    num: "04",
    title: "Access",
    copy: "Design a responsive, inclusive experience for learners around the world.",
    image: ABOUT_PHOTOS.access,
    alt: "Diverse learners studying together in daylight",
  },
];

export function InteractiveValues() {
  const [activeIdx, setActiveIdx] = useState(0);
  const current = VALUE_ITEMS[activeIdx] || VALUE_ITEMS[0];

  return (
    <section
      id="about-principles"
      className="ab-section ab-ivory"
      aria-labelledby="principles-title"
    >
      <div className="ab-inner">
        <div className="ab-section-head ab-section-head--ivory">
          <div>
            <p className="ab-eyebrow ab-eyebrow--ivory">What Guides Us</p>
            <h2 id="principles-title" className="ab-h2 ab-h2--ivory">
              Principles that shape every learning experience.
            </h2>
          </div>
        </div>

        <div className="ab-values-split">
          <div className="ab-values-index">
            {VALUE_ITEMS.map((item, idx) => {
              const isActive = activeIdx === idx;
              return (
                <button
                  key={item.num}
                  type="button"
                  className={`ab-value-row ${isActive ? "is-active" : ""}`}
                  onMouseEnter={() => setActiveIdx(idx)}
                  onFocus={() => setActiveIdx(idx)}
                  onClick={() => setActiveIdx(idx)}
                  aria-expanded={isActive}
                >
                  <div className="ab-value-row__head">
                    <span className="ab-value-row__num">{item.num}</span>
                    <h3>{item.title}</h3>
                    <span className="ab-value-row__rule" aria-hidden="true" />
                  </div>
                  <p className="ab-value-row__copy">{item.copy}</p>
                </button>
              );
            })}
          </div>

          <div className="ab-values-visual">
            <div className="ab-values-visual__frame">
              {VALUE_ITEMS.map((item, idx) => (
                <img
                  key={item.num}
                  src={item.image}
                  alt={item.alt}
                  className={activeIdx === idx ? "is-visible" : ""}
                />
              ))}
              <div className="ab-values-visual__tag">
                <span>
                  {current.num} — {current.title}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ───────────────────────── 07. FULL-BLEED CINEMATIC BREAK ───────────────────────── */

export function CinematicImageBreak() {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLElement | null>(null);
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ["start end", "end start"],
  });
  const y = useTransform(scrollYProgress, [0, 1], reduce ? [0, 0] : [-36, 36]);

  return (
    <section ref={ref} className="ab-cinematic" aria-label="Shared possibilities">
      <motion.div className="ab-cinematic__media" style={{ y }}>
        <img
          src={ABOUT_PHOTOS.cinematicBreak}
          alt="Learners collaborating together in natural daylight"
          loading="lazy"
          decoding="async"
        />
      </motion.div>
      <div className="ab-cinematic__scrim" aria-hidden="true" />
      <div className="ab-inner ab-cinematic__inner">
        <p className="ab-cinematic__statement">
          <span>Different ambitions.</span>
          <span>
            Shared <em className="ed-accent">possibilities.</em>
          </span>
        </p>
      </div>
    </section>
  );
}

/* ───────────────────────── 12. SIGNATURE CLOSING CTA ───────────────────────── */

export function AboutFinalCTA({ navigate }: { navigate: Navigate }) {
  return (
    <section className="ab-closing" aria-labelledby="closing-title">
      <div className="ab-inner ab-closing__grid">
        <div>
          <p className="ed-eyebrow">Begin With Intention</p>
          <h2 id="closing-title" className="ab-closing__title">
            Your next chapter begins with{" "}
            <em className="ed-accent">learning.</em>
          </h2>
          <p className="ab-closing__copy">
            Discover learning experiences designed to help you build knowledge, develop
            capability and move forward with purpose.
          </p>

          <div className="ab-closing__actions">
            <button
              type="button"
              className="ed-btn-primary"
              onClick={() => navigate("/programmes")}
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
              <span>Speak With Our Team</span>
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
