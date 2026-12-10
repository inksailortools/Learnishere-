"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Archive,
  ArrowUpRight,
  BarChart3,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  DollarSign,
  Edit3,
  Eye,
  Filter,
  Layers,
  Percent,
  Plus,
  RefreshCw,
  Search,
  Tag,
  Trash2,
  TrendingUp,
  UserCheck,
  Users,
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
  if (!res.ok) throw new Error(data.detail || "Coupon API request failed.");
  return data;
}

export type CouponRecord = {
  id: number;
  code: string;
  discount_type: "percent" | "fixed";
  discount_value: string;
  currency: string;
  starts_at: string | null;
  expires_at: string | null;
  max_uses: number | null;
  max_uses_per_user: number | null;
  min_order_amount: string | null;
  max_discount_amount: string | null;
  new_students_only: boolean;
  is_active: boolean;
  is_archived: boolean;
  status_label: "Active" | "Inactive" | "Expired" | "Scheduled" | "Exhausted" | "Archived";
  redemptions_count: number;
  total_discount_given: string;
  total_revenue_attributed: string;
  applicable_course_ids: number[];
  applicable_bundle_ids: number[];
  applicable_category_ids: number[];
  applicable_courses_count: number;
  applicable_bundles_count: number;
  applicable_categories_count: number;
  created_at: string;
  recent_redemptions?: Array<{
    id: number;
    student_name: string;
    student_email: string;
    order_id: string;
    discount_amount: string;
    order_total: string;
    created_at: string;
  }>;
  audit_logs?: Array<{
    action: string;
    actor: string;
    details: Record<string, unknown>;
    created_at: string;
  }>;
};

export type CouponAnalytics = {
  overview: {
    total_coupons: number;
    active_coupons: number;
    expired_coupons: number;
    archived_coupons: number;
    total_redemptions: number;
    total_discount_amount: string;
    total_attributed_revenue: string;
  };
  top_coupons: Array<{
    id: number;
    code: string;
    discount_type: "percent" | "fixed";
    discount_value: string;
    redemption_count: number;
    total_savings: string;
    total_sales: string;
    is_active: boolean;
  }>;
  recent_redemptions: Array<{
    id: number;
    coupon_code: string;
    student_name: string;
    student_email: string;
    order_id: string;
    discount_amount: string;
    order_total: string;
    created_at: string;
  }>;
  daily_trends: Array<{
    date: string;
    count: number;
    savings: string;
    revenue: string;
  }>;
};

