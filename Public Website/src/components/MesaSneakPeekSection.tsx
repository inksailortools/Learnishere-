import { useRef, useState } from "react";

type Navigate = (to: string) => void;

type SneakPeekSlide = {
  id: string;
  tag: string;
  tagVariant: "spotlight" | "green";
  spotlightAccent?: string;
  name: string;
  rolePrefix: string;
  roleHighlight: string;
  orgBadge?: { label: string; dark?: boolean };
  description: string;
  image: string;
  imagePosition?: string;
  imageOverlay?: boolean;
  stats?: { label: string; value: string }[];
};

const SNEAK_PEEK_SLIDES: SneakPeekSlide[] = [
  {
    id: "pulsecart-ai",
    tag: "DEMO DAY",
    spotlightAccent: "SPOTLIGHT",
    tagVariant: "spotlight",
    name: "PulseCart AI",
    rolePrefix: "By Aarav Mehta · ",
    roleHighlight: "Cohort 4",
    description:
      "What started as a capstone prototype at LearnIsphere became PulseCart AI — an automated checkout assistant that crossed 120+ live store installs within 10 weeks, built during our Build-in-Public sprint before launching at Demo Day.",
    image:
      "https://images.unsplash.com/photo-1556157382-97eda2d62296?auto=format&fit=crop&w=900&q=80",
    imagePosition: "50% 15%",
    stats: [
      { label: "FEATURED ON", value: "Demo Day #1" },
      { label: "COHORT", value: "Cohort 4" },
    ],
  },
  {
    id: "ananya-rao",
    tag: "Convocation",
    tagVariant: "green",
    name: "Ananya Rao",
    rolePrefix: "Staff Product Engineer, ",
    roleHighlight: "Atlassian",
    orgBadge: { label: "ATLASSIAN" },
    description:
      "Shared her playbook on transitioning from mid-level IC to leading platform architecture, followed by live portfolio and system-design reviews with graduating fellows.",
    image:
      "https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&w=900&q=80",
    imagePosition: "50% 15%",
  },
  {
    id: "rohan-kulkarni",
    tag: "Mentors Live",
    tagVariant: "green",
    name: "Rohan Kulkarni",
    rolePrefix: "Principal AI Architect, ",
    roleHighlight: "Microsoft",
    orgBadge: { label: "Microsoft", dark: true },
    description:
      "Walked learners through production RAG evaluation, latency budgets, and real-world architecture trade-offs during our weekend AI engineering lab.",
    image:
      "https://images.unsplash.com/photo-1560250097-0b93528c311a?auto=format&fit=crop&w=900&q=80",
    imagePosition: "50% 15%",
  },
  {
    id: "elena-vance",
    tag: "Design Week",
    tagVariant: "green",
    name: "Elena Vance",
    rolePrefix: "Design Systems Lead, ",
    roleHighlight: "Figma",
    orgBadge: { label: "Figma" },
    description:
      "Led an intensive studio critique on accessible design tokens, motion choreography, and shipping cohesive multi-platform product interfaces.",
    image:
      "https://images.unsplash.com/photo-1580489944761-15a19d654956?auto=format&fit=crop&w=900&q=80",
    imagePosition: "50% 15%",
  },
  {
    id: "vikram-desai",
    tag: "Builders Fireside",
    tagVariant: "green",
    name: "Vikram Desai",
    rolePrefix: "Co-founder & CTO, ",
    roleHighlight: "FinStack",
    orgBadge: { label: "FinStack", dark: true },
    description:
      "Broke down zero-to-one engineering culture, hiring founding engineers, and scaling resilient fintech APIs to millions of daily requests.",
    image:
      "https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?auto=format&fit=crop&w=900&q=80",
    imagePosition: "50% 15%",
  },
  {
    id: "meera-krishnan",
    tag: "Convocation",
    tagVariant: "green",
    name: "Meera Krishnan",
    rolePrefix: "VP of Engineering, ",
    roleHighlight: "Swiggy",
    orgBadge: { label: "Swiggy" },
    description:
      "Delivered the Cohort 4 keynote on ownership, compounding technical craft, and building high-reliability consumer products at scale.",
    image:
      "https://images.unsplash.com/photo-1551836022-d5d88e9218df?auto=format&fit=crop&w=900&q=80",
    imagePosition: "50% 15%",
    imageOverlay: true,
  },
];

