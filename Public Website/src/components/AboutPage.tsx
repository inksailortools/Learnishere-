import { useEffect, useMemo, useRef, useState } from "react";
import type { CommerceCourse } from "../lib/commerce";
import { AboutScrollProgress, EditorialImageReveal } from "./AboutMotion";
import {
  ABOUT_PHOTOS,
  AboutFinalCTA,
  AboutHero,
  CinematicImageBreak,
  InteractiveValues,
  ScrollManifesto,
  StickyLearningJourney,
  StickyMissionVision,
} from "./AboutSections";
import { Icon } from "./SiteIcon";

type Navigate = (to: string) => void;

export type AboutSiteSettings = {
  institute_name?: string;
  facebook_url?: string;
  instagram_url?: string;
  linkedin_url?: string;
  youtube_url?: string;
  twitter_x_url?: string;
} | null;

const COMMITMENTS = [
  {
    title: "Clear learning expectations",
    detail:
      "Every course and programme states its intended outcomes, prerequisites, and completion structure upfront so learners can choose with confidence.",
    linkLabel: "Explore course catalogue",
    to: "/courses",
  },
  {
    title: "Practical and relevant educational content",
    detail:
      "Curricula are organised around real professional workflows and applied exercises rather than passive memorisation.",
    linkLabel: "Browse short courses",
    to: "/short-courses",
  },
  {
    title: "Transparent programme information",
    detail:
      "Published pricing, curriculum modules, and duration details are visible before enrolment—without hidden fees or artificial urgency.",
    linkLabel: "View programmes",
    to: "/programmes",
  },
  {
    title: "Responsible communication of qualifications and recognition",
    detail:
      "Programme type, awarding details, and certificate eligibility are stated individually. LearnIsphere never claims accreditation unless officially supported.",
    linkLabel: "See programme structure",
    to: "/programmes",
  },
  {
    title: "Accessible digital learning experiences",
    detail:
      "Our platform is designed to work reliably across desktop, tablet, and mobile devices for learners studying from different regions and schedules.",
    linkLabel: "Discover learning bundles",
    to: "/bundles",
  },
  {
    title: "Respect for individual learning journeys",
    detail:
      "Whether you are building one targeted skill or following a longer pathway, our team is available to help you evaluate your options thoughtfully.",
    linkLabel: "Speak with our team",
    to: "/contact",
  },
];

