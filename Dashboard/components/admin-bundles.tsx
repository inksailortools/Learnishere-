"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Archive,
  ArrowDown,
  ArrowUp,
  BarChart3,
  CalendarClock,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  Eye,
  Globe2,
  GripVertical,
  Image as ImageIcon,
  Layers,
  Package,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Star,
  Tag,
  Trash2,
  Upload,
  X,
} from "lucide-react";

async function csrf(): Promise<string> {
  if (typeof document !== "undefined") {
    const match = document.cookie.match(/(?:^|;\s*)csrftoken=([^;]+)/);
    if (match) return decodeURIComponent(match[1]);
  }
  const res = await fetch("/api/auth/csrf/", { credentials: "same-origin" });
  const data = (await res.json().catch(() => ({}))) as { csrfToken?: string };
  return data.csrfToken || "";
}

async function bundleApi<T>(path: string, init?: RequestInit): Promise<T> {
  const method = (init?.method || "GET").toUpperCase();
  const headers = new Headers(init?.headers);
  if (method !== "GET" && method !== "HEAD") {
    headers.set("X-CSRFToken", await csrf());
    if (init?.body && !(typeof FormData !== "undefined" && init.body instanceof FormData)) {
      headers.set("Content-Type", "application/json");
    }
  }
  const res = await fetch(`/api/${path}`, {
    ...init,
    method,
    headers,
    credentials: "same-origin",
  });
  const data = (await res.json().catch(() => ({}))) as T & { detail?: string };
  if (!res.ok) throw new Error(data.detail || "Bundle request failed.");
  return data;
}

function toSlug(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function formatInr(val: string | number | null | undefined): string {
  const num = Number(val || 0);
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: num % 1 === 0 ? 0 : 2,
  }).format(num);
}

export type BundleCourseItem = {
  id: number;
  slug: string;
  title: string;
  category: string;
  instructor_name: string;
  cover_image_url: string;
  description?: string;
  published: boolean;
  available: boolean;
  purchase_eligible: boolean;
  eligible: boolean;
  individual_price: string | null;
  currency: string;
  display_order?: number;
};

export type BundleRecord = {
  id: number;
  name: string;
  slug: string;
  previous_slugs: string[];
  short_description: string;
  full_description: string;
  thumbnail_url: string;
  banner_image_url: string;
  badge_label: string;
  display_order: number;
  status: "draft" | "published" | "scheduled" | "unpublished" | "archived";
  featured: boolean;
  scheduled_publish_at: string | null;
  published_at: string | null;
  offer_starts_at: string | null;
  offer_ends_at: string | null;
  allow_higher_than_individual: boolean;
  original_total: string;
  bundle_price: string | null;
  promotional_price: string | null;
  selling_price: string | null;
  offer_active: boolean;
  discount_amount: string;
  discount_percent: number;
  currency: string;
  courses_count: number;
  eligible_courses_count: number;
  courses: BundleCourseItem[];
  sales_count: number;
  revenue_total: string;
  can_publish: boolean;
  publish_issues: string[];
  seo_title: string;
  seo_description: string;
  seo_focus_keyword: string;
  canonical_url: string;
  og_title: string;
  og_description: string;
  og_image_url: string;
  created_at: string;
  updated_at: string;
};

type BundleAnalytics = {
  bundle_id: number;
  bundle_name: string;
  currency: string;
  total_purchases: number;
  successful_purchases: number;
  pending_purchases: number;
  failed_payments: number;
  refunds_count: number;
  refunded_amount: string;
  gross_revenue: string;
  net_revenue: string;
  total_students: number;
  popular_courses: { course_id: number; title: string; purchases: number }[];
  sales_over_time: { date: string; orders: number; revenue: string }[];
};

