import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  motion,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
} from "motion/react";

export const ABOUT_EASE = [0.22, 1, 0.36, 1] as const;

export function SignatureRibbonMark({
  className = "",
  variant = "lime",
}: {
  className?: string;
  variant?: "lime" | "sage";
}) {
  const reduce = useReducedMotion();
  const strokeMain = variant === "lime" ? "#d9e38a" : "#21523b";
  const strokeSub = variant === "lime" ? "rgba(163, 194, 168, 0.45)" : "rgba(33, 82, 59, 0.32)";

  return (
    <svg
      className={`ab-ribbon-mark ${className}`}
      viewBox="0 0 120 140"
      fill="none"
      aria-hidden="true"
    >
      {/* Derived from the folded-ribbon geometry of the LearnIsphere mark */}
      <motion.path
        d="M18 18 L18 72 C18 92 34 102 54 112 L102 134"
        stroke={strokeMain}
        strokeWidth="2"
        strokeLinecap="round"
        initial={reduce ? false : { pathLength: 0, opacity: 0.2 }}
        whileInView={{ pathLength: 1, opacity: 1 }}
        viewport={{ once: true, amount: 0.4 }}
        transition={{ duration: reduce ? 0 : 0.95, ease: ABOUT_EASE }}
      />
      <motion.path
        d="M18 18 L84 44 C98 50 102 64 102 82 L102 104"
        stroke={strokeSub}
        strokeWidth="1.5"
        strokeLinecap="round"
        initial={reduce ? false : { pathLength: 0, opacity: 0.2 }}
        whileInView={{ pathLength: 1, opacity: 1 }}
        viewport={{ once: true, amount: 0.4 }}
        transition={{ duration: reduce ? 0 : 0.85, ease: ABOUT_EASE, delay: reduce ? 0 : 0.14 }}
      />
    </svg>
  );
}

export function MaskedLine({
  children,
  delay = 0,
  className = "",
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
}) {
  const reduce = useReducedMotion();
  return (
    <span className={`ab-mask-wrap ${className}`}>
      <motion.span
        className="ab-mask-inner"
        initial={reduce ? false : { y: "105%", opacity: 0.01 }}
        animate={{ y: "0%", opacity: 1 }}
        transition={{ duration: reduce ? 0 : 0.7, ease: ABOUT_EASE, delay: reduce ? 0 : delay }}
      >
        {children}
      </motion.span>
    </span>
  );
}

export function EditorialImageReveal({
  src,
  alt,
  className = "",
  eager = false,
  parallax = false,
}: {
  src: string;
  alt: string;
  className?: string;
  eager?: boolean;
  parallax?: boolean;
}) {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLDivElement | null>(null);
  const [failed, setFailed] = useState(false);

  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ["start end", "end start"],
  });
  const y = useTransform(scrollYProgress, [0, 1], reduce || !parallax ? [0, 0] : [-18, 18]);

  return (
    <motion.div
      ref={ref}
      className={`ab-reveal-frame ${className}`}
      initial={reduce ? false : { clipPath: "inset(0 0 12% 0 round 16px)", opacity: 0.4 }}
      whileInView={{ clipPath: "inset(0 0 0% 0 round 16px)", opacity: 1 }}
      viewport={{ once: true, amount: 0.2 }}
      transition={{ duration: reduce ? 0 : 0.85, ease: ABOUT_EASE }}
    >
      {failed ? (
        <div className="ab-img-fallback" aria-hidden="true" />
      ) : (
        <motion.img
          src={src}
          alt={alt}
          loading={eager ? "eager" : "lazy"}
          decoding="async"
          style={{ y }}
          initial={reduce ? false : { scale: 1.05 }}
          whileInView={{ scale: 1 }}
          viewport={{ once: true, amount: 0.2 }}
          transition={{ duration: reduce ? 0 : 0.95, ease: ABOUT_EASE }}
          onError={() => setFailed(true)}
        />
      )}
    </motion.div>
  );
}

const CHAPTERS = [
  { id: "about-hero", label: "About" },
  { id: "about-purpose", label: "Purpose" },
  { id: "learning-philosophy", label: "Approach" },
  { id: "about-principles", label: "Principles" },
  { id: "about-commitment", label: "Commitment" },
] as const;

export function AboutScrollProgress() {
  const reduce = useReducedMotion();
  const [activeId, setActiveId] = useState<string>("about-hero");
  const { scrollYProgress } = useScroll();
  const scaleY = useSpring(scrollYProgress, {
    stiffness: 220,
    damping: 32,
    restDelta: 0.001,
  });

  useEffect(() => {
    const elements = CHAPTERS.map((c) => document.getElementById(c.id)).filter(
      (el): el is HTMLElement => Boolean(el),
    );
    if (elements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setActiveId(entry.target.id);
          }
        }
      },
      { rootMargin: "-35% 0px -45% 0px", threshold: 0 },
    );

    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  const jumpTo = (id: string) => {
    const el = document.getElementById(id);
    if (!el) return;
    const top = el.getBoundingClientRect().top + window.scrollY - 84;
    window.scrollTo({ top, behavior: reduce ? "auto" : "smooth" });
  };

  return (
    <nav className="ab-chapter-nav" aria-label="Page chapters">
      <div className="ab-chapter-nav__track" aria-hidden="true">
        <motion.div
          className="ab-chapter-nav__fill"
          style={{ scaleY: reduce ? scrollYProgress : scaleY }}
        />
      </div>
      <ul className="ab-chapter-nav__list">
        {CHAPTERS.map((ch) => (
          <li key={ch.id}>
            <button
              type="button"
              onClick={() => jumpTo(ch.id)}
              className={activeId === ch.id ? "is-active" : ""}
              aria-current={activeId === ch.id ? "location" : undefined}
            >
              <span className="ab-chapter-nav__dot" aria-hidden="true" />
              <span className="ab-chapter-nav__label">{ch.label}</span>
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
