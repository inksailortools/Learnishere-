import { useEffect, useMemo, useRef, useState } from "react";
import { motion, useReducedMotion, type Variants } from "motion/react";
import { commerceApi, type PublicBlogBlock, type PublicBlogPost } from "../lib/commerce";
import { Icon } from "./SiteIcon";

type Navigate = (to: string) => void;

const JOURNAL_EASE = [0.22, 1, 0.36, 1] as const;

function formatJournalDate(iso?: string | null) {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  } catch {
    return "";
  }
}

export function ResourcesListingPage({ navigate }: { navigate: Navigate }) {
  const reduce = useReducedMotion();
  const [posts, setPosts] = useState<PublicBlogPost[]>([]);
  const [featured, setFeatured] = useState<PublicBlogPost | null>(null);
  const [categories, setCategories] = useState<
    { id: number; name: string; slug: string; article_count: number }[]
  >([]);
  const [selectedCategory, setSelectedCategory] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    document.title = "The LearnIsphere Journal | Resources & Editorial Guides";
    void commerceApi
      .listBlogCategories()
      .then((res) => setCategories(res.results || []))
      .catch(() => setCategories([]));
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    commerceApi
      .listBlogPosts({ q: search.trim(), category: selectedCategory, page })
      .then((res) => {
        if (!active) return;
        setPosts(res.results || []);
        setFeatured(res.featured || null);
        setPages(res.pages || 1);
      })
      .catch(() => {
        if (!active) return;
        setPosts([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [search, selectedCategory, page]);

  useEffect(() => {
    if (!search.trim()) return;
    const t = setTimeout(() => {
      commerceApi.trackBlogEvent({ event_type: "resource_search", search_query: search.trim() });
    }, 600);
    return () => clearTimeout(t);
  }, [search]);

  const showLead = !search.trim() && !selectedCategory && page === 1;
  const leadArticle = useMemo(() => {
    if (!showLead) return null;
    return featured || posts[0] || null;
  }, [showLead, featured, posts]);

  const gridArticles = useMemo(() => {
    if (!leadArticle) return posts;
    return posts.filter((p) => p.id !== leadArticle.id);
  }, [posts, leadArticle]);

  const scrollToArticles = () => {
    const el = document.getElementById("journal-articles");
    if (!el) return;
    const top = el.getBoundingClientRect().top + window.scrollY - 88;
    window.scrollTo({ top, behavior: "smooth" });
  };

  const container: Variants = {
    hidden: {},
    show: {
      transition: {
        staggerChildren: reduce ? 0 : 0.08,
        delayChildren: reduce ? 0 : 0.08,
      },
    },
  };
  const item: Variants = {
    hidden: reduce ? { opacity: 1 } : { opacity: 0, y: 16 },
    show: { opacity: 1, y: 0, transition: { duration: reduce ? 0 : 0.65, ease: JOURNAL_EASE } },
  };

  return (
    <main className="inner-page">
      {/* Editorial Publication Hero */}
      <section className="ed-hero ed-hero--journal" aria-labelledby="journal-hero-title">
        <div className="ed-hero__bg" aria-hidden="true" />
        <motion.div
          className="ed-hero__inner"
          variants={container}
          initial="hidden"
          animate="show"
        >
          <motion.div variants={item} className="ed-masthead">
            <span className="ed-masthead__label">
              <span className="ed-masthead__dot" aria-hidden="true" />
              The LearnIsphere Journal
            </span>
            <span className="ed-masthead__rule" aria-hidden="true" />
            <span className="ed-masthead__meta">
              {categories.length > 0 ? (
                <>
                  <strong>{String(categories.length).padStart(2, "0")}</strong> editorial topics
                </>
              ) : (
                "Guides & Perspectives"
              )}
            </span>
          </motion.div>

          <div className="journal-hero-split">
            <div>
              <motion.p variants={item} className="ed-eyebrow">
                The LearnIsphere Journal
              </motion.p>
              <motion.h1 variants={item} id="journal-hero-title" className="ed-title">
                <span className="ed-title__line">Ideas, insights,</span>
                <span className="ed-title__line">and perspectives for</span>
                <span className="ed-title__line">
                  what comes <em className="ed-accent">next.</em>
                </span>
              </motion.h1>
            </div>
            <motion.div variants={item} className="journal-hero-aside">
              <p className="ed-lede" style={{ marginTop: 0 }}>
                Explore practical guides, industry insights, learning resources, and
                perspectives to help you navigate an evolving professional world.
              </p>
              <div className="ed-actions" style={{ marginTop: 24 }}>
                <button
                  type="button"
                  className="ed-btn-primary"
                  onClick={scrollToArticles}
                >
                  <span>Explore All Resources</span>
                  <span className="ed-btn-primary__icon" aria-hidden="true">
                    <Icon name="arrow" size={16} />
                  </span>
                </button>
              </div>
            </motion.div>
          </div>
        </motion.div>
      </section>

      {/* Filter Strip + Editorial Grid */}
      <section id="journal-articles" className="journal-body">
        <div className="ed-hero__inner">
          {/* Category Pills & Search */}
          <div className="journal-toolbar">
            <div className="journal-cats" role="tablist" aria-label="Filter articles by category">
              <button
                type="button"
                role="tab"
                aria-selected={!selectedCategory}
                onClick={() => {
                  setSelectedCategory("");
                  setPage(1);
                }}
                className={`prog-filter-tab ${!selectedCategory ? "is-active" : ""}`}
              >
                All Resources
              </button>
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  role="tab"
                  aria-selected={selectedCategory === cat.slug}
                  onClick={() => {
                    setSelectedCategory(cat.slug);
                    setPage(1);
                    commerceApi.trackBlogEvent({
                      event_type: "category_click",
                      category_slug: cat.slug,
                    });
                  }}
                  className={`prog-filter-tab ${
                    selectedCategory === cat.slug ? "is-active" : ""
                  }`}
                >
                  {cat.name}
                  {cat.article_count > 0 ? ` (${cat.article_count})` : ""}
                </button>
              ))}
            </div>

            <label className="journal-search">
              <Icon name="search" size={15} />
              <input
                type="search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search articles & guides…"
                aria-label="Search articles and guides"
              />
            </label>
          </div>

          {/* Lead Featured Story */}
          {!loading && leadArticle && (
            <article
              className="journal-lead"
              onClick={() => navigate(`/resources/${leadArticle.slug}`)}
            >
              <div className="journal-lead__media">
                {leadArticle.cover_image_url ? (
                  <img
                    src={leadArticle.cover_image_url}
                    alt={leadArticle.title}
                    loading="eager"
                  />
                ) : (
                  <div className="journal-placeholder journal-placeholder--lead">
                    <span>{leadArticle.category?.name || "Featured Editorial"}</span>
                  </div>
                )}
              </div>
              <div className="journal-lead__body">
                <div className="journal-meta">
                  <span className="journal-meta__cat">
                    {leadArticle.category?.name || "Featured Guide"}
                  </span>
                  {leadArticle.reading_time_minutes > 0 && (
                    <span>{leadArticle.reading_time_minutes} min read</span>
                  )}
                  {leadArticle.published_at && (
                    <span>{formatJournalDate(leadArticle.published_at)}</span>
                  )}
                </div>
                <h2>{leadArticle.title}</h2>
                <p>{leadArticle.excerpt}</p>
                <div className="journal-lead__foot">
                  <span className="journal-author">
                    By {leadArticle.author?.name || "LearnIsphere Editorial"}
                  </span>
                  <button
                    type="button"
                    className="ed-link-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      navigate(`/resources/${leadArticle.slug}`);
                    }}
                  >
                    Read Article <Icon name="arrow" size={14} />
                  </button>
                </div>
              </div>
            </article>
          )}

          {/* Supporting Editorial Grid */}
          {loading ? (
            <div className="prog-empty">Loading published articles…</div>
          ) : !leadArticle && gridArticles.length === 0 ? (
            <div className="prog-empty">
              <h3>No articles matched your criteria</h3>
              <p>
                Try clearing your search filter or explore our published courses and
                learning paths.
              </p>
              <div className="prog-empty__actions">
                {(search || selectedCategory) && (
                  <button
                    type="button"
                    className="ed-btn-secondary"
                    onClick={() => {
                      setSearch("");
                      setSelectedCategory("");
                      setPage(1);
                    }}
                  >
                    <span>Reset filters</span>
                  </button>
                )}
                <button
                  type="button"
                  className="ed-btn-primary"
                  onClick={() => navigate("/courses")}
                >
                  <span>Explore Courses</span>
                  <span className="ed-btn-primary__icon" aria-hidden="true">
                    <Icon name="arrow" size={16} />
                  </span>
                </button>
              </div>
            </div>
          ) : (
            gridArticles.length > 0 && (
              <div className="journal-grid">
                {gridArticles.map((post, idx) => (
                  <article
                    key={post.id}
                    className={`journal-card ${idx === 0 && !leadArticle ? "journal-card--wide" : ""}`}
                    onClick={() => navigate(`/resources/${post.slug}`)}
                  >
                    <div className="journal-card__media">
                      {post.cover_image_url ? (
                        <img src={post.cover_image_url} alt={post.title} loading="lazy" />
                      ) : (
                        <div className="journal-placeholder">
                          <span>{post.category?.name || "Guide"}</span>
                        </div>
                      )}
                    </div>
                    <div className="journal-card__body">
                      <div className="journal-meta">
                        <span className="journal-meta__cat">
                          {post.category?.name || "Editorial"}
                        </span>
                        {post.reading_time_minutes > 0 && (
                          <span>{post.reading_time_minutes} min read</span>
                        )}
                        {post.published_at && (
                          <span>{formatJournalDate(post.published_at)}</span>
                        )}
                      </div>
                      <h3>{post.title}</h3>
                      <p>{post.excerpt}</p>
                      <div className="journal-card__foot">
                        <button
                          type="button"
                          className="ed-link-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            navigate(`/resources/${post.slug}`);
                          }}
                        >
                          Read Article <Icon name="arrow" size={14} />
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )
          )}

          {/* Pagination */}
          {pages > 1 && (
            <div className="journal-pagination">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="prog-filter-tab"
              >
                Previous
              </button>
              <span className="journal-pagination__label">
                Page {page} of {pages}
              </span>
              <button
                type="button"
                disabled={page >= pages}
                onClick={() => setPage((p) => Math.min(pages, p + 1))}
                className="prog-filter-tab"
              >
                Next
              </button>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}

function renderRichBlock(block: PublicBlogBlock) {
  if (block.type === "heading") {
    const level = Math.min(4, Math.max(1, block.level || 2));
    const cls =
      level === 1
        ? "text-3xl font-bold mt-8 mb-4"
        : level === 2
        ? "text-2xl font-bold mt-7 mb-3"
        : level === 3
        ? "text-xl font-semibold mt-6 mb-2.5"
        : "text-lg font-semibold mt-5 mb-2";
    return (
      <h2 key={block.id} id={block.id} className={cls}>
        {block.text}
      </h2>
    );
  }
  if (block.type === "paragraph") {
    return (
      <p
        key={block.id}
        className={`text-base leading-relaxed text-white/80 mb-4 ${block.bold ? "font-bold" : ""} ${
          block.italic ? "italic" : ""
        } ${block.underline ? "underline" : ""}`}
      >
        {block.text}{" "}
        {block.link_url && (
          <a href={block.link_url} target="_blank" rel="noreferrer" className="text-[#9fa2ff] underline">
            {block.link_label || block.link_url}
          </a>
        )}
      </p>
    );
  }
  if (block.type === "list") {
    const Tag = block.style === "ordered" ? "ol" : "ul";
    return (
      <Tag
        key={block.id}
        className={`mb-5 pl-6 space-y-1.5 text-white/80 ${block.style === "ordered" ? "list-decimal" : "list-disc"}`}
      >
        {(block.items || []).map((item, idx) => (
          <li key={idx}>{item}</li>
        ))}
      </Tag>
    );
  }
  if (block.type === "quote") {
    return (
      <blockquote key={block.id} className="my-6 border-l-2 border-[#7D80DC] pl-5 italic text-white/85">
        <p className="text-lg leading-relaxed">“{block.text}”</p>
        {block.citation && <footer className="mt-1 text-xs not-italic text-white/55">— {block.citation}</footer>}
      </blockquote>
    );
  }
  if (block.type === "image" && block.url) {
    return (
      <figure key={block.id} className="my-6">
        <img src={block.url} alt={block.alt || ""} className="w-full rounded-2xl border border-white/10" loading="lazy" />
        {block.caption && <figcaption className="mt-2 text-center text-xs text-white/50">{block.caption}</figcaption>}
      </figure>
    );
  }
  if (block.type === "table") {
    return (
      <div key={block.id} className="my-6 overflow-x-auto rounded-xl border border-white/10">
        <table className="w-full text-left text-xs">
          {block.headers && block.headers.length > 0 && (
            <thead className="bg-white/5 text-white/80">
              <tr>
                {block.headers.map((h, i) => (
                  <th key={i} className="px-4 py-2.5 font-semibold">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
          )}
          <tbody className="divide-y divide-white/10">
            {(block.rows || []).map((row, ri) => (
              <tr key={ri}>
                {row.map((cell, ci) => (
                  <td key={ci} className="px-4 py-2.5 text-white/75">
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  if (block.type === "code") {
    return (
      <pre key={block.id} className="my-5 overflow-x-auto rounded-xl border border-white/10 bg-[#0d1117] p-4 text-xs text-emerald-300">
        <code>{block.code}</code>
      </pre>
    );
  }
  if (block.type === "callout") {
    return (
      <div key={block.id} className="my-6 rounded-2xl border border-[#7D80DC]/35 bg-[#7D80DC]/10 p-4">
        {block.title && <p className="text-xs font-bold uppercase tracking-wider text-[#b7b9ff] mb-1">{block.title}</p>}
        <p className="text-sm text-white/85">{block.text}</p>
      </div>
    );
  }
  if (block.type === "divider") {
    return <hr key={block.id} className="my-8 border-white/10" />;
  }
  return null;
}

export function ResourceArticleDetailPage({
  slug,
  navigate,
}: {
  slug: string;
  navigate: Navigate;
}) {
  const [article, setArticle] = useState<PublicBlogPost | null>(null);
  const [related, setRelated] = useState<PublicBlogPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const startTime = useRef<number>(Date.now());

  const isPreview = useMemo(() => new URLSearchParams(window.location.search).get("preview") === "1", []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    startTime.current = Date.now();
    commerceApi
      .getBlogPost(slug, isPreview)
      .then((res) => {
        if (!active) return;
        setArticle(res.article);
        setRelated(res.related || []);
        if (!isPreview) {
          commerceApi.trackBlogEvent({ event_type: "article_view", slug });
        }
      })
      .catch((e) => {
        if (!active) return;
        setError(e instanceof Error ? e.message : "Article not found.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      if (!isPreview) {
        const secs = Math.round((Date.now() - startTime.current) / 1000);
        if (secs > 2) {
          commerceApi.trackBlogEvent({ event_type: "article_engagement", slug, engagement_seconds: secs });
        }
      }
    };
  }, [slug, isPreview]);

  useEffect(() => {
    if (!article) return;
    document.title = article.seo_title || `${article.title} — LearnIsphere`;
    const metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc && (article.seo_description || article.excerpt)) {
      metaDesc.setAttribute("content", article.seo_description || article.excerpt);
    }
  }, [article]);

  const toc = useMemo(
    () => (article?.content_json || []).filter((b) => b.type === "heading" && b.text),
    [article]
  );

  if (loading) {
    return (
      <main className="inner-page">
        <div className="section text-center text-sm text-white/55">Loading article…</div>
      </main>
    );
  }

  if (error || !article) {
    return (
      <main className="inner-page">
        <div className="section text-center space-y-4">
          <h1 className="text-2xl font-bold">Article not available</h1>
          <p className="text-sm text-white/60">{error}</p>
          <button className="button" onClick={() => navigate("/resources")}>
            Back to Resources
          </button>
        </div>
      </main>
    );
  }

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: article.title,
    description: article.excerpt,
    datePublished: article.published_at || undefined,
    author: { "@type": "Person", name: article.author?.name || "LearnIsphere Editorial" },
    image: article.cover_image_url || undefined,
  };

  return (
    <main className="inner-page">
      <script type="application/ld+json">{JSON.stringify(jsonLd)}</script>
      <article className="section max-w-4xl mx-auto" style={{ paddingTop: 120 }}>
        {/* Breadcrumbs */}
        <nav className="flex items-center gap-2 text-xs text-white/50 mb-6">
          <button type="button" onClick={() => navigate("/")} className="hover:text-white">
            Home
          </button>
          <span>/</span>
          <button type="button" onClick={() => navigate("/resources")} className="hover:text-white">
            Resources
          </button>
          <span>/</span>
          <span className="text-white/80 truncate">{article.title}</span>
        </nav>

        {isPreview && (
          <div className="mb-6 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs font-semibold text-amber-200">
            Editorial Preview Mode — This view is only visible to authorized CMS staff.
          </div>
        )}

        <div className="mb-4 flex flex-wrap items-center gap-3">
          {article.category && (
            <span className="rounded-full border border-[#7D80DC]/40 bg-[#7D80DC]/15 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#b7b9ff]">
              {article.category.name}
            </span>
          )}
          <span className="text-xs text-white/55">{article.reading_time_minutes} min read</span>
          {article.published_at && (
            <span className="text-xs text-white/55">{new Date(article.published_at).toLocaleDateString()}</span>
          )}
        </div>

        <h1 className="text-3xl sm:text-5xl font-bold tracking-tight leading-tight mb-4">{article.title}</h1>
        <p className="text-lg text-white/70 leading-relaxed mb-6">{article.excerpt}</p>

        {/* Author + Share */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-y border-white/10 py-4 mb-8">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-full bg-[#7D80DC]/30 flex items-center justify-center text-xs font-bold">
              {(article.author?.name || "L").slice(0, 2).toUpperCase()}
            </div>
            <div>
              <p className="text-xs font-bold">{article.author?.name || "LearnIsphere Editorial"}</p>
              {article.author?.bio && <p className="text-[11px] text-white/50">{article.author.bio}</p>}
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard.writeText(window.location.href);
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            }}
            className="rounded-full border border-white/15 px-3.5 py-1.5 text-xs font-semibold hover:border-white/35"
          >
            {copied ? "Link Copied ✓" : "Share Article"}
          </button>
        </div>

        {article.cover_image_url && (
          <img
            src={article.cover_image_url}
            alt={article.title}
            className="w-full rounded-3xl border border-white/10 mb-8 max-h-[440px] object-cover"
          />
        )}

        {/* Table of Contents */}
        {toc.length > 1 && (
          <div className="mb-8 rounded-2xl border border-white/10 bg-white/[0.02] p-5">
            <p className="text-xs font-bold uppercase tracking-wider text-white/55 mb-3">In this guide</p>
            <ul className="space-y-1.5 text-sm text-white/80">
              {toc.map((item) => (
                <li key={item.id}>
                  <a href={`#${item.id}`} className="hover:text-[#9fa2ff]">
                    • {item.text}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Structured Content */}
        <div className="prose-content">
          {(article.content_json || []).map((block) => renderRichBlock(block))}
        </div>

        {/* Tags */}
        {article.tags && article.tags.length > 0 && (
          <div className="mt-10 flex flex-wrap gap-2 border-t border-white/10 pt-6">
            {article.tags.map((t) => (
              <span key={t.id} className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-white/70">
                #{t.name}
              </span>
            ))}
          </div>
        )}

        {/* Related Articles */}
        {related.length > 0 && (
          <section className="mt-14 border-t border-white/10 pt-10">
            <h3 className="text-xl font-bold mb-6">Related Guides</h3>
            <div className="grid gap-4 sm:grid-cols-3">
              {related.map((r) => (
                <article
                  key={r.id}
                  onClick={() => {
                    commerceApi.trackBlogEvent({ event_type: "related_click", slug: r.slug });
                    navigate(`/resources/${r.slug}`);
                  }}
                  className="cursor-pointer rounded-2xl border border-white/10 bg-white/[0.03] p-4 hover:border-[#7D80DC]/60 transition"
                >
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#9fa2ff]">
                    {r.category?.name || "Guide"}
                  </span>
                  <h4 className="text-sm font-bold mt-1.5 mb-2">{r.title}</h4>
                  <p className="text-xs text-white/55 line-clamp-2">{r.excerpt}</p>
                </article>
              ))}
            </div>
          </section>
        )}
      </article>
    </main>
  );
}