export function MesaSneakPeekSection({ navigate }: { navigate: Navigate }) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  const getStepWidth = () => {
    const track = trackRef.current;
    if (!track) return 680;
    const firstCard = track.querySelector<HTMLElement>(".ftf-card");
    if (!firstCard) return 680;
    return firstCard.offsetWidth + 20;
  };

  const scrollToSlide = (idx: number) => {
    const clamped = Math.max(0, Math.min(SNEAK_PEEK_SLIDES.length - 1, idx));
    setActiveIndex(clamped);
    const track = trackRef.current;
    if (!track) return;
    track.scrollTo({
      left: clamped * getStepWidth(),
      behavior: "smooth",
    });
  };

  const handleTrackScroll = () => {
    const track = trackRef.current;
    if (!track) return;
    const step = getStepWidth();
    if (step <= 0) return;
    const idx = Math.round(track.scrollLeft / step);
    const clamped = Math.max(0, Math.min(SNEAK_PEEK_SLIDES.length - 1, idx));
    if (clamped !== activeIndex) {
      setActiveIndex(clamped);
    }
  };

  const progressPercent = ((activeIndex + 1) / SNEAK_PEEK_SLIDES.length) * 100;

  return (
    <section className="py-16 md:py-20 bg-[#081414] overflow-hidden">
      <div className="ftf-section">
        <div className="ftf-row">
          {/* Left Sticky Column */}
          <div className="ftf-left">
            <h2 className="text-[24px] leading-[1.32] text-white mb-4 font-light">
              <span>Sneak Peek into </span>
              <span className="font-medium">Life at LearnIsphere</span>
            </h2>
            <p className="text-[14px] leading-[1.6] text-white/80 mb-8">
              A glimpse into the builders, mentors, and moments that shape the
              LearnIsphere experience.
            </p>
            <button
              type="button"
              onClick={() => navigate("/courses")}
              className="hidden lg:inline-flex items-center justify-center gap-3 rounded-2xl bg-[#d9e38a] px-8 py-4 text-sm font-semibold uppercase tracking-wide text-[#0b1818] transition hover:bg-[#436b56] hover:text-white cursor-pointer"
            >
              <span>EXPLORE MORE</span>
              <svg
                width="20"
                height="20"
                viewBox="0 0 20 20"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M4.167 10h11.666m0 0L10.833 5m5 5-5 5"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          </div>

          {/* Right Horizontal Card Carousel */}
          <div className="ftf-carousel">
            <div
              ref={trackRef}
              onScroll={handleTrackScroll}
              className="ftf-track"
            >
              {SNEAK_PEEK_SLIDES.map((slide) => (
                <article key={slide.id} className="ftf-card">
                  <div className="ftf-card-img">
                    <img
                      src={slide.image}
                      alt={slide.name}
                      loading="lazy"
                      style={
                        slide.imagePosition
                          ? { objectPosition: slide.imagePosition }
                          : undefined
                      }
                    />
                    {slide.imageOverlay && (
                      <div className="ftf-card-img-overlay" />
                    )}
                    {slide.tagVariant === "spotlight" ? (
                      <span
                        className="ftf-img-tag"
                        style={{
                          background: "rgba(11, 24, 30, 0.82)",
                          border: "1px solid rgba(0, 200, 220, 0.32)",
                        }}
                      >
                        <span className="text-[#00C8DC]">{slide.tag}</span>{" "}
                        <span className="text-[#FFD700]">
                          {slide.spotlightAccent}
                        </span>
                      </span>
                    ) : (
                      <span className="ftf-img-tag pill-green">
                        {slide.tag}
                      </span>
                    )}
                  </div>

                  <div className="ftf-card-text">
                    <div className="ftf-card-top">
                      <h3 className="ftf-card-name">{slide.name}</h3>
                      <p className="ftf-card-role">
                        {slide.rolePrefix}
                        <strong>{slide.roleHighlight}</strong>
                      </p>
                      {slide.orgBadge && (
                        <div className="ftf-card-logo">
                          <span
                            className={
                              slide.orgBadge.dark
                                ? "ftf-org-badge ftf-org-badge--dark"
                                : "ftf-org-badge"
                            }
                          >
                            {slide.orgBadge.label}
                          </span>
                        </div>
                      )}
                      <p className="ftf-card-desc">{slide.description}</p>
                    </div>

                    <div className="ftf-card-bottom">
                      {slide.stats && (
                        <div className="ftf-stat-row">
                          {slide.stats.map((stat) => (
                            <div key={stat.label} className="ftf-stat-chip">
                              <div className="ftf-stat-chip-label">
                                {stat.label}
                              </div>
                              <div className="ftf-stat-chip-value">
                                {stat.value}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </div>

        {/* Bottom Controls: Dots, Progress Line, Prev/Next Buttons */}
        <div className="ftf-controls">
          <div className="ftf-dots" role="tablist" aria-label="Slide pagination">
            {SNEAK_PEEK_SLIDES.map((slide, idx) => (
              <button
                key={slide.id}
                type="button"
                aria-label={`Go to slide ${idx + 1}`}
                aria-selected={activeIndex === idx}
                onClick={() => scrollToSlide(idx)}
                className={`ftf-dot ${activeIndex === idx ? "active" : ""}`}
              />
            ))}
          </div>

          <div className="ftf-progress" aria-hidden="true">
            <div
              className="ftf-progress-bar"
              style={{ width: `${progressPercent}%` }}
            />
          </div>

          <div className="ftf-arrows">
            <button
              type="button"
              id="ftfPrev"
              className="ftf-arrow"
              aria-label="Previous"
              disabled={activeIndex === 0}
              onClick={() => scrollToSlide(activeIndex - 1)}
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                <path
                  d="M10 4l-4 4 4 4"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
            <button
              type="button"
              id="ftfNext"
              className="ftf-arrow"
              aria-label="Next"
              disabled={activeIndex === SNEAK_PEEK_SLIDES.length - 1}
              onClick={() => scrollToSlide(activeIndex + 1)}
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                <path
                  d="M6 4l4 4-4 4"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          </div>
        </div>

        {/* Mobile CTA */}
        <div className="mt-6 lg:hidden">
          <button
            type="button"
            onClick={() => navigate("/courses")}
            className="inline-flex items-center justify-center gap-3 rounded-2xl bg-[#d9e38a] px-7 py-3.5 text-sm font-semibold uppercase tracking-wide text-[#0b1818] transition hover:bg-[#436b56] hover:text-white cursor-pointer"
          >
            <span>EXPLORE MORE</span>
            <svg
              width="18"
              height="18"
              viewBox="0 0 20 20"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M4.167 10h11.666m0 0L10.833 5m5 5-5 5"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </div>
      </div>
    </section>
  );
}
