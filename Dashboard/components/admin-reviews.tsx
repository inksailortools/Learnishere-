"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertOctagon,
  AlertTriangle,
  Award,
  Check,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Filter,
  MessageSquare,
  MoreHorizontal,
  RefreshCw,
  Search,
  ShieldCheck,
  Star,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  User,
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

async function api<T>(path: string, init?: RequestInit): Promise<T> {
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
  if (!res.ok) throw new Error(data.detail || "Review API request failed.");
  return data;
}

export type ReviewRecord = {
  id: number;
  course_id: number;
  course_title: string;
  course_slug: string;
  rating: number;
  title: string;
  content: string;
  status: "pending" | "approved" | "rejected" | "hidden";
  is_verified_enrollment: boolean;
  student_name: string;
  student_email: string;
  admin_notes: string;
  moderated_at: string | null;
  moderated_by: string | null;
  reports_count: number;
  created_at: string;
  updated_at: string;
  reports?: Array<{
    id: number;
    reporter_email: string;
    reason: string;
    description: string;
    status: string;
    created_at: string;
  }>;
  audit_logs?: Array<{
    action: string;
    actor: string;
    notes: string;
    created_at: string;
  }>;
};

export type ReviewOverview = {
  total_reviews: number;
  pending_reviews: number;
  approved_reviews: number;
  rejected_reviews: number;
  flagged_reviews: number;
  average_platform_rating: number;
};

