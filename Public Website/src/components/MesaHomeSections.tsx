import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { motion, useReducedMotion } from "motion/react";
import { formatCoursePrice, type CommerceCourse } from "../lib/commerce";
import { faqs, instructors } from "../data";
import { Icon } from "./SiteIcon";

type Navigate = (to: string) => void;

export function MesaHero({
  navigate,
}: {
  navigate: Navigate;
}) {
  const [videoOpen, setVideoOpen] = useState(false);
  const reduceMotion = useReducedMotion();
  const videoCardRef = useRef<HTMLDivElement | null>(null);
  const playBtnRef = useRef<HTMLSpanElement | null>(null);
  const playIconRef = useRef<HTMLSpanElement | null>(null);
  const motionRef = useRef({
    targetX: 0,
    targetY: 0,
    posX: 0,
    posY: 0,
    hovering: false,
    pressed: false,
    rafId: 0,
    lastTime: 0,
  });

  useEffect(() => {
    const state = motionRef.current;
    return () => {
      if (state.rafId) cancelAnimationFrame(state.rafId);
    };
  }, []);

  const scheduleFrame = () => {
    const state = motionRef.current;
    if (state.rafId) return;
    state.lastTime = performance.now();

    const tick = (now: number) => {
      const dt = Math.min((now - state.lastTime) / 1000, 0.05);
      state.lastTime = now;

      const factor = 1 - Math.exp(-9.5 * dt);
      state.posX += (state.targetX - state.posX) * factor;
      state.posY += (state.targetY - state.posY) * factor;

      const dx = state.targetX - state.posX;
      const dy = state.targetY - state.posY;
      const dist = Math.hypot(dx, dy);

      const baseScale = state.pressed ? 0.9 : state.hovering ? 1.1 : 1;
      const stretch = Math.min(dist * 0.001, 0.14) * 1.5;
      const angle = dist > 0.5 ? (Math.atan2(dy, dx) * 180) / Math.PI : 0;

      if (playBtnRef.current) {
        playBtnRef.current.style.transform = `translate3d(${state.posX.toFixed(2)}px, ${state.posY.toFixed(2)}px, 0) rotate(${angle.toFixed(2)}deg) scale(${(baseScale * (1 + stretch)).toFixed(4)}, ${(baseScale * (1 - stretch)).toFixed(4)})`;
      }
      if (playIconRef.current) {
        playIconRef.current.style.transform = `rotate(${(-angle).toFixed(2)}deg)`;
      }

      if (dist > 0.15 || state.hovering) {
        state.rafId = requestAnimationFrame(tick);
      } else {
        state.posX = state.targetX;
        state.posY = state.targetY;
        if (playBtnRef.current) {
          playBtnRef.current.style.transform = `translate3d(0px, 0px, 0) scale(${baseScale})`;
        }
        if (playIconRef.current) {
          playIconRef.current.style.transform = "rotate(0deg)";
        }
        state.rafId = 0;
      }
    };

    state.rafId = requestAnimationFrame(tick);
  };

  const handleVideoPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (reduceMotion || e.pointerType === "touch" || !videoCardRef.current) return;
    const rect = videoCardRef.current.getBoundingClientRect();
    const pad = 44;
    const maxX = Math.max(0, rect.width / 2 - pad);
    const maxY = Math.max(0, rect.height / 2 - pad);
    const rawX = e.clientX - (rect.left + rect.width / 2);
    const rawY = e.clientY - (rect.top + rect.height / 2);
    motionRef.current.targetX = Math.max(-maxX, Math.min(maxX, rawX));
    motionRef.current.targetY = Math.max(-maxY, Math.min(maxY, rawY));
    motionRef.current.hovering = true;
    scheduleFrame();
  };

  const handleVideoPointerLeave = () => {
    motionRef.current.targetX = 0;
    motionRef.current.targetY = 0;
    motionRef.current.hovering = false;
    motionRef.current.pressed = false;
    scheduleFrame();
  };

  const handleVideoPointerDown = () => {
    if (reduceMotion) return;
    motionRef.current.pressed = true;
    scheduleFrame();
  };

  const handleVideoPointerUp = () => {
    motionRef.current.pressed = false;
    scheduleFrame();
  };

  return (
    <section
      className="relative overflow-hidden pt-28 pb-16 md:pt-36 md:pb-20 px-4 sm:px-6 lg:px-10"
      style={{ background: "linear-gradient(180deg, #081414 0%, #0b1818 100%)" }}
    >
      {/* Subtle radial top-right forest glow */}
      <div
        className="pointer-events-none absolute -top-40 right-0 w-[640px] h-[520px] rounded-full blur-[130px] opacity-35"
        style={{ background: "radial-gradient(circle, #21523b 0%, transparent 70%)" }}
      />

      <div className="relative z-10 max-w-[1280px] mx-auto grid gap-10 lg:grid-cols-[0.88fr_1.12fr] items-center">
        {/* Left Column */}
        <motion.div
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] as const }}
          className="space-y-6"
        >
          <h1 className="text-3xl sm:text-4xl lg:text-[44px] font-bold tracking-tight text-white leading-[1.16]">
            Learn Skills That{" "}
            <span className="mesa-serif-italic text-[42px] sm:text-[50px] lg:text-[54px] font-normal">
              Build
            </span>{" "}
            Real Careers.
          </h1>

          {/* 3 Icon Quick Facts */}
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2.5 text-sm text-white/85">
            <span className="inline-flex items-center gap-2">
              <span className="text-[#6ed190]">
                <Icon name="clock" size={16} />
              </span>
              12–24 Weeks
            </span>
            <span className="inline-flex items-center gap-2">
              <span className="text-[#6ed190]">
                <Icon name="level" size={16} />
              </span>
              Live & Self-Paced
            </span>
            <span className="inline-flex items-center gap-2">
              <span className="text-[#6ed190]">
                <Icon name="globe" size={16} />
              </span>
              Global Cohort
            </span>
          </div>

          {/* 3 Outlined Pill Tags */}
          <div className="flex flex-wrap gap-2.5">
            {["AI-focused", "Learn by building", "Practitioner-led"].map((tag) => (
              <span
                key={tag}
                className="rounded-full border border-[#6ed190]/35 bg-[#183d2c]/55 px-4 py-1.5 text-xs font-medium text-[#f0fff5]"
              >
                {tag}
              </span>
            ))}
          </div>

          {/* Primary CTA */}
          <div className="pt-1">
            <button
              type="button"
              onClick={() => navigate("/courses")}
              className="ed-btn-primary"
            >
              <span>KNOW MORE</span>
              <span className="ed-btn-primary__icon" aria-hidden="true">
                <Icon name="arrow" size={16} />
              </span>
            </button>
          </div>

          {/* Divider + Cream Trust Strips */}
          <div className="border-t border-white/15 pt-5">
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <p className="text-[11px] text-white/60 mb-1.5">Built by mentors from:</p>
                <div className="rounded-xl bg-[#fefaf5] px-3 py-2 flex items-center justify-around gap-2 text-[#0b1818] text-[11px] font-bold">
                  <span>Google</span>
                  <span className="text-black/25">|</span>
                  <span>Microsoft</span>
                </div>
              </div>
              <div>
                <p className="text-[11px] text-white/60 mb-1.5">Practitioners from:</p>
                <div className="rounded-xl bg-[#fefaf5] px-3 py-2 flex items-center justify-around gap-1.5 text-[#0b1818] text-[10.5px] font-bold">
                  <span>Stripe</span>
                  <span>CRED</span>
                  <span>Swiggy</span>
                  <span>Zomato</span>
                </div>
              </div>
              <div>
                <p className="text-[11px] text-white/60 mb-1.5">Verified Outcomes:</p>
                <div className="rounded-xl bg-[#fefaf5] px-3 py-2 flex items-center justify-center text-[#0b1818] text-[11px] font-bold">
                  500+ Hiring Partners
                </div>
              </div>
            </div>
          </div>
        </motion.div>

        {/* Right Column: Video Preview Card */}
        <motion.div
          initial={{ opacity: 0, scale: 0.97 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.55, delay: 0.1 }}
          className="relative"
        >
          <div
            ref={videoCardRef}
            onClick={() => setVideoOpen(true)}
            onPointerMove={handleVideoPointerMove}
            onPointerLeave={handleVideoPointerLeave}
            onPointerDown={handleVideoPointerDown}
            onPointerUp={handleVideoPointerUp}
            className="group relative cursor-pointer overflow-hidden rounded-[26px] border border-[#6ed190]/25 bg-[#0f211e] shadow-[0_30px_80px_rgba(0,0,0,0.55)] aspect-[16/10] transition-transform duration-[1100ms] ease-[cubic-bezier(0.16,1,0.3,1)] hover:scale-[0.985]"
          >
            <video
              className="h-full w-full object-cover opacity-80 group-hover:scale-[1.05] transition-transform duration-[1100ms] ease-[cubic-bezier(0.16,1,0.3,1)]"
              src="https://assets.mixkit.co/videos/23043/23043-720.mp4"
              autoPlay
              loop
              muted
              playsInline
              preload="metadata"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#081414]/90 via-[#081414]/35 to-transparent" />

            {/* Overlay text matching Mesa */}
            <div className="absolute left-6 right-6 bottom-6 flex items-end justify-between gap-4 pointer-events-none">
              <div className="space-y-3">
                <p className="text-xl sm:text-2xl lg:text-3xl font-bold text-white leading-tight max-w-sm">
                  The world needs{" "}
                  <span className="text-[#d9e38a]">builders,</span> not passive watchers
                </p>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#183d2c]/90 border border-[#6ed190]/35 px-3 py-1 text-xs font-semibold text-[#6ed190]">
                  <Icon name="clock" size={13} /> 2 min overview
                </span>
              </div>

              <div className="rounded-xl bg-[#081414]/80 border border-white/15 px-3.5 py-2 text-right backdrop-blur-md hidden sm:block">
                <p className="text-xs font-bold text-white">LearnIsphere</p>
                <p className="text-[10px] text-[#6ed190]">Interactive Platform</p>
              </div>
            </div>

            {/* Cursor-Following Play Button (centered at rest, glides to pointer inside frame) */}
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <span
                ref={playBtnRef}
                className="grid h-[70px] w-[70px] place-items-center rounded-full bg-white text-[#081414] shadow-2xl will-change-transform"
              >
                <span ref={playIconRef} className="grid place-items-center will-change-transform">
                  <Icon name="play" size={24} />
                </span>
              </span>
            </div>
          </div>
        </motion.div>
      </div>

      {/* Video Modal */}
      {videoOpen && (
        <div
          onClick={() => setVideoOpen(false)}
          className="fixed inset-0 z-[120] flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl overflow-hidden rounded-3xl border border-[#6ed190]/30 bg-[#0b1818] shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-white/10 px-5 py-3">
              <span className="text-xs font-bold uppercase tracking-wider text-[#d9e38a]">
                LearnIsphere Platform Walkthrough
              </span>
              <button
                type="button"
                onClick={() => setVideoOpen(false)}
                className="rounded-lg px-2.5 py-1 text-xs font-bold text-white/75 hover:bg-white/10"
              >
                Close ✕
              </button>
            </div>
            <video
              className="w-full aspect-video bg-black"
              src="https://assets.mixkit.co/videos/23043/23043-720.mp4"
              controls
              autoPlay
            />
          </div>
        </div>
      )}
    </section>
  );
}

