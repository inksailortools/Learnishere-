import type { CommerceCourse } from "./commerce";

export const PROGRAMME_TYPES = ["Diploma", "Master's", "Certification"] as const;
export type ProgrammeType = (typeof PROGRAMME_TYPES)[number];

export function isProgrammeCourse(course: CommerceCourse): boolean {
  return PROGRAMME_TYPES.some(
    (t) => t.toLowerCase() === (course.type || "").toLowerCase(),
  );
}

export function getNumericPrice(course: CommerceCourse): number | null {
  if (!course.price_available) return null;
  const raw = course.selling_price ?? course.price;
  if (raw === null || raw === undefined || raw === "") return null;
  const num = Number(raw);
  return Number.isFinite(num) ? num : null;
}

/** Parses duration strings such as "12 weeks", "6 months", "24 hrs" into approximate weeks for sorting/filtering. */
export function parseDurationWeeks(duration?: string): number | null {
  if (!duration) return null;
  const match = duration.match(/(\d+(?:\.\d+)?)\s*(week|wk|month|mo|day|hour|hr)/i);
  if (!match) return null;
  const value = Number(match[1]);
  const unit = match[2].toLowerCase();
  if (!Number.isFinite(value)) return null;
  if (unit.startsWith("mo")) return value * 4.33;
  if (unit.startsWith("wk") || unit.startsWith("week")) return value;
  if (unit.startsWith("day")) return value / 7;
  if (unit.startsWith("h")) return value / 10;
  return value;
}

const SUBJECT_VISUALS: {
  match: string[];
  image: string;
  label: string;
}[] = [
  {
    match: ["ai", "automation", "machine learning", "llm"],
    image:
      "https://images.unsplash.com/photo-1677442136019-21780ecad995?auto=format&fit=crop&w=1200&q=82",
    label: "Intelligent systems & automation",
  },
  {
    match: ["business", "analysis", "strategy", "management"],
    image:
      "https://images.unsplash.com/photo-1460925895917-afdab827c52f?auto=format&fit=crop&w=1200&q=82",
    label: "Strategic analysis & business intelligence",
  },
  {
    match: ["cloud", "aws", "azure", "infrastructure"],
    image:
      "https://images.unsplash.com/photo-1558494949-ef010cbdcc31?auto=format&fit=crop&w=1200&q=82",
    label: "Cloud infrastructure & connected systems",
  },
  {
    match: ["web", "full-stack", "frontend", "software"],
    image:
      "https://images.unsplash.com/photo-1498050108023-c5249f4df085?auto=format&fit=crop&w=1200&q=82",
    label: "Modern digital interfaces & engineering",
  },
  {
    match: ["ui", "ux", "design", "product"],
    image:
      "https://images.unsplash.com/photo-1586717791821-3f44a563fa4c?auto=format&fit=crop&w=1200&q=82",
    label: "Design research, wireframes & digital products",
  },
  {
    match: ["marketing", "growth", "seo", "digital"],
    image:
      "https://images.unsplash.com/photo-1552664730-d307ca884978?auto=format&fit=crop&w=1200&q=82",
    label: "Campaign strategy & digital analytics",
  },
  {
    match: ["sap", "enterprise", "erp"],
    image:
      "https://images.unsplash.com/photo-1454165804606-c3d57bc86b40?auto=format&fit=crop&w=1200&q=82",
    label: "Enterprise technology & business processes",
  },
  {
    match: ["devops", "ci/cd", "kubernetes", "docker"],
    image:
      "https://images.unsplash.com/photo-1518770660439-4636190af475?auto=format&fit=crop&w=1200&q=82",
    label: "Automated delivery & deployment environments",
  },
  {
    match: ["3d", "animation", "motion"],
    image:
      "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?auto=format&fit=crop&w=1200&q=82",
    label: "Digital production & 3D craft",
  },
  {
    match: ["language", "english", "french", "german", "spanish"],
    image:
      "https://images.unsplash.com/photo-1523240795612-9a054b0db644?auto=format&fit=crop&w=1200&q=82",
    label: "Applied communication & fluency",
  },
];

const FALLBACK_VISUAL = {
  image:
    "https://images.unsplash.com/photo-1517245386807-bb43f82c33c4?auto=format&fit=crop&w=1200&q=82",
  label: "Structured professional learning",
};

export function getDisciplineVisual(categoryOrTitle: string) {
  const hay = categoryOrTitle.toLowerCase();
  return (
    SUBJECT_VISUALS.find((entry) =>
      entry.match.some((kw) => hay.includes(kw)),
    ) || FALLBACK_VISUAL
  );
}

const SLUG_VISUALS: Record<string, string> = {
  "wordpress-site-building":
    "https://images.unsplash.com/photo-1507238691740-187a5b1d37b8?auto=format&fit=crop&w=1200&q=82",
  "modern-web-development":
    "https://images.unsplash.com/photo-1498050108023-c5249f4df085?auto=format&fit=crop&w=1200&q=82",
  "meta-ads-practical":
    "https://images.unsplash.com/photo-1533750349088-cd871a92f312?auto=format&fit=crop&w=1200&q=82",
  "seo-foundations":
    "https://images.unsplash.com/photo-1432888498266-38ffec3eaf0a?auto=format&fit=crop&w=1200&q=82",
};

