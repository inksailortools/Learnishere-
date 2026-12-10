export type CategoryEditorialMeta = {
  slug: string;
  eyebrow: string;
  headlineLines: [string, string] | [string, string, string];
  accentWord: string;
  description: string;
  ctaLabel: string;
  image: string;
  secondaryImage: string;
  focusAreas: [string, string, string];
  lightingAccent: string;
};

const DEFAULT_EDITORIAL: CategoryEditorialMeta = {
  slug: "default",
  eyebrow: "Explore the discipline",
  headlineLines: ["Build capability that", "moves your career", "forward."],
  accentWord: "forward.",
  description:
    "Explore structured courses designed around practical application, clear learning outcomes, and real-world professional standards.",
  ctaLabel: "Explore Courses",
  image:
    "https://images.unsplash.com/photo-1522202176988-66273c2fd55f?auto=format&fit=crop&w=1400&q=82",
  secondaryImage:
    "https://images.unsplash.com/photo-1456513080510-7bf3a84b82f8?auto=format&fit=crop&w=700&q=80",
  focusAreas: ["Structured Curriculum", "Applied Practice", "Verified Outcomes"],
  lightingAccent: "rgba(110, 209, 144, 0.14)",
};

const CATEGORY_MAP: Record<string, CategoryEditorialMeta> = {
  "ai-automation": {
    slug: "ai-automation",
    eyebrow: "Explore the discipline",
    headlineLines: ["Build with AI.", "Work smarter.", "Create what's next."],
    accentWord: "next.",
    description:
      "Explore artificial intelligence, intelligent automation, and practical tools transforming the way modern teams and businesses operate.",
    ctaLabel: "Explore AI Courses",
    image:
      "https://images.unsplash.com/photo-1677442136019-21780ecad995?auto=format&fit=crop&w=1400&q=82",
    secondaryImage:
      "https://images.unsplash.com/photo-1555949963-aa79dcee981c?auto=format&fit=crop&w=700&q=80",
    focusAreas: ["Applied LLMs", "Workflow Automation", "Intelligent Systems"],
    lightingAccent: "rgba(110, 209, 144, 0.16)",
  },
  "business-analysis": {
    slug: "business-analysis",
    eyebrow: "Explore the discipline",
    headlineLines: ["Turn complexity", "into strategic", "clarity."],
    accentWord: "clarity.",
    description:
      "Develop structured analytical thinking, stakeholder discovery, and data-backed decision-making for modern business environments.",
    ctaLabel: "Explore Business Analysis",
    image:
      "https://images.unsplash.com/photo-1460925895917-afdab827c52f?auto=format&fit=crop&w=1400&q=82",
    secondaryImage:
      "https://images.unsplash.com/photo-1551288049-bebda4e38f71?auto=format&fit=crop&w=700&q=80",
    focusAreas: ["Requirements Framing", "Process Modelling", "Decision Analytics"],
    lightingAccent: "rgba(217, 227, 138, 0.13)",
  },
  "cloud-computing": {
    slug: "cloud-computing",
    eyebrow: "Explore the discipline",
    headlineLines: ["Architect resilient", "systems built for", "global scale."],
    accentWord: "scale.",
    description:
      "Master modern cloud architecture, security fundamentals, and distributed infrastructure powering enterprise-grade applications.",
    ctaLabel: "Explore Cloud Courses",
    image:
      "https://images.unsplash.com/photo-1558494949-ef010cbdcc31?auto=format&fit=crop&w=1400&q=82",
    secondaryImage:
      "https://images.unsplash.com/photo-1544197150-b99a580bb7a8?auto=format&fit=crop&w=700&q=80",
    focusAreas: ["Cloud Architecture", "Infrastructure Security", "Scalable Operations"],
    lightingAccent: "rgba(72, 149, 175, 0.18)",
  },
  "web-development": {
    slug: "web-development",
    eyebrow: "Explore the discipline",
    headlineLines: ["Engineer modern", "web products with", "craft."],
    accentWord: "craft.",
    description:
      "Learn full-stack architecture, responsive interfaces, and production engineering practices to ship reliable software on the web.",
    ctaLabel: "Explore Web Courses",
    image:
      "https://images.unsplash.com/photo-1498050108023-c5249f4df085?auto=format&fit=crop&w=1400&q=82",
    secondaryImage:
      "https://images.unsplash.com/photo-1517694712202-14dd9538aa97?auto=format&fit=crop&w=700&q=80",
    focusAreas: ["Frontend Systems", "Backend APIs", "Production Deployment"],
    lightingAccent: "rgba(110, 209, 144, 0.15)",
  },
  "digital-marketing": {
    slug: "digital-marketing",
    eyebrow: "Explore the discipline",
    headlineLines: ["Plan measurable", "campaigns that", "compound."],
    accentWord: "compound.",
    description:
      "Combine creative strategy, paid acquisition, search visibility, and performance analytics to drive sustainable audience growth.",
    ctaLabel: "Explore Marketing Courses",
    image:
      "https://images.unsplash.com/photo-1552664730-d307ca884978?auto=format&fit=crop&w=1400&q=82",
    secondaryImage:
      "https://images.unsplash.com/photo-1533750349088-cd871a92f312?auto=format&fit=crop&w=700&q=80",
    focusAreas: ["Performance Media", "Search & Content", "Conversion Analytics"],
    lightingAccent: "rgba(217, 227, 138, 0.14)",
  },
  sap: {
    slug: "sap",
    eyebrow: "Explore the discipline",
    headlineLines: ["Master enterprise", "systems that run", "global operations."],
    accentWord: "operations.",
    description:
      "Build role-relevant capability across core SAP modules, enterprise workflows, and business process integration.",
    ctaLabel: "Explore SAP Courses",
    image:
      "https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?auto=format&fit=crop&w=1400&q=82",
    secondaryImage:
      "https://images.unsplash.com/photo-1454165804606-c3d57bc86b40?auto=format&fit=crop&w=700&q=80",
    focusAreas: ["Enterprise Modules", "Process Integration", "Operational Reporting"],
    lightingAccent: "rgba(72, 149, 175, 0.16)",
  },
  devops: {
    slug: "devops",
    eyebrow: "Explore the discipline",
    headlineLines: ["Automate delivery.", "Ship with", "reliability."],
    accentWord: "reliability.",
    description:
      "Connect software engineering and operations through CI/CD pipelines, container orchestration, and observable cloud infrastructure.",
    ctaLabel: "Explore DevOps Courses",
    image:
      "https://images.unsplash.com/photo-1518770660439-4636190af475?auto=format&fit=crop&w=1400&q=82",
    secondaryImage:
      "https://images.unsplash.com/photo-1629654297299-c8506221ca97?auto=format&fit=crop&w=700&q=80",
    focusAreas: ["CI/CD Pipelines", "Containers & IaC", "System Observability"],
    lightingAccent: "rgba(110, 209, 144, 0.14)",
  },
  "ui-ux-design": {
    slug: "ui-ux-design",
    eyebrow: "Explore the discipline",
    headlineLines: ["Design digital", "products people", "love to use."],
    accentWord: "love",
    description:
      "Ground interface craft in user research, clear information architecture, and scalable design systems built for real product teams.",
    ctaLabel: "Explore Design Courses",
    image:
      "https://images.unsplash.com/photo-1586717791821-3f44a563fa4c?auto=format&fit=crop&w=1400&q=82",
    secondaryImage:
      "https://images.unsplash.com/photo-1561070791-2526d30994b5?auto=format&fit=crop&w=700&q=80",
    focusAreas: ["User Research", "Interface Systems", "Interactive Prototyping"],
    lightingAccent: "rgba(217, 227, 138, 0.14)",
  },
  "3d-animation": {
    slug: "3d-animation",
    eyebrow: "Explore the discipline",
    headlineLines: ["Bring visual", "stories to life", "in motion."],
    accentWord: "motion.",
    description:
      "Develop practical 3D modelling, lighting, rigging, and visual storytelling skills aligned with contemporary digital production.",
    ctaLabel: "Explore 3D Courses",
    image:
      "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?auto=format&fit=crop&w=1400&q=82",
    secondaryImage:
      "https://images.unsplash.com/photo-1626785774573-4b799315345d?auto=format&fit=crop&w=700&q=80",
    focusAreas: ["3D Modelling", "Lighting & Shaders", "Production Animation"],
    lightingAccent: "rgba(110, 209, 144, 0.15)",
  },
  languages: {
    slug: "languages",
    eyebrow: "Explore the discipline",
    headlineLines: ["Communicate with", "confidence across", "borders."],
    accentWord: "borders.",
    description:
      "Build practical spoken and professional fluency in French, Spanish, German, or English through structured, real-world practice.",
    ctaLabel: "Explore Language Courses",
    image:
      "https://images.unsplash.com/photo-1523240795612-9a054b0db644?auto=format&fit=crop&w=1400&q=82",
    secondaryImage:
      "https://images.unsplash.com/photo-1456513080510-7bf3a84b82f8?auto=format&fit=crop&w=700&q=80",
    focusAreas: ["Spoken Fluency", "Business Communication", "Cultural Context"],
    lightingAccent: "rgba(217, 227, 138, 0.12)",
  },
};

