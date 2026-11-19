import { useEffect, useRef, useState } from "react";
import { useInView, useMotionValue, useSpring } from "motion/react";

function NumberTicker({
  value,
  suffix = "",
  className = "",
}: {
  value: number;
  suffix?: string;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, margin: "-40px" });
  const motionVal = useMotionValue(0);
  const springVal = useSpring(motionVal, { damping: 45, stiffness: 120 });
  const [display, setDisplay] = useState(0);

  useEffect(() => {
    if (inView) {
      motionVal.set(value);
    }
  }, [inView, value, motionVal]);

  useEffect(() => {
    return springVal.on("change", (latest) => {
      setDisplay(Math.round(latest));
    });
  }, [springVal]);

  return (
    <span ref={ref} className={className}>
      {Intl.NumberFormat("en-IN").format(display)}
      {suffix}
    </span>
  );
}

const AVATARS = [
  { initials: "AR", bg: "linear-gradient(135deg, #e86f52, #f59e0b)" },
  { initials: "NK", bg: "linear-gradient(135deg, #787fda, #aa89ed)" },
  { initials: "PS", bg: "linear-gradient(135deg, #10b981, #06b6d4)" },
  { initials: "VM", bg: "linear-gradient(135deg, #6366f1, #ec4899)" },
  { initials: "RD", bg: "linear-gradient(135deg, #f97316, #ef4444)" },
];

const SKILL_TRACKS = [
  { name: "Python & Data Science", tag: "Core Track" },
  { name: "React & TypeScript", tag: "Frontend" },
  { name: "AI & Machine Learning", tag: "In Demand" },
  { name: "Cloud & DevOps", tag: "Infrastructure" },
  { name: "SQL & Data Analytics", tag: "Analytics" },
  { name: "UI/UX Product Design", tag: "Design" },
  { name: "Full-Stack Engineering", tag: "Engineering" },
  { name: "System Design", tag: "Architecture" },
  { name: "Business Intelligence", tag: "Strategy" },
  { name: "Cybersecurity", tag: "Security" },
];

export function SocialProofSection({
  courseCount,
  categoryCount,
}: {
  courseCount: number;
  categoryCount: number;
}) {
  const stats = [
    {
      label: "Published Courses",
      value: courseCount > 0 ? courseCount : 12,
      suffix: "+",
      note: "Structured, career-ready curricula",
    },
    {
      label: "Learning Categories",
      value: categoryCount > 0 ? categoryCount : 8,
      suffix: "",
      note: "Specialized industry domains",
    },
    {
      label: "Interactive Access",
      value: 100,
      suffix: "%",
      note: "HD video + live classroom sessions",
    },
    {
      label: "Verified Credentials",
      value: 100,
      suffix: "%",
      note: "QR-verifiable completion certificates",
    },
  ];

  return (
    <section className="section social-proof-section" aria-label="Platform credibility and learning tracks">
      <div className="social-proof-top">
        <div className="social-proof-trust">
          <div className="avatar-circles" aria-hidden="true">
            {AVATARS.map((a) => (
              <span
                key={a.initials}
                className="avatar-circle"
                style={{ background: a.bg }}
              >
                {a.initials}
              </span>
            ))}
            <span className="avatar-circle avatar-circle-more">+</span>
          </div>
          <div>
            <span className="eyebrow">Trusted Learning Architecture</span>
            <h2>Built for ambitious learners & modern teams.</h2>
            <p>
              Real-world projects, live instructor sessions, and verifiable credentials—structured to turn
              consistent practice into career momentum.
            </p>
          </div>
        </div>

        <div className="social-proof-stats">
          {stats.map((s) => (
            <div className="social-stat-card" key={s.label}>
              <strong className="social-stat-value">
                <NumberTicker value={s.value} suffix={s.suffix} />
              </strong>
              <span className="social-stat-label">{s.label}</span>
              <small>{s.note}</small>
            </div>
          ))}
        </div>
      </div>

      <div className="social-marquee-wrap">
        <p className="social-marquee-kicker">Industry-aligned skills & technologies taught across LearnIsphere</p>
        <div className="marquee-viewport">
          <div className="marquee-track">
            {[...SKILL_TRACKS, ...SKILL_TRACKS].map((item, idx) => (
              <div className="marquee-pill" key={`${item.name}-${idx}`}>
                <span className="marquee-dot" aria-hidden="true" />
                <strong>{item.name}</strong>
                <small>{item.tag}</small>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