export function getProgrammeImage(course: CommerceCourse): string {
  const slugKey = (course.slug || "").toLowerCase();
  if (SLUG_VISUALS[slugKey]) return SLUG_VISUALS[slugKey];
  if (slugKey.includes("wordpress")) return SLUG_VISUALS["wordpress-site-building"];
  if (course.image && course.image.trim()) return course.image;
  return getDisciplineVisual(`${course.category} ${course.title}`).image;
}

export type ProgrammeFilters = {
  q: string;
  type: string;
  discipline: string;
  level: string;
  duration: string;
  budget: string;
  sort: string;
};

export const DEFAULT_PROGRAMME_FILTERS: ProgrammeFilters = {
  q: "",
  type: "All",
  discipline: "All",
  level: "All",
  duration: "All",
  budget: "All",
  sort: "featured",
};

export function readProgrammeFiltersFromUrl(): ProgrammeFilters {
  const params = new URLSearchParams(window.location.search);
  return {
    q: params.get("q") || "",
    type: params.get("type") || "All",
    discipline: params.get("discipline") || "All",
    level: params.get("level") || "All",
    duration: params.get("duration") || "All",
    budget: params.get("budget") || "All",
    sort: params.get("sort") || "featured",
  };
}

export function writeProgrammeFiltersToUrl(filters: ProgrammeFilters) {
  const params = new URLSearchParams();
  if (filters.q.trim()) params.set("q", filters.q.trim());
  if (filters.type !== "All") params.set("type", filters.type);
  if (filters.discipline !== "All") params.set("discipline", filters.discipline);
  if (filters.level !== "All") params.set("level", filters.level);
  if (filters.duration !== "All") params.set("duration", filters.duration);
  if (filters.budget !== "All") params.set("budget", filters.budget);
  if (filters.sort !== "featured") params.set("sort", filters.sort);

  const qs = params.toString();
  const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ""}`;
  if (nextUrl !== `${window.location.pathname}${window.location.search}`) {
    window.history.replaceState({}, "", nextUrl);
  }
}

export type FinderAnswers = {
  discipline: string;
  level: string;
  objective: string;
  commitment: string;
  budget: string;
};

export type FinderRecommendation = {
  course: CommerceCourse;
  score: number;
  reasons: string[];
};

export function recommendProgrammes(
  programmes: CommerceCourse[],
  answers: FinderAnswers,
): FinderRecommendation[] {
  const scored: FinderRecommendation[] = programmes.map((course) => {
    let score = 0;
    const reasons: string[] = [];

    if (answers.discipline !== "Any") {
      if (course.category.toLowerCase() === answers.discipline.toLowerCase()) {
        score += 4;
        reasons.push(`Matches your interest in ${course.category}`);
      }
    } else {
      score += 1;
    }

    const courseLevel = (course.level || course.difficulty || "").toLowerCase();
    if (answers.level !== "Any") {
      if (courseLevel.includes(answers.level.toLowerCase()) || courseLevel.includes("all")) {
        score += 3;
        reasons.push(`Aligned with ${course.level || course.difficulty} level`);
      }
    }

    if (answers.objective === "Comprehensive pathway" && course.type === "Diploma") {
      score += 3;
      reasons.push("Extended Diploma pathway for broad applied depth");
    } else if (
      answers.objective === "Targeted credential" &&
      course.type === "Certification"
    ) {
      score += 3;
      reasons.push("Focused Professional Certification around defined skills");
    } else if (
      answers.objective === "Advanced specialisation" &&
      course.type === "Master's"
    ) {
      score += 3;
      reasons.push("Advanced Master's-level professional training");
    }

    const weeks = parseDurationWeeks(course.duration);
    if (weeks !== null && answers.commitment !== "Any") {
      if (answers.commitment === "short" && weeks <= 8) {
        score += 2;
        reasons.push(`Fits a shorter ${course.duration} timeline`);
      } else if (answers.commitment === "medium" && weeks > 8 && weeks <= 16) {
        score += 2;
        reasons.push(`Structured ${course.duration} commitment`);
      } else if (answers.commitment === "extended" && weeks > 16) {
        score += 2;
        reasons.push(`In-depth ${course.duration} learning schedule`);
      }
    }

    const price = getNumericPrice(course);
    if (price !== null && answers.budget !== "Any") {
      const cap = Number(answers.budget);
      if (Number.isFinite(cap) && price <= cap) {
        score += 2;
        reasons.push("Within your selected budget range");
      }
    }

    if (reasons.length === 0) {
      reasons.push(`${course.type} in ${course.category}`);
    }

    return { course, score, reasons };
  });

  return scored
    .filter((item) => item.score > 1)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
}
