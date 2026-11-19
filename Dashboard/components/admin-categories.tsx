"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Edit3,
  Eye,
  FolderKanban,
  Globe2,
  Image as ImageIcon,
  Plus,
  RefreshCw,
  Search,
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

async function catApi<T>(path: string, init?: RequestInit): Promise<T> {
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
  if (!res.ok) throw new Error(data.detail || "Category request failed.");
  return data;
}

function toSlug(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export type CategoryRecord = {
  id: number;
  name: string;
  slug: string;
  previous_slugs: string[];
  description: string;
  image_url: string;
  icon_name: string;
  display_order: number;
  is_active: boolean;
  courses_count: number;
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

export function AdminCategoriesPage() {
  const [rows, setRows] = useState<CategoryRecord[]>([]);
  const [kpis, setKpis] = useState({
    total_categories: 0,
    active_categories: 0,
    inactive_categories: 0,
    total_assigned_courses: 0,
  });
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [sort, setSort] = useState("display_order");
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState("");
  const [err, setErr] = useState("");

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<CategoryRecord | null>(null);
  const [viewing, setViewing] = useState<CategoryRecord | null>(null);
  const [deleting, setDeleting] = useState<CategoryRecord | null>(null);
  const [reassignId, setReassignId] = useState("");
  const [deleteErr, setDeleteErr] = useState("");

  const load = useCallback(() => {
    setLoading(true);
    setErr("");
    const params = new URLSearchParams({ page: String(page), sort });
    if (q.trim()) params.set("q", q.trim());
    if (statusFilter) params.set("status", statusFilter);
    catApi<{
      kpis: typeof kpis;
      total: number;
      results: CategoryRecord[];
    }>(`admin/categories/?${params.toString()}`)
      .then((res) => {
        setKpis(res.kpis || kpis);
        setTotal(res.total || 0);
        setRows(res.results || []);
      })
      .catch((e: unknown) => setErr(e instanceof Error ? e.message : "Could not load categories."))
      .finally(() => setLoading(false));
  }, [page, q, statusFilter, sort]);

  useEffect(() => {
    const id = window.setTimeout(load, 150);
    return () => window.clearTimeout(id);
  }, [load]);

  const toggleStatus = async (cat: CategoryRecord) => {
    try {
      await catApi(`admin/categories/${cat.id}/toggle-status/`, { method: "POST" });
      setNotice(`Category "${cat.name}" ${cat.is_active ? "deactivated" : "activated"}.`);
      load();
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Could not update category status.");
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setDeleteErr("");
    if (deleting.courses_count > 0 && !reassignId) {
      setDeleteErr("Select a target active category to reassign assigned courses before deleting.");
      return;
    }
    try {
      await catApi(`admin/categories/${deleting.id}/`, {
        method: "DELETE",
        body: JSON.stringify(reassignId ? { reassign_to_id: Number(reassignId) } : {}),
      });
      setNotice(`Category "${deleting.name}" deleted safely.`);
      setDeleting(null);
      setReassignId("");
      load();
    } catch (e: unknown) {
      setDeleteErr(e instanceof Error ? e.message : "Could not delete category.");
    }
  };

  return (
    <div className="page-enter space-y-5 text-white">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#2bffff]">Catalogue Taxonomy</p>
          <h2 className="mt-1 text-2xl font-extrabold">Categories Management</h2>
          <p className="mt-1 text-xs text-white/55">
            Organize courses, manage SEO metadata, control public visibility, and safely reassign courses.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={load}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-[#051214] px-3.5 py-2.5 text-xs font-bold text-white/80 hover:bg-white/5"
          >
            <RefreshCw size={14} className={loading ? "animate-spin text-[#2bffff]" : ""} /> Refresh
          </button>
          <button
            type="button"
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#2bffff] to-[#a855f7] px-4 py-2.5 text-xs font-extrabold text-slate-950 shadow-lg"
          >
            <Plus size={15} /> Add Category
          </button>
        </div>
      </div>

      {notice && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice("")}><X size={14} /></button>
        </div>
      )}
      {err && (
        <div className="flex items-center justify-between rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
          <span>{err}</span>
          <button type="button" onClick={() => setErr("")}><X size={14} /></button>
        </div>
      )}

      {/* 4 Summary KPI Cards */}
      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        {(
          [
            ["Total Categories", kpis.total_categories, FolderKanban],
            ["Active Categories", kpis.active_categories, CheckCircle2],
            ["Inactive Categories", kpis.inactive_categories, AlertTriangle],
            ["Courses Assigned", kpis.total_assigned_courses, Globe2],
          ] as const
        ).map(([label, val, Icon]) => (
          <div key={label} className="rounded-2xl border border-white/10 bg-[#051214] p-4">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-semibold text-white/55">{label}</p>
              <Icon size={15} className="text-[#2bffff]" />
            </div>
            <p className="mt-2.5 text-2xl font-extrabold">{val}</p>
          </div>
        ))}
      </div>

      {/* Search, Filter & Sort */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-white/10 bg-[#051214] p-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search size={14} className="absolute left-3 top-3 text-white/40" />
          <input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            placeholder="Search by category name or slug..."
            className="w-full rounded-xl border border-white/15 bg-black/30 py-2 pl-9 pr-3 text-xs outline-none"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className="rounded-xl border border-white/15 bg-[#07181b] px-3 py-2 text-xs"
        >
          <option value="">All Statuses</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
        </select>
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value)}
          className="rounded-xl border border-white/15 bg-[#07181b] px-3 py-2 text-xs"
        >
          <option value="display_order">Sort: Display Order</option>
          <option value="name">Sort: Name</option>
          <option value="newest">Sort: Created Date</option>
          <option value="courses">Sort: Course Count</option>
        </select>
      </div>

      {/* Table */}
      <div className="overflow-x-auto rounded-2xl border border-white/10 bg-[#051214]">
        <table className="w-full min-w-[920px] text-left text-xs">
          <thead className="border-b border-white/10 bg-white/[.03] text-[10px] uppercase tracking-wider text-white/45">
            <tr>
              <th className="px-4 py-3">Category</th>
              <th>Slug</th>
              <th>Courses</th>
              <th>Order</th>
              <th>Status</th>
              <th>Created</th>
              <th className="px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading && rows.length === 0 ? (
              <tr><td colSpan={7} className="px-4 py-10 text-center text-white/45">Loading categories...</td></tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={7} className="px-4 py-10 text-center text-white/45">No categories match the current filters.</td></tr>
            ) : (
              rows.map((c) => (
                <tr key={c.id} className="border-b border-white/[.06] hover:bg-white/[.02]">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      {c.image_url ? (
                        <img src={c.image_url} alt={c.name} className="size-9 rounded-xl border border-white/10 object-cover" />
                      ) : (
                        <span className="grid size-9 place-items-center rounded-xl bg-[#2bffff]/15 text-[#2bffff]">
                          <FolderKanban size={15} />
                        </span>
                      )}
                      <div>
                        <p className="font-bold">{c.name}</p>
                        <p className="max-w-[260px] truncate text-[10px] text-white/45">{c.description || "No description"}</p>
                      </div>
                    </div>
                  </td>
                  <td className="font-mono text-[11px] text-white/70">/{c.slug}</td>
                  <td className="font-bold">{c.courses_count}</td>
                  <td>{c.display_order}</td>
                  <td>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                        c.is_active ? "bg-emerald-500/15 text-emerald-300" : "bg-white/10 text-white/55"
                      }`}
                    >
                      {c.is_active ? "Active" : "Inactive"}
                    </span>
                  </td>
                  <td className="text-white/55">{new Date(c.created_at).toLocaleDateString()}</td>
                  <td className="px-4 text-right">
                    <div className="inline-flex items-center gap-1">
                      <button type="button" onClick={() => setViewing(c)} title="View" className="rounded-lg p-1.5 hover:bg-white/10">
                        <Eye size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditing(c);
                          setFormOpen(true);
                        }}
                        title="Edit"
                        className="rounded-lg p-1.5 hover:bg-white/10"
                      >
                        <Edit3 size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => void toggleStatus(c)}
                        className="rounded-lg border border-white/15 px-2 py-1 text-[10px] font-bold hover:bg-white/5"
                      >
                        {c.is_active ? "Deactivate" : "Activate"}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDeleting(c);
                          setReassignId("");
                          setDeleteErr("");
                        }}
                        title="Delete"
                        className="rounded-lg p-1.5 text-rose-300 hover:bg-white/10"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {total > 15 && (
        <div className="flex items-center justify-between text-xs text-white/60">
          <span>Page {page} · {total} categories</span>
          <div className="flex gap-2">
            <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="rounded-xl border border-white/15 px-3 py-1.5 disabled:opacity-40">
              Previous
            </button>
            <button type="button" disabled={page * 15 >= total} onClick={() => setPage((p) => p + 1)} className="rounded-xl border border-white/15 px-3 py-1.5 disabled:opacity-40">
              Next
            </button>
          </div>
        </div>
      )}

      {/* ADD / EDIT MODAL */}
      {formOpen && (
        <CategoryFormModal
          initial={editing}
          onClose={() => setFormOpen(false)}
          onSaved={(msg) => {
            setFormOpen(false);
            setNotice(msg);
            load();
          }}
        />
      )}

      {/* VIEW MODAL */}
      {viewing && (
        <div className="fixed inset-0 z-[80] grid place-items-center bg-black/75 p-4 backdrop-blur-sm" onClick={() => setViewing(null)}>
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-lg rounded-3xl border border-[#2bffff]/20 bg-[#051214] p-6 text-white space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold">{viewing.name}</h3>
              <button type="button" onClick={() => setViewing(null)}><X size={16} /></button>
            </div>
            <p className="text-xs text-white/65">{viewing.description || "No description provided."}</p>
            <div className="rounded-xl border border-white/10 bg-white/[.02] p-3.5 text-xs space-y-1.5">
              <p><strong>Slug:</strong> /{viewing.slug}</p>
              <p><strong>Assigned Courses:</strong> {viewing.courses_count}</p>
              <p><strong>SEO Title:</strong> {viewing.seo_title || "—"}</p>
              <p><strong>SEO Description:</strong> {viewing.seo_description || "—"}</p>
              <p><strong>Focus Keyword:</strong> {viewing.seo_focus_keyword || "—"}</p>
            </div>
          </div>
        </div>
      )}

      {/* SAFE DELETE MODAL */}
      {deleting && (
        <div className="fixed inset-0 z-[80] grid place-items-center bg-black/75 p-4 backdrop-blur-sm" onClick={() => setDeleting(null)}>
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-md rounded-2xl border border-rose-500/30 bg-[#051214] p-6 text-white space-y-4">
            <div className="flex items-center gap-3 text-rose-300">
              <AlertTriangle size={22} />
              <h3 className="text-base font-extrabold text-white">Delete &ldquo;{deleting.name}&rdquo;?</h3>
            </div>
            {deleting.courses_count > 0 ? (
              <div className="space-y-3 text-xs">
                <p className="text-amber-200">
                  This category currently has <strong>{deleting.courses_count} course(s)</strong> assigned. Select another active category to reassign them before deletion:
                </p>
                <select
                  value={reassignId}
                  onChange={(e) => setReassignId(e.target.value)}
                  className="w-full rounded-xl border border-white/15 bg-[#07181b] px-3 py-2 text-xs"
                >
                  <option value="">Choose replacement category...</option>
                  {rows
                    .filter((r) => r.id !== deleting.id && r.is_active)
                    .map((r) => (
                      <option key={r.id} value={r.id}>{r.name}</option>
                    ))}
                </select>
              </div>
            ) : (
              <p className="text-xs text-white/65">No courses are assigned to this category. This action cannot be undone.</p>
            )}
            {deleteErr && <p className="rounded-lg bg-rose-500/15 px-3 py-2 text-xs text-rose-300">{deleteErr}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDeleting(null)} className="rounded-xl border border-white/15 px-4 py-2 text-xs font-bold">
                Cancel
              </button>
              <button type="button" onClick={() => void confirmDelete()} className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white">
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function CategoryFormModal({
  initial,
  onClose,
  onSaved,
}: {
  initial: CategoryRecord | null;
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  const [tab, setTab] = useState<"basic" | "seo">("basic");
  const [name, setName] = useState(initial?.name || "");
  const [slug, setSlug] = useState(initial?.slug || "");
  const [slugEdited, setSlugEdited] = useState(Boolean(initial));
  const [description, setDescription] = useState(initial?.description || "");
  const [imageUrl, setImageUrl] = useState(initial?.image_url || "");
  const [displayOrder, setDisplayOrder] = useState(initial?.display_order ?? 0);
  const [isActive, setIsActive] = useState(initial?.is_active ?? true);

  const [seoTitle, setSeoTitle] = useState(initial?.seo_title || "");
  const [seoDescription, setSeoDescription] = useState(initial?.seo_description || "");
  const [seoFocusKeyword, setSeoFocusKeyword] = useState(initial?.seo_focus_keyword || "");
  const [canonicalUrl, setCanonicalUrl] = useState(initial?.canonical_url || "");
  const [ogTitle, setOgTitle] = useState(initial?.og_title || "");
  const [ogDescription, setOgDescription] = useState(initial?.og_description || "");
  const [ogImageUrl, setOgImageUrl] = useState(initial?.og_image_url || "");

  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  const handleImageFile = async (file?: File | null) => {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setErr("Image must be 2 MB or less.");
      return;
    }
    setUploading(true);
    setErr("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await catApi<{ url: string }>("admin/categories/upload-image/", {
        method: "POST",
        body: fd,
      });
      setImageUrl(res.url);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Image upload failed.");
    } finally {
      setUploading(false);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    if (!name.trim()) {
      setErr("Category name is required.");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        slug: (slug.trim() || toSlug(name)).toLowerCase(),
        description: description.trim(),
        image_url: imageUrl.trim(),
        display_order: displayOrder,
        is_active: isActive,
        seo_title: seoTitle.trim(),
        seo_description: seoDescription.trim(),
        seo_focus_keyword: seoFocusKeyword.trim(),
        canonical_url: canonicalUrl.trim(),
        og_title: ogTitle.trim(),
        og_description: ogDescription.trim(),
        og_image_url: ogImageUrl.trim(),
      };
      if (initial) {
        await catApi(`admin/categories/${initial.id}/`, { method: "PATCH", body: JSON.stringify(payload) });
        onSaved(`Category "${payload.name}" updated.`);
      } else {
        await catApi("admin/categories/", { method: "POST", body: JSON.stringify(payload) });
        onSaved(`Category "${payload.name}" created.`);
      }
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Could not save category.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[80] grid place-items-center bg-black/75 p-4 backdrop-blur-sm" onClick={onClose}>
      <form
        onSubmit={submit}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-[#2bffff]/20 bg-[#051214] p-6 text-white space-y-4"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-extrabold">{initial ? "Edit Category" : "Add Category"}</h3>
          <button type="button" onClick={onClose}><X size={16} /></button>
        </div>

        <div className="flex gap-1 rounded-xl bg-white/[.04] p-1">
          <button
            type="button"
            onClick={() => setTab("basic")}
            className={`flex-1 rounded-lg py-2 text-xs font-bold ${tab === "basic" ? "bg-[#2bffff]/15 text-[#2bffff]" : "text-white/55"}`}
          >
            Basic Information
          </button>
          <button
            type="button"
            onClick={() => setTab("seo")}
            className={`flex-1 rounded-lg py-2 text-xs font-bold ${tab === "seo" ? "bg-[#2bffff]/15 text-[#2bffff]" : "text-white/55"}`}
          >
            SEO & Open Graph
          </button>
        </div>

        {err && <p className="rounded-xl bg-rose-500/15 px-3 py-2 text-xs text-rose-300">{err}</p>}

        {tab === "basic" ? (
          <div className="space-y-3 text-xs">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="text-white/60">Category Name *</span>
                <input
                  required
                  value={name}
                  onChange={(e) => {
                    const val = e.target.value;
                    setName(val);
                    if (!slugEdited) setSlug(toSlug(val));
                  }}
                  placeholder="e.g. Data Analytics"
                  className="mt-1 w-full rounded-xl border border-white/15 bg-black/30 px-3 py-2.5"
                />
              </label>
              <label className="block">
                <span className="text-white/60">URL Slug *</span>
                <input
                  required
                  value={slug}
                  onChange={(e) => {
                    setSlugEdited(true);
                    setSlug(toSlug(e.target.value));
                  }}
                  placeholder="data-analytics"
                  className="mt-1 w-full rounded-xl border border-white/15 bg-black/30 px-3 py-2.5 font-mono"
                />
              </label>
            </div>
            <label className="block">
              <span className="text-white/60">Description</span>
              <textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} className="mt-1 w-full rounded-xl border border-white/15 bg-black/30 p-3" />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="text-white/60">Image URL</span>
                <input value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} placeholder="https://..." className="mt-1 w-full rounded-xl border border-white/15 bg-black/30 px-3 py-2.5" />
              </label>
              <label className="block">
                <span className="text-white/60">Or Upload Image (PNG/JPG/WEBP/SVG)</span>
                <div className="mt-1 flex items-center gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 px-3 py-2 text-xs font-bold hover:bg-white/5">
                    <Upload size={13} /> {uploading ? "Uploading..." : "Choose File"}
                    <input type="file" accept=".png,.jpg,.jpeg,.webp,.svg" className="sr-only" onChange={(e) => void handleImageFile(e.target.files?.[0])} />
                  </label>
                  {imageUrl && <img src={imageUrl} alt="Preview" className="size-9 rounded-lg border border-white/10 object-cover" />}
                </div>
              </label>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="text-white/60">Display Order</span>
                <input type="number" min={0} value={displayOrder} onChange={(e) => setDisplayOrder(Number(e.target.value))} className="mt-1 w-full rounded-xl border border-white/15 bg-black/30 px-3 py-2.5" />
              </label>
              <label className="flex items-center justify-between rounded-xl border border-white/10 px-3 py-2.5 mt-4">
                <span>Active (visible on Public Website)</span>
                <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} className="accent-[#2bffff]" />
              </label>
            </div>
          </div>
        ) : (
          <div className="space-y-3 text-xs">
            <input value={seoTitle} onChange={(e) => setSeoTitle(e.target.value)} placeholder="SEO Title" className="w-full rounded-xl border border-white/15 bg-black/30 px-3 py-2.5" />
            <textarea rows={2} value={seoDescription} onChange={(e) => setSeoDescription(e.target.value)} placeholder="SEO Meta Description" className="w-full rounded-xl border border-white/15 bg-black/30 p-3" />
            <div className="grid gap-3 sm:grid-cols-2">
              <input value={seoFocusKeyword} onChange={(e) => setSeoFocusKeyword(e.target.value)} placeholder="SEO Focus Keyword" className="rounded-xl border border-white/15 bg-black/30 px-3 py-2.5" />
              <input value={canonicalUrl} onChange={(e) => setCanonicalUrl(e.target.value)} placeholder="Canonical URL (optional)" className="rounded-xl border border-white/15 bg-black/30 px-3 py-2.5" />
              <input value={ogTitle} onChange={(e) => setOgTitle(e.target.value)} placeholder="Open Graph Title" className="rounded-xl border border-white/15 bg-black/30 px-3 py-2.5" />
              <input value={ogImageUrl} onChange={(e) => setOgImageUrl(e.target.value)} placeholder="Open Graph Image URL" className="rounded-xl border border-white/15 bg-black/30 px-3 py-2.5" />
            </div>
            <textarea rows={2} value={ogDescription} onChange={(e) => setOgDescription(e.target.value)} placeholder="Open Graph Description" className="w-full rounded-xl border border-white/15 bg-black/30 p-3" />
          </div>
        )}

        <div className="flex justify-end gap-2 border-t border-white/10 pt-4">
          <button type="button" onClick={onClose} className="rounded-xl border border-white/15 px-4 py-2 text-xs font-bold">Cancel</button>
          <button type="submit" disabled={saving || uploading} className="rounded-xl bg-[#2bffff] px-5 py-2 text-xs font-extrabold text-black disabled:opacity-50">
            {saving ? "Saving..." : initial ? "Save Changes" : "Create Category"}
          </button>
        </div>
      </form>
    </div>
  );
}
