import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { motion, useReducedMotion, useScroll, useTransform } from "motion/react";
import { Experience, Magnetic } from "./components/Experience";
import { categories, faqs, instructors, shortCourseNames } from "./data";
import { AuthPage } from "./components/AuthPage";
import { CertificateVerifyPage } from "./components/CertificateVerifyPage";
import { InstructorInvitePage } from "./components/InstructorInvitePage";
import { CategoryIcon, Icon } from "./components/SiteIcon";
import { authApi, type AuthUser } from "./lib/auth";
import { CartPage, CheckoutPage, CourseDetailPage } from "./components/CommercePages";
import { BundleCheckoutPage, BundleDetailPage, BundlesCataloguePage, HomeBundlesSection } from "./components/BundlePages";
import { SocialProofSection } from "./components/SocialProofSection";
// import { CourseShowcaseSection } from "./components/CourseShowcaseSection";
import { MesaSneakPeekSection } from "./components/MesaSneakPeekSection";
import { CubertoCoursesSection } from "./components/CubertoCoursesSection";
import { ShortCoursesHero } from "./components/EditorialHeroes";
import { DesktopMegaMenu, MobileNavDrawer } from "./components/NavigationMenus";
import { CategoryEditorialHero } from "./components/CategoryDiscovery";
import { CareerProgrammesPage } from "./components/CareerProgrammesPage";
import { AboutPage } from "./components/AboutPage";
import { ContactPage } from "./components/ContactPage";
import { SignatureRibbonMark } from "./components/AboutMotion";
import { CourseCard as RefinedCourseCard } from "./components/CourseCard";
import { ResourceArticleDetailPage, ResourcesListingPage } from "./components/ResourcesPages";
import {
  HomeFacultyShowcase,
  HomeLearningNavigatorModal,
  HomeSplitFaq,
  HomeStandardSection,
  HomeToolkitExplorer,
} from "./components/HomeEditorialSections";
import {
  MesaFeaturedCourses,
  MesaHero,
  MesaTimelineAndDates,
} from "./components/MesaHomeSections";
import {
  commerceApi,
  formatCoursePrice,
  readCart,
  type CommerceCourse,
} from "./lib/commerce";

type Page =
  | { name: "home" }
  | { name: "courses" }
  | { name: "bundles" }
  | { name: "bundle"; slug: string }
  | { name: "bundle-checkout"; slug: string }
  | { name: "course"; slug: string }
  | { name: "category"; slug: string }
  | { name: "short-courses" }
  | { name: "cart" }
  | { name: "checkout" }
  | { name: "programmes" }
  | { name: "about" }
  | { name: "resources" }
  | { name: "resource-detail"; slug: string }
  | { name: "contact" }
  | { name: "login" }
  | { name: "register" }
  | { name: "forgot-password" }
  | { name: "verify-email" }
  | { name: "reset-password" }
  | { name: "instructor-invite" }
  | { name: "verify-certificate"; identifier: string };

function parsePath(): Page {
  const path = window.location.pathname.replace(/\/+$/, "") || "/";
  if (path === "/") return { name: "home" };
  if (path === "/courses") return { name: "courses" };
  if (path === "/bundles") return { name: "bundles" };
  if (path === "/short-courses") return { name: "short-courses" };
  if (path === "/cart") return { name: "cart" };
  if (path === "/checkout") return { name: "checkout" };
  if (path === "/programmes") return { name: "programmes" };
  if (path === "/about") return { name: "about" };
  if (path === "/resources") return { name: "resources" };
  if (path.startsWith("/resources/")) return { name: "resource-detail", slug: decodeURIComponent(path.split("/")[2] || "") };
  if (path === "/contact") return { name: "contact" };
  if (path === "/login") return { name: "login" };
  if (path === "/register") return { name: "register" };
  if (path === "/forgot-password") return { name: "forgot-password" };
  if (path === "/verify-email") return { name: "verify-email" };
  if (path === "/reset-password") return { name: "reset-password" };
  if (path === "/instructor-invite") return { name: "instructor-invite" };
  if (path.startsWith("/verify-certificate/")) return { name: "verify-certificate", identifier: decodeURIComponent(path.split("/")[2] || "") };
  if (path.startsWith("/bundle/") && path.endsWith("/checkout")) {
    return { name: "bundle-checkout", slug: path.split("/")[2] || "" };
  }
  if (path.startsWith("/bundle/")) return { name: "bundle", slug: path.split("/")[2] || "" };
  if (path.startsWith("/course/")) return { name: "course", slug: path.split("/")[2] };
  if (path.startsWith("/courses/")) return { name: "category", slug: path.split("/")[2] };
  return { name: "home" };
}

