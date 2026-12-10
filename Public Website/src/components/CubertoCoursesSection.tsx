import { useEffect, useRef, useState } from "react";

type Navigate = (to: string) => void;

type CourseTrack = {
  id: string;
  num: string;
  title: string;
  description: string;
  to: string;
  artwork: "ribbed" | "triangles" | "circles" | "frames" | "grid";
};

const COURSE_TRACKS: CourseTrack[] = [
  {
    id: "ai-engineering",
    num: "01",
    title: "AI Engineering & LLM Systems",
    description:
      "Master production RAG pipelines, autonomous agents, and model fine-tuning from scratch. Through hands-on labs and live mentor code reviews, you ship real AI applications ready for modern engineering teams.",
    to: "/courses/ai-automation",
    artwork: "ribbed",
  },
  {
    id: "full-stack-web",
    num: "02",
    title: "Full-Stack Web Development",
    description:
      "Build scalable web applications from database architecture to responsive interfaces. Learn React, TypeScript, Node.js, and cloud deployment by shipping complete production projects.",
    to: "/courses/web-development",
    artwork: "triangles",
  },
  {
    id: "ui-ux-design",
    num: "03",
    title: "UI/UX & Product Design",
    description:
      "Turn complex workflows into clear, usable digital products. Master user research, Figma design systems, prototyping, and interaction craft through real-world design critiques.",
    to: "/courses/ui-ux-design",
    artwork: "circles",
  },
  {
    id: "data-analytics",
    num: "04",
    title: "Data Analytics & Visualization",
    description:
      "Transform raw datasets into actionable business decisions. Gain fluency in SQL, Python, statistical modeling, and executive dashboards built on real industry datasets.",
    to: "/courses/business-analysis",
    artwork: "frames",
  },
  {
    id: "cloud-devops",
    num: "05",
    title: "Cloud & DevOps Architecture",
    description:
      "Automate infrastructure, container orchestration, and CI/CD delivery pipelines. Practice deploying resilient, observable systems across AWS, Docker, and Kubernetes.",
    to: "/courses/cloud-computing",
    artwork: "grid",
  },
];

function CardArtwork({ variant }: { variant: CourseTrack["artwork"] }) {
  if (variant === "ribbed") {
    return (
      <div className="cuberto-art cuberto-art--ribbed" aria-hidden="true">
        {Array.from({ length: 8 }).map((_, i) => (
          <span key={i} className="cuberto-rib" />
        ))}
      </div>
    );
  }

  if (variant === "triangles") {
    return (
      <svg
        className="cuberto-art cuberto-art--svg"
        viewBox="0 0 600 374"
        fill="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="cbTriGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#6ed190" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#d9e38a" stopOpacity="0.06" />
          </linearGradient>
        </defs>
        {[0, 1, 2, 3, 4].map((step) => {
          const inset = step * 32;
          return (
            <polygon
              key={step}
              points={`${340 + step * 16},${40 + inset} ${585 - inset * 0.4},${360 - inset * 0.35} ${120 + inset * 0.9},${360 - inset * 0.35}`}
              stroke="url(#cbTriGrad)"
              strokeWidth="1.5"
              fill={step % 2 === 0 ? "rgba(110, 209, 144, 0.04)" : "none"}
            />
          );
        })}
      </svg>
    );
  }

  if (variant === "circles") {
    return (
      <svg
        className="cuberto-art cuberto-art--svg"
        viewBox="0 0 600 374"
        fill="none"
        aria-hidden="true"
      >
        {[70, 120, 170, 220, 270, 320].map((r, i) => (
          <circle
            key={r}
            cx="420"
            cy="240"
            r={r}
            stroke={i % 2 === 0 ? "rgba(110, 209, 144, 0.35)" : "rgba(217, 227, 138, 0.22)"}
            strokeWidth="1.5"
            fill={i === 1 ? "rgba(33, 82, 59, 0.28)" : "none"}
          />
        ))}
      </svg>
    );
  }

  if (variant === "frames") {
    return (
      <svg
        className="cuberto-art cuberto-art--svg"
        viewBox="0 0 600 374"
        fill="none"
        aria-hidden="true"
      >
        {[0, 1, 2, 3, 4].map((i) => (
          <rect
            key={i}
            x={160 + i * 38}
            y={46 + i * 26}
            width={420 - i * 62}
            height={300 - i * 44}
            rx={28 - i * 3}
            stroke={i % 2 === 0 ? "rgba(110, 209, 144, 0.32)" : "rgba(217, 227, 138, 0.22)"}
            strokeWidth="1.5"
            fill={i === 0 ? "rgba(24, 61, 44, 0.22)" : "none"}
          />
        ))}
      </svg>
    );
  }

  return (
    <svg
      className="cuberto-art cuberto-art--svg"
      viewBox="0 0 600 374"
      fill="none"
      aria-hidden="true"
    >
      {Array.from({ length: 7 }).map((_, i) => (
        <line
          key={`v-${i}`}
          x1={170 + i * 68}
          y1="0"
          x2={90 + i * 68}
          y2="374"
          stroke="rgba(110, 209, 144, 0.22)"
          strokeWidth="1.2"
        />
      ))}
      {Array.from({ length: 5 }).map((_, i) => (
        <line
          key={`h-${i}`}
          x1="120"
          y1={65 + i * 70}
          x2="600"
          y2={65 + i * 70}
          stroke="rgba(217, 227, 138, 0.16)"
          strokeWidth="1.2"
        />
      ))}
    </svg>
  );
}