export function AdminReviewsPage() {
  const [reviews, setReviews] = useState<ReviewRecord[]>([]);
  const [overview, setOverview] = useState<ReviewOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  const [statusFilter, setStatusFilter] = useState("all");
  const [ratingFilter, setRatingFilter] = useState<string>("");
  const [search, setSearch] = useState("");

  const [inspectReview, setInspectReview] = useState<ReviewRecord | null>(null);
  const [moderationNotes, setModerationNotes] = useState("");
  const [submittingModeration, setSubmittingModeration] = useState(false);

  const loadReviews = useCallback(async () => {
    setLoading(true);
    setErrorMsg("");
    try {
      const query = new URLSearchParams();
      if (statusFilter !== "all") query.set("status", statusFilter);
      if (ratingFilter) query.set("rating", ratingFilter);
      if (search) query.set("search", search);

      const res = await api<{ overview: ReviewOverview; results: ReviewRecord[] }>(`admin/reviews/?${query.toString()}`);
      setOverview(res.overview);
      setReviews(res.results || []);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load reviews.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, ratingFilter, search]);

  useEffect(() => {
    loadReviews();
  }, [loadReviews]);

  const triggerToast = (msg: string) => {
    setSuccessMsg(msg);
    setTimeout(() => setSuccessMsg(""), 3500);
  };

  const handleModerate = async (reviewId: number, action: "approve" | "reject" | "hide" | "restore", notes?: string) => {
    setSubmittingModeration(true);
    try {
      await api(`admin/reviews/${reviewId}/moderate/`, {
        method: "POST",
        body: JSON.stringify({ action, notes: notes || moderationNotes }),
      });
      triggerToast(`Review ${action}d successfully.`);
      if (inspectReview?.id === reviewId) setInspectReview(null);
      loadReviews();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : `Failed to ${action} review.`);
    } finally {
      setSubmittingModeration(false);
    }
  };

  const handleDelete = async (reviewId: number, courseTitle: string) => {
    if (!confirm(`Permanently delete review for '${courseTitle}'?`)) return;
    try {
      const res = await api<{ message: string }>(`admin/reviews/${reviewId}/delete/`, { method: "POST" });
      triggerToast(res.message);
      if (inspectReview?.id === reviewId) setInspectReview(null);
      loadReviews();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to delete review.");
    }
  };

  const openInspection = async (r: ReviewRecord) => {
    try {
      const res = await api<{ review: ReviewRecord }>(`admin/reviews/${r.id}/`);
      setInspectReview(res.review);
      setModerationNotes(res.review.admin_notes || "");
    } catch {
      setInspectReview(r);
      setModerationNotes(r.admin_notes || "");
    }
  };

  const renderStars = (rating: number) => {
    return (
      <div className="flex items-center gap-0.5">
        {[1, 2, 3, 4, 5].map((s) => (
          <Star
            key={s}
            size={13}
            className={s <= rating ? "fill-amber-400 text-amber-400" : "fill-neutral-700 text-neutral-700"}
          />
        ))}
      </div>
    );
  };

  const getStatusBadge = (status: ReviewRecord["status"]) => {
    switch (status) {
      case "approved":
        return <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold text-emerald-400 border border-emerald-500/20">Approved</span>;
      case "pending":
        return <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 text-[10px] font-bold text-amber-400 border border-amber-500/20">Pending Moderation</span>;
      case "rejected":
        return <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/10 px-2 py-0.5 text-[10px] font-bold text-rose-400 border border-rose-500/20">Rejected</span>;
      case "hidden":
        return <span className="inline-flex items-center gap-1 rounded-full bg-neutral-500/10 px-2 py-0.5 text-[10px] font-bold text-neutral-400 border border-neutral-500/20">Hidden</span>;
    }
  };

  return (
    <div className="space-y-6">
      {/* Toast */}
      {successMsg && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-950/90 px-5 py-3 text-sm font-semibold text-emerald-200 shadow-2xl backdrop-blur-md animate-in fade-in slide-in-from-bottom-3">
          <CheckCircle2 size={18} className="text-emerald-400" />
          {successMsg}
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-2xl bg-amber-500/10 text-amber-400 border border-amber-500/20">
            <MessageSquare size={20} />
          </span>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-white">Reviews & Feedback</h1>
            <p className="text-xs text-white/50">Moderate student ratings, qualitative feedback, and resolve flagged content.</p>
          </div>
        </div>

        <button
          onClick={loadReviews}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2 text-xs font-semibold text-white/70 hover:bg-white/[0.08] hover:text-white transition disabled:opacity-50"
        >
          <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
          Refresh
        </button>
      </div>

      {/* Overview Stat Cards */}
      {overview && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-4 backdrop-blur-sm">
            <p className="text-[10px] font-bold uppercase tracking-wider text-white/40">Platform Average</p>
            <div className="mt-2 flex items-center gap-2">
              <span className="text-2xl font-extrabold text-amber-400">{overview.average_platform_rating}</span>
              <div className="flex items-center gap-0.5">
                {[1, 2, 3, 4, 5].map((s) => (
                  <Star
                    key={s}
                    size={14}
                    className={s <= Math.round(overview.average_platform_rating) ? "fill-amber-400 text-amber-400" : "fill-neutral-700 text-neutral-700"}
                  />
                ))}
              </div>
            </div>
            <p className="mt-1 text-[11px] text-white/40">Across {overview.approved_reviews} published reviews</p>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-4 backdrop-blur-sm">
            <p className="text-[10px] font-bold uppercase tracking-wider text-white/40">Pending Moderation</p>
            <p className="mt-2 text-2xl font-extrabold text-amber-300">{overview.pending_reviews}</p>
            <p className="mt-1 text-[11px] text-white/40">Requires administrative decision</p>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-4 backdrop-blur-sm">
            <p className="text-[10px] font-bold uppercase tracking-wider text-white/40">Approved & Live</p>
            <p className="mt-2 text-2xl font-extrabold text-emerald-400">{overview.approved_reviews}</p>
            <p className="mt-1 text-[11px] text-white/40">Publicly visible on course pages</p>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-4 backdrop-blur-sm">
            <p className="text-[10px] font-bold uppercase tracking-wider text-white/40">Flagged / Reported</p>
            <p className="mt-2 text-2xl font-extrabold text-rose-400">{overview.flagged_reviews}</p>
            <p className="mt-1 text-[11px] text-white/40">Flagged by community learners</p>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-4 backdrop-blur-sm">
            <p className="text-[10px] font-bold uppercase tracking-wider text-white/40">Total Lifetime Reviews</p>
            <p className="mt-2 text-2xl font-extrabold text-white">{overview.total_reviews}</p>
            <p className="mt-1 text-[11px] text-white/40">{overview.rejected_reviews} rejected</p>
          </div>
        </div>
      )}

      {/* Filter and Search Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        {/* Status tabs */}
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: "all", label: "All Reviews" },
            { id: "pending", label: "Pending" },
            { id: "flagged", label: "Flagged" },
            { id: "approved", label: "Approved" },
            { id: "rejected", label: "Rejected" },
            { id: "hidden", label: "Hidden" },
          ].map((st) => (
            <button
              key={st.id}
              onClick={() => setStatusFilter(st.id)}
              className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                statusFilter === st.id
                  ? "bg-amber-500/10 text-amber-400 border border-amber-500/20"
                  : "text-white/40 hover:bg-white/[0.04] hover:text-white"
              }`}
            >
              {st.label}
            </button>
          ))}
        </div>

        {/* Rating and Search */}
        <div className="flex items-center gap-2">
          <select
            value={ratingFilter}
            onChange={(e) => setRatingFilter(e.target.value)}
            className="rounded-xl border border-white/10 bg-[#0d131f] px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
          >
            <option value="">All Ratings</option>
            <option value="5">5 Stars (★★★★★)</option>
            <option value="4">4 Stars (★★★★)</option>
            <option value="3">3 Stars (★★★)</option>
            <option value="2">2 Stars (★★)</option>
            <option value="1">1 Star (★)</option>
          </select>

          <div className="relative w-48 sm:w-60">
            <Search size={14} className="absolute left-3 top-3 text-white/30" />
            <input
              type="text"
              placeholder="Search course or student..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-white/[0.03] py-2 pl-9 pr-3 text-xs text-white placeholder-white/30 focus:border-amber-400 focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Error notification */}
      {errorMsg && (
        <div className="flex items-center gap-3 rounded-2xl border border-rose-500/20 bg-rose-500/10 p-4 text-xs font-semibold text-rose-300">
          <AlertTriangle size={16} className="shrink-0 text-rose-400" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Reviews List */}
      {loading ? (
        <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-12 text-center">
          <RefreshCw size={24} className="mx-auto animate-spin text-amber-400" />
          <p className="mt-3 text-xs text-white/50">Fetching student feedback...</p>
        </div>
      ) : reviews.length === 0 ? (
        <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-12 text-center">
          <MessageSquare size={28} className="mx-auto text-white/20" />
          <h3 className="mt-3 text-sm font-bold text-white">No reviews found</h3>
          <p className="mt-1 text-xs text-white/40">No student reviews match the active search or moderation filters.</p>
        </div>
      ) : (
        <div className="grid gap-3">
          {reviews.map((r) => (
            <div
              key={r.id}
              className="group relative flex flex-col justify-between gap-4 rounded-2xl border border-white/10 bg-white/[0.02] p-4 transition hover:border-amber-500/30 hover:bg-white/[0.03] lg:flex-row lg:items-center"
            >
              {/* Left Column: Rating, Content, Learner Info */}
              <div className="flex items-start gap-3.5">
                <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-amber-500/10 text-amber-400 border border-amber-500/20">
                  <Star size={18} className="fill-amber-400" />
                </span>

                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    {renderStars(r.rating)}
                    <span className="font-bold text-white text-xs">{r.title || "Course Review"}</span>
                    {getStatusBadge(r.status)}
                    {r.is_verified_enrollment && (
                      <span className="inline-flex items-center gap-1 rounded bg-blue-500/10 px-1.5 py-0.5 text-[10px] text-blue-400 font-semibold border border-blue-500/20">
                        <ShieldCheck size={10} /> Verified Learner
                      </span>
                    )}
                    {r.reports_count > 0 && (
                      <span className="inline-flex items-center gap-1 rounded bg-rose-500/15 px-2 py-0.5 text-[10px] text-rose-300 font-bold border border-rose-500/30 animate-pulse">
                        <AlertOctagon size={11} /> {r.reports_count} Report{r.reports_count > 1 ? "s" : ""}
                      </span>
                    )}
                  </div>

                  <p className="text-xs text-white/80 leading-relaxed max-w-2xl line-clamp-2">
                    &ldquo;{r.content}&rdquo;
                  </p>

                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-white/40 pt-1">
                    <span className="font-semibold text-white/70">{r.student_name}</span>
                    <span>({r.student_email})</span>
                    <span>·</span>
                    <span className="font-medium text-cyan-400">{r.course_title}</span>
                    <span>·</span>
                    <span>{new Date(r.created_at).toLocaleDateString()}</span>
                  </div>
                </div>
              </div>

              {/* Actions Column */}
              <div className="flex items-center gap-2 border-t border-white/5 pt-3 lg:border-t-0 lg:pt-0 shrink-0">
                {r.status === "pending" && (
                  <>
                    <button
                      onClick={() => handleModerate(r.id, "approve")}
                      title="Approve Review"
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500/15 px-3 py-1.5 text-xs font-bold text-emerald-300 hover:bg-emerald-500/25 transition border border-emerald-500/20"
                    >
                      <ThumbsUp size={13} /> Approve
                    </button>
                    <button
                      onClick={() => handleModerate(r.id, "reject")}
                      title="Reject Review"
                      className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500/15 px-3 py-1.5 text-xs font-bold text-rose-300 hover:bg-rose-500/25 transition border border-rose-500/20"
                    >
                      <ThumbsDown size={13} /> Reject
                    </button>
                  </>
                )}

                {r.status === "approved" && (
                  <button
                    onClick={() => handleModerate(r.id, "hide")}
                    title="Hide Review from Public"
                    className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-xs font-semibold text-white/70 hover:bg-white/10 hover:text-white transition"
                  >
                    <EyeOff size={13} /> Hide
                  </button>
                )}

                {r.status === "hidden" && (
                  <button
                    onClick={() => handleModerate(r.id, "restore")}
                    title="Restore Review to Public"
                    className="inline-flex items-center gap-1 rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 transition"
                  >
                    <Eye size={13} /> Restore
                  </button>
                )}

                <button
                  onClick={() => openInspection(r)}
                  title="Inspect Details"
                  className="rounded-xl border border-white/10 bg-white/[0.04] p-2 text-white/60 hover:bg-white/10 hover:text-white transition"
                >
                  <Eye size={15} />
                </button>

                <button
                  onClick={() => handleDelete(r.id, r.course_title)}
                  title="Delete Review"
                  className="rounded-xl border border-white/10 bg-white/[0.04] p-2 text-rose-400/60 hover:bg-rose-500/10 hover:text-rose-400 transition"
                >
                  <Trash2 size={15} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* INSPECT & MODERATE MODAL */}
      {inspectReview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm overflow-y-auto">
          <div className="relative w-full max-w-xl rounded-3xl border border-white/10 bg-[#0d131f] p-6 shadow-2xl my-8">
            <div className="flex items-center justify-between border-b border-white/10 pb-4">
              <div>
                <h2 className="text-base font-bold text-white">Review Moderation Details</h2>
                <p className="text-xs text-white/45">Review #{inspectReview.id} · {inspectReview.course_title}</p>
              </div>
              <button
                onClick={() => setInspectReview(null)}
                className="rounded-xl p-1.5 text-white/50 hover:bg-white/10 hover:text-white"
              >
                <X size={18} />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              {/* Student info */}
              <div className="flex items-center justify-between rounded-xl border border-white/5 bg-white/[0.02] p-3">
                <div>
                  <p className="text-xs font-bold text-white">{inspectReview.student_name}</p>
                  <p className="text-[11px] text-white/40">{inspectReview.student_email}</p>
                </div>
                <div className="flex items-center gap-2">
                  {getStatusBadge(inspectReview.status)}
                  {inspectReview.is_verified_enrollment && (
                    <span className="rounded bg-blue-500/10 px-2 py-0.5 text-[10px] text-blue-400 font-semibold">
                      Verified
                    </span>
                  )}
                </div>
              </div>

              {/* Rating & Content */}
              <div className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
                <div className="flex items-center gap-2">
                  {renderStars(inspectReview.rating)}
                  <span className="text-xs font-bold text-white">{inspectReview.rating} / 5 Stars</span>
                </div>
                {inspectReview.title && (
                  <h4 className="mt-2 text-sm font-bold text-white">{inspectReview.title}</h4>
                )}
                <p className="mt-2 text-xs text-white/80 leading-relaxed whitespace-pre-wrap">
                  {inspectReview.content}
                </p>
                <p className="mt-3 text-[10px] text-white/35">Submitted: {new Date(inspectReview.created_at).toLocaleString()}</p>
              </div>

              {/* Community Reports (if any) */}
              {inspectReview.reports && inspectReview.reports.length > 0 && (
                <div className="rounded-xl border border-rose-500/20 bg-rose-500/5 p-4">
                  <h4 className="flex items-center gap-1.5 text-xs font-bold text-rose-300">
                    <AlertOctagon size={14} /> Community Reports ({inspectReview.reports.length})
                  </h4>
                  <div className="mt-2 space-y-2">
                    {inspectReview.reports.map((rep) => (
                      <div key={rep.id} className="text-[11px] text-white/70 border-b border-rose-500/10 pb-2">
                        <span className="font-bold text-rose-400">{rep.reason}: </span>
                        <span>{rep.description || "No description provided."}</span>
                        <span className="block text-[10px] text-white/35 mt-0.5">By {rep.reporter_email} on {new Date(rep.created_at).toLocaleDateString()}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Admin Moderation Notes */}
              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">Internal Moderation Notes</label>
                <textarea
                  rows={2}
                  value={moderationNotes}
                  onChange={(e) => setModerationNotes(e.target.value)}
                  placeholder="Add notes for audit and reviewer logs..."
                  className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-white placeholder-white/30 focus:border-amber-400 focus:outline-none"
                />
              </div>
            </div>

            {/* Moderation Actions */}
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4">
              <button
                type="button"
                onClick={() => handleDelete(inspectReview.id, inspectReview.course_title)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/20 bg-rose-500/10 px-3.5 py-2 text-xs font-bold text-rose-300 hover:bg-rose-500/20"
              >
                <Trash2 size={13} /> Delete Review
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={submittingModeration}
                  onClick={() => handleModerate(inspectReview.id, "reject")}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500/20 px-3.5 py-2 text-xs font-bold text-rose-300 hover:bg-rose-500/30 disabled:opacity-50"
                >
                  <ThumbsDown size={13} /> Reject
                </button>
                <button
                  type="button"
                  disabled={submittingModeration}
                  onClick={() => handleModerate(inspectReview.id, "approve")}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-black hover:bg-emerald-400 disabled:opacity-50"
                >
                  <ThumbsUp size={13} /> Approve Review
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
