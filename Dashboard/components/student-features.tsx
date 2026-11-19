"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Award,
  Bell,
  BookOpen,
  Camera,
  Check,
  CheckCircle2,
  Clock3,
  Compass,
  Copy,
  Download,
  ExternalLink,
  Eye,
  Flame,
  Globe,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Mail,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Target,
  Trash2,
  Trophy,
  UserRound,
  X,
  Zap,
  type LucideIcon,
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

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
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
    throw new Error(data.detail || "The request could not be completed.");
  }
  return data;
}

function GlassCard({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`glass-card rounded-[22px] border ${className}`}>{children}</div>;
}

const iconMap: Record<string, LucideIcon> = {
  flame: Flame,
  award: Award,
  target: Target,
  zap: Zap,
  "book-open": BookOpen,
  radio: Radio,
  trophy: Trophy,
  clock: Clock3,
  compass: Compass,
};

const rarityStyle: Record<string, string> = {
  common: "bg-white/10 text-slate-300 border-white/10",
  rare: "bg-indigo-500/15 text-indigo-300 border-indigo-400/30",
  epic: "bg-purple-500/15 text-purple-300 border-purple-400/30",
  legendary: "bg-amber-400/15 text-amber-300 border-amber-400/35",
};

// ---------------------------------------------------------------------------
// 1. STUDENT ACHIEVEMENTS & BADGES
// ---------------------------------------------------------------------------

export interface AchievementItem {
  id: number;
  slug: string;
  title: string;
  description: string;
  category: string;
  category_label: string;
  criteria_type: string;
  threshold: number;
  points: number;
  rarity: string;
  icon_name: string;
  current_progress: number;
  target_value: number;
  progress_percentage: number;
  earned: boolean;
  earned_at: string | null;
}

interface AchievementsPayload {
  summary: {
    earned_count: number;
    total_count: number;
    total_points: number;
    level: number;
    level_title: string;
    next_level_points: number;
    level_progress_pct: number;
  };
  achievements: AchievementItem[];
  newly_earned?: Array<{ slug: string; title: string; description: string; points: number }>;
}

