"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Bell,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  Eye,
  Radio,
  Search,
  Users,
  Video,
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

async function portalApi<T>(path: string, init?: RequestInit): Promise<T> {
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
  if (!res.ok) throw new Error(data.detail || "Request failed.");
  return data;
}

export function InstructorOverview({
  onNavigate,
}: {
  onNavigate: (tab: string) => void;
}) {
  const [data, setData] = useState<{
    kpis: Record<string, number>;
    courses: { id: number; title: string; category: string; enrolled_students: number; published: boolean; next_live_at: string | null }[];
    upcoming_classes: { id: number; title: string; course: string; scheduled_start: string; status: string }[];
    recent_activity: { student_name: string; course: string; lesson: string; completed: boolean; updated_at: string }[];
  } | null>(null);

  useEffect(() => {
    portalApi<typeof data>("instructor/overview/")
      .then((res) => setData(res))
      .catch(() => {});
  }, []);

  return (
    <div className="page-enter space-y-6 text-white">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#2bffff]">Instructor Workspace</p>
          <h2 className="mt-1 text-2xl font-extrabold">Teaching Overview</h2>
          <p className="mt-1 text-xs text-white/55">Monitor your assigned courses, live classes, student progress, and announcements.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => onNavigate("Live Classes")} className="inline-flex items-center gap-1.5 rounded-xl bg-[#2bffff] px-3.5 py-2 text-xs font-extrabold text-black">
            <Video size={14} /> Manage Live Classes
          </button>
          <button type="button" onClick={() => onNavigate("Notifications")} className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 px-3.5 py-2 text-xs font-bold hover:bg-white/5">
            <Bell size={14} /> Send Announcement
          </button>
        </div>
      </div>

      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        {(
          [
            ["Assigned Courses", data?.kpis.assigned_courses ?? 0, BookOpen],
            ["Enrolled Students", data?.kpis.total_students ?? 0, Users],
            ["Avg Completion", `${data?.kpis.avg_completion_rate ?? 0}%`, CheckCircle2],
            ["Avg Attendance", `${data?.kpis.avg_attendance_rate ?? 0}%`, Radio],
          ] as const
        ).map(([label, val, Icon]) => (
          <div key={label} className="rounded-2xl border border-white/10 bg-[#051214] p-4">
            <div className="flex items-center justify-between">
              <p className="text-[11px] text-white/55">{label}</p>
              <Icon size={15} className="text-[#2bffff]" />
            </div>
            <p className="mt-2.5 text-2xl font-extrabold">{val}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <div className="rounded-2xl border border-white/10 bg-[#051214] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-extrabold">My Assigned Courses</h3>
            <button type="button" onClick={() => onNavigate("My Courses")} className="text-xs font-bold text-[#2bffff]">View all</button>
          </div>
          {(data?.courses || []).length === 0 ? (
            <p className="py-6 text-center text-xs text-white/45">No courses assigned yet.</p>
          ) : (
            (data?.courses || []).slice(0, 4).map((c) => (
              <div key={c.id} className="flex items-center justify-between rounded-xl border border-white/10 p-3 text-xs">
                <div>
                  <p className="font-bold">{c.title}</p>
                  <p className="text-[10px] text-white/45">{c.category} · {c.enrolled_students} students</p>
                </div>
                <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-[10px] font-bold">
                  {c.published ? "Published" : "Draft"}
                </span>
              </div>
            ))
          )}
        </div>

        <div className="rounded-2xl border border-white/10 bg-[#051214] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-extrabold">Upcoming Live Classes</h3>
            <button type="button" onClick={() => onNavigate("Live Classes")} className="text-xs font-bold text-[#2bffff]">Open Live Classes</button>
          </div>
          {(data?.upcoming_classes || []).length === 0 ? (
            <p className="py-6 text-center text-xs text-white/45">No upcoming live classes scheduled.</p>
          ) : (
            (data?.upcoming_classes || []).map((s) => (
              <div key={s.id} className="flex items-center justify-between rounded-xl border border-white/10 p-3 text-xs">
                <div>
                  <p className="font-bold">{s.title}</p>
                  <p className="text-[10px] text-white/45">{s.course} · {new Date(s.scheduled_start).toLocaleString()}</p>
                </div>
                <span className="rounded-full bg-[#2bffff]/15 px-2.5 py-0.5 text-[10px] font-bold uppercase text-[#2bffff]">
                  {s.status}
                </span>
              </div>
            ))
          )}
        </div>
      </div>

      <div className="rounded-2xl border border-white/10 bg-[#051214] p-5 space-y-3">
        <h3 className="text-sm font-extrabold">Recent Student Learning Activity</h3>
        {(data?.recent_activity || []).length === 0 ? (
          <p className="py-4 text-center text-xs text-white/45">No student lesson activity recorded yet.</p>
        ) : (
          <div className="grid gap-2.5 sm:grid-cols-2">
            {(data?.recent_activity || []).map((act, i) => (
              <div key={i} className="rounded-xl border border-white/10 p-3 text-xs">
                <p className="font-bold">{act.student_name}</p>
                <p className="mt-0.5 text-[11px] text-white/60">{act.course} · {act.lesson}</p>
                <p className="mt-1 text-[10px] text-[#2bffff]">{act.completed ? "Completed lesson" : "In progress"}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function InstructorCoursesPage() {
  const [courses, setCourses] = useState<{ id: number; title: string; category: string; description: string; published: boolean; total_lessons: number; enrolled_students: number }[]>([]);
  const [selected, setSelected] = useState<{
    course: { id: number; title: string; category: string; description: string; overview: string; published: boolean; enrolled_students: number };
    modules: { id: number; title: string; lessons: { id: number; title: string; duration: string }[] }[];
  } | null>(null);
  const [overviewDraft, setOverviewDraft] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    portalApi<{ results: typeof courses }>("instructor/courses/")
      .then((res) => setCourses(res.results || []))
      .catch(() => {});
  }, []);

  const openCourse = async (id: number) => {
    const res = await portalApi<typeof selected>(`instructor/courses/${id}/`).catch(() => null);
    if (res) {
      setSelected(res);
      setOverviewDraft(res.course.overview || "");
    }
  };

  const saveOverview = async () => {
    if (!selected) return;
    await portalApi(`instructor/courses/${selected.course.id}/`, {
      method: "PATCH",
      body: JSON.stringify({ overview: overviewDraft }),
    });
    setNotice("Course overview updated.");
  };

  return (
    <div className="page-enter space-y-5 text-white">
      <div>
        <h2 className="text-2xl font-extrabold">My Assigned Courses</h2>
        <p className="mt-1 text-xs text-white/55">View curriculum, enrolled counts, and update permitted teaching overview details.</p>
      </div>
      {notice && <p className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2 text-xs text-emerald-200">{notice}</p>}

      {selected ? (
        <div className="space-y-4">
          <button type="button" onClick={() => setSelected(null)} className="text-xs font-bold text-[#2bffff]">← Back to My Courses</button>
          <div className="rounded-2xl border border-white/10 bg-[#051214] p-6 space-y-4">
            <h3 className="text-xl font-extrabold">{selected.course.title}</h3>
            <p className="text-xs text-white/60">{selected.course.category} · {selected.course.enrolled_students} enrolled students</p>
            <textarea rows={4} value={overviewDraft} onChange={(e) => setOverviewDraft(e.target.value)} className="w-full rounded-xl border border-white/15 bg-black/30 p-3 text-xs" />
            <button type="button" onClick={() => void saveOverview()} className="rounded-xl bg-[#2bffff] px-4 py-2 text-xs font-bold text-black">
              Save Course Overview
            </button>
          </div>
          <div className="rounded-2xl border border-white/10 bg-[#051214] p-6 space-y-3">
            <h4 className="text-sm font-extrabold">Curriculum ({selected.modules.length} modules)</h4>
            {selected.modules.map((m) => (
              <div key={m.id} className="rounded-xl border border-white/10 p-4">
                <p className="text-xs font-bold">{m.title}</p>
                <ul className="mt-2 space-y-1 text-[11px] text-white/60">
                  {m.lessons.map((l) => (
                    <li key={l.id}>• {l.title} {l.duration ? `(${l.duration})` : ""}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {courses.length === 0 ? (
            <div className="col-span-full rounded-2xl border border-white/10 bg-[#051214] p-10 text-center text-xs text-white/45">
              No courses have been assigned to your instructor account yet.
            </div>
          ) : (
            courses.map((c) => (
              <div key={c.id} className="flex flex-col justify-between rounded-2xl border border-white/10 bg-[#051214] p-5">
                <div>
                  <span className="rounded-full bg-[#2bffff]/15 px-2.5 py-0.5 text-[10px] font-bold text-[#2bffff]">{c.category}</span>
                  <h3 className="mt-3 text-base font-extrabold">{c.title}</h3>
                  <p className="mt-1 line-clamp-2 text-xs text-white/55">{c.description}</p>
                </div>
                <div className="mt-4 flex items-center justify-between border-t border-white/10 pt-3 text-xs">
                  <span className="text-white/60">{c.enrolled_students} students · {c.total_lessons} lessons</span>
                  <button type="button" onClick={() => void openCourse(c.id)} className="font-bold text-[#2bffff]">Open →</button>
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}

export function InstructorStudentsPage() {
  const [rows, setRows] = useState<{ student_id: number; student_name: string; email: string; course_title: string; enrolled_at: string; last_activity: string | null; lessons_completed: number; total_lessons: number; progress_pct: number; status: string }[]>([]);
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [selectedStudent, setSelectedStudent] = useState<{ student: { full_name: string; email: string }; courses: { course_id: number; course_title: string; progress_pct: number; lessons_completed: number; total_lessons: number }[] } | null>(null);

  const load = useCallback(() => {
    const params = new URLSearchParams({ page: String(page) });
    if (q.trim()) params.set("q", q.trim());
    portalApi<{ total: number; results: typeof rows }>(`instructor/students/?${params.toString()}`)
      .then((res) => {
        setRows(res.results || []);
        setTotal(res.total || 0);
      })
      .catch(() => {});
  }, [q, page]);

  useEffect(() => {
    const id = window.setTimeout(load, 150);
    return () => window.clearTimeout(id);
  }, [load]);

  const openProgress = async (studentId: number) => {
    const res = await portalApi<typeof selectedStudent>(`instructor/students/${studentId}/progress/`).catch(() => null);
    if (res) setSelectedStudent(res);
  };

  return (
    <div className="page-enter space-y-5 text-white">
      <div>
        <h2 className="text-2xl font-extrabold">My Students</h2>
        <p className="mt-1 text-xs text-white/55">Students enrolled in your assigned courses and their learning progress.</p>
      </div>

      <div className="rounded-2xl border border-white/10 bg-[#051214] p-3">
        <div className="relative max-w-sm">
          <Search size={14} className="absolute left-3 top-3 text-white/40" />
          <input value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="Search enrolled students..." className="w-full rounded-xl border border-white/15 bg-black/30 py-2 pl-9 pr-3 text-xs outline-none" />
        </div>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-white/10 bg-[#051214]">
        <table className="w-full min-w-[760px] text-left text-xs">
          <thead className="border-b border-white/10 bg-white/[.03] text-[10px] uppercase text-white/45">
            <tr>
              <th className="px-4 py-3">Student</th>
              <th>Assigned Course</th>
              <th>Enrolled</th>
              <th>Last Activity</th>
              <th>Lessons</th>
              <th>Progress</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={7} className="px-4 py-8 text-center text-white/45">No students enrolled in your assigned courses yet.</td></tr>
            ) : (
              rows.map((r, i) => (
                <tr key={`${r.student_id}-${i}`} className="border-t border-white/[.06] hover:bg-white/[.02]">
                  <td className="px-4 py-3">
                    <button type="button" onClick={() => void openProgress(r.student_id)} className="text-left font-bold hover:text-[#2bffff]">
                      {r.student_name}
                    </button>
                    <p className="text-[10px] text-white/45">{r.email}</p>
                  </td>
                  <td>{r.course_title}</td>
                  <td>{r.enrolled_at}</td>
                  <td>{r.last_activity || "—"}</td>
                  <td>{r.lessons_completed} / {r.total_lessons}</td>
                  <td className="font-bold text-[#2bffff]">{r.progress_pct}%</td>
                  <td>{r.status}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {total > 15 && (
        <div className="flex justify-between text-xs text-white/60">
          <span>Page {page} · {total} records</span>
          <div className="flex gap-2">
            <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="rounded-lg border border-white/15 px-3 py-1 disabled:opacity-40">Previous</button>
            <button type="button" disabled={page * 15 >= total} onClick={() => setPage((p) => p + 1)} className="rounded-lg border border-white/15 px-3 py-1 disabled:opacity-40">Next</button>
          </div>
        </div>
      )}

      {selectedStudent && (
        <div className="fixed inset-0 z-[80] grid place-items-center bg-black/75 p-4 backdrop-blur-sm" onClick={() => setSelectedStudent(null)}>
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-md rounded-2xl border border-[#2bffff]/20 bg-[#051214] p-6 text-white space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-extrabold">{selectedStudent.student.full_name}</h3>
                <p className="text-xs text-white/50">{selectedStudent.student.email}</p>
              </div>
              <button type="button" onClick={() => setSelectedStudent(null)}><X size={16} /></button>
            </div>
            <div className="space-y-2.5">
              {selectedStudent.courses.map((c) => (
                <div key={c.course_id} className="rounded-xl border border-white/10 p-3 text-xs">
                  <div className="flex justify-between font-bold">
                    <span>{c.course_title}</span>
                    <span className="text-[#2bffff]">{c.progress_pct}%</span>
                  </div>
                  <p className="mt-1 text-[10px] text-white/45">{c.lessons_completed} / {c.total_lessons} lessons completed</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function InstructorAnalyticsPage() {
  const [data, setData] = useState<{
    kpis: Record<string, number>;
    course_performance: { id: number; title: string; enrolled_students: number; completed_students: number; average_progress: number; completion_rate: number; attendance_rate: number }[];
  } | null>(null);

  useEffect(() => {
    portalApi<typeof data>("instructor/analytics/")
      .then((res) => setData(res))
      .catch(() => {});
  }, []);

  return (
    <div className="page-enter space-y-5 text-white">
      <div>
        <h2 className="text-2xl font-extrabold">Teaching Analytics</h2>
        <p className="mt-1 text-xs text-white/55">Real course completion, live-class attendance, and student engagement metrics.</p>
      </div>

      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["Assigned Courses", data?.kpis.assigned_courses ?? 0],
          ["Total Students", data?.kpis.total_students ?? 0],
          ["Avg Completion", `${data?.kpis.avg_completion_rate ?? 0}%`],
          ["Avg Attendance", `${data?.kpis.avg_attendance_rate ?? 0}%`],
        ].map(([k, v]) => (
          <div key={String(k)} className="rounded-2xl border border-white/10 bg-[#051214] p-4">
            <p className="text-[11px] text-white/55">{k}</p>
            <p className="mt-2 text-2xl font-extrabold">{v}</p>
          </div>
        ))}
      </div>

      <div className="rounded-2xl border border-white/10 bg-[#051214] p-5">
        <h3 className="mb-3 text-sm font-extrabold">Course Progress & Attendance Comparison</h3>
        <div className="h-[240px]">
          <ResponsiveContainer>
            <BarChart data={data?.course_performance || []}>
              <CartesianGrid vertical={false} stroke="rgba(255,255,255,.06)" />
              <XAxis dataKey="title" tick={{ fontSize: 10, fill: "rgba(255,255,255,.5)" }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 10, fill: "rgba(255,255,255,.5)" }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={{ background: "#061315", border: "1px solid rgba(43,255,255,.2)", borderRadius: 12, fontSize: 12 }} />
              <Bar dataKey="average_progress" name="Avg Progress %" fill="#2bffff" radius={[6, 6, 0, 0]} />
              <Bar dataKey="attendance_rate" name="Attendance %" fill="#a855f7" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-white/10 bg-[#051214]">
        <table className="w-full min-w-[650px] text-left text-xs">
          <thead className="border-b border-white/10 bg-white/[.03] text-[10px] uppercase text-white/45">
            <tr>
              <th className="px-4 py-3">Course</th>
              <th>Enrolled</th>
              <th>Completed</th>
              <th>Avg Progress</th>
              <th>Attendance Rate</th>
              <th>Completion Rate</th>
            </tr>
          </thead>
          <tbody>
            {(data?.course_performance || []).length === 0 ? (
              <tr><td colSpan={6} className="px-4 py-8 text-center text-white/45">No teaching analytics yet.</td></tr>
            ) : (
              (data?.course_performance || []).map((c) => (
                <tr key={c.id} className="border-t border-white/[.06]">
                  <td className="px-4 py-3 font-bold">{c.title}</td>
                  <td>{c.enrolled_students}</td>
                  <td>{c.completed_students}</td>
                  <td>{c.average_progress}%</td>
                  <td>{c.attendance_rate}%</td>
                  <td className="font-bold text-[#2bffff]">{c.completion_rate}%</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
