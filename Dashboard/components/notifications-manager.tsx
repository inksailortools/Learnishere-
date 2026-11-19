"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlertTriangle,
  Bell,
  Bold,
  CalendarClock,
  Check,
  CheckCheck,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  FileText,
  Filter,
  Heading2,
  Italic,
  Link2,
  List,
  Mail,
  MousePointerClick,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings,
  Smartphone,
  Sparkles,
  Trash2,
  Users,
  X,
  XCircle,
} from "lucide-react";

async function getCsrf(): Promise<string> {
  if (typeof document !== "undefined") {
    const match = document.cookie.match(/(?:^|;\s*)csrftoken=([^;]+)/);
    if (match) return decodeURIComponent(match[1]);
  }
  const res = await fetch("/api/auth/csrf/", { credentials: "same-origin" });
  const data = (await res.json().catch(() => ({}))) as { csrfToken?: string };
  return data.csrfToken || "";
}

async function notifApi<T>(path: string, init?: RequestInit): Promise<T> {
  const method = (init?.method || "GET").toUpperCase();
  const headers = new Headers(init?.headers);
  if (method !== "GET" && method !== "HEAD") {
    headers.set("X-CSRFToken", await getCsrf());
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
  if (!res.ok) throw new Error(data.detail || "Notification request failed.");
  return data;
}

type CampaignRecord = {
  id: string;
  title: string;
  message_html: string;
  plain_text: string;
  category: string;
  category_label: string;
  priority: string;
  priority_label: string;
  is_announcement: boolean;
  is_automated: boolean;
  event_key: string;
  action_url: string;
  action_label: string;
  channels: string[];
  audience_type: string;
  audience_filters: Record<string, unknown>;
  status: string;
  status_label: string;
  scheduled_at: string | null;
  timezone_name: string;
  sent_at: string | null;
  created_by: string;
  created_at: string;
  total_recipients: number;
  delivered_count: number;
  failed_count: number;
  read_count: number;
  click_count: number;
  delivery_rate: number;
  read_rate: number;
  ctr: number;
};

type DeliveryRow = {
  id: number;
  campaign_id?: string;
  campaign_title?: string;
  recipient_name: string;
  recipient_email: string;
  channel: string;
  status: string;
  delivered_at?: string | null;
  read_at?: string | null;
  clicked_at?: string | null;
  failure_reason: string;
  retry_count: number;
};

type TemplateRow = {
  id: number;
  key: string;
  name: string;
  category: string;
  subject_template: string;
  body_html_template: string;
  variables: string[];
  is_active: boolean;
  updated_at: string;
};

type OptionsPayload = {
  role: string;
  capabilities: { in_app: boolean; email: boolean; push: boolean; vapid_public_key?: string };
  courses: { id: number; title: string; category: string; slug: string }[];
  categories: string[];
  students: { id: number; name: string; email: string }[];
  instructors: { id: number; name: string; email: string }[];
  categories_choices: { value: string; label: string }[];
  priority_choices: { value: string; label: string }[];
};

const NAV_TABS = [
  "Overview",
  "All Notifications",
  "Announcements",
  "Scheduled",
  "Drafts",
  "Automated Notifications",
  "Templates",
  "Delivery Logs",
  "Settings",
] as const;

type NavTab = (typeof NAV_TABS)[number];

const STATUS_TONE: Record<string, string> = {
  sent: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  partially_delivered: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  scheduled: "bg-[#2bffff]/15 text-[#2bffff] border-[#2bffff]/30",
  processing: "bg-indigo-500/15 text-indigo-300 border-indigo-500/30",
  draft: "bg-white/10 text-white/70 border-white/15",
  failed: "bg-rose-500/15 text-rose-300 border-rose-500/30",
  cancelled: "bg-white/5 text-white/45 border-white/10",
};

const PRIORITY_TONE: Record<string, string> = {
  normal: "bg-white/10 text-white/70",
  important: "bg-[#2bffff]/15 text-[#2bffff]",
  urgent: "bg-amber-500/20 text-amber-300",
  critical: "bg-rose-500/20 text-rose-300",
};

export function NotificationsManager({ isInstructor = false }: { isInstructor?: boolean }) {
  const [tab, setTab] = useState<NavTab>("Overview");
  const [range, setRange] = useState<"today" | "7d" | "30d" | "90d" | "custom">("30d");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");

  const [dash, setDash] = useState<{
    kpis: Record<string, number>;
    series: { label: string; delivered: number; failed: number; read: number; email: number; in_app: number }[];
    recent_notifications: CampaignRecord[];
    scheduled_list: CampaignRecord[];
    recent_announcements: CampaignRecord[];
    attention_list: CampaignRecord[];
    top_performing: CampaignRecord[];
    failed_deliveries: DeliveryRow[];
    capabilities: { in_app: boolean; email: boolean; push: boolean };
  } | null>(null);
  const [options, setOptions] = useState<OptionsPayload | null>(null);

  const [campaigns, setCampaigns] = useState<CampaignRecord[]>([]);
  const [campTotal, setCampTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [catFilter, setCatFilter] = useState("");
  const [prioFilter, setPrioFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [channelFilter, setChannelFilter] = useState("");
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState("");
  const [errMsg, setErrMsg] = useState("");

  const [composerOpen, setComposerOpen] = useState(false);
  const [editingDraft, setEditingDraft] = useState<CampaignRecord | null>(null);
  const [selectedCampaign, setSelectedCampaign] = useState<CampaignRecord | null>(null);
  const [deliveries, setDeliveries] = useState<DeliveryRow[]>([]);
  const [delivStatusFilter, setDelivStatusFilter] = useState("");
  const [failedList, setFailedList] = useState<DeliveryRow[]>([]);
  const [templates, setTemplates] = useState<TemplateRow[]>([]);
  const [editingTpl, setEditingTpl] = useState<TemplateRow | null>(null);
  const [settingsData, setSettingsData] = useState<{
    default_channels: string[];
    default_reminder_intervals: number[];
    retention_days: number;
    max_retries: number;
    allow_instructor_announcements: boolean;
  } | null>(null);

  const loadDashboard = useCallback(() => {
    const params = new URLSearchParams({ range });
    if (range === "custom" && customStart) params.set("start", customStart);
    if (range === "custom" && customEnd) params.set("end", customEnd);
    notifApi<typeof dash>(`notifications/dashboard/?${params.toString()}`)
      .then((res) => setDash(res))
      .catch((e: unknown) => setErrMsg(e instanceof Error ? e.message : "Failed to load notification dashboard."));
  }, [range, customStart, customEnd]);

  const loadCampaigns = useCallback(() => {
    const tabMap: Record<string, string> = {
      "All Notifications": "all",
      Announcements: "announcements",
      Scheduled: "scheduled",
      Drafts: "drafts",
      "Automated Notifications": "automated",
    };
    const t = tabMap[tab];
    if (!t) return;
    setLoading(true);
    const params = new URLSearchParams({ tab: t, page: String(page), page_size: "12" });
    if (search.trim()) params.set("q", search.trim());
    if (catFilter) params.set("category", catFilter);
    if (prioFilter) params.set("priority", prioFilter);
    if (statusFilter) params.set("status", statusFilter);
    if (channelFilter) params.set("channel", channelFilter);

    notifApi<{ total: number; results: CampaignRecord[] }>(`notifications/campaigns/?${params.toString()}`)
      .then((res) => {
        setCampaigns(res.results || []);
        setCampTotal(res.total || 0);
      })
      .catch((e: unknown) => setErrMsg(e instanceof Error ? e.message : "Failed to load notifications."))
      .finally(() => setLoading(false));
  }, [tab, page, search, catFilter, prioFilter, statusFilter, channelFilter]);

  useEffect(() => {
    notifApi<OptionsPayload>("notifications/options/")
      .then((res) => setOptions(res))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (tab === "Overview") loadDashboard();
    else if (["All Notifications", "Announcements", "Scheduled", "Drafts", "Automated Notifications"].includes(tab)) {
      loadCampaigns();
    } else if (tab === "Templates") {
      notifApi<{ results: TemplateRow[] }>("notifications/templates/")
        .then((res) => setTemplates(res.results || []))
        .catch(() => {});
    } else if (tab === "Delivery Logs") {
      notifApi<{ results: DeliveryRow[] }>("notifications/deliveries/failed/")
        .then((res) => setFailedList(res.results || []))
        .catch(() => {});
    } else if (tab === "Settings" && !isInstructor) {
      notifApi<{ settings: typeof settingsData }>("notifications/settings/")
        .then((res) => setSettingsData(res.settings))
        .catch(() => {});
    }
  }, [tab, loadDashboard, loadCampaigns, isInstructor]);

  const openCampaignDetails = async (c: CampaignRecord) => {
    setSelectedCampaign(c);
    setDelivStatusFilter("");
    const res = await notifApi<{ results: DeliveryRow[] }>(`notifications/campaigns/${c.id}/deliveries/`).catch(() => ({ results: [] }));
    setDeliveries(res.results || []);
  };

  useEffect(() => {
    if (!selectedCampaign) return;
    const p = delivStatusFilter ? `?status=${delivStatusFilter}` : "";
    notifApi<{ results: DeliveryRow[] }>(`notifications/campaigns/${selectedCampaign.id}/deliveries/${p}`)
      .then((res) => setDeliveries(res.results || []))
      .catch(() => {});
  }, [selectedCampaign, delivStatusFilter]);

  const duplicateCampaign = async (c: CampaignRecord) => {
    try {
      await notifApi(`notifications/campaigns/${c.id}/duplicate/`, { method: "POST" });
      setNotice(`Duplicated "${c.title}" into Drafts.`);
      loadCampaigns();
      loadDashboard();
    } catch (e: unknown) {
      setErrMsg(e instanceof Error ? e.message : "Could not duplicate.");
    }
  };

  const retryCampaign = async (c: CampaignRecord) => {
    try {
      const res = await notifApi<{ retried: number; campaign: CampaignRecord }>(`notifications/campaigns/${c.id}/retry/`, {
        method: "POST",
      });
      setNotice(`Retried ${res.retried} failed deliveries.`);
      setSelectedCampaign(res.campaign);
      loadCampaigns();
      loadDashboard();
    } catch (e: unknown) {
      setErrMsg(e instanceof Error ? e.message : "Retry failed.");
    }
  };

  const cancelCampaign = async (c: CampaignRecord) => {
    try {
      await notifApi(`notifications/campaigns/${c.id}/`, {
        method: "PATCH",
        body: JSON.stringify({ op: "cancel" }),
      });
      setNotice(`Cancelled "${c.title}".`);
      loadCampaigns();
      loadDashboard();
    } catch (e: unknown) {
      setErrMsg(e instanceof Error ? e.message : "Cancel failed.");
    }
  };

  const deleteDraft = async (c: CampaignRecord) => {
    try {
      await notifApi(`notifications/campaigns/${c.id}/`, { method: "DELETE" });
      setNotice(`Deleted draft "${c.title}".`);
      loadCampaigns();
    } catch (e: unknown) {
      setErrMsg(e instanceof Error ? e.message : "Delete failed.");
    }
  };

  const visibleTabs = isInstructor ? NAV_TABS.filter((t) => t !== "Settings") : NAV_TABS;

  return (
    <div className="page-enter space-y-5 text-white">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#2bffff]">
            Centralized Communication Engine
          </p>
          <h2 className="mt-1 text-2xl font-extrabold">Notifications & Announcements</h2>
          <p className="mt-1 text-xs text-white/55">
            {isInstructor
              ? "Communicate with students enrolled in your assigned courses and track read analytics."
              : "Orchestrate institute-wide announcements, automated LMS events, scheduling, and delivery tracking."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setEditingDraft(null);
              setComposerOpen(true);
            }}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#2bffff] to-[#a855f7] px-4 py-2.5 text-xs font-extrabold text-slate-950 shadow-lg transition hover:brightness-110"
          >
            <Plus size={15} /> New Announcement
          </button>
        </div>
      </div>

      {notice && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice("")}><X size={14} /></button>
        </div>
      )}
      {errMsg && (
        <div className="flex items-center justify-between rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
          <span>{errMsg}</span>
          <button type="button" onClick={() => setErrMsg("")}><X size={14} /></button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex gap-1.5 overflow-x-auto rounded-2xl border border-white/10 bg-[#051214] p-1.5 scrollbar-none">
        {visibleTabs.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => {
              setTab(t);
              setPage(1);
            }}
            className={`whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-bold transition ${
              tab === t
                ? "bg-[#2bffff]/15 text-[#2bffff]"
                : "text-white/55 hover:bg-white/[.04] hover:text-white"
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {/* TAB 1: OVERVIEW */}
      {tab === "Overview" && (
        <div className="space-y-5">
          {/* Date Filters */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["today", "Today"],
                  ["7d", "Last 7 Days"],
                  ["30d", "Last 30 Days"],
                  ["90d", "Last 90 Days"],
                  ["custom", "Custom Range"],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setRange(k)}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-bold ${
                    range === k
                      ? "border-[#2bffff]/50 bg-[#2bffff]/15 text-[#2bffff]"
                      : "border-white/10 bg-[#051214] text-white/60 hover:text-white"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {range === "custom" && (
              <div className="flex items-center gap-2 text-xs">
                <input
                  type="date"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                  className="rounded-lg border border-white/15 bg-[#051214] px-2.5 py-1.5 text-xs"
                />
                <span className="text-white/40">to</span>
                <input
                  type="date"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  className="rounded-lg border border-white/15 bg-[#051214] px-2.5 py-1.5 text-xs"
                />
              </div>
            )}
          </div>

          {/* 8 Real KPI Cards */}
          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            {(
              [
                ["Total Notifications", dash?.kpis.total_notifications ?? 0, Bell, "text-[#2bffff]"],
                ["Successfully Delivered", dash?.kpis.successfully_delivered ?? 0, CheckCircle2, "text-emerald-400"],
                ["Read Notifications", dash?.kpis.read_notifications ?? 0, CheckCheck, "text-cyan-300"],
                ["Unread Notifications", dash?.kpis.unread_notifications ?? 0, Mail, "text-indigo-300"],
                ["Failed Notifications", dash?.kpis.failed_notifications ?? 0, XCircle, "text-rose-400"],
                ["Scheduled Notifications", dash?.kpis.scheduled_notifications ?? 0, CalendarClock, "text-purple-300"],
                ["Click-through Rate", `${dash?.kpis.click_through_rate ?? 0}%`, MousePointerClick, "text-amber-300"],
                ["Requiring Attention", dash?.kpis.requiring_attention ?? 0, AlertTriangle, "text-rose-300"],
              ] as const
            ).map(([label, val, Icon, color]) => (
              <div key={label} className="rounded-2xl border border-white/10 bg-[#051214] p-4">
                <div className="flex items-center justify-between">
                  <p className="text-[11px] font-semibold text-white/55">{label}</p>
                  <Icon size={16} className={color} />
                </div>
                <p className="mt-2.5 text-2xl font-extrabold">{val}</p>
              </div>
            ))}
          </div>

          {/* Interactive Charts */}
          <div className="grid gap-5 xl:grid-cols-2">
            <div className="rounded-2xl border border-white/10 bg-[#051214] p-5">
              <h3 className="text-sm font-extrabold">Delivered vs Failed & Read Trends</h3>
              <p className="mt-0.5 mb-4 text-[11px] text-white/45">Real delivery telemetry over selected period</p>
              <div className="h-[240px]">
                <ResponsiveContainer>
                  <AreaChart data={dash?.series || []}>
                    <CartesianGrid vertical={false} stroke="rgba(255,255,255,.06)" />
                    <XAxis dataKey="label" tick={{ fontSize: 10, fill: "rgba(255,255,255,.5)" }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 10, fill: "rgba(255,255,255,.5)" }} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={{ background: "#061315", border: "1px solid rgba(43,255,255,.2)", borderRadius: 12, fontSize: 12 }} />
                    <Area type="monotone" dataKey="delivered" stroke="#2bffff" fill="rgba(43,255,255,.15)" strokeWidth={2} />
                    <Area type="monotone" dataKey="read" stroke="#a855f7" fill="rgba(168,85,247,.12)" strokeWidth={2} />
                    <Area type="monotone" dataKey="failed" stroke="#fb7185" fill="rgba(251,113,133,.1)" strokeWidth={2} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div className="rounded-2xl border border-white/10 bg-[#051214] p-5">
              <h3 className="text-sm font-extrabold">In-App vs Email Channel Volume</h3>
              <p className="mt-0.5 mb-4 text-[11px] text-white/45">Channel distribution across deliveries</p>
              <div className="h-[240px]">
                <ResponsiveContainer>
                  <BarChart data={dash?.series || []}>
                    <CartesianGrid vertical={false} stroke="rgba(255,255,255,.06)" />
                    <XAxis dataKey="label" tick={{ fontSize: 10, fill: "rgba(255,255,255,.5)" }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 10, fill: "rgba(255,255,255,.5)" }} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={{ background: "#061315", border: "1px solid rgba(43,255,255,.2)", borderRadius: 12, fontSize: 12 }} />
                    <Bar dataKey="in_app" name="In-App" fill="#2bffff" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="email" name="Email" fill="#a855f7" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Lower Overview Panels */}
          <div className="grid gap-5 lg:grid-cols-2">
            <div className="rounded-2xl border border-white/10 bg-[#051214] p-5">
              <h3 className="text-sm font-extrabold">Recent Announcements</h3>
              <div className="mt-3 space-y-2.5">
                {(dash?.recent_announcements || []).length === 0 ? (
                  <p className="py-6 text-center text-xs text-white/45">No announcements sent yet.</p>
                ) : (
                  (dash?.recent_announcements || []).map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => void openCampaignDetails(c)}
                      className="flex w-full items-center justify-between rounded-xl border border-white/10 bg-white/[.02] p-3 text-left hover:bg-white/[.05]"
                    >
                      <div className="min-w-0 pr-3">
                        <p className="truncate text-xs font-bold">{c.title}</p>
                        <p className="mt-0.5 text-[10px] text-white/45">
                          {c.category_label} · {c.delivered_count}/{c.total_recipients} delivered · {c.read_count} read
                        </p>
                      </div>
                      <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${STATUS_TONE[c.status] || ""}`}>
                        {c.status_label}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-white/10 bg-[#051214] p-5">
              <h3 className="text-sm font-extrabold">Scheduled & Attention Required</h3>
              <div className="mt-3 space-y-2.5">
                {[...(dash?.attention_list || []), ...(dash?.scheduled_list || [])].slice(0, 5).length === 0 ? (
                  <p className="py-6 text-center text-xs text-white/45">All caught up — no scheduled or failed items.</p>
                ) : (
                  [...(dash?.attention_list || []), ...(dash?.scheduled_list || [])].slice(0, 5).map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => void openCampaignDetails(c)}
                      className="flex w-full items-center justify-between rounded-xl border border-white/10 bg-white/[.02] p-3 text-left hover:bg-white/[.05]"
                    >
                      <div className="min-w-0 pr-3">
                        <p className="truncate text-xs font-bold">{c.title}</p>
                        <p className="mt-0.5 text-[10px] text-white/45">
                          {c.scheduled_at ? `Scheduled: ${new Date(c.scheduled_at).toLocaleString()}` : `${c.failed_count} failed deliveries`}
                        </p>
                      </div>
                      <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${STATUS_TONE[c.status] || ""}`}>
                        {c.status_label}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TABS 2-6: NOTIFICATION CAMPAIGNS TABLE */}
      {["All Notifications", "Announcements", "Scheduled", "Drafts", "Automated Notifications"].includes(tab) && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-white/10 bg-[#051214] p-3">
            <div className="relative flex-1 min-w-[200px]">
              <Search size={14} className="absolute left-3 top-3 text-white/40" />
              <input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search notifications..."
                className="w-full rounded-xl border border-white/10 bg-black/30 py-2 pl-9 pr-3 text-xs outline-none"
              />
            </div>
            <select
              value={catFilter}
              onChange={(e) => {
                setCatFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-xl border border-white/10 bg-[#07181b] px-3 py-2 text-xs text-white/80"
            >
              <option value="">All Categories</option>
              {(options?.categories_choices || []).map((c) => (
                <option key={c.value} value={c.value}>{c.label}</option>
              ))}
            </select>
            <select
              value={prioFilter}
              onChange={(e) => {
                setPrioFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-xl border border-white/10 bg-[#07181b] px-3 py-2 text-xs text-white/80"
            >
              <option value="">All Priorities</option>
              {(options?.priority_choices || []).map((p) => (
                <option key={p.value} value={p.value}>{p.label}</option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-xl border border-white/10 bg-[#07181b] px-3 py-2 text-xs text-white/80"
            >
              <option value="">All Statuses</option>
              <option value="draft">Draft</option>
              <option value="scheduled">Scheduled</option>
              <option value="sent">Sent</option>
              <option value="partially_delivered">Partially Delivered</option>
              <option value="failed">Failed</option>
              <option value="cancelled">Cancelled</option>
            </select>
            <select
              value={channelFilter}
              onChange={(e) => {
                setChannelFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-xl border border-white/10 bg-[#07181b] px-3 py-2 text-xs text-white/80"
            >
              <option value="">All Channels</option>
              <option value="in_app">In-App</option>
              <option value="email">Email</option>
              <option value="push">Browser Push</option>
            </select>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-white/10 bg-[#051214]">
            <table className="w-full min-w-[980px] text-left text-xs">
              <thead className="border-b border-white/10 bg-white/[.03] text-[10px] uppercase tracking-wider text-white/45">
                <tr>
                  <th className="px-4 py-3">Title</th>
                  <th>Category</th>
                  <th>Priority</th>
                  <th>Channels</th>
                  <th>Recipients</th>
                  <th>Delivered</th>
                  <th>Read</th>
                  <th>Rate</th>
                  <th>Status</th>
                  <th className="px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={10} className="px-4 py-10 text-center text-white/45">Loading...</td></tr>
                ) : campaigns.length === 0 ? (
                  <tr><td colSpan={10} className="px-4 py-10 text-center text-white/45">No notifications found.</td></tr>
                ) : (
                  campaigns.map((c) => (
                    <tr key={c.id} className="border-b border-white/[.06] hover:bg-white/[.02]">
                      <td className="px-4 py-3">
                        <button type="button" onClick={() => void openCampaignDetails(c)} className="text-left font-bold hover:text-[#2bffff]">
                          {c.title}
                        </button>
                        <p className="text-[10px] text-white/45">{c.created_by} · {new Date(c.created_at).toLocaleDateString()}</p>
                      </td>
                      <td className="text-white/70">{c.category_label}</td>
                      <td>
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${PRIORITY_TONE[c.priority] || ""}`}>
                          {c.priority}
                        </span>
                      </td>
                      <td className="text-[11px] text-white/65">{c.channels.join(", ")}</td>
                      <td>{c.total_recipients}</td>
                      <td>{c.delivered_count}</td>
                      <td>{c.read_count}</td>
                      <td>{c.delivery_rate}%</td>
                      <td>
                        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${STATUS_TONE[c.status] || ""}`}>
                          {c.status_label}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button type="button" onClick={() => void openCampaignDetails(c)} title="View analytics" className="rounded-lg p-1.5 hover:bg-white/10">
                            <Eye size={14} />
                          </button>
                          {c.status === "draft" && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingDraft(c);
                                  setComposerOpen(true);
                                }}
                                title="Edit draft"
                                className="rounded-lg p-1.5 hover:bg-white/10"
                              >
                                <Edit3 size={14} />
                              </button>
                              <button type="button" onClick={() => void deleteDraft(c)} title="Delete draft" className="rounded-lg p-1.5 text-rose-300 hover:bg-white/10">
                                <Trash2 size={14} />
                              </button>
                            </>
                          )}
                          {c.status === "scheduled" && (
                            <button type="button" onClick={() => void cancelCampaign(c)} title="Cancel scheduled" className="rounded-lg p-1.5 text-amber-300 hover:bg-white/10">
                              <XCircle size={14} />
                            </button>
                          )}
                          {c.failed_count > 0 && (
                            <button type="button" onClick={() => void retryCampaign(c)} title="Retry failed" className="rounded-lg p-1.5 text-[#2bffff] hover:bg-white/10">
                              <RefreshCw size={14} />
                            </button>
                          )}
                          <button type="button" onClick={() => void duplicateCampaign(c)} title="Duplicate" className="rounded-lg p-1.5 hover:bg-white/10">
                            <Copy size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {campTotal > 12 && (
            <div className="flex items-center justify-between text-xs text-white/60">
              <span>Showing page {page} ({campTotal} total)</span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                  className="rounded-lg border border-white/15 px-3 py-1.5 disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={page * 12 >= campTotal}
                  onClick={() => setPage((p) => p + 1)}
                  className="rounded-lg border border-white/15 px-3 py-1.5 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 7: TEMPLATES */}
      {tab === "Templates" && (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {templates.map((t) => (
            <div key={t.id} className="flex flex-col justify-between rounded-2xl border border-white/10 bg-[#051214] p-5">
              <div>
                <div className="flex items-center justify-between">
                  <span className="rounded-full bg-[#2bffff]/15 px-2.5 py-0.5 text-[10px] font-bold text-[#2bffff]">
                    {t.category}
                  </span>
                  <span className="text-[10px] text-white/45">{t.key}</span>
                </div>
                <h3 className="mt-3 text-sm font-extrabold">{t.name}</h3>
                <p className="mt-1 text-xs text-white/60">{t.subject_template}</p>
                <p className="mt-2 text-[10px] text-white/40">Variables: {t.variables.map((v) => `{{${v}}}`).join(", ")}</p>
              </div>
              <div className="mt-4 flex gap-2">
                <button
                  type="button"
                  onClick={() => setEditingTpl(t)}
                  className="flex-1 rounded-xl border border-white/15 py-2 text-xs font-bold hover:bg-white/5"
                >
                  {isInstructor ? "Preview" : "Edit & Preview"}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* TAB 8: DELIVERY LOGS (FAILED DELIVERIES) */}
      {tab === "Delivery Logs" && (
        <div className="rounded-2xl border border-white/10 bg-[#051214] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-extrabold">Failed Deliveries Monitor</h3>
              <p className="text-xs text-white/50">Inspect provider failures and retry individual campaigns.</p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] text-left text-xs">
              <thead className="border-b border-white/10 text-[10px] uppercase text-white/45">
                <tr>
                  <th className="py-2.5">Notification</th>
                  <th>Recipient</th>
                  <th>Channel</th>
                  <th>Reason</th>
                  <th>Retries</th>
                </tr>
              </thead>
              <tbody>
                {failedList.length === 0 ? (
                  <tr><td colSpan={5} className="py-8 text-center text-white/45">No failed deliveries recorded.</td></tr>
                ) : (
                  failedList.map((d) => (
                    <tr key={d.id} className="border-b border-white/[.06]">
                      <td className="py-3 font-bold">{d.campaign_title}</td>
                      <td>{d.recipient_name}</td>
                      <td className="uppercase text-[10px]">{d.channel}</td>
                      <td className="text-rose-300">{d.failure_reason}</td>
                      <td>{d.retry_count}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 9: SETTINGS */}
      {tab === "Settings" && !isInstructor && settingsData && (
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="rounded-2xl border border-white/10 bg-[#051214] p-6 space-y-4">
            <h3 className="text-base font-extrabold">Global Notification Settings</h3>
            <label className="block text-xs">
              <span className="text-white/60">Retention Period (days)</span>
              <input
                type="number"
                value={settingsData.retention_days}
                onChange={(e) => setSettingsData({ ...settingsData, retention_days: Number(e.target.value) })}
                className="mt-1.5 w-full rounded-xl border border-white/15 bg-black/30 px-3 py-2 text-xs"
              />
            </label>
            <label className="block text-xs">
              <span className="text-white/60">Max Delivery Retries</span>
              <input
                type="number"
                value={settingsData.max_retries}
                onChange={(e) => setSettingsData({ ...settingsData, max_retries: Number(e.target.value) })}
                className="mt-1.5 w-full rounded-xl border border-white/15 bg-black/30 px-3 py-2 text-xs"
              />
            </label>
            <label className="flex items-center justify-between rounded-xl border border-white/10 p-3 text-xs">
              <span>Allow Instructors to Send Course Announcements</span>
              <input
                type="checkbox"
                checked={settingsData.allow_instructor_announcements}
                onChange={(e) => setSettingsData({ ...settingsData, allow_instructor_announcements: e.target.checked })}
                className="accent-[#2bffff]"
              />
            </label>
            <button
              type="button"
              onClick={async () => {
                await notifApi("notifications/settings/", {
                  method: "PATCH",
                  body: JSON.stringify(settingsData),
                });
                setNotice("Notification settings saved.");
              }}
              className="rounded-xl bg-[#2bffff] px-4 py-2.5 text-xs font-bold text-black"
            >
              Save Settings
            </button>
          </div>

          <div className="rounded-2xl border border-white/10 bg-[#051214] p-6 space-y-3">
            <h3 className="text-base font-extrabold">Channel Provider Status</h3>
            {[
              ["In-App Notifications", true, "Database + real-time polling active"],
              ["Email Delivery", Boolean(options?.capabilities.email), options?.capabilities.email ? "Django EMAIL_HOST configured" : "Configure EMAIL_HOST in .env"],
              ["Browser Web Push", Boolean(options?.capabilities.push), options?.capabilities.push ? "VAPID keys configured" : "Set VAPID_PUBLIC_KEY & VAPID_PRIVATE_KEY"],
            ].map(([name, ok, desc]) => (
              <div key={String(name)} className="flex items-center justify-between rounded-xl border border-white/10 p-3.5 text-xs">
                <div>
                  <p className="font-bold">{name}</p>
                  <p className="text-[11px] text-white/50">{desc}</p>
                </div>
                <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${ok ? "bg-emerald-500/15 text-emerald-300" : "bg-amber-500/15 text-amber-300"}`}>
                  {ok ? "Configured" : "Not Configured"}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* NEW ANNOUNCEMENT / DRAFT COMPOSER MODAL */}
      {composerOpen && (
        <AnnouncementComposerModal
          options={options}
          isInstructor={isInstructor}
          initialDraft={editingDraft}
          onClose={() => setComposerOpen(false)}
          onDone={(msg) => {
            setNotice(msg);
            setComposerOpen(false);
            loadDashboard();
            loadCampaigns();
          }}
        />
      )}

      {/* CAMPAIGN ANALYTICS & RECIPIENT DELIVERY DRAWER */}
      {selectedCampaign && (
        <div className="fixed inset-0 z-[80] flex justify-end bg-black/70 backdrop-blur-sm" onClick={() => setSelectedCampaign(null)}>
          <div
            onClick={(e) => e.stopPropagation()}
            className="h-full w-full max-w-2xl overflow-y-auto border-l border-[#2bffff]/20 bg-[#051214] p-6 text-white shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${STATUS_TONE[selectedCampaign.status] || ""}`}>
                  {selectedCampaign.status_label}
                </span>
                <h3 className="mt-2 text-xl font-extrabold">{selectedCampaign.title}</h3>
                <p className="mt-1 text-xs text-white/50">{selectedCampaign.category_label} · Created by {selectedCampaign.created_by}</p>
              </div>
              <button type="button" onClick={() => setSelectedCampaign(null)} className="rounded-lg border border-white/15 p-2">
                <X size={16} />
              </button>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                ["Recipients", selectedCampaign.total_recipients],
                ["Delivered", `${selectedCampaign.delivered_count} (${selectedCampaign.delivery_rate}%)`],
                ["Read", `${selectedCampaign.read_count} (${selectedCampaign.read_rate}%)`],
                ["Clicks / CTR", `${selectedCampaign.click_count} (${selectedCampaign.ctr}%)`],
              ].map(([k, v]) => (
                <div key={String(k)} className="rounded-xl border border-white/10 bg-white/[.03] p-3">
                  <p className="text-[10px] text-white/45">{k}</p>
                  <p className="mt-1 text-sm font-extrabold">{v}</p>
                </div>
              ))}
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <a
                href={`/api/notifications/campaigns/${selectedCampaign.id}/export/`}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 px-3 py-2 text-xs font-bold hover:bg-white/5"
              >
                <Download size={13} /> Export CSV
              </a>
              {selectedCampaign.failed_count > 0 && (
                <button
                  type="button"
                  onClick={() => void retryCampaign(selectedCampaign)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#2bffff] px-3 py-2 text-xs font-bold text-black"
                >
                  <RefreshCw size={13} /> Retry Failed ({selectedCampaign.failed_count})
                </button>
              )}
              <button
                type="button"
                onClick={() => void duplicateCampaign(selectedCampaign)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 px-3 py-2 text-xs font-bold hover:bg-white/5"
              >
                <Copy size={13} /> Duplicate
              </button>
            </div>

            <div className="mt-6">
              <div className="mb-3 flex items-center justify-between">
                <h4 className="text-sm font-extrabold">Recipient Delivery Status</h4>
                <select
                  value={delivStatusFilter}
                  onChange={(e) => setDelivStatusFilter(e.target.value)}
                  className="rounded-lg border border-white/15 bg-[#07181b] px-2.5 py-1.5 text-xs"
                >
                  <option value="">All statuses</option>
                  <option value="delivered">Delivered</option>
                  <option value="read">Read</option>
                  <option value="failed">Failed</option>
                </select>
              </div>
              <div className="space-y-2">
                {deliveries.length === 0 ? (
                  <p className="py-6 text-center text-xs text-white/45">No delivery logs yet.</p>
                ) : (
                  deliveries.map((d) => (
                    <div key={d.id} className="flex items-center justify-between rounded-xl border border-white/10 p-3 text-xs">
                      <div>
                        <p className="font-bold">{d.recipient_name}</p>
                        <p className="text-[10px] text-white/45">
                          {d.channel.toUpperCase()} {d.recipient_email ? `· ${d.recipient_email}` : ""}
                        </p>
                        {d.failure_reason && <p className="mt-0.5 text-[10px] text-rose-300">{d.failure_reason}</p>}
                      </div>
                      <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-[10px] font-bold uppercase">
                        {d.status}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TEMPLATE EDITOR / PREVIEW MODAL */}
      {editingTpl && (
        <div className="fixed inset-0 z-[80] grid place-items-center bg-black/70 p-4 backdrop-blur-sm" onClick={() => setEditingTpl(null)}>
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-lg rounded-2xl border border-white/15 bg-[#051214] p-6 text-white space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold">{editingTpl.name}</h3>
              <button type="button" onClick={() => setEditingTpl(null)}><X size={16} /></button>
            </div>
            <input
              disabled={isInstructor}
              value={editingTpl.subject_template}
              onChange={(e) => setEditingTpl({ ...editingTpl, subject_template: e.target.value })}
              className="w-full rounded-xl border border-white/15 bg-black/30 px-3 py-2 text-xs"
            />
            <textarea
              disabled={isInstructor}
              rows={5}
              value={editingTpl.body_html_template}
              onChange={(e) => setEditingTpl({ ...editingTpl, body_html_template: e.target.value })}
              className="w-full rounded-xl border border-white/15 bg-black/30 p-3 text-xs font-mono"
            />
            {!isInstructor && (
              <button
                type="button"
                onClick={async () => {
                  await notifApi(`notifications/templates/${editingTpl.id}/`, {
                    method: "PATCH",
                    body: JSON.stringify({
                      subject_template: editingTpl.subject_template,
                      body_html_template: editingTpl.body_html_template,
                    }),
                  });
                  setNotice("Template updated.");
                  setEditingTpl(null);
                }}
                className="rounded-xl bg-[#2bffff] px-4 py-2 text-xs font-bold text-black"
              >
                Save Template
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function AnnouncementComposerModal({
  options,
  isInstructor,
  initialDraft,
  onClose,
  onDone,
}: {
  options: OptionsPayload | null;
  isInstructor: boolean;
  initialDraft: CampaignRecord | null;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [title, setTitle] = useState(initialDraft?.title || "");
  const [messageHtml, setMessageHtml] = useState(initialDraft?.message_html || "<p></p>");
  const [category, setCategory] = useState(initialDraft?.category || (isInstructor ? "course" : "general"));
  const [priority, setPriority] = useState(initialDraft?.priority || "normal");
  const [channels, setChannels] = useState<string[]>(initialDraft?.channels || ["in_app"]);
  const [audienceType, setAudienceType] = useState(
    initialDraft?.audience_type || (isInstructor ? "specific_courses" : "all_students")
  );
  const [selectedCourses, setSelectedCourses] = useState<number[]>(
    ((initialDraft?.audience_filters?.course_ids as number[]) || [])
  );
  const [selectedUsers, setSelectedUsers] = useState<number[]>(
    ((initialDraft?.audience_filters?.user_ids as number[]) || [])
  );
  const [excludedUsers, setExcludedUsers] = useState<number[]>(
    ((initialDraft?.audience_filters?.excluded_user_ids as number[]) || [])
  );
  const [incompleteOnly, setIncompleteOnly] = useState(false);
  const [upcomingLiveOnly, setUpcomingLiveOnly] = useState(false);
  const [actionUrl, setActionUrl] = useState(initialDraft?.action_url || "");
  const [actionLabel, setActionLabel] = useState(initialDraft?.action_label || "");
  const [scheduleDate, setScheduleDate] = useState("");
  const [scheduleTime, setScheduleTime] = useState("");
  const [timezoneName, setTimezoneName] = useState(
    typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : "UTC"
  );
  const [previewMode, setPreviewMode] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<"send" | "schedule" | "draft">("send");
  const [recipientPreview, setRecipientPreview] = useState<{
    estimated_count: number;
    audience_label: string;
    sample_recipients: { id: number; name: string; email: string }[];
  } | null>(null);
  const [err, setErr] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const editorRef = useRef<HTMLTextAreaElement | null>(null);

  const audienceFilters = {
    course_ids: selectedCourses,
    user_ids: selectedUsers,
    excluded_user_ids: excludedUsers,
    incomplete_only: incompleteOnly,
    upcoming_live_only: upcomingLiveOnly,
  };

  useEffect(() => {
    const id = window.setTimeout(() => {
      notifApi<typeof recipientPreview>("notifications/preview-audience/", {
        method: "POST",
        body: JSON.stringify({ audience_type: audienceType, audience_filters: audienceFilters }),
      })
        .then((res) => setRecipientPreview(res))
        .catch(() => {});
    }, 250);
    return () => window.clearTimeout(id);
  }, [audienceType, JSON.stringify(audienceFilters)]);

  const insertTag = (open: string, close: string) => {
    const el = editorRef.current;
    if (!el) return;
    const start = el.selectionStart || 0;
    const end = el.selectionEnd || 0;
    const sel = messageHtml.slice(start, end) || "text";
    setMessageHtml(`${messageHtml.slice(0, start)}${open}${sel}${close}${messageHtml.slice(end)}`);
  };

  const toggleChannel = (ch: string) => {
    setChannels((prev) => (prev.includes(ch) ? prev.filter((x) => x !== ch) : [...prev, ch]));
  };

  const submitCampaign = async (action: "draft" | "schedule" | "send") => {
    setErr("");
    if (!title.trim()) {
      setErr("Announcement title is required.");
      return;
    }
    let scheduledIso: string | undefined;
    if (action === "schedule") {
      if (!scheduleDate || !scheduleTime) {
        setErr("Please pick a scheduled date and time.");
        return;
      }
      scheduledIso = `${scheduleDate}T${scheduleTime}:00`;
    }
    setSubmitting(true);
    try {
      const payload = {
        title: title.trim(),
        message_html: messageHtml,
        category,
        priority,
        channels: channels.length ? channels : ["in_app"],
        audience_type: audienceType,
        audience_filters: audienceFilters,
        action_url: actionUrl.trim(),
        action_label: actionLabel.trim(),
        action,
        scheduled_at: scheduledIso,
        timezone_name: timezoneName,
      };
      if (initialDraft) {
        await notifApi(`notifications/campaigns/${initialDraft.id}/`, {
          method: "PATCH",
          body: JSON.stringify({ ...payload, op: action === "send" ? "send" : "update" }),
        });
      } else {
        await notifApi("notifications/campaigns/", {
          method: "POST",
          body: JSON.stringify(payload),
        });
      }
      onDone(
        action === "draft"
          ? "Announcement saved as draft."
          : action === "schedule"
          ? "Announcement scheduled successfully."
          : "Announcement dispatched to recipients."
      );
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Failed to process announcement.");
    } finally {
      setSubmitting(false);
      setConfirmOpen(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm" onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-3xl border border-[#2bffff]/20 bg-[#051214] p-6 text-white shadow-2xl space-y-5"
      >
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-lg font-extrabold">{initialDraft ? "Edit Draft Announcement" : "New Announcement"}</h3>
            <p className="text-xs text-white/50">Rich-text announcement with multi-channel delivery & backend-verified targeting.</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg border border-white/15 p-2"><X size={16} /></button>
        </div>

        {err && <p className="rounded-xl border border-rose-500/30 bg-rose-500/15 px-3.5 py-2.5 text-xs text-rose-200">{err}</p>}

        <div className="grid gap-3 sm:grid-cols-3">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Announcement title"
            className="sm:col-span-3 rounded-xl border border-white/15 bg-black/30 px-3.5 py-2.5 text-xs outline-none focus:border-[#2bffff]/45"
          />
          <select value={category} onChange={(e) => setCategory(e.target.value)} className="rounded-xl border border-white/15 bg-[#07181b] px-3 py-2 text-xs">
            {(options?.categories_choices || []).map((c) => (
              <option key={c.value} value={c.value}>{c.label}</option>
            ))}
          </select>
          <select value={priority} onChange={(e) => setPriority(e.target.value)} className="rounded-xl border border-white/15 bg-[#07181b] px-3 py-2 text-xs">
            {(options?.priority_choices || []).map((p) => (
              <option key={p.value} value={p.value}>Priority: {p.label}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setPreviewMode((v) => !v)}
            className="rounded-xl border border-white/15 px-3 py-2 text-xs font-bold hover:bg-white/5"
          >
            {previewMode ? "Edit Content" : "Preview Rich Text"}
          </button>
        </div>

        {/* Rich Text Editor */}
        <div className="rounded-2xl border border-white/15 bg-black/25 p-3 space-y-2">
          <div className="flex flex-wrap items-center gap-1.5 border-b border-white/10 pb-2">
            <button type="button" onClick={() => insertTag("<strong>", "</strong>")} className="rounded-lg p-1.5 hover:bg-white/10" title="Bold"><Bold size={13} /></button>
            <button type="button" onClick={() => insertTag("<em>", "</em>")} className="rounded-lg p-1.5 hover:bg-white/10" title="Italic"><Italic size={13} /></button>
            <button type="button" onClick={() => insertTag("<h3>", "</h3>")} className="rounded-lg p-1.5 hover:bg-white/10" title="Heading"><Heading2 size={13} /></button>
            <button type="button" onClick={() => insertTag("<ul><li>", "</li></ul>")} className="rounded-lg p-1.5 hover:bg-white/10" title="List"><List size={13} /></button>
            <button type="button" onClick={() => insertTag('<a href="https://">', "</a>")} className="rounded-lg p-1.5 hover:bg-white/10" title="Link"><Link2 size={13} /></button>
          </div>
          {previewMode ? (
            <div className="min-h-[120px] p-2 text-xs leading-relaxed text-white/85 prose prose-invert" dangerouslySetInnerHTML={{ __html: messageHtml }} />
          ) : (
            <textarea
              ref={editorRef}
              rows={5}
              value={messageHtml}
              onChange={(e) => setMessageHtml(e.target.value)}
              placeholder="Write your announcement..."
              className="w-full resize-y bg-transparent text-xs outline-none"
            />
          )}
        </div>

        {/* Channels */}
        <div className="space-y-2">
          <p className="text-xs font-bold text-white/75">Delivery Channels</p>
          <div className="flex flex-wrap gap-2">
            {[
              ["in_app", "In-App Notification", true],
              ["email", "Email", Boolean(options?.capabilities.email)],
              ["push", "Browser Push", Boolean(options?.capabilities.push)],
            ].map(([ch, label, available]) => (
              <label
                key={String(ch)}
                className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs ${
                  channels.includes(String(ch)) ? "border-[#2bffff]/50 bg-[#2bffff]/15 text-[#2bffff]" : "border-white/10 bg-white/[.02] text-white/65"
                } ${!available ? "opacity-50" : "cursor-pointer"}`}
              >
                <input
                  type="checkbox"
                  disabled={!available}
                  checked={channels.includes(String(ch))}
                  onChange={() => toggleChannel(String(ch))}
                  className="accent-[#2bffff]"
                />
                <span>{label}</span>
                {!available && <span className="text-[10px] text-amber-300">(Not configured)</span>}
              </label>
            ))}
          </div>
        </div>

        {/* Audience Targeting */}
        <div className="rounded-2xl border border-white/10 bg-white/[.02] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-xs font-extrabold">Audience Targeting</p>
            <span className="rounded-full bg-[#2bffff]/15 px-2.5 py-0.5 text-[11px] font-bold text-[#2bffff]">
              Est. {recipientPreview?.estimated_count ?? 0} recipient(s)
            </span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <select
              value={audienceType}
              onChange={(e) => setAudienceType(e.target.value)}
              className="rounded-xl border border-white/15 bg-[#07181b] px-3 py-2 text-xs"
            >
              {!isInstructor && <option value="all_students">All Students</option>}
              {!isInstructor && <option value="active_students">Active Students</option>}
              {!isInstructor && <option value="inactive_students">Inactive Students</option>}
              {!isInstructor && <option value="recently_enrolled">Recently Enrolled (14d)</option>}
              {!isInstructor && <option value="pending_payments">Students with Pending Payments</option>}
              <option value="specific_courses">Specific Courses</option>
              {!isInstructor && <option value="course_categories">Course Category</option>}
              <option value="individual_students">Individual Students</option>
              {!isInstructor && <option value="all_instructors">All Instructors</option>}
            </select>

            <select
              multiple
              value={selectedCourses.map(String)}
              onChange={(e) =>
                setSelectedCourses(Array.from(e.target.selectedOptions).map((o) => Number(o.value)))
              }
              className="h-20 rounded-xl border border-white/15 bg-[#07181b] p-2 text-xs"
            >
              {(options?.courses || []).map((c) => (
                <option key={c.id} value={c.id}>{c.title}</option>
              ))}
            </select>
          </div>
          <div className="flex flex-wrap gap-4 text-xs text-white/75">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={incompleteOnly} onChange={(e) => setIncompleteOnly(e.target.checked)} className="accent-[#2bffff]" />
              Incomplete courses only
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={upcomingLiveOnly} onChange={(e) => setUpcomingLiveOnly(e.target.checked)} className="accent-[#2bffff]" />
              Upcoming live class only
            </label>
          </div>
        </div>

        {/* Optional Action Link + Scheduling */}
        <div className="grid gap-3 sm:grid-cols-2">
          <input
            value={actionUrl}
            onChange={(e) => setActionUrl(e.target.value)}
            placeholder="Action URL (e.g. /dashboard/student?tab=Live+Classes)"
            className="rounded-xl border border-white/15 bg-black/30 px-3 py-2 text-xs"
          />
          <input
            value={actionLabel}
            onChange={(e) => setActionLabel(e.target.value)}
            placeholder="Action Button Label (e.g. View Course)"
            className="rounded-xl border border-white/15 bg-black/30 px-3 py-2 text-xs"
          />
          <input type="date" value={scheduleDate} onChange={(e) => setScheduleDate(e.target.value)} className="rounded-xl border border-white/15 bg-black/30 px-3 py-2 text-xs" />
          <input type="time" value={scheduleTime} onChange={(e) => setScheduleTime(e.target.value)} className="rounded-xl border border-white/15 bg-black/30 px-3 py-2 text-xs" />
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap justify-end gap-2 border-t border-white/10 pt-4">
          <button type="button" onClick={onClose} className="rounded-xl border border-white/15 px-4 py-2 text-xs font-bold text-white/75">
            Cancel
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => void submitCampaign("draft")}
            className="rounded-xl border border-white/20 px-4 py-2 text-xs font-bold hover:bg-white/5"
          >
            Save Draft
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => {
              setPendingAction("schedule");
              setConfirmOpen(true);
            }}
            className="rounded-xl border border-[#2bffff]/40 bg-[#2bffff]/15 px-4 py-2 text-xs font-bold text-[#2bffff]"
          >
            Schedule
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => {
              setPendingAction("send");
              setConfirmOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#2bffff] px-5 py-2 text-xs font-extrabold text-black"
          >
            <Send size={13} /> Send Now
          </button>
        </div>

        {confirmOpen && (
          <div className="rounded-2xl border border-amber-400/30 bg-amber-500/10 p-4 text-xs space-y-2">
            <p className="font-extrabold text-amber-200">
              Confirm {pendingAction === "schedule" ? "Scheduled Dispatch" : "Immediate Send"}
            </p>
            <p className="text-white/80">
              Title: <strong>{title}</strong> · Audience: <strong>{recipientPreview?.audience_label}</strong> ({recipientPreview?.estimated_count ?? 0} recipients) · Channels: <strong>{channels.join(", ")}</strong>
            </p>
            <div className="flex gap-2 pt-1">
              <button type="button" onClick={() => setConfirmOpen(false)} className="rounded-lg border border-white/15 px-3 py-1.5 font-bold">
                Back
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void submitCampaign(pendingAction)}
                className="rounded-lg bg-[#2bffff] px-4 py-1.5 font-extrabold text-black"
              >
                {submitting ? "Sending..." : "Confirm & Dispatch"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function StudentNotificationsCenter({
  onNavigateTab,
}: {
  onNavigateTab?: (tab: string) => void;
}) {
  const [filter, setFilter] = useState<"all" | "unread" | "read">("all");
  const [category, setCategory] = useState("all");
  const [items, setItems] = useState<
    {
      id: number;
      kind: string;
      category: string;
      priority: string;
      title: string;
      message: string;
      action_url: string;
      metadata: Record<string, unknown>;
      is_read: boolean;
      created_at: string;
    }[]
  >([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);

  const load = useCallback(() => {
    setLoading(true);
    notifApi<{ unread_count: number; notifications: typeof items }>(
      `enrollments/notifications/?filter=${filter}&category=${category}`
    )
      .then((res) => {
        setItems(res.notifications || []);
        setUnreadCount(res.unread_count || 0);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [filter, category]);

  useEffect(() => {
    load();
    const id = window.setInterval(load, 15000);
    return () => window.clearInterval(id);
  }, [load]);

  const markRead = async (notificationId?: number) => {
    const res = await notifApi<{ unread_count: number }>("enrollments/notifications/read/", {
      method: "POST",
      body: JSON.stringify(notificationId ? { notification_id: notificationId } : {}),
    });
    setUnreadCount(res.unread_count);
    load();
  };

  const handleAction = async (n: (typeof items)[number]) => {
    await notifApi(`enrollments/notifications/${n.id}/click/`, { method: "POST" }).catch(() => {});
    if (n.kind === "live_class" || n.category === "live_class") {
      onNavigateTab?.("Live Classes");
    } else if (n.kind === "certificate" || n.category === "certificate") {
      onNavigateTab?.("Certificates");
    } else if (n.action_url && n.action_url.startsWith("/")) {
      window.location.assign(n.action_url);
    } else {
      onNavigateTab?.("My Courses");
    }
    load();
  };

  return (
    <div className="page-enter space-y-5 text-white">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#2bffff]">Notification Center</p>
          <h2 className="mt-1 text-2xl font-extrabold">Notifications & Updates</h2>
          <p className="mt-1 text-xs text-white/55">{unreadCount} unread notification(s)</p>
        </div>
        {unreadCount > 0 && (
          <button
            type="button"
            onClick={() => void markRead()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#2bffff]/30 bg-[#2bffff]/15 px-3.5 py-2 text-xs font-bold text-[#2bffff]"
          >
            <CheckCheck size={14} /> Mark all as read
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1.5 rounded-xl border border-white/10 bg-[#051214] p-1">
          {(["all", "unread", "read"] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold capitalize ${
                filter === f ? "bg-[#2bffff]/15 text-[#2bffff]" : "text-white/55"
              }`}
            >
              {f}
            </button>
          ))}
        </div>
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="rounded-xl border border-white/10 bg-[#051214] px-3 py-2 text-xs text-white/80"
        >
          <option value="all">All Categories</option>
          <option value="live_class">Live Classes</option>
          <option value="course">Course Updates</option>
          <option value="certificate">Certificates</option>
          <option value="payment">Payments</option>
          <option value="system">System Alerts</option>
        </select>
      </div>

      <div className="space-y-2.5">
        {loading && items.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-[#051214] p-10 text-center text-xs text-white/45">
            Loading notifications...
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-[#051214] p-10 text-center text-xs text-white/45">
            No notifications match this filter.
          </div>
        ) : (
          items.map((n) => (
            <div
              key={n.id}
              className={`flex flex-col gap-3 rounded-2xl border p-4 sm:flex-row sm:items-center sm:justify-between ${
                n.is_read ? "border-white/10 bg-[#051214]" : "border-[#2bffff]/30 bg-[#071b1e]"
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  {!n.is_read && <span className="size-2 rounded-full bg-[#2bffff]" />}
                  <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-bold uppercase text-white/65">
                    {(n.category || n.kind).replace("_", " ")}
                  </span>
                  <span className="text-[10px] text-white/40">{new Date(n.created_at).toLocaleString()}</span>
                </div>
                <h3 className="mt-1.5 text-sm font-bold">{n.title}</h3>
                <p className="mt-1 text-xs leading-relaxed text-white/65">{n.message}</p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {!n.is_read && (
                  <button
                    type="button"
                    onClick={() => void markRead(n.id)}
                    className="rounded-xl border border-white/15 px-3 py-2 text-xs font-bold text-white/75 hover:bg-white/5"
                  >
                    Mark read
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleAction(n)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#2bffff] px-3.5 py-2 text-xs font-bold text-black"
                >
                  Open <ExternalLink size={12} />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