function useRouter() {
  const [page, setPage] = useState<Page>(parsePath);
  useEffect(() => {
    const update = () => setPage(parsePath());
    window.addEventListener("popstate", update);
    return () => window.removeEventListener("popstate", update);
  }, []);
  const navigate = (to: string) => {
    window.history.pushState({}, "", to);
    setPage(parsePath());
    window.scrollTo({
      top: 0,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
  };
  return { page, navigate };
}

function Logo({ navigate }: { navigate: (to: string) => void }) {
  return (
    <button
      className="logo"
      onClick={() => navigate("/")}
      aria-label="Learnisphere home"
      style={{ color: "#ffffff" }}
    >
      <img className="brand-logo-image" src="/learnisphere-logo.png" alt="" aria-hidden="true" />
      <span style={{ color: "#ffffff", fontWeight: 700, letterSpacing: "-0.02em" }}>
        Learnisphere
      </span>
    </button>
  );
}

const ANNOUNCEMENTS = [
  { text: "New pathways for ambitious learners worldwide.", cta: "Explore the catalogue", to: "/courses" },
  { text: "Live cohort-based programmes starting this month.", cta: "View programmes", to: "/programmes" },
  { text: "Upskill fast with hands-on industry short courses.", cta: "Browse short courses", to: "/short-courses" },
];

function Header({
  navigate,
  theme,
  toggleTheme,
  cartCount,
  currentUser,
  onLogout,
  courses,
  liveCategories,
  announcementsList,
}: {
  navigate: (to: string) => void;
  theme: string;
  toggleTheme: () => void;
  cartCount: number;
  currentUser: AuthUser | null;
  onLogout: () => void;
  courses: CommerceCourse[];
  liveCategories: PublicCategory[];
  announcementsList: { text: string; cta: string; to: string }[];
}) {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const [mega, setMega] = useState(false);
  const [activeMegaCat, setActiveMegaCat] = useState("");
  const [profileMenu, setProfileMenu] = useState(false);
  const [announcementIdx, setAnnouncementIdx] = useState(0);
  const [announcementDismissed, setAnnouncementDismissed] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  const go = (to: string) => {
    setOpen(false);
    setMega(false);
    setProfileMenu(false);
    navigate(to);
  };
  const activeAnnouncements = announcementsList.length > 0 ? announcementsList : ANNOUNCEMENTS;
  const currentAnnouncement = activeAnnouncements[announcementIdx % activeAnnouncements.length] || activeAnnouncements[0];
  const userInitials =
    (currentUser?.full_name || currentUser?.email || "U")
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() || "")
      .join("") || "U";

  const megaCategories = useMemo(
    () =>
      (liveCategories.length > 0
        ? liveCategories.map((c) => ({
            name: c.name,
            slug: c.slug,
            short: c.description,
            count:
              typeof c.courses_count === "number"
                ? c.courses_count
                : courses.filter(
                    (course) => course.category.toLowerCase() === c.name.toLowerCase(),
                  ).length,
          }))
        : categories.map((c) => ({
            name: c.name,
            slug: c.slug,
            short: c.short,
            count: courses.filter(
              (course) => course.category.toLowerCase() === c.name.toLowerCase(),
            ).length,
          }))
      ).slice(0, 10),
    [liveCategories, courses],
  );

  const [openMenu, setOpenMenu] = useState<"courses" | "programmes" | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const openedAtRef = useRef<number>(0);

  const keepMenuOpen = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const scheduleMenuClose = () => {
    keepMenuOpen();
    closeTimerRef.current = window.setTimeout(() => {
      setOpenMenu(null);
      closeTimerRef.current = null;
    }, 150);
  };

  const openMenuNow = (menu: "courses" | "programmes") => {
    keepMenuOpen();
    setOpen(false);
    setProfileMenu(false);
    setOpenMenu((prev) => {
      if (prev !== menu) openedAtRef.current = Date.now();
      return menu;
    });
  };

  const toggleMenuByClick = (menu: "courses" | "programmes") => {
    keepMenuOpen();
    setOpen(false);
    setProfileMenu(false);
    setOpenMenu((prev) => {
      if (prev === menu) {
        return Date.now() - openedAtRef.current < 320 ? menu : null;
      }
      openedAtRef.current = Date.now();
      return menu;
    });
  };

  const closeAllMenus = () => {
    keepMenuOpen();
    setOpenMenu(null);
    setOpen(false);
  };

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    };
  }, []);

  return (
    <>
      <header
        className={`mesa-header ${scrolled ? "is-sticky" : ""} ${openMenu || open ? "is-menu-open" : ""}`}
        onMouseLeave={scheduleMenuClose}
        onMouseEnter={keepMenuOpen}
      >
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-10 flex items-center justify-between gap-4">
          <Logo navigate={(to) => { closeAllMenus(); go(to); }} />

          {/* Desktop Navigation */}
          <nav className="hidden lg:flex items-center gap-6" aria-label="Main navigation">
            <button
              type="button"
              className={`mesa-nav-trigger ${openMenu === "courses" ? "is-open" : ""}`}
              onMouseEnter={() => openMenuNow("courses")}
              onClick={() => toggleMenuByClick("courses")}
              aria-expanded={openMenu === "courses"}
              aria-haspopup="true"
            >
              <span>Courses</span>
              <svg
                className={`transition-transform duration-200 ${openMenu === "courses" ? "rotate-180" : ""}`}
                width="13"
                height="13"
                viewBox="0 0 16 16"
                fill="none"
              >
                <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>

            <button
              type="button"
              className={`mesa-nav-trigger ${openMenu === "programmes" ? "is-open" : ""}`}
              onMouseEnter={() => openMenuNow("programmes")}
              onClick={() => toggleMenuByClick("programmes")}
              aria-expanded={openMenu === "programmes"}
              aria-haspopup="true"
            >
              <span>Programmes</span>
              <svg
                className={`transition-transform duration-200 ${openMenu === "programmes" ? "rotate-180" : ""}`}
                width="13"
                height="13"
                viewBox="0 0 16 16"
                fill="none"
              >
                <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>

            <button type="button" className="mesa-nav-trigger" onMouseEnter={() => setOpenMenu(null)} onClick={() => { closeAllMenus(); go("/bundles"); }}>
              Bundles
            </button>
            <button type="button" className="mesa-nav-trigger" onMouseEnter={() => setOpenMenu(null)} onClick={() => { closeAllMenus(); go("/short-courses"); }}>
              Short Courses
            </button>
            <button type="button" className="mesa-nav-trigger" onMouseEnter={() => setOpenMenu(null)} onClick={() => { closeAllMenus(); go("/resources"); }}>
              Resources
            </button>
            <button type="button" className="mesa-nav-trigger" onMouseEnter={() => setOpenMenu(null)} onClick={() => { closeAllMenus(); go("/about"); }}>
              About
            </button>
          </nav>

          {/* Right Actions */}
          <div className="flex items-center gap-3">
            <button
              type="button"
              className="icon-button cart-link"
              onClick={() => { closeAllMenus(); go("/cart"); }}
              aria-label={`Cart, ${cartCount} items`}
            >
              <Icon name="cart" size={18} />
              <span className="cart-count" aria-hidden="true">{cartCount}</span>
            </button>

            {currentUser ? (
              <div style={{ position: "relative" }}>
                <button
                  type="button"
                  className="avatar-trigger"
                  onClick={() => setProfileMenu((v) => !v)}
                  aria-label="Open account menu"
                  aria-expanded={profileMenu}
                >
                  {currentUser.avatar_url ? (
                    <img src={currentUser.avatar_url} alt={currentUser.full_name || "Profile"} />
                  ) : (
                    userInitials
                  )}
                </button>
                {profileMenu && (
                  <div className="profile-dropdown">
                    <div className="profile-dropdown-meta">
                      <p style={{ margin: 0, fontSize: 12, fontWeight: 700 }}>{currentUser.full_name}</p>
                      <p style={{ margin: 0, fontSize: 11, opacity: 0.65 }}>{currentUser.email}</p>
                    </div>
                    <button
                      type="button"
                      className="profile-dropdown-item"
                      onClick={() => {
                        setProfileMenu(false);
                        window.location.assign(
                          currentUser.role === "super_admin"
                            ? "/dashboard/admin"
                            : currentUser.role === "instructor"
                            ? "/dashboard/instructor"
                            : "/dashboard/student"
                        );
                      }}
                    >
                      Go to Dashboard
                    </button>
                    <button
                      type="button"
                      className="profile-dropdown-item is-danger"
                      onClick={() => {
                        setProfileMenu(false);
                        onLogout();
                      }}
                    >
                      Sign out
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <button
                type="button"
                className="hidden sm:inline-block whitespace-nowrap text-xs font-semibold text-[#fefaf5]/85 hover:text-[#6ed190] cursor-pointer px-2"
                onClick={() => { closeAllMenus(); go("/login"); }}
              >
                Log in
              </button>
            )}

            <button
              type="button"
              className="hidden sm:inline-flex mesa-header-cta"
              onClick={() => { closeAllMenus(); go("/contact"); }}
            >
              <span className="mesa-cta-ripple" aria-hidden="true">
                <span />
              </span>
              <span className="mesa-cta-title">
                <span data-text="CHAT WITH US">CHAT WITH US</span>
              </span>
            </button>

            <button
              type="button"
              className="lg:hidden icon-button menu-button"
              onClick={() => {
                setOpenMenu(null);
                setOpen((v) => !v);
              }}
              aria-label="Toggle menu"
              aria-expanded={open}
            >
              <Icon name={open ? "close" : "menu"} />
            </button>
          </div>
        </div>

        {/* Full-Width Editorial Mega Menu */}
        <DesktopMegaMenu
          openMenu={openMenu}
          onClose={() => setOpenMenu(null)}
          onKeepOpen={keepMenuOpen}
          onScheduleClose={scheduleMenuClose}
          navigate={(to) => go(to)}
          categories={megaCategories}
          courses={courses}
        />

        {/* Accessible Mobile Navigation Drawer */}
        <MobileNavDrawer
          open={open}
          onClose={() => setOpen(false)}
          navigate={(to) => go(to)}
          categories={megaCategories}
          loggedIn={!!currentUser}
        />
      </header>
    </>
  );
}

function SectionHeading({
  eyebrow,
  title,
  copy,
  action,
}: {
  eyebrow: string;
  title: string;
  copy?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="section-heading">
      <div>
        <span className="eyebrow">{eyebrow}</span>
        <h2>{title}</h2>
        {copy && <p>{copy}</p>}
      </div>
      {action}
    </div>
  );
}

function CourseCard({
  course,
  navigate,
  addToCart,
  buyNow,
}: {
  course: CommerceCourse;
  navigate: (to: string) => void;
  addToCart: (course: CommerceCourse) => void;
  buyNow: (course: CommerceCourse) => void;
}) {
  return (
    <motion.article
      className="course-card"
      whileHover={{ y: -7, rotateX: 1.5, rotateY: -1.5 }}
      transition={{ type: "spring", stiffness: 260, damping: 22 }}
    >
      <button
        className="course-image"
        onClick={() => navigate(`/course/${course.slug}`)}
        aria-label={`View ${course.title}`}
      >
        <img src={course.image} alt="" />
        <span className="course-type">{course.type}</span>
      </button>
      <div className="course-body">
        <span className="course-category">{course.category}</span>
        <h3>{course.title}</h3>
        <p>{course.description}</p>
        <div className="course-meta">
          <span>
            <Icon name="clock" size={16} />
            {course.duration}
          </span>
          <span>
            <Icon name="level" size={16} />
            {course.level}
          </span>
        </div>
        <div className="course-footer">
          <div className="course-pricing">
            {course.price_available ? (
              <>
                <strong>{formatCoursePrice(course.price, course.currency)}</strong>
                {course.list_price && course.price && Number(course.list_price) > Number(course.price) && (
                  <span className="course-price-discount">
                    <s>{formatCoursePrice(course.list_price, course.currency)}</s>
                    <small>Save {course.discount_percent}%</small>
                  </span>
                )}
              </>
            ) : <strong className="price-unavailable">Price currently unavailable</strong>}
          </div>
          <div className="course-actions">
            <button className="button compact" disabled={!course.purchasable} onClick={() => buyNow(course)}>
              Buy Now
            </button>
            <button className="button secondary compact" disabled={!course.purchasable} onClick={() => addToCart(course)}>
              Add to Cart
            </button>
            <button className="course-details-link" onClick={() => navigate(`/course/${course.slug}`)}>
              View Details <Icon name="arrow" size={16} />
            </button>
          </div>
        </div>
      </div>
    </motion.article>
  );
}

function Hero({ navigate }: { navigate: (to: string) => void }) {
  const reducedMotion = useReducedMotion();
  const { scrollYProgress } = useScroll();
  const copyY = useTransform(scrollYProgress, [0, 0.16], [0, reducedMotion ? 0 : 70]);
  const visualY = useTransform(scrollYProgress, [0, 0.18], [0, reducedMotion ? 0 : -55]);

  return (
    <section className="hero">
      <div className="orb orb-one" />
      <div className="orb orb-two" />
      <div className="hero-grid">
        <motion.div
          className="hero-copy"
          style={{ y: copyY }}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
        >
          <motion.span
            className="eyebrow"
            initial={{ opacity: 0, x: -12 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.12 }}
          >
            <span className="eyebrow-dot" />
            Your next chapter starts here
          </motion.span>
          <h1>
            <motion.span
              className="hero-line hero-line-light"
              initial={{ y: "110%" }}
              animate={{ y: 0 }}
              transition={{ delay: 0.08, duration: 0.9 }}
            >
              Don’t just learn.
            </motion.span>
            <br />
            <motion.span
              className="hero-line"
              initial={{ y: "110%" }}
              animate={{ y: 0 }}
              transition={{ delay: 0.18, duration: 0.9 }}
            >
              Build what’s next.
            </motion.span>
          </h1>
          <p>
            A clearer path from curious beginner to confident professional. Learn the fundamentals,
            put them into practice, and turn your ambition into real-world capability.
          </p>
          <div className="hero-actions">
            <Magnetic className="button" onClick={() => navigate("/courses")}>
              Explore learning paths <Icon name="arrow" />
            </Magnetic>
            <button
              className="button secondary"
              onClick={() =>
                document.querySelector("#approach")?.scrollIntoView({ behavior: "smooth" })
              }
            >
              <span className="play-icon">
                <Icon name="play" size={16} />
              </span>
              How it works
            </button>
          </div>
          <div className="hero-proof">
            <span>
              <Icon name="globe" />
              Learn from anywhere
            </span>
            <span>
              <Icon name="book" />
              Practice-led pathways
            </span>
          </div>
        </motion.div>
        <motion.div
          className="platform-preview"
          style={{ y: visualY }}
          initial={{ opacity: 0, scale: 0.94, rotateY: -5 }}
          animate={{ opacity: 1, scale: 1, rotateY: 0 }}
          transition={{ delay: 0.25, duration: 1.15 }}
        >
          <div className="preview-glow" />
          <div className="preview-window preview-video-frame">
            <video
              className="preview-video"
              src="https://res.cloudinary.com/dqyutlbfq/video/upload/v1795088029/Laptop_displaying_SaaS_dashboard_7a51b8e8_1080p.mp4"
              autoPlay
              loop
              muted
              playsInline
              preload="metadata"
              aria-label="LearnIsphere interactive learning dashboard preview"
            />
          </div>
          <div className="float-card">
            <span>
              <Icon name="check" size={16} />
            </span>
            <div>
              <small>MODULE COMPLETE</small>
              <strong>Great work, Alex.</strong>
            </div>
          </div>
        </motion.div>
      </div>
    </section>
  );
}

function Home({
  navigate,
  courses,
  loading,
  error,
  retry,
  addToCart,
  buyNow,
}: {
  navigate: (to: string) => void;
  courses: CommerceCourse[];
  loading: boolean;
  error: string;
  retry: () => void;
  addToCart: (course: CommerceCourse) => void;
  buyNow: (course: CommerceCourse) => void;
  liveCategories?: PublicCategory[];
}) {
  const [navigatorOpen, setNavigatorOpen] = useState(false);

  useEffect(() => {
    const prevTitle = document.title;
    document.title = "LearnIsphere | Professional Courses & Career-Focused Learning";

    const metaDesc = document.querySelector('meta[name="description"]');
    const prevDesc = metaDesc?.getAttribute("content") ?? null;
    if (metaDesc) {
      metaDesc.setAttribute(
        "content",
        "Explore structured short courses and career accelerator programmes across AI, Web Development, UI/UX Design, Data Analytics, Cloud, and Business Analysis at LearnIsphere.",
      );
    }

    const origin = window.location.origin;
    let canonical = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
    const createdCanonical = !canonical;
    if (!canonical) {
      canonical = document.createElement("link");
      canonical.rel = "canonical";
      document.head.appendChild(canonical);
    }
    const prevCanonical = canonical.getAttribute("href");
    canonical.href = `${origin}/`;

    const ldScript = document.createElement("script");
    ldScript.type = "application/ld+json";
    ldScript.text = JSON.stringify({
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "Organization",
          name: "LearnIsphere",
          url: `${origin}/`,
        },
        {
          "@type": "WebSite",
          name: "LearnIsphere",
          url: `${origin}/`,
        },
      ],
    });
    document.head.appendChild(ldScript);

    return () => {
      document.title = prevTitle;
      if (metaDesc && prevDesc !== null) {
        metaDesc.setAttribute("content", prevDesc);
      }
      if (canonical) {
        if (createdCanonical) {
          canonical.remove();
        } else if (prevCanonical) {
          canonical.setAttribute("href", prevCanonical);
        }
      }
      ldScript.remove();
    };
  }, []);

  return (
    <main className="bg-[#081414]">
      <MesaHero navigate={navigate} />
      <HomeFacultyShowcase navigate={navigate} />
      <HomeStandardSection
        courses={courses}
        navigate={navigate}
        onOpenNavigator={() => setNavigatorOpen(true)}
      />
      <MesaFeaturedCourses
        courses={courses}
        loading={loading}
        navigate={navigate}
        addToCart={addToCart}
        buyNow={buyNow}
      />
      {error && (
        <div className="max-w-[1280px] mx-auto px-6 py-3 text-xs text-amber-300">
          {error}{" "}
          <button className="underline font-bold" onClick={retry}>
            Retry
          </button>
        </div>
      )}
      {/* <CourseShowcaseSection navigate={navigate} /> */}
      <MesaSneakPeekSection navigate={navigate} />
      <CubertoCoursesSection navigate={navigate} />
      <HomeToolkitExplorer
        courses={courses}
        navigate={navigate}
        onOpenNavigator={() => setNavigatorOpen(true)}
      />
      <HomeBundlesSection navigate={navigate} />
      <MesaTimelineAndDates navigate={navigate} />
      <HomeSplitFaq
        navigate={navigate}
        onOpenNavigator={() => setNavigatorOpen(true)}
      />
      <FinalCta navigate={navigate} />
      <HomeLearningNavigatorModal
        open={navigatorOpen}
        onClose={() => setNavigatorOpen(false)}
        courses={courses}
        navigate={navigate}
      />
    </main>
  );
}