export function AdminCouponsPage() {
  const [coupons, setCoupons] = useState<CouponRecord[]>([]);
  const [analytics, setAnalytics] = useState<CouponAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  const [activeTab, setActiveTab] = useState<"list" | "analytics" | "history">("list");
  const [filterStatus, setFilterStatus] = useState<string>("all");
  const [search, setSearch] = useState("");

  // Modal states
  const [showEditor, setShowEditor] = useState(false);
  const [editingCoupon, setEditingCoupon] = useState<CouponRecord | null>(null);
  const [showDetails, setShowDetails] = useState<CouponRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // Target options for scoping
  const [availableCourses, setAvailableCourses] = useState<Array<{ id: number; title: string }>>([]);
  const [availableBundles, setAvailableBundles] = useState<Array<{ id: number; name: string }>>([]);
  const [availableCategories, setAvailableCategories] = useState<Array<{ id: number; name: string }>>([]);

  // Form State
  const [formCode, setFormCode] = useState("");
  const [formDiscountType, setFormDiscountType] = useState<"percent" | "fixed">("percent");
  const [formDiscountValue, setFormDiscountValue] = useState("");
  const [formStartsAt, setFormStartsAt] = useState("");
  const [formExpiresAt, setFormExpiresAt] = useState("");
  const [formMaxUses, setFormMaxUses] = useState("");
  const [formMaxUsesPerUser, setFormMaxUsesPerUser] = useState("");
  const [formMinOrderAmount, setFormMinOrderAmount] = useState("");
  const [formMaxDiscountAmount, setFormMaxDiscountAmount] = useState("");
  const [formNewStudentsOnly, setFormNewStudentsOnly] = useState(false);
  const [formIsActive, setFormIsActive] = useState(true);
  const [formSelectedCourses, setFormSelectedCourses] = useState<number[]>([]);
  const [formSelectedBundles, setFormSelectedBundles] = useState<number[]>([]);
  const [formSelectedCategories, setFormSelectedCategories] = useState<number[]>([]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg("");
    try {
      const [couponsRes, analyticsRes] = await Promise.all([
        api<{ results: CouponRecord[] }>(`admin/coupons/?status=${filterStatus}&search=${encodeURIComponent(search)}`),
        api<CouponAnalytics>("admin/coupons/analytics/"),
      ]);
      setCoupons(couponsRes.results || []);
      setAnalytics(analyticsRes);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load coupons.");
    } finally {
      setLoading(false);
    }
  }, [filterStatus, search]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Load target options on mount
  useEffect(() => {
    api<{ results: Array<{ id: number; title: string }> }>("courses/").then((r) => setAvailableCourses(r.results || [])).catch(() => {});
    api<{ results: Array<{ id: number; name: string }> }>("bundles/").then((r) => setAvailableBundles(r.results || [])).catch(() => {});
    api<{ results: Array<{ id: number; name: string }> }>("categories/").then((r) => setAvailableCategories(r.results || [])).catch(() => {});
  }, []);

  const triggerToast = (msg: string) => {
    setSuccessMsg(msg);
    setTimeout(() => setSuccessMsg(""), 3500);
  };

  const copyToClipboard = (code: string) => {
    navigator.clipboard.writeText(code);
    setCopiedCode(code);
    triggerToast(`Coupon code ${code} copied to clipboard!`);
    setTimeout(() => setCopiedCode(null), 2000);
  };

  const generateRandomCode = () => {
    const prefixes = ["LEARN", "SAVE", "SPRING", "FUTURE", "SKILL", "LAUNCH", "PRO"];
    const prefix = prefixes[Math.floor(Math.random() * prefixes.length)];
    const num = Math.floor(10 + Math.random() * 90);
    setFormCode(`${prefix}${num}`);
  };

  const openCreateModal = () => {
    setEditingCoupon(null);
    setFormCode("");
    setFormDiscountType("percent");
    setFormDiscountValue("");
    setFormStartsAt("");
    setFormExpiresAt("");
    setFormMaxUses("");
    setFormMaxUsesPerUser("");
    setFormMinOrderAmount("");
    setFormMaxDiscountAmount("");
    setFormNewStudentsOnly(false);
    setFormIsActive(true);
    setFormSelectedCourses([]);
    setFormSelectedBundles([]);
    setFormSelectedCategories([]);
    setShowEditor(true);
  };

  const openEditModal = (c: CouponRecord) => {
    setEditingCoupon(c);
    setFormCode(c.code);
    setFormDiscountType(c.discount_type);
    setFormDiscountValue(c.discount_value);
    setFormStartsAt(c.starts_at ? c.starts_at.slice(0, 16) : "");
    setFormExpiresAt(c.expires_at ? c.expires_at.slice(0, 16) : "");
    setFormMaxUses(c.max_uses ? String(c.max_uses) : "");
    setFormMaxUsesPerUser(c.max_uses_per_user ? String(c.max_uses_per_user) : "");
    setFormMinOrderAmount(c.min_order_amount || "");
    setFormMaxDiscountAmount(c.max_discount_amount || "");
    setFormNewStudentsOnly(c.new_students_only);
    setFormIsActive(c.is_active);
    setFormSelectedCourses(c.applicable_course_ids || []);
    setFormSelectedBundles(c.applicable_bundle_ids || []);
    setFormSelectedCategories(c.applicable_category_ids || []);
    setShowEditor(true);
  };

  const openDetailsModal = async (c: CouponRecord) => {
    try {
      const res = await api<{ coupon: CouponRecord }>(`admin/coupons/${c.id}/`);
      setShowDetails(res.coupon);
    } catch {
      setShowDetails(c);
    }
  };

  const handleSaveCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg("");

    const payload = {
      code: formCode.trim().toUpperCase(),
      discount_type: formDiscountType,
      discount_value: formDiscountValue,
      starts_at: formStartsAt ? new Date(formStartsAt).toISOString() : null,
      expires_at: formExpiresAt ? new Date(formExpiresAt).toISOString() : null,
      max_uses: formMaxUses ? parseInt(formMaxUses, 10) : null,
      max_uses_per_user: formMaxUsesPerUser ? parseInt(formMaxUsesPerUser, 10) : null,
      min_order_amount: formMinOrderAmount || null,
      max_discount_amount: formMaxDiscountAmount || null,
      new_students_only: formNewStudentsOnly,
      is_active: formIsActive,
      applicable_course_ids: formSelectedCourses,
      applicable_bundle_ids: formSelectedBundles,
      applicable_category_ids: formSelectedCategories,
    };

    try {
      if (editingCoupon) {
        await api(`admin/coupons/${editingCoupon.id}/`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        triggerToast(`Coupon ${payload.code} updated successfully.`);
      } else {
        await api("admin/coupons/", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        triggerToast(`Coupon ${payload.code} created successfully.`);
      }
      setShowEditor(false);
      loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to save coupon.");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCoupon = async (c: CouponRecord) => {
    const confirmMsg = c.redemptions_count > 0
      ? `Coupon '${c.code}' has ${c.redemptions_count} completed redemptions. Deleting it will safely archive it so historical financial records remain intact. Proceed?`
      : `Are you sure you want to permanently delete coupon '${c.code}'?`;

    if (!confirm(confirmMsg)) return;

    try {
      const res = await api<{ message: string }>(`admin/coupons/${c.id}/`, { method: "DELETE" });
      triggerToast(res.message);
      if (showDetails?.id === c.id) setShowDetails(null);
      loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to remove coupon.");
    }
  };

  const getStatusBadge = (status: CouponRecord["status_label"]) => {
    switch (status) {
      case "Active":
        return <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-400 border border-emerald-500/20">Active</span>;
      case "Scheduled":
        return <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-sky-400 border border-sky-500/20">Scheduled</span>;
      case "Expired":
        return <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-amber-400 border border-amber-500/20">Expired</span>;
      case "Exhausted":
        return <span className="inline-flex items-center gap-1.5 rounded-full bg-purple-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-purple-400 border border-purple-500/20">Exhausted</span>;
      case "Archived":
        return <span className="inline-flex items-center gap-1.5 rounded-full bg-neutral-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-neutral-400 border border-neutral-500/20">Archived</span>;
      default:
        return <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-rose-400 border border-rose-500/20">Inactive</span>;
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
        <div>
          <div className="flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-2xl bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">
              <Tag size={20} />
            </span>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-white">Coupons & Discounts</h1>
              <p className="text-xs text-white/50">Configure promotional vouchers, student discounts, and track revenue impact.</p>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={loadData}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2 text-xs font-semibold text-white/70 hover:bg-white/[0.08] hover:text-white transition disabled:opacity-50"
          >
            <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
            Refresh
          </button>
          <button
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-400 to-blue-500 px-4 py-2 text-xs font-bold text-black shadow-lg shadow-cyan-500/20 hover:brightness-110 transition active:scale-95"
          >
            <Plus size={15} />
            Create Coupon
          </button>
        </div>
      </div>

      {/* Analytics Metric Cards */}
      {analytics && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-4 backdrop-blur-sm">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-bold uppercase tracking-wider text-white/40">Active Coupons</p>
              <Tag size={16} className="text-cyan-400" />
            </div>
            <p className="mt-2 text-2xl font-extrabold text-white">
              {analytics.overview.active_coupons} <span className="text-xs font-normal text-white/40">/ {analytics.overview.total_coupons} total</span>
            </p>
            <p className="mt-1 text-[11px] text-white/40">{analytics.overview.expired_coupons} expired · {analytics.overview.archived_coupons} archived</p>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-4 backdrop-blur-sm">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-bold uppercase tracking-wider text-white/40">Total Redemptions</p>
              <Users size={16} className="text-blue-400" />
            </div>
            <p className="mt-2 text-2xl font-extrabold text-white">{analytics.overview.total_redemptions}</p>
            <p className="mt-1 text-[11px] text-white/40">Successful purchases using promo codes</p>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-4 backdrop-blur-sm">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-bold uppercase tracking-wider text-white/40">Total Savings Granted</p>
              <Percent size={16} className="text-emerald-400" />
            </div>
            <p className="mt-2 text-2xl font-extrabold text-emerald-400">₹{analytics.overview.total_discount_amount}</p>
            <p className="mt-1 text-[11px] text-white/40">Direct student discount benefits</p>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-4 backdrop-blur-sm">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-bold uppercase tracking-wider text-white/40">Attributed Sales</p>
              <TrendingUp size={16} className="text-purple-400" />
            </div>
            <p className="mt-2 text-2xl font-extrabold text-purple-300">₹{analytics.overview.total_attributed_revenue}</p>
            <p className="mt-1 text-[11px] text-white/40">Total revenue closed with discounts</p>
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="flex items-center gap-2 border-b border-white/10 pb-3">
        {[
          { id: "list", label: "Coupons Directory", icon: Tag },
          { id: "analytics", label: "Performance & Top Codes", icon: BarChart3 },
          { id: "history", label: "Redemption Log", icon: Clock },
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as typeof activeTab)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                isActive
                  ? "bg-cyan-500/10 text-cyan-400 border border-cyan-500/20"
                  : "text-white/50 hover:bg-white/[0.04] hover:text-white"
              }`}
            >
              <Icon size={14} />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Error alert */}
      {errorMsg && (
        <div className="flex items-center gap-3 rounded-2xl border border-rose-500/20 bg-rose-500/10 p-4 text-xs font-semibold text-rose-300">
          <AlertTriangle size={16} className="shrink-0 text-rose-400" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* TAB 1: Coupons Directory */}
      {activeTab === "list" && (
        <div className="space-y-4">
          {/* Filters & Search */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-1.5">
              {["all", "active", "inactive", "expired", "scheduled", "archived"].map((st) => (
                <button
                  key={st}
                  onClick={() => setFilterStatus(st)}
                  className={`rounded-xl px-3 py-1.5 text-[11px] font-bold capitalize transition ${
                    filterStatus === st
                      ? "bg-white/15 text-white shadow-sm"
                      : "text-white/40 hover:bg-white/[0.04] hover:text-white/70"
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-64">
              <Search size={14} className="absolute left-3 top-3 text-white/30" />
              <input
                type="text"
                placeholder="Search code..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-white/[0.03] py-2 pl-9 pr-3 text-xs text-white placeholder-white/30 focus:border-cyan-400 focus:outline-none"
              />
            </div>
          </div>

          {/* List */}
          {loading ? (
            <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-12 text-center">
              <RefreshCw size={24} className="mx-auto animate-spin text-cyan-400" />
              <p className="mt-3 text-xs text-white/50">Fetching coupons...</p>
            </div>
          ) : coupons.length === 0 ? (
            <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-12 text-center">
              <Tag size={28} className="mx-auto text-white/20" />
              <h3 className="mt-3 text-sm font-bold text-white">No coupons found</h3>
              <p className="mt-1 text-xs text-white/40">Try adjusting your filters or click Create Coupon to launch a new promotion.</p>
              <button
                onClick={openCreateModal}
                className="mt-4 inline-flex items-center gap-2 rounded-xl bg-white/10 px-4 py-2 text-xs font-bold text-white hover:bg-white/15 transition"
              >
                <Plus size={14} />
                Create First Coupon
              </button>
            </div>
          ) : (
            <div className="grid gap-3">
              {coupons.map((coupon) => (
                <div
                  key={coupon.id}
                  className="group relative flex flex-col justify-between gap-4 rounded-2xl border border-white/10 bg-white/[0.02] p-4 transition hover:border-cyan-500/30 hover:bg-white/[0.03] lg:flex-row lg:items-center"
                >
                  {/* Left Column: Code, Value, Targets */}
                  <div className="flex items-start gap-4">
                    <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">
                      {coupon.discount_type === "percent" ? <Percent size={20} /> : <DollarSign size={20} />}
                    </span>
                    <div>
                      <div className="flex items-center gap-2.5">
                        <span className="font-mono text-base font-extrabold tracking-wider text-white">
                          {coupon.code}
                        </span>
                        <button
                          onClick={() => copyToClipboard(coupon.code)}
                          title="Copy Code"
                          className="rounded-lg p-1 text-white/40 hover:bg-white/10 hover:text-white transition"
                        >
                          {copiedCode === coupon.code ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
                        </button>
                        {getStatusBadge(coupon.status_label)}
                      </div>

                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-white/50">
                        <span className="font-semibold text-emerald-400">
                          {coupon.discount_type === "percent" ? `${coupon.discount_value}% OFF` : `₹${coupon.discount_value} OFF`}
                        </span>
                        <span>·</span>
                        {coupon.min_order_amount && (
                          <span>Min: ₹{coupon.min_order_amount} · </span>
                        )}
                        {coupon.max_discount_amount && (
                          <span>Max cap: ₹{coupon.max_discount_amount} · </span>
                        )}
                        {coupon.new_students_only && (
                          <span className="inline-flex items-center gap-1 rounded bg-blue-500/10 px-1.5 py-0.5 text-[10px] text-blue-400 font-semibold">
                            <UserCheck size={10} /> 1st Order Only
                          </span>
                        )}
                      </div>

                      <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-white/40">
                        {coupon.applicable_courses_count > 0 && (
                          <span>Target: {coupon.applicable_courses_count} course(s)</span>
                        )}
                        {coupon.applicable_bundles_count > 0 && (
                          <span>Target: {coupon.applicable_bundles_count} bundle(s)</span>
                        )}
                        {coupon.applicable_categories_count > 0 && (
                          <span>Target: {coupon.applicable_categories_count} categor(ies)</span>
                        )}
                        {coupon.applicable_courses_count === 0 &&
                          coupon.applicable_bundles_count === 0 &&
                          coupon.applicable_categories_count === 0 && (
                            <span className="text-white/60">Scope: Sitewide</span>
                          )}
                        <span>·</span>
                        {coupon.expires_at ? (
                          <span className="flex items-center gap-1">
                            <Calendar size={11} /> Expires: {new Date(coupon.expires_at).toLocaleDateString()}
                          </span>
                        ) : (
                          <span>No expiration</span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Middle: Redemptions & Savings */}
                  <div className="flex items-center gap-6 border-t border-white/5 pt-3 lg:border-t-0 lg:pt-0">
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-white/40">Redemptions</p>
                      <p className="mt-0.5 font-bold text-white">
                        {coupon.redemptions_count}{" "}
                        <span className="text-[10px] font-normal text-white/40">
                          {coupon.max_uses ? `/ ${coupon.max_uses}` : "uses"}
                        </span>
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-white/40">Total Savings</p>
                      <p className="mt-0.5 font-bold text-emerald-400">₹{coupon.total_discount_given}</p>
                    </div>
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-white/40">Attributed Sales</p>
                      <p className="mt-0.5 font-bold text-purple-300">₹{coupon.total_revenue_attributed}</p>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => openDetailsModal(coupon)}
                      title="View Details & Redemptions"
                      className="rounded-xl border border-white/10 bg-white/[0.04] p-2 text-white/60 hover:bg-white/10 hover:text-white transition"
                    >
                      <Eye size={15} />
                    </button>
                    <button
                      onClick={() => openEditModal(coupon)}
                      title="Edit Coupon"
                      className="rounded-xl border border-white/10 bg-white/[0.04] p-2 text-white/60 hover:bg-white/10 hover:text-white transition"
                    >
                      <Edit3 size={15} />
                    </button>
                    <button
                      onClick={() => handleDeleteCoupon(coupon)}
                      title={coupon.redemptions_count > 0 ? "Archive Coupon" : "Delete Coupon"}
                      className="rounded-xl border border-white/10 bg-white/[0.04] p-2 text-rose-400/70 hover:bg-rose-500/10 hover:text-rose-400 transition"
                    >
                      {coupon.redemptions_count > 0 ? <Archive size={15} /> : <Trash2 size={15} />}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Performance & Top Codes */}
      {activeTab === "analytics" && analytics && (
        <div className="space-y-6">
          <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-5">
            <h3 className="text-sm font-bold text-white">Top Performing Coupons</h3>
            <p className="text-xs text-white/40">Ranked by total student redemptions and gross sales generated.</p>

            <div className="mt-4 divide-y divide-white/5 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="text-white/40 uppercase tracking-wider text-[10px]">
                    <th className="py-2.5 font-semibold">Coupon Code</th>
                    <th className="py-2.5 font-semibold">Discount</th>
                    <th className="py-2.5 font-semibold">Redemptions</th>
                    <th className="py-2.5 font-semibold">Total Savings</th>
                    <th className="py-2.5 font-semibold">Attributed Sales</th>
                    <th className="py-2.5 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {analytics.top_coupons.map((c) => (
                    <tr key={c.id} className="hover:bg-white/[0.02]">
                      <td className="py-3 font-mono font-bold text-white">{c.code}</td>
                      <td className="py-3 text-emerald-400 font-semibold">
                        {c.discount_type === "percent" ? `${c.discount_value}%` : `₹${c.discount_value}`}
                      </td>
                      <td className="py-3 font-bold text-white">{c.redemption_count}</td>
                      <td className="py-3 text-emerald-400">₹{c.total_savings}</td>
                      <td className="py-3 text-purple-300 font-semibold">₹{c.total_sales}</td>
                      <td className="py-3">
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${c.is_active ? "bg-emerald-500/10 text-emerald-400" : "bg-neutral-500/10 text-neutral-400"}`}>
                          {c.is_active ? "Active" : "Inactive"}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {analytics.top_coupons.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-white/40">No redemptions recorded yet.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Redemption History */}
      {activeTab === "history" && analytics && (
        <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-5">
          <h3 className="text-sm font-bold text-white">Live Redemption Log</h3>
          <p className="text-xs text-white/40">Real-time log of students who applied promo codes during checkout.</p>

          <div className="mt-4 divide-y divide-white/5 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="text-white/40 uppercase tracking-wider text-[10px]">
                  <th className="py-2.5 font-semibold">Date & Time</th>
                  <th className="py-2.5 font-semibold">Coupon</th>
                  <th className="py-2.5 font-semibold">Student</th>
                  <th className="py-2.5 font-semibold">Discount</th>
                  <th className="py-2.5 font-semibold">Order Total</th>
                  <th className="py-2.5 font-semibold">Order ID</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {analytics.recent_redemptions.map((r) => (
                  <tr key={r.id} className="hover:bg-white/[0.02]">
                    <td className="py-3 text-white/50">{new Date(r.created_at).toLocaleString()}</td>
                    <td className="py-3 font-mono font-bold text-cyan-400">{r.coupon_code}</td>
                    <td className="py-3 font-semibold text-white">
                      {r.student_name}
                      <span className="block text-[10px] font-normal text-white/40">{r.student_email}</span>
                    </td>
                    <td className="py-3 text-emerald-400 font-bold">-₹{r.discount_amount}</td>
                    <td className="py-3 font-semibold text-white">₹{r.order_total}</td>
                    <td className="py-3 font-mono text-[11px] text-white/40">{r.order_id.slice(0, 8)}…</td>
                  </tr>
                ))}
                {analytics.recent_redemptions.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-white/40">No redemption records found.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* CREATE / EDIT MODAL */}
      {showEditor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm overflow-y-auto">
          <div className="relative w-full max-w-2xl rounded-3xl border border-white/10 bg-[#0d131f] p-6 shadow-2xl my-8">
            <div className="flex items-center justify-between border-b border-white/10 pb-4">
              <div>
                <h2 className="text-base font-bold text-white">
                  {editingCoupon ? `Edit Coupon: ${editingCoupon.code}` : "Create New Coupon"}
                </h2>
                <p className="text-xs text-white/45">Define discount percentages, limits, currency, and targeting.</p>
              </div>
              <button
                onClick={() => setShowEditor(false)}
                className="rounded-xl p-1.5 text-white/50 hover:bg-white/10 hover:text-white"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveCoupon} className="mt-5 space-y-4">
              {/* Code + Generator */}
              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">Coupon Code</label>
                <div className="mt-1 flex gap-2">
                  <input
                    type="text"
                    required
                    maxLength={40}
                    placeholder="e.g. WELCOME20"
                    value={formCode}
                    onChange={(e) => setFormCode(e.target.value.toUpperCase())}
                    className="flex-1 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 font-mono text-sm uppercase text-white focus:border-cyan-400 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={generateRandomCode}
                    className="rounded-xl border border-white/10 bg-white/[0.05] px-3 py-2 text-xs font-semibold text-white/70 hover:bg-white/10 hover:text-white transition"
                  >
                    Generate
                  </button>
                </div>
              </div>

              {/* Discount Type & Value */}
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">Discount Type</label>
                  <select
                    value={formDiscountType}
                    onChange={(e) => setFormDiscountType(e.target.value as "percent" | "fixed")}
                    className="mt-1 w-full rounded-xl border border-white/10 bg-[#0d131f] px-3.5 py-2.5 text-xs text-white focus:border-cyan-400 focus:outline-none"
                  >
                    <option value="percent">Percentage (%)</option>
                    <option value="fixed">Fixed INR (₹)</option>
                  </select>
                </div>

                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">
                    Discount Value {formDiscountType === "percent" ? "(%)" : "(₹ INR)"}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    max={formDiscountType === "percent" ? "100" : undefined}
                    required
                    placeholder={formDiscountType === "percent" ? "e.g. 25" : "e.g. 500"}
                    value={formDiscountValue}
                    onChange={(e) => setFormDiscountValue(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-xs text-white focus:border-cyan-400 focus:outline-none"
                  />
                </div>
              </div>

              {/* Validity Dates */}
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">Starts At (Optional)</label>
                  <input
                    type="datetime-local"
                    value={formStartsAt}
                    onChange={(e) => setFormStartsAt(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-xs text-white focus:border-cyan-400 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">Expires At (Optional)</label>
                  <input
                    type="datetime-local"
                    value={formExpiresAt}
                    onChange={(e) => setFormExpiresAt(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-xs text-white focus:border-cyan-400 focus:outline-none"
                  />
                </div>
              </div>

              {/* Limits */}
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">Total Maximum Uses</label>
                  <input
                    type="number"
                    min="1"
                    placeholder="Unlimited"
                    value={formMaxUses}
                    onChange={(e) => setFormMaxUses(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-xs text-white focus:border-cyan-400 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">Max Uses Per Learner</label>
                  <input
                    type="number"
                    min="1"
                    placeholder="Unlimited"
                    value={formMaxUsesPerUser}
                    onChange={(e) => setFormMaxUsesPerUser(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-xs text-white focus:border-cyan-400 focus:outline-none"
                  />
                </div>
              </div>

              {/* Order amount constraints */}
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">Minimum Order Amount (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="e.g. 1000"
                    value={formMinOrderAmount}
                    onChange={(e) => setFormMinOrderAmount(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-xs text-white focus:border-cyan-400 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">Max Discount Amount Cap (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="e.g. 2500"
                    value={formMaxDiscountAmount}
                    onChange={(e) => setFormMaxDiscountAmount(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-xs text-white focus:border-cyan-400 focus:outline-none"
                  />
                </div>
              </div>

              {/* Scoping: Specific Courses */}
              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-white/50">
                  Applicable Courses (Leave blank for Sitewide)
                </label>
                <div className="mt-1.5 max-h-32 overflow-y-auto rounded-xl border border-white/10 bg-white/[0.02] p-2 space-y-1">
                  {availableCourses.map((c) => (
                    <label key={c.id} className="flex items-center gap-2 text-xs text-white/70 hover:text-white cursor-pointer p-1 rounded hover:bg-white/[0.04]">
                      <input
                        type="checkbox"
                        checked={formSelectedCourses.includes(c.id)}
                        onChange={(e) => {
                          if (e.target.checked) setFormSelectedCourses([...formSelectedCourses, c.id]);
                          else setFormSelectedCourses(formSelectedCourses.filter((id) => id !== c.id));
                        }}
                        className="rounded border-white/20 bg-black/40 text-cyan-400 focus:ring-0"
                      />
                      <span>{c.title}</span>
                    </label>
                  ))}
                  {availableCourses.length === 0 && (
                    <p className="text-[11px] text-white/30 p-1">No courses loaded.</p>
                  )}
                </div>
              </div>

              {/* Toggles */}
              <div className="flex flex-wrap items-center gap-6 pt-2">
                <label className="flex items-center gap-2.5 text-xs text-white cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formNewStudentsOnly}
                    onChange={(e) => setFormNewStudentsOnly(e.target.checked)}
                    className="size-4 rounded border-white/20 bg-black/40 text-cyan-400 focus:ring-0"
                  />
                  <span>First-time buyers only</span>
                </label>

                <label className="flex items-center gap-2.5 text-xs text-white cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formIsActive}
                    onChange={(e) => setFormIsActive(e.target.checked)}
                    className="size-4 rounded border-white/20 bg-black/40 text-cyan-400 focus:ring-0"
                  />
                  <span>Active & available for redemption</span>
                </label>
              </div>

              {/* Actions */}
              <div className="flex items-center justify-end gap-3 border-t border-white/10 pt-4">
                <button
                  type="button"
                  onClick={() => setShowEditor(false)}
                  className="rounded-xl px-4 py-2 text-xs font-semibold text-white/60 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-400 to-blue-500 px-5 py-2.5 text-xs font-bold text-black shadow-lg shadow-cyan-500/20 hover:brightness-110 disabled:opacity-50 transition"
                >
                  {saving ? <RefreshCw size={14} className="animate-spin" /> : <Check size={14} />}
                  {editingCoupon ? "Save Changes" : "Create Coupon"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DETAILS MODAL */}
      {showDetails && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm overflow-y-auto">
          <div className="relative w-full max-w-2xl rounded-3xl border border-white/10 bg-[#0d131f] p-6 shadow-2xl my-8">
            <div className="flex items-center justify-between border-b border-white/10 pb-4">
              <div className="flex items-center gap-3">
                <span className="font-mono text-lg font-extrabold text-white">{showDetails.code}</span>
                {getStatusBadge(showDetails.status_label)}
              </div>
              <button
                onClick={() => setShowDetails(null)}
                className="rounded-xl p-1.5 text-white/50 hover:bg-white/10 hover:text-white"
              >
                <X size={18} />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              {/* Quick Summary Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="rounded-xl border border-white/5 bg-white/[0.02] p-3">
                  <p className="text-white/40 text-[10px] uppercase">Discount</p>
                  <p className="mt-1 font-bold text-emerald-400">
                    {showDetails.discount_type === "percent" ? `${showDetails.discount_value}%` : `₹${showDetails.discount_value}`}
                  </p>
                </div>
                <div className="rounded-xl border border-white/5 bg-white/[0.02] p-3">
                  <p className="text-white/40 text-[10px] uppercase">Redemptions</p>
                  <p className="mt-1 font-bold text-white">
                    {showDetails.redemptions_count} {showDetails.max_uses ? `/ ${showDetails.max_uses}` : ""}
                  </p>
                </div>
                <div className="rounded-xl border border-white/5 bg-white/[0.02] p-3">
                  <p className="text-white/40 text-[10px] uppercase">Total Saved</p>
                  <p className="mt-1 font-bold text-emerald-400">₹{showDetails.total_discount_given}</p>
                </div>
                <div className="rounded-xl border border-white/5 bg-white/[0.02] p-3">
                  <p className="text-white/40 text-[10px] uppercase">Attributed Sales</p>
                  <p className="mt-1 font-bold text-purple-300">₹{showDetails.total_revenue_attributed}</p>
                </div>
              </div>

              {/* Redemptions Table */}
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-white/50">Recent Redemptions</h4>
                <div className="mt-2 max-h-48 overflow-y-auto rounded-xl border border-white/10 bg-white/[0.01]">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-white/5 text-[10px] uppercase text-white/40">
                        <th className="p-2">Learner</th>
                        <th className="p-2">Discount</th>
                        <th className="p-2">Order Total</th>
                        <th className="p-2">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {showDetails.recent_redemptions?.map((r) => (
                        <tr key={r.id}>
                          <td className="p-2 font-medium text-white">
                            {r.student_name}
                            <span className="block text-[10px] text-white/40">{r.student_email}</span>
                          </td>
                          <td className="p-2 text-emerald-400 font-bold">-₹{r.discount_amount}</td>
                          <td className="p-2 text-white font-semibold">₹{r.order_total}</td>
                          <td className="p-2 text-white/40">{new Date(r.created_at).toLocaleDateString()}</td>
                        </tr>
                      ))}
                      {(!showDetails.recent_redemptions || showDetails.recent_redemptions.length === 0) && (
                        <tr>
                          <td colSpan={4} className="p-4 text-center text-white/35">No redemptions logged for this code yet.</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            <div className="mt-5 flex items-center justify-between border-t border-white/10 pt-4">
              <button
                onClick={() => copyToClipboard(showDetails.code)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/10"
              >
                <Copy size={13} /> Copy Code
              </button>
              <button
                onClick={() => {
                  const c = showDetails;
                  setShowDetails(null);
                  openEditModal(c);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-4 py-2 text-xs font-bold text-white hover:bg-white/15"
              >
                <Edit3 size={13} /> Edit Settings
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
