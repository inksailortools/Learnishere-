"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Copy,
  Edit3,
  Mail,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  UserX,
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

async function instApi<T>(path: string, init?: RequestInit): Promise<T> {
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

type InstructorRow = {
  id: number;
  full_name: string;
  email: string;
  initials: string;
  phone: string;
  bio: string;
  specialization: string;
  qualifications: string;
  years_experience: number;
  designation: string;
  is_active: boolean;
  invitation_status: string;
  status_key: string;
  status_label: string;
  assigned_courses_count: number;
  enrolled_students_count: number;
  completed_classes_count: number;
  upcoming_classes_count: number;
  course_completion_rate: number;
  joined_date: string;
};

type CourseOpt = { id: number; title: string; category: string };

export function AdminInstructorsPage() {
  const [rows, setRows] = useState<InstructorRow[]>([]);
  const [kpis, setKpis] = useState<Record<string, number>>({});
  const [courses, setCourses] = useState<CourseOpt[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [courseFilter, setCourseFilter] = useState("");
  const [sort, setSort] = useState("name");
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState("");
  const [err, setErr] = useState("");

  const [addOpen, setAddOpen] = useState(false);
  const [inviteLinkNotice, setInviteLinkNotice] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<{
    instructor: InstructorRow;
    assignments: { course_id: number; course_title: string; category: string; role: string; assigned_at: string; student_count: number }[];
    recent_classes: { id: number; title: string; status: string; scheduled_start: string }[];
    recent_announcements: { id: string; title: string; created_at: string }[];
  } | null>(null);
  const [editMode, setEditMode] = useState(false);
  const [editForm, setEditForm] = useState({
    full_name: "",
    phone: "",
    specialization: "",
    qualifications: "",
    years_experience: 0,
    designation: "",
    bio: "",
  });
  const [assignCourseId, setAssignCourseId] = useState("");
  const [assignRole, setAssignRole] = useState("primary");
  const [confirmDeactivate, setConfirmDeactivate] = useState<InstructorRow | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    const params = new URLSearchParams({ page: String(page), sort });
    if (q.trim()) params.set("q", q.trim());
    if (statusFilter) params.set("status", statusFilter);
    if (courseFilter) params.set("course_id", courseFilter);
    instApi<{
      kpis: Record<string, number>;
      courses: CourseOpt[];
      total: number;
      results: InstructorRow[];
    }>(`admin/instructors/?${params.toString()}`)
      .then((res) => {
        setKpis(res.kpis || {});
        setCourses(res.courses || []);
        setTotal(res.total || 0);
        setRows(res.results || []);
      })
      .catch((e: unknown) => setErr(e instanceof Error ? e.message : "Could not load instructors."))
      .finally(() => setLoading(false));
  }, [page, q, statusFilter, courseFilter, sort]);

  useEffect(() => {
    const id = window.setTimeout(load, 150);
    return () => window.clearTimeout(id);
  }, [load]);

  const openDetail = async (id: number) => {
    setSelectedId(id);
    setEditMode(false);
    const res = await instApi<typeof detail>(`admin/instructors/${id}/`).catch(() => null);
    if (res) {
      setDetail(res);
      setEditForm({
        full_name: res.instructor.full_name,
        phone: res.instructor.phone || "",
        specialization: res.instructor.specialization || "",
        qualifications: res.instructor.qualifications || "",
        years_experience: res.instructor.years_experience || 0,
        designation: res.instructor.designation || "Instructor",
        bio: res.instructor.bio || "",
      });
    }
  };

  const handleSaveEdit = async () => {
    if (!selectedId) return;
    await instApi(`admin/instructors/${selectedId}/`, {
      method: "PATCH",
      body: JSON.stringify(editForm),
    });
    setNotice("Instructor profile updated.");
    setEditMode(false);
    void openDetail(selectedId);
    load();
  };

  const handleAssignCourse = async () => {
    if (!selectedId || !assignCourseId) return;
    await instApi(`admin/instructors/${selectedId}/courses/`, {
      method: "POST",
      body: JSON.stringify({ course_id: Number(assignCourseId), role: assignRole }),
    });
    setAssignCourseId("");
    setNotice("Course assigned to instructor.");
    void openDetail(selectedId);
    load();
  };

  const handleRemoveCourse = async (courseId: number) => {
    if (!selectedId) return;
    await instApi(`admin/instructors/${selectedId}/courses/${courseId}/`, { method: "DELETE" });
    setNotice("Course assignment removed.");
    void openDetail(selectedId);
    load();
  };

  const handleToggleActive = async (inst: InstructorRow, activate: boolean) => {
    await instApi(`admin/instructors/${inst.id}/${activate ? "activate" : "deactivate"}/`, { method: "POST" });
    setConfirmDeactivate(null);
    setNotice(`Instructor ${inst.full_name} ${activate ? "activated" : "deactivated"}.`);
    if (selectedId === inst.id) void openDetail(inst.id);
    load();
  };

  const handleResendInvite = async (id: number) => {
    const res = await instApi<{ invitation_sent: boolean; invitation_url: string }>(
      `admin/instructors/${id}/resend-invitation/`,
      { method: "POST" }
    );
    setInviteLinkNotice(res.invitation_url);
    setNotice(res.invitation_sent ? "Invitation email resent." : "Invitation link generated.");
    load();
  };

  const handleCancelInvite = async (id: number) => {
    await instApi(`admin/instructors/${id}/cancel-invitation/`, { method: "POST" });
    setNotice("Invitation cancelled.");
    if (selectedId === id) void openDetail(id);
    load();
  };

  return (
    <div className="page-enter space-y-5 text-white">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#2bffff]">Faculty Operations</p>
          <h2 className="mt-1 text-2xl font-extrabold">Instructor Management</h2>
          <p className="mt-1 text-xs text-white/55">
            Create & invite instructors, assign courses, manage account status, and monitor teaching performance.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setAddOpen(true)}
          className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#2bffff] to-[#a855f7] px-4 py-2.5 text-xs font-extrabold text-slate-950 shadow-lg"
        >
          <UserPlus size={15} /> Add Instructor
        </button>
      </div>

      {notice && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice("")}><X size={14} /></button>
        </div>
      )}
      {inviteLinkNotice && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#2bffff]/30 bg-[#061c1e] px-4 py-2.5 text-xs text-[#2bffff]">
          <span className="truncate">Invitation link: {inviteLinkNotice}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(inviteLinkNotice);
                setNotice("Invitation link copied to clipboard.");
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-[#2bffff] px-2.5 py-1 text-[11px] font-bold text-black"
            >
              <Copy size={12} /> Copy
            </button>
            <button type="button" onClick={() => setInviteLinkNotice("")}><X size={14} /></button>
          </div>
        </div>
      )}
      {err && (
        <div className="flex items-center justify-between rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
          <span>{err}</span>
          <button type="button" onClick={() => setErr("")}><X size={14} /></button>
        </div>
      )}

      {/* 8 Real KPI Cards */}
      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        {(
          [
            ["Total Instructors", kpis.total_instructors ?? 0, Users],
            ["Active Instructors", kpis.active_instructors ?? 0, UserCheck],
            ["Inactive Instructors", kpis.inactive_instructors ?? 0, UserX],
            ["Pending Invitations", kpis.pending_invitations ?? 0, Mail],
            ["Assigned Courses", kpis.total_assigned_courses ?? 0, BookOpen],
            ["Students Under Instructors", kpis.total_students ?? 0, Users],
            ["Total Live Classes", kpis.total_live_classes ?? 0, Video],
            ["Avg Completion Rate", `${kpis.avg_completion_rate ?? 0}%`, CheckCircle2],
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

      {/* Filters & Search */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-white/10 bg-[#051214] p-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search size={14} className="absolute left-3 top-3 text-white/40" />
          <input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            placeholder="Search by instructor name or email..."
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
          <option value="invitation_pending">Invitation Pending</option>
          <option value="invitation_expired">Invitation Expired</option>
        </select>
        <select
          value={courseFilter}
          onChange={(e) => {
            setCourseFilter(e.target.value);
            setPage(1);
          }}
          className="rounded-xl border border-white/15 bg-[#07181b] px-3 py-2 text-xs"
        >
          <option value="">All Courses</option>
          {courses.map((c) => (
            <option key={c.id} value={c.id}>{c.title}</option>
          ))}
        </select>
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value)}
          className="rounded-xl border border-white/15 bg-[#07181b] px-3 py-2 text-xs"
        >
          <option value="name">Sort: Name</option>
          <option value="courses">Sort: Assigned Courses</option>
          <option value="students">Sort: Students</option>
          <option value="newest">Sort: Newest</option>
        </select>
      </div>

      {/* Directory Table */}
      <div className="overflow-x-auto rounded-2xl border border-white/10 bg-[#051214]">
        <table className="w-full min-w-[940px] text-left text-xs">
          <thead className="border-b border-white/10 bg-white/[.03] text-[10px] uppercase tracking-wider text-white/45">
            <tr>
              <th className="px-4 py-3">Instructor</th>
              <th>Assigned Courses</th>
              <th>Students</th>
              <th>Classes (Done / Up)</th>
              <th>Completion</th>
              <th>Status</th>
              <th>Joined</th>
              <th className="px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading && rows.length === 0 ? (
              <tr><td colSpan={8} className="px-4 py-10 text-center text-white/45">Loading instructors...</td></tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={8} className="px-4 py-10 text-center text-white/45">No instructors found. Click &ldquo;Add Instructor&rdquo; to invite one.</td></tr>
            ) : (
              rows.map((r) => (
                <tr key={r.id} className="border-b border-white/[.06] hover:bg-white/[.02]">
                  <td className="px-4 py-3">
                    <button type="button" onClick={() => void openDetail(r.id)} className="flex items-center gap-3 text-left">
                      <span className="grid size-9 place-items-center rounded-xl bg-[#2bffff]/15 text-[11px] font-bold text-[#2bffff]">
                        {r.initials}
                      </span>
                      <div>
                        <p className="font-bold hover:text-[#2bffff]">{r.full_name}</p>
                        <p className="text-[10px] text-white/45">{r.email}</p>
                      </div>
                    </button>
                  </td>
                  <td>{r.assigned_courses_count}</td>
                  <td>{r.enrolled_students_count}</td>
                  <td>{r.completed_classes_count} / {r.upcoming_classes_count}</td>
                  <td>{r.course_completion_rate}%</td>
                  <td>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                        r.status_key === "active"
                          ? "bg-emerald-500/15 text-emerald-300"
                          : r.status_key === "invitation_pending"
                          ? "bg-[#2bffff]/15 text-[#2bffff]"
                          : "bg-rose-500/15 text-rose-300"
                      }`}
                    >
                      {r.status_label}
                    </span>
                  </td>
                  <td className="text-white/55">{r.joined_date}</td>
                  <td className="px-4 text-right">
                    <div className="inline-flex gap-1">
                      <button type="button" onClick={() => void openDetail(r.id)} className="rounded-lg border border-white/15 px-2.5 py-1 text-[11px] font-bold hover:bg-white/5">
                        Manage
                      </button>
                      {r.status_key === "invitation_pending" && (
                        <button type="button" onClick={() => void handleResendInvite(r.id)} title="Resend Invitation" className="rounded-lg border border-white/15 p-1.5 text-[#2bffff] hover:bg-white/5">
                          <RefreshCw size={12} />
                        </button>
                      )}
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
          <span>Page {page} · {total} instructors</span>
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

      {/* ADD INSTRUCTOR MODAL */}
      {addOpen && (
        <AddInstructorModal
          courses={courses}
          onClose={() => setAddOpen(false)}
          onCreated={(res) => {
            setAddOpen(false);
            if (res.invitation_url) setInviteLinkNotice(res.invitation_url);
            setNotice(`Instructor ${res.instructor.full_name} created.`);
            load();
          }}
        />
      )}

      {/* INSTRUCTOR PROFILE & ASSIGNMENT DRAWER */}
      {selectedId && detail && (
        <div className="fixed inset-0 z-[80] flex justify-end bg-black/70 backdrop-blur-sm" onClick={() => setSelectedId(null)}>
          <div onClick={(e) => e.stopPropagation()} className="h-full w-full max-w-xl overflow-y-auto border-l border-[#2bffff]/20 bg-[#051214] p-6 text-white shadow-2xl space-y-5">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-3">
                <span className="grid size-12 place-items-center rounded-2xl bg-[#2bffff]/15 text-sm font-bold text-[#2bffff]">
                  {detail.instructor.initials}
                </span>
                <div>
                  <h3 className="text-lg font-extrabold">{detail.instructor.full_name}</h3>
                  <p className="text-xs text-white/50">{detail.instructor.email} · {detail.instructor.designation}</p>
                </div>
              </div>
              <button type="button" onClick={() => setSelectedId(null)} className="rounded-lg border border-white/15 p-2"><X size={16} /></button>
            </div>

            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setEditMode((v) => !v)} className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 px-3 py-1.5 text-xs font-bold hover:bg-white/5">
                <Edit3 size={13} /> {editMode ? "Cancel Edit" : "Edit Profile"}
              </button>
              {detail.instructor.is_active ? (
                <button type="button" onClick={() => setConfirmDeactivate(detail.instructor)} className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500/20 px-3 py-1.5 text-xs font-bold text-rose-300">
                  <UserX size={13} /> Deactivate
                </button>
              ) : (
                <button type="button" onClick={() => void handleToggleActive(detail.instructor, true)} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500/20 px-3 py-1.5 text-xs font-bold text-emerald-300">
                  <UserCheck size={13} /> Activate
                </button>
              )}
              {detail.instructor.invitation_status === "pending" && (
                <>
                  <button type="button" onClick={() => void handleResendInvite(detail.instructor.id)} className="rounded-xl border border-[#2bffff]/30 px-3 py-1.5 text-xs font-bold text-[#2bffff]">
                    Resend Invite
                  </button>
                  <button type="button" onClick={() => void handleCancelInvite(detail.instructor.id)} className="rounded-xl border border-white/15 px-3 py-1.5 text-xs font-bold text-white/60">
                    Cancel Invite
                  </button>
                </>
              )}
            </div>

            {editMode && (
              <div className="rounded-2xl border border-white/15 bg-black/25 p-4 space-y-3 text-xs">
                <input value={editForm.full_name} onChange={(e) => setEditForm({ ...editForm, full_name: e.target.value })} placeholder="Full name" className="w-full rounded-xl border border-white/15 bg-black/30 px-3 py-2" />
                <div className="grid grid-cols-2 gap-2">
                  <input value={editForm.phone} onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })} placeholder="Phone" className="rounded-xl border border-white/15 bg-black/30 px-3 py-2" />
                  <input value={editForm.designation} onChange={(e) => setEditForm({ ...editForm, designation: e.target.value })} placeholder="Designation" className="rounded-xl border border-white/15 bg-black/30 px-3 py-2" />
                  <input value={editForm.specialization} onChange={(e) => setEditForm({ ...editForm, specialization: e.target.value })} placeholder="Specialization" className="rounded-xl border border-white/15 bg-black/30 px-3 py-2" />
                  <input type="number" value={editForm.years_experience} onChange={(e) => setEditForm({ ...editForm, years_experience: Number(e.target.value) })} placeholder="Years exp" className="rounded-xl border border-white/15 bg-black/30 px-3 py-2" />
                </div>
                <textarea rows={2} value={editForm.bio} onChange={(e) => setEditForm({ ...editForm, bio: e.target.value })} placeholder="Biography" className="w-full rounded-xl border border-white/15 bg-black/30 p-3" />
                <button type="button" onClick={() => void handleSaveEdit()} className="rounded-xl bg-[#2bffff] px-4 py-2 font-bold text-black">
                  Save Changes
                </button>
              </div>
            )}

            {/* Course Assignments */}
            <div className="rounded-2xl border border-white/10 bg-white/[.02] p-4 space-y-3">
              <h4 className="text-sm font-extrabold">Course Assignments ({detail.assignments.length})</h4>
              <div className="flex flex-wrap gap-2">
                <select value={assignCourseId} onChange={(e) => setAssignCourseId(e.target.value)} className="flex-1 rounded-xl border border-white/15 bg-[#07181b] px-3 py-2 text-xs">
                  <option value="">Select course to assign...</option>
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>{c.title}</option>
                  ))}
                </select>
                <select value={assignRole} onChange={(e) => setAssignRole(e.target.value)} className="rounded-xl border border-white/15 bg-[#07181b] px-3 py-2 text-xs">
                  <option value="primary">Primary</option>
                  <option value="co_instructor">Additional</option>
                </select>
                <button type="button" disabled={!assignCourseId} onClick={() => void handleAssignCourse()} className="rounded-xl bg-[#2bffff] px-3.5 py-2 text-xs font-bold text-black disabled:opacity-40">
                  Assign
                </button>
              </div>
              <div className="space-y-2">
                {detail.assignments.length === 0 ? (
                  <p className="text-xs text-white/45">No courses assigned yet.</p>
                ) : (
                  detail.assignments.map((a) => (
                    <div key={a.course_id} className="flex items-center justify-between rounded-xl border border-white/10 p-3 text-xs">
                      <div>
                        <p className="font-bold">{a.course_title}</p>
                        <p className="text-[10px] text-white/45">{a.role} · {a.student_count} students · Assigned {a.assigned_at}</p>
                      </div>
                      <button type="button" onClick={() => void handleRemoveCourse(a.course_id)} className="rounded-lg p-1.5 text-rose-300 hover:bg-white/10" title="Remove course assignment">
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* DEACTIVATE CONFIRMATION DIALOG */}
      {confirmDeactivate && (
        <div className="fixed inset-0 z-[90] grid place-items-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-amber-400/30 bg-[#051214] p-6 text-white space-y-4">
            <div className="flex items-center gap-3 text-amber-300">
              <AlertTriangle size={22} />
              <h3 className="text-base font-extrabold text-white">Deactivate {confirmDeactivate.full_name}?</h3>
            </div>
            <p className="text-xs leading-relaxed text-white/70">
              Deactivating this instructor immediately blocks login and live classroom hosting. Existing course content, student enrolments, and historical attendance records remain intact.
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setConfirmDeactivate(null)} className="rounded-xl border border-white/15 px-4 py-2 text-xs font-bold">
                Cancel
              </button>
              <button type="button" onClick={() => void handleToggleActive(confirmDeactivate, false)} className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white">
                Confirm Deactivate
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function AddInstructorModal({
  courses,
  onClose,
  onCreated,
}: {
  courses: CourseOpt[];
  onClose: () => void;
  onCreated: (res: { instructor: InstructorRow; invitation_url: string }) => void;
}) {
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [specialization, setSpecialization] = useState("");
  const [qualifications, setQualifications] = useState("");
  const [yearsExperience, setYearsExperience] = useState(0);
  const [designation, setDesignation] = useState("Instructor");
  const [bio, setBio] = useState("");
  const [courseIds, setCourseIds] = useState<number[]>([]);
  const [sendInvitation, setSendInvitation] = useState(true);
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    setSaving(true);
    try {
      const res = await instApi<{ instructor: InstructorRow; invitation_url: string }>("admin/instructors/", {
        method: "POST",
        body: JSON.stringify({
          first_name: firstName.trim(),
          last_name: lastName.trim(),
          email: email.trim(),
          phone: phone.trim(),
          specialization: specialization.trim(),
          qualifications: qualifications.trim(),
          years_experience: yearsExperience,
          designation: designation.trim(),
          bio: bio.trim(),
          course_ids: courseIds,
          send_invitation: sendInvitation,
        }),
      });
      onCreated(res);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Could not create instructor.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[80] grid place-items-center bg-black/75 p-4 backdrop-blur-sm" onClick={onClose}>
      <form onSubmit={submit} onClick={(e) => e.stopPropagation()} className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-[#2bffff]/20 bg-[#051214] p-6 text-white space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-extrabold">Add & Invite Instructor</h3>
          <button type="button" onClick={onClose}><X size={16} /></button>
        </div>
        {err && <p className="rounded-xl bg-rose-500/15 px-3 py-2 text-xs text-rose-300">{err}</p>}
        <div className="grid gap-3 sm:grid-cols-2 text-xs">
          <input required value={firstName} onChange={(e) => setFirstName(e.target.value)} placeholder="First Name *" className="rounded-xl border border-white/15 bg-black/30 px-3 py-2.5" />
          <input required value={lastName} onChange={(e) => setLastName(e.target.value)} placeholder="Last Name *" className="rounded-xl border border-white/15 bg-black/30 px-3 py-2.5" />
          <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email Address *" className="rounded-xl border border-white/15 bg-black/30 px-3 py-2.5" />
          <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Phone Number" className="rounded-xl border border-white/15 bg-black/30 px-3 py-2.5" />
          <input value={specialization} onChange={(e) => setSpecialization(e.target.value)} placeholder="Specialization" className="rounded-xl border border-white/15 bg-black/30 px-3 py-2.5" />
          <input value={qualifications} onChange={(e) => setQualifications(e.target.value)} placeholder="Qualifications" className="rounded-xl border border-white/15 bg-black/30 px-3 py-2.5" />
          <input value={designation} onChange={(e) => setDesignation(e.target.value)} placeholder="Designation" className="rounded-xl border border-white/15 bg-black/30 px-3 py-2.5" />
          <input type="number" min={0} value={yearsExperience} onChange={(e) => setYearsExperience(Number(e.target.value))} placeholder="Years of Experience" className="rounded-xl border border-white/15 bg-black/30 px-3 py-2.5" />
        </div>
        <textarea rows={2} value={bio} onChange={(e) => setBio(e.target.value)} placeholder="Short biography (optional)" className="w-full rounded-xl border border-white/15 bg-black/30 p-3 text-xs" />
        <div>
          <p className="mb-1.5 text-xs font-bold text-white/70">Assign Courses</p>
          <select
            multiple
            value={courseIds.map(String)}
            onChange={(e) => setCourseIds(Array.from(e.target.selectedOptions).map((o) => Number(o.value)))}
            className="h-24 w-full rounded-xl border border-white/15 bg-[#07181b] p-2 text-xs"
          >
            {courses.map((c) => (
              <option key={c.id} value={c.id}>{c.title}</option>
            ))}
          </select>
        </div>
        <label className="flex items-center gap-2 text-xs text-white/80">
          <input type="checkbox" checked={sendInvitation} onChange={(e) => setSendInvitation(e.target.checked)} className="accent-[#2bffff]" />
          Send secure single-use invitation email (instructor sets their own password)
        </label>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="rounded-xl border border-white/15 px-4 py-2 text-xs font-bold">Cancel</button>
          <button type="submit" disabled={saving} className="rounded-xl bg-[#2bffff] px-5 py-2 text-xs font-extrabold text-black disabled:opacity-50">
            {saving ? "Creating..." : "Create Instructor"}
          </button>
        </div>
      </form>
    </div>
  );
}
