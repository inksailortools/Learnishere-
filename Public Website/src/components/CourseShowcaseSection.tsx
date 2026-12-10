import { useEffect, useRef, useState } from "react";

type ShowcaseCourse = {
  badge: string;
  title: string;
  desc: string;
  price: string;
  oldPrice: string;
  modules: string[];
};

const SHOWCASE_COURSES: ShowcaseCourse[] = [
  {
    badge: "3.0 Live Cohort • 7 Months",
    title: "3.0 Job Ready AI Powered Cohort: Complete Web Development + DSA + Gen-AI + Aptitude",
    desc: "Our flagship end-to-end engineering program designed to take you from core programming fundamentals to deploying production-grade full-stack & Generative AI applications.",
    price: "Rs. 5999",
    oldPrice: "Rs. 11999",
    modules: [
      "Frontend Mastery: HTML, CSS, Tailwind, JavaScript (ES6+), React & Next.js",
      "Backend & DevOps: Node.js, Express, MongoDB, PostgreSQL, Docker & CI/CD",
      "Data Structures & Algorithms in JavaScript/Java + Interview Aptitude",
      "Generative AI Engineering: LLMs, RAG Pipelines, LangChain & AI Agents",
    ],
  },
  {
    badge: "Career Track • 5+ Months",
    title: "Data Science & Analytics with Gen AI",
    desc: "Master modern data analytics, statistical modeling, business intelligence dashboards, and automated AI insights with real industry datasets.",
    price: "Rs. 6999",
    oldPrice: "Rs. 12999",
    modules: [
      "Python for Data Science: NumPy, Pandas, Exploratory Data Analysis",
      "SQL Mastery & Relational Database Warehousing for Analytics",
      "Interactive Storytelling Dashboards with PowerBI & Tableau",
      "Machine Learning Fundamentals & Gen-AI Automated Data Workflows",
    ],
  },
  {
    badge: "Self-Paced + Mentor Support • 200+ Hours",
    title: "2.0 Job Ready AI Powered Cohort: Complete Web Development + DSA + Gen-AI + Aptitude",
    desc: "Complete 200+ hours of structured, high-impact video modules, real-world capstone builds, and 24/7 LearnIsphere mentor doubt resolution.",
    price: "Rs. 5999",
    oldPrice: "Rs. 11999",
    modules: [
      "200+ Hours of HD Structured Curriculum with Real-World Projects",
      "Complete Full-Stack Web Architecture & System Design Foundations",
      "250+ Curated DSA Coding Problems with Video Explanations",
      "Verified LearnIsphere Industry Certificate + Resume Review",
    ],
  },
];

function ClockIcon() {
  return (
    <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9" />
      <polyline points="12 7 12 12 15 14" />
    </svg>
  );
}
function AwardIcon() {
  return (
    <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="8" r="6" />
      <path d="M15.477 12.89 17 22l-5-3-5 3 1.523-9.11" />
    </svg>
  );
}
function HeadsetIcon() {
  return (
    <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 18v-6a9 9 0 0 1 18 0v6" />
      <path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z" />
    </svg>
  );
}