export function CubertoCoursesSection({ navigate }: { navigate: Navigate }) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [progressList, setProgressList] = useState<number[]>(() =>
    COURSE_TRACKS.map((_, i) => (i === 0 ? 1 : 0))
  );
  const [mobileOpen, setMobileOpen] = useState<number>(0);
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)");
    const syncMobile = () => setIsMobile(mq.matches);
    syncMobile();
    mq.addEventListener("change", syncMobile);
    return () => mq.removeEventListener("change", syncMobile);
  }, []);

  useEffect(() => {
    if (isMobile) return;

    let rafId = 0;
    const updateScrollProgress = () => {
      rafId = 0;
      const wrap = wrapRef.current;
      if (!wrap) return;

      const vh = window.innerHeight || 900;
      const wrapTop = wrap.getBoundingClientRect().top + window.scrollY;
      // Trigger each card sequentially using static document offsets (no layout feedback loop):
      // Card 01 starts expanded (~340px). Cards 02-05 start small/collapsed (~112px)
      // and smoothly grow as they rise from 72% viewport height toward 44% viewport height.
      const scrollTriggerY = window.scrollY + vh * 0.72;
      const scrubDistance = Math.max(200, vh * 0.28);

      setProgressList((prev) => {
        let changed = false;
        const next = COURSE_TRACKS.map((_, idx) => {
          if (idx === 0) return 1;
          const cardTriggerStart = wrapTop + 340 + (idx - 1) * 255;
          const raw = (scrollTriggerY - cardTriggerStart) / scrubDistance;
          const clamped = Math.max(0, Math.min(1, raw));
          const rounded = Math.round(clamped * 1000) / 1000;
          if (Math.abs(rounded - (prev[idx] ?? 0)) > 0.002) {
            changed = true;
          }
          return rounded;
        });
        return changed ? next : prev;
      });
    };

    const onScroll = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(updateScrollProgress);
      }
    };

    updateScrollProgress();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [isMobile]);

  return (
    <section className="cuberto-section bg-[#081414] py-16 md:py-24 px-4 sm:px-6 lg:px-10">
      <div className="max-w-[1280px] mx-auto">
        <div className="mb-10 md:mb-12 flex flex-col md:flex-row md:items-end md:justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#6ed190] mb-2">
              Career Learning Tracks
            </p>
            <h2 className="text-3xl sm:text-4xl font-bold text-white tracking-tight">
              What You&apos;ll <span className="mesa-serif-italic">Master</span>
            </h2>
          </div>
          <p className="text-sm text-white/65 max-w-md leading-relaxed">
            Scroll through our core course tracks — each pathway combines live mentorship,
            real-world projects, and verifiable career outcomes.
          </p>
        </div>

        <div ref={wrapRef} className="cuberto-items-wrap">
          <div className="cuberto-items">
          {COURSE_TRACKS.map((track, idx) => {
            const p = isMobile ? (mobileOpen === idx ? 1 : 0) : (progressList[idx] ?? 0);
            const contentOpacity = p <= 0.35 ? 0 : Math.min(1, (p - 0.35) / 0.65);

            return (
              <div
                key={track.id}
                ref={(el) => {
                  cardRefs.current[idx] = el;
                }}
                onClick={() => {
                  if (isMobile) setMobileOpen(idx);
                }}
                className={`cuberto-item ${p > 0.55 ? "is-active" : ""}`}
                style={
                  {
                    "--p": p,
                    "--content-opacity": contentOpacity,
                  } as React.CSSProperties
                }
              >
                <div className="cuberto-item__fill" />
                <div className="cuberto-item__bg">
                  <CardArtwork variant={track.artwork} />
                </div>

                <div className="cuberto-item__head">
                  <div className="cuberto-item__num">{track.num}</div>
                  <div className="cuberto-item__title">
                    <h3>{track.title}</h3>
                  </div>
                </div>

                <div className="cuberto-item__accordion">
                  <div className="cuberto-item__accordion-inner">
                    <div className="cuberto-item__content">
                      <div className="cuberto-item__text">
                        <p>{track.description}</p>
                      </div>
                      <div className="cuberto-item__action">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            navigate(track.to);
                          }}
                          className="cuberto-more-btn"
                        >
                          <span className="cuberto-more-btn__title">
                            <span data-text="Explore">Explore</span>
                          </span>
                          <span className="cuberto-more-btn__icon">
                            <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
                              <path
                                stroke="currentColor"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                d="M3 13 13 3m0 8.65V3H4.35"
                              />
                            </svg>
                          </span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
          </div>
        </div>
      </div>
    </section>
  );
}
