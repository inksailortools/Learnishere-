"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Bell,
  CheckCircle2,
  Code2,
  Copy,
  Eye,
  FileText,
  Globe,
  History,
  Image as ImageIcon,
  Layers,
  Layout,
  Menu as MenuIcon,
  Monitor,
  Plus,
  Redo2,
  RefreshCw,
  Rocket,
  RotateCcw,
  Save,
  Search,
  Shield,
  Smartphone,
  Tablet,
  Trash2,
  Undo2,
} from "lucide-react";
import {
  cmsApi,
  type CmsRevision,
  type MediaAsset,
  MediaPickerModal,
  RevisionHistoryList,
  SerpPreview,
} from "./cms-shared";

type SectionItem = {
  id: string;
  type: string;
  title: string;
  enabled: boolean;
  visibility: { desktop: boolean; tablet: boolean; mobile: boolean };
  design: {
    background_color: string;
    text_color: string;
    image_position: "left" | "right" | "background" | "top";
    text_alignment: "left" | "center" | "right";
    padding: "compact" | "normal" | "spacious";
    content_width: "narrow" | "standard" | "wide";
  };
  content: Record<string, any>;
};

type WebsitePage = {
  id: string;
  title: string;
  slug: string;
  page_type: string;
  excerpt: string;
  featured_image_url: string;
  status: string;
  scheduled_for: string | null;
  published_at: string | null;
  seo_title: string;
  seo_description: string;
  canonical_url: string;
  robots_index: boolean;
  robots_follow: boolean;
  has_unpublished_changes: boolean;
  draft_sections?: SectionItem[];
  published_sections?: SectionItem[];
  updated_at: string;
};

type NavItem = {
  id: string;
  label: string;
  url: string;
  icon: string;
  new_tab: boolean;
  visible: boolean;
  children: NavItem[];
};

type NavMenu = {
  id: number;
  name: string;
  slug: string;
  location: string;
  draft_items: NavItem[];
  published_items: NavItem[];
  is_active: boolean;
  has_unpublished_changes: boolean;
};

type Announcement = {
  id: number;
  text: string;
  cta_label: string;
  cta_url: string;
  display_type: string;
  priority: number;
  bg_color: string;
  text_color: string;
  is_dismissible: boolean;
  is_active: boolean;
  status: string;
  start_at: string | null;
  end_at: string | null;
};

const SECTION_LIBRARY: { type: string; label: string; desc: string }[] = [
  { type: "announcement_banner", label: "Announcement Banner", desc: "Dynamic top announcement strip" },
  { type: "hero", label: "Hero Section", desc: "Primary headline, CTAs & visual" },
  { type: "featured_courses", label: "Featured Courses", desc: "Live published course grid" },
  { type: "course_categories", label: "Course Categories", desc: "Explore direction category grid" },
  { type: "learning_benefits", label: "Learning Benefits", desc: "Structured value pillars" },
  { type: "why_choose_us", label: "Why Choose Us", desc: "Differentiators & methodology" },
  { type: "statistics", label: "Statistics", desc: "Key learner metrics row" },
  { type: "testimonials", label: "Testimonials", desc: "Learner stories & quotes" },
  { type: "featured_instructors", label: "Featured Instructors", desc: "Practitioner mentor cards" },
  { type: "corporate_learning", label: "Corporate Learning", desc: "Team & enterprise training CTA" },
  { type: "featured_articles", label: "Featured Articles", desc: "Latest resources from Blog CMS" },
  { type: "cta", label: "CTA Section", desc: "High-impact bottom call to action" },
  { type: "newsletter", label: "Newsletter Section", desc: "Email digest signup block" },
  { type: "custom_content", label: "Custom Content Section", desc: "Flexible editorial block" },
];

const TABS = [
  { id: "overview", label: "Overview", icon: Layout },
  { id: "homepage", label: "Homepage Builder", icon: Layers },
  { id: "pages", label: "Pages", icon: FileText },
  { id: "navigation", label: "Navigation", icon: MenuIcon },
  { id: "announcements", label: "Announcements", icon: Bell },
  { id: "footer", label: "Footer", icon: Globe },
  { id: "seo", label: "SEO", icon: Search },
  { id: "integrations", label: "Integrations", icon: Code2 },
  { id: "history", label: "Publishing History", icon: History },
] as const;

type TabId = (typeof TABS)[number]["id"];