const STATUS_BADGES: Record<BundleRecord["status"], { label: string; cls: string }> = {
  published: { label: "Published", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  draft: { label: "Draft", cls: "bg-slate-100 text-slate-700 border-slate-200" },
  scheduled: { label: "Scheduled", cls: "bg-amber-50 text-amber-700 border-amber-200" },
  unpublished: { label: "Unpublished", cls: "bg-orange-50 text-orange-700 border-orange-200" },
  archived: { label: "Archived", cls: "bg-zinc-100 text-zinc-600 border-zinc-200" },
};

const BADGE_PRESETS = ["Best Value", "Bestseller", "Beginner Friendly", "Career Bundle", "Limited Offer"];

export function AdminBundlesPage() {
  const [rows, setRows] = useState<BundleRecord[]>([]);
  const [kpis, setKpis] = useState({
    total_bundles: 0,
    published_bundles: 0,
    draft_bundles: 0,
    scheduled_bundles: 0,
    archived_bundles: 0,
    total_bundle_sales: 0,
    total_bundle_revenue: "0.00",
  });
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [statusTab, setStatusTab] = useState<string>("all");
  const [sort, setSort] = useState("updated");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState("");
  const [err, setErr] = useState("");

  const [builderOpen, setBuilderOpen] = useState(false);
  const [editing, setEditing] = useState<BundleRecord | null>(null);
  const [analyticsTarget, setAnalyticsTarget] = useState<BundleRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<BundleRecord | null>(null);
  const [deleteErr, setDeleteErr] = useState("");

  const load = useCallback(() => {
    setLoading(true);
    setErr("");
    const params = new URLSearchParams({ page: String(page), page_size: "12", sort });
    if (q.trim()) params.set("q", q.trim());
    if (statusTab !== "all") params.set("status", statusTab);
    if (dateFrom) params.set("date_from", dateFrom);
    if (dateTo) params.set("date_to", dateTo);
    bundleApi<{
      kpis: typeof kpis;
      total: number;
      results: BundleRecord[];
    }>(`admin/bundles/?${params.toString()}`)
      .then((res) => {
        setKpis(res.kpis || kpis);
        setTotal(res.total || 0);
        setRows(res.results || []);
      })
      .catch((e: unknown) => setErr(e instanceof Error ? e.message : "Could not load course bundles."))
      .finally(() => setLoading(false));
  }, [page, q, statusTab, sort, dateFrom, dateTo]);

  useEffect(() => {
    load();
  }, [load]);

  const handleDuplicate = async (b: BundleRecord) => {
    setNotice("");
    setErr("");
    try {
      const res = await bundleApi<{ bundle: BundleRecord }>(`admin/bundles/${b.id}/duplicate/`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      setNotice(`Duplicated "${b.name}" as draft "${res.bundle.name}".`);
      load();
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Failed to duplicate bundle.");
    }
  };

  const handlePublishToggle = async (b: BundleRecord) => {
    setNotice("");
    setErr("");
    try {
      if (b.status === "published") {
        await bundleApi(`admin/bundles/${b.id}/unpublish/`, { method: "POST", body: JSON.stringify({}) });
        setNotice(`"${b.name}" unpublished.`);
      } else {
        await bundleApi(`admin/bundles/${b.id}/publish/`, { method: "POST", body: JSON.stringify({}) });
        setNotice(`"${b.name}" published and live on the public catalogue.`);
      }
      load();
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Status update failed.");
    }
  };

  const handleArchive = async (b: BundleRecord) => {
    setNotice("");
    setErr("");
    try {
      await bundleApi(`admin/bundles/${b.id}/archive/`, { method: "POST", body: JSON.stringify({}) });
      setNotice(`"${b.name}" archived.`);
      setDeleteTarget(null);
      load();
    } catch (e: unknown) {
      setDeleteErr(e instanceof Error ? e.message : "Could not archive bundle.");
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleteErr("");
    try {
      await bundleApi(`admin/bundles/${deleteTarget.id}/`, { method: "DELETE" });
      setNotice(`Bundle "${deleteTarget.name}" permanently deleted.`);
      setDeleteTarget(null);
      load();
    } catch (e: unknown) {
      setDeleteErr(e instanceof Error ? e.message : "Could not delete bundle.");
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / 12));

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Course Bundles</h1>
          <p className="mt-1 text-sm text-slate-500">
            Create, manage and sell curated learning packages with flexible pricing and Razorpay checkout.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={load}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 shadow-xs transition hover:bg-slate-50"
          >
            <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => {
              setEditing(null);
              setBuilderOpen(true);
            }}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700"
          >
            <Plus className="size-4" />
            Add New Bundle
          </button>
        </div>
      </div>

      {notice && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="size-4 shrink-0" />
            {notice}
          </span>
          <button type="button" onClick={() => setNotice("")} className="text-emerald-700 hover:text-emerald-900">
            <X className="size-4" />
          </button>
        </div>
      )}

      {err && (
        <div className="flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <span className="flex items-center gap-2">
            <AlertTriangle className="size-4 shrink-0" />
            {err}
          </span>
          <button type="button" onClick={() => setErr("")} className="text-rose-700 hover:text-rose-900">
            <X className="size-4" />
          </button>
        </div>
      )}

      {/* Analytics KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">Total Bundles</span>
            <span className="flex size-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
              <Package className="size-4" />
            </span>
          </div>
          <div className="mt-3 text-2xl font-bold text-slate-900">{kpis.total_bundles}</div>
          <p className="mt-1 text-xs text-slate-500">
            {kpis.draft_bundles} draft · {kpis.scheduled_bundles} scheduled · {kpis.archived_bundles} archived
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">Published Bundles</span>
            <span className="flex size-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <Globe2 className="size-4" />
            </span>
          </div>
          <div className="mt-3 text-2xl font-bold text-slate-900">{kpis.published_bundles}</div>
          <p className="mt-1 text-xs text-slate-500">Live on public website & checkout</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">Total Bundle Sales</span>
            <span className="flex size-9 items-center justify-center rounded-xl bg-sky-50 text-sky-600">
              <Layers className="size-4" />
            </span>
          </div>
          <div className="mt-3 text-2xl font-bold text-slate-900">{kpis.total_bundle_sales}</div>
          <p className="mt-1 text-xs text-slate-500">Verified paid bundle orders</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">Bundle Revenue</span>
            <span className="flex size-9 items-center justify-center rounded-xl bg-violet-50 text-violet-600">
              <BarChart3 className="size-4" />
            </span>
          </div>
          <div className="mt-3 text-2xl font-bold text-slate-900">{formatInr(kpis.total_bundle_revenue)}</div>
          <p className="mt-1 text-xs text-slate-500">Net of processed refunds</p>
        </div>
      </div>

      {/* Filter Bar & Status Tabs */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: "all", label: "All Bundles", count: kpis.total_bundles },
              { id: "published", label: "Published", count: kpis.published_bundles },
              { id: "draft", label: "Drafts", count: kpis.draft_bundles },
              { id: "scheduled", label: "Scheduled", count: kpis.scheduled_bundles },
              { id: "archived", label: "Archived", count: kpis.archived_bundles },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setStatusTab(tab.id);
                  setPage(1);
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                  statusTab === tab.id
                    ? "bg-indigo-600 text-white shadow-xs"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {tab.label}
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                    statusTab === tab.id ? "bg-white/20 text-white" : "bg-white text-slate-700"
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setPage(1);
              }}
              aria-label="Updated from date"
              className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs text-slate-700"
            />
            <span className="text-xs text-slate-400">to</span>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setPage(1);
              }}
              aria-label="Updated to date"
              className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs text-slate-700"
            />
          </div>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
              placeholder="Search bundles by name, slug, badge..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none"
            />
          </div>
          <select
            value={sort}
            onChange={(e) => {
              setSort(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none"
          >
            <option value="updated">Sort: Recently Updated</option>
            <option value="name">Sort: Name (A–Z)</option>
            <option value="price_asc">Sort: Price Low to High</option>
            <option value="price_desc">Sort: Price High to Low</option>
            <option value="display_order">Sort: Display Order</option>
          </select>
        </div>
      </div>

      {/* Bundle Cards Grid */}
      {loading ? (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="h-80 animate-pulse rounded-2xl border border-slate-200 bg-slate-100" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center">
          <Package className="mx-auto size-10 text-slate-300" />
          <h3 className="mt-3 text-base font-semibold text-slate-900">No course bundles found</h3>
          <p className="mt-1 text-sm text-slate-500">
            {q || statusTab !== "all"
              ? "Try adjusting your search or filter criteria."
              : "Create your first curated course bundle to boost student enrolments and average order value."}
          </p>
          <button
            type="button"
            onClick={() => {
              setEditing(null);
              setBuilderOpen(true);
            }}
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            <Plus className="size-4" />
            Create Bundle
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {rows.map((b) => {
            const badge = STATUS_BADGES[b.status] || STATUS_BADGES.draft;
            return (
              <article
                key={b.id}
                className="group flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs transition duration-200 hover:-translate-y-0.5 hover:border-indigo-200 hover:shadow-md"
              >
                {/* Thumbnail */}
                <div className="relative h-44 w-full overflow-hidden bg-gradient-to-br from-indigo-50 via-slate-50 to-sky-50">
                  {b.thumbnail_url ? (
                    <img
                      src={b.thumbnail_url}
                      alt={b.name}
                      className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.02]"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-indigo-300">
                      <Package className="size-12" />
                    </div>
                  )}
                  <div className="absolute left-3 top-3 flex flex-wrap items-center gap-1.5">
                    <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${badge.cls}`}>
                      {badge.label}
                    </span>
                    {b.featured && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/95 px-2.5 py-0.5 text-[11px] font-semibold text-slate-900">
                        <Star className="size-3 fill-current" /> Featured
                      </span>
                    )}
                  </div>
                  {b.badge_label && (
                    <span className="absolute right-3 top-3 rounded-full bg-slate-900/80 px-2.5 py-0.5 text-[11px] font-semibold text-white backdrop-blur-xs">
                      {b.badge_label}
                    </span>
                  )}
                  {b.discount_percent > 0 && (
                    <span className="absolute bottom-3 right-3 rounded-lg bg-emerald-600 px-2 py-0.5 text-xs font-bold text-white shadow-xs">
                      Save {b.discount_percent}%
                    </span>
                  )}
                </div>

                {/* Content */}
                <div className="flex flex-1 flex-col p-5">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="line-clamp-1 text-base font-bold text-slate-900">{b.name}</h3>
                    <span className="shrink-0 rounded-lg bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                      {b.courses_count} {b.courses_count === 1 ? "Course" : "Courses"}
                    </span>
                  </div>
                  <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-slate-500">
                    {b.short_description || "No short description provided yet."}
                  </p>

                  {/* Pricing Row */}
                  <div className="mt-4 flex items-baseline gap-2 border-t border-slate-100 pt-3">
                    <span className="text-lg font-bold text-slate-900">
                      {b.selling_price ? formatInr(b.selling_price) : "Price unset"}
                    </span>
                    {Number(b.original_total) > Number(b.selling_price || 0) && (
                      <span className="text-xs text-slate-400 line-through">{formatInr(b.original_total)}</span>
                    )}
                    {b.offer_active && (
                      <span className="ml-auto rounded-md bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700">
                        Promo Active
                      </span>
                    )}
                  </div>

                  {/* Sales & Updated */}
                  <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs">
                    <div>
                      <span className="text-slate-400">Sales</span>
                      <div className="font-semibold text-slate-800">{b.sales_count} orders</div>
                    </div>
                    <div>
                      <span className="text-slate-400">Revenue</span>
                      <div className="font-semibold text-slate-800">{formatInr(b.revenue_total)}</div>
                    </div>
                  </div>

                  {b.status === "scheduled" && b.scheduled_publish_at && (
                    <div className="mt-2 flex items-center gap-1.5 text-[11px] font-medium text-amber-700">
                      <CalendarClock className="size-3.5" />
                      Scheduled: {new Date(b.scheduled_publish_at).toLocaleString()}
                    </div>
                  )}

                  <div className="mt-2 text-[11px] text-slate-400">
                    Updated {new Date(b.updated_at).toLocaleDateString()}
                  </div>

                  {/* Quick Actions */}
                  <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-3">
                    <button
                      type="button"
                      onClick={() => setAnalyticsTarget(b)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      title="View Analytics & Details"
                    >
                      <BarChart3 className="size-3.5" />
                      Analytics
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditing(b);
                        setBuilderOpen(true);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Edit3 className="size-3.5" />
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDuplicate(b)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      title="Duplicate as Draft"
                    >
                      <Copy className="size-3.5" />
                    </button>
                    {b.status !== "archived" && (
                      <button
                        type="button"
                        onClick={() => handlePublishToggle(b)}
                        className={`ml-auto rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                          b.status === "published"
                            ? "bg-amber-50 text-amber-700 hover:bg-amber-100"
                            : "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                        }`}
                      >
                        {b.status === "published" ? "Unpublish" : "Publish"}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setDeleteErr("");
                        setDeleteTarget(b);
                      }}
                      className="rounded-lg border border-rose-200 px-2 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50"
                      title="Delete or Archive"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600">
          <span>
            Showing page {page} of {totalPages} ({total} bundles)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium disabled:opacity-40"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      )}

      {/* Multi-step Bundle Builder Modal */}
      {builderOpen && (
        <BundleBuilderModal
          initial={editing}
          onClose={() => setBuilderOpen(false)}
          onSaved={(msg) => {
            setBuilderOpen(false);
            setNotice(msg);
            load();
          }}
        />
      )}

      {/* Bundle Analytics Modal */}
      {analyticsTarget && (
        <BundleAnalyticsModal bundle={analyticsTarget} onClose={() => setAnalyticsTarget(null)} />
      )}

      {/* Safe Delete / Archive Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-3">
                <div className="flex size-10 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
                  <AlertTriangle className="size-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">Delete or Archive Bundle</h3>
                  <p className="text-xs text-slate-500">{deleteTarget.name}</p>
                </div>
              </div>
              <button type="button" onClick={() => setDeleteTarget(null)} className="text-slate-400 hover:text-slate-600">
                <X className="size-5" />
              </button>
            </div>

            <div className="mt-4 space-y-2 rounded-xl bg-slate-50 p-3.5 text-xs text-slate-600">
              <p>
                <strong>Included courses:</strong> {deleteTarget.courses_count} (individual courses will never be deleted)
              </p>
              <p>
                <strong>Recorded sales:</strong> {deleteTarget.sales_count} order(s)
              </p>
            </div>

            {deleteErr && (
              <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                {deleteErr}
              </div>
            )}

            <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleArchive(deleteTarget)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-800 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-900"
              >
                <Archive className="size-3.5" />
                Archive Bundle
              </button>
              <button
                type="button"
                onClick={handleDelete}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-700"
              >
                <Trash2 className="size-3.5" />
                Delete Permanently
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// =============================================================================
// Multi-Step Bundle Builder Modal
// =============================================================================

const STEPS = [
  { id: 1, title: "Basic Info" },
  { id: 2, title: "Select Courses" },
  { id: 3, title: "Pricing & Offers" },
  { id: 4, title: "Media & Branding" },
  { id: 5, title: "SEO & Metadata" },
  { id: 6, title: "Preview & Publish" },
];

function BundleBuilderModal({
  initial,
  onClose,
  onSaved,
}: {
  initial: BundleRecord | null;
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  const [step, setStep] = useState(1);
  const [saving, setSaving] = useState(false);
  const [formErr, setFormErr] = useState("");

  // Step 1: Basic
  const [name, setName] = useState(initial?.name || "");
  const [slug, setSlug] = useState(initial?.slug || "");
  const [slugTouched, setSlugTouched] = useState(Boolean(initial));
  const [shortDesc, setShortDesc] = useState(initial?.short_description || "");
  const [fullDesc, setFullDesc] = useState(initial?.full_description || "");
  const [badgeLabel, setBadgeLabel] = useState(initial?.badge_label || "");
  const [displayOrder, setDisplayOrder] = useState(String(initial?.display_order ?? 0));
  const [featured, setFeatured] = useState(Boolean(initial?.featured));

  // Step 2: Courses
  const [selectedCourses, setSelectedCourses] = useState<BundleCourseItem[]>(initial?.courses || []);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [availCourses, setAvailCourses] = useState<BundleCourseItem[]>([]);
  const [availTotal, setAvailTotal] = useState(0);
  const [availPage, setAvailPage] = useState(1);
  const [availQ, setAvailQ] = useState("");
  const [availCat, setAvailCat] = useState("");
  const [availInst, setAvailInst] = useState("");
  const [availStatus, setAvailStatus] = useState("published");
  const [availSort, setAvailSort] = useState("title");
  const [catOptions, setCatOptions] = useState<string[]>([]);
  const [instOptions, setInstOptions] = useState<string[]>([]);
  const [coursesLoading, setCoursesLoading] = useState(false);

  // Step 3: Pricing
  const [bundlePrice, setBundlePrice] = useState(initial?.bundle_price || "");
  const [promotionalPrice, setPromotionalPrice] = useState(initial?.promotional_price || "");
  const [offerStartsAt, setOfferStartsAt] = useState(
    initial?.offer_starts_at ? initial.offer_starts_at.slice(0, 16) : "",
  );
  const [offerEndsAt, setOfferEndsAt] = useState(
    initial?.offer_ends_at ? initial.offer_ends_at.slice(0, 16) : "",
  );
  const [allowHigher, setAllowHigher] = useState(Boolean(initial?.allow_higher_than_individual));

  // Step 4: Media
  const [thumbnailUrl, setThumbnailUrl] = useState(initial?.thumbnail_url || "");
  const [bannerUrl, setBannerUrl] = useState(initial?.banner_image_url || "");
  const [uploadingField, setUploadingField] = useState<"thumb" | "banner" | null>(null);

  // Step 5: SEO
  const [seoTitle, setSeoTitle] = useState(initial?.seo_title || "");
  const [seoDesc, setSeoDesc] = useState(initial?.seo_description || "");
  const [seoKeyword, setSeoKeyword] = useState(initial?.seo_focus_keyword || "");
  const [canonicalUrl, setCanonicalUrl] = useState(initial?.canonical_url || "");
  const [ogTitle, setOgTitle] = useState(initial?.og_title || "");
  const [ogDesc, setOgDesc] = useState(initial?.og_description || "");
  const [ogImage, setOgImage] = useState(initial?.og_image_url || "");

  // Step 6: Publish mode
  const [targetStatus, setTargetStatus] = useState<BundleRecord["status"]>(initial?.status || "draft");
  const [scheduledAt, setScheduledAt] = useState(
    initial?.scheduled_publish_at ? initial.scheduled_publish_at.slice(0, 16) : "",
  );

  const loadAvailableCourses = useCallback(() => {
    setCoursesLoading(true);
    const params = new URLSearchParams({
      page: String(availPage),
      page_size: "12",
      status: availStatus,
      sort: availSort,
    });
    if (availQ.trim()) params.set("q", availQ.trim());
    if (availCat) params.set("category", availCat);
    if (availInst) params.set("instructor", availInst);
    bundleApi<{
      total: number;
      categories: string[];
      instructors: string[];
      results: BundleCourseItem[];
    }>(`admin/bundles/available-courses/?${params.toString()}`)
      .then((res) => {
        setAvailTotal(res.total || 0);
        setCatOptions(res.categories || []);
        setInstOptions(res.instructors || []);
        setAvailCourses(res.results || []);
      })
      .catch(() => {})
      .finally(() => setCoursesLoading(false));
  }, [availPage, availQ, availCat, availInst, availStatus, availSort]);

  useEffect(() => {
    loadAvailableCourses();
  }, [loadAvailableCourses]);

  const originalTotal = useMemo(
    () =>
      selectedCourses.reduce(
        (sum, c) => sum + (c.eligible && c.individual_price ? Number(c.individual_price) : 0),
        0,
      ),
    [selectedCourses],
  );
  const effectivePrice = Number(promotionalPrice || bundlePrice || 0);
  const savingsAmount = Math.max(0, originalTotal - effectivePrice);
  const savingsPct = originalTotal > 0 && effectivePrice > 0 ? Math.round((savingsAmount / originalTotal) * 100) : 0;

  const toggleCourse = (c: BundleCourseItem) => {
    setSelectedCourses((prev) => {
      if (prev.some((x) => x.id === c.id)) {
        return prev.filter((x) => x.id !== c.id);
      }
      return [...prev, c];
    });
  };

  const moveCourse = (index: number, dir: -1 | 1) => {
    setSelectedCourses((prev) => {
      const next = [...prev];
      const target = index + dir;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const handleUpload = async (file: File, target: "thumb" | "banner") => {
    setUploadingField(target);
    setFormErr("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await bundleApi<{ url: string }>("admin/bundles/upload-image/", {
        method: "POST",
        body: fd,
      });
      if (target === "thumb") setThumbnailUrl(res.url);
      else setBannerUrl(res.url);
    } catch (e: unknown) {
      setFormErr(e instanceof Error ? e.message : "Image upload failed.");
    } finally {
      setUploadingField(null);
    }
  };

  const handleSave = async (overrideStatus?: BundleRecord["status"]) => {
    setFormErr("");
    if (!name.trim()) {
      setFormErr("Bundle name is required.");
      setStep(1);
      return;
    }
    const finalSlug = (slug || toSlug(name)).trim();
    if (!finalSlug) {
      setFormErr("A valid URL slug is required.");
      setStep(1);
      return;
    }

    const finalStatus = overrideStatus || targetStatus;
    const payload = {
      name: name.trim(),
      slug: finalSlug,
      short_description: shortDesc.trim(),
      full_description: fullDesc.trim(),
      badge_label: badgeLabel.trim(),
      display_order: Number(displayOrder || 0),
      featured,
      course_ids: selectedCourses.map((c) => c.id),
      bundle_price: bundlePrice ? bundlePrice : null,
      promotional_price: promotionalPrice ? promotionalPrice : null,
      offer_starts_at: offerStartsAt ? new Date(offerStartsAt).toISOString() : null,
      offer_ends_at: offerEndsAt ? new Date(offerEndsAt).toISOString() : null,
      allow_higher_than_individual: allowHigher,
      thumbnail_url: thumbnailUrl.trim(),
      banner_image_url: bannerUrl.trim(),
      seo_title: seoTitle.trim(),
      seo_description: seoDesc.trim(),
      seo_focus_keyword: seoKeyword.trim(),
      canonical_url: canonicalUrl.trim(),
      og_title: ogTitle.trim(),
      og_description: ogDesc.trim(),
      og_image_url: ogImage.trim(),
      status: finalStatus,
      scheduled_publish_at: scheduledAt ? new Date(scheduledAt).toISOString() : null,
    };

    setSaving(true);
    try {
      if (initial) {
        await bundleApi(`admin/bundles/${initial.id}/`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        onSaved(`Updated bundle "${name.trim()}".`);
      } else {
        await bundleApi("admin/bundles/", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        onSaved(`Created bundle "${name.trim()}".`);
      }
    } catch (e: unknown) {
      setFormErr(e instanceof Error ? e.message : "Could not save bundle.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-3 sm:p-6 backdrop-blur-xs">
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              {initial ? `Edit Bundle · ${initial.name}` : "Create New Course Bundle"}
            </h2>
            <p className="text-xs text-slate-500">Step {step} of {STEPS.length}: {STEPS[step - 1].title}</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600">
            <X className="size-5" />
          </button>
        </div>

        {/* Stepper Nav */}
        <div className="flex items-center gap-1.5 overflow-x-auto border-b border-slate-100 bg-slate-50 px-6 py-3">
          {STEPS.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setStep(s.id)}
              className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                step === s.id
                  ? "bg-indigo-600 text-white shadow-xs"
                  : step > s.id
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-white text-slate-600 border border-slate-200"
              }`}
            >
              <span className="flex size-4 items-center justify-center rounded-full bg-black/10 text-[10px]">
                {step > s.id ? <Check className="size-3" /> : s.id}
              </span>
              {s.title}
            </button>
          ))}
        </div>

        {formErr && (
          <div className="mx-6 mt-4 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-800">
            <AlertTriangle className="size-4 shrink-0" />
            {formErr}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {step === 1 && (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-700">Bundle Name *</label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => {
                    const val = e.target.value;
                    setName(val);
                    if (!slugTouched) setSlug(toSlug(val));
                  }}
                  placeholder="e.g., Full-Stack Product Engineering Bundle"
                  className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">URL Slug *</label>
                <input
                  type="text"
                  value={slug}
                  onChange={(e) => {
                    setSlugTouched(true);
                    setSlug(toSlug(e.target.value));
                  }}
                  placeholder="full-stack-product-engineering"
                  className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-mono focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">Display Order</label>
                <input
                  type="number"
                  min={0}
                  value={displayOrder}
                  onChange={(e) => setDisplayOrder(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-700">Short Description</label>
                <input
                  type="text"
                  maxLength={320}
                  value={shortDesc}
                  onChange={(e) => setShortDesc(e.target.value)}
                  placeholder="One-line summary shown on bundle cards and search previews."
                  className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-700">Full Description</label>
                <textarea
                  rows={4}
                  value={fullDesc}
                  onChange={(e) => setFullDesc(e.target.value)}
                  placeholder="Describe the learning path, outcomes, and who this bundle is designed for."
                  className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">Bundle Label / Badge</label>
                <input
                  type="text"
                  value={badgeLabel}
                  onChange={(e) => setBadgeLabel(e.target.value)}
                  placeholder="Best Value"
                  className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none"
                />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {BADGE_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setBadgeLabel(preset)}
                      className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-indigo-50 hover:text-indigo-700"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-3 pt-6">
                <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-200 px-4 py-3 text-sm font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={featured}
                    onChange={(e) => setFeatured(e.target.checked)}
                    className="size-4 rounded text-indigo-600"
                  />
                  <span>Feature this bundle on public highlights</span>
                </label>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* Left: Course Picker */}
              <div className="space-y-4 lg:col-span-7">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="relative sm:col-span-2">
                    <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="search"
                      value={availQ}
                      onChange={(e) => {
                        setAvailQ(e.target.value);
                        setAvailPage(1);
                      }}
                      placeholder="Search courses by title, category, or instructor..."
                      className="w-full rounded-xl border border-slate-200 py-2 pl-9 pr-3 text-xs focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <select
                    value={availCat}
                    onChange={(e) => {
                      setAvailCat(e.target.value);
                      setAvailPage(1);
                    }}
                    className="rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-700"
                  >
                    <option value="">All Categories</option>
                    {catOptions.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                  <select
                    value={availInst}
                    onChange={(e) => {
                      setAvailInst(e.target.value);
                      setAvailPage(1);
                    }}
                    className="rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-700"
                  >
                    <option value="">All Instructors</option>
                    {instOptions.map((i) => (
                      <option key={i} value={i}>{i}</option>
                    ))}
                  </select>
                  <select
                    value={availStatus}
                    onChange={(e) => {
                      setAvailStatus(e.target.value);
                      setAvailPage(1);
                    }}
                    className="rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-700"
                  >
                    <option value="published">Published & Eligible</option>
                    <option value="all">All Courses</option>
                    <option value="draft">Drafts Only</option>
                  </select>
                  <select
                    value={availSort}
                    onChange={(e) => setAvailSort(e.target.value)}
                    className="rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-700"
                  >
                    <option value="title">Sort: Title (A–Z)</option>
                    <option value="price_asc">Sort: Price Low–High</option>
                    <option value="price_desc">Sort: Price High–Low</option>
                  </select>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {coursesLoading ? (
                    <div className="col-span-2 py-8 text-center text-xs text-slate-400">Loading courses...</div>
                  ) : availCourses.length === 0 ? (
                    <div className="col-span-2 rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-500">
                      No matching courses found.
                    </div>
                  ) : (
                    availCourses.map((c) => {
                      const picked = selectedCourses.some((x) => x.id === c.id);
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => toggleCourse(c)}
                          className={`flex items-start gap-3 rounded-xl border p-3 text-left transition ${
                            picked
                              ? "border-indigo-500 bg-indigo-50/60 ring-1 ring-indigo-500"
                              : "border-slate-200 bg-white hover:border-slate-300"
                          }`}
                        >
                          <div className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border border-slate-300 bg-white">
                            {picked && <Check className="size-3 text-indigo-600" />}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-xs font-bold text-slate-900">{c.title}</div>
                            <div className="mt-0.5 truncate text-[11px] text-slate-500">
                              {c.category} {c.instructor_name ? `· ${c.instructor_name}` : ""}
                            </div>
                            <div className="mt-1.5 flex items-center justify-between text-[11px]">
                              <span className="font-semibold text-slate-800">
                                {c.individual_price ? formatInr(c.individual_price) : "No price"}
                              </span>
                              <span className={c.eligible ? "text-emerald-600 font-medium" : "text-amber-600"}>
                                {c.eligible ? "Eligible" : c.published ? "Unavailable" : "Draft"}
                              </span>
                            </div>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>

                {availTotal > 12 && (
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>{availTotal} courses available</span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={availPage <= 1}
                        onClick={() => setAvailPage((p) => p - 1)}
                        className="rounded-lg border border-slate-200 px-2.5 py-1 disabled:opacity-40"
                      >
                        Prev
                      </button>
                      <button
                        type="button"
                        disabled={availPage * 12 >= availTotal}
                        onClick={() => setAvailPage((p) => p + 1)}
                        className="rounded-lg border border-slate-200 px-2.5 py-1 disabled:opacity-40"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Right: Selected Courses Reorder Panel */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 lg:col-span-5">
                <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">Selected Courses ({selectedCourses.length})</h4>
                    <p className="text-[11px] text-slate-500">Drag or use arrows to set learning path order</p>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] uppercase text-slate-400">Combined</span>
                    <div className="text-sm font-bold text-slate-900">{formatInr(originalTotal)}</div>
                  </div>
                </div>

                <div className="mt-3 space-y-2 max-h-96 overflow-y-auto">
                  {selectedCourses.length === 0 ? (
                    <p className="py-8 text-center text-xs text-slate-400">
                      Select courses on the left to build this bundle.
                    </p>
                  ) : (
                    selectedCourses.map((c, idx) => (
                      <div
                        key={c.id}
                        draggable
                        onDragStart={() => setDragIndex(idx)}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={() => {
                          if (dragIndex === null || dragIndex === idx) return;
                          setSelectedCourses((prev) => {
                            const next = [...prev];
                            const [moved] = next.splice(dragIndex, 1);
                            next.splice(idx, 0, moved);
                            return next;
                          });
                          setDragIndex(null);
                        }}
                        className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-2.5 text-xs shadow-2xs"
                      >
                        <GripVertical className="size-4 shrink-0 cursor-grab text-slate-300" />
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-semibold text-slate-900">{idx + 1}. {c.title}</div>
                          <div className="text-[11px] text-slate-500">
                            {c.individual_price ? formatInr(c.individual_price) : "Unpriced"} · {c.eligible ? "Eligible" : "Ineligible"}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveCourse(idx, -1)}
                          aria-label="Move up"
                          className="rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30"
                        >
                          <ArrowUp className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === selectedCourses.length - 1}
                          onClick={() => moveCourse(idx, 1)}
                          aria-label="Move down"
                          className="rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30"
                        >
                          <ArrowDown className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleCourse(c)}
                          aria-label="Remove course"
                          className="rounded p-1 text-rose-500 hover:bg-rose-50"
                        >
                          <X className="size-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="grid grid-cols-1 gap-6 md:grid-cols-12">
              <div className="space-y-4 md:col-span-7">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Bundle Selling Price (INR) *</label>
                    <input
                      type="number"
                      step="0.01"
                      min="1"
                      value={bundlePrice}
                      onChange={(e) => setBundlePrice(e.target.value)}
                      placeholder="2999.00"
                      className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Promotional Price (Optional)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="1"
                      value={promotionalPrice}
                      onChange={(e) => setPromotionalPrice(e.target.value)}
                      placeholder="2499.00"
                      className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Offer Start Date</label>
                    <input
                      type="datetime-local"
                      value={offerStartsAt}
                      onChange={(e) => setOfferStartsAt(e.target.value)}
                      className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Offer End Date</label>
                    <input
                      type="datetime-local"
                      value={offerEndsAt}
                      onChange={(e) => setOfferEndsAt(e.target.value)}
                      className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                </div>

                <label className="flex items-center gap-2.5 rounded-xl border border-slate-200 p-3 text-xs text-slate-600">
                  <input
                    type="checkbox"
                    checked={allowHigher}
                    onChange={(e) => setAllowHigher(e.target.checked)}
                    className="size-4 rounded text-indigo-600"
                  />
                  <span>Allow bundle price above individual course total (special curated pricing policy)</span>
                </label>
              </div>

              {/* Live Pricing Preview */}
              <div className="rounded-2xl border border-indigo-100 bg-indigo-50/50 p-5 md:col-span-5">
                <h4 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <Tag className="size-4 text-indigo-600" />
                  Live Pricing Breakdown
                </h4>
                <dl className="mt-4 space-y-2.5 text-sm">
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Individual Courses ({selectedCourses.length})</dt>
                    <dd className="font-semibold text-slate-800">{formatInr(originalTotal)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Effective Bundle Price</dt>
                    <dd className="font-bold text-indigo-700">{effectivePrice > 0 ? formatInr(effectivePrice) : "—"}</dd>
                  </div>
                  <div className="flex justify-between border-t border-indigo-100 pt-2.5">
                    <dt className="font-semibold text-emerald-700">Student Savings</dt>
                    <dd className="font-bold text-emerald-700">
                      {formatInr(savingsAmount)} ({savingsPct}% OFF)
                    </dd>
                  </div>
                </dl>
                <p className="mt-4 text-[11px] text-slate-500">
                  All final amounts, coupon discounts, and taxes are recalculated server-side before Razorpay order creation.
                </p>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
              <div className="space-y-3 rounded-2xl border border-slate-200 p-4">
                <label className="block text-xs font-semibold text-slate-700">Bundle Thumbnail</label>
                <div className="flex h-40 items-center justify-center overflow-hidden rounded-xl border border-dashed border-slate-300 bg-slate-50">
                  {thumbnailUrl ? (
                    <img src={thumbnailUrl} alt="Thumbnail preview" className="h-full w-full object-cover" />
                  ) : (
                    <ImageIcon className="size-8 text-slate-300" />
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                    <Upload className="size-3.5" />
                    {uploadingField === "thumb" ? "Uploading..." : "Upload Image"}
                    <input
                      type="file"
                      accept=".png,.jpg,.jpeg,.webp,.svg"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleUpload(f, "thumb");
                      }}
                    />
                  </label>
                  <input
                    type="text"
                    value={thumbnailUrl}
                    onChange={(e) => setThumbnailUrl(e.target.value)}
                    placeholder="Or paste thumbnail URL"
                    className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div className="space-y-3 rounded-2xl border border-slate-200 p-4">
                <label className="block text-xs font-semibold text-slate-700">Banner Image (Optional)</label>
                <div className="flex h-40 items-center justify-center overflow-hidden rounded-xl border border-dashed border-slate-300 bg-slate-50">
                  {bannerUrl ? (
                    <img src={bannerUrl} alt="Banner preview" className="h-full w-full object-cover" />
                  ) : (
                    <ImageIcon className="size-8 text-slate-300" />
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                    <Upload className="size-3.5" />
                    {uploadingField === "banner" ? "Uploading..." : "Upload Banner"}
                    <input
                      type="file"
                      accept=".png,.jpg,.jpeg,.webp,.svg"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleUpload(f, "banner");
                      }}
                    />
                  </label>
                  <input
                    type="text"
                    value={bannerUrl}
                    onChange={(e) => setBannerUrl(e.target.value)}
                    placeholder="Or paste banner URL"
                    className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs"
                  />
                </div>
              </div>
            </div>
          )}

          {step === 5 && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700">SEO Title</label>
                <input
                  type="text"
                  maxLength={160}
                  value={seoTitle}
                  onChange={(e) => setSeoTitle(e.target.value)}
                  placeholder={name ? `${name} | LearnIsphere` : "SEO page title"}
                  className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Focus Keyword</label>
                <input
                  type="text"
                  maxLength={120}
                  value={seoKeyword}
                  onChange={(e) => setSeoKeyword(e.target.value)}
                  placeholder="full stack bundle"
                  className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-700">Meta Description</label>
                <textarea
                  rows={2}
                  maxLength={320}
                  value={seoDesc}
                  onChange={(e) => setSeoDesc(e.target.value)}
                  placeholder={shortDesc || "Search engine meta description"}
                  className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Canonical URL</label>
                <input
                  type="text"
                  value={canonicalUrl}
                  onChange={(e) => setCanonicalUrl(e.target.value)}
                  placeholder={`/bundle/${slug || "bundle-slug"}`}
                  className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Open Graph Image URL</label>
                <input
                  type="text"
                  value={ogImage}
                  onChange={(e) => setOgImage(e.target.value)}
                  placeholder={thumbnailUrl || "OG image URL"}
                  className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">OG Title</label>
                <input
                  type="text"
                  value={ogTitle}
                  onChange={(e) => setOgTitle(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">OG Description</label>
                <input
                  type="text"
                  value={ogDesc}
                  onChange={(e) => setOgDesc(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                />
              </div>

              {/* Search Snippet Preview */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 md:col-span-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Search Result Preview
                </div>
                <div className="mt-2 text-base font-medium text-indigo-700">
                  {seoTitle || name || "Bundle Title"}
                </div>
                <div className="text-xs text-emerald-700">
                  learnisphere.com/bundle/{slug || "bundle-slug"}
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  {seoDesc || shortDesc || "Add a short or meta description to preview how this bundle appears in search results."}
                </p>
              </div>
            </div>
          )}

          {step === 6 && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* Public-style Preview Card */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-5 lg:col-span-7">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
                  <Eye className="size-3.5" />
                  Public Bundle Preview
                </div>
                <div className="mt-3 overflow-hidden rounded-2xl border border-slate-200 bg-white p-5">
                  <div className="flex flex-wrap items-center gap-2">
                    {badgeLabel && (
                      <span className="rounded-full bg-indigo-600 px-2.5 py-0.5 text-[11px] font-semibold text-white">
                        {badgeLabel}
                      </span>
                    )}
                    <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                      {selectedCourses.length} Courses Included
                    </span>
                  </div>
                  <h3 className="mt-3 text-xl font-bold text-slate-900">{name || "Untitled Bundle"}</h3>
                  <p className="mt-1 text-sm text-slate-500">{shortDesc || fullDesc || "No description yet."}</p>
                  <div className="mt-4 flex items-baseline gap-2">
                    <span className="text-2xl font-bold text-slate-900">
                      {effectivePrice > 0 ? formatInr(effectivePrice) : "Price unset"}
                    </span>
                    {originalTotal > effectivePrice && (
                      <>
                        <span className="text-sm text-slate-400 line-through">{formatInr(originalTotal)}</span>
                        <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-bold text-emerald-700">
                          Save {savingsPct}%
                        </span>
                      </>
                    )}
                  </div>
                  <div className="mt-4 border-t border-slate-100 pt-3">
                    <div className="text-xs font-semibold text-slate-700">Learning Path:</div>
                    <ul className="mt-2 space-y-1.5">
                      {selectedCourses.map((c, i) => (
                        <li key={c.id} className="flex items-center justify-between text-xs text-slate-600">
                          <span>{i + 1}. {c.title}</span>
                          <span>{c.individual_price ? formatInr(c.individual_price) : "—"}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>

              {/* Publish Options */}
              <div className="space-y-4 lg:col-span-5">
                <div className="rounded-2xl border border-slate-200 p-4 space-y-3">
                  <h4 className="text-sm font-bold text-slate-900">Publication Status</h4>
                  <select
                    value={targetStatus}
                    onChange={(e) => setTargetStatus(e.target.value as BundleRecord["status"])}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  >
                    <option value="draft">Save as Draft</option>
                    <option value="published">Publish Immediately</option>
                    <option value="scheduled">Schedule Publication</option>
                    <option value="unpublished">Unpublished</option>
                    <option value="archived">Archived</option>
                  </select>

                  {targetStatus === "scheduled" && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">Publish Date & Time *</label>
                      <input
                        type="datetime-local"
                        value={scheduledAt}
                        onChange={(e) => setScheduledAt(e.target.value)}
                        className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                      />
                    </div>
                  )}
                </div>

                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600 space-y-1.5">
                  <div className="font-semibold text-slate-800">Publishing Checklist</div>
                  <div>{name.trim() ? "✓" : "•"} Bundle name & URL slug</div>
                  <div>{selectedCourses.some((c) => c.eligible) ? "✓" : "•"} At least 1 eligible published course</div>
                  <div>{effectivePrice > 0 ? "✓" : "•"} Valid bundle selling price</div>
                  <div>{shortDesc.trim() || fullDesc.trim() ? "✓" : "•"} Public description</div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-6 py-4">
          <button
            type="button"
            disabled={step <= 1}
            onClick={() => setStep((s) => Math.max(1, s - 1))}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 disabled:opacity-40"
          >
            Back
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => handleSave("draft")}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
            >
              Save Draft
            </button>
            {step < STEPS.length ? (
              <button
                type="button"
                onClick={() => setStep((s) => Math.min(STEPS.length, s + 1))}
                className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                Continue
              </button>
            ) : (
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSave()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                <Sparkles className="size-3.5" />
                {saving ? "Saving..." : initial ? "Save Changes" : "Save Bundle"}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// =============================================================================
// Bundle Analytics Modal
// =============================================================================

function BundleAnalyticsModal({
  bundle,
  onClose,
}: {
  bundle: BundleRecord;
  onClose: () => void;
}) {
  const [data, setData] = useState<BundleAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const loadAnalytics = useCallback(() => {
    setLoading(true);
    setErr("");
    const params = new URLSearchParams();
    if (dateFrom) params.set("date_from", dateFrom);
    if (dateTo) params.set("date_to", dateTo);
    const qs = params.toString() ? `?${params.toString()}` : "";
    bundleApi<BundleAnalytics>(`admin/bundles/${bundle.id}/analytics/${qs}`)
      .then(setData)
      .catch((e: unknown) => setErr(e instanceof Error ? e.message : "Could not load analytics."))
      .finally(() => setLoading(false));
  }, [bundle.id, dateFrom, dateTo]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  const exportCsvUrl = `/api/admin/bundles/${bundle.id}/analytics/?export=csv${dateFrom ? `&date_from=${dateFrom}` : ""}${dateTo ? `&date_to=${dateTo}` : ""}`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <h3 className="text-lg font-bold text-slate-900">{bundle.name} · Analytics</h3>
            <p className="text-xs text-slate-500">Real-time order, revenue, refund, and student metrics</p>
          </div>
          <div className="flex items-center gap-2">
            <a
              href={exportCsvUrl}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Download className="size-3.5" />
              Export CSV
            </a>
            <button type="button" onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
              <X className="size-5" />
            </button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs"
          />
          <span className="text-xs text-slate-400">to</span>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs"
          />
        </div>

        {loading ? (
          <div className="py-12 text-center text-sm text-slate-400">Loading analytics...</div>
        ) : err ? (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800">{err}</div>
        ) : data ? (
          <div className="mt-5 space-y-6">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl bg-slate-50 p-3.5">
                <div className="text-[11px] text-slate-500">Successful Sales</div>
                <div className="mt-1 text-xl font-bold text-slate-900">{data.successful_purchases}</div>
                <div className="text-[10px] text-slate-400">of {data.total_purchases} attempts</div>
              </div>
              <div className="rounded-xl bg-slate-50 p-3.5">
                <div className="text-[11px] text-slate-500">Gross Revenue</div>
                <div className="mt-1 text-xl font-bold text-slate-900">{formatInr(data.gross_revenue)}</div>
                <div className="text-[10px] text-slate-400">Net: {formatInr(data.net_revenue)}</div>
              </div>
              <div className="rounded-xl bg-slate-50 p-3.5">
                <div className="text-[11px] text-slate-500">Pending / Failed</div>
                <div className="mt-1 text-xl font-bold text-slate-900">
                  {data.pending_purchases} / {data.failed_payments}
                </div>
                <div className="text-[10px] text-slate-400">Refunds: {data.refunds_count}</div>
              </div>
              <div className="rounded-xl bg-slate-50 p-3.5">
                <div className="text-[11px] text-slate-500">Unique Students</div>
                <div className="mt-1 text-xl font-bold text-slate-900">{data.total_students}</div>
                <div className="text-[10px] text-slate-400">Refunded: {formatInr(data.refunded_amount)}</div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-xl border border-slate-200 p-4">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">Sales Over Time</h4>
                {data.sales_over_time.length === 0 ? (
                  <p className="mt-3 text-xs text-slate-400">No sales recorded in this period.</p>
                ) : (
                  <ul className="mt-3 space-y-2">
                    {data.sales_over_time.map((row) => (
                      <li key={row.date} className="flex items-center justify-between text-xs">
                        <span className="text-slate-600">{row.date}</span>
                        <span className="font-semibold text-slate-900">
                          {row.orders} order(s) · {formatInr(row.revenue)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 p-4">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">Popular Included Courses</h4>
                {data.popular_courses.length === 0 ? (
                  <p className="mt-3 text-xs text-slate-400">No course purchase snapshots yet.</p>
                ) : (
                  <ul className="mt-3 space-y-2">
                    {data.popular_courses.map((c) => (
                      <li key={c.course_id} className="flex items-center justify-between text-xs">
                        <span className="truncate pr-2 text-slate-700">{c.title}</span>
                        <span className="shrink-0 font-semibold text-indigo-700">{c.purchases} sales</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
