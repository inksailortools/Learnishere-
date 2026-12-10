"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Check,
  ExternalLink,
  History,
  Image as ImageIcon,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";

async function getCsrfToken(): Promise<string> {
  if (typeof document !== "undefined") {
    const match = document.cookie.match(/(?:^|;\s*)csrftoken=([^;]+)/);
    if (match) return decodeURIComponent(match[1]);
  }
  const res = await fetch("/api/auth/csrf/", { credentials: "same-origin" });
  const data = (await res.json().catch(() => ({}))) as { csrfToken?: string };
  return data.csrfToken || "";
}

export async function cmsApi<T>(path: string, init?: RequestInit): Promise<T> {
  const method = (init?.method || "GET").toUpperCase();
  const headers = new Headers(init?.headers);
  if (method !== "GET" && method !== "HEAD") {
    headers.set("X-CSRFToken", await getCsrfToken());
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
  if (!res.ok) {
    throw new Error(data.detail || `Request failed (${res.status})`);
  }
  return data;
}

export type MediaAsset = {
  id: string;
  title: string;
  filename: string;
  storage_key: string;
  file_url: string;
  webp_url: string;
  category: string;
  mime_type: string;
  size_bytes: number;
  width: number;
  height: number;
  alt_text: string;
  uploaded_by: string;
  usage_count: number;
  usages: { entity_type: string; entity_id: string; entity_label: string; field_name: string }[];
  created_at: string;
};

export type CmsRevision = {
  id: string;
  entity_type: string;
  entity_id: string;
  revision_number: number;
  publication_state: string;
  change_summary: string;
  changed_by: string;
  snapshot: Record<string, unknown>;
  created_at: string;
};

export function SerpPreview({
  title,
  description,
  slug,
}: {
  title: string;
  description: string;
  slug: string;
}) {
  const displayTitle = (title || "LearnIsphere — Skills That Move Careers Forward").slice(0, 65);
  const displayDesc = (
    description || "Structured programmes, hands-on practice, and mentor guidance."
  ).slice(0, 160);
  const titleLen = (title || "").length;
  const descLen = (description || "").length;

  return (
    <div className="rounded-xl border border-white/10 bg-[#0d1117] p-4 space-y-2">
      <div className="flex items-center justify-between text-[10px] text-white/45 uppercase tracking-wider font-semibold">
        <span>SERP Preview</span>
        <span>
          Title: {titleLen}/60 · Desc: {descLen}/160
        </span>
      </div>
      <div className="space-y-1">
        <p className="text-[11px] text-emerald-400/90 truncate">
          https://www.learnisphere.com{slug.startsWith("/") ? slug : `/${slug}`}
        </p>
        <p className="text-sm font-semibold text-sky-400 leading-snug">{displayTitle}</p>
        <p className="text-xs text-white/65 leading-relaxed line-clamp-2">{displayDesc}</p>
      </div>
    </div>
  );
}

export function MediaPickerModal({
  open,
  onClose,
  onSelect,
  defaultCategory = "general",
}: {
  open: boolean;
  onClose: () => void;
  onSelect: (asset: MediaAsset) => void;
  defaultCategory?: string;
}) {
  const [items, setItems] = useState<MediaAsset[]>([]);
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setErr("");
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set("q", q.trim());
      const res = await cmsApi<{ results: MediaAsset[] }>(`admin/media/?${params.toString()}`);
      setItems(res.results || []);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to load media");
    } finally {
      setLoading(false);
    }
  }, [q]);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  const handleUpload = async (file: File) => {
    setUploading(true);
    setErr("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("category", defaultCategory);
      fd.append("title", file.name.replace(/\.[^.]+$/, ""));
      const res = await cmsApi<{ media: MediaAsset }>("admin/media/upload/", {
        method: "POST",
        body: fd,
      });
      setItems((prev) => [res.media, ...prev]);
      onSelect(res.media);
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  };

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-4xl rounded-2xl border border-white/10 bg-[#0b1215] shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-2">
            <ImageIcon size={18} className="text-[#2bffff]" />
            <h3 className="text-sm font-bold">Select or Upload Media Asset</h3>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-white/60 hover:bg-white/10">
            <X size={16} />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3 border-b border-white/10 px-5 py-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search size={14} className="absolute left-3 top-2.5 text-white/40" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search media by filename or alt text..."
              className="w-full rounded-xl border border-white/10 bg-white/[0.04] py-2 pl-9 pr-3 text-xs outline-none"
            />
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[#2bffff] px-4 py-2 text-xs font-bold text-black hover:opacity-90">
            <Upload size={14} />
            {uploading ? "Uploading..." : "Upload Image"}
            <input
              type="file"
              accept="image/*"
              className="hidden"
              disabled={uploading}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleUpload(f);
              }}
            />
          </label>
        </div>

        {err && <p className="px-5 py-2 text-xs text-rose-400">{err}</p>}

        <div className="flex-1 overflow-y-auto p-5">
          {loading ? (
            <p className="text-center text-xs text-white/50 py-10">Loading media library...</p>
          ) : items.length === 0 ? (
            <p className="text-center text-xs text-white/50 py-10">
              No media assets found. Upload an image above to get started.
            </p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {items.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    onSelect(m);
                    onClose();
                  }}
                  className="group relative overflow-hidden rounded-xl border border-white/10 bg-white/[0.03] text-left hover:border-[#2bffff] transition"
                >
                  <div className="aspect-video w-full bg-black/40 overflow-hidden">
                    <img
                      src={m.webp_url || m.file_url}
                      alt={m.alt_text || m.title}
                      className="h-full w-full object-cover group-hover:scale-105 transition-transform"
                    />
                  </div>
                  <div className="p-2.5">
                    <p className="truncate text-[11px] font-semibold text-white">{m.title}</p>
                    <p className="text-[10px] text-white/40">
                      {m.width ? `${m.width}×${m.height} · ` : ""}
                      {Math.round(m.size_bytes / 1024)} KB
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function RevisionHistoryList({
  revisions,
  onRestore,
  busyId,
}: {
  revisions: CmsRevision[];
  onRestore: (rev: CmsRevision) => void;
  busyId?: string | null;
}) {
  if (!revisions.length) {
    return (
      <div className="rounded-xl border border-white/10 bg-white/[0.02] p-6 text-center text-xs text-white/45">
        No revisions recorded yet.
      </div>
    );
  }
  return (
    <div className="space-y-2.5">
      {revisions.map((r) => (
        <div
          key={r.id}
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3"
        >
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <History size={13} className="text-[#2bffff]" />
              <span className="text-xs font-bold text-white">
                Revision #{r.revision_number}
              </span>
              <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] uppercase tracking-wider text-white/75">
                {r.publication_state}
              </span>
            </div>
            <p className="text-[11px] text-white/60">{r.change_summary}</p>
            <p className="text-[10px] text-white/40">
              By {r.changed_by} · {new Date(r.created_at).toLocaleString()}
            </p>
          </div>
          <button
            type="button"
            disabled={busyId === r.id}
            onClick={() => onRestore(r)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.05] px-3 py-1.5 text-[11px] font-semibold text-white hover:border-[#2bffff] hover:text-[#2bffff] disabled:opacity-50"
          >
            <RotateCcw size={12} />
            {busyId === r.id ? "Restoring..." : "Restore"}
          </button>
        </div>
      ))}
    </div>
  );
}