type PublicCategory = {
  id: number;
  name: string;
  slug: string;
  previous_slugs?: string[];
  description?: string;
  image_url?: string;
  courses_count?: number;
  seo_title?: string;
  seo_description?: string;
  seo_focus_keyword?: string;
  canonical_url?: string;
  og_title?: string;
  og_description?: string;
  og_image_url?: string;
};

function CourseCatalogue({
  navigate,
  courses,
  loading,
  error,
  retry,
  addToCart,
  buyNow,
  initialCategory,
  liveCategories = [],
}: {
  navigate: (to: string) => void;
  courses: CommerceCourse[];
  loading: boolean;
  error: string;
  retry: () => void;
  addToCart: (course: CommerceCourse) => void;
  buyNow: (course: CommerceCourse) => void;
  initialCategory?: string;
  liveCategories?: PublicCategory[];
}) {
  const activeCatList = liveCategories.length > 0
    ? liveCategories.map((c) => ({ ...c, short: c.description || "" }))
    : categories;
  const matchedCat = activeCatList.find(
    (c) =>
      c.slug === initialCategory ||
      ("previous_slugs" in c && Array.isArray(c.previous_slugs) && c.previous_slugs.includes(initialCategory || ""))
  );
  const categoryName = matchedCat?.name || "All";
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState(categoryName);
  const [type, setType] = useState("All");

  useEffect(() => {
    setCategory(matchedCat?.name || "All");
  }, [matchedCat?.name, initialCategory]);

  useEffect(() => {
    if (!matchedCat || !("seo_title" in matchedCat)) return;
    const cat = matchedCat as PublicCategory;
    if (cat.seo_title) document.title = cat.seo_title;
    const setMeta = (attr: "name" | "property", key: string, val?: string) => {
      if (!val) return;
      let el = document.querySelector(`meta[${attr}="${key}"]`);
      if (!el) {
        el = document.createElement("meta");
        el.setAttribute(attr, key);
        document.head.appendChild(el);
      }
      el.setAttribute("content", val);
    };
    setMeta("name", "description", cat.seo_description || cat.description);
    setMeta("name", "keywords", cat.seo_focus_keyword);
    setMeta("property", "og:title", cat.og_title || cat.seo_title || cat.name);
    setMeta("property", "og:description", cat.og_description || cat.seo_description || cat.description);
    setMeta("property", "og:image", cat.og_image_url || cat.image_url);
    if (cat.canonical_url) {
      let link = document.querySelector('link[rel="canonical"]');
      if (!link) {
        link = document.createElement("link");
        link.setAttribute("rel", "canonical");
        document.head.appendChild(link);
      }
      link.setAttribute("href", cat.canonical_url);
    }
  }, [matchedCat]);
  const filtered = useMemo(
    () =>
      courses.filter(
        (c) =>
          (category === "All" || c.category === category) &&
          (type === "All" || c.type === type) &&
          `${c.title} ${c.description} ${c.category}`.toLowerCase().includes(query.toLowerCase()),
      ),
    [courses, query, category, type],
  );
  const categoryMatchingCourses = useMemo(
    () =>
      initialCategory
        ? courses.filter(
            (c) =>
              categoryName === "All" ||
              c.category.toLowerCase() === categoryName.toLowerCase(),
          )
        : courses,
    [courses, initialCategory, categoryName],
  );
  return (
    <main className="inner-page">
      {initialCategory ? (
        <CategoryEditorialHero
          slug={matchedCat?.slug || initialCategory}
          name={categoryName !== "All" ? categoryName : initialCategory.replace(/-/g, " ")}
          description={matchedCat?.short}
          categoryImageUrl={
            matchedCat && "image_url" in matchedCat
              ? (matchedCat as PublicCategory).image_url
              : undefined
          }
          matchingCourses={categoryMatchingCourses}
          navigate={navigate}
          catalogueId="category-catalogue"
        />
      ) : (
        <section className="cc-hero" aria-labelledby="catalogue-hero-title">
          <div className="cc-inner">
            <span className="ed-eyebrow">Course Catalogue</span>
            <h1 id="catalogue-hero-title" className="cc-hero__title">
              Find the learning that fits your <em className="ed-accent">next move.</em>
            </h1>
            <p className="cc-hero__lede">
              Explore professional programmes, certifications, SAP modules and focused short courses.
            </p>
          </div>
        </section>
      )}
      <section className="section catalogue" id="category-catalogue">
        <div className="filter-bar">
          <label className="search-box">
            <Icon name="search" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search courses"
            />
            <span className="sr-only">Search courses</span>
          </label>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            aria-label="Filter by category"
          >
            <option>All</option>
            {activeCatList.map((c) => (
              <option key={c.slug}>{c.name}</option>
            ))}
          </select>
          <select
            value={type}
            onChange={(e) => setType(e.target.value)}
            aria-label="Filter by programme type"
          >
            <option>All</option>
            {["Diploma", "Master's", "Certification", "Short course", "Module"].map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </div>
        <div className="result-row">
          <p aria-live="polite">
            <strong>{loading ? "—" : filtered.length}</strong> learning{" "}
            {filtered.length === 1 ? "option" : "options"}
          </p>
          <span>Prices are provided by LearnIsphere</span>
        </div>
        {loading ? (
            <div className="empty-state"><p>Loading courses and prices…</p></div>
        ) : error ? (
            <div className="empty-state" role="alert">
              <h3>Courses are temporarily unavailable</h3>
              <p>{error}</p>
              <button className="cc-btn-secondary" onClick={retry}>Try again</button>
            </div>
        ) : filtered.length ? (
          <div className={`cc-grid cc-grid--${Math.min(3, filtered.length)}`}>
            {filtered.map((c) => (
              <RefinedCourseCard key={c.slug} course={c} navigate={navigate} addToCart={addToCart} buyNow={buyNow} />
            ))}
          </div>
        ) : (
          <div className="empty-state">
            <h3>No matching courses</h3>
            <p>Try a broader search or clear one of your filters.</p>
            <button
              className="cc-btn-secondary"
              onClick={() => {
                setQuery("");
                setCategory("All");
                setType("All");
              }}
            >
              Clear filters
            </button>
          </div>
        )}
      </section>
      <FinalCta navigate={navigate} />
    </main>
  );
}

function PageHero({ eyebrow, title, copy }: { eyebrow: string; title: string; copy: string }) {
  return (
    <section className="page-hero">
      <div className="orb orb-one" />
      <span className="eyebrow">{eyebrow}</span>
      <h1>{title}</h1>
      <p>{copy}</p>
    </section>
  );
}

function ShortCourses({
  navigate,
  courses,
  addToCart,
  buyNow,
}: {
  navigate: (to: string) => void;
  courses: CommerceCourse[];
  addToCart: (course: CommerceCourse) => void;
  buyNow: (course: CommerceCourse) => void;
}) {
  const short = courses.filter((c) => c.type === "Short course");
  return (
    <main className="inner-page">
      <ShortCoursesHero
        courses={short}
        fallbackTracks={shortCourseNames}
        navigate={navigate}
        listId="short-course-list"
        stepsId="how-short-courses-work"
      />
      <section className="section" id="short-course-list">
        <div className="pill-cloud">
          {shortCourseNames.map((x) => (
            <span key={x}>{x}</span>
          ))}
        </div>
        <SectionHeading
          eyebrow="Available now"
          title="Start with one practical skill."
          copy="Prices and availability come from LearnIsphere course records. Courses without a published price cannot be purchased."
        />
        <div className={`cc-grid cc-grid--${Math.min(3, Math.max(1, short.length))}`}>
          {short.map((c) => (
            <RefinedCourseCard course={c} navigate={navigate} addToCart={addToCart} buyNow={buyNow} key={c.slug} />
          ))}
        </div>
      </section>
      <FinalCta navigate={navigate} />
    </main>
  );
}

function Programmes({ navigate }: { navigate: (to: string) => void }) {
  return (
    <main className="inner-page">
      <PageHero
        eyebrow="Professional programmes"
        title="Go deeper with a structured pathway."
        copy="Explore diploma, master’s-level professional training and certification pathways with programme-specific recognition details."
      />
      <section className="section programme-types">
        {[
          [
            "Diploma programmes",
            "Build broad, applied capability through an extended professional learning pathway.",
          ],
          [
            "Master's programmes",
            "Advanced professional programmes where offered. Award and recognition details are always stated individually.",
          ],
          [
            "Certification programmes",
            "Focused preparation and practical development around a defined area of practice.",
          ],
        ].map((x, i) => (
          <article key={x[0]}>
            <span>0{i + 1}</span>
            <h2>{x[0]}</h2>
            <p>{x[1]}</p>
            <button className="text-link" onClick={() => navigate("/courses")}>
              Explore programmes <Icon name="arrow" size={17} />
            </button>
          </article>
        ))}
      </section>
      <section className="section standards-panel">
        <div>
          <span className="eyebrow">Clear by design</span>
          <h2>Qualification information you can understand.</h2>
        </div>
        <div>
          {[
            "Programme type",
            "Awarding institution",
            "Recognition or accreditation",
            "Eligibility",
            "Completion requirements",
          ].map((x) => (
            <p key={x}>
              <Icon name="check" size={17} />
              {x}
            </p>
          ))}
        </div>
      </section>
      <FinalCta navigate={navigate} />
    </main>
  );
}

function ContentPage({
  kind,
  navigate,
}: {
  kind: "about" | "resources";
  navigate: (to: string) => void;
}) {
  const about = kind === "about";
  return (
    <main className="inner-page">
      <PageHero
        eyebrow={about ? "About LearnIsphere" : "Resources"}
        title={
          about ? "Learning should create forward motion." : "Ideas to support your next step."
        }
        copy={
          about
            ? "We are building a worldwide learning platform around clarity, practical application and meaningful progress."
            : "Explore sample guides for choosing a pathway, building a learning habit and applying new skills."
        }
      />
      {about ? (
        <>
          <section className="section editorial-grid">
            <div>
              <span className="eyebrow">Our purpose</span>
              <h2>Make professional learning feel clear, useful and human.</h2>
            </div>
            <div>
              <p>
                LearnIsphere is designed for people who want to build practical capability without
                losing sight of the bigger career picture.
              </p>
              <p>
                Our approach connects structured concepts, guided practice, assessments and progress
                into a learning experience that respects both ambition and real life.
              </p>
            </div>
          </section>
          <section className="section value-grid">
            {[
              ["Clarity", "Know where you are going and what each step is designed to achieve."],
              [
                "Practice",
                "Turn concepts into capability through meaningful activities and projects.",
              ],
              ["Integrity", "Describe programme recognition, outcomes and evidence responsibly."],
              [
                "Access",
                "Design a responsive, inclusive experience for learners around the world.",
              ],
            ].map((x, i) => (
              <article key={x[0]}>
                <span>0{i + 1}</span>
                <h3>{x[0]}</h3>
                <p>{x[1]}</p>
              </article>
            ))}
          </section>
        </>
      ) : (
        <section className="section resource-grid">
          {[
            [
              "Choosing the right learning pathway",
              "A practical framework for connecting your current skills, goals and available time.",
              "6 min read",
            ],
            [
              "How to build a sustainable study routine",
              "Simple ways to protect focus and keep moving when life gets busy.",
              "5 min read",
            ],
            [
              "From course project to portfolio story",
              "Turn the work you complete into a clear account of your decisions and growth.",
              "8 min read",
            ],
            [
              "What to check before choosing a programme",
              "Questions to ask about outcomes, recognition, support and completion requirements.",
              "7 min read",
            ],
            [
              "A beginner’s guide to responsible AI use",
              "Use AI tools thoughtfully while protecting privacy, quality and human judgement.",
              "9 min read",
            ],
            [
              "Making feedback part of your practice",
              "A repeatable way to receive, evaluate and apply useful feedback.",
              "5 min read",
            ],
          ].map((x, i) => (
            <article key={x[0]}>
              <span>GUIDE 0{i + 1}</span>
              <h2>{x[0]}</h2>
              <p>{x[1]}</p>
              <small>{x[2]}</small>
              <button aria-label={`Open ${x[0]}`}>
                <Icon name="arrow" />
              </button>
            </article>
          ))}
        </section>
      )}
      <FinalCta navigate={navigate} />
    </main>
  );
}

function FinalCta({ navigate }: { navigate: (to: string) => void }) {
  const containerVariants = {
    hidden: {},
    visible: {
      transition: {
        staggerChildren: 0.08,
      },
    },
  };

  const itemVariants = {
    hidden: { opacity: 0, y: 16 },
    visible: {
      opacity: 1,
      y: 0,
      transition: { duration: 0.45, ease: [0.22, 1, 0.36, 1] as const },
    },
  };

  return (
    <section className="hm-final-cta" aria-labelledby="hm-final-cta-heading">
      <div className="hm-final-cta-glow" aria-hidden="true" />
      <div className="hm-container hm-final-cta-inner">
        <div className="hm-final-cta-mark" aria-hidden="true">
          <SignatureRibbonMark variant="lime" />
        </div>
        <motion.div
          className="hm-final-cta-content"
          initial="hidden"
          whileInView="visible"
          viewport={{ once: true, amount: 0.2 }}
          variants={containerVariants}
        >
          <motion.p variants={itemVariants} className="hm-eyebrow">
            YOUR NEXT STEP
          </motion.p>
          <motion.h2
            id="hm-final-cta-heading"
            variants={itemVariants}
            className="hm-final-cta-title"
          >
            Build the <span className="hm-serif-accent">future</span> you can see.
          </motion.h2>
          <motion.p variants={itemVariants} className="hm-final-cta-copy">
            Knowledge. Capability. Possibility. Your next step begins with LearnIsphere.
          </motion.p>
          <motion.div variants={itemVariants} className="hm-final-cta-actions">
            <button
              type="button"
              onClick={() => navigate("/courses")}
              className="hm-btn-lime"
            >
              Explore Learning Paths <Icon name="arrow" size={16} />
            </button>
            <button
              type="button"
              onClick={() => navigate("/contact")}
              className="hm-btn-ghost"
            >
              Talk to Our Team
            </button>
          </motion.div>
        </motion.div>
      </div>
    </section>
  );
}

function Footer({
  navigate,
  siteSettings,
}: {
  navigate: (to: string) => void;
  siteSettings?: {
    institute_name?: string;
    footer_text?: string;
    copyright_text?: string;
    facebook_url?: string;
    instagram_url?: string;
    linkedin_url?: string;
    youtube_url?: string;
    twitter_x_url?: string;
    whatsapp_number?: string;
    github_url?: string;
  } | null;
}) {
  return (
    <footer className="mesa-footer pt-16 pb-8 px-4 sm:px-6 lg:px-10">
      <div className="max-w-[1280px] mx-auto grid gap-10 sm:grid-cols-2 lg:grid-cols-4 pb-12">
        {/* Column 1: Brand, Contact & Social */}
        <div className="space-y-4">
          <Logo navigate={navigate} />
          <p className="text-xs text-[#c5c5c5] leading-relaxed max-w-xs">
            {siteSettings?.footer_text ||
              "Empowering ambitious learners worldwide with practical tech, AI, and product skills."}
          </p>
          <div className="space-y-1 text-xs">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#d9e38a]">Contact</p>
            <a
              href="mailto:support@learnisphere.com"
              className="text-[#c5c5c5] hover:text-white transition"
            >
              support@learnisphere.com
            </a>
          </div>
          <div className="flex flex-wrap gap-2.5 pt-1">
            {[
              ["LinkedIn", siteSettings?.linkedin_url],
              ["YouTube", siteSettings?.youtube_url],
              ["X", siteSettings?.twitter_x_url],
              ["GitHub", siteSettings?.github_url],
            ].map(([name, url]) =>
              url ? (
                <a
                  key={name}
                  href={url}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-full border border-[#6ed190]/30 bg-[#0b1818] px-3 py-1.5 text-[11px] font-semibold text-[#c5c5c5] hover:border-[#d9e38a] hover:text-[#d9e38a] transition"
                >
                  {name}
                </a>
              ) : null
            )}
          </div>
        </div>

        {/* Column 2: Explore Learning */}
        <div className="space-y-3 text-xs">
          <h3 className="text-xs font-semibold text-[#d9e38a] uppercase tracking-wider">
            Explore Learning
          </h3>
          <ul className="space-y-2.5 text-[#c5c5c5]">
            <li>
              <button onClick={() => navigate("/courses")} className="hover:text-white transition">
                All Courses
              </button>
            </li>
            <li>
              <button onClick={() => navigate("/programmes")} className="hover:text-white transition">
                Career Accelerator Programmes
              </button>
            </li>
            <li>
              <button onClick={() => navigate("/bundles")} className="hover:text-white transition">
                Course Bundles
              </button>
            </li>
            <li>
              <button onClick={() => navigate("/short-courses")} className="hover:text-white transition">
                Short Courses
              </button>
            </li>
          </ul>
        </div>

        {/* Column 3: About & Journal */}
        <div className="space-y-3 text-xs">
          <h3 className="text-xs font-semibold text-[#d9e38a] uppercase tracking-wider">
            About &amp; Journal
          </h3>
          <ul className="space-y-2.5 text-[#c5c5c5]">
            <li>
              <button onClick={() => navigate("/about")} className="hover:text-white transition">
                About LearnIsphere
              </button>
            </li>
            <li>
              <button onClick={() => navigate("/resources")} className="hover:text-white transition">
                Resources &amp; Editorial Guides
              </button>
            </li>
            <li>
              <button onClick={() => navigate("/verify")} className="hover:text-white transition">
                Verify a Certificate
              </button>
            </li>
          </ul>
        </div>

        {/* Column 4: Support & Legal */}
        <div className="space-y-3 text-xs">
          <h3 className="text-xs font-semibold text-[#d9e38a] uppercase tracking-wider">
            Support &amp; Legal
          </h3>
          <ul className="space-y-2.5 text-[#c5c5c5]">
            <li>
              <button onClick={() => navigate("/contact")} className="hover:text-white transition">
                Talk to Our Team
              </button>
            </li>
            <li>
              <button onClick={() => navigate("/privacy-policy")} className="hover:text-white transition">
                Privacy Policy
              </button>
            </li>
            <li>
              <button onClick={() => navigate("/terms")} className="hover:text-white transition">
                Terms of Use
              </button>
            </li>
          </ul>
        </div>
      </div>

      <div className="max-w-[1280px] mx-auto border-t border-[#858585]/40 pt-5 flex flex-wrap items-center justify-between gap-4 text-xs">
        <span className="text-[#c5c5c5]">
          {siteSettings?.copyright_text || `© ${new Date().getFullYear()} LearnIsphere. All rights reserved.`}
        </span>
        <div className="flex flex-wrap gap-6 text-[#6ed190]">
          <button onClick={() => navigate("/privacy-policy")} className="hover:underline">
            Privacy policy
          </button>
          <button onClick={() => navigate("/terms")} className="hover:underline">
            Terms of use
          </button>
        </div>
      </div>
    </footer>
  );
}

export default function App() {
  const { page, navigate } = useRouter();
  const [theme, setTheme] = useState("dark");
  useEffect(() => {
    document.documentElement.dataset.theme = "dark";
    localStorage.setItem("learnisphere-theme", "dark");
  }, []);
  const [catalog, setCatalog] = useState<{ courses: CommerceCourse[]; loading: boolean; error: string }>({
    courses: [],
    loading: true,
    error: "",
  });
  const [catalogReload, setCatalogReload] = useState(0);
  const [cartSlugs, setCartSlugs] = useState<string[]>(readCart);
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [liveCategories, setLiveCategories] = useState<PublicCategory[]>([]);
  const [liveAnnouncements, setLiveAnnouncements] = useState<{ text: string; cta: string; to: string }[]>([]);
  const [siteSettings, setSiteSettings] = useState<{
    institute_name?: string;
    footer_text?: string;
    copyright_text?: string;
    facebook_url?: string;
    instagram_url?: string;
    linkedin_url?: string;
    youtube_url?: string;
    twitter_x_url?: string;
    whatsapp_number?: string;
    github_url?: string;
    maintenance_mode?: boolean;
    maintenance_message?: string;
  } | null>(null);

  useEffect(() => {
    commerceApi
      .getPublicSettings()
      .then((res) => {
        if (res?.settings) setSiteSettings(res.settings);
      })
      .catch(() => {});
    commerceApi
      .getWebsiteAnnouncements()
      .then((res) => {
        if (res?.announcements?.length) {
          setLiveAnnouncements(
            res.announcements.map((a) => ({
              text: a.text,
              cta: a.cta_label || "Learn more",
              to: a.cta_url || "/courses",
            })),
          );
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetch("/api/categories/", { credentials: "same-origin" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { results?: PublicCategory[] } | null) => {
        if (data?.results) setLiveCategories(data.results);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    let active = true;
    authApi
      .me()
      .then((user) => {
        if (active) setCurrentUser(user);
      })
      .catch(() => {
        if (active) setCurrentUser(null);
      });
    return () => {
      active = false;
    };
  }, [page.name]);

  const handleLogout = () => {
    void authApi.logout().catch(() => {}).finally(() => {
      setCurrentUser(null);
      navigate("/");
    });
  };
  useEffect(() => {
    let active = true;
    setCatalog({ courses: [], loading: true, error: "" });
    commerceApi.listCourses().then(
      (courses) => {
        if (active) setCatalog({ courses, loading: false, error: "" });
      },
      (reason: unknown) => {
        if (active) {
          setCatalog({
            courses: [],
            loading: false,
            error: reason instanceof Error ? reason.message : "The course service could not be reached.",
          });
        }
      },
    );
    return () => {
      active = false;
    };
  }, [catalogReload]);
  useEffect(() => {
    window.localStorage.setItem("learnisphere-cart", JSON.stringify(cartSlugs));
  }, [cartSlugs]);
  const addToCart = (course: CommerceCourse) => {
    if (!course.purchasable) return;
    setCartSlugs((current) => current.includes(course.slug) ? current : [...current, course.slug]);
  };
  const buyNow = (course: CommerceCourse) => {
    if (!course.purchasable) return;
    setCartSlugs([course.slug]);
    navigate("/checkout");
  };
  const removeFromCart = (slug: string) => {
    setCartSlugs((current) => current.filter((item) => item !== slug));
  };
  const clearCart = () => setCartSlugs([]);
  const retryCatalog = () => setCatalogReload((current) => current + 1);
  const cartCount = cartSlugs.length;
  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    localStorage.setItem("learnisphere-theme", next);
    setTheme(next);
  };
  if (
    page.name === "login" ||
    page.name === "register" ||
    page.name === "forgot-password" ||
    page.name === "verify-email" ||
    page.name === "reset-password"
  ) {
    return <AuthPage page={page.name} navigate={navigate} />;
  }
  let content: React.ReactNode;
  const catalogProps = {
    courses: catalog.courses,
    loading: catalog.loading,
    error: catalog.error,
    retry: retryCatalog,
    addToCart,
    buyNow,
    liveCategories,
  };
  if (page.name === "home") content = <Home navigate={navigate} {...catalogProps} />;
  else if (page.name === "bundles") content = <BundlesCataloguePage navigate={navigate} />;
  else if (page.name === "bundle") content = <BundleDetailPage slug={page.slug} navigate={navigate} />;
  else if (page.name === "bundle-checkout") content = <BundleCheckoutPage slug={page.slug} navigate={navigate} />;
  else if (page.name === "courses") content = <CourseCatalogue navigate={navigate} {...catalogProps} />;
  else if (page.name === "category")
    content = <CourseCatalogue navigate={navigate} {...catalogProps} initialCategory={page.slug} />;
  else if (page.name === "course") {
    const course = catalog.courses.find((c) => c.slug === page.slug);
    content = catalog.loading ? (
      <main className="inner-page"><section className="section checkout-message"><p>Loading course details and current pricing…</p></section></main>
    ) : catalog.error ? (
      <main className="inner-page"><section className="section empty-state" role="alert"><h2>Course details are unavailable</h2><p>{catalog.error}</p><button className="button secondary" onClick={retryCatalog}>Try again</button></section></main>
    ) : course ? (
      <CourseDetailPage course={course} allCourses={catalog.courses} navigate={navigate} addToCart={addToCart} buyNow={buyNow} />
    ) : (
      <main className="inner-page"><section className="section empty-state"><h2>Course not found</h2><p>This course is unpublished or no longer available.</p><button className="button" onClick={() => navigate("/courses")}>Browse courses</button></section></main>
    );
  } else if (page.name === "short-courses")
    content = <ShortCourses navigate={navigate} courses={catalog.courses} addToCart={addToCart} buyNow={buyNow} />;
  else if (page.name === "cart")
    content = <CartPage courses={catalog.courses} cartSlugs={cartSlugs} removeFromCart={removeFromCart} navigate={navigate} />;
  else if (page.name === "checkout")
    content = <CheckoutPage courses={catalog.courses} cartSlugs={cartSlugs} clearCart={clearCart} navigate={navigate} />;
  else if (page.name === "programmes")
    content = (
      <CareerProgrammesPage
        courses={catalog.courses}
        loading={catalog.loading}
        navigate={navigate}
      />
    );
  else if (page.name === "verify-certificate")
    content = <CertificateVerifyPage identifier={page.identifier} navigate={navigate} />;
  else if (page.name === "instructor-invite")
    content = <InstructorInvitePage navigate={navigate} />;
  else if (page.name === "about")
    content = (
      <AboutPage
        navigate={navigate}
        courses={catalog.courses}
        categoriesCount={
          liveCategories.length > 0 ? liveCategories.length : categories.length
        }
        siteSettings={siteSettings}
      />
    );
  else if (page.name === "resources")
    content = <ResourcesListingPage navigate={navigate} />;
  else if (page.name === "resource-detail")
    content = <ResourceArticleDetailPage slug={page.slug} navigate={navigate} />;
  else
    content = (
      <ContactPage
        navigate={navigate}
        courses={catalog.courses}
        liveCategories={liveCategories}
        siteSettings={siteSettings}
      />
    );
  return (
    <Experience>
      {siteSettings?.maintenance_mode && (
        <div style={{ background: "#7f1d1d", color: "#fecaca", padding: "10px 16px", textAlign: "center", fontSize: "0.85rem", fontWeight: 600, borderBottom: "1px solid #b91c1c" }}>
          ⚠️ Scheduled Maintenance: {siteSettings.maintenance_message || "LearnIsphere is undergoing maintenance."}
        </div>
      )}
      <Header
        navigate={navigate}
        theme={theme}
        toggleTheme={toggleTheme}
        cartCount={cartCount}
        currentUser={currentUser}
        onLogout={handleLogout}
        courses={catalog.courses}
        liveCategories={liveCategories}
        announcementsList={liveAnnouncements}
      />
      {content}
      <Footer navigate={navigate} siteSettings={siteSettings} />
    </Experience>
  );
}