export function AdminWebsiteCmsPage({
  onOpenBlogCms,
}: {
  onOpenBlogCms?: () => void;
}) {
  const [tab, setTab] = useState<TabId>("overview");
  const [toast, setToast] = useState<{ kind: "ok" | "err"; msg: string } | null>(null);
  const [overview, setOverview] = useState<{ metrics: Record<string, any>; recent_revisions: CmsRevision[] } | null>(null);

  // Homepage Builder state
  const [hp, setHp] = useState<WebsitePage | null>(null);
  const [sections, setSections] = useState<SectionItem[]>([]);
  const [undoStack, setUndoStack] = useState<SectionItem[][]>([]);
  const [redoStack, setRedoStack] = useState<SectionItem[][]>([]);
  const [selectedSecId, setSelectedSecId] = useState<string | null>(null);
  const [previewDevice, setPreviewDevice] = useState<"desktop" | "tablet" | "mobile">("desktop");
  const [hpDirty, setHpDirty] = useState(false);
  const [hpSaving, setHpSaving] = useState(false);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [mediaTarget, setMediaTarget] = useState<{ field: string } | null>(null);

  // Pages state
  const [pages, setPages] = useState<WebsitePage[]>([]);
  const [editingPage, setEditingPage] = useState<WebsitePage | null>(null);
  const [newPageForm, setNewPageForm] = useState({ title: "", slug: "", page_type: "standard", excerpt: "" });
  const [showNewPage, setShowNewPage] = useState(false);

  // Navigation state
  const [menus, setMenus] = useState<NavMenu[]>([]);
  const [activeMenuId, setActiveMenuId] = useState<number | null>(null);
  const [menuDraftItems, setMenuDraftItems] = useState<NavItem[]>([]);

  // Announcements state
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [annForm, setAnnForm] = useState({
    text: "",
    cta_label: "",
    cta_url: "/courses",
    priority: 10,
    bg_color: "#14131c",
    text_color: "#ffffff",
    start_at: "",
    end_at: "",
  });

  // Website settings (Footer, SEO, Integrations)
  const [webSettings, setWebSettings] = useState<Record<string, any>>({});
  const [seoAudit, setSeoAudit] = useState<{ summary: Record<string, any>; items: any[] } | null>(null);
  const [revisions, setRevisions] = useState<CmsRevision[]>([]);
  const [busyRevId, setBusyRevId] = useState<string | null>(null);

  const notify = (kind: "ok" | "err", msg: string) => {
    setToast({ kind, msg });
    setTimeout(() => setToast(null), 4000);
  };

  const loadOverview = useCallback(async () => {
    const res = await cmsApi<{ metrics: Record<string, any>; recent_revisions: CmsRevision[] }>("admin/website/overview/");
    setOverview(res);
  }, []);

  const loadHomepage = useCallback(async () => {
    const res = await cmsApi<{ homepage: WebsitePage; revisions: CmsRevision[] }>("admin/website/homepage/");
    setHp(res.homepage);
    const secs = res.homepage.draft_sections || [];
    setSections(secs);
    setSelectedSecId((prev) => prev || secs[0]?.id || null);
    setUndoStack([]);
    setRedoStack([]);
    setHpDirty(false);
  }, []);

  const loadPages = useCallback(async () => {
    const res = await cmsApi<{ results: WebsitePage[] }>("admin/pages/");
    setPages(res.results || []);
  }, []);

  const loadMenus = useCallback(async () => {
    const res = await cmsApi<{ results: NavMenu[] }>("admin/website/menus/");
    const list = res.results || [];
    setMenus(list);
    if (list.length && !activeMenuId) {
      setActiveMenuId(list[0].id);
      setMenuDraftItems(list[0].draft_items || []);
    }
  }, [activeMenuId]);

  const loadAnnouncements = useCallback(async () => {
    const res = await cmsApi<{ results: Announcement[] }>("admin/website/announcements/");
    setAnnouncements(res.results || []);
  }, []);

  const loadSettings = useCallback(async () => {
    const res = await cmsApi<{ settings: Record<string, any> }>("admin/website/settings/");
    setWebSettings(res.settings || {});
  }, []);

  const loadSeoAudit = useCallback(async () => {
    const res = await cmsApi<{ summary: Record<string, any>; items: any[] }>("admin/cms/seo/");
    setSeoAudit(res);
  }, []);

  const loadRevisions = useCallback(async () => {
    const res = await cmsApi<{ results: CmsRevision[] }>("admin/website/revisions/");
    setRevisions(res.results || []);
  }, []);

  useEffect(() => {
    void loadOverview().catch((e) => notify("err", e.message));
  }, [loadOverview]);

  useEffect(() => {
    if (tab === "homepage") void loadHomepage().catch((e) => notify("err", e.message));
    if (tab === "pages") void loadPages().catch((e) => notify("err", e.message));
    if (tab === "navigation") void loadMenus().catch((e) => notify("err", e.message));
    if (tab === "announcements") void loadAnnouncements().catch((e) => notify("err", e.message));
    if (tab === "footer" || tab === "seo" || tab === "integrations") void loadSettings().catch((e) => notify("err", e.message));
    if (tab === "seo") void loadSeoAudit().catch((e) => notify("err", e.message));
    if (tab === "history") void loadRevisions().catch((e) => notify("err", e.message));
  }, [tab, loadHomepage, loadPages, loadMenus, loadAnnouncements, loadSettings, loadSeoAudit, loadRevisions]);

  // Warn about unsaved homepage changes
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (hpDirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [hpDirty]);

  const pushSections = (next: SectionItem[]) => {
    setUndoStack((prev) => [...prev.slice(-19), sections]);
    setRedoStack([]);
    setSections(next);
    setHpDirty(true);
  };

  const undo = () => {
    if (!undoStack.length) return;
    const prev = undoStack[undoStack.length - 1];
    setRedoStack((r) => [...r, sections]);
    setUndoStack((u) => u.slice(0, -1));
    setSections(prev);
    setHpDirty(true);
  };

  const redo = () => {
    if (!redoStack.length) return;
    const next = redoStack[redoStack.length - 1];
    setUndoStack((u) => [...u, sections]);
    setRedoStack((r) => r.slice(0, -1));
    setSections(next);
    setHpDirty(true);
  };

  const selectedSection = useMemo(
    () => sections.find((s) => s.id === selectedSecId) || null,
    [sections, selectedSecId]
  );

  const addSection = (type: string, label: string) => {
    const newSec: SectionItem = {
      id: `sec-${Date.now()}-${type}`,
      type,
      title: label,
      enabled: true,
      visibility: { desktop: true, tablet: true, mobile: true },
      design: {
        background_color: "",
        text_color: "",
        image_position: "right",
        text_alignment: "left",
        padding: "normal",
        content_width: "standard",
      },
      content: {
        eyebrow: label,
        heading: `New ${label}`,
        description: "Configure this section content and styling in the right panel.",
      },
    };
    pushSections([...sections, newSec]);
    setSelectedSecId(newSec.id);
  };

  const duplicateSection = (sec: SectionItem) => {
    const copy: SectionItem = {
      ...JSON.parse(JSON.stringify(sec)),
      id: `sec-${Date.now()}-${sec.type}`,
      title: `${sec.title} (Copy)`,
    };
    const idx = sections.findIndex((s) => s.id === sec.id);
    const next = [...sections];
    next.splice(idx + 1, 0, copy);
    pushSections(next);
    setSelectedSecId(copy.id);
  };

  const moveSection = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= sections.length) return;
    const next = [...sections];
    [next[idx], next[target]] = [next[target], next[idx]];
    pushSections(next);
  };

  const updateSelectedSection = (patch: Partial<SectionItem>) => {
    if (!selectedSection) return;
    pushSections(sections.map((s) => (s.id === selectedSection.id ? { ...s, ...patch } : s)));
  };

  const saveHomepageDraft = async () => {
    setHpSaving(true);
    try {
      const res = await cmsApi<{ homepage: WebsitePage; detail: string }>("admin/website/homepage/", {
        method: "PATCH",
        body: JSON.stringify({ sections }),
      });
      setHp(res.homepage);
      setHpDirty(false);
      notify("ok", "Homepage draft saved.");
    } catch (e) {
      notify("err", e instanceof Error ? e.message : "Save failed");
    } finally {
      setHpSaving(false);
    }
  };

  const publishHomepage = async () => {
    if (hpDirty) {
      await saveHomepageDraft();
    }
    setHpSaving(true);
    try {
      const res = await cmsApi<{ detail: string; homepage: WebsitePage }>("admin/website/publish/", {
        method: "POST",
        body: JSON.stringify({ summary: "Published homepage via Visual Builder" }),
      });
      setHp(res.homepage);
      setHpDirty(false);
      notify("ok", res.detail);
      void loadOverview();
    } catch (e) {
      notify("err", e instanceof Error ? e.message : "Publish failed");
    } finally {
      setHpSaving(false);
    }
  };

  const saveWebsiteSettings = async (fields: Record<string, any>, confirmScript = false) => {
    if (confirmScript && !window.confirm("Publishing custom scripts affects the live website. Continue?")) {
      return;
    }
    try {
      await cmsApi("admin/website/settings/", {
        method: "PATCH",
        body: JSON.stringify(fields),
      });
      notify("ok", "Website settings saved and cache invalidated.");
      void loadSettings();
    } catch (e) {
      notify("err", e instanceof Error ? e.message : "Failed to save settings");
    }
  };

  const handleRestoreRevision = async (rev: CmsRevision) => {
    if (!window.confirm(`Restore revision #${rev.revision_number}? This creates a new rollback revision and updates live content.`)) {
      return;
    }
    setBusyRevId(rev.id);
    try {
      const res = await cmsApi<{ detail: string }>(`admin/website/revisions/${rev.id}/restore/`, { method: "POST" });
      notify("ok", res.detail);
      void loadRevisions();
      void loadOverview();
      if (tab === "homepage") void loadHomepage();
    } catch (e) {
      notify("err", e instanceof Error ? e.message : "Rollback failed");
    } finally {
      setBusyRevId(null);
    }
  };

  const activeMenu = useMemo(() => menus.find((m) => m.id === activeMenuId) || null, [menus, activeMenuId]);

  return (
    <div className="page-enter space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="text-[10px] font-bold uppercase tracking-widest text-[#2bffff]">
            Enterprise Website CMS
          </span>
          <h1 className="text-2xl font-bold tracking-tight text-white">Website Settings & Visual Builder</h1>
          <p className="text-xs text-white/50">
            Manage homepage sections, pages, navigation, announcements, footer, SEO, integrations, and publishing revisions.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/?preview=1"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-3.5 py-2 text-xs font-semibold text-white hover:border-[#2bffff]"
          >
            <Eye size={14} /> Preview Website
          </a>
          {onOpenBlogCms && (
            <button
              type="button"
              onClick={onOpenBlogCms}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-3.5 py-2 text-xs font-semibold text-white hover:border-[#2bffff]"
            >
              <FileText size={14} /> Blog & Content
            </button>
          )}
        </div>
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

      {/* Sub-navigation */}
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

      {/* 1. OVERVIEW TAB */}
      {tab === "overview" && (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ["Published Pages", overview?.metrics?.published_pages ?? "—"],
              ["Draft Pages", overview?.metrics?.draft_pages ?? "—"],
              ["Homepage Sections", `${overview?.metrics?.homepage_enabled_sections ?? 0}/${overview?.metrics?.homepage_sections ?? 0}`],
              ["Active Menus", overview?.metrics?.active_menus ?? "—"],
              ["Active Announcements", overview?.metrics?.active_announcements ?? "—"],
              ["Published Articles", overview?.metrics?.published_articles ?? "—"],
              ["Configured Integrations", overview?.metrics?.configured_integrations ?? "—"],
              [
                "Last Published",
                overview?.metrics?.last_published_at
                  ? new Date(overview.metrics.last_published_at).toLocaleDateString()
                  : "Baseline",
              ],
            ].map(([label, val]) => (
              <div key={String(label)} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                <p className="text-[11px] text-white/45">{label}</p>
                <p className="mt-1 text-2xl font-bold text-white">{val}</p>
              </div>
            ))}
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 space-y-3">
            <h3 className="text-sm font-bold text-white">Quick Actions</h3>
            <div className="flex flex-wrap gap-2.5">
              <button onClick={() => setTab("homepage")} className="rounded-xl bg-[#2bffff] px-4 py-2 text-xs font-bold text-black">
                Edit Homepage
              </button>
              <button onClick={() => setTab("navigation")} className="rounded-xl border border-white/15 px-4 py-2 text-xs font-semibold text-white hover:border-[#2bffff]">
                Manage Navigation
              </button>
              <button onClick={() => setTab("announcements")} className="rounded-xl border border-white/15 px-4 py-2 text-xs font-semibold text-white hover:border-[#2bffff]">
                Create Announcement
              </button>
              <button onClick={() => setTab("pages")} className="rounded-xl border border-white/15 px-4 py-2 text-xs font-semibold text-white hover:border-[#2bffff]">
                Manage Website Pages
              </button>
              <button onClick={() => setTab("history")} className="rounded-xl border border-white/15 px-4 py-2 text-xs font-semibold text-white hover:border-[#2bffff]">
                View Publishing History
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 space-y-3">
            <h3 className="text-sm font-bold text-white">Recent Publishing Activity</h3>
            <RevisionHistoryList
              revisions={overview?.recent_revisions || []}
              onRestore={handleRestoreRevision}
              busyId={busyRevId}
            />
          </div>
        </div>
      )}

      {/* 2. VISUAL HOMEPAGE BUILDER (THREE-PANEL) */}
      {tab === "homepage" && (
        <div className="space-y-4">
          {/* Builder Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={undo}
                disabled={!undoStack.length}
                className="rounded-lg border border-white/10 p-2 text-white/70 hover:text-white disabled:opacity-30"
                title="Undo"
              >
                <Undo2 size={14} />
              </button>
              <button
                type="button"
                onClick={redo}
                disabled={!redoStack.length}
                className="rounded-lg border border-white/10 p-2 text-white/70 hover:text-white disabled:opacity-30"
                title="Redo"
              >
                <Redo2 size={14} />
              </button>
              {hpDirty && (
                <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-bold text-amber-300">
                  Unsaved changes
                </span>
              )}
              {hp?.has_unpublished_changes && !hpDirty && (
                <span className="rounded-full bg-sky-500/15 px-2.5 py-0.5 text-[10px] font-bold text-sky-300">
                  Draft ahead of live
                </span>
              )}
            </div>

            <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-black/30 p-1">
              {(
                [
                  ["desktop", Monitor],
                  ["tablet", Tablet],
                  ["mobile", Smartphone],
                ] as const
              ).map(([dev, Icon]) => (
                <button
                  key={dev}
                  type="button"
                  onClick={() => setPreviewDevice(dev)}
                  className={`rounded-lg px-2.5 py-1.5 text-[11px] font-semibold capitalize flex items-center gap-1 ${
                    previewDevice === dev ? "bg-[#2bffff] text-black" : "text-white/60 hover:text-white"
                  }`}
                >
                  <Icon size={13} /> {dev}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={hpSaving}
                onClick={saveHomepageDraft}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.05] px-3.5 py-2 text-xs font-bold text-white hover:border-[#2bffff] disabled:opacity-50"
              >
                <Save size={13} /> Save Draft
              </button>
              <button
                type="button"
                disabled={hpSaving}
                onClick={publishHomepage}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#2bffff] px-4 py-2 text-xs font-bold text-black hover:opacity-90 disabled:opacity-50"
              >
                <Rocket size={13} /> Publish Live
              </button>
            </div>
          </div>

          {/* 3-Panel Layout */}
          <div className="grid gap-4 lg:grid-cols-[270px_1fr_340px]">
            {/* LEFT PANEL: Structure & Section Library */}
            <div className="space-y-4 rounded-2xl border border-white/10 bg-white/[0.03] p-4 max-h-[75vh] overflow-y-auto">
              <div>
                <h4 className="text-[11px] font-bold uppercase tracking-wider text-white/50 mb-2">
                  Page Structure ({sections.length})
                </h4>
                <div className="space-y-1.5">
                  {sections.map((sec, idx) => (
                    <div
                      key={sec.id}
                      draggable
                      onDragStart={() => setDragIdx(idx)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => {
                        if (dragIdx === null || dragIdx === idx) return;
                        const next = [...sections];
                        const [moved] = next.splice(dragIdx, 1);
                        next.splice(idx, 0, moved);
                        pushSections(next);
                        setDragIdx(null);
                      }}
                      onClick={() => setSelectedSecId(sec.id)}
                      className={`group flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2 cursor-pointer transition ${
                        selectedSecId === sec.id
                          ? "border-[#2bffff] bg-[#2bffff]/10"
                          : "border-white/10 bg-white/[0.02] hover:border-white/25"
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <p className={`truncate text-xs font-semibold ${sec.enabled ? "text-white" : "text-white/35 line-through"}`}>
                          {sec.title}
                        </p>
                        <p className="text-[10px] text-white/40">{sec.type}</p>
                      </div>
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            moveSection(idx, -1);
                          }}
                          className="p-1 text-white/40 hover:text-white"
                          title="Move up"
                        >
                          <ArrowUp size={11} />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            moveSection(idx, 1);
                          }}
                          className="p-1 text-white/40 hover:text-white"
                          title="Move down"
                        >
                          <ArrowDown size={11} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="border-t border-white/10 pt-3">
                <h4 className="text-[11px] font-bold uppercase tracking-wider text-white/50 mb-2">
                  Add Section
                </h4>
                <div className="space-y-1.5">
                  {SECTION_LIBRARY.map((lib) => (
                    <button
                      key={lib.type}
                      type="button"
                      onClick={() => addSection(lib.type, lib.label)}
                      className="w-full flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.02] px-2.5 py-2 text-left hover:border-[#2bffff]/60"
                    >
                      <div className="min-w-0">
                        <p className="text-[11px] font-semibold text-white truncate">{lib.label}</p>
                        <p className="text-[9px] text-white/40 truncate">{lib.desc}</p>
                      </div>
                      <Plus size={13} className="text-[#2bffff] shrink-0" />
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* CENTER PANEL: Live Device Preview */}
            <div className="rounded-2xl border border-white/10 bg-[#05080b] p-4 flex flex-col items-center overflow-y-auto max-h-[75vh]">
              <div
                className={`w-full transition-all duration-300 rounded-2xl border border-white/10 bg-[#09090d] overflow-hidden ${
                  previewDevice === "desktop"
                    ? "max-w-full"
                    : previewDevice === "tablet"
                    ? "max-w-[720px]"
                    : "max-w-[375px]"
                }`}
              >
                <div className="flex items-center justify-between border-b border-white/10 bg-black/50 px-4 py-2 text-[10px] text-white/45">
                  <span>learnisphere.com · {previewDevice.toUpperCase()} PREVIEW</span>
                  <a href="/?preview=1" target="_blank" rel="noreferrer" className="text-[#2bffff] hover:underline">
                    Open full draft ↗
                  </a>
                </div>
                <div className="divide-y divide-white/10">
                  {sections.map((sec) => {
                    const vis = sec.visibility?.[previewDevice] ?? true;
                    const active = selectedSecId === sec.id;
                    return (
                      <div
                        key={sec.id}
                        onClick={() => setSelectedSecId(sec.id)}
                        style={{
                          backgroundColor: sec.design?.background_color || undefined,
                          color: sec.design?.text_color || undefined,
                          textAlign: sec.design?.text_alignment || "left",
                        }}
                        className={`relative cursor-pointer transition p-5 ${
                          !sec.enabled || !vis ? "opacity-35" : ""
                        } ${active ? "ring-2 ring-inset ring-[#2bffff]" : "hover:bg-white/[0.02]"}`}
                      >
                        <div className="flex items-center justify-between mb-2">
                          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-[#2bffff]">
                            {sec.title}
                          </span>
                          {(!sec.enabled || !vis) && (
                            <span className="text-[9px] text-amber-300">
                              {!sec.enabled ? "Disabled" : `Hidden on ${previewDevice}`}
                            </span>
                          )}
                        </div>
                        {sec.content?.eyebrow && (
                          <p className="text-[10px] uppercase tracking-widest opacity-60">{sec.content.eyebrow}</p>
                        )}
                        <h3 className="text-base font-bold mt-1">
                          {sec.content?.heading || sec.title}
                        </h3>
                        {sec.content?.description && (
                          <p className="text-xs opacity-70 mt-1 line-clamp-2">{sec.content.description}</p>
                        )}
                        {(sec.content?.primary_cta_label || sec.content?.cta_label) && (
                          <div className="mt-3 flex flex-wrap gap-2" style={{ justifyContent: sec.design?.text_alignment === "center" ? "center" : "flex-start" }}>
                            <span className="rounded-full bg-white px-3 py-1 text-[10px] font-bold text-black">
                              {sec.content.primary_cta_label || sec.content.cta_label}
                            </span>
                            {sec.content?.secondary_cta_label && (
                              <span className="rounded-full border border-white/25 px-3 py-1 text-[10px] font-semibold">
                                {sec.content.secondary_cta_label}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* RIGHT PANEL: Contextual Section Editor */}
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-4 max-h-[75vh] overflow-y-auto">
              {!selectedSection ? (
                <p className="text-xs text-white/45 text-center py-10">Select a section to edit its content & design.</p>
              ) : (
                <>
                  <div className="flex items-center justify-between border-b border-white/10 pb-3">
                    <div>
                      <p className="text-xs font-bold text-white">{selectedSection.title}</p>
                      <p className="text-[10px] text-white/40">{selectedSection.type}</p>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => duplicateSection(selectedSection)}
                        className="rounded-lg border border-white/10 p-1.5 text-white/60 hover:text-white"
                        title="Duplicate section"
                      >
                        <Copy size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (!window.confirm("Remove this section from the homepage draft?")) return;
                          const next = sections.filter((s) => s.id !== selectedSection.id);
                          pushSections(next);
                          setSelectedSecId(next[0]?.id || null);
                        }}
                        className="rounded-lg border border-rose-500/20 p-1.5 text-rose-400 hover:bg-rose-500/10"
                        title="Delete section"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>

                  <label className="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.02] px-3 py-2 text-xs">
                    <span>Section Enabled</span>
                    <input
                      type="checkbox"
                      checked={selectedSection.enabled}
                      onChange={(e) => updateSelectedSection({ enabled: e.target.checked })}
                    />
                  </label>

                  {/* Content Fields */}
                  <div className="space-y-2.5">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-white/45">Content</p>
                    {["eyebrow", "heading", "description", "primary_cta_label", "primary_cta_href", "secondary_cta_label", "secondary_cta_href", "cta_label", "cta_url", "video_url"].map((key) => {
                      if (
                        selectedSection.type !== "hero" &&
                        selectedSection.type !== "cta" &&
                        ["secondary_cta_label", "secondary_cta_href", "video_url"].includes(key)
                      ) {
                        return null;
                      }
                      if (key === "cta_label" || key === "cta_url") {
                        if (!["corporate_learning", "announcement_banner"].includes(selectedSection.type)) return null;
                      }
                      const val = selectedSection.content?.[key] ?? "";
                      return (
                        <div key={key} className="space-y-1">
                          <label className="text-[10px] text-white/55 capitalize">{key.replace(/_/g, " ")}</label>
                          {key === "description" ? (
                            <textarea
                              rows={3}
                              value={val}
                              onChange={(e) =>
                                updateSelectedSection({
                                  content: { ...selectedSection.content, [key]: e.target.value },
                                })
                              }
                              className="w-full rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white"
                            />
                          ) : (
                            <input
                              value={val}
                              onChange={(e) =>
                                updateSelectedSection({
                                  content: { ...selectedSection.content, [key]: e.target.value },
                                })
                              }
                              className="w-full rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white"
                            />
                          )}
                        </div>
                      );
                    })}

                    {/* Hero / Section Image Pickers */}
                    <div className="space-y-2 pt-1">
                      <label className="text-[10px] text-white/55">Desktop Image</label>
                      <div className="flex gap-2">
                        <input
                          value={selectedSection.content?.desktop_image_url || ""}
                          onChange={(e) =>
                            updateSelectedSection({
                              content: { ...selectedSection.content, desktop_image_url: e.target.value },
                            })
                          }
                          placeholder="/api/media/..."
                          className="flex-1 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white"
                        />
                        <button
                          type="button"
                          onClick={() => setMediaTarget({ field: "desktop_image_url" })}
                          className="rounded-xl border border-white/15 px-3 py-2 text-xs hover:border-[#2bffff]"
                        >
                          <ImageIcon size={14} />
                        </button>
                      </div>
                      {selectedSection.type === "hero" && (
                        <>
                          <label className="text-[10px] text-white/55">Mobile Image</label>
                          <div className="flex gap-2">
                            <input
                              value={selectedSection.content?.mobile_image_url || ""}
                              onChange={(e) =>
                                updateSelectedSection({
                                  content: { ...selectedSection.content, mobile_image_url: e.target.value },
                                })
                              }
                              placeholder="/api/media/..."
                              className="flex-1 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white"
                            />
                            <button
                              type="button"
                              onClick={() => setMediaTarget({ field: "mobile_image_url" })}
                              className="rounded-xl border border-white/15 px-3 py-2 text-xs hover:border-[#2bffff]"
                            >
                              <ImageIcon size={14} />
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Design Controls */}
                  <div className="border-t border-white/10 pt-3 space-y-2.5">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-white/45">Design & Layout</p>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[10px] text-white/55">Background Color</label>
                        <input
                          value={selectedSection.design?.background_color || ""}
                          onChange={(e) =>
                            updateSelectedSection({
                              design: { ...selectedSection.design, background_color: e.target.value },
                            })
                          }
                          placeholder="#7D80DC"
                          className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-xs text-white"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-white/55">Text Color</label>
                        <input
                          value={selectedSection.design?.text_color || ""}
                          onChange={(e) =>
                            updateSelectedSection({
                              design: { ...selectedSection.design, text_color: e.target.value },
                            })
                          }
                          placeholder="#ffffff"
                          className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-xs text-white"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-white/55">Alignment</label>
                        <select
                          value={selectedSection.design?.text_alignment || "left"}
                          onChange={(e) =>
                            updateSelectedSection({
                              design: { ...selectedSection.design, text_alignment: e.target.value as any },
                            })
                          }
                          className="mt-1 w-full rounded-xl border border-white/10 bg-[#0b1215] px-2.5 py-1.5 text-xs text-white"
                        >
                          <option value="left">Left</option>
                          <option value="center">Center</option>
                          <option value="right">Right</option>
                        </select>
                      </div>
                      <div>
                        <label className="text-[10px] text-white/55">Padding</label>
                        <select
                          value={selectedSection.design?.padding || "normal"}
                          onChange={(e) =>
                            updateSelectedSection({
                              design: { ...selectedSection.design, padding: e.target.value as any },
                            })
                          }
                          className="mt-1 w-full rounded-xl border border-white/10 bg-[#0b1215] px-2.5 py-1.5 text-xs text-white"
                        >
                          <option value="compact">Compact</option>
                          <option value="normal">Normal</option>
                          <option value="spacious">Spacious</option>
                        </select>
                      </div>
                    </div>

                    <div className="pt-1">
                      <p className="text-[10px] text-white/55 mb-1.5">Device Visibility</p>
                      <div className="flex gap-2">
                        {(["desktop", "tablet", "mobile"] as const).map((dev) => (
                          <label key={dev} className="flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1 text-[11px] capitalize">
                            <input
                              type="checkbox"
                              checked={selectedSection.visibility?.[dev] ?? true}
                              onChange={(e) =>
                                updateSelectedSection({
                                  visibility: { ...selectedSection.visibility, [dev]: e.target.checked },
                                })
                              }
                            />
                            {dev}
                          </label>
                        ))}
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 3. WEBSITE PAGES MANAGEMENT */}
      {tab === "pages" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white">Website Pages</h3>
            <button
              type="button"
              onClick={() => setShowNewPage((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#2bffff] px-4 py-2 text-xs font-bold text-black"
            >
              <Plus size={14} /> Create Page
            </button>
          </div>

          {showNewPage && (
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 grid gap-3 sm:grid-cols-2">
              <input
                placeholder="Page title (e.g., Scholarships)"
                value={newPageForm.title}
                onChange={(e) => setNewPageForm({ ...newPageForm, title: e.target.value })}
                className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white"
              />
              <input
                placeholder="Slug (optional)"
                value={newPageForm.slug}
                onChange={(e) => setNewPageForm({ ...newPageForm, slug: e.target.value })}
                className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white"
              />
              <select
                value={newPageForm.page_type}
                onChange={(e) => setNewPageForm({ ...newPageForm, page_type: e.target.value })}
                className="rounded-xl border border-white/10 bg-[#0b1215] px-3 py-2 text-xs text-white"
              >
                <option value="standard">Standard Page</option>
                <option value="landing">Landing Page</option>
                <option value="legal">Legal Page</option>
              </select>
              <input
                placeholder="Short excerpt"
                value={newPageForm.excerpt}
                onChange={(e) => setNewPageForm({ ...newPageForm, excerpt: e.target.value })}
                className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white"
              />
              <div className="sm:col-span-2 flex justify-end gap-2">
                <button onClick={() => setShowNewPage(false)} className="rounded-xl border border-white/15 px-4 py-2 text-xs">
                  Cancel
                </button>
                <button
                  onClick={async () => {
                    try {
                      await cmsApi("admin/pages/", { method: "POST", body: JSON.stringify(newPageForm) });
                      setNewPageForm({ title: "", slug: "", page_type: "standard", excerpt: "" });
                      setShowNewPage(false);
                      notify("ok", "Page created as draft.");
                      void loadPages();
                    } catch (e) {
                      notify("err", e instanceof Error ? e.message : "Failed to create page");
                    }
                  }}
                  className="rounded-xl bg-[#2bffff] px-4 py-2 text-xs font-bold text-black"
                >
                  Create Draft
                </button>
              </div>
            </div>
          )}

          <div className="rounded-2xl border border-white/10 bg-white/[0.03] overflow-hidden divide-y divide-white/10">
            {pages.map((p) => (
              <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-white">{p.title}</span>
                    <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] uppercase text-white/70">{p.page_type}</span>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${p.status === "published" ? "bg-emerald-500/15 text-emerald-300" : "bg-amber-500/15 text-amber-300"}`}>
                      {p.status}
                    </span>
                  </div>
                  <p className="text-[11px] text-white/45 mt-0.5">/{p.slug} · Updated {new Date(p.updated_at).toLocaleDateString()}</p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={async () => {
                      const res = await cmsApi<{ page: WebsitePage }>(`admin/pages/${p.id}/`);
                      setEditingPage(res.page);
                    }}
                    className="rounded-xl border border-white/15 px-3 py-1.5 text-xs font-semibold hover:border-[#2bffff]"
                  >
                    Edit & SEO
                  </button>
                  <button
                    onClick={async () => {
                      await cmsApi(`admin/pages/${p.id}/publish/`, { method: "POST", body: JSON.stringify({}) });
                      notify("ok", `Published ${p.title}.`);
                      void loadPages();
                    }}
                    className="rounded-xl bg-[#2bffff] px-3 py-1.5 text-xs font-bold text-black"
                  >
                    Publish
                  </button>
                </div>
              </div>
            ))}
          </div>

          {editingPage && (
            <div className="rounded-2xl border border-[#2bffff]/40 bg-white/[0.03] p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold text-white">Editing Page: {editingPage.title}</h4>
                <button onClick={() => setEditingPage(null)} className="text-xs text-white/50 hover:text-white">
                  Close
                </button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  value={editingPage.title}
                  onChange={(e) => setEditingPage({ ...editingPage, title: e.target.value })}
                  placeholder="Page title"
                  className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white"
                />
                <input
                  value={editingPage.seo_title}
                  onChange={(e) => setEditingPage({ ...editingPage, seo_title: e.target.value })}
                  placeholder="SEO Title"
                  className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white"
                />
                <textarea
                  rows={2}
                  value={editingPage.excerpt}
                  onChange={(e) => setEditingPage({ ...editingPage, excerpt: e.target.value })}
                  placeholder="Excerpt"
                  className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white"
                />
                <textarea
                  rows={2}
                  value={editingPage.seo_description}
                  onChange={(e) => setEditingPage({ ...editingPage, seo_description: e.target.value })}
                  placeholder="SEO Description"
                  className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white"
                />
              </div>
              <SerpPreview
                title={editingPage.seo_title || editingPage.title}
                description={editingPage.seo_description || editingPage.excerpt}
                slug={editingPage.slug}
              />
              <div className="flex justify-end gap-2">
                <button
                  onClick={async () => {
                    await cmsApi(`admin/pages/${editingPage.id}/submit-review/`, { method: "POST", body: JSON.stringify({}) });
                    notify("ok", "Page submitted for review.");
                    void loadPages();
                  }}
                  className="rounded-xl border border-white/15 px-4 py-2 text-xs font-semibold"
                >
                  Submit for Review
                </button>
                <button
                  onClick={async () => {
                    await cmsApi(`admin/pages/${editingPage.id}/`, {
                      method: "PATCH",
                      body: JSON.stringify({
                        title: editingPage.title,
                        excerpt: editingPage.excerpt,
                        seo_title: editingPage.seo_title,
                        seo_description: editingPage.seo_description,
                      }),
                    });
                    notify("ok", "Page draft saved.");
                    void loadPages();
                  }}
                  className="rounded-xl bg-[#2bffff] px-4 py-2 text-xs font-bold text-black"
                >
                  Save Draft
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 4. NAVIGATION MANAGER */}
      {tab === "navigation" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex gap-2">
              {menus.map((m) => (
                <button
                  key={m.id}
                  onClick={() => {
                    setActiveMenuId(m.id);
                    setMenuDraftItems(m.draft_items || []);
                  }}
                  className={`rounded-xl px-4 py-2 text-xs font-bold ${
                    activeMenuId === m.id ? "bg-[#2bffff] text-black" : "border border-white/10 text-white/65"
                  }`}
                >
                  {m.name} ({m.location})
                </button>
              ))}
            </div>
            {activeMenu && (
              <div className="flex gap-2">
                <button
                  onClick={() =>
                    setMenuDraftItems([
                      ...menuDraftItems,
                      { id: `nav-${Date.now()}`, label: "New Link", url: "/courses", icon: "", new_tab: false, visible: true, children: [] },
                    ])
                  }
                  className="rounded-xl border border-white/15 px-3.5 py-2 text-xs font-semibold"
                >
                  + Add Link
                </button>
                <button
                  onClick={async () => {
                    await cmsApi(`admin/website/menus/${activeMenu.id}/`, {
                      method: "PATCH",
                      body: JSON.stringify({ items: menuDraftItems }),
                    });
                    await cmsApi(`admin/website/menus/${activeMenu.id}/publish/`, { method: "POST" });
                    notify("ok", "Navigation menu saved & published.");
                    void loadMenus();
                  }}
                  className="rounded-xl bg-[#2bffff] px-4 py-2 text-xs font-bold text-black"
                >
                  Save & Publish Menu
                </button>
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-2.5">
            {menuDraftItems.map((item, idx) => (
              <div key={item.id} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto_auto_auto] items-center rounded-xl border border-white/10 bg-white/[0.02] p-3">
                <input
                  value={item.label}
                  onChange={(e) => {
                    const next = [...menuDraftItems];
                    next[idx] = { ...item, label: e.target.value };
                    setMenuDraftItems(next);
                  }}
                  placeholder="Label"
                  className="rounded-lg border border-white/10 bg-black/30 px-2.5 py-1.5 text-xs text-white"
                />
                <input
                  value={item.url}
                  onChange={(e) => {
                    const next = [...menuDraftItems];
                    next[idx] = { ...item, url: e.target.value };
                    setMenuDraftItems(next);
                  }}
                  placeholder="/courses or https://..."
                  className="rounded-lg border border-white/10 bg-black/30 px-2.5 py-1.5 text-xs text-white"
                />
                <label className="flex items-center gap-1.5 text-[11px] text-white/70">
                  <input
                    type="checkbox"
                    checked={item.new_tab}
                    onChange={(e) => {
                      const next = [...menuDraftItems];
                      next[idx] = { ...item, new_tab: e.target.checked };
                      setMenuDraftItems(next);
                    }}
                  />
                  New tab
                </label>
                <label className="flex items-center gap-1.5 text-[11px] text-white/70">
                  <input
                    type="checkbox"
                    checked={item.visible}
                    onChange={(e) => {
                      const next = [...menuDraftItems];
                      next[idx] = { ...item, visible: e.target.checked };
                      setMenuDraftItems(next);
                    }}
                  />
                  Visible
                </label>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      if (idx === 0) return;
                      const next = [...menuDraftItems];
                      [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                      setMenuDraftItems(next);
                    }}
                    className="p-1.5 text-white/50 hover:text-white"
                  >
                    <ArrowUp size={13} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setMenuDraftItems(menuDraftItems.filter((_, i) => i !== idx))}
                    className="p-1.5 text-rose-400 hover:bg-rose-500/10 rounded-lg"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 5. ANNOUNCEMENT MANAGER */}
      {tab === "announcements" && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-3">
            <h3 className="text-sm font-bold text-white">Create Announcement</h3>
            <div className="grid gap-3 sm:grid-cols-3">
              <input
                placeholder="Announcement message"
                value={annForm.text}
                onChange={(e) => setAnnForm({ ...annForm, text: e.target.value })}
                className="sm:col-span-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white"
              />
              <input
                type="number"
                placeholder="Priority"
                value={annForm.priority}
                onChange={(e) => setAnnForm({ ...annForm, priority: Number(e.target.value) })}
                className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white"
              />
              <input
                placeholder="CTA label (e.g. Explore courses)"
                value={annForm.cta_label}
                onChange={(e) => setAnnForm({ ...annForm, cta_label: e.target.value })}
                className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white"
              />
              <input
                placeholder="CTA URL (e.g. /courses)"
                value={annForm.cta_url}
                onChange={(e) => setAnnForm({ ...annForm, cta_url: e.target.value })}
                className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white"
              />
              <button
                type="button"
                onClick={async () => {
                  try {
                    await cmsApi("admin/website/announcements/", {
                      method: "POST",
                      body: JSON.stringify(annForm),
                    });
                    setAnnForm({ ...annForm, text: "", cta_label: "" });
                    notify("ok", "Announcement published.");
                    void loadAnnouncements();
                  } catch (e) {
                    notify("err", e instanceof Error ? e.message : "Failed to create announcement");
                  }
                }}
                className="rounded-xl bg-[#2bffff] px-4 py-2 text-xs font-bold text-black"
              >
                + Publish Announcement
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/[0.03] divide-y divide-white/10">
            {announcements.map((a) => (
              <div key={a.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div>
                  <p className="text-xs font-bold text-white">{a.text}</p>
                  <p className="text-[11px] text-white/45 mt-0.5">
                    CTA: {a.cta_label || "None"} ({a.cta_url || "—"}) · Priority {a.priority}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={async () => {
                      await cmsApi(`admin/website/announcements/${a.id}/`, {
                        method: "PATCH",
                        body: JSON.stringify({ is_active: !a.is_active }),
                      });
                      void loadAnnouncements();
                    }}
                    className={`rounded-xl px-3 py-1.5 text-[11px] font-bold ${
                      a.is_active ? "bg-emerald-500/15 text-emerald-300" : "bg-white/10 text-white/50"
                    }`}
                  >
                    {a.is_active ? "Active" : "Paused"}
                  </button>
                  <button
                    onClick={async () => {
                      await cmsApi(`admin/website/announcements/${a.id}/`, { method: "DELETE" });
                      notify("ok", "Announcement deleted.");
                      void loadAnnouncements();
                    }}
                    className="rounded-xl border border-rose-500/20 p-1.5 text-rose-400"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 6. FOOTER MANAGER */}
      {tab === "footer" && (
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 space-y-4">
          <h3 className="text-sm font-bold text-white">Footer Configuration</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="text-[11px] text-white/60">Footer Description</label>
              <textarea
                rows={3}
                value={webSettings.footer_text || ""}
                onChange={(e) => setWebSettings({ ...webSettings, footer_text: e.target.value })}
                className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white"
              />
            </div>
            <div>
              <label className="text-[11px] text-white/60">Copyright Text</label>
              <input
                value={webSettings.copyright_text || ""}
                onChange={(e) => setWebSettings({ ...webSettings, copyright_text: e.target.value })}
                className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white"
              />
              <label className="mt-3 flex items-center gap-2 text-xs text-white/80">
                <input
                  type="checkbox"
                  checked={Boolean(webSettings.footer_newsletter_enabled)}
                  onChange={(e) => setWebSettings({ ...webSettings, footer_newsletter_enabled: e.target.checked })}
                />
                Show Newsletter CTA in Footer
              </label>
            </div>
            <div>
              <label className="text-[11px] text-white/60">Newsletter Heading</label>
              <input
                value={webSettings.footer_newsletter_title || ""}
                onChange={(e) => setWebSettings({ ...webSettings, footer_newsletter_title: e.target.value })}
                className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white"
              />
            </div>
            <div>
              <label className="text-[11px] text-white/60">Newsletter Subcopy</label>
              <input
                value={webSettings.footer_newsletter_copy || ""}
                onChange={(e) => setWebSettings({ ...webSettings, footer_newsletter_copy: e.target.value })}
                className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white"
              />
            </div>
          </div>
          <div className="flex justify-end">
            <button
              onClick={() =>
                saveWebsiteSettings({
                  footer_text: webSettings.footer_text,
                  copyright_text: webSettings.copyright_text,
                  footer_newsletter_enabled: webSettings.footer_newsletter_enabled,
                  footer_newsletter_title: webSettings.footer_newsletter_title,
                  footer_newsletter_copy: webSettings.footer_newsletter_copy,
                })
              }
              className="rounded-xl bg-[#2bffff] px-5 py-2 text-xs font-bold text-black"
            >
              Save Footer Settings
            </button>
          </div>
        </div>
      )}

      {/* 7. CENTRALIZED SEO ENGINE */}
      {tab === "seo" && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-white">Global SEO, Domain & Robots.txt</h3>
              <div className="flex gap-2">
                <a href="/api/public/sitemap.xml" target="_blank" rel="noreferrer" className="rounded-xl border border-white/15 px-3 py-1.5 text-xs text-[#2bffff]">
                  View XML Sitemap ↗
                </a>
                <a href="/api/public/robots.txt" target="_blank" rel="noreferrer" className="rounded-xl border border-white/15 px-3 py-1.5 text-xs text-[#2bffff]">
                  View robots.txt ↗
                </a>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="text-[11px] text-white/60">Default SEO Title</label>
                <input
                  value={webSettings.default_seo_title || ""}
                  onChange={(e) => setWebSettings({ ...webSettings, default_seo_title: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="text-[11px] text-white/60">Canonical Domain</label>
                <input
                  value={webSettings.canonical_domain || ""}
                  onChange={(e) => setWebSettings({ ...webSettings, canonical_domain: e.target.value })}
                  placeholder="https://www.learnisphere.com"
                  className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="text-[11px] text-white/60">Default Meta Description</label>
                <textarea
                  rows={3}
                  value={webSettings.default_seo_description || ""}
                  onChange={(e) => setWebSettings({ ...webSettings, default_seo_description: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="text-[11px] text-white/60">robots.txt Rules</label>
                <textarea
                  rows={3}
                  value={webSettings.robots_txt_content || ""}
                  onChange={(e) => setWebSettings({ ...webSettings, robots_txt_content: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 font-mono text-[11px] text-white"
                />
              </div>
            </div>
            <SerpPreview
              title={webSettings.default_seo_title || ""}
              description={webSettings.default_seo_description || ""}
              slug="/"
            />
            <div className="flex justify-end">
              <button
                onClick={() =>
                  saveWebsiteSettings({
                    default_seo_title: webSettings.default_seo_title,
                    default_seo_description: webSettings.default_seo_description,
                    canonical_domain: webSettings.canonical_domain,
                    robots_txt_content: webSettings.robots_txt_content,
                  })
                }
                className="rounded-xl bg-[#2bffff] px-5 py-2 text-xs font-bold text-black"
              >
                Save SEO Configuration
              </button>
            </div>
          </div>

          {seoAudit && (
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 space-y-3">
              <h4 className="text-sm font-bold text-white">
                SEO Content Audit ({seoAudit.summary.indexed_urls} indexed URLs · {seoAudit.summary.missing_metadata} missing meta)
              </h4>
              <div className="divide-y divide-white/10">
                {seoAudit.items.map((item) => (
                  <div key={item.id} className="flex items-center justify-between py-2.5 text-xs">
                    <div>
                      <span className="font-semibold text-white">{item.title}</span>
                      <span className="ml-2 text-white/40">{item.slug}</span>
                    </div>
                    <span className={item.missing.length ? "text-amber-300 text-[11px]" : "text-emerald-300 text-[11px]"}>
                      {item.missing.length ? `Missing: ${item.missing.join(", ")}` : "SEO Ready"}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 8. INTEGRATIONS MANAGER */}
      {tab === "integrations" && (
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Shield size={16} className="text-[#2bffff]" />
            <h3 className="text-sm font-bold text-white">Analytics & Script Integrations (Super Admin Guarded)</h3>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[
              ["ga4_measurement_id", "Google Analytics 4 ID", "G-XXXXXXXXXX"],
              ["gtm_container_id", "Google Tag Manager ID", "GTM-XXXXXXX"],
              ["meta_pixel_id", "Meta Pixel ID", "123456789012345"],
              ["google_site_verification", "Google Search Console Verification", "verification-token"],
              ["bing_site_verification", "Bing Webmaster Verification", "verification-token"],
            ].map(([key, label, ph]) => (
              <div key={key}>
                <label className="text-[11px] text-white/60">{label}</label>
                <input
                  value={webSettings[key] || ""}
                  onChange={(e) => setWebSettings({ ...webSettings, [key]: e.target.value })}
                  placeholder={ph}
                  className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white"
                />
              </div>
            ))}
          </div>

          <div className="border-t border-white/10 pt-4 space-y-3">
            <p className="text-xs font-bold text-amber-300">Custom Script Injections (Super Admin Only)</p>
            <div className="grid gap-3 sm:grid-cols-3">
              {[
                ["custom_head_scripts", "Head Scripts"],
                ["custom_body_start_scripts", "Body Start Scripts"],
                ["custom_body_end_scripts", "Body End Scripts"],
              ].map(([key, label]) => (
                <div key={key}>
                  <label className="text-[11px] text-white/60">{label}</label>
                  <textarea
                    rows={4}
                    value={webSettings[key] || ""}
                    onChange={(e) => setWebSettings({ ...webSettings, [key]: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 font-mono text-[11px] text-white"
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="flex justify-end">
            <button
              onClick={() =>
                saveWebsiteSettings(
                  {
                    ga4_measurement_id: webSettings.ga4_measurement_id,
                    gtm_container_id: webSettings.gtm_container_id,
                    meta_pixel_id: webSettings.meta_pixel_id,
                    google_site_verification: webSettings.google_site_verification,
                    bing_site_verification: webSettings.bing_site_verification,
                    custom_head_scripts: webSettings.custom_head_scripts,
                    custom_body_start_scripts: webSettings.custom_body_start_scripts,
                    custom_body_end_scripts: webSettings.custom_body_end_scripts,
                  },
                  Boolean(webSettings.custom_head_scripts || webSettings.custom_body_start_scripts || webSettings.custom_body_end_scripts)
                )
              }
              className="rounded-xl bg-[#2bffff] px-5 py-2 text-xs font-bold text-black"
            >
              Save Integrations
            </button>
          </div>
        </div>
      )}

      {/* 9. PUBLISHING HISTORY & ROLLBACK */}
      {tab === "history" && (
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white">Website Revision History & Rollback</h3>
            <button
              onClick={() => void loadRevisions()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 px-3 py-1.5 text-xs"
            >
              <RefreshCw size={12} /> Refresh
            </button>
          </div>
          <RevisionHistoryList revisions={revisions} onRestore={handleRestoreRevision} busyId={busyRevId} />
        </div>
      )}

      <MediaPickerModal
        open={Boolean(mediaTarget)}
        onClose={() => setMediaTarget(null)}
        defaultCategory="homepage"
        onSelect={(asset: MediaAsset) => {
          if (!selectedSection || !mediaTarget) return;
          updateSelectedSection({
            content: {
              ...selectedSection.content,
              [mediaTarget.field]: asset.webp_url || asset.file_url,
            },
          });
        }}
      />
    </div>
  );
}