function MetaGrid({
  items,
  ring,
  valueCls,
  labelCls,
}: {
  items: [React.ReactNode, string, string][];
  ring: string;
  valueCls: string;
  labelCls: string;
}) {
  return (
    <div className="mt-6 grid max-w-md grid-cols-2 gap-x-6 gap-y-5 sm:mt-7">
      {items.map(([icon, value, label]) => (
        <div className="flex items-center gap-3" key={label}>
          <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full border ${ring}`}>{icon}</div>
          <div className="leading-tight">
            <div className={`text-[15px] font-bold ${valueCls}`}>{value}</div>
            <div className={`text-xs sm:text-[13px] ${labelCls}`}>{label}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function CourseShowcaseSection({ navigate }: { navigate: (to: string) => void }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [modalIdx, setModalIdx] = useState<number | null>(null);
  const [modalVisible, setModalVisible] = useState(false);
  const [activeGoal, setActiveGoal] = useState<string>("cs-card-1");

  // Scroll-linked scale-down of underlying sticky cards
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) return;
    let frame = 0;
    const update = () => {
      const cards = Array.from(trackRef.current?.querySelectorAll<HTMLElement>(".cs-stack-card") || []);
      const isDesktop = window.innerWidth >= 768;
      const scaleTarget = isDesktop ? 0.965 : 0.98;
      cards.forEach((card, idx) => {
        const next = cards[idx + 1];
        if (!next) {
          card.style.transform = "scale(1)";
          return;
        }
        const distance = next.getBoundingClientRect().top - card.getBoundingClientRect().top;
        const maxRange = 360;
        if (distance < maxRange && distance > 0) {
          const progress = 1 - distance / maxRange;
          card.style.transform = `scale(${(1 - progress * (1 - scaleTarget)).toFixed(4)})`;
        } else if (distance <= 0) {
          card.style.transform = `scale(${scaleTarget})`;
        } else {
          card.style.transform = "scale(1)";
        }
      });
    };
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", update);
    update();
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", update);
    };
  }, []);

  useEffect(() => {
    if (modalIdx === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeModal();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [modalIdx]);

  const openModal = (idx: number) => {
    setModalIdx(idx);
    requestAnimationFrame(() => setModalVisible(true));
  };
  const closeModal = () => {
    setModalVisible(false);
    window.setTimeout(() => setModalIdx(null), 250);
  };

  const course = modalIdx !== null ? SHOWCASE_COURSES[modalIdx] : null;

  const jumpToCard = (cardId: string) => {
    setActiveGoal(cardId);
    document.getElementById(cardId)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="cs-showcase px-3 pb-16 pt-2 sm:px-6 lg:px-8">
      <section
        id="courses-showcase"
        className="mx-auto max-w-[1280px] rounded-[28px] border border-[#6ed190]/20 bg-[#0F211E] px-4 pb-20 pt-14 text-white shadow-2xl sm:rounded-[38px] sm:px-8 sm:pb-28 sm:pt-20 md:px-12 lg:px-14"
      >
        {/* Section Header */}
        <div className="mx-auto mb-12 max-w-3xl text-center sm:mb-16">
          <span className="inline-flex items-center gap-2 rounded-full border border-[#6ed190]/35 bg-[#183d2c] px-3.5 py-1 text-[11px] font-bold uppercase tracking-widest text-[#6ed190] mb-4">
            Pathway Finder
          </span>
          <h2 className="text-[28px] font-bold leading-[1.18] tracking-[-0.025em] text-white sm:text-[38px] lg:text-[44px]">
            Not Sure Which Course Fits You?{" "}
            <span className="mesa-serif-italic font-normal">Don’t Worry,</span> We’re Here To Help.
          </h2>
          <p className="mt-3 text-sm text-white/70 sm:text-base">
            Select your learning goal below to jump straight to the cohort built for you.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5 sm:mt-7">
            {[
              { id: "cs-card-1", label: "Full-Stack & Gen-AI Live" },
              { id: "cs-card-2", label: "Data Science & Analytics" },
              { id: "cs-card-3", label: "Self-Paced 200+ Hrs" },
            ].map((goal) => {
              const selected = activeGoal === goal.id;
              return (
                <button
                  key={goal.id}
                  type="button"
                  onClick={() => jumpToCard(goal.id)}
                  className={`inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-xs font-bold transition-all duration-200 cursor-pointer sm:text-[13px] ${
                    selected
                      ? "bg-[#d9e38a] text-[#081414] shadow-[0_8px_24px_rgba(217,227,138,0.22)]"
                      : "border border-[#6ed190]/30 bg-[#183d2c]/80 text-white/90 hover:border-[#d9e38a]/60 hover:text-[#d9e38a]"
                  }`}
                >
                  <span>{goal.label}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => navigate("/contact")}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-transparent px-5 py-2.5 text-xs font-semibold text-white/85 hover:border-[#d9e38a] hover:text-[#d9e38a] transition-all duration-200 cursor-pointer sm:text-[13px]"
            >
              <span>Talk to an Advisor</span>
              <span aria-hidden="true">→</span>
            </button>
          </div>
        </div>

        {/* Sticky Stacking Cards Track */}
        <div ref={trackRef} className="relative flex flex-col gap-10 sm:gap-14">
          {/* CARD 1: DEEP PINE (#152E29) */}
          <article
            id="cs-card-1"
            className="cs-stack-card sticky top-[84px] z-10 rounded-[24px] border border-[#6ed190]/25 bg-[#152E29] p-5 text-white shadow-[0_14px_45px_-12px_rgba(0,0,0,0.45)] sm:top-[96px] sm:rounded-[28px] sm:p-8 lg:p-11"
          >
            <div className="grid grid-cols-1 items-center gap-7 lg:grid-cols-12 lg:gap-11">
              <div className="lg:col-span-5">
                <div className="relative aspect-[4/3.6] w-full select-none overflow-hidden rounded-[20px] border border-emerald-950/60 bg-[#051B14] shadow-inner">
                  <div className="absolute -left-12 -top-12 h-56 w-56 rounded-full bg-emerald-500/20 blur-3xl" />
                  <div className="absolute -bottom-12 -right-10 h-56 w-56 rounded-full bg-teal-400/20 blur-3xl" />
                  <svg className="absolute inset-0 h-full w-full opacity-20" xmlns="http://www.w3.org/2000/svg">
                    <defs>
                      <pattern id="csGrid1" width="28" height="28" patternUnits="userSpaceOnUse">
                        <path d="M 28 0 L 0 0 0 28" fill="none" stroke="#34D399" strokeWidth="0.6" />
                      </pattern>
                    </defs>
                    <rect width="100%" height="100%" fill="url(#csGrid1)" />
                  </svg>
                  <div className="pointer-events-none absolute left-5 right-5 top-4 flex justify-between text-[26px] font-bold leading-none tracking-tight text-emerald-300/10 sm:text-[32px]">
                    <span>AI &amp; WEB</span>
                    <span>DSA</span>
                  </div>
                  <div className="cs-float-1 absolute right-5 top-5 z-20 rotate-[6deg] rounded-xl border border-white/20 bg-[#DF5726] px-3 py-1.5 text-[11px] font-semibold text-white shadow-lg">
                    System Design
                  </div>
                  <div className="cs-float-2 absolute bottom-16 left-4 z-20 -rotate-[4deg] rounded-xl border border-emerald-500/30 bg-emerald-950/90 px-3 py-1.5 text-[11px] font-semibold text-emerald-300 shadow-lg backdrop-blur-md">
                    ⚡ Gen-AI + Agents
                  </div>
                  <div className="cs-float-3 absolute bottom-6 right-5 z-20 rounded-xl border border-white/15 bg-white/10 px-3 py-1.5 text-[11px] font-medium text-white shadow-lg backdrop-blur-md">
                    MERN + Next.js
                  </div>
                  <svg className="relative z-10 h-full w-full object-contain pt-6" viewBox="0 0 360 320" fill="none" xmlns="http://www.w3.org/2000/svg">
                    <defs>
                      <radialGradient id="csMentorGlow1" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(180 145) rotate(90) scale(88)">
                        <stop stopColor="#10B981" />
                        <stop offset="1" stopColor="#051B14" stopOpacity="0" />
                      </radialGradient>
                      <linearGradient id="csHoodieGrad" x1="180" y1="185" x2="180" y2="320" gradientUnits="userSpaceOnUse">
                        <stop stopColor="#1E293B" />
                        <stop offset="1" stopColor="#0F172A" />
                      </linearGradient>
                    </defs>
                    <circle cx="180" cy="145" r="88" fill="url(#csMentorGlow1)" fillOpacity="0.35" />
                    <path d="M76 320C82 248 118 206 180 206C242 206 278 248 284 320H76Z" fill="url(#csHoodieGrad)" stroke="#334155" strokeWidth="1.5" />
                    <path d="M144 208L180 246L216 208" stroke="#475569" strokeWidth="3" strokeLinecap="round" />
                    <line x1="164" y1="234" x2="164" y2="275" stroke="#94A3B8" strokeWidth="2.5" strokeLinecap="round" />
                    <line x1="196" y1="234" x2="196" y2="275" stroke="#94A3B8" strokeWidth="2.5" strokeLinecap="round" />
                    <rect x="206" y="252" width="38" height="14" rx="4" fill="#10B981" fillOpacity="0.2" stroke="#10B981" strokeWidth="1" />
                    <circle cx="215" cy="259" r="3" fill="#34D399" />
                    <rect x="163" y="170" width="34" height="42" rx="14" fill="#E2A887" />
                    <rect x="142" y="92" width="76" height="92" rx="36" fill="#F1BA9A" />
                    <path d="M138 124C138 92 156 76 182 76C208 76 222 93 222 122C212 108 196 104 180 104C162 104 148 110 138 124Z" fill="#0F172A" />
                    <rect x="150" y="126" width="25" height="16" rx="5" fill="#0F172A" fillOpacity="0.15" stroke="#0F172A" strokeWidth="2.5" />
                    <rect x="185" y="126" width="25" height="16" rx="5" fill="#0F172A" fillOpacity="0.15" stroke="#0F172A" strokeWidth="2.5" />
                    <line x1="175" y1="133" x2="185" y2="133" stroke="#0F172A" strokeWidth="2.5" />
                    <path d="M168 158C174 164 186 164 192 158" stroke="#7C3F2C" strokeWidth="2.5" strokeLinecap="round" />
                    <path d="M110 278C136 264 182 262 248 276C256 278 260 294 252 304C214 312 146 312 108 302C100 298 102 282 110 278Z" fill="#1E293B" stroke="#475569" strokeWidth="1.5" />
                  </svg>
                  <div className="absolute left-4 top-4 z-20 flex items-center gap-1.5 rounded-full border border-white/10 bg-black/50 px-2.5 py-1 text-[11px] font-medium text-emerald-300 backdrop-blur-md">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                    LIVE COHORT 3.0
                  </div>
                </div>
              </div>

              <div className="flex flex-col justify-between lg:col-span-7">
                <div>
                  <h3 className="text-[24px] font-bold leading-[1.2] tracking-[-0.02em] text-white sm:text-[30px] lg:text-[33px]">
                    3.0 Job Ready AI Powered Cohort: Complete Web Development + DSA + Gen-AI + Aptitude
                  </h3>
                  <p className="mt-3.5 max-w-2xl text-sm leading-relaxed text-white/75 sm:text-[15.5px]">
                    Build real scalable products used by thousands of users, learn AI engineering, full stack development, DevOps...
                  </p>
                  <MetaGrid
                    ring="border-[#6ed190]/35 text-[#6ed190]"
                    valueCls="text-white"
                    labelCls="text-white/70"
                    items={[
                      [<ClockIcon key="c" />, "7", "Months"],
                      [<AwardIcon key="a" />, "Yes", "Certified"],
                      [<HeadsetIcon key="h" />, "24/7", "Mentor Support"],
                    ]}
                  />
                </div>
                <div className="mt-7 pt-1 sm:mt-8">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                    <span className="text-xl font-semibold text-white sm:text-2xl">Price</span>
                    <span className="text-2xl font-bold text-[#6ed190] sm:text-[28px]">Rs. 5999</span>
                    <span className="text-sm text-white/50 line-through sm:text-base">Rs. 11999</span>
                    <span className="text-xs text-white/65 sm:text-sm">(+GST)</span>
                  </div>
                  <div className="mt-4">
                    <button
                      type="button"
                      onClick={() => openModal(0)}
                      className="inline-flex items-center gap-2 rounded-2xl bg-[#d9e38a] px-6 py-3 text-sm font-bold text-[#081414] shadow-lg transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#e6ef9f] sm:text-[15px] cursor-pointer"
                    >
                      <span>Check Course</span>
                      <span aria-hidden="true">→</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </article>

          {/* CARD 2: EMERALD (#21523B) */}
          <article
            id="cs-card-2"
            className="cs-stack-card sticky top-[112px] z-20 rounded-[24px] border border-[#6ed190]/30 bg-[#21523B] p-5 text-white shadow-[0_-10px_35px_rgba(0,0,0,0.3)] sm:top-[132px] sm:rounded-[28px] sm:p-8 lg:p-11"
          >
            <div className="grid grid-cols-1 items-center gap-7 lg:grid-cols-12 lg:gap-11">
              <div className="order-2 flex flex-col justify-between lg:order-1 lg:col-span-6">
                <div>
                  <h3 className="text-[26px] font-bold leading-[1.18] tracking-[-0.02em] text-white sm:text-[32px] lg:text-[36px]">
                    Data Science &amp; Analytics with Gen AI
                  </h3>
                  <p className="mt-3.5 max-w-xl text-sm leading-relaxed text-white/90 sm:text-[15.5px]">
                    Gain hands-on experience in data analysis, visualization, and AI integration.
                  </p>
                  <MetaGrid
                    ring="border-[#6ed190]/40 text-[#6ed190]"
                    valueCls="text-white"
                    labelCls="text-white/80"
                    items={[
                      [<ClockIcon key="c" />, "5+", "Months"],
                      [<AwardIcon key="a" />, "Yes", "Certified"],
                      [<HeadsetIcon key="h" />, "24/7", "Mentor Support"],
                    ]}
                  />
                </div>
                <div className="mt-7 pt-1 sm:mt-8">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                    <span className="text-xl font-semibold text-white sm:text-2xl">Price</span>
                    <span className="text-2xl font-bold text-[#6ed190] sm:text-[28px]">Rs. 6999</span>
                    <span className="text-sm text-white/60 line-through sm:text-base">Rs. 12999</span>
                    <span className="text-xs text-white/75 sm:text-sm">(+GST)</span>
                  </div>
                  <div className="mt-4">
                    <button
                      type="button"
                      onClick={() => openModal(1)}
                      className="inline-flex items-center gap-2 rounded-2xl bg-[#d9e38a] px-6 py-3 text-sm font-bold text-[#081414] shadow-lg transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#e6ef9f] sm:text-[15px] cursor-pointer"
                    >
                      <span>Check Course</span>
                      <span aria-hidden="true">→</span>
                    </button>
                  </div>
                </div>
              </div>

              <div className="order-1 lg:order-2 lg:col-span-6">
                <div className="relative aspect-[4/3.1] w-full select-none overflow-hidden rounded-[20px] border border-black/30 bg-[#0E1117] shadow-xl">
                  <div className="absolute -top-10 right-6 h-56 w-56 rounded-full bg-[#DF5726]/25 blur-3xl" />
                  <div className="absolute bottom-0 left-6 h-48 w-48 rounded-full bg-sky-500/20 blur-3xl" />
                  <div className="cs-float-1 absolute left-4 top-4 z-20 flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[11px] font-semibold text-amber-300 backdrop-blur-md">
                    <span>🐍</span> Python &amp; Pandas
                  </div>
                  <div className="cs-float-2 absolute right-4 top-4 z-20 rounded-lg border border-sky-400/30 bg-sky-500/20 px-2.5 py-1 text-[11px] font-semibold text-sky-300">
                    PowerBI + SQL
                  </div>
                  <svg className="h-full w-full object-cover" viewBox="0 0 460 340" fill="none" xmlns="http://www.w3.org/2000/svg">
                    <rect y="282" width="460" height="58" fill="#080A0E" />
                    <line x1="0" y1="282" x2="460" y2="282" stroke="#1E293B" strokeWidth="1.5" />
                    <rect x="44" y="64" width="276" height="196" rx="12" fill="#161B26" stroke="#334155" strokeWidth="2.5" />
                    <rect x="54" y="74" width="256" height="174" rx="6" fill="#0B0F19" />
                    <rect x="54" y="74" width="256" height="22" rx="4" fill="#131926" />
                    <circle cx="66" cy="85" r="3" fill="#EF4444" />
                    <circle cx="76" cy="85" r="3" fill="#F59E0B" />
                    <circle cx="86" cy="85" r="3" fill="#10B981" />
                    <rect x="104" y="81" width="76" height="8" rx="4" fill="#1E293B" />
                    <rect x="64" y="104" width="74" height="36" rx="6" fill="#141C2B" stroke="#1E293B" />
                    <text x="72" y="118" fill="#94A3B8" fontSize="7" fontFamily="sans-serif">MODEL ACCURACY</text>
                    <text x="72" y="132" fill="#34D399" fontSize="11" fontWeight="bold" fontFamily="sans-serif">98.4%</text>
                    <rect x="145" y="104" width="74" height="36" rx="6" fill="#141C2B" stroke="#1E293B" />
                    <text x="153" y="118" fill="#94A3B8" fontSize="7" fontFamily="sans-serif">GEN-AI PIPELINE</text>
                    <text x="153" y="132" fill="#FB923C" fontSize="11" fontWeight="bold" fontFamily="sans-serif">Active</text>
                    <rect x="226" y="104" width="74" height="36" rx="6" fill="#141C2B" stroke="#1E293B" />
                    <text x="234" y="118" fill="#94A3B8" fontSize="7" fontFamily="sans-serif">DATASET ROWS</text>
                    <text x="234" y="132" fill="#38BDF8" fontSize="11" fontWeight="bold" fontFamily="sans-serif">1.2M+</text>
                    <rect x="64" y="148" width="155" height="90" rx="6" fill="#111827" stroke="#1E293B" />
                    <rect x="76" y="198" width="12" height="30" rx="2" fill="#38BDF8" fillOpacity="0.5" />
                    <rect x="96" y="182" width="12" height="46" rx="2" fill="#38BDF8" fillOpacity="0.75" />
                    <rect x="116" y="190" width="12" height="38" rx="2" fill="#38BDF8" fillOpacity="0.6" />
                    <rect x="136" y="168" width="12" height="60" rx="2" fill="#DF5726" />
                    <rect x="156" y="176" width="12" height="52" rx="2" fill="#34D399" fillOpacity="0.8" />
                    <rect x="176" y="160" width="12" height="68" rx="2" fill="#34D399" />
                    <path d="M78 192 L102 176 L122 183 L142 162 L162 170 L184 154" stroke="#FBBF24" strokeWidth="2" strokeLinecap="round" />
                    <rect x="226" y="148" width="74" height="90" rx="6" fill="#111827" stroke="#1E293B" />
                    <circle cx="263" cy="186" r="20" stroke="#1E293B" strokeWidth="6" />
                    <circle cx="263" cy="186" r="20" stroke="#DF5726" strokeWidth="6" strokeDasharray="78 125" strokeLinecap="round" />
                    <circle cx="263" cy="186" r="20" stroke="#38BDF8" strokeWidth="6" strokeDasharray="32 125" strokeDashoffset="-82" strokeLinecap="round" />
                    <rect x="240" y="218" width="46" height="6" rx="3" fill="#334155" />
                    <path d="M24 260H340L352 276C354 279 351 282 347 282H17C13 282 10 279 12 276L24 260Z" fill="#273142" />
                    <rect x="152" y="260" width="60" height="5" rx="2.5" fill="#475569" />
                    <g transform="translate(292, 146)">
                      <rect width="136" height="148" rx="16" fill="#181F2C" stroke="#334155" strokeWidth="1.5" />
                      <circle cx="68" cy="54" r="26" fill="#E8B090" />
                      <path d="M42 50C42 33 54 24 69 24C84 24 94 34 94 50C87 42 78 40 68 40C58 40 49 43 42 50Z" fill="#0F172A" />
                      <path d="M26 146C30 112 46 94 68 94C90 94 106 112 110 146H26Z" fill="#DF5726" />
                      <rect x="22" y="114" width="92" height="22" rx="11" fill="#0B0F19" fillOpacity="0.85" />
                      <circle cx="35" cy="125" r="3.5" fill="#22C55E" />
                      <text x="44" y="128" fill="#FFFFFF" fontSize="9" fontWeight="600" fontFamily="sans-serif">Live AI Mentor</text>
                    </g>
                  </svg>
                </div>
              </div>
            </div>
          </article>

          {/* CARD 3: SLATE NAVY (#162C3D) */}
          <article
            id="cs-card-3"
            className="cs-stack-card sticky top-[140px] z-30 rounded-[24px] border border-[#6ed190]/25 bg-[#162C3D] p-5 text-white shadow-[0_-14px_45px_rgba(0,0,0,0.45)] sm:top-[168px] sm:rounded-[28px] sm:p-8 lg:p-11"
          >
            <div className="grid grid-cols-1 items-center gap-7 lg:grid-cols-12 lg:gap-11">
              <div className="lg:col-span-5">
                <div className="relative aspect-[4/3.3] w-full select-none overflow-hidden rounded-[20px] border border-white/10 bg-[#161618] shadow-2xl">
                  <div className="absolute inset-0 bg-gradient-to-br from-white/[0.06] via-transparent to-black/60" />
                  <div className="cs-float-1 absolute left-4 top-4 z-20 flex items-center gap-1.5 rounded-full border border-white/15 bg-black/70 px-3 py-1 text-[11px] font-semibold text-neutral-200 backdrop-blur-md">
                    <span className="h-2 w-2 rounded-full bg-[#E85D4A]" />
                    COHORT 2.0 ARCHIVE + LIVE
                  </div>
                  <svg className="h-full w-full object-cover" viewBox="0 0 420 340" fill="none" xmlns="http://www.w3.org/2000/svg">
                    <rect y="280" width="420" height="60" fill="#0A0A0C" />
                    <line x1="0" y1="280" x2="420" y2="280" stroke="#262626" strokeWidth="1.5" />
                    <rect x="34" y="62" width="274" height="196" rx="12" fill="#1F1F23" stroke="#3F3F46" strokeWidth="2.5" />
                    <rect x="44" y="72" width="254" height="174" rx="6" fill="#09090B" />
                    <rect x="44" y="72" width="48" height="174" fill="#111114" />
                    <rect x="92" y="72" width="206" height="22" fill="#141418" />
                    <rect x="100" y="78" width="58" height="10" rx="3" fill="#27272A" />
                    <rect x="164" y="78" width="48" height="10" rx="3" fill="#18181B" />
                    <rect x="106" y="106" width="46" height="6" rx="3" fill="#E85D4A" />
                    <rect x="158" y="106" width="74" height="6" rx="3" fill="#38BDF8" />
                    <rect x="118" y="120" width="64" height="6" rx="3" fill="#A78BFA" />
                    <rect x="188" y="120" width="52" height="6" rx="3" fill="#34D399" />
                    <rect x="118" y="134" width="92" height="6" rx="3" fill="#52525B" />
                    <rect x="130" y="148" width="68" height="6" rx="3" fill="#FBBF24" />
                    <rect x="204" y="148" width="44" height="6" rx="3" fill="#38BDF8" />
                    <rect x="130" y="162" width="84" height="6" rx="3" fill="#34D399" />
                    <rect x="118" y="176" width="54" height="6" rx="3" fill="#E85D4A" />
                    <rect x="102" y="194" width="184" height="42" rx="5" fill="#121215" stroke="#27272A" />
                    <text x="112" y="211" fill="#34D399" fontSize="8" fontFamily="monospace">✓ Build compiled in 142ms</text>
                    <text x="112" y="225" fill="#A1A1AA" fontSize="8" fontFamily="monospace">→ AI Agent Server running :3000</text>
                    <path d="M16 258H326L338 274C340 277 337 280 333 280H9C5 280 2 277 4 274L16 258Z" fill="#27272A" />
                    <rect x="142" y="258" width="58" height="5" rx="2.5" fill="#52525B" />
                    <g transform="translate(274, 92)">
                      <rect width="114" height="34" rx="10" fill="#18181B" stroke="#3F3F46" />
                      <text x="14" y="21" fill="#FFFFFF" fontSize="11" fontWeight="bold" fontFamily="sans-serif">DSA + Gen-AI</text>
                    </g>
                    <g transform="translate(264, 152)">
                      <rect width="128" height="140" rx="16" fill="#18181B" stroke="#3F3F46" strokeWidth="1.5" />
                      <circle cx="64" cy="52" r="24" fill="#E2A887" />
                      <path d="M40 48C40 31 51 22 65 22C79 22 88 32 88 48C82 40 73 38 64 38C55 38 46 41 40 48Z" fill="#09090B" />
                      <path d="M24 138C28 106 43 90 64 90C85 90 100 106 104 138H24Z" fill="#27272A" />
                      <rect x="24" y="108" width="80" height="20" rx="10" fill="#09090B" fillOpacity="0.9" />
                      <text x="34" y="121" fill="#F4F4F5" fontSize="8.5" fontWeight="600" fontFamily="sans-serif">LearnIsphere Pro</text>
                    </g>
                  </svg>
                </div>
              </div>

              <div className="flex flex-col justify-between lg:col-span-7">
                <div>
                  <h3 className="text-[24px] font-bold leading-[1.2] tracking-[-0.02em] text-white sm:text-[30px] lg:text-[33px]">
                    2.0 Job Ready AI Powered Cohort: Complete Web Development + DSA + Gen-AI + Aptitude
                  </h3>
                  <MetaGrid
                    ring="border-[#6ed190]/35 text-[#6ed190]"
                    valueCls="text-white"
                    labelCls="text-white/70"
                    items={[
                      [<ClockIcon key="c" />, "200+", "Hours"],
                      [<AwardIcon key="a" />, "Yes", "Certified"],
                      [<HeadsetIcon key="h" />, "24/7", "Mentor Support"],
                    ]}
                  />
                </div>
                <div className="mt-8 pt-1 sm:mt-10">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                    <span className="text-xl font-semibold text-white sm:text-2xl">Price</span>
                    <span className="text-2xl font-bold text-[#6ed190] sm:text-[28px]">Rs. 5999</span>
                    <span className="text-sm text-white/50 line-through sm:text-base">Rs. 11999</span>
                    <span className="text-xs text-white/65 sm:text-sm">(+GST)</span>
                  </div>
                  <div className="mt-4">
                    <button
                      type="button"
                      onClick={() => openModal(2)}
                      className="inline-flex items-center gap-2 rounded-2xl bg-[#d9e38a] px-6 py-3 text-sm font-bold text-[#081414] shadow-lg transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#e6ef9f] sm:text-[15px] cursor-pointer"
                    >
                      <span>Check Course</span>
                      <span aria-hidden="true">→</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </article>
        </div>
      </section>

      {/* Course Syllabus Preview Modal */}
      {course && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="cs-modal-title">
          <div
            onClick={closeModal}
            className={`fixed inset-0 bg-black/80 backdrop-blur-sm transition-opacity duration-250 ${modalVisible ? "opacity-100" : "opacity-0"}`}
          />
          <div
            className={`relative z-10 w-full max-w-xl rounded-[26px] border border-white/15 bg-[#121214] p-6 text-white shadow-2xl transition-all duration-300 sm:p-8 ${
              modalVisible ? "scale-100 opacity-100" : "scale-95 opacity-0"
            }`}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <span className="mb-3 inline-block rounded-full border border-[#DF5726]/40 bg-[#DF5726]/20 px-3 py-1 text-xs font-semibold text-[#FF885E]">
                  {course.badge}
                </span>
                <h3 id="cs-modal-title" className="text-xl font-bold leading-snug text-white sm:text-2xl">
                  {course.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={closeModal}
                aria-label="Close modal"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/10 text-neutral-300 transition-colors hover:bg-white/20 hover:text-white"
              >
                ✕
              </button>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-neutral-300">{course.desc}</p>
            <div className="mt-5 border-t border-white/10 pt-5">
              <h4 className="mb-3 text-xs font-semibold uppercase tracking-wider text-neutral-400">What You Will Master</h4>
              <ul className="space-y-2.5 text-sm text-neutral-200">
                {course.modules.map((m) => (
                  <li className="flex items-start gap-2.5" key={m}>
                    <span className="mt-1 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 text-[10px] text-emerald-400">✓</span>
                    <span>{m}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="mt-7 flex flex-wrap items-center justify-between gap-4 border-t border-white/10 pt-5">
              <div>
                <div className="text-xs text-neutral-400">Enrollment Fee</div>
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl font-bold text-[#DF5726]">{course.price}</span>
                  <span className="text-sm text-neutral-500 line-through">{course.oldPrice}</span>
                  <span className="text-xs text-neutral-400">(+GST)</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  closeModal();
                  navigate("/courses");
                }}
                className="rounded-[10px] bg-[#DF5726] px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-[#DF5726]/25 transition-all hover:bg-[#C9491B]"
              >
                Reserve Seat Now →
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