export function StudentAchievementsPage() {
  const [data, setData] = useState<AchievementsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [category, setCategory] = useState("all");

  const load = useCallback(() => {
    setLoading(true);
    setError("");
    apiFetch<AchievementsPayload>("enrollments/achievements/")
      .then((res) => setData(res))
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Could not load achievements."))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const categories = useMemo(() => {
    if (!data?.achievements) return [];
    const seen = new Map<string, string>();
    for (const item of data.achievements) {
      if (!seen.has(item.category)) seen.set(item.category, item.category_label);
    }
    return Array.from(seen.entries());
  }, [data]);

  const filtered = useMemo(() => {
    if (!data?.achievements) return [];
    if (category === "all") return data.achievements;
    if (category === "earned") return data.achievements.filter((a) => a.earned);
    if (category === "locked") return data.achievements.filter((a) => !a.earned);
    return data.achievements.filter((a) => a.category === category);
  }, [data, category]);

  if (loading) {
    return (
      <div className="page-enter space-y-5">
        <GlassCard className="p-8 text-center">
          <Loader2 size={26} className="mx-auto animate-spin text-[#2bffff]" />
          <p className="mt-3 text-xs text-white/60">Evaluating your verified learning achievements...</p>
        </GlassCard>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="page-enter space-y-5">
        <GlassCard className="p-8 text-center">
          <AlertCircle size={26} className="mx-auto text-rose-400" />
          <p className="mt-3 text-sm font-bold text-white">Unable to load achievements</p>
          <p className="mt-1 text-xs text-white/55">{error || "Please try again."}</p>
          <button
            type="button"
            onClick={load}
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white"
          >
            <RefreshCw size={14} /> Retry
          </button>
        </GlassCard>
      </div>
    );
  }

  const { summary } = data;

  return (
    <div className="page-enter space-y-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-extrabold text-white">Achievements</h2>
          <p className="mt-1 text-xs text-slate-400">
            Every milestone reflects verified lessons, streaks, quizzes, and courses you’ve completed.
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          className="inline-flex items-center gap-2 self-start rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-white/10"
        >
          <RefreshCw size={14} />
          Sync Progress
        </button>
      </div>

      {/* Existing Level & Points Banner Preserved */}
      <GlassCard className="overflow-hidden bg-[rgba(5,18,19,.86)] p-7 text-white">
        <p className="text-xs font-bold uppercase tracking-widest text-indigo-300">
          Learning level {summary.level}
        </p>
        <div className="mt-3 flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
          <div>
            <h3 className="text-3xl font-extrabold">{summary.level_title}</h3>
            <p className="mt-2 text-sm text-slate-400">
              {summary.total_points.toLocaleString()} total learning points · {summary.earned_count} of{" "}
              {summary.total_count} achievements unlocked
            </p>
          </div>
          <div className="sm:text-right">
            <p className="text-2xl font-extrabold">
              {summary.earned_count}/{summary.total_count}
            </p>
            <p className="text-[10px] text-slate-400">
              Next level at {summary.next_level_points.toLocaleString()} pts
            </p>
          </div>
        </div>
        <div className="mt-6 h-2 rounded-full bg-white/10">
          <div
            className="h-full rounded-full bg-indigo-400 transition-all duration-500"
            style={{ width: `${summary.level_progress_pct}%` }}
          />
        </div>
      </GlassCard>

      {/* Filter Pills */}
      <div className="flex flex-wrap gap-2">
        {[
          ["all", `All (${summary.total_count})`],
          ["earned", `Earned (${summary.earned_count})`],
          ["locked", `In Progress (${Math.max(0, summary.total_count - summary.earned_count)})`],
          ...categories,
        ].map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setCategory(key)}
            className={`rounded-full px-3.5 py-1.5 text-[11px] font-bold transition ${
              category === key
                ? "bg-[#2bffff]/15 text-[#2bffff] border border-[#2bffff]/40"
                : "border border-white/10 bg-white/5 text-white/60 hover:text-white"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <GlassCard className="p-8 text-center">
          <Trophy size={28} className="mx-auto text-white/30" />
          <p className="mt-3 text-sm font-bold text-white">No achievements in this filter</p>
          <p className="mt-1 text-xs text-white/50">Try switching back to All achievements.</p>
        </GlassCard>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((item) => {
            const Icon = iconMap[item.icon_name] || Award;
            return (
              <GlassCard
                key={item.id}
                className={`p-6 transition ${!item.earned ? "opacity-75" : "border-[#2bffff]/25"}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <span
                    className={`grid size-12 place-items-center rounded-2xl ${
                      item.earned ? "bg-amber-400/15 text-amber-400" : "bg-white/10 text-slate-400"
                    }`}
                  >
                    <Icon size={22} />
                  </span>
                  <div className="flex flex-col items-end gap-1">
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[9px] font-bold uppercase ${
                        rarityStyle[item.rarity] || rarityStyle.common
                      }`}
                    >
                      {item.rarity} · {item.points} pts
                    </span>
                    <span className="text-[10px] text-white/40">{item.category_label}</span>
                  </div>
                </div>
                <h3 className="mt-5 font-extrabold text-white">{item.title}</h3>
                <p className="mt-1 text-xs text-slate-400 leading-relaxed">{item.description}</p>
                <div className="mt-4">
                  <div className="flex items-center justify-between text-[10px] font-semibold">
                    <span className={item.earned ? "text-emerald-400" : "text-white/60"}>
                      {item.earned
                        ? `Earned ${item.earned_at ? new Date(item.earned_at).toLocaleDateString() : ""}`
                        : `${item.current_progress}/${item.target_value} completed`}
                    </span>
                    <span className="text-white/50">{item.progress_percentage}%</span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        item.earned ? "bg-emerald-400" : "bg-indigo-400"
                      }`}
                      style={{ width: `${item.progress_percentage}%` }}
                    />
                  </div>
                </div>
              </GlassCard>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 2. STUDENT CERTIFICATES
// ---------------------------------------------------------------------------

export interface CertificateRecord {
  id: string;
  certificate_number: string;
  verification_token: string;
  verification_url: string;
  student_name: string;
  course_id: number;
  course_slug: string;
  course_title: string;
  qualification: string;
  issuer_name: string;
  status: "pending" | "issued" | "failed" | "revoked";
  completion_date: string;
  issued_at: string | null;
  revoked_at: string | null;
  revocation_reason: string;
  generation_error: string;
  pdf_ready: boolean;
}

export function StudentCertificatesPage({ onOpenCourse }: { onOpenCourse?: (slug?: string) => void }) {
  const [certs, setCerts] = useState<CertificateRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [previewCert, setPreviewCert] = useState<CertificateRecord | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");

  const load = useCallback(() => {
    setLoading(true);
    setError("");
    apiFetch<{ count: number; results: CertificateRecord[] }>("enrollments/certificates/")
      .then((res) => setCerts(res.results || []))
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Could not load certificates."))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleDownload = async (cert: CertificateRecord, inline = false) => {
    setBusyId(cert.id);
    setNotice("");
    try {
      const res = await fetch(
        `/api/enrollments/certificates/${cert.id}/download/${inline ? "?inline=1" : ""}`,
        { credentials: "same-origin" }
      );
      const contentType = res.headers.get("content-type") || "";
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { detail?: string };
        throw new Error(errData.detail || "Could not download certificate.");
      }
      if (contentType.includes("application/json")) {
        const json = (await res.json()) as { mode?: string; url?: string; filename?: string };
        if (json.url) {
          if (inline) {
            setPreviewCert(cert);
            setPreviewUrl(json.url);
          } else {
            window.open(json.url, "_blank", "noopener,noreferrer");
          }
          return;
        }
      }
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      if (inline) {
        setPreviewCert(cert);
        setPreviewUrl(objectUrl);
      } else {
        const a = document.createElement("a");
        a.href = objectUrl;
        a.download = `LearnIsphere-${cert.certificate_number}.pdf`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(objectUrl), 10000);
      }
    } catch (err: unknown) {
      setNotice(err instanceof Error ? err.message : "Download failed.");
    } finally {
      setBusyId(null);
    }
  };

  const handleRetry = async (cert: CertificateRecord) => {
    setBusyId(cert.id);
    setNotice("");
    try {
      await apiFetch(`enrollments/certificates/${cert.id}/retry/`, { method: "POST" });
      setNotice("Certificate regenerated successfully.");
      load();
    } catch (err: unknown) {
      setNotice(err instanceof Error ? err.message : "Retry failed.");
    } finally {
      setBusyId(null);
    }
  };

  const copyVerifyLink = (cert: CertificateRecord) => {
    const url = `${window.location.origin}/verify-certificate/${cert.verification_token}`;
    navigator.clipboard?.writeText(url).then(() => {
      setCopiedId(cert.id);
      setTimeout(() => setCopiedId(null), 2000);
    });
  };

  const closePreview = () => {
    if (previewUrl && previewUrl.startsWith("blob:")) {
      URL.revokeObjectURL(previewUrl);
    }
    setPreviewUrl(null);
    setPreviewCert(null);
  };

  const issuedCount = certs.filter((c) => c.status === "issued").length;

  return (
    <div className="page-enter space-y-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-extrabold text-white">Certificates</h2>
          <p className="mt-1 text-xs text-slate-400">
            Verified credentials automatically issued upon completing course requirements.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span className="rounded-full border border-[#2bffff]/25 bg-[#2bffff]/10 px-3.5 py-1.5 text-xs font-bold text-[#2bffff]">
            {issuedCount} Earned
          </span>
          <button
            type="button"
            onClick={load}
            className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-bold text-white hover:bg-white/10"
          >
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
      </div>

      {notice && (
        <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 px-4 py-3 text-xs font-semibold text-amber-200">
          {notice}
        </div>
      )}

      {loading ? (
        <GlassCard className="p-10 text-center">
          <Loader2 size={26} className="mx-auto animate-spin text-[#2bffff]" />
          <p className="mt-3 text-xs text-white/60">Checking course completions and certificates...</p>
        </GlassCard>
      ) : error ? (
        <GlassCard className="p-8 text-center">
          <AlertCircle size={26} className="mx-auto text-rose-400" />
          <p className="mt-3 text-sm font-bold text-white">Could not load certificates</p>
          <p className="mt-1 text-xs text-white/55">{error}</p>
          <button
            type="button"
            onClick={load}
            className="mt-4 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white"
          >
            Try Again
          </button>
        </GlassCard>
      ) : certs.length === 0 ? (
        <GlassCard className="p-10 text-center">
          <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-[#2bffff]/10 text-[#2bffff]">
            <Award size={28} />
          </span>
          <h3 className="mt-4 text-lg font-extrabold text-white">No certificates earned yet</h3>
          <p className="mx-auto mt-2 max-w-md text-xs text-white/55 leading-relaxed">
            Complete all required lessons and qualifying assessments in any enrolled course to automatically unlock your verified LearnIsphere PDF certificate with a QR verification code.
          </p>
          {onOpenCourse && (
            <button
              type="button"
              onClick={() => onOpenCourse()}
              className="mt-5 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-bold text-white hover:bg-indigo-500"
            >
              Go to My Courses
            </button>
          )}
        </GlassCard>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {certs.map((cert) => (
            <GlassCard key={cert.id} className="p-6 flex flex-col justify-between">
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="grid size-11 place-items-center rounded-2xl bg-[#2bffff]/15 text-[#2bffff]">
                      <Award size={22} />
                    </span>
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-widest text-indigo-300">
                        {cert.qualification || "Certificate of Completion"}
                      </p>
                      <h3 className="mt-0.5 text-base font-extrabold text-white">{cert.course_title}</h3>
                    </div>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase ${
                      cert.status === "issued"
                        ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                        : cert.status === "revoked"
                        ? "bg-rose-500/15 text-rose-300 border border-rose-500/30"
                        : "bg-amber-500/15 text-amber-300 border border-amber-500/30"
                    }`}
                  >
                    {cert.status === "issued"
                      ? "Verified"
                      : cert.status === "revoked"
                      ? "Revoked"
                      : cert.status === "failed"
                      ? "Generation Failed"
                      : "Pending"}
                  </span>
                </div>

                <div className="mt-5 grid grid-cols-2 gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-3.5 text-xs">
                  <div>
                    <p className="text-[10px] text-white/45">Certificate ID</p>
                    <p className="mt-0.5 font-mono font-bold text-white">{cert.certificate_number}</p>
                  </div>
                  <div>
                    <p className="text-[10px] text-white/45">Issue Date</p>
                    <p className="mt-0.5 font-semibold text-white">
                      {cert.issued_at ? new Date(cert.issued_at).toLocaleDateString() : "—"}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-white/45">Recipient</p>
                    <p className="mt-0.5 font-semibold text-white">{cert.student_name}</p>
                  </div>
                  <div>
                    <p className="text-[10px] text-white/45">Issuer</p>
                    <p className="mt-0.5 font-semibold text-white">{cert.issuer_name}</p>
                  </div>
                </div>

                {cert.status === "revoked" && (
                  <p className="mt-3 rounded-lg bg-rose-500/10 px-3 py-2 text-[11px] text-rose-300">
                    Revoked: {cert.revocation_reason || "This credential is no longer valid."}
                  </p>
                )}
                {cert.status === "failed" && (
                  <p className="mt-3 rounded-lg bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                    PDF generation encountered an error: {cert.generation_error || "Temporary error"}. Retry safely below.
                  </p>
                )}
              </div>

              <div className="mt-5 flex flex-wrap items-center gap-2 pt-4 border-t border-white/10">
                {cert.status === "issued" && (
                  <>
                    <button
                      type="button"
                      disabled={busyId === cert.id}
                      onClick={() => handleDownload(cert, true)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3.5 py-2 text-xs font-bold text-white hover:bg-white/15 disabled:opacity-50"
                    >
                      <Eye size={14} /> View Certificate
                    </button>
                    <button
                      type="button"
                      disabled={busyId === cert.id}
                      onClick={() => handleDownload(cert, false)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#2bffff] px-3.5 py-2 text-xs font-bold text-slate-950 hover:brightness-110 disabled:opacity-50"
                    >
                      <Download size={14} /> Download PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => copyVerifyLink(cert)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 px-3 py-2 text-xs font-semibold text-white/75 hover:text-white"
                    >
                      {copiedId === cert.id ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
                      {copiedId === cert.id ? "Copied Link" : "Verify URL"}
                    </button>
                  </>
                )}
                {cert.status === "failed" && (
                  <button
                    type="button"
                    disabled={busyId === cert.id}
                    onClick={() => handleRetry(cert)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950"
                  >
                    <RotateCcw size={14} /> Retry PDF Generation
                  </button>
                )}
              </div>
            </GlassCard>
          ))}
        </div>
      )}

      {previewCert && previewUrl && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onClick={closePreview}
        >
          <div
            className="flex h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-[#2bffff]/25 bg-[#061315] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
              <div>
                <p className="text-xs font-bold text-white">{previewCert.course_title}</p>
                <p className="text-[10px] font-mono text-white/50">{previewCert.certificate_number}</p>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={`/verify-certificate/${previewCert.verification_token}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg border border-white/15 px-3 py-1.5 text-[11px] font-semibold text-white/80 hover:text-white"
                >
                  <ExternalLink size={12} /> Public Verification
                </a>
                <button
                  type="button"
                  onClick={closePreview}
                  className="grid size-8 place-items-center rounded-lg border border-white/15 text-white/70 hover:text-white"
                >
                  <X size={16} />
                </button>
              </div>
            </div>
            <iframe
              src={previewUrl}
              title={`Certificate ${previewCert.certificate_number}`}
              className="h-full w-full flex-1 bg-slate-950"
            />
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 3. STUDENT PROFILE & SETTINGS
// ---------------------------------------------------------------------------

export interface FullUserProfile {
  id: number;
  email: string;
  pending_email: string;
  full_name: string;
  role: "student" | "super_admin";
  is_email_verified: boolean;
  google_linked: boolean;
  has_usable_password: boolean;
  phone: string;
  country: string;
  timezone: string;
  preferred_language: string;
  bio: string;
  avatar_url: string;
  daily_goal_minutes: number;
  weekly_goal_hours: number;
  notification_preferences: Record<string, boolean>;
  email_delivery_configured: boolean;
  date_joined: string | null;
}

const TIMEZONES = [
  "Asia/Kolkata",
  "UTC",
  "America/New_York",
  "America/Los_Angeles",
  "Europe/London",
  "Europe/Berlin",
  "Asia/Dubai",
  "Asia/Singapore",
  "Australia/Sydney",
];

const LANGUAGES = ["English", "Hindi", "German", "Spanish", "French"];

export function StudentProfilePage({
  onProfileUpdated,
}: {
  onProfileUpdated?: (user: FullUserProfile) => void;
}) {
  const [user, setUser] = useState<FullUserProfile | null>(null);
  const [form, setForm] = useState({
    full_name: "",
    email: "",
    phone: "",
    country: "",
    timezone: "Asia/Kolkata",
    preferred_language: "English",
    bio: "",
    daily_goal_minutes: 30,
    weekly_goal_hours: 5,
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const fileRef = useRef<HTMLInputElement | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    setError("");
    apiFetch<{ user: FullUserProfile }>("auth/me/")
      .then((res) => {
        setUser(res.user);
        setForm({
          full_name: res.user.full_name || "",
          email: res.user.email || "",
          phone: res.user.phone || "",
          country: res.user.country || "",
          timezone: res.user.timezone || "Asia/Kolkata",
          preferred_language: res.user.preferred_language || "English",
          bio: res.user.bio || "",
          daily_goal_minutes: res.user.daily_goal_minutes || 30,
          weekly_goal_hours: res.user.weekly_goal_hours || 5,
        });
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Could not load profile."))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const hasChanges = useMemo(() => {
    if (!user) return false;
    return (
      form.full_name !== (user.full_name || "") ||
      form.email !== (user.email || "") ||
      form.phone !== (user.phone || "") ||
      form.country !== (user.country || "") ||
      form.timezone !== (user.timezone || "UTC") ||
      form.preferred_language !== (user.preferred_language || "English") ||
      form.bio !== (user.bio || "") ||
      Number(form.daily_goal_minutes) !== Number(user.daily_goal_minutes || 30) ||
      Number(form.weekly_goal_hours) !== Number(user.weekly_goal_hours || 5)
    );
  }, [user, form]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    setSuccess("");
    try {
      const res = await apiFetch<{ user: FullUserProfile; detail?: string }>("auth/me/", {
        method: "PATCH",
        body: JSON.stringify(form),
      });
      setUser(res.user);
      setSuccess(res.detail || "Profile saved.");
      onProfileUpdated?.(res.user);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not save profile.");
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    if (!user) return;
    setForm({
      full_name: user.full_name || "",
      email: user.email || "",
      phone: user.phone || "",
      country: user.country || "",
      timezone: user.timezone || "UTC",
      preferred_language: user.preferred_language || "English",
      bio: user.bio || "",
      daily_goal_minutes: user.daily_goal_minutes || 30,
      weekly_goal_hours: user.weekly_goal_hours || 5,
    });
    setError("");
    setSuccess("");
  };

  const handleAvatarUpload = async (file: File) => {
    setAvatarBusy(true);
    setError("");
    setSuccess("");
    try {
      const fd = new FormData();
      fd.append("avatar", file);
      const res = await apiFetch<{ user: FullUserProfile; detail?: string }>("auth/me/avatar/", {
        method: "POST",
        body: fd,
      });
      setUser(res.user);
      setSuccess(res.detail || "Profile photo updated.");
      onProfileUpdated?.(res.user);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Avatar upload failed.");
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleAvatarRemove = async () => {
    setAvatarBusy(true);
    setError("");
    setSuccess("");
    try {
      const res = await apiFetch<{ user: FullUserProfile; detail?: string }>("auth/me/avatar/", {
        method: "DELETE",
      });
      setUser(res.user);
      setSuccess(res.detail || "Profile photo removed.");
      onProfileUpdated?.(res.user);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not remove photo.");
    } finally {
      setAvatarBusy(false);
    }
  };

  if (loading) {
    return (
      <GlassCard className="p-10 text-center">
        <Loader2 size={26} className="mx-auto animate-spin text-[#2bffff]" />
        <p className="mt-3 text-xs text-white/60">Loading your profile...</p>
      </GlassCard>
    );
  }

  return (
    <div className="page-enter space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-2xl font-extrabold text-white">My Profile</h2>
          <p className="mt-1 text-xs text-slate-400">
            Manage your student identity, regional timezone for streak accuracy, and learning goals.
          </p>
        </div>
        {hasChanges && (
          <span className="rounded-full bg-amber-400/15 px-3 py-1 text-[11px] font-bold text-amber-300">
            Unsaved changes
          </span>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs font-semibold text-rose-200">
          {error}
        </div>
      )}
      {success && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs font-semibold text-emerald-200">
          {success}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
        <GlassCard className="p-6 text-center h-fit">
          <div className="relative mx-auto size-24 overflow-hidden rounded-3xl border border-[#2bffff]/25 bg-indigo-500/15 grid place-items-center">
            {user?.avatar_url ? (
              <img src={user.avatar_url} alt={user.full_name} className="size-full object-cover" />
            ) : (
              <UserRound size={36} className="text-[#2bffff]" />
            )}
          </div>
          <h3 className="mt-4 text-lg font-extrabold text-white">{user?.full_name}</h3>
          <p className="text-xs text-white/55">{user?.email}</p>
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300">
              {user?.is_email_verified ? "Verified Account" : "Unverified"}
            </span>
            <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-[10px] font-bold text-white/75 capitalize">
              {user?.role}
            </span>
          </div>

          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleAvatarUpload(f);
              e.currentTarget.value = "";
            }}
          />
          <div className="mt-5 flex flex-col gap-2">
            <button
              type="button"
              disabled={avatarBusy}
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-white/10 px-4 py-2 text-xs font-bold text-white hover:bg-white/15 disabled:opacity-50"
            >
              <Camera size={14} /> {avatarBusy ? "Uploading..." : "Upload Photo (max 2MB)"}
            </button>
            {user?.avatar_url && (
              <button
                type="button"
                disabled={avatarBusy}
                onClick={handleAvatarRemove}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-rose-500/25 px-4 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/10"
              >
                <Trash2 size={14} /> Remove Photo
              </button>
            )}
          </div>
        </GlassCard>

        <GlassCard className="p-6">
          <form onSubmit={handleSave} className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-[11px] font-bold text-white/60">Full Name</label>
                <input
                  type="text"
                  required
                  value={form.full_name}
                  onChange={(e) => setForm((f) => ({ ...f, full_name: e.target.value }))}
                  className="w-full rounded-xl border border-white/10 bg-black/25 px-3.5 py-2.5 text-xs text-white outline-none focus:border-[#2bffff]/50"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-[11px] font-bold text-white/60">Email Address</label>
                <input
                  type="email"
                  required
                  value={form.email}
                  onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                  className="w-full rounded-xl border border-white/10 bg-black/25 px-3.5 py-2.5 text-xs text-white outline-none focus:border-[#2bffff]/50"
                />
                {user?.pending_email && (
                  <p className="mt-1 text-[10px] text-amber-300">
                    Pending verification: {user.pending_email}
                  </p>
                )}
              </div>
              <div>
                <label className="mb-1.5 block text-[11px] font-bold text-white/60">Phone Number</label>
                <input
                  type="tel"
                  placeholder="+91 98765 43210"
                  value={form.phone}
                  onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                  className="w-full rounded-xl border border-white/10 bg-black/25 px-3.5 py-2.5 text-xs text-white outline-none focus:border-[#2bffff]/50"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-[11px] font-bold text-white/60">Country</label>
                <input
                  type="text"
                  placeholder="India"
                  value={form.country}
                  onChange={(e) => setForm((f) => ({ ...f, country: e.target.value }))}
                  className="w-full rounded-xl border border-white/10 bg-black/25 px-3.5 py-2.5 text-xs text-white outline-none focus:border-[#2bffff]/50"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-[11px] font-bold text-white/60">Timezone (used for Streaks)</label>
                <select
                  value={form.timezone}
                  onChange={(e) => setForm((f) => ({ ...f, timezone: e.target.value }))}
                  className="w-full rounded-xl border border-white/10 bg-[#071522] px-3.5 py-2.5 text-xs text-white outline-none focus:border-[#2bffff]/50"
                >
                  {TIMEZONES.map((tz) => (
                    <option key={tz} value={tz}>
                      {tz}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-[11px] font-bold text-white/60">Preferred Language</label>
                <select
                  value={form.preferred_language}
                  onChange={(e) => setForm((f) => ({ ...f, preferred_language: e.target.value }))}
                  className="w-full rounded-xl border border-white/10 bg-[#071522] px-3.5 py-2.5 text-xs text-white outline-none focus:border-[#2bffff]/50"
                >
                  {LANGUAGES.map((lang) => (
                    <option key={lang} value={lang}>
                      {lang}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-[11px] font-bold text-white/60">Daily Learning Goal (minutes)</label>
                <input
                  type="number"
                  min={5}
                  max={480}
                  value={form.daily_goal_minutes}
                  onChange={(e) => setForm((f) => ({ ...f, daily_goal_minutes: Number(e.target.value) }))}
                  className="w-full rounded-xl border border-white/10 bg-black/25 px-3.5 py-2.5 text-xs text-white outline-none focus:border-[#2bffff]/50"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-[11px] font-bold text-white/60">Weekly Learning Goal (hours)</label>
                <input
                  type="number"
                  min={1}
                  max={80}
                  value={form.weekly_goal_hours}
                  onChange={(e) => setForm((f) => ({ ...f, weekly_goal_hours: Number(e.target.value) }))}
                  className="w-full rounded-xl border border-white/10 bg-black/25 px-3.5 py-2.5 text-xs text-white outline-none focus:border-[#2bffff]/50"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-[11px] font-bold text-white/60">Learning Bio</label>
              <textarea
                rows={3}
                maxLength={500}
                placeholder="Share your learning goals and focus areas..."
                value={form.bio}
                onChange={(e) => setForm((f) => ({ ...f, bio: e.target.value }))}
                className="w-full rounded-xl border border-white/10 bg-black/25 px-3.5 py-2.5 text-xs text-white outline-none focus:border-[#2bffff]/50"
              />
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3 pt-2 border-t border-white/10">
              <button
                type="button"
                disabled={!hasChanges || saving}
                onClick={handleReset}
                className="rounded-xl border border-white/15 px-4 py-2.5 text-xs font-bold text-white/75 hover:text-white disabled:opacity-40"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!hasChanges || saving}
                className="inline-flex items-center gap-2 rounded-xl bg-[#2bffff] px-5 py-2.5 text-xs font-bold text-slate-950 hover:brightness-110 disabled:opacity-40"
              >
                <Save size={14} /> {saving ? "Saving..." : "Save Profile"}
              </button>
            </div>
          </form>
        </GlassCard>
      </div>
    </div>
  );
}

const NOTIFICATION_ITEMS: Array<{ key: string; label: string; desc: string; mandatory?: boolean }> = [
  { key: "course_announcements", label: "Course announcements", desc: "Updates from instructors and new curriculum releases" },
  { key: "learning_reminders", label: "Learning reminders", desc: "Daily habit nudges aligned to your timezone" },
  { key: "achievement_notifications", label: "Achievement notifications", desc: "Alerts when you unlock badges and milestones" },
  { key: "certificate_notifications", label: "Certificate notifications", desc: "Alerts when course completion certificates are issued" },
  { key: "live_class_reminders", label: "Live class reminders", desc: "Session start alerts for upcoming live classes" },
  { key: "email_notifications", label: "Email notifications", desc: "Deliver eligible alerts to your verified email address" },
  { key: "in_app_notifications", label: "In-app notifications", desc: "Show notifications in your dashboard bell inbox" },
  {
    key: "security_notifications",
    label: "Account & security notifications",
    desc: "Mandatory password, email change, and session security alerts",
    mandatory: true,
  },
];

export function StudentSettingsPage() {
  const [user, setUser] = useState<FullUserProfile | null>(null);
  const [prefs, setPrefs] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [prefsMsg, setPrefsMsg] = useState("");
  const [prefsErr, setPrefsErr] = useState("");

  const [pwForm, setPwForm] = useState({ current_password: "", new_password: "", confirm_password: "" });
  const [pwBusy, setPwBusy] = useState(false);
  const [pwMsg, setPwMsg] = useState("");
  const [pwErr, setPwErr] = useState("");

  const [sessionBusy, setSessionBusy] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    apiFetch<{ user: FullUserProfile }>("auth/me/")
      .then((res) => {
        setUser(res.user);
        setPrefs(res.user.notification_preferences || {});
      })
      .catch((err: unknown) => setPrefsErr(err instanceof Error ? err.message : "Could not load settings."))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const togglePref = async (key: string, mandatory?: boolean) => {
    if (mandatory) return;
    const nextPrefs = { ...prefs, [key]: !prefs[key] };
    setPrefs(nextPrefs);
    setSavingPrefs(true);
    setPrefsErr("");
    setPrefsMsg("");
    try {
      const res = await apiFetch<{ user: FullUserProfile }>("auth/me/", {
        method: "PATCH",
        body: JSON.stringify({ notification_preferences: nextPrefs }),
      });
      setUser(res.user);
      setPrefs(res.user.notification_preferences);
      setPrefsMsg("Notification preferences saved.");
    } catch (err: unknown) {
      setPrefs(prefs);
      setPrefsErr(err instanceof Error ? err.message : "Could not save preferences.");
    } finally {
      setSavingPrefs(false);
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwErr("");
    setPwMsg("");
    if (pwForm.new_password !== pwForm.confirm_password) {
      setPwErr("New password and confirmation do not match.");
      return;
    }
    setPwBusy(true);
    try {
      const res = await apiFetch<{ detail: string }>("auth/change-password/", {
        method: "POST",
        body: JSON.stringify({
          current_password: pwForm.current_password,
          new_password: pwForm.new_password,
        }),
      });
      setPwMsg(res.detail || "Password updated.");
      setPwForm({ current_password: "", new_password: "", confirm_password: "" });
    } catch (err: unknown) {
      setPwErr(err instanceof Error ? err.message : "Could not update password.");
    } finally {
      setPwBusy(false);
    }
  };

  const handleLogoutCurrent = async () => {
    setSessionBusy(true);
    try {
      await apiFetch("auth/logout/", { method: "POST" });
      window.location.assign("/login");
    } finally {
      setSessionBusy(false);
    }
  };

  const handleLogoutAll = async (keepCurrent: boolean) => {
    setSessionBusy(true);
    setPwErr("");
    setPwMsg("");
    try {
      const res = await apiFetch<{ detail: string }>("auth/logout-all/", {
        method: "POST",
        body: JSON.stringify({ keep_current: keepCurrent }),
      });
      if (!keepCurrent) {
        window.location.assign("/login");
        return;
      }
      setPwMsg(res.detail || "All other sessions signed out.");
    } catch (err: unknown) {
      setPwErr(err instanceof Error ? err.message : "Could not update sessions.");
    } finally {
      setSessionBusy(false);
    }
  };

  if (loading) {
    return (
      <GlassCard className="p-10 text-center">
        <Loader2 size={26} className="mx-auto animate-spin text-[#2bffff]" />
        <p className="mt-3 text-xs text-white/60">Loading settings...</p>
      </GlassCard>
    );
  }

  return (
    <div className="page-enter space-y-6">
      <div>
        <h2 className="text-2xl font-extrabold text-white">Account & Notification Settings</h2>
        <p className="mt-1 text-xs text-slate-400">
          Control how LearnIsphere notifies you and secure your active sessions.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Notification Preferences */}
        <GlassCard className="p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-extrabold text-white">Notification Preferences</h3>
              <p className="mt-0.5 text-xs text-white/50">
                Persisted immediately to your student account.
              </p>
            </div>
            {savingPrefs && <Loader2 size={16} className="animate-spin text-[#2bffff]" />}
          </div>

          {user && !user.email_delivery_configured && (
            <div className="rounded-xl border border-amber-400/25 bg-amber-500/10 px-3.5 py-2.5 text-[11px] text-amber-200">
              Your email preferences are saved, though outbound SMTP email delivery is not configured on this environment yet.
            </div>
          )}

          {prefsErr && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
              {prefsErr}
            </div>
          )}
          {prefsMsg && (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200">
              {prefsMsg}
            </div>
          )}

          <div className="space-y-2.5">
            {NOTIFICATION_ITEMS.map((item) => {
              const checked = item.mandatory ? true : Boolean(prefs[item.key]);
              return (
                <div
                  key={item.key}
                  className="flex items-center justify-between gap-4 rounded-xl border border-white/10 bg-white/[0.02] p-3.5"
                >
                  <div>
                    <p className="text-xs font-bold text-white flex items-center gap-2">
                      {item.label}
                      {item.mandatory && (
                        <span className="rounded-full bg-white/10 px-2 py-0.5 text-[9px] text-white/60">
                          Mandatory
                        </span>
                      )}
                    </p>
                    <p className="mt-0.5 text-[11px] text-white/50">{item.desc}</p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={checked}
                    disabled={item.mandatory || savingPrefs}
                    onClick={() => togglePref(item.key, item.mandatory)}
                    className={`relative h-6 w-11 shrink-0 rounded-full transition ${
                      checked ? "bg-[#2bffff]" : "bg-white/15"
                    } ${item.mandatory ? "opacity-60 cursor-not-allowed" : "cursor-pointer"}`}
                  >
                    <span
                      className={`absolute top-0.5 left-0.5 size-5 rounded-full bg-slate-950 transition-transform ${
                        checked ? "translate-x-5" : "translate-x-0"
                      }`}
                    />
                  </button>
                </div>
              );
            })}
          </div>
        </GlassCard>

        {/* Security & Password */}
        <div className="space-y-6">
          <GlassCard className="p-6 space-y-4">
            <div className="flex items-center gap-2.5">
              <KeyRound size={18} className="text-[#2bffff]" />
              <h3 className="font-extrabold text-white">Password & Authentication</h3>
            </div>

            {pwErr && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                {pwErr}
              </div>
            )}
            {pwMsg && (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200">
                {pwMsg}
              </div>
            )}

            <form onSubmit={handlePasswordChange} className="space-y-3.5">
              {user?.has_usable_password && (
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-white/60">Current Password</label>
                  <input
                    type="password"
                    required
                    value={pwForm.current_password}
                    onChange={(e) => setPwForm((p) => ({ ...p, current_password: e.target.value }))}
                    className="w-full rounded-xl border border-white/10 bg-black/25 px-3.5 py-2.5 text-xs text-white outline-none focus:border-[#2bffff]/50"
                  />
                </div>
              )}
              <div>
                <label className="mb-1 block text-[11px] font-bold text-white/60">
                  New Password (min 12 characters)
                </label>
                <input
                  type="password"
                  required
                  minLength={12}
                  value={pwForm.new_password}
                  onChange={(e) => setPwForm((p) => ({ ...p, new_password: e.target.value }))}
                  className="w-full rounded-xl border border-white/10 bg-black/25 px-3.5 py-2.5 text-xs text-white outline-none focus:border-[#2bffff]/50"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold text-white/60">Confirm New Password</label>
                <input
                  type="password"
                  required
                  minLength={12}
                  value={pwForm.confirm_password}
                  onChange={(e) => setPwForm((p) => ({ ...p, confirm_password: e.target.value }))}
                  className="w-full rounded-xl border border-white/10 bg-black/25 px-3.5 py-2.5 text-xs text-white outline-none focus:border-[#2bffff]/50"
                />
              </div>
              <button
                type="submit"
                disabled={pwBusy}
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-indigo-500 disabled:opacity-50"
              >
                <Lock size={14} /> {pwBusy ? "Updating..." : "Update Password"}
              </button>
            </form>
          </GlassCard>

          <GlassCard className="p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <ShieldCheck size={18} className="text-emerald-400" />
                <h3 className="font-extrabold text-white">Session Management</h3>
              </div>
              <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300">
                {user?.is_email_verified ? "Email Verified" : "Unverified"}
              </span>
            </div>
            <p className="text-xs text-white/55">
              Sign out of this browser or revoke all active sessions across other devices immediately.
            </p>
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                disabled={sessionBusy}
                onClick={() => handleLogoutAll(true)}
                className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-xs font-bold text-white hover:bg-white/10 disabled:opacity-50"
              >
                <ShieldAlert size={14} /> Sign Out Other Devices
              </button>
              <button
                type="button"
                disabled={sessionBusy}
                onClick={handleLogoutCurrent}
                className="inline-flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs font-bold text-rose-200 hover:bg-rose-500/20 disabled:opacity-50"
              >
                <LogOut size={14} /> Sign Out
              </button>
            </div>
          </GlassCard>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 4. HEADER NOTIFICATIONS BELL
// ---------------------------------------------------------------------------

interface NotificationItem {
  id: number;
  kind: string;
  title: string;
  message: string;
  icon: string;
  is_read: boolean;
  created_at: string;
}

export function HeaderNotifications({ role }: { role: "admin" | "student" }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unread, setUnread] = useState(0);

  const load = useCallback(() => {
    if (role !== "student") return;
    apiFetch<{ unread_count: number; notifications: NotificationItem[] }>("enrollments/notifications/")
      .then((res) => {
        setItems(res.notifications || []);
        setUnread(res.unread_count || 0);
      })
      .catch(() => {});
  }, [role]);

  useEffect(() => {
    load();
  }, [load]);

  const markAllRead = async () => {
    try {
      const res = await apiFetch<{ unread_count: number }>("enrollments/notifications/read/", {
        method: "POST",
        body: JSON.stringify({}),
      });
      setUnread(res.unread_count || 0);
      setItems((prev) => prev.map((n) => ({ ...n, is_read: true })));
    } catch {
      // ignore
    }
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) load();
        }}
        aria-label="Notifications"
        className="relative grid size-10 place-items-center rounded-xl border bg-white text-slate-500 hover:bg-slate-50"
      >
        <Bell size={18} />
        {(unread > 0 || role === "admin") && (
          <span className="absolute right-2 top-2 size-1.5 rounded-full bg-indigo-600 ring-2 ring-white" />
        )}
      </button>
      {open && role === "student" && (
        <div className="absolute right-0 mt-2 w-80 rounded-2xl border border-white/15 bg-[#071522]/95 p-4 shadow-2xl backdrop-blur-xl z-50">
          <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
            <span className="text-xs font-extrabold text-white">Notifications ({unread})</span>
            {unread > 0 && (
              <button
                type="button"
                onClick={markAllRead}
                className="text-[10px] font-bold text-[#2bffff] hover:underline"
              >
                Mark all read
              </button>
            )}
          </div>
          <div className="mt-2.5 max-h-72 space-y-2 overflow-y-auto">
            {items.length === 0 ? (
              <p className="py-6 text-center text-xs text-white/45">No notifications yet.</p>
            ) : (
              items.map((n) => (
                <div
                  key={n.id}
                  className={`rounded-xl border p-3 text-xs ${
                    n.is_read ? "border-white/5 bg-white/[0.02] text-white/60" : "border-[#2bffff]/25 bg-[#2bffff]/5 text-white"
                  }`}
                >
                  <p className="font-bold">{n.title}</p>
                  <p className="mt-0.5 text-[11px] opacity-80">{n.message}</p>
                  <p className="mt-1 text-[9px] opacity-50">{new Date(n.created_at).toLocaleString()}</p>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 5. ADMIN CERTIFICATES & ACHIEVEMENTS MANAGEMENT
// ---------------------------------------------------------------------------

export function AdminCertificatesPanel() {
  const [certs, setCerts] = useState<Array<CertificateRecord & { student_email?: string }>>([]);
  const [summary, setSummary] = useState({ total: 0, issued: 0, revoked: 0, failed: 0 });
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState("");

  const load = useCallback(() => {
    setLoading(true);
    apiFetch<{
      results: Array<CertificateRecord & { student_email?: string }>;
      summary: { total: number; issued: number; revoked: number; failed: number };
    }>("admin/certificates/")
      .then((res) => {
        setCerts(res.results || []);
        if (res.summary) setSummary(res.summary);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const act = async (id: string, action: "revoke" | "reinstate" | "retry") => {
    setMsg("");
    try {
      await apiFetch(`admin/certificates/${id}/${action}/`, {
        method: "POST",
        body: JSON.stringify(action === "revoke" ? { reason: "Revoked by administrator" } : {}),
      });
      setMsg(`Certificate ${action}d.`);
      load();
    } catch (err: unknown) {
      setMsg(err instanceof Error ? err.message : "Action failed.");
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-4">
        {[
          ["Total Certificates", summary.total],
          ["Active Issued", summary.issued],
          ["Revoked", summary.revoked],
          ["Failed / Retry", summary.failed],
        ].map(([label, val]) => (
          <GlassCard key={String(label)} className="p-4">
            <p className="text-[11px] text-white/50">{label}</p>
            <p className="mt-1 text-2xl font-extrabold text-white">{val}</p>
          </GlassCard>
        ))}
      </div>
      {msg && <p className="text-xs font-semibold text-[#2bffff]">{msg}</p>}
      <GlassCard className="p-5 overflow-x-auto">
        {loading ? (
          <p className="text-xs text-white/50">Loading certificates...</p>
        ) : certs.length === 0 ? (
          <p className="text-xs text-white/50">No certificates issued yet.</p>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/10 text-[10px] uppercase text-white/45">
              <tr>
                <th className="py-2 pr-3">ID</th>
                <th className="py-2 pr-3">Student</th>
                <th className="py-2 pr-3">Course</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5 text-white/80">
              {certs.map((c) => (
                <tr key={c.id}>
                  <td className="py-3 pr-3 font-mono">{c.certificate_number}</td>
                  <td className="py-3 pr-3">
                    <p className="font-bold text-white">{c.student_name}</p>
                    <p className="text-[10px] text-white/45">{c.student_email}</p>
                  </td>
                  <td className="py-3 pr-3">{c.course_title}</td>
                  <td className="py-3 pr-3 uppercase font-bold text-[10px]">{c.status}</td>
                  <td className="py-3 flex gap-2">
                    {c.status === "issued" && (
                      <button
                        type="button"
                        onClick={() => act(c.id, "revoke")}
                        className="rounded-lg border border-rose-500/30 px-2.5 py-1 text-[10px] font-bold text-rose-300"
                      >
                        Revoke
                      </button>
                    )}
                    {c.status === "revoked" && (
                      <button
                        type="button"
                        onClick={() => act(c.id, "reinstate")}
                        className="rounded-lg border border-emerald-500/30 px-2.5 py-1 text-[10px] font-bold text-emerald-300"
                      >
                        Reinstate
                      </button>
                    )}
                    {c.status === "failed" && (
                      <button
                        type="button"
                        onClick={() => act(c.id, "retry")}
                        className="rounded-lg border border-amber-500/30 px-2.5 py-1 text-[10px] font-bold text-amber-300"
                      >
                        Retry
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </GlassCard>
    </div>
  );
}