export function AboutPage({
  navigate,
  courses,
  categoriesCount,
  siteSettings,
}: {
  navigate: Navigate;
  courses: CommerceCourse[];
  categoriesCount: number;
  siteSettings?: AboutSiteSettings;
}) {
  const [openCommitment, setOpenCommitment] = useState<number | null>(0);
  const schemaRef = useRef<HTMLScriptElement | null>(null);

  const liveStats = useMemo(() => {
    const items: { value: string; label: string }[] = [];
    if (courses.length > 0) {
      items.push({
        value: String(courses.length).padStart(2, "0"),
        label: "Published Courses",
      });
    }
    const progCount = courses.filter((c) =>
      ["Diploma", "Master's", "Certification"].some(
        (t) => t.toLowerCase() === (c.type || "").toLowerCase(),
      ),
    ).length;
    if (progCount > 0) {
      items.push({
        value: String(progCount).padStart(2, "0"),
        label: "Active Programmes",
      });
    }
    if (categoriesCount > 0) {
      items.push({
        value: String(categoriesCount).padStart(2, "0"),
        label: "Learning Disciplines",
      });
    }
    return items;
  }, [courses, categoriesCount]);

  useEffect(() => {
    const prevTitle = document.title;
    const title = "About LearnIsphere | Purposeful Professional Learning";
    const description =
      "Discover LearnIsphere's purpose, learning philosophy and commitment to practical, accessible professional education designed for meaningful progress.";
    const canonicalUrl = `${window.location.origin}/about`;

    document.title = title;

    const setMeta = (attr: "name" | "property", key: string, content: string) => {
      let el = document.head.querySelector(`meta[${attr}="${key}"]`);
      if (!el) {
        el = document.createElement("meta");
        el.setAttribute(attr, key);
        document.head.appendChild(el);
      }
      el.setAttribute("content", content);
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

    const sameAs = [
      siteSettings?.linkedin_url,
      siteSettings?.instagram_url,
      siteSettings?.youtube_url,
      siteSettings?.twitter_x_url,
      siteSettings?.facebook_url,
    ].filter((u): u is string => Boolean(u && u.trim()));

    const orgName = siteSettings?.institute_name?.trim() || "LearnIsphere";
    const jsonLd = {
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "AboutPage",
          "@id": `${canonicalUrl}#aboutpage`,
          url: canonicalUrl,
          name: title,
          description,
          isPartOf: { "@id": `${window.location.origin}/#website` },
        },
        {
          "@type": "Organization",
          "@id": `${window.location.origin}/#organization`,
          name: orgName,
          url: window.location.origin,
          ...(sameAs.length > 0 ? { sameAs } : {}),
        },
      ],
    };

    const script = document.createElement("script");
    script.type = "application/ld+json";
    script.text = JSON.stringify(jsonLd);
    document.head.appendChild(script);
    schemaRef.current = script;

    return () => {
      document.title = prevTitle;
      if (schemaRef.current && schemaRef.current.parentNode) {
        schemaRef.current.parentNode.removeChild(schemaRef.current);
      }
    };
  }, [siteSettings]);

  return (
    <main className="ab-page">
      <AboutScrollProgress />

      {/* 01. Cinematic Opening Hero */}
      <AboutHero navigate={navigate} />

      {/* 02. Who We Are — Sticky Left Heading + Expanding Studio Canvas */}
      <section className="ab-section ab-ivory" aria-labelledby="who-we-are-title">
        <div className="ab-inner">
          <div className="ab-who-sticky-grid">
            <div className="ab-who-sticky-left">
              <p className="ab-eyebrow ab-eyebrow--ivory">Who We Are</p>
              <h2 id="who-we-are-title" className="ab-h2 ab-h2--ivory">
                Built for the way the world learns today.
              </h2>
              <div className="ab-who-rule" aria-hidden="true" />
              <p className="ab-who-note">
                Structured learning, practical application, and human clarity.
              </p>
            </div>

            <div className="ab-who-right">
              <div className="ab-who-copy">
                <p>
                  LearnIsphere is a professional learning platform designed for individuals
                  who want to develop meaningful capabilities, explore new opportunities and
                  grow with confidence in an evolving world.
                </p>
                <p>
                  We bring together structured learning, practical application and thoughtful
                  educational experiences to make professional development feel more
                  accessible, relevant and purposeful.
                </p>
              </div>

              <figure className="ab-who-figure">
                <EditorialImageReveal
                  parallax
                  src={ABOUT_PHOTOS.whoWeAre}
                  alt="Professionals working together in a bright brick studio environment"
                  className="ab-who-figure__media"
                />
                <figcaption className="ab-who-figure__caption">
                  <span>Real practice</span>
                  <span>Designed for modern teams and independent learners alike.</span>
                </figcaption>
              </figure>
            </div>
          </div>
        </div>
      </section>

      {/* 03. Immersive Scroll Brand Manifesto */}
      <ScrollManifesto />

      {/* 04. Sticky Scroll Mission & Vision */}
      <StickyMissionVision />

      {/* 05. Interactive Scroll-Driven Learning Methodology */}
      <StickyLearningJourney />

      {/* 06. Interactive Core Values Index */}
      <InteractiveValues />

      {/* 07. Full-Bleed Cinematic Visual Break */}
      <CinematicImageBreak />

      {/* 08. Purpose & Human-Centred Learning */}
      <section
        id="about-purpose"
        className="ab-section ab-forest-alt"
        aria-labelledby="purpose-title"
      >
        <div className="ab-inner">
          <div className="ab-purpose-grid">
            <EditorialImageReveal
              parallax
              src={ABOUT_PHOTOS.purpose}
              alt="Mentor and learner reviewing concepts together"
              className="ab-purpose-media"
            />

            <div className="ab-purpose-copy">
              <p className="ed-eyebrow">Our Purpose &amp; People</p>
              <h2 id="purpose-title" className="ab-h2">
                Make professional learning feel{" "}
                <em className="ed-accent">clear, useful and human.</em>
              </h2>
              <p className="ab-manifesto-lead">
                Education should do more than deliver information. It should help people
                understand, apply and move forward with greater confidence.
              </p>
              <p className="ab-manifesto-sub">
                Behind every course on LearnIsphere are curriculum designers and subject
                practitioners focused on human clarity—connecting structured concepts,
                guided practice, and thoughtful feedback.
              </p>
              <div className="ab-people-links">
                <button
                  type="button"
                  className="ed-link-btn"
                  onClick={() => navigate("/instructor-invite")}
                >
                  Collaborate as an educator <Icon name="arrow" size={15} />
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 09. Layered Global Learning Perspective */}
      <section className="ab-section ab-ivory" aria-labelledby="global-title">
        <div className="ab-inner">
          <div className="ab-global-grid">
            <div>
              <p className="ab-eyebrow ab-eyebrow--ivory">Learning Without Boundaries</p>
              <h2 id="global-title" className="ab-h2 ab-h2--ivory">
                Built for learners across backgrounds and borders.
              </h2>
              <p className="ab-global-copy">
                Professional growth looks different for everyone. LearnIsphere is being
                built to support learners across different career stages, schedules and
                geographical boundaries.
              </p>

              <svg
                className="ab-meridian"
                viewBox="0 0 360 120"
                fill="none"
                aria-hidden="true"
              >
                <ellipse cx="180" cy="60" rx="168" ry="48" stroke="currentColor" strokeOpacity="0.18" />
                <ellipse cx="180" cy="60" rx="112" ry="48" stroke="currentColor" strokeOpacity="0.14" />
                <ellipse cx="180" cy="60" rx="52" ry="48" stroke="currentColor" strokeOpacity="0.14" />
                <line x1="12" y1="60" x2="348" y2="60" stroke="currentColor" strokeOpacity="0.16" />
                <line x1="180" y1="12" x2="180" y2="108" stroke="currentColor" strokeOpacity="0.16" />
              </svg>
            </div>

            <div className="ab-global-layered">
              <EditorialImageReveal
                parallax
                src={ABOUT_PHOTOS.globalMain}
                alt="Culturally diverse learners collaborating in natural daylight"
                className="ab-global-media"
              />
              <div className="ab-global-detail" aria-hidden="true">
                <img src={ABOUT_PHOTOS.globalDetail} alt="" loading="lazy" />
              </div>
            </div>
          </div>

          {liveStats.length > 0 && (
            <dl className="ab-stats-strip" aria-label="Live platform overview">
              {liveStats.map((stat) => (
                <div key={stat.label} className="ab-stats-strip__item">
                  <dt>{stat.label}</dt>
                  <dd>{stat.value}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      </section>

      {/* 10. Sticky Commitment Accordion */}
      <section
        id="about-commitment"
        className="ab-section ab-forest"
        aria-labelledby="commitment-title"
      >
        <div className="ab-inner">
          <div className="ab-commit-grid">
            <div className="ab-commit-intro">
              <p className="ed-eyebrow">Our Commitment</p>
              <h2 id="commitment-title" className="ab-h2">
                Your progress deserves a{" "}
                <em className="ed-accent">thoughtful approach.</em>
              </h2>
              <p className="ab-manifesto-sub">
                Credibility in education comes from clarity and honesty—about what a
                course teaches, how it is structured, and what completion represents.
              </p>
              <div className="ab-commit-links">
                <button
                  type="button"
                  className="ed-link-btn"
                  onClick={() => navigate("/contact")}
                >
                  Contact our team <Icon name="arrow" size={14} />
                </button>
              </div>
            </div>

            <ul className="ab-commit-list">
              {COMMITMENTS.map((item, idx) => {
                const isOpen = openCommitment === idx;
                return (
                  <li key={item.title} className={`ab-commit-item ${isOpen ? "is-open" : ""}`}>
                    <button
                      type="button"
                      className="ab-commit-trigger"
                      aria-expanded={isOpen}
                      onClick={() => setOpenCommitment(isOpen ? null : idx)}
                    >
                      <span className="ab-commit-trigger__num">0{idx + 1}</span>
                      <span className="ab-commit-trigger__title">{item.title}</span>
                      <span className="ab-commit-trigger__plus" aria-hidden="true">
                        {isOpen ? "−" : "+"}
                      </span>
                    </button>
                    {isOpen && (
                      <div className="ab-commit-panel">
                        <p>{item.detail}</p>
                        <button
                          type="button"
                          className="ed-link-btn"
                          onClick={() => navigate(item.to)}
                        >
                          {item.linkLabel} <Icon name="arrow" size={14} />
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      </section>

      {/* 11. Platform Exploration */}
      <section className="ab-section ab-ivory" aria-labelledby="ecosystem-title">
        <div className="ab-inner">
          <div className="ab-section-head ab-section-head--ivory">
            <div>
              <p className="ab-eyebrow ab-eyebrow--ivory">Explore The Platform</p>
              <h2 id="ecosystem-title" className="ab-h2 ab-h2--ivory">
                Continue your journey across LearnIsphere.
              </h2>
            </div>
          </div>

          <div className="ab-eco-grid">
            <article className="ab-eco-item ab-eco-item--lead">
              <button
                type="button"
                className="ab-eco-btn"
                onClick={() => navigate("/programmes")}
              >
                <div className="ab-eco-media">
                  <img
                    src={ABOUT_PHOTOS.ecoProgrammes}
                    alt="Learners engaged in a structured professional programme"
                    loading="lazy"
                  />
                </div>
                <div className="ab-eco-body">
                  <span className="ab-eco-kicker">01 · Pathways</span>
                  <h3>Explore Programmes</h3>
                  <p>
                    Structured learning pathways designed around meaningful professional
                    development.
                  </p>
                  <span className="ab-eco-arrow">
                    View programmes <Icon name="arrow" size={15} />
                  </span>
                </div>
              </button>
            </article>

            <article className="ab-eco-item">
              <button
                type="button"
                className="ab-eco-btn"
                onClick={() => navigate("/courses")}
              >
                <div className="ab-eco-media">
                  <img
                    src={ABOUT_PHOTOS.ecoCourses}
                    alt="Focused learner working through course exercises"
                    loading="lazy"
                  />
                </div>
                <div className="ab-eco-body">
                  <span className="ab-eco-kicker">02 · Catalogue</span>
                  <h3>Discover Courses</h3>
                  <p>
                    Build relevant knowledge and practical capabilities through focused
                    learning experiences.
                  </p>
                  <span className="ab-eco-arrow">
                    Browse courses <Icon name="arrow" size={15} />
                  </span>
                </div>
              </button>
            </article>

            <article className="ab-eco-item">
              <button
                type="button"
                className="ab-eco-btn"
                onClick={() => navigate("/resources")}
              >
                <div className="ab-eco-media">
                  <img
                    src={ABOUT_PHOTOS.ecoJournal}
                    alt="Editorial learning guides and study notes"
                    loading="lazy"
                  />
                </div>
                <div className="ab-eco-body">
                  <span className="ab-eco-kicker">03 · Journal</span>
                  <h3>Resources &amp; Insights</h3>
                  <p>
                    Explore perspectives, ideas and resources that support continuous
                    learning.
                  </p>
                  <span className="ab-eco-arrow">
                    Read the journal <Icon name="arrow" size={15} />
                  </span>
                </div>
              </button>
            </article>
          </div>
        </div>
      </section>

      {/* 12. Signature Closing CTA */}
      <AboutFinalCTA navigate={navigate} />
    </main>
  );
}
