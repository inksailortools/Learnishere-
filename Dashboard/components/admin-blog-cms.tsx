"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Archive,
  ArrowDown,
  ArrowUp,
  BarChart3,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  Code,
  Eye,
  FileText,
  FolderOpen,
  Heading,
  History,
  Image as ImageIcon,
  Layout,
  List,
  MessageSquare,
  Minus,
  PenTool,
  Plus,
  Quote,
  RefreshCw,
  Rocket,
  Save,
  Search,
  Send,
  Table as TableIcon,
  Tag,
  Trash2,
  Upload,
  Video,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  cmsApi,
  type CmsRevision,
  type MediaAsset,
  MediaPickerModal,
  RevisionHistoryList,
  SerpPreview,
} from "./cms-shared";

type RichBlock = {
  id: string;
  type: "heading" | "paragraph" | "list" | "quote" | "image" | "table" | "code" | "divider" | "video" | "callout";
  level?: number;
  text?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  link_url?: string;
  link_label?: string;
  style?: "ordered" | "unordered";
  items?: string[];
  citation?: string;
  url?: string;
  alt?: string;
  caption?: string;
  headers?: string[];
  rows?: string[][];
  language?: string;
  code?: string;
  tone?: "info" | "tip" | "warning";
  title?: string;
};

type BlogCategory = {
  id: number;
  name: string;
  slug: string;
  description: string;
  post_count?: number;
  is_active?: boolean;
};

type BlogPost = {
  id: string;
  title: string;
  slug: string;
  excerpt: string;
  content_json?: RichBlock[];
  cover_image_url: string;
  thumbnail_url: string;
  category: { id: number; name: string; slug: string } | null;
  tags: { id: number; name: string; slug: string }[];
  author: { id: number | null; name: string };
  status: string;
  is_featured: boolean;
  reading_time_minutes: number;
  published_at: string | null;
  scheduled_for: string | null;
  seo_title: string;
  seo_description: string;
  canonical_url: string;
  og_title: string;
  og_description: string;
  og_image_url: string;
  robots_index: boolean;
  robots_follow: boolean;
  reviews?: { id: number; action: string; comment: string; reviewer: string; created_at: string }[];
  updated_at: string;
};

const TABS = [
  { id: "overview", label: "Overview", icon: Layout },
  { id: "articles", label: "All Articles", icon: FileText },
  { id: "editor", label: "Article Editor", icon: PenTool },
  { id: "reviews", label: "Editorial Reviews", icon: MessageSquare },
  { id: "scheduled", label: "Scheduled Content", icon: Calendar },
  { id: "categories", label: "Categories & Tags", icon: Tag },
  { id: "media", label: "Media Library", icon: FolderOpen },
  { id: "analytics", label: "Analytics", icon: BarChart3 },
  { id: "revisions", label: "Revisions", icon: History },
] as const;

type TabId = (typeof TABS)[number]["id"];

