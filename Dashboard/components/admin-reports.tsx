"use client";

import { useCallback, useEffect, useState } from "react";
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
  Award,
  Bell,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  CircleDollarSign,
  Download,
  FileText,
  Filter,
  GraduationCap,
  Radio,
  RefreshCw,
  Search,
  TrendingDown,
  TrendingUp,
  Users,
  X,
} from "lucide-react";

type ReportTab = "overview" | "revenue" | "student_progress" | "attendance" | "notifications";

type FilterOptions = {
  courses: { id: number; title: string; category: string }[];
  categories: string[];
  instructors: { id: number; name: string }[];
};

const PERIOD_OPTIONS = [
  ["today", "Today"],
  ["yesterday", "Yesterday"],
  ["7d", "Last 7 Days"],
  ["30d", "Last 30 Days"],
  ["90d", "Last 90 Days"],
  ["this_month", "This Month"],
  ["last_month", "Last Month"],
  ["this_quarter", "This Quarter"],
  ["last_quarter", "Last Quarter"],
  ["this_year", "This Year"],
  ["last_year", "Last Year"],
  ["all_time", "All Time"],
  ["custom", "Custom Date Range"],
] as const;

const REPORT_TABS: { key: ReportTab; label: string }[] = [
  { key: "overview", label: "Overview" },
  { key: "revenue", label: "Revenue & Orders" },
  { key: "student_progress", label: "Student Progress" },
  { key: "attendance", label: "Live Classes & Attendance" },
  { key: "notifications", label: "Notification Analytics" },
];