export function MesaSupportersGrid() {
  const mentors = instructors
    .slice(0, 4)
    .map((m) => ({ name: m.name, role: m.area, bio: "Industry mentor guiding practical capstone projects.", image: m.image }))
    .concat([
      {
        name: "Rohan Deshmukh",
        role: "Staff AI Engineer · ex-Atlassian",
        bio: "Built production LLM agents and high-throughput developer workflows.",
        image: instructors[0].image,
      },
      {
        name: "Ananya Kapoor",
        role: "VP Product · ex-Razorpay",
        bio: "Led consumer fintech product lines scaling to 15M+ active users.",
        image: instructors[1].image,
      },
    ]);

  return (
    <section className="py-12 px-4 sm:px-6 lg:px-10 bg-[#081414]">
      <div className="max-w-[1280px] mx-auto">
        <div className="flex flex-wrap items-end justify-between gap-4 mb-7">
          <h2 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">
            Mentors & <span className="mesa-serif-italic">Practitioners</span>
          </h2>
          <span className="text-xs font-medium text-white/60">....and 40+ industry builders</span>
        </div>

        <div className="grid gap-4 grid-cols-2 sm:grid-cols-3 lg:grid-cols-6">
          {mentors.map((m) => (
            <article
              key={m.name}
              className="rounded-2xl border border-[#6ed190]/20 bg-[#0f211e] p-3.5 flex flex-col justify-between hover:border-[#d9e38a]/50 transition"
            >
              <div>
                <div className="relative mb-3 aspect-square overflow-hidden rounded-xl bg-[#6ed190]/15 border border-dashed border-[#6ed190]/35">
                  <img src={m.image} alt={m.name} className="h-full w-full object-cover" loading="lazy" />
                </div>
                <h3 className="text-sm font-bold text-white">{m.name}</h3>
                <p className="text-[11px] text-white/65 mt-1 line-clamp-2">{m.bio}</p>
              </div>
              <div className="mt-3 border-t border-white/10 pt-2.5 text-[11px] font-bold text-[#d9e38a] truncate">
                {m.role}
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

export function MesaOutcomesBanner({ navigate }: { navigate: Navigate }) {
  return (
    <section className="py-10 px-4 sm:px-6 lg:px-10 bg-[#081414]">
      <div className="max-w-[1280px] mx-auto rounded-[28px] bg-[#162c3d] border border-white/10 p-6 sm:p-10 grid gap-8 lg:grid-cols-[1.35fr_0.9fr] items-center">
        <div className="space-y-6">
          <p className="text-lg sm:text-xl font-medium text-white/95 leading-relaxed">
            “Learners build production-grade portfolios and transition into high-growth product, AI, and engineering roles.”
          </p>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 border-y border-white/15 py-5">
            {[
              ["91%", "Completion Rate"],
              ["2.6X", "Avg Skill Jump"],
              ["500+", "Partner Companies"],
              ["12K+", "Active Learners"],
              ["4.9★", "Cohort Rating"],
            ].map(([val, label]) => (
              <div key={label} className="sm:border-r last:border-r-0 border-white/15 pr-2">
                <p className="text-2xl font-extrabold text-[#6ed190]">{val}</p>
                <p className="text-[11px] text-white/70 mt-0.5">{label}</p>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={() => navigate("/programmes")} className="mesa-btn-outline">
              LEARN MORE <Icon name="arrow" size={15} />
            </button>
            <button type="button" onClick={() => navigate("/courses")} className="mesa-btn-lime">
              EXPLORE COURSES
            </button>
          </div>
        </div>

        {/* White Editorial Press Spotlight Card */}
        <div className="rounded-2xl bg-white p-5 text-[#081414] shadow-xl space-y-3">
          <div className="flex items-center justify-between border-b border-black/10 pb-2">
            <span className="text-[10px] font-extrabold uppercase tracking-widest text-[#183d2c]">
              OUTCOMES SPOTLIGHT
            </span>
            <span className="text-[10px] font-semibold text-black/50">2026 Report</span>
          </div>
          <h3 className="text-base font-bold leading-snug">
            Practice-first cohorts deliver measurable career acceleration across tech & product roles
          </h3>
          <p className="text-xs text-black/70 leading-relaxed">
            Verified capstones, live mentor code reviews, and structured interview sprints help learners ship real work in weeks—not years.
          </p>
          <button
            type="button"
            onClick={() => navigate("/resources")}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#183d2c] hover:underline cursor-pointer"
          >
            Read Outcomes Stories <Icon name="arrow" size={13} />
          </button>
        </div>
      </div>
    </section>
  );
}

export function MesaFeaturedCourses({
  courses,
  loading,
  navigate,
  addToCart,
  buyNow,
}: {
  courses: CommerceCourse[];
  loading: boolean;
  navigate: Navigate;
  addToCart: (c: CommerceCourse) => void;
  buyNow: (c: CommerceCourse) => void;
}) {
  const featured = courses.filter((c) => c.featured);
  const display = (featured.length > 0 ? featured : courses).slice(0, 6);

  return (
    <section className="py-14 px-4 sm:px-6 lg:px-10 bg-[#0b1818] border-y border-white/10">
      <div className="max-w-[1280px] mx-auto">
        <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-widest text-[#6ed190]">
              Featured Programmes
            </span>
            <h2 className="text-2xl sm:text-4xl font-bold text-white tracking-tight mt-1">
              Deep learning. <span className="mesa-serif-italic">Practical</span> outcomes.
            </h2>
          </div>
          <button type="button" onClick={() => navigate("/courses")} className="mesa-btn-outline">
            View All Courses <Icon name="arrow" size={14} />
          </button>
        </div>

        {loading ? (
          <p className="text-sm text-white/60 py-8">Loading live courses...</p>
        ) : (
          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {display.map((course) => (
              <article
                key={course.slug}
                className="group rounded-2xl border border-[#6ed190]/20 bg-[#0f211e] overflow-hidden flex flex-col justify-between hover:border-[#d9e38a]/60 transition"
              >
                <div>
                  <div
                    onClick={() => navigate(`/course/${course.slug}`)}
                    className="relative h-44 w-full overflow-hidden cursor-pointer bg-[#152e29]"
                  >
                    {course.image ? (
                      <img
                        src={course.image}
                        alt={course.title}
                        className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-500"
                        loading="lazy"
                      />
                    ) : null}
                    <span className="absolute left-3 bottom-3 rounded-full bg-[#081414]/85 border border-[#6ed190]/35 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-[#6ed190]">
                      {course.qualification}
                    </span>
                  </div>
                  <div className="p-5 space-y-2.5">
                    <span className="text-[10px] font-bold uppercase tracking-widest text-[#d9e38a]">
                      {course.category}
                    </span>
                    <h3
                      onClick={() => navigate(`/course/${course.slug}`)}
                      className="text-lg font-bold text-white cursor-pointer hover:text-[#d9e38a] transition"
                    >
                      {course.title}
                    </h3>
                    <p className="text-xs text-white/65 line-clamp-2 leading-relaxed">{course.description}</p>
                    <div className="flex items-center gap-4 text-[11px] text-white/55 pt-1">
                      <span>{course.duration}</span>
                      <span>•</span>
                      <span>{course.level}</span>
                    </div>
                  </div>
                </div>

                <div className="border-t border-white/10 p-5 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-base font-extrabold text-white">
                      {course.price_available ? formatCoursePrice(course.price, course.currency) : "Free"}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => navigate(`/course/${course.slug}`)}
                      className="rounded-xl border border-white/20 px-3 py-2 text-[11px] font-semibold text-white hover:border-[#d9e38a]"
                    >
                      Details
                    </button>
                    {course.purchasable && (
                      <button
                        type="button"
                        onClick={() => {
                          addToCart(course);
                          buyNow(course);
                        }}
                        className="rounded-xl bg-[#d9e38a] px-3.5 py-2 text-[11px] font-bold text-[#081414] hover:bg-[#e6ef9f]"
                      >
                        Enroll Now
                      </button>
                    )}
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

export function MesaPillarsSection({ navigate }: { navigate: Navigate }) {
  const pillars = [
    ["1", "New-Age Curriculum", "600+ hours of modern engineering, AI, and product frameworks updated every cohort."],
    ["2", "Learn from Practitioners", "Direct mentorship from builders who have shipped products at scale."],
    ["3", "AI & Product Focus", "Hands-on AI workflows, automation agents, and production architecture."],
    ["4", "Portfolio Capstone Lab", "Ship verified capstone projects reviewed line-by-line by senior mentors."],
    ["5", "Real-World Case Sprints", "Solve live industry problems instead of memorizing passive slides."],
    ["6", "Structured Career Prep", "Mock interviews, portfolio reviews, and direct referrals to 500+ hiring partners."],
  ];

  return (
    <section className="py-14 px-4 sm:px-6 lg:px-10 bg-[#081414]">
      <div className="max-w-[1280px] mx-auto space-y-6">
        {/* Teal Hero Banner */}
        <div className="rounded-[26px] bg-[#284847] border border-white/10 p-6 sm:p-9 flex flex-wrap items-center justify-between gap-6">
          <div className="space-y-3 max-w-2xl">
            <span className="text-[11px] font-bold uppercase tracking-widest text-[#d9e38a]">
              The LearnIsphere Method
            </span>
            <h2 className="text-2xl sm:text-3xl font-bold text-white">
              Built on 6 Practical Learning Pillars
            </h2>
            <div className="flex flex-wrap gap-2 pt-1">
              {["12–24 Weeks", "Live + Self-Paced", "Mentor Reviews", "Verified Certificates"].map((chip) => (
                <span
                  key={chip}
                  className="rounded-full bg-[#183d2c] border border-[#6ed190]/30 px-3.5 py-1 text-xs font-medium text-[#f0fff5]"
                >
                  {chip}
                </span>
              ))}
            </div>
          </div>
          <button type="button" onClick={() => navigate("/programmes")} className="mesa-btn-lime">
            APPLY NOW <Icon name="arrow" size={15} />
          </button>
        </div>

        {/* 6 Numbered Emerald Cards */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {pillars.map(([num, title, desc]) => (
            <article
              key={num}
              className="relative rounded-2xl bg-[#21523b]/85 border border-[#6ed190]/20 p-6 hover:border-[#d9e38a]/50 transition"
            >
              <span className="absolute right-5 top-4 text-4xl font-extrabold text-[#6ed190]/25">
                {num}
              </span>
              <h3 className="text-lg font-bold text-white pr-8">{title}</h3>
              <p className="text-xs text-white/80 leading-relaxed mt-2">{desc}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

export function MesaCurriculumTools({ navigate }: { navigate: Navigate }) {
  const terms = [
    {
      name: "Term 1 · Foundations & Python",
      tools: ["Python 3.12", "Git & GitHub", "SQL", "VS Code", "Linux CLI", "Postman"],
      techniques: ["Clean modular code", "Relational schema design", "API debugging", "Version control workflows"],
    },
    {
      name: "Term 2 · Full-Stack Web & React",
      tools: ["React 19", "TypeScript", "Next.js", "Tailwind CSS", "Vite", "REST APIs"],
      techniques: ["Component architecture", "State & async caching", "Accessible UI systems", "SSR & routing"],
    },
    {
      name: "Term 3 · Backend & Scale",
      tools: ["Django", "PostgreSQL", "Redis", "Docker", "AWS S3", "Razorpay"],
      techniques: ["Atomic transactions", "RBAC permissions", "Caching & queues", "Cloud media pipelines"],
    },
    {
      name: "Term 4 · Applied AI & Agents",
      tools: ["OpenAI API", "Gemini API", "LangGraph", "Vector DBs", "Make", "Zapier"],
      techniques: ["RAG pipelines", "Structured tool calling", "Eval harnesses", "Workflow automation"],
    },
    {
      name: "Term 5 · Data & BI Storytelling",
      tools: ["Pandas", "NumPy", "PowerBI", "Tableau", "BigQuery", "Looker"],
      techniques: ["Cohort retention analysis", "Executive dashboards", "Statistical testing", "Metric trees"],
    },
    {
      name: "Term 6 · Product & Launch Lab",
      tools: ["Figma", "Linear", "Mixpanel", "Vercel", "Mux Video", "Sentry"],
      techniques: ["Design systems", "Telemetry & funnels", "Zero-downtime deploys", "Capstone demo pitch"],
    },
  ];
  const [activeTerm, setActiveTerm] = useState(0);
  const current = terms[activeTerm];

  return (
    <section className="py-14 px-4 sm:px-6 lg:px-10 bg-[#0b1818]">
      <div className="max-w-[1280px] mx-auto">
        <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-widest text-[#6ed190]">
              Hands-On Stack
            </span>
            <h2 className="text-2xl sm:text-3xl font-bold text-white mt-1">
              Tools & Techniques You <span className="mesa-serif-italic">Master</span>
            </h2>
          </div>
          <button type="button" onClick={() => navigate("/courses")} className="mesa-btn-outline">
            Explore Syllabus <Icon name="arrow" size={14} />
          </button>
        </div>

        <div className="rounded-3xl border border-[#183d2c] bg-[#0f211e] overflow-hidden grid md:grid-cols-[290px_1fr]">
          {/* Left Term Tabs */}
          <div className="bg-[#183d2c] p-4 space-y-1.5">
            {terms.map((t, idx) => (
              <button
                key={t.name}
                type="button"
                onClick={() => setActiveTerm(idx)}
                className={`w-full text-left rounded-xl px-4 py-3 text-xs transition cursor-pointer ${
                  activeTerm === idx
                    ? "bg-[#081414]/65 text-[#d9e38a] font-bold border border-[#d9e38a]/40"
                    : "text-white/80 hover:bg-white/5 font-medium"
                }`}
              >
                {t.name}
              </button>
            ))}
          </div>

          {/* Right Dynamic Panel */}
          <div className="p-6 sm:p-8 space-y-6">
            <div>
              <p className="text-xs font-bold uppercase tracking-widest text-[#6ed190] mb-3">
                Tools Covered
              </p>
              <div className="flex flex-wrap gap-2.5">
                {current.tools.map((tool) => (
                  <span
                    key={tool}
                    className="rounded-full border border-[#6ed190]/30 bg-[#152e29] px-4 py-2 text-xs font-semibold text-white"
                  >
                    {tool}
                  </span>
                ))}
              </div>
            </div>

            <div className="border-t border-white/10 pt-5">
              <p className="text-xs font-bold uppercase tracking-widest text-[#d9e38a] mb-3">
                Core Techniques
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                {current.techniques.map((tech) => (
                  <div
                    key={tech}
                    className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-[#081414]/55 px-4 py-3 text-xs font-medium text-white/90"
                  >
                    <span className="text-[#6ed190]">
                      <Icon name="check" size={14} />
                    </span>
                    {tech}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export function MesaEcosystemAndOutcomes() {
  const partners = [
    "Google", "Microsoft", "Razorpay", "CRED", "Swiggy", "Zomato",
    "Zepto", "Urban Company", "Figma", "Atlassian", "Postman", "Meesho",
    "Freshworks", "Groww", "PhonePe", "Ather", "Notion", "Vercel",
    "Stripe", "Nykaa", "Scapia", "Elevation", "Blume", "Flipkart",
  ];

  return (
    <section className="py-14 px-4 sm:px-6 lg:px-10 bg-[#081414]">
      <div className="max-w-[1280px] mx-auto space-y-10">
        <div>
          <h2 className="text-2xl sm:text-3xl font-bold text-white mb-2">
            The Ecosystem Backs <span className="mesa-serif-italic">LearnIsphere</span> Talent
          </h2>
          <p className="text-xs text-white/60 mb-6">
            Learners and alumni contributing across fast-growing product and engineering teams.
          </p>
          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-2.5">
            {partners.map((p) => (
              <div
                key={p}
                className="rounded-xl bg-[#183d2c]/80 border border-[#6ed190]/15 px-3 py-3.5 text-center text-xs font-bold text-white/90 hover:border-[#d9e38a]/50 transition"
              >
                {p}
              </div>
            ))}
          </div>
        </div>

        {/* Career Outcomes Frosted Glass Bar */}
        <div
          className="rounded-[28px] border border-[#6ed190]/25 p-6 sm:p-9 backdrop-blur-xl"
          style={{ background: "linear-gradient(90deg, #184828 0%, #113c20 100%)" }}
        >
          <p className="text-xs font-bold uppercase tracking-widest text-[#d9e38a] mb-5">
            Career Outcomes Achieved
          </p>
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ["91%", "Course Completion"],
              ["500+", "Hiring Partners"],
              ["2.6X", "Avg Career Growth"],
              ["100%", "Verified Portfolio"],
            ].map(([metric, label]) => (
              <div key={label} className="border-l-2 border-[#6ed190]/50 pl-4">
                <p className="text-3xl font-extrabold text-[#6ed190]">{metric}</p>
                <p className="text-xs text-white/80 mt-1">{label}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

export function MesaTimelineAndDates({ navigate }: { navigate: Navigate }) {
  const steps = [
    { title: "Choose Your Pathway", desc: "Explore tracks aligned with your goals and schedule." },
    { title: "Enroll & Onboard", desc: "Instant dashboard access, study roadmap, and peer cohort." },
    { title: "Build Real Projects", desc: "Complete guided modules, live classes, and mentor reviews." },
    { title: "Graduate & Verify", desc: "Earn an independently verifiable LearnIsphere credential." },
  ];
  const [stepIdx, setStepIdx] = useState(0);

  return (
    <section className="py-14 px-4 sm:px-6 lg:px-10 bg-[#0b1818]">
      <div className="max-w-[1280px] mx-auto space-y-10">
        <div>
          <h2 className="text-2xl sm:text-3xl font-bold text-white mb-8">
            A step-by-step <span className="mesa-serif-italic">guide</span>
          </h2>

          {/* Interactive 4-Step Timeline */}
          <div className="relative">
            <div className="hidden md:block absolute top-5 left-6 right-6 h-[2px] border-t-2 border-dashed border-[#6ed190]/45" />
            <div
              className="hidden md:block absolute top-5 left-6 h-[3px] bg-[#d9e38a] transition-all duration-300"
              style={{ width: `${(stepIdx / (steps.length - 1)) * 92}%` }}
            />

            <div className="grid gap-5 md:grid-cols-4 relative z-10">
              {steps.map((s, idx) => {
                const active = idx <= stepIdx;
                return (
                  <button
                    key={s.title}
                    type="button"
                    onClick={() => setStepIdx(idx)}
                    className="text-left group cursor-pointer space-y-3"
                  >
                    <span
                      className={`inline-flex h-10 w-10 items-center justify-center rounded-full text-sm font-extrabold transition ${
                        active
                          ? "bg-[#d9e38a] text-[#081414] shadow-[0_0_20px_rgba(217,227,138,0.35)]"
                          : "bg-[#183d2c] text-white/70 border border-[#6ed190]/35"
                      }`}
                    >
                      {idx + 1}
                    </span>
                    <div className="rounded-2xl border border-white/10 bg-[#0f211e] p-4 group-hover:border-[#d9e38a]/40 transition">
                      <h3 className="text-sm font-bold text-white">{s.title}</h3>
                      <p className="text-xs text-white/65 mt-1 leading-relaxed">{s.desc}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Cohort Intake & Schedule Split Box */}
        <div className="rounded-3xl border border-[#183d2c] bg-[#0f211e] overflow-hidden grid lg:grid-cols-[280px_1fr]">
          <div className="bg-[#183d2c] p-6 flex flex-col justify-between gap-4">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-widest text-[#d9e38a]">
                Upcoming Cohorts
              </span>
              <h3 className="text-xl font-bold text-white mt-2">Key Dates & Intakes</h3>
              <p className="text-xs text-white/75 mt-2">
                Flexible self-paced entry or join live mentor-led monthly cohorts.
              </p>
            </div>
            <button type="button" onClick={() => navigate("/courses")} className="mesa-btn-lime w-full">
              APPLY NOW <Icon name="arrow" size={14} />
            </button>
          </div>
          <div className="p-6 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/10 text-[#6ed190] uppercase tracking-wider text-[10px]">
                  <th className="pb-3 pr-4">Cohort Track</th>
                  <th className="pb-3 pr-4">Next Start</th>
                  <th className="pb-3 pr-4">Format</th>
                  <th className="pb-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10 text-white/85">
                {[
                  ["Full-Stack & AI Engineering", "1st of Next Month", "Live + Self-Paced", "Open"],
                  ["Data Analytics & Gen AI", "15th of Next Month", "Live + Projects", "Open"],
                  ["Product & Design Systems", "Rolling Cohort", "Mentor-Reviewed", "Open"],
                ].map(([track, date, fmt, status]) => (
                  <tr key={track}>
                    <td className="py-3.5 pr-4 font-semibold">{track}</td>
                    <td className="py-3.5 pr-4 text-white/70">{date}</td>
                    <td className="py-3.5 pr-4 text-white/70">{fmt}</td>
                    <td className="py-3.5">
                      <span className="rounded-full bg-[#6ed190]/15 px-2.5 py-0.5 text-[10px] font-bold text-[#6ed190]">
                        {status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}

export function MesaFaqSection() {
  const [openIdx, setOpenIdx] = useState<number | null>(0);

  return (
    <section className="py-14 px-4 sm:px-6 lg:px-10 bg-[#081414]">
      <div className="max-w-[1280px] mx-auto rounded-3xl border border-white/10 bg-[#112120] p-6 sm:p-10">
        <h2 className="text-2xl sm:text-3xl font-bold text-white mb-6">
          Frequently Asked <span className="text-[#6ed190]">Questions</span>
        </h2>
        <div className="space-y-3">
          {faqs.map(([q, a], idx) => {
            const isOpen = openIdx === idx;
            return (
              <div
                key={q}
                className="rounded-2xl bg-[#16302c] border border-white/10 overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => setOpenIdx(isOpen ? null : idx)}
                  className="w-full flex items-center justify-between gap-4 px-5 py-4 text-left text-sm font-semibold text-white cursor-pointer"
                >
                  <span>{q}</span>
                  <span
                    className={`text-[#6ed190] transition-transform duration-200 ${
                      isOpen ? "rotate-180" : ""
                    }`}
                  >
                    ▾
                  </span>
                </button>
                {isOpen && (
                  <div className="px-5 pb-4 text-xs sm:text-sm text-white/75 leading-relaxed">
                    {a}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