export function getCategoryEditorial(slug?: string, name?: string): CategoryEditorialMeta {
  const key = (slug || "").toLowerCase().trim();
  if (key && CATEGORY_MAP[key]) return CATEGORY_MAP[key];

  const normalized = `${key} ${(name || "").toLowerCase()}`;
  if (normalized.includes("ai") || normalized.includes("automation")) return CATEGORY_MAP["ai-automation"];
  if (normalized.includes("business")) return CATEGORY_MAP["business-analysis"];
  if (normalized.includes("cloud")) return CATEGORY_MAP["cloud-computing"];
  if (normalized.includes("web") || normalized.includes("full-stack")) return CATEGORY_MAP["web-development"];
  if (normalized.includes("marketing")) return CATEGORY_MAP["digital-marketing"];
  if (normalized.includes("sap")) return CATEGORY_MAP["sap"];
  if (normalized.includes("devops")) return CATEGORY_MAP["devops"];
  if (normalized.includes("ui") || normalized.includes("ux") || normalized.includes("design"))
    return CATEGORY_MAP["ui-ux-design"];
  if (normalized.includes("3d") || normalized.includes("animation")) return CATEGORY_MAP["3d-animation"];
  if (normalized.includes("language")) return CATEGORY_MAP["languages"];

  if (name) {
    return {
      ...DEFAULT_EDITORIAL,
      slug: key || "discipline",
      headlineLines: [`Master ${name}`, "through structured", "practice."],
      accentWord: "practice.",
      ctaLabel: `Explore ${name}`,
    };
  }
  return DEFAULT_EDITORIAL;
}