export function AdminReportsPage({
  onOpenStudent,
}: {
  onOpenStudent?: (studentId: number | string) => void;
}) {
  const [tab, setTab] = useState<ReportTab>("overview");
  const [period, setPeriod] = useState<string>("30d");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [courseId, setCourseId] = useState("");
  const [category, setCategory] = useState("");
  const [instructorId, setInstructorId] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);

  const [options, setOptions] = useState<FilterOptions>({ courses: [], categories: [], instructors: [] });
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [exportOpen, setExportOpen] = useState(false);

  useEffect(() => {
    fetch("/api/admin/reports/options/", { credentials: "same-origin" })
      .then((res) => (res.ok ? res.json() : null))
      .then((res: FilterOptions | null) => {
        if (res) setOptions(res);
      })
      .catch(() => {});
  }, []);

  const buildQuery = useCallback(
    (includePaging = true) => {
      const p = new URLSearchParams({ period });
      if (period === "custom") {
        if (startDate) p.set("start_date", startDate);
        if (endDate) p.set("end_date", endDate);
      }
      if (courseId) p.set("course_id", courseId);
      if (category) p.set("category", category);
      if (instructorId) p.set("instructor_id", instructorId);
      if (tab === "student_progress" && search.trim()) p.set("q", search.trim());
      if (includePaging) {
        p.set("page", String(page));
        p.set("page_size", "15");
      }
      return p.toString();
    },
    [period, startDate, endDate, courseId, category, instructorId, tab, search, page]
  );

  const loadReport = useCallback(() => {
    if (period === "custom" && (!startDate || !endDate)) {
      setError("Select both start and end dates for custom range.");
      return;
    }
    setLoading(true);
    setError("");
    const endpointMap: Record<ReportTab, string> = {
      overview: "overview",
      revenue: "revenue",
      student_progress: "student-progress",
      attendance: "attendance",
      notifications: "notifications",
    };
    fetch(`/api/admin/reports/${endpointMap[tab]}/?${buildQuery(tab !== "overview")}`, {
      credentials: "same-origin",
    })
      .then(async (res) => {
        const body = (await res.json().catch(() => ({}))) as Record<string, unknown> & { detail?: string };
        if (!res.ok) throw new Error(body.detail || "Could not load report.");
        setData(body);
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "Failed to load report.");
      })
      .finally(() => setLoading(false));
  }, [tab, period, startDate, endDate, buildQuery]);

  useEffect(() => {
    const id = window.setTimeout(loadReport, 150);
    return () => window.clearTimeout(id);
  }, [loadReport]);

  const clearFilters = () => {
    setPeriod("30d");
    setStartDate("");
    setEndDate("");
    setCourseId("");
    setCategory("");
    setInstructorId("");
    setSearch("");
    setPage(1);
  };

  const triggerExport = (format: "csv" | "pdf") => {
    setExportOpen(false);
    const q = buildQuery(false);
    window.open(`/api/admin/reports/export/${format}/?report_type=${tab}&${q}`, "_blank", "noopener,noreferrer");
  };

  const ov = tab === "overview" ? (data as Record<string, any> | null) : null;
  const rev = tab === "revenue" ? (data as Record<string, any> | null) : null;
  const sp = tab === "student_progress" ? (data as Record<string, any> | null) : null;
  const att = tab === "attendance" ? (data as Record<string, any> | null) : null;
  const notif = tab === "notifications" ? (data as Record<string, any> | null) : null;

  return (
    <div className="page-enter space-y-5 text-white">
      {/* Page Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#2bffff]">
            Business Intelligence
          </p>
          <h2 className="mt-1 text-2xl font-extrabold">Reports & Analytics</h2>
          <p className="mt-1 text-xs text-white/55">
            Monitor your institute&apos;s financial performance, student progress, academic activity, and communication effectiveness.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={loadReport}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-[#051214] px-3.5 py-2.5 text-xs font-bold text-white/80 hover:bg-white/5"
          >
            <RefreshCw size={14} className={loading ? "animate-spin text-[#2bffff]" : ""} />
            Refresh
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setExportOpen((v) => !v)}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#2bffff] to-[#a855f7] px-4 py-2.5 text-xs font-extrabold text-slate-950 shadow-lg"
            >
              <Download size={14} />
              Export Report
            </button>
            {exportOpen && (
              <div className="absolute right-0 top-12 z-30 w-48 rounded-2xl border border-[#2bffff]/20 bg-[#061315] p-1.5 shadow-2xl">
                <button
                  type="button"
                  onClick={() => triggerExport("csv")}
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-bold text-white hover:bg-white/10"
                >
                  <FileText size={14} className="text-[#2bffff]" /> Download CSV
                </button>
                <button
                  type="button"
                  onClick={() => triggerExport("pdf")}
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-bold text-white hover:bg-white/10"
                >
                  <FileText size={14} className="text-purple-300" /> Download PDF
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Report Navigation Tabs */}
      <div className="flex gap-1.5 overflow-x-auto rounded-2xl border border-white/10 bg-[#051214] p-1.5 scrollbar-none">
        {REPORT_TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => {
              setTab(t.key);
              setPage(1);
            }}
            className={`whitespace-nowrap rounded-xl px-4 py-2 text-xs font-bold transition ${
              tab === t.key
                ? "bg-[#2bffff]/15 text-[#2bffff]"
                : "text-white/55 hover:bg-white/[.04] hover:text-white"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Global Filtering System */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-white/10 bg-[#051214] p-3">
        <span className="inline-flex items-center gap-1.5 px-2 text-xs font-bold text-white/55">
          <Filter size={13} className="text-[#2bffff]" /> Filters
        </span>
        <select
          value={period}
          onChange={(e) => {
            setPeriod(e.target.value);
            setPage(1);
          }}
          className="rounded-xl border border-white/15 bg-[#07181b] px-3 py-2 text-xs text-white"
        >
          {PERIOD_OPTIONS.map(([val, label]) => (
            <option key={val} value={val}>{label}</option>
          ))}
        </select>

        {period === "custom" && (
          <div className="flex items-center gap-1.5">
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="rounded-xl border border-white/15 bg-black/30 px-2.5 py-1.5 text-xs"
            />
            <span className="text-xs text-white/40">to</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="rounded-xl border border-white/15 bg-black/30 px-2.5 py-1.5 text-xs"
            />
          </div>
        )}

        <select
          value={courseId}
          onChange={(e) => {
            setCourseId(e.target.value);
            setPage(1);
          }}
          className="rounded-xl border border-white/15 bg-[#07181b] px-3 py-2 text-xs text-white"
        >
          <option value="">All Courses</option>
          {options.courses.map((c) => (
            <option key={c.id} value={c.id}>{c.title}</option>
          ))}
        </select>

        <select
          value={category}
          onChange={(e) => {
            setCategory(e.target.value);
            setPage(1);
          }}
          className="rounded-xl border border-white/15 bg-[#07181b] px-3 py-2 text-xs text-white"
        >
          <option value="">All Categories</option>
          {options.categories.map((cat) => (
            <option key={cat} value={cat}>{cat}</option>
          ))}
        </select>

        {tab === "attendance" && (
          <select
            value={instructorId}
            onChange={(e) => {
              setInstructorId(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-white/15 bg-[#07181b] px-3 py-2 text-xs text-white"
          >
            <option value="">All Instructors</option>
            {options.instructors.map((inst) => (
              <option key={inst.id} value={inst.id}>{inst.name}</option>
            ))}
          </select>
        )}

        {tab === "student_progress" && (
          <div className="relative min-w-[200px] flex-1">
            <Search size={13} className="absolute left-3 top-3 text-white/40" />
            <input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search student or course..."
              className="w-full rounded-xl border border-white/15 bg-black/30 py-2 pl-8 pr-3 text-xs outline-none"
            />
          </div>
        )}

        {(period !== "30d" || courseId || category || instructorId || search) && (
          <button
            type="button"
            onClick={clearFilters}
            className="inline-flex items-center gap-1 rounded-xl border border-white/15 px-3 py-2 text-xs font-bold text-white/70 hover:bg-white/5"
          >
            <X size={12} /> Clear
          </button>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* TAB 1: OVERVIEW */}
      {tab === "overview" && (
        <div className="space-y-5">
          <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
            {[
              [
                "Gross Revenue",
                `₹${(ov?.kpis?.financial?.gross_revenue ?? 0).toLocaleString()}`,
                `Net: ₹${(ov?.kpis?.financial?.net_revenue ?? 0).toLocaleString()}`,
                ov?.kpis?.financial?.comparison,
                CircleDollarSign,
              ],
              [
                "Total Enrolments",
                String(ov?.kpis?.academic?.total_enrolments ?? 0),
                `${ov?.kpis?.academic?.active_students ?? 0} unique students · ${ov?.kpis?.academic?.certificates_issued ?? 0} certs`,
                ov?.kpis?.academic?.comparison,
                GraduationCap,
              ],
              [
                "Live Attendance Rate",
                `${ov?.kpis?.live_classes?.average_attendance_rate ?? 0}%`,
                `${ov?.kpis?.live_classes?.completed_sessions ?? 0}/${ov?.kpis?.live_classes?.total_sessions ?? 0} sessions completed`,
                null,
                Radio,
              ],
              [
                "Notifications Delivered",
                String(ov?.kpis?.communication?.successfully_delivered ?? 0),
                `${ov?.kpis?.communication?.read_notifications ?? 0} read · ${ov?.kpis?.communication?.failed_notifications ?? 0} failed`,
                null,
                Bell,
              ],
            ].map(([label, value, sub, comp, IconComp]) => {
              const Icon = IconComp as typeof Bell;
              const cmp = comp as { pct: number; trend: string } | null | undefined;
              return (
                <div key={String(label)} className="rounded-2xl border border-white/10 bg-[#051214] p-5">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-white/55">{label}</p>
                    <Icon size={16} className="text-[#2bffff]" />
                  </div>
                  <p className="mt-2.5 text-2xl font-extrabold">{loading && !ov ? "—" : value}</p>
                  <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-white/50">{sub}</span>
                    {cmp && (
                      <span className={`inline-flex items-center gap-0.5 font-bold ${cmp.trend === "up" ? "text-emerald-400" : "text-rose-400"}`}>
                        {cmp.trend === "up" ? <TrendingUp size={12} /> : <TrendingDown size={12} />}
                        {cmp.pct > 0 ? `+${cmp.pct}%` : `${cmp.pct}%`}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="rounded-2xl border border-white/10 bg-[#051214] p-5">
            <h3 className="text-sm font-extrabold">Revenue & Enrolment Trend</h3>
            <p className="mt-0.5 mb-4 text-xs text-white/45">Real database transactions and enrolments</p>
            <div className="h-[260px]">
              <ResponsiveContainer>
                <AreaChart data={ov?.trend_series || []}>
                  <CartesianGrid vertical={false} stroke="rgba(255,255,255,.06)" />
                  <XAxis dataKey="date" tick={{ fontSize: 10, fill: "rgba(255,255,255,.5)" }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 10, fill: "rgba(255,255,255,.5)" }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ background: "#061315", border: "1px solid rgba(43,255,255,.2)", borderRadius: 12, fontSize: 12 }} />
                  <Area type="monotone" dataKey="revenue" name="Revenue (₹)" stroke="#2bffff" fill="rgba(43,255,255,.15)" strokeWidth={2} />
                  <Area type="monotone" dataKey="enrolments" name="Enrolments" stroke="#a855f7" fill="rgba(168,85,247,.12)" strokeWidth={2} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-white/10 bg-[#051214]">
            <div className="p-4 border-b border-white/10">
              <h3 className="text-sm font-extrabold">Top Performing Courses</h3>
            </div>
            <table className="w-full min-w-[600px] text-left text-xs">
              <thead className="bg-white/[.03] text-[10px] uppercase text-white/45">
                <tr>
                  <th className="px-4 py-3">Course</th>
                  <th>Category</th>
                  <th>Enrolments</th>
                  <th>Revenue</th>
                  <th>Certificates</th>
                  <th>Completion %</th>
                </tr>
              </thead>
              <tbody>
                {(ov?.top_courses || []).length === 0 ? (
                  <tr><td colSpan={6} className="px-4 py-8 text-center text-white/45">No course data in this period.</td></tr>
                ) : (
                  (ov?.top_courses || []).map((c: any) => (
                    <tr key={c.id} className="border-t border-white/[.06]">
                      <td className="px-4 py-3 font-bold">{c.title}</td>
                      <td className="text-white/60">{c.category}</td>
                      <td>{c.enrolments}</td>
                      <td className="font-bold">₹{Number(c.revenue).toLocaleString()}</td>
                      <td>{c.certificates}</td>
                      <td>{c.completion_rate}%</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: REVENUE & ORDERS */}
      {tab === "revenue" && (
        <div className="space-y-5">
          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ["Gross Revenue", `₹${(rev?.summary?.gross_revenue ?? 0).toLocaleString()}`],
              ["Processed Refunds", `₹${(rev?.summary?.total_refunds ?? 0).toLocaleString()}`],
              ["Net Revenue", `₹${(rev?.summary?.net_revenue ?? 0).toLocaleString()}`],
              ["Avg Order Value", `₹${(rev?.summary?.average_order_value ?? 0).toLocaleString()}`],
              ["Discounts Applied", `₹${(rev?.summary?.total_discounts ?? 0).toLocaleString()}`],
              ["Successful Orders", String(rev?.summary?.successful_orders ?? 0)],
              ["Pending / Failed", `${rev?.summary?.pending_orders ?? 0} / ${rev?.summary?.failed_orders ?? 0}`],
              ["Refunded Orders", String(rev?.summary?.refunded_orders ?? 0)],
            ].map(([k, v]) => (
              <div key={k} className="rounded-2xl border border-white/10 bg-[#051214] p-4">
                <p className="text-[11px] text-white/55">{k}</p>
                <p className="mt-2 text-xl font-extrabold">{v}</p>
              </div>
            ))}
          </div>

          <div className="grid gap-5 xl:grid-cols-2">
            <div className="rounded-2xl border border-white/10 bg-[#051214] p-5">
              <h3 className="text-sm font-extrabold mb-3">Daily Revenue Trend</h3>
              <div className="h-[240px]">
                <ResponsiveContainer>
                  <AreaChart data={rev?.daily_series || []}>
                    <CartesianGrid vertical={false} stroke="rgba(255,255,255,.06)" />
                    <XAxis dataKey="date" tick={{ fontSize: 10, fill: "rgba(255,255,255,.5)" }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 10, fill: "rgba(255,255,255,.5)" }} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={{ background: "#061315", border: "1px solid rgba(43,255,255,.2)", borderRadius: 12, fontSize: 12 }} />
                    <Area type="monotone" dataKey="gross_revenue" name="Gross Revenue" stroke="#2bffff" fill="rgba(43,255,255,.15)" strokeWidth={2} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div className="rounded-2xl border border-white/10 bg-[#051214] p-5">
              <h3 className="text-sm font-extrabold mb-3">Order Status Breakdown</h3>
              <div className="h-[240px]">
                <ResponsiveContainer>
                  <BarChart data={rev?.order_breakdown || []}>
                    <CartesianGrid vertical={false} stroke="rgba(255,255,255,.06)" />
                    <XAxis dataKey="status" tick={{ fontSize: 10, fill: "rgba(255,255,255,.5)" }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 10, fill: "rgba(255,255,255,.5)" }} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={{ background: "#061315", border: "1px solid rgba(43,255,255,.2)", borderRadius: 12, fontSize: 12 }} />
                    <Bar dataKey="count" fill="#a855f7" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-white/10 bg-[#051214]">
            <table className="w-full min-w-[700px] text-left text-xs">
              <thead className="bg-white/[.03] text-[10px] uppercase text-white/45">
                <tr>
                  <th className="px-4 py-3">Course Name</th>
                  <th>Total Orders</th>
                  <th>Paid Orders</th>
                  <th>Gross Revenue</th>
                  <th>Refunds</th>
                  <th>Net Revenue</th>
                  <th>AOV</th>
                </tr>
              </thead>
              <tbody>
                {(rev?.course_revenue || []).length === 0 ? (
                  <tr><td colSpan={7} className="px-4 py-8 text-center text-white/45">No order records in this period.</td></tr>
                ) : (
                  (rev?.course_revenue || []).map((r: any) => (
                    <tr key={r.course_id} className="border-t border-white/[.06]">
                      <td className="px-4 py-3 font-bold">{r.course_name}</td>
                      <td>{r.total_orders}</td>
                      <td>{r.successful_orders}</td>
                      <td>₹{Number(r.gross_revenue).toLocaleString()}</td>
                      <td className="text-rose-300">₹{Number(r.refunds).toLocaleString()}</td>
                      <td className="font-bold text-[#2bffff]">₹{Number(r.net_revenue).toLocaleString()}</td>
                      <td>₹{Number(r.average_order_value).toLocaleString()}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: STUDENT PROGRESS */}
      {tab === "student_progress" && (
        <div className="space-y-5">
          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ["Unique Students", String(sp?.summary?.total_students ?? 0)],
              ["Active Students", String(sp?.summary?.active_students ?? 0)],
              ["New Enrolments", String(sp?.summary?.new_enrolments ?? 0)],
              ["Certificates Issued", String(sp?.summary?.certificates_issued ?? 0)],
              ["Avg Completion Rate", `${sp?.summary?.average_completion_rate ?? 0}%`],
              ["Total Enrolments", String(sp?.summary?.total_course_enrolments ?? 0)],
            ].map(([k, v]) => (
              <div key={k} className="rounded-2xl border border-white/10 bg-[#051214] p-4">
                <p className="text-[11px] text-white/55">{k}</p>
                <p className="mt-2 text-xl font-extrabold">{v}</p>
              </div>
            ))}
          </div>

          <div className="overflow-x-auto rounded-2xl border border-white/10 bg-[#051214]">
            <div className="p-4 border-b border-white/10">
              <h3 className="text-sm font-extrabold">Student-Level Progress Report</h3>
            </div>
            <table className="w-full min-w-[820px] text-left text-xs">
              <thead className="bg-white/[.03] text-[10px] uppercase text-white/45">
                <tr>
                  <th className="px-4 py-3">Student</th>
                  <th>Course</th>
                  <th>Enrolled</th>
                  <th>Last Activity</th>
                  <th>Lessons</th>
                  <th>Progress</th>
                  <th>Status</th>
                  <th>Certificate</th>
                </tr>
              </thead>
              <tbody>
                {(sp?.student_progress || []).length === 0 ? (
                  <tr><td colSpan={8} className="px-4 py-8 text-center text-white/45">No student progress records found.</td></tr>
                ) : (
                  (sp?.student_progress || []).map((r: any, idx: number) => (
                    <tr key={`${r.student_id}-${r.course_id}-${idx}`} className="border-t border-white/[.06] hover:bg-white/[.02]">
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => onOpenStudent?.(r.student_id)}
                          className="text-left font-bold hover:text-[#2bffff]"
                        >
                          {r.student_name}
                        </button>
                        <p className="text-[10px] text-white/45">{r.email}</p>
                      </td>
                      <td>{r.course_name}</td>
                      <td>{r.enrolment_date}</td>
                      <td>{r.last_activity || "—"}</td>
                      <td>{r.lessons_completed} / {r.total_lessons}</td>
                      <td className="font-bold text-[#2bffff]">{r.progress_pct}%</td>
                      <td>{r.course_status}</td>
                      <td>{r.certificate_status}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: LIVE CLASSES & ATTENDANCE */}
      {tab === "attendance" && (
        <div className="space-y-5">
          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ["Scheduled Sessions", String(att?.summary?.total_scheduled_sessions ?? 0)],
              ["Sessions Completed", String(att?.summary?.sessions_completed ?? 0)],
              ["Cancelled Sessions", String(att?.summary?.cancelled_sessions ?? 0)],
              ["Avg Attendance Rate", `${att?.summary?.average_attendance_rate ?? 0}%`],
              ["Attendance Records", String(att?.summary?.total_attendance_records ?? 0)],
              ["Total Absences", String(att?.summary?.total_absences ?? 0)],
            ].map(([k, v]) => (
              <div key={k} className="rounded-2xl border border-white/10 bg-[#051214] p-4">
                <p className="text-[11px] text-white/55">{k}</p>
                <p className="mt-2 text-xl font-extrabold">{v}</p>
              </div>
            ))}
          </div>

          <div className="overflow-x-auto rounded-2xl border border-white/10 bg-[#051214]">
            <div className="p-4 border-b border-white/10">
              <h3 className="text-sm font-extrabold">Session Performance</h3>
            </div>
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead className="bg-white/[.03] text-[10px] uppercase text-white/45">
                <tr>
                  <th className="px-4 py-3">Class Title</th>
                  <th>Course</th>
                  <th>Instructor</th>
                  <th>Date</th>
                  <th>Status</th>
                  <th>Present / Eligible</th>
                  <th>Absent</th>
                  <th>Attendance %</th>
                </tr>
              </thead>
              <tbody>
                {(att?.session_performance || []).length === 0 ? (
                  <tr><td colSpan={8} className="px-4 py-8 text-center text-white/45">No live sessions in this period.</td></tr>
                ) : (
                  (att?.session_performance || []).map((s: any) => (
                    <tr key={s.session_id} className="border-t border-white/[.06]">
                      <td className="px-4 py-3 font-bold">{s.title}</td>
                      <td>{s.course}</td>
                      <td>{s.instructor}</td>
                      <td>{s.scheduled_date}</td>
                      <td className="uppercase text-[10px] font-bold">{s.status}</td>
                      <td>{s.present_students} / {s.eligible_students}</td>
                      <td className="text-rose-300">{s.absent_students}</td>
                      <td className="font-bold text-[#2bffff]">{s.attendance_rate}%</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 5: NOTIFICATION ANALYTICS */}
      {tab === "notifications" && (
        <div className="space-y-5">
          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-5">
            {[
              ["Campaigns Sent", String(notif?.summary?.total_notifications_sent ?? 0)],
              ["Successfully Delivered", String(notif?.summary?.successfully_delivered ?? 0)],
              ["Failed Deliveries", String(notif?.summary?.failed_deliveries ?? 0)],
              ["Delivery Rate", `${notif?.summary?.delivery_rate ?? 0}%`],
              ["Read / CTR", `${notif?.summary?.read_rate ?? 0}% / ${notif?.summary?.click_through_rate ?? 0}%`],
            ].map(([k, v]) => (
              <div key={k} className="rounded-2xl border border-white/10 bg-[#051214] p-4">
                <p className="text-[11px] text-white/55">{k}</p>
                <p className="mt-2 text-xl font-extrabold">{v}</p>
              </div>
            ))}
          </div>

          <div className="rounded-2xl border border-white/10 bg-[#051214] p-5">
            <h3 className="text-sm font-extrabold mb-3">Channel Breakdown</h3>
            <div className="h-[220px]">
              <ResponsiveContainer>
                <BarChart data={notif?.by_channel || []}>
                  <CartesianGrid vertical={false} stroke="rgba(255,255,255,.06)" />
                  <XAxis dataKey="channel" tick={{ fontSize: 10, fill: "rgba(255,255,255,.5)" }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 10, fill: "rgba(255,255,255,.5)" }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ background: "#061315", border: "1px solid rgba(43,255,255,.2)", borderRadius: 12, fontSize: 12 }} />
                  <Bar dataKey="delivered" name="Delivered" fill="#2bffff" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="read" name="Read" fill="#a855f7" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="failed" name="Failed" fill="#fb7185" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-white/10 bg-[#051214]">
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead className="bg-white/[.03] text-[10px] uppercase text-white/45">
                <tr>
                  <th className="px-4 py-3">Notification Title</th>
                  <th>Category</th>
                  <th>Recipients</th>
                  <th>Delivered</th>
                  <th>Failed</th>
                  <th>Read</th>
                  <th>Clicks</th>
                  <th>Delivery Rate</th>
                </tr>
              </thead>
              <tbody>
                {(notif?.campaigns || []).length === 0 ? (
                  <tr><td colSpan={8} className="px-4 py-8 text-center text-white/45">No notifications sent in this period.</td></tr>
                ) : (
                  (notif?.campaigns || []).map((c: any) => (
                    <tr key={c.id} className="border-t border-white/[.06]">
                      <td className="px-4 py-3 font-bold">{c.title}</td>
                      <td>{c.category}</td>
                      <td>{c.total_recipients}</td>
                      <td>{c.delivered}</td>
                      <td className="text-rose-300">{c.failed}</td>
                      <td>{c.read}</td>
                      <td>{c.clicks}</td>
                      <td className="font-bold text-[#2bffff]">{c.delivery_rate}%</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Server-side Pagination Controls (for paginated report tabs) */}
      {tab !== "overview" && (data as any)?.pagination?.total > 15 && (
        <div className="flex items-center justify-between text-xs text-white/60">
          <span>
            Page {page} · {(data as any).pagination.total} total records
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
              className="rounded-xl border border-white/15 px-3 py-1.5 disabled:opacity-40"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={page * 15 >= (data as any).pagination.total}
              onClick={() => setPage((p) => p + 1)}
              className="rounded-xl border border-white/15 px-3 py-1.5 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