export function AdminBlogCmsPage() {
  const [tab, setTab] = useState<TabId>("overview");
  const [toast, setToast] = useState<{ kind: "ok" | "err"; msg: string } | null>(null);

  // Articles list
  const [posts, setPosts] = useState<BlogPost[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [categories, setCategories] = useState<BlogCategory[]>([]);
  const [tags, setTags] = useState<{ id: number; name: string; slug: string; usage_count: number }[]>([]);

  // Editor state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({
    title: "",
    slug: "",
    excerpt: "",
    cover_image_url: "",
    category_id: "",
    tag_names: "",
    is_featured: false,
    seo_title: "",
    seo_description: "",
    canonical_url: "",
    og_image_url: "",
    robots_index: true,
    robots_follow: true,
    status: "draft",
  });
  const [blocks, setBlocks] = useState<RichBlock[]>([
    { id: "blk-init", type: "paragraph", text: "" },
  ]);
  const [reviews, setReviews] = useState<BlogPost["reviews"]>([]);
  const [reviewComment, setReviewComment] = useState("");
  const [scheduleDt, setScheduleDt] = useState("");
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [dirty, setDirty] = useState(false);
  const autosaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [mediaTarget, setMediaTarget] = useState<{ kind: "cover" } | { kind: "block"; blockId: string } | null>(null);

  // Scheduled jobs
  const [scheduledJobs, setScheduledJobs] = useState<any[]>([]);

  // Media Library
  const [mediaList, setMediaList] = useState<MediaAsset[]>([]);
  const [mediaQuery, setMediaQuery] = useState("");
  const [mediaCategory, setMediaCategory] = useState("");

  // Categories/Tags forms
  const [newCatName, setNewCatName] = useState("");
  const [newCatDesc, setNewCatDesc] = useState("");
  const [newTagName, setNewTagName] = useState("");

  // Analytics
  const [analyticsRange, setAnalyticsRange] = useState<"today" | "7d" | "30d" | "90d">("30d");
  const [analyticsOverview, setAnalyticsOverview] = useState<Record<string, any> | null>(null);
  const [analyticsArticles, setAnalyticsArticles] = useState<any[]>([]);
  const [analyticsTimeline, setAnalyticsTimeline] = useState<any[]>([]);

  // Revisions
  const [revisions, setRevisions] = useState<CmsRevision[]>([]);
  const [busyRevId, setBusyRevId] = useState<string | null>(null);

  const notify = (kind: "ok" | "err", msg: string) => {
    setToast({ kind, msg });
    setTimeout(() => setToast(null), 4000);
  };

  const loadPosts = useCallback(async () => {
    const params = new URLSearchParams();
    if (q.trim()) params.set("q", q.trim());
    if (statusFilter) params.set("status", statusFilter);
    const res = await cmsApi<{ results: BlogPost[]; counts: Record<string, number> }>(`admin/blog/?${params.toString()}`);
    setPosts(res.results || []);
    setCounts(res.counts || {});
  }, [q, statusFilter]);

  const loadCategoriesAndTags = useCallback(async () => {
    const [cRes, tRes] = await Promise.all([
      cmsApi<{ results: BlogCategory[] }>("admin/blog/categories/"),
      cmsApi<{ results: { id: number; name: string; slug: string; usage_count: number }[] }>("admin/blog/tags/"),
    ]);
    setCategories(cRes.results || []);
    setTags(tRes.results || []);
  }, []);

  const loadMedia = useCallback(async () => {
    const params = new URLSearchParams();
    if (mediaQuery.trim()) params.set("q", mediaQuery.trim());
    if (mediaCategory) params.set("category", mediaCategory);
    const res = await cmsApi<{ results: MediaAsset[] }>(`admin/media/?${params.toString()}`);
    setMediaList(res.results || []);
  }, [mediaQuery, mediaCategory]);

  const loadScheduled = useCallback(async () => {
    const res = await cmsApi<{ results: any[] }>("admin/cms/scheduled/");
    setScheduledJobs(res.results || []);
  }, []);

  const loadAnalytics = useCallback(async () => {
    const [ov, arts, tl] = await Promise.all([
      cmsApi<Record<string, any>>(`admin/cms/analytics/overview/?range=${analyticsRange}`),
      cmsApi<{ results: any[] }>(`admin/cms/analytics/articles/?range=${analyticsRange}`),
      cmsApi<{ results: any[] }>(`admin/cms/analytics/timeline/?range=${analyticsRange}`),
    ]);
    setAnalyticsOverview(ov);
    setAnalyticsArticles(arts.results || []);
    setAnalyticsTimeline(tl.results || []);
  }, [analyticsRange]);

  const loadRevisions = useCallback(async () => {
    if (editingId) {
      const res = await cmsApi<{ results: CmsRevision[] }>(`admin/blog/${editingId}/revisions/`);
      setRevisions(res.results || []);
    } else {
      const res = await cmsApi<{ results: CmsRevision[] }>("admin/website/revisions/?entity_type=blog_post");
      setRevisions(res.results || []);
    }
  }, [editingId]);

  useEffect(() => {
    void loadPosts().catch((e) => notify("err", e.message));
    void loadCategoriesAndTags().catch(() => {});
  }, [loadPosts, loadCategoriesAndTags]);

  useEffect(() => {
    if (tab === "media") void loadMedia().catch((e) => notify("err", e.message));
    if (tab === "scheduled") void loadScheduled().catch((e) => notify("err", e.message));
    if (tab === "analytics") void loadAnalytics().catch((e) => notify("err", e.message));
    if (tab === "revisions") void loadRevisions().catch((e) => notify("err", e.message));
  }, [tab, loadMedia, loadScheduled, loadAnalytics, loadRevisions]);

  const openEditorForPost = async (postId: string) => {
    try {
      const res = await cmsApi<{ article: BlogPost }>(`admin/blog/${postId}/`);
      const a = res.article;
      setEditingId(a.id);
      setForm({
        title: a.title,
        slug: a.slug,
        excerpt: a.excerpt,
        cover_image_url: a.cover_image_url,
        category_id: a.category ? String(a.category.id) : "",
        tag_names: (a.tags || []).map((t) => t.name).join(", "),
        is_featured: a.is_featured,
        seo_title: a.seo_title,
        seo_description: a.seo_description,
        canonical_url: a.canonical_url,
        og_image_url: a.og_image_url,
        robots_index: a.robots_index,
        robots_follow: a.robots_follow,
        status: a.status,
      });
      setBlocks(a.content_json?.length ? a.content_json : [{ id: "blk-1", type: "paragraph", text: "" }]);
      setReviews(a.reviews || []);
      setDirty(false);
      setSaveState("idle");
      setTab("editor");
    } catch (e) {
      notify("err", e instanceof Error ? e.message : "Failed to load article");
    }
  };

  const resetNewArticle = () => {
    setEditingId(null);
    setForm({
      title: "",
      slug: "",
      excerpt: "",
      cover_image_url: "",
      category_id: categories[0]?.id ? String(categories[0].id) : "",
      tag_names: "",
      is_featured: false,
      seo_title: "",
      seo_description: "",
      canonical_url: "",
      og_image_url: "",
      robots_index: true,
      robots_follow: true,
      status: "draft",
    });
    setBlocks([{ id: "blk-1", type: "heading", level: 2, text: "" }, { id: "blk-2", type: "paragraph", text: "" }]);
    setReviews([]);
    setDirty(false);
    setSaveState("idle");
    setTab("editor");
  };

  const saveArticle = useCallback(async () => {
    if (!form.title.trim()) {
      notify("err", "Article title is required before saving.");
      return null;
    }
    setSaveState("saving");
    try {
      const payload = {
        ...form,
        category_id: form.category_id ? Number(form.category_id) : null,
        tag_names: form.tag_names.split(",").map((s) => s.trim()).filter(Boolean),
        content_json: blocks,
      };
      if (editingId) {
        const res = await cmsApi<{ article: BlogPost }>(`admin/blog/${editingId}/`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        setSaveState("saved");
        setDirty(false);
        setForm((f) => ({ ...f, slug: res.article.slug, status: res.article.status }));
        void loadPosts();
        return res.article.id;
      } else {
        const res = await cmsApi<{ article: BlogPost }>("admin/blog/", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        setEditingId(res.article.id);
        setForm((f) => ({ ...f, slug: res.article.slug, status: res.article.status }));
        setSaveState("saved");
        setDirty(false);
        void loadPosts();
        return res.article.id;
      }
    } catch (e) {
      setSaveState("error");
      notify("err", e instanceof Error ? e.message : "Save failed");
      return null;
    }
  }, [form, blocks, editingId, loadPosts]);

  // Debounced autosave for existing articles
  useEffect(() => {
    if (!dirty || !editingId || tab !== "editor") return;
    if (autosaveTimer.current) clearTimeout(autosaveTimer.current);
    autosaveTimer.current = setTimeout(() => {
      void saveArticle();
    }, 1800);
    return () => {
      if (autosaveTimer.current) clearTimeout(autosaveTimer.current);
    };
  }, [dirty, editingId, tab, saveArticle]);

  const addBlock = (type: RichBlock["type"]) => {
    const id = `blk-${Date.now()}`;
    const base: RichBlock =
      type === "heading"
        ? { id, type: "heading", level: 2, text: "" }
        : type === "list"
        ? { id, type: "list", style: "unordered", items: [""] }
        : type === "quote"
        ? { id, type: "quote", text: "", citation: "" }
        : type === "image"
        ? { id, type: "image", url: "", alt: "", caption: "" }
        : type === "table"
        ? { id, type: "table", headers: ["Column 1", "Column 2"], rows: [["", ""]] }
        : type === "code"
        ? { id, type: "code", language: "typescript", code: "" }
        : type === "video"
        ? { id, type: "video", url: "", caption: "" }
        : type === "callout"
        ? { id, type: "callout", tone: "info", title: "Key Takeaway", text: "" }
        : type === "divider"
        ? { id, type: "divider" }
        : { id, type: "paragraph", text: "" };
    setBlocks((prev) => [...prev, base]);
    setDirty(true);
  };

  const updateBlock = (id: string, patch: Partial<RichBlock>) => {
    setBlocks((prev) => prev.map((b) => (b.id === id ? { ...b, ...patch } : b)));
    setDirty(true);
  };

  const tocHeadings = useMemo(
    () => blocks.filter((b) => b.type === "heading" && b.text?.trim()),
    [blocks]
  );

  const workflowAction = async (
    endpoint: string,
    body: Record<string, unknown> = {},
    successMsg = "Updated."
  ) => {
    let targetId = editingId;
    if (!targetId) {
      targetId = await saveArticle();
      if (!targetId) return;
    } else if (dirty) {
      await saveArticle();
    }
    try {
      const res = await cmsApi<{ article?: BlogPost; detail?: string }>(`admin/blog/${targetId}/${endpoint}/`, {
        method: "POST",
        body: JSON.stringify(body),
      });
      if (res.article) {
        setForm((f) => ({ ...f, status: res.article!.status }));
        if (res.article.reviews) setReviews(res.article.reviews);
      }
      notify("ok", res.detail || successMsg);
      void loadPosts();
    } catch (e) {
      notify("err", e instanceof Error ? e.message : "Action failed");
    }
  };

  return (
    <div className="page-enter space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="text-[10px] font-bold uppercase tracking-widest text-[#2bffff]">
            Editorial CMS & Content Hub
          </span>
          <h1 className="text-2xl font-bold tracking-tight text-white">Blog & Content Management</h1>
          <p className="text-xs text-white/50">
            Author articles, manage editorial approvals, schedule publications, organize media assets, and track real content analytics.
          </p>
        </div>
        <button
          type="button"
          onClick={resetNewArticle}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#2bffff] px-4 py-2 text-xs font-bold text-black hover:opacity-90"
        >
          <Plus size={14} /> New Article
        </button>
      </div>

      {toast && (
        <div
          className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-xs font-semibold ${
            toast.kind === "ok"
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
              : "border-rose-500/30 bg-rose-500/10 text-rose-300"
          }`}
        >
          {toast.kind === "ok" ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
          {toast.msg}
        </div>
      )}

      {/* Sub-tabs */}
      <div className="flex gap-1.5 overflow-x-auto pb-1 scrollbar-none">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                active
                  ? "bg-[#2bffff] text-black shadow-lg shadow-[#2bffff]/20"
                  : "border border-white/10 bg-white/[0.02] text-white/60 hover:text-white"
              }`}
            >
              <Icon size={13} />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* 1. OVERVIEW */}
      {tab === "overview" && (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {[
              ["Total Articles", counts.total ?? posts.length],
              ["Published", counts.published ?? 0],
              ["In Review", counts.in_review ?? 0],
              ["Drafts", counts.draft ?? 0],
              ["Scheduled", counts.scheduled ?? 0],
            ].map(([label, val]) => (
              <div key={String(label)} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                <p className="text-[11px] text-white/45">{label}</p>
                <p className="mt-1 text-2xl font-bold text-white">{val}</p>
              </div>
            ))}
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">Recent Articles</h3>
              <button onClick={() => setTab("articles")} className="text-xs text-[#2bffff] hover:underline">
                View all →
              </button>
            </div>
            <div className="divide-y divide-white/10">
              {posts.slice(0, 6).map((p) => (
                <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div>
                    <p className="text-xs font-bold text-white">{p.title}</p>
                    <p className="text-[11px] text-white/45">
                      {p.category?.name || "Uncategorized"} · {p.reading_time_minutes} min read · {p.author.name}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-[10px] font-bold uppercase text-white/80">
                      {p.status}
                    </span>
                    <button
                      onClick={() => void openEditorForPost(p.id)}
                      className="rounded-xl border border-white/15 px-3 py-1.5 text-xs font-semibold hover:border-[#2bffff]"
                    >
                      Edit
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 2. ALL ARTICLES */}
      {tab === "articles" && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search size={14} className="absolute left-3 top-2.5 text-white/40" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search articles by title, slug, or excerpt..."
                className="w-full rounded-xl border border-white/10 bg-white/[0.03] py-2 pl-9 pr-3 text-xs text-white"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-xl border border-white/10 bg-[#0b1215] px-3 py-2 text-xs text-white"
            >
              <option value="">All Statuses</option>
              <option value="draft">Draft</option>
              <option value="in_review">In Review</option>
              <option value="approved">Approved</option>
              <option value="published">Published</option>
              <option value="scheduled">Scheduled</option>
              <option value="rejected">Rejected</option>
              <option value="archived">Archived</option>
            </select>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/[0.03] divide-y divide-white/10">
            {posts.length === 0 ? (
              <p className="p-8 text-center text-xs text-white/45">No articles match your filter.</p>
            ) : (
              posts.map((p) => (
                <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="text-xs font-bold text-white truncate">{p.title}</p>
                      {p.is_featured && (
                        <span className="rounded-full bg-[#2bffff]/15 px-2 py-0.5 text-[9px] font-bold uppercase text-[#2bffff]">
                          Featured
                        </span>
                      )}
                      <span className="rounded-full bg-white/10 px-2 py-0.5 text-[9px] font-bold uppercase text-white/75">
                        {p.status}
                      </span>
                    </div>
                    <p className="text-[11px] text-white/45 mt-0.5">
                      /resources/{p.slug} · {p.category?.name || "Guide"} · {p.reading_time_minutes} min read
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <a
                      href={`/resources/${p.slug}?preview=1`}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-xl border border-white/10 p-2 text-white/60 hover:text-white"
                      title="Preview"
                    >
                      <Eye size={13} />
                    </a>
                    <button
                      onClick={() => void openEditorForPost(p.id)}
                      className="rounded-xl border border-white/15 px-3 py-1.5 text-xs font-semibold hover:border-[#2bffff]"
                    >
                      Edit
                    </button>
                    <button
                      onClick={async () => {
                        if (!window.confirm(`Delete "${p.title}"?`)) return;
                        await cmsApi(`admin/blog/${p.id}/`, { method: "DELETE" });
                        notify("ok", "Article deleted.");
                        void loadPosts();
                      }}
                      className="rounded-xl border border-rose-500/20 p-1.5 text-rose-400"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* 3. RICH-TEXT ARTICLE EDITOR WORKSPACE */}
      {tab === "editor" && (
        <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
          {/* Main Editor Area */}
          <div className="space-y-4">
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-white/50">
                  {editingId ? "Editing Article" : "New Article Draft"} · Status: {form.status.toUpperCase()}
                </span>
                <div className="flex items-center gap-2 text-[11px]">
                  {saveState === "saving" && <span className="text-amber-300">Autosaving...</span>}
                  {saveState === "saved" && <span className="text-emerald-300">Saved</span>}
                  {saveState === "error" && (
                    <button onClick={() => void saveArticle()} className="text-rose-400 underline">
                      Save failed · Retry
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void saveArticle()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.05] px-3 py-1.5 text-xs font-bold text-white hover:border-[#2bffff]"
                  >
                    <Save size={13} /> Save Draft
                  </button>
                  {editingId && (
                    <a
                      href={`/resources/${form.slug}?preview=1`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 px-3 py-1.5 text-xs font-semibold text-white/80 hover:text-white"
                    >
                      <Eye size={13} /> Preview
                    </a>
                  )}
                </div>
              </div>

              <input
                value={form.title}
                onChange={(e) => {
                  setForm({ ...form, title: e.target.value });
                  setDirty(true);
                }}
                placeholder="Article Title..."
                className="w-full rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-lg font-bold text-white outline-none focus:border-[#2bffff]"
              />

              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  value={form.slug}
                  onChange={(e) => {
                    setForm({ ...form, slug: e.target.value });
                    setDirty(true);
                  }}
                  placeholder="url-slug (auto-generated if blank)"
                  className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white"
                />
                <div className="flex gap-2">
                  <input
                    value={form.cover_image_url}
                    onChange={(e) => {
                      setForm({ ...form, cover_image_url: e.target.value });
                      setDirty(true);
                    }}
                    placeholder="Cover Image URL"
                    className="flex-1 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white"
                  />
                  <button
                    type="button"
                    onClick={() => setMediaTarget({ kind: "cover" })}
                    className="rounded-xl border border-white/15 px-3 py-2 text-xs hover:border-[#2bffff]"
                    title="Choose Cover Image"
                  >
                    <ImageIcon size={14} />
                  </button>
                </div>
              </div>

              <textarea
                rows={2}
                value={form.excerpt}
                onChange={(e) => {
                  setForm({ ...form, excerpt: e.target.value });
                  setDirty(true);
                }}
                placeholder="Concise article excerpt / summary..."
                className="w-full rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white"
              />
            </div>

            {/* Structured Block Rich-Text Editor */}
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                <span className="text-xs font-bold text-white">Structured Content Blocks</span>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ["heading", "Heading", Heading],
                      ["paragraph", "Paragraph", FileText],
                      ["list", "List", List],
                      ["quote", "Quote", Quote],
                      ["image", "Image", ImageIcon],
                      ["table", "Table", TableIcon],
                      ["code", "Code", Code],
                      ["video", "Video", Video],
                      ["callout", "Callout", BookOpen],
                      ["divider", "Divider", Minus],
                    ] as const
                  ).map(([btype, label, Icon]) => (
                    <button
                      key={btype}
                      type="button"
                      onClick={() => addBlock(btype)}
                      className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[11px] font-semibold text-white/80 hover:border-[#2bffff] hover:text-[#2bffff]"
                    >
                      <Icon size={12} /> {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-3">
                {blocks.map((blk, idx) => (
                  <div key={blk.id} className="rounded-xl border border-white/10 bg-black/25 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#2bffff]">
                        {blk.type}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            if (idx === 0) return;
                            const next = [...blocks];
                            [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                            setBlocks(next);
                            setDirty(true);
                          }}
                          className="p-1 text-white/50 hover:text-white"
                        >
                          <ArrowUp size={12} />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (idx === blocks.length - 1) return;
                            const next = [...blocks];
                            [next[idx + 1], next[idx]] = [next[idx], next[idx + 1]];
                            setBlocks(next);
                            setDirty(true);
                          }}
                          className="p-1 text-white/50 hover:text-white"
                        >
                          <ArrowDown size={12} />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setBlocks(blocks.filter((b) => b.id !== blk.id));
                            setDirty(true);
                          }}
                          className="p-1 text-rose-400 hover:bg-rose-500/10 rounded"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>

                    {blk.type === "heading" && (
                      <div className="flex gap-2">
                        <select
                          value={blk.level || 2}
                          onChange={(e) => updateBlock(blk.id, { level: Number(e.target.value) })}
                          className="rounded-lg border border-white/10 bg-[#0b1215] px-2 py-1.5 text-xs text-white"
                        >
                          <option value={1}>H1</option>
                          <option value={2}>H2</option>
                          <option value={3}>H3</option>
                          <option value={4}>H4</option>
                        </select>
                        <input
                          value={blk.text || ""}
                          onChange={(e) => updateBlock(blk.id, { text: e.target.value })}
                          placeholder="Heading text..."
                          className="flex-1 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-sm font-bold text-white"
                        />
                      </div>
                    )}

                    {blk.type === "paragraph" && (
                      <div className="space-y-2">
                        <div className="flex flex-wrap gap-2 text-[11px]">
                          {(["bold", "italic", "underline"] as const).map((fmt) => (
                            <label key={fmt} className="flex items-center gap-1 rounded border border-white/10 px-2 py-0.5 capitalize">
                              <input
                                type="checkbox"
                                checked={Boolean(blk[fmt])}
                                onChange={(e) => updateBlock(blk.id, { [fmt]: e.target.checked })}
                              />
                              {fmt}
                            </label>
                          ))}
                          <input
                            value={blk.link_url || ""}
                            onChange={(e) => updateBlock(blk.id, { link_url: e.target.value })}
                            placeholder="Optional link URL"
                            className="rounded border border-white/10 bg-white/[0.03] px-2 py-0.5 text-[11px] text-white"
                          />
                        </div>
                        <textarea
                          rows={3}
                          value={blk.text || ""}
                          onChange={(e) => updateBlock(blk.id, { text: e.target.value })}
                          placeholder="Write paragraph..."
                          className="w-full rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white"
                        />
                      </div>
                    )}

                    {blk.type === "list" && (
                      <div className="space-y-2">
                        <select
                          value={blk.style || "unordered"}
                          onChange={(e) => updateBlock(blk.id, { style: e.target.value as "ordered" | "unordered" })}
                          className="rounded-lg border border-white/10 bg-[#0b1215] px-2.5 py-1 text-xs text-white"
                        >
                          <option value="unordered">Bulleted List</option>
                          <option value="ordered">Numbered List</option>
                        </select>
                        <textarea
                          rows={3}
                          value={(blk.items || []).join("\n")}
                          onChange={(e) => updateBlock(blk.id, { items: e.target.value.split("\n") })}
                          placeholder="One list item per line..."
                          className="w-full rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white"
                        />
                      </div>
                    )}

                    {blk.type === "quote" && (
                      <div className="space-y-2">
                        <textarea
                          rows={2}
                          value={blk.text || ""}
                          onChange={(e) => updateBlock(blk.id, { text: e.target.value })}
                          placeholder="Quote text..."
                          className="w-full rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white"
                        />
                        <input
                          value={blk.citation || ""}
                          onChange={(e) => updateBlock(blk.id, { citation: e.target.value })}
                          placeholder="Citation / Author (optional)"
                          className="w-full rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs text-white"
                        />
                      </div>
                    )}

                    {blk.type === "image" && (
                      <div className="grid gap-2 sm:grid-cols-2">
                        <div className="flex gap-2 sm:col-span-2">
                          <input
                            value={blk.url || ""}
                            onChange={(e) => updateBlock(blk.id, { url: e.target.value })}
                            placeholder="Image URL"
                            className="flex-1 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs text-white"
                          />
                          <button
                            type="button"
                            onClick={() => setMediaTarget({ kind: "block", blockId: blk.id })}
                            className="rounded-lg border border-white/15 px-3 py-1.5 text-xs hover:border-[#2bffff]"
                          >
                            Media Library
                          </button>
                        </div>
                        <input
                          value={blk.alt || ""}
                          onChange={(e) => updateBlock(blk.id, { alt: e.target.value })}
                          placeholder="Alt text"
                          className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs text-white"
                        />
                        <input
                          value={blk.caption || ""}
                          onChange={(e) => updateBlock(blk.id, { caption: e.target.value })}
                          placeholder="Caption"
                          className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs text-white"
                        />
                      </div>
                    )}

                    {blk.type === "table" && (
                      <div className="space-y-2 text-xs">
                        <input
                          value={(blk.headers || []).join(" | ")}
                          onChange={(e) => updateBlock(blk.id, { headers: e.target.value.split("|").map((s) => s.trim()) })}
                          placeholder="Headers separated by | (e.g. Tool | Purpose)"
                          className="w-full rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs text-white"
                        />
                        <textarea
                          rows={3}
                          value={(blk.rows || []).map((r) => r.join(" | ")).join("\n")}
                          onChange={(e) =>
                            updateBlock(blk.id, {
                              rows: e.target.value.split("\n").map((line) => line.split("|").map((c) => c.trim())),
                            })
                          }
                          placeholder="Rows: one per line, columns separated by |"
                          className="w-full rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white"
                        />
                      </div>
                    )}

                    {blk.type === "code" && (
                      <div className="space-y-2">
                        <input
                          value={blk.language || "typescript"}
                          onChange={(e) => updateBlock(blk.id, { language: e.target.value })}
                          placeholder="Language (e.g. python, typescript)"
                          className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs text-white"
                        />
                        <textarea
                          rows={4}
                          value={blk.code || ""}
                          onChange={(e) => updateBlock(blk.id, { code: e.target.value })}
                          placeholder="Code snippet..."
                          className="w-full rounded-lg border border-white/10 bg-black/50 px-3 py-2 font-mono text-xs text-emerald-300"
                        />
                      </div>
                    )}

                    {blk.type === "video" && (
                      <div className="grid gap-2 sm:grid-cols-2">
                        <input
                          value={blk.url || ""}
                          onChange={(e) => updateBlock(blk.id, { url: e.target.value })}
                          placeholder="Video URL (YouTube, Vimeo, or Mux)"
                          className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs text-white"
                        />
                        <input
                          value={blk.caption || ""}
                          onChange={(e) => updateBlock(blk.id, { caption: e.target.value })}
                          placeholder="Video caption"
                          className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs text-white"
                        />
                      </div>
                    )}

                    {blk.type === "callout" && (
                      <div className="space-y-2">
                        <div className="flex gap-2">
                          <select
                            value={blk.tone || "info"}
                            onChange={(e) => updateBlock(blk.id, { tone: e.target.value as any })}
                            className="rounded-lg border border-white/10 bg-[#0b1215] px-2.5 py-1 text-xs text-white"
                          >
                            <option value="info">Info</option>
                            <option value="tip">Tip</option>
                            <option value="warning">Warning</option>
                          </select>
                          <input
                            value={blk.title || ""}
                            onChange={(e) => updateBlock(blk.id, { title: e.target.value })}
                            placeholder="Callout title"
                            className="flex-1 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1 text-xs text-white"
                          />
                        </div>
                        <textarea
                          rows={2}
                          value={blk.text || ""}
                          onChange={(e) => updateBlock(blk.id, { text: e.target.value })}
                          placeholder="Callout message..."
                          className="w-full rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white"
                        />
                      </div>
                    )}

                    {blk.type === "divider" && <hr className="border-white/15" />}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Right Sidebar: Workflow, Metadata, TOC, SEO */}
          <div className="space-y-4">
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-white/55">Publishing & Workflow</h4>
              <div>
                <label className="text-[11px] text-white/60">Category</label>
                <select
                  value={form.category_id}
                  onChange={(e) => {
                    setForm({ ...form, category_id: e.target.value });
                    setDirty(true);
                  }}
                  className="mt-1 w-full rounded-xl border border-white/10 bg-[#0b1215] px-3 py-2 text-xs text-white"
                >
                  <option value="">Select category</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[11px] text-white/60">Tags (comma separated)</label>
                <input
                  value={form.tag_names}
                  onChange={(e) => {
                    setForm({ ...form, tag_names: e.target.value });
                    setDirty(true);
                  }}
                  placeholder="career, react, ai"
                  className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-white/80">
                <input
                  type="checkbox"
                  checked={form.is_featured}
                  onChange={(e) => {
                    setForm({ ...form, is_featured: e.target.checked });
                    setDirty(true);
                  }}
                />
                Feature on Resources & Homepage
              </label>

              <div className="border-t border-white/10 pt-3 space-y-2">
                <textarea
                  rows={2}
                  value={reviewComment}
                  onChange={(e) => setReviewComment(e.target.value)}
                  placeholder="Review note / editorial comment..."
                  className="w-full rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white"
                />
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => void workflowAction("submit-review", { comment: reviewComment })}
                    className="inline-flex items-center justify-center gap-1 rounded-xl border border-white/15 px-3 py-2 text-[11px] font-semibold hover:border-[#2bffff]"
                  >
                    <Send size={12} /> Submit Review
                  </button>
                  <button
                    type="button"
                    onClick={() => void workflowAction("approve", { action: "approve", comment: reviewComment })}
                    className="inline-flex items-center justify-center gap-1 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[11px] font-semibold text-emerald-300"
                  >
                    <CheckCircle2 size={12} /> Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => void workflowAction("publish", {}, "Article published live.")}
                    className="inline-flex items-center justify-center gap-1 rounded-xl bg-[#2bffff] px-3 py-2 text-[11px] font-bold text-black"
                  >
                    <Rocket size={12} /> Publish Now
                  </button>
                  <button
                    type="button"
                    onClick={() => void workflowAction("archive", {}, "Article archived.")}
                    className="inline-flex items-center justify-center gap-1 rounded-xl border border-white/15 px-3 py-2 text-[11px] font-semibold text-white/70"
                  >
                    <Archive size={12} /> Archive
                  </button>
                </div>

                <div className="pt-2 flex gap-2">
                  <input
                    type="datetime-local"
                    value={scheduleDt}
                    onChange={(e) => setScheduleDt(e.target.value)}
                    className="flex-1 rounded-xl border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-[11px] text-white"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!scheduleDt) return notify("err", "Pick a schedule date & time.");
                      void workflowAction("schedule", { scheduled_for: new Date(scheduleDt).toISOString() }, "Article scheduled.");
                    }}
                    className="rounded-xl border border-[#2bffff]/40 px-3 py-1.5 text-[11px] font-bold text-[#2bffff]"
                  >
                    Schedule
                  </button>
                </div>
              </div>
            </div>

            {tocHeadings.length > 0 && (
              <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-white/55">Table of Contents Preview</h4>
                <ul className="space-y-1 text-[11px] text-white/75">
                  {tocHeadings.map((h) => (
                    <li key={h.id} style={{ paddingLeft: `${((h.level || 2) - 1) * 10}px` }}>
                      • {h.text}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-white/55">SEO & Social Metadata</h4>
              <input
                value={form.seo_title}
                onChange={(e) => {
                  setForm({ ...form, seo_title: e.target.value });
                  setDirty(true);
                }}
                placeholder="SEO Title"
                className="w-full rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white"
              />
              <textarea
                rows={2}
                value={form.seo_description}
                onChange={(e) => {
                  setForm({ ...form, seo_description: e.target.value });
                  setDirty(true);
                }}
                placeholder="Meta Description"
                className="w-full rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white"
              />
              <input
                value={form.canonical_url}
                onChange={(e) => {
                  setForm({ ...form, canonical_url: e.target.value });
                  setDirty(true);
                }}
                placeholder="Canonical URL (optional)"
                className="w-full rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white"
              />
              <div className="flex gap-4 text-[11px]">
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={form.robots_index}
                    onChange={(e) => {
                      setForm({ ...form, robots_index: e.target.checked });
                      setDirty(true);
                    }}
                  />
                  Index
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={form.robots_follow}
                    onChange={(e) => {
                      setForm({ ...form, robots_follow: e.target.checked });
                      setDirty(true);
                    }}
                  />
                  Follow
                </label>
              </div>
              <SerpPreview
                title={form.seo_title || form.title}
                description={form.seo_description || form.excerpt}
                slug={`/resources/${form.slug || "article-slug"}`}
              />
            </div>

            {reviews && reviews.length > 0 && (
              <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-white/55">Editorial History</h4>
                <div className="space-y-2 max-h-48 overflow-y-auto">
                  {reviews.map((rv) => (
                    <div key={rv.id} className="rounded-lg bg-black/30 p-2.5 text-[11px]">
                      <p className="font-bold text-white">
                        {rv.action.toUpperCase()} · {rv.reviewer}
                      </p>
                      {rv.comment && <p className="text-white/70 mt-0.5">{rv.comment}</p>}
                      <p className="text-[10px] text-white/40 mt-0.5">{new Date(rv.created_at).toLocaleString()}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 4. EDITORIAL REVIEWS QUEUE */}
      {tab === "reviews" && (
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] divide-y divide-white/10">
          {posts.filter((p) => ["in_review", "approved", "rejected"].includes(p.status)).length === 0 ? (
            <p className="p-8 text-center text-xs text-white/45">No articles currently waiting for editorial review.</p>
          ) : (
            posts
              .filter((p) => ["in_review", "approved", "rejected"].includes(p.status))
              .map((p) => (
                <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                  <div>
                    <p className="text-xs font-bold text-white">{p.title}</p>
                    <p className="text-[11px] text-white/45">Status: {p.status} · Author: {p.author.name}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => void openEditorForPost(p.id)}
                      className="rounded-xl border border-white/15 px-3 py-1.5 text-xs font-semibold"
                    >
                      Inspect
                    </button>
                    <button
                      onClick={async () => {
                        await cmsApi(`admin/blog/${p.id}/approve/`, { method: "POST", body: JSON.stringify({ action: "approve" }) });
                        notify("ok", "Article approved.");
                        void loadPosts();
                      }}
                      className="rounded-xl bg-emerald-500/20 px-3 py-1.5 text-xs font-bold text-emerald-300"
                    >
                      Approve
                    </button>
                    <button
                      onClick={async () => {
                        await cmsApi(`admin/blog/${p.id}/publish/`, { method: "POST", body: JSON.stringify({}) });
                        notify("ok", "Article published.");
                        void loadPosts();
                      }}
                      className="rounded-xl bg-[#2bffff] px-3 py-1.5 text-xs font-bold text-black"
                    >
                      Publish
                    </button>
                  </div>
                </div>
              ))
          )}
        </div>
      )}

      {/* 5. SCHEDULED CONTENT MONITOR */}
      {tab === "scheduled" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white">Scheduled Publications Queue</h3>
            <button
              onClick={async () => {
                const res = await cmsApi<{ processed: number; succeeded: number; failed: number }>("admin/cms/scheduled/run-due/", { method: "POST" });
                notify("ok", `Scheduler ran: ${res.succeeded} published, ${res.failed} failed.`);
                void loadScheduled();
                void loadPosts();
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#2bffff] px-4 py-2 text-xs font-bold text-black"
            >
              <Clock size={13} /> Run Due Publications Now
            </button>
          </div>
          <div className="rounded-2xl border border-white/10 bg-white/[0.03] divide-y divide-white/10">
            {scheduledJobs.length === 0 ? (
              <p className="p-8 text-center text-xs text-white/45">No scheduled publication jobs recorded.</p>
            ) : (
              scheduledJobs.map((j) => (
                <div key={j.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                  <div>
                    <p className="text-xs font-bold text-white">{j.entity_title || j.entity_id}</p>
                    <p className="text-[11px] text-white/45">
                      {j.entity_type} · Scheduled: {new Date(j.scheduled_for).toLocaleString()} · Attempts: {j.attempts}
                    </p>
                    {j.last_error && <p className="text-[11px] text-rose-400 mt-0.5">{j.last_error}</p>}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-[10px] font-bold uppercase text-white/80">
                      {j.status}
                    </span>
                    {j.status === "pending" && (
                      <button
                        onClick={async () => {
                          await cmsApi(`admin/cms/scheduled/${j.id}/cancel/`, { method: "POST" });
                          notify("ok", "Job cancelled.");
                          void loadScheduled();
                        }}
                        className="rounded-xl border border-rose-500/30 px-3 py-1.5 text-[11px] text-rose-300"
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* 6. CATEGORIES & TAGS */}
      {tab === "categories" && (
        <div className="grid gap-5 md:grid-cols-2">
          <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 space-y-4">
            <h3 className="text-sm font-bold text-white">Blog Categories</h3>
            <div className="flex gap-2">
              <input
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                placeholder="Category name"
                className="flex-1 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white"
              />
              <input
                value={newCatDesc}
                onChange={(e) => setNewCatDesc(e.target.value)}
                placeholder="Description"
                className="flex-1 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white"
              />
              <button
                onClick={async () => {
                  if (!newCatName.trim()) return;
                  await cmsApi("admin/blog/categories/", {
                    method: "POST",
                    body: JSON.stringify({ name: newCatName, description: newCatDesc }),
                  });
                  setNewCatName("");
                  setNewCatDesc("");
                  notify("ok", "Category created.");
                  void loadCategoriesAndTags();
                }}
                className="rounded-xl bg-[#2bffff] px-3.5 py-2 text-xs font-bold text-black"
              >
                Add
              </button>
            </div>
            <div className="divide-y divide-white/10">
              {categories.map((c) => (
                <div key={c.id} className="flex items-center justify-between py-2.5 text-xs">
                  <div>
                    <p className="font-bold text-white">{c.name}</p>
                    <p className="text-[11px] text-white/45">{c.post_count ?? 0} articles · /{c.slug}</p>
                  </div>
                  <button
                    onClick={async () => {
                      await cmsApi(`admin/blog/categories/${c.id}/`, { method: "DELETE" });
                      void loadCategoriesAndTags();
                    }}
                    className="text-rose-400 p-1"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 space-y-4">
            <h3 className="text-sm font-bold text-white">Blog Tags</h3>
            <div className="flex gap-2">
              <input
                value={newTagName}
                onChange={(e) => setNewTagName(e.target.value)}
                placeholder="Tag name"
                className="flex-1 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white"
              />
              <button
                onClick={async () => {
                  if (!newTagName.trim()) return;
                  await cmsApi("admin/blog/tags/", { method: "POST", body: JSON.stringify({ name: newTagName }) });
                  setNewTagName("");
                  notify("ok", "Tag added.");
                  void loadCategoriesAndTags();
                }}
                className="rounded-xl bg-[#2bffff] px-3.5 py-2 text-xs font-bold text-black"
              >
                Add
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {tags.map((t) => (
                <span key={t.id} className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.04] px-3 py-1 text-xs">
                  {t.name} ({t.usage_count})
                  <button
                    onClick={async () => {
                      await cmsApi(`admin/blog/tags/${t.id}/`, { method: "DELETE" });
                      void loadCategoriesAndTags();
                    }}
                    className="text-rose-400"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 7. CENTRALIZED MEDIA LIBRARY */}
      {tab === "media" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[200px]">
              <Search size={14} className="absolute left-3 top-2.5 text-white/40" />
              <input
                value={mediaQuery}
                onChange={(e) => setMediaQuery(e.target.value)}
                placeholder="Search media library..."
                className="w-full rounded-xl border border-white/10 bg-white/[0.03] py-2 pl-9 pr-3 text-xs text-white"
              />
            </div>
            <select
              value={mediaCategory}
              onChange={(e) => setMediaCategory(e.target.value)}
              className="rounded-xl border border-white/10 bg-[#0b1215] px-3 py-2 text-xs text-white"
            >
              <option value="">All Categories</option>
              <option value="homepage">Homepage Images</option>
              <option value="article_cover">Article Covers</option>
              <option value="article_inline">Article Inline</option>
              <option value="category">Categories</option>
              <option value="logo">Logos</option>
              <option value="general">General</option>
            </select>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[#2bffff] px-4 py-2 text-xs font-bold text-black">
              <Upload size={14} /> Upload Asset
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  try {
                    const fd = new FormData();
                    fd.append("file", file);
                    fd.append("category", mediaCategory || "general");
                    await cmsApi("admin/media/upload/", { method: "POST", body: fd });
                    notify("ok", "Media uploaded and WebP variant generated.");
                    void loadMedia();
                  } catch (err) {
                    notify("err", err instanceof Error ? err.message : "Upload failed");
                  }
                }}
              />
            </label>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
            {mediaList.map((m) => (
              <div key={m.id} className="rounded-2xl border border-white/10 bg-white/[0.03] overflow-hidden flex flex-col">
                <div className="aspect-video bg-black/40 overflow-hidden">
                  <img src={m.webp_url || m.file_url} alt={m.alt_text || m.title} className="h-full w-full object-cover" />
                </div>
                <div className="p-3 space-y-2 flex-1 flex flex-col justify-between">
                  <div>
                    <p className="text-xs font-bold text-white truncate">{m.title}</p>
                    <p className="text-[10px] text-white/45">
                      {m.width ? `${m.width}×${m.height} · ` : ""}{Math.round(m.size_bytes / 1024)} KB · {m.usage_count} use(s)
                    </p>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <button
                      onClick={async () => {
                        const alt = window.prompt("Edit alt text:", m.alt_text);
                        if (alt === null) return;
                        await cmsApi(`admin/media/${m.id}/`, { method: "PATCH", body: JSON.stringify({ alt_text: alt }) });
                        void loadMedia();
                      }}
                      className="rounded-lg border border-white/15 px-2.5 py-1 text-[10px] font-semibold"
                    >
                      Edit Alt
                    </button>
                    <button
                      onClick={async () => {
                        try {
                          await cmsApi(`admin/media/${m.id}/`, { method: "DELETE" });
                          notify("ok", "Media deleted.");
                          void loadMedia();
                        } catch (e) {
                          notify("err", e instanceof Error ? e.message : "Delete blocked");
                        }
                      }}
                      className="rounded-lg border border-rose-500/20 p-1.5 text-rose-400"
                      title="Delete asset"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 8. REAL CONTENT PERFORMANCE ANALYTICS */}
      {tab === "analytics" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-sm font-bold text-white">First-Party Content Analytics</h3>
            <div className="flex gap-1.5">
              {(["today", "7d", "30d", "90d"] as const).map((r) => (
                <button
                  key={r}
                  onClick={() => setAnalyticsRange(r)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold uppercase ${
                    analyticsRange === r ? "bg-[#2bffff] text-black" : "border border-white/10 text-white/60"
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {[
              ["Total Article Views", analyticsOverview?.total_views ?? 0],
              ["Unique Daily Visitors", analyticsOverview?.unique_daily_visitors ?? 0],
              ["Avg Engagement", `${analyticsOverview?.avg_engagement_seconds ?? 0}s`],
              ["Resource Searches", analyticsOverview?.searches ?? 0],
              ["Newsletter Clicks", analyticsOverview?.newsletter_clicks ?? 0],
            ].map(([label, val]) => (
              <div key={String(label)} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                <p className="text-[11px] text-white/45">{label}</p>
                <p className="mt-1 text-2xl font-bold text-white">{val}</p>
              </div>
            ))}
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
            <h4 className="text-xs font-bold uppercase tracking-wider text-white/55 mb-4">Views Timeline</h4>
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={analyticsTimeline}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" />
                  <XAxis dataKey="date" tick={{ fontSize: 10, fill: "rgba(255,255,255,0.5)" }} />
                  <YAxis tick={{ fontSize: 10, fill: "rgba(255,255,255,0.5)" }} />
                  <Tooltip contentStyle={{ background: "#0b1215", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 12, fontSize: 12 }} />
                  <Area type="monotone" dataKey="views" stroke="#2bffff" fill="rgba(43,255,255,0.18)" strokeWidth={2} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-white/55">Top Performing Articles</h4>
            {analyticsArticles.length === 0 ? (
              <p className="text-xs text-white/45">No tracked article views in this date window yet.</p>
            ) : (
              <div className="divide-y divide-white/10">
                {analyticsArticles.map((row) => (
                  <div key={row.post_id} className="flex items-center justify-between py-2.5 text-xs">
                    <div>
                      <p className="font-bold text-white">{row.post__title}</p>
                      <p className="text-[10px] text-white/45">{row.post__category__name || "Guide"} · /resources/{row.post__slug}</p>
                    </div>
                    <div className="text-right">
                      <p className="font-bold text-[#2bffff]">{row.views} views</p>
                      <p className="text-[10px] text-white/45">{row.unique_visitors} unique</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 9. REVISIONS & ROLLBACK */}
      {tab === "revisions" && (
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white">
              {editingId ? `Revisions for "${form.title}"` : "All Article Revisions"}
            </h3>
            <button onClick={() => void loadRevisions()} className="inline-flex items-center gap-1 rounded-xl border border-white/15 px-3 py-1.5 text-xs">
              <RefreshCw size={12} /> Refresh
            </button>
          </div>
          <RevisionHistoryList
            revisions={revisions}
            busyId={busyRevId}
            onRestore={async (rev) => {
              if (!window.confirm(`Restore revision #${rev.revision_number}?`)) return;
              setBusyRevId(rev.id);
              try {
                const res = await cmsApi<{ detail: string }>(`admin/website/revisions/${rev.id}/restore/`, { method: "POST" });
                notify("ok", res.detail);
                void loadRevisions();
                void loadPosts();
              } catch (e) {
                notify("err", e instanceof Error ? e.message : "Rollback failed");
              } finally {
                setBusyRevId(null);
              }
            }}
          />
        </div>
      )}

      <MediaPickerModal
        open={Boolean(mediaTarget)}
        onClose={() => setMediaTarget(null)}
        defaultCategory={mediaTarget?.kind === "cover" ? "article_cover" : "article_inline"}
        onSelect={(asset) => {
          const url = asset.webp_url || asset.file_url;
          if (mediaTarget?.kind === "cover") {
            setForm((f) => ({ ...f, cover_image_url: url }));
            setDirty(true);
          } else if (mediaTarget?.kind === "block") {
            updateBlock(mediaTarget.blockId, { url, alt: asset.alt_text || asset.title });
          }
        }}
      />
    </div>
  );
}
