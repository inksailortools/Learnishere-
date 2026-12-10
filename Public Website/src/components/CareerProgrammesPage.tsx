import { useEffect, useMemo, useRef, useState } from "react";
import type { CommerceCourse } from "../lib/commerce";
import {
  DEFAULT_PROGRAMME_FILTERS,
  getNumericPrice,
  isProgrammeCourse,
  readProgrammeFiltersFromUrl,
  writeProgrammeFiltersToUrl,
  type ProgrammeFilters,
} from "../lib/programmes";
import {
  ProgrammeCatalogue,
  ProgrammePathwaySelector,
  ProgrammesHero,
  ProgrammeTrustStrip,
} from "./programmes/ProgrammeDiscovery";
import {
  ProgrammeCompareTray,
  ProgrammeComparison,
} from "./programmes/ProgrammeComparison";
import {
  CareerPathways,
  LearningJourney,
  ProgrammeFAQ,
  ProgrammeFinder,
  ProgrammeGuidanceCTA,
  QualificationTransparency,
  WhyLearnIsphere,
} from "./programmes/ProgrammeFinderAndInfo";

type Navigate = (to: string) => void;

export function CareerProgrammesPage({
  courses,
  loading,
  navigate,
}: {
  courses: CommerceCourse[];
  loading: boolean;
  navigate: Navigate;
}) {
  const [filters, setFilters] = useState<ProgrammeFilters>(
    readProgrammeFiltersFromUrl,
  );
  const [comparedSlugs, setComparedSlugs] = useState<string[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);
  const schemaRef = useRef<HTMLScriptElement | null>(null);

  const programmes = useMemo(
    () => courses.filter(isProgrammeCourse),
    [courses],
  );

  const disciplinesCount = useMemo(
    () => new Set(programmes.map((c) => c.category).filter(Boolean)).size,
    [programmes],
  );

  const comparedProgrammes = useMemo(
    () =>
      comparedSlugs
        .map((slug) => programmes.find((p) => p.slug === slug))
        .filter((p): p is CommerceCourse => Boolean(p)),
    [comparedSlugs, programmes],
  );

  const updateFilters = (next: ProgrammeFilters) => {
    setFilters(next);
    writeProgrammeFiltersToUrl(next);
  };

  const resetFilters = () => {
    setFilters(DEFAULT_PROGRAMME_FILTERS);
    writeProgrammeFiltersToUrl(DEFAULT_PROGRAMME_FILTERS);
  };

  const toggleCompare = (course: CommerceCourse) => {
    setComparedSlugs((prev) => {
      if (prev.includes(course.slug)) {
        return prev.filter((s) => s !== course.slug);
      }
      if (prev.length >= 3) return prev;
      return [...prev, course.slug];
    });
  };

  // Sync URL back/forward navigation on popstate
  useEffect(() => {
    const onPop = () => setFilters(readProgrammeFiltersFromUrl());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // Dedicated SEO, canonical URL, Open Graph, BreadcrumbList & ItemList/Course JSON-LD
  useEffect(() => {
    const prevTitle = document.title;
    const title = "Career Accelerator Programmes | LearnIsphere";
    const description =
      "Explore LearnIsphere's professional learning programmes, compare available pathways and discover structured learning designed around practical capability and meaningful development.";
    const canonicalUrl = `${window.location.origin}/programmes`;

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

    const itemListElements = programmes.map((p, index) => {
      const numericPrice = getNumericPrice(p);
      return {
        "@type": "ListItem",
        position: index + 1,
        url: `${window.location.origin}/course/${p.slug}`,
        item: {
          "@type": "Course",
          name: p.title,
          description: p.overview || p.description,
          provider: {
            "@type": "Organization",
            name: "LearnIsphere",
            sameAs: window.location.origin,
          },
          ...(numericPrice !== null
            ? {
                offers: {
                  "@type": "Offer",
                  price: numericPrice,
                  priceCurrency: p.currency || "INR",
                  availability: p.purchasable
                    ? "https://schema.org/InStock"
                    : "https://schema.org/OutOfStock",
                },
              }
            : {}),
        },
      };
    });

    const jsonLd = {
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "BreadcrumbList",
          itemListElement: [
            {
              "@type": "ListItem",
              position: 1,
              name: "Home",
              item: window.location.origin,
            },
            {
              "@type": "ListItem",
              position: 2,
              name: "Programmes",
              item: canonicalUrl,
            },
          ],
        },
        ...(itemListElements.length > 0
          ? [
              {
                "@type": "ItemList",
                name: "Career Accelerator Programmes",
                numberOfItems: itemListElements.length,
                itemListElement: itemListElements,
              },
            ]
          : []),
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
  }, [programmes]);

  return (
    <main className="pr-page">
      <ProgrammesHero totalCount={programmes.length} />

      <ProgrammeTrustStrip
        totalCount={programmes.length}
        disciplinesCount={disciplinesCount}
      />

      <ProgrammePathwaySelector
        programmes={programmes}
        activeType={filters.type}
        onSelectType={(type) => updateFilters({ ...filters, type })}
      />

      <ProgrammeCatalogue
        programmes={programmes}
        loading={loading}
        filters={filters}
        onChangeFilters={updateFilters}
        onResetFilters={resetFilters}
        comparedSlugs={comparedSlugs}
        onToggleCompare={toggleCompare}
        navigate={navigate}
      />

      <ProgrammeFinder
        programmes={programmes}
        onApplyDisciplineFilter={(discipline) =>
          updateFilters({ ...DEFAULT_PROGRAMME_FILTERS, discipline })
        }
        navigate={navigate}
      />

      <CareerPathways
        programmes={programmes}
        onSelectDiscipline={(discipline) =>
          updateFilters({ ...DEFAULT_PROGRAMME_FILTERS, discipline })
        }
      />

      <LearningJourney />

      <QualificationTransparency navigate={navigate} />

      <WhyLearnIsphere />

      <ProgrammeFAQ navigate={navigate} />

      <ProgrammeGuidanceCTA navigate={navigate} />

      <ProgrammeCompareTray
        selected={comparedProgrammes}
        onRemove={(slug) =>
          setComparedSlugs((prev) => prev.filter((s) => s !== slug))
        }
        onClear={() => setComparedSlugs([])}
        onOpenCompare={() => setCompareOpen(true)}
      />

      <ProgrammeComparison
        open={compareOpen}
        programmes={comparedProgrammes}
        onClose={() => setCompareOpen(false)}
        onRemove={(slug) =>
          setComparedSlugs((prev) => {
            const next = prev.filter((s) => s !== slug);
            if (next.length < 2) setCompareOpen(false);
            return next;
          })
        }
        navigate={navigate}
      />
    </main>
  );
}
