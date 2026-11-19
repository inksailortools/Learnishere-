"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Calendar,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  MoreHorizontal,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Square,
  Users,
  Video,
  X,
} from "lucide-react";
import {
  liveApi,
  LiveKitClassroom,
  type LiveConnectionBundle,
  type LiveSessionRecord,
} from "./live-classroom";

function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`glass-card rounded-[22px] border ${className}`}>{children}</div>;
}

function StatusBadge({ status }: { status: string }) {
  const s = status.toLowerCase();
  const cls =
    s === "live"
      ? "bg-rose-500/15 text-rose-300 border-rose-500/30"
      : s === "scheduled" || s === "rescheduled"
      ? "bg-indigo-500/15 text-indigo-300 border-indigo-500/30"
      : s === "completed"
      ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
      : "bg-white/10 text-white/50 border-white/15";
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10px] font-bold capitalize ${cls}`}>
      {status}
    </span>
  );
}

type AdminOptions = {
  courses: Array<{ id: number; slug: string; title: string; published: boolean }>;
  instructors: Array<{ id: number; full_name: string; email: string; role: string }>;
};

type AnalyticsData = {
  kpis: {
    total_classes: number;
    upcoming: number;
    live_now: number;
    completed: number;
    cancelled: number;
    participants: number;
  };
  attendance_overview: {
    registered: number;
    attended: number;
    late_arrivals: number;
    present_or_late: number;
    attendance_rate_pct: number;
  };
};

export function LiveTimelineLive({ admin = false }: { admin?: boolean }) {
  const [sessions, setSessions] = useState<LiveSessionRecord[]>([]);

  useEffect(() => {
    const endpoint = admin ? "live-classes/admin/?page_size=3" : "live-classes/student/upcoming/";
    liveApi<{ results: LiveSessionRecord[] }>(endpoint)
      .then((res) => setSessions((res.results || []).slice(0, 3)))
      .catch(() => {});
  }, [admin]);

  return (
    <Card className="p-5">
      <div className="mb-5 flex items-center justify-between">
        <div>
          <h3 className="text-base font-extrabold text-white">Upcoming live classes</h3>
          <p className="mt-1 text-xs text-slate-400">
            {admin ? "Scheduled teaching sessions" : "Your next enrolled live sessions"}
          </p>
        </div>
        <span className="grid size-8 place-items-center rounded-lg bg-indigo-500/15 text-indigo-300">
          <CalendarDays size={16} />
        </span>
      </div>
      {sessions.length === 0 ? (
        <p className="py-6 text-center text-xs text-white/45">No upcoming live sessions scheduled yet.</p>
      ) : (
        <div className="space-y-5">
          {sessions.map((s, i) => {
            const dt = new Date(s.scheduled_start);
            return (
              <div key={s.id} className="flex gap-3">
                <div className="flex flex-col items-center">
                  <span
                    className={`mt-1 size-2.5 rounded-full ${
                      s.status === "live" ? "bg-red-500 ring-4 ring-red-500/20" : "bg-indigo-400"
                    }`}
                  />
                  {i < sessions.length - 1 && <span className="mt-2 h-12 w-px bg-white/10" />}
                </div>
                <div className="-mt-1 flex-1">
                  <div className="flex justify-between gap-2">
                    <p className="text-xs font-extrabold text-white">{s.title}</p>
                    <span className="whitespace-nowrap text-[10px] font-bold text-slate-400">
                      {dt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-white/50">
                    {s.course.title} · {s.instructor.name}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}

export function AdminLiveClassesSection() {
  const [tab, setTab] = useState("All Sessions");
  const [search, setSearch] = useState("");
  const [courseFilter, setCourseFilter] = useState("");
  const [instructorFilter, setInstructorFilter] = useState("");
  const [sessions, setSessions] = useState<LiveSessionRecord[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);
  const [options, setOptions] = useState<AdminOptions>({ courses: [], instructors: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [wizardOpen, setWizardOpen] = useState(false);
  const [calendarView, setCalendarView] = useState(false);
  const [menuSessionId, setMenuSessionId] = useState<number | null>(null);

  // Action modals
  const [attendanceSession, setAttendanceSession] = useState<LiveSessionRecord | null>(null);
  const [attendanceRows, setAttendanceRows] = useState<
    Array<{
      student_id: number;
      student_name: string;
      student_email: string;
      attendance_status: string;
      attendance_percentage: number;
      verified_seconds: number;
      eligible: boolean;
      correction_note: string;
    }>
  >([]);
  const [rescheduleSession, setRescheduleSession] = useState<LiveSessionRecord | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState("");
  const [cancelSession, setCancelSession] = useState<LiveSessionRecord | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [recordingSession, setRecordingSession] = useState<LiveSessionRecord | null>(null);
  const [muxVideos, setMuxVideos] = useState<Array<{ id: string; title: string; status: string }>>([]);
  const [selectedMuxId, setSelectedMuxId] = useState("");
  const [activeRoom, setActiveRoom] = useState<{
    session: LiveSessionRecord;
    connection: LiveConnectionBundle;
  } | null>(null);

  const loadAll = useCallback(() => {
    setLoading(true);
    setError("");
    const statusMap: Record<string, string> = {
      "All Sessions": "all",
      Upcoming: "upcoming",
      "Live Now": "live",
      Completed: "completed",
      Cancelled: "cancelled",
    };
    const params = new URLSearchParams();
    params.set("status", statusMap[tab] || "all");
    if (search.trim()) params.set("q", search.trim());
    if (courseFilter) params.set("course_id", courseFilter);
    if (instructorFilter) params.set("instructor_id", instructorFilter);

    Promise.all([
      liveApi<{ results: LiveSessionRecord[] }>(`live-classes/admin/?${params.toString()}`),
      liveApi<AnalyticsData>("live-classes/admin/analytics/"),
      liveApi<AdminOptions>("live-classes/admin/options/"),
    ])
      .then(([listRes, anaRes, optRes]) => {
        setSessions(listRes.results || []);
        setAnalytics(anaRes);
        setOptions(optRes);
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Could not load live classes."))
      .finally(() => setLoading(false));
  }, [tab, search, courseFilter, instructorFilter]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (activeRoom) return;
    const id = window.setInterval(loadAll, 15000);
    window.addEventListener("focus", loadAll);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", loadAll);
    };
  }, [activeRoom, loadAll]);

  const startSession = async (s: LiveSessionRecord) => {
    setNotice("");
    setMenuSessionId(null);
    try {
      const res = await liveApi<{ session: LiveSessionRecord; connection: LiveConnectionBundle }>(
        `live-classes/sessions/${s.id}/start/`,
        { method: "POST" }
      );
      setActiveRoom({ session: res.session, connection: res.connection });
      loadAll();
    } catch (err: unknown) {
      setNotice(err instanceof Error ? err.message : "Could not start live session.");
    }
  };

  const endSession = async (s: LiveSessionRecord) => {
    setNotice("");
    setMenuSessionId(null);
    try {
      await liveApi(`live-classes/sessions/${s.id}/end/`, { method: "POST" });
      setActiveRoom(null);
      setNotice(`Session '${s.title}' completed and attendance finalized.`);
      loadAll();
    } catch (err: unknown) {
      setNotice(err instanceof Error ? err.message : "Could not end live session.");
    }
  };

  const openAttendance = async (s: LiveSessionRecord) => {
    setMenuSessionId(null);
    setAttendanceSession(s);
    try {
      const res = await liveApi<{ results: typeof attendanceRows }>(
        `live-classes/sessions/${s.id}/attendance/`
      );
      setAttendanceRows(res.results || []);
    } catch (err: unknown) {
      setNotice(err instanceof Error ? err.message : "Could not load attendance.");
    }
  };

  const correctAttendance = async (studentId: number, status: string) => {
    if (!attendanceSession) return;
    try {
      await liveApi(`live-classes/sessions/${attendanceSession.id}/attendance/`, {
        method: "PATCH",
        body: JSON.stringify({
          student_id: studentId,
          attendance_status: status,
          correction_note: "Verified by administrator",
        }),
      });
      await openAttendance(attendanceSession);
    } catch (err: unknown) {
      setNotice(err instanceof Error ? err.message : "Could not update attendance.");
    }
  };

  const submitCancel = async () => {
    if (!cancelSession) return;
    try {
      await liveApi(`live-classes/admin/${cancelSession.id}/cancel/`, {
        method: "POST",
        body: JSON.stringify({ reason: cancelReason || "Cancelled by administrator." }),
      });
      setCancelSession(null);
      setCancelReason("");
      setNotice("Session cancelled and enrolled students notified.");
      loadAll();
    } catch (err: unknown) {
      setNotice(err instanceof Error ? err.message : "Could not cancel session.");
    }
  };

  const submitReschedule = async () => {
    if (!rescheduleSession || !rescheduleDate) return;
    try {
      await liveApi(`live-classes/admin/${rescheduleSession.id}/reschedule/`, {
        method: "POST",
        body: JSON.stringify({ scheduled_start: new Date(rescheduleDate).toISOString() }),
      });
      setRescheduleSession(null);
      setRescheduleDate("");
      setNotice("Session rescheduled and enrolled students notified.");
      loadAll();
    } catch (err: unknown) {
      setNotice(err instanceof Error ? err.message : "Could not reschedule session.");
    }
  };

  const openRecordingModal = async (s: LiveSessionRecord) => {
    setMenuSessionId(null);
    setRecordingSession(s);
    try {
      const res = await liveApi<{ results: Array<{ id: string; title: string; status: string }> }>(
        "admin/mux/videos/"
      );
      setMuxVideos((res.results || []).filter((v) => v.status === "ready"));
    } catch {
      setMuxVideos([]);
    }
  };

  const attachRecording = async (action: "attach" | "revoke") => {
    if (!recordingSession) return;
    try {
      await liveApi(`live-classes/sessions/${recordingSession.id}/recording/`, {
        method: "POST",
        body: JSON.stringify(
          action === "revoke" ? { action: "revoke" } : { action: "attach", mux_video_id: selectedMuxId }
        ),
      });
      setRecordingSession(null);
      setSelectedMuxId("");
      setNotice(action === "revoke" ? "Recording access revoked." : "Recording attached and students notified.");
      loadAll();
    } catch (err: unknown) {
      setNotice(err instanceof Error ? err.message : "Could not update recording.");
    }
  };

  if (activeRoom) {
    return (
      <div className="page-enter space-y-4">
        <LiveKitClassroom
          session={activeRoom.session}
          connection={activeRoom.connection}
          initialMicOn
          initialCamOn
          onLeave={() => {
            setActiveRoom(null);
            loadAll();
          }}
          onEndSession={() => void endSession(activeRoom.session)}
          onSessionEnded={(event) => {
            setActiveRoom(null);
            setNotice(event.end_reason || "Live session ended.");
            loadAll();
          }}
        />
      </div>
    );
  }

  const kpis = analytics?.kpis;
  const attOv = analytics?.attendance_overview;

  return (
    <div className="page-enter space-y-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold text-white">Live Classes</h2>
          <p className="mt-1 text-sm text-white/45">
            Schedule sessions, manage attendance, run LiveKit classrooms, and publish Mux recordings.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setCalendarView((v) => !v)}
            className={`rounded-xl border px-4 py-2.5 text-xs font-bold ${
              calendarView ? "border-[#2bffff]/40 bg-[#2bffff]/10 text-[#2bffff]" : "text-white"
            }`}
          >
            <Calendar size={14} className="mr-2 inline" />
            {calendarView ? "Table View" : "Calendar"}
          </button>
          <button
            type="button"
            onClick={() => setWizardOpen(true)}
            className="rounded-xl bg-[#2bffff] px-4 py-2.5 text-xs font-bold text-black"
          >
            <Plus size={14} className="mr-2 inline" />
            Create live class
          </button>
        </div>
      </div>

      {notice && (
        <div className="rounded-xl border border-[#2bffff]/30 bg-[#2bffff]/10 px-4 py-3 text-xs font-semibold text-[#2bffff]">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs font-semibold text-rose-200">
          {error}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {[
          ["Total classes", String(kpis?.total_classes ?? 0), Video],
          ["Upcoming", String(kpis?.upcoming ?? 0), CalendarDays],
          ["Live now", String(kpis?.live_now ?? 0), Radio],
          ["Completed", String(kpis?.completed ?? 0), CheckCircle2],
          ["Participants", String(kpis?.participants ?? 0), Users],
        ].map(([a, b, I]) => (
          <Card key={a as string} className="p-4">
            <I size={17} className="text-[#2bffff]" />
            <p className="mt-4 text-xl font-bold text-white">{b as string}</p>
            <p className="text-[10px] text-white/40">{a as string}</p>
          </Card>
        ))}
      </div>

      <div className="flex gap-2 overflow-auto">
        {["All Sessions", "Upcoming", "Live Now", "Completed", "Cancelled"].map((x) => (
          <button
            key={x}
            type="button"
            onClick={() => setTab(x)}
            className={`whitespace-nowrap rounded-xl px-4 py-2 text-xs font-bold ${
              tab === x ? "bg-[#2bffff] text-black" : "border text-white/45"
            }`}
          >
            {x}
          </button>
        ))}
      </div>

      {calendarView ? (
        <Card className="p-5">
          <h3 className="font-bold text-white mb-4">Scheduled Live Sessions Calendar</h3>
          {sessions.length === 0 ? (
            <p className="text-xs text-white/45">No sessions match the current filters.</p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {sessions.map((s) => (
                <div key={s.id} className="rounded-2xl border border-white/10 bg-white/[0.02] p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold text-[#2bffff]">
                      {new Date(s.scheduled_start).toLocaleDateString()} ·{" "}
                      {new Date(s.scheduled_start).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                    </span>
                    <StatusBadge status={s.status} />
                  </div>
                  <p className="text-sm font-bold text-white">{s.title}</p>
                  <p className="text-xs text-white/50">
                    {s.course.title} · {s.instructor.name}
                  </p>
                </div>
              ))}
            </div>
          )}
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="flex flex-col gap-3 border-b p-4 md:flex-row">
            <div className="relative flex-1">
              <Search size={14} className="absolute left-3 top-3 text-white/30" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search session, course, or instructor…"
                className="w-full rounded-xl border bg-white/[.03] py-2.5 pl-9 pr-3 text-xs text-white outline-none"
              />
            </div>
            <select
              value={courseFilter}
              onChange={(e) => setCourseFilter(e.target.value)}
              className="rounded-xl border bg-[#071522] px-3 py-2 text-[11px] font-bold text-white/75"
            >
              <option value="">All Courses</option>
              {options.courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
            <select
              value={instructorFilter}
              onChange={(e) => setInstructorFilter(e.target.value)}
              className="rounded-xl border bg-[#071522] px-3 py-2 text-[11px] font-bold text-white/75"
            >
              <option value="">All Instructors</option>
              {options.instructors.map((inst) => (
                <option key={inst.id} value={inst.id}>
                  {inst.full_name || inst.email}
                </option>
              ))}
            </select>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] text-left text-xs">
              <thead className="bg-white/[.025] text-[9px] uppercase text-white/30">
                <tr>
                  <th className="px-5 py-3">Session</th>
                  <th>Course</th>
                  <th>Instructor</th>
                  <th>Date & time</th>
                  <th>Duration</th>
                  <th>Participants</th>
                  <th>Status</th>
                  <th className="pr-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={8} className="px-5 py-8 text-center text-white/50">
                      Loading live classes...
                    </td>
                  </tr>
                ) : sessions.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-5 py-8 text-center text-white/50">
                      No live class sessions found. Click &ldquo;Create live class&rdquo; to schedule one.
                    </td>
                  </tr>
                ) : (
                  sessions.map((s) => (
                    <tr key={s.id} className="border-t border-white/10">
                      <td className="px-5 py-4 font-bold text-white">{s.title}</td>
                      <td className="text-white/65">{s.course.title}</td>
                      <td className="text-white/65">{s.instructor.name}</td>
                      <td className="text-white/65">
                        {new Date(s.scheduled_start).toLocaleDateString()} ·{" "}
                        {new Date(s.scheduled_start).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                      </td>
                      <td className="text-white/65">{s.duration_minutes} min</td>
                      <td className="text-white/65">
                        {s.participants_count} / {s.max_participants}
                      </td>
                      <td>
                        <StatusBadge status={s.status} />
                      </td>
                      <td className="pr-5 text-right relative">
                        <div className="inline-flex items-center gap-1.5">
                          {(s.status === "scheduled" || s.status === "rescheduled") && (
                            <button
                              type="button"
                              onClick={() => void startSession(s)}
                              className="rounded-lg bg-[#2bffff] px-2.5 py-1 text-[10px] font-bold text-black"
                            >
                              <Play size={11} className="mr-1 inline" /> Start
                            </button>
                          )}
                          {s.status === "live" && (
                            <>
                              <button
                                type="button"
                                onClick={() => void startSession(s)}
                                className="rounded-lg bg-indigo-500 px-2.5 py-1 text-[10px] font-bold text-white"
                              >
                                Open Room
                              </button>
                              <button
                                type="button"
                                onClick={() => void endSession(s)}
                                className="rounded-lg bg-rose-500/20 px-2.5 py-1 text-[10px] font-bold text-rose-300"
                              >
                                <Square size={10} className="mr-1 inline" /> End
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => setMenuSessionId(menuSessionId === s.id ? null : s.id)}
                            className="rounded-lg border border-white/10 p-1.5 text-white/60 hover:text-white"
                          >
                            <MoreHorizontal size={15} />
                          </button>
                        </div>
                        {menuSessionId === s.id && (
                          <div className="absolute right-5 top-11 z-40 w-44 rounded-xl border border-white/15 bg-[#071522] p-1.5 text-left shadow-2xl">
                            <button
                              type="button"
                              onClick={() => void openAttendance(s)}
                              className="block w-full rounded-lg px-3 py-2 text-[11px] text-white/80 hover:bg-white/10"
                            >
                              View Attendance
                            </button>
                            <button
                              type="button"
                              onClick={() => void openRecordingModal(s)}
                              className="block w-full rounded-lg px-3 py-2 text-[11px] text-white/80 hover:bg-white/10"
                            >
                              Manage Recording
                            </button>
                            {(s.status === "scheduled" || s.status === "rescheduled") && (
                              <button
                                type="button"
                                onClick={() => {
                                  setMenuSessionId(null);
                                  setRescheduleSession(s);
                                }}
                                className="block w-full rounded-lg px-3 py-2 text-[11px] text-white/80 hover:bg-white/10"
                              >
                                Reschedule
                              </button>
                            )}
                            {s.status !== "completed" && s.status !== "cancelled" && (
                              <button
                                type="button"
                                onClick={() => {
                                  setMenuSessionId(null);
                                  setCancelSession(s);
                                }}
                                className="block w-full rounded-lg px-3 py-2 text-[11px] text-rose-300 hover:bg-rose-500/10"
                              >
                                Cancel Session
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <div className="grid gap-5 lg:grid-cols-[1.3fr_1fr]">
        <LiveTimelineLive admin />
        <Card className="p-5">
          <h3 className="font-bold text-white">Attendance overview</h3>
          <div className="mt-5 grid grid-cols-2 gap-3">
            {[
              ["Registered", String(attOv?.registered ?? 0)],
              ["Attended", String(attOv?.attended ?? 0)],
              ["Late arrivals", String(attOv?.late_arrivals ?? 0)],
              ["Attendance", `${attOv?.attendance_rate_pct ?? 0}%`],
            ].map(([a, b]) => (
              <div key={a} className="rounded-xl bg-white/[.03] p-4">
                <p className="text-lg font-bold text-white">{b}</p>
                <p className="text-[10px] text-white/35">{a}</p>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {wizardOpen && (
        <RealLiveClassWizard
          options={options}
          close={() => setWizardOpen(false)}
          onCreated={() => {
            setWizardOpen(false);
            setNotice("Live class scheduled successfully.");
            loadAll();
          }}
        />
      )}

      {attendanceSession && (
        <ModalFrame
          title={`Attendance · ${attendanceSession.title}`}
          close={() => setAttendanceSession(null)}
        >
          {attendanceRows.length === 0 ? (
            <p className="text-xs text-white/50">No enrolled students found for this course.</p>
          ) : (
            <div className="space-y-2">
              {attendanceRows.map((r) => (
                <div
                  key={r.student_id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 p-3 text-xs"
                >
                  <div>
                    <p className="font-bold text-white">{r.student_name}</p>
                    <p className="text-[10px] text-white/45">
                      {r.student_email} · {Math.round(r.verified_seconds / 60)}m verified ({r.attendance_percentage}%)
                    </p>
                  </div>
                  <select
                    value={r.attendance_status}
                    onChange={(e) => void correctAttendance(r.student_id, e.target.value)}
                    className="rounded-lg border border-white/15 bg-[#071522] px-2.5 py-1 text-[11px] font-bold text-white"
                  >
                    <option value="present">Present</option>
                    <option value="late">Late</option>
                    <option value="partial">Partial</option>
                    <option value="absent">Absent</option>
                  </select>
                </div>
              ))}
            </div>
          )}
        </ModalFrame>
      )}

      {rescheduleSession && (
        <ModalFrame title={`Reschedule · ${rescheduleSession.title}`} close={() => setRescheduleSession(null)}>
          <div className="space-y-4">
            <DateTimePicker
              label="New Start Date & Time"
              value={rescheduleDate}
              onChange={setRescheduleDate}
            />
            <button
              type="button"
              disabled={!rescheduleDate}
              onClick={() => void submitReschedule()}
              className="rounded-xl bg-[#2bffff] px-4 py-2.5 text-xs font-bold text-black disabled:opacity-40"
            >
              Confirm Reschedule
            </button>
          </div>
        </ModalFrame>
      )}

      {cancelSession && (
        <ModalFrame title={`Cancel · ${cancelSession.title}`} close={() => setCancelSession(null)}>
          <div className="space-y-4">
            <label className="block text-xs font-bold text-white/70">
              Cancellation Reason
              <textarea
                rows={3}
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Inform students why this session is cancelled..."
                className="mt-2 w-full rounded-xl border border-white/15 bg-black/30 px-3 py-2.5 text-xs text-white"
              />
            </label>
            <button
              type="button"
              onClick={() => void submitCancel()}
              className="rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-bold text-white"
            >
              Cancel Session & Notify Students
            </button>
          </div>
        </ModalFrame>
      )}

      {recordingSession && (
        <ModalFrame title={`Recording · ${recordingSession.title}`} close={() => setRecordingSession(null)}>
          <div className="space-y-4 text-xs">
            <p className="text-white/60">
              Attach a processed Mux video recording to make it securely available to enrolled students.
            </p>
            <select
              value={selectedMuxId}
              onChange={(e) => setSelectedMuxId(e.target.value)}
              className="w-full rounded-xl border border-white/15 bg-[#071522] px-3 py-2.5 text-xs text-white"
            >
              <option value="">Select ready Mux video...</option>
              {muxVideos.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.title} ({v.status})
                </option>
              ))}
            </select>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={!selectedMuxId}
                onClick={() => void attachRecording("attach")}
                className="rounded-xl bg-[#2bffff] px-4 py-2.5 font-bold text-black disabled:opacity-40"
              >
                Attach & Publish Recording
              </button>
              <button
                type="button"
                onClick={() => void attachRecording("revoke")}
                className="rounded-xl border border-rose-500/30 px-4 py-2.5 font-bold text-rose-300"
              >
                Revoke Recording
              </button>
            </div>
          </div>
        </ModalFrame>
      )}
    </div>
  );
}

function ModalFrame({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm" onClick={close}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl rounded-3xl border border-[#2bffff]/20 bg-[#051214] p-6 shadow-2xl"
      >
        <div className="mb-4 flex items-center justify-between border-b border-white/10 pb-3">
          <h3 className="text-base font-extrabold text-white">{title}</h3>
          <button type="button" onClick={close} className="grid size-8 place-items-center rounded-lg border border-white/10 text-white/60">
            <X size={15} />
          </button>
        </div>
        <div className="max-h-[70vh] overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

function RealLiveClassWizard({
  options,
  close,
  onCreated,
}: {
  options: AdminOptions;
  close: () => void;
  onCreated: () => void;
}) {
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [form, setForm] = useState({
    title: "",
    course_id: options.courses[0]?.id ? String(options.courses[0].id) : "",
    instructor_id: options.instructors[0]?.id ? String(options.instructors[0].id) : "",
    category: "Live workshop",
    description: "",
    scheduled_start: "",
    duration_minutes: 60,
    timezone: "Asia/Kolkata",
    max_participants: 100,
    allow_student_camera: true,
    allow_student_microphone: true,
    allow_student_chat: true,
    allow_screen_sharing: false,
    recording_enabled: true,
    attendance_threshold_pct: 60,
  });

  const steps = ["Basic details", "Schedule", "Meeting", "Access", "Recording", "Review"];

  const submit = async () => {
    setBusy(true);
    setErr("");
    try {
      if (!form.title.trim() || !form.course_id || !form.scheduled_start) {
        throw new Error("Please enter title, course, and start date/time.");
      }
      await liveApi("live-classes/admin/", {
        method: "POST",
        body: JSON.stringify({
          ...form,
          course_id: Number(form.course_id),
          instructor_id: form.instructor_id ? Number(form.instructor_id) : undefined,
          scheduled_start: new Date(form.scheduled_start).toISOString(),
        }),
      });
      onCreated();
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Could not schedule live class.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm" onClick={close}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-[#2bffff]/25 bg-[#051214] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-white/10 px-6 py-4">
          <div>
            <h3 className="text-lg font-extrabold text-white">Schedule live class</h3>
            <p className="text-xs text-white/45">Configure a real LiveKit classroom and participant permissions.</p>
          </div>
          <button type="button" onClick={close} className="grid size-8 place-items-center rounded-lg border border-white/10 text-white/60">
            <X size={16} />
          </button>
        </div>

        <div className="flex gap-1 overflow-x-auto border-b border-white/10 p-4">
          {steps.map((x, i) => (
            <button
              key={x}
              type="button"
              onClick={() => setStep(i)}
              className={`whitespace-nowrap rounded-lg px-3 py-2 text-[10px] font-bold ${
                step === i ? "bg-[#2bffff] text-black" : "text-white/40"
              }`}
            >
              {i + 1}. {x}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {err && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
              {err}
            </div>
          )}

          {step === 0 && (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-bold text-white/65">
                  Session title
                  <input
                    value={form.title}
                    onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                    placeholder="e.g. SAP BTP Live Architecture Workshop"
                    className="mt-1.5 w-full rounded-xl border border-white/15 bg-black/30 px-3 py-2.5 text-xs text-white"
                  />
                </label>
              </div>
              <label className="block text-[11px] font-bold text-white/65">
                Associated course
                <select
                  value={form.course_id}
                  onChange={(e) => setForm((f) => ({ ...f, course_id: e.target.value }))}
                  className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#071522] px-3 py-2.5 text-xs text-white"
                >
                  {options.courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-[11px] font-bold text-white/65">
                Instructor
                <select
                  value={form.instructor_id}
                  onChange={(e) => setForm((f) => ({ ...f, instructor_id: e.target.value }))}
                  className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#071522] px-3 py-2.5 text-xs text-white"
                >
                  {options.instructors.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.full_name || i.email} ({i.role})
                    </option>
                  ))}
                </select>
              </label>
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-bold text-white/65">
                  Description
                  <textarea
                    rows={3}
                    value={form.description}
                    onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                    className="mt-1.5 w-full rounded-xl border border-white/15 bg-black/30 px-3 py-2.5 text-xs text-white"
                  />
                </label>
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="grid gap-4 sm:grid-cols-2">
              <DateTimePicker
                label="Start date & time"
                value={form.scheduled_start}
                onChange={(val) => setForm((f) => ({ ...f, scheduled_start: val }))}
              />
              <label className="block text-[11px] font-bold text-white/65">
                Duration (minutes)
                <input
                  type="number"
                  min={5}
                  max={480}
                  value={form.duration_minutes}
                  onChange={(e) => setForm((f) => ({ ...f, duration_minutes: Number(e.target.value) }))}
                  className="mt-1.5 w-full rounded-xl border border-white/15 bg-black/30 px-3 py-2.5 text-xs text-white"
                />
              </label>
              <label className="block text-[11px] font-bold text-white/65">
                Timezone
                <input
                  value={form.timezone}
                  onChange={(e) => setForm((f) => ({ ...f, timezone: e.target.value }))}
                  className="mt-1.5 w-full rounded-xl border border-white/15 bg-black/30 px-3 py-2.5 text-xs text-white"
                />
              </label>
              <label className="block text-[11px] font-bold text-white/65">
                Max participants
                <input
                  type="number"
                  min={1}
                  max={1000}
                  value={form.max_participants}
                  onChange={(e) => setForm((f) => ({ ...f, max_participants: Number(e.target.value) }))}
                  className="mt-1.5 w-full rounded-xl border border-white/15 bg-black/30 px-3 py-2.5 text-xs text-white"
                />
              </label>
            </div>
          )}

          {(step === 2 || step === 3) && (
            <div className="space-y-3">
              {[
                ["allow_student_camera", "Allow student camera"],
                ["allow_student_microphone", "Allow student microphone"],
                ["allow_student_chat", "Allow classroom chat"],
                ["allow_screen_sharing", "Allow student screen sharing"],
              ].map(([key, label]) => (
                <label key={key} className="flex items-center justify-between rounded-xl border border-white/10 p-4 text-xs font-bold text-white">
                  {label}
                  <input
                    type="checkbox"
                    checked={Boolean(form[key as keyof typeof form])}
                    onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.checked }))}
                  />
                </label>
              ))}
            </div>
          )}

          {step === 4 && (
            <div className="space-y-4">
              <label className="flex items-center justify-between rounded-xl border border-white/10 p-4 text-xs font-bold text-white">
                Enable session recording
                <input
                  type="checkbox"
                  checked={form.recording_enabled}
                  onChange={(e) => setForm((f) => ({ ...f, recording_enabled: e.target.checked }))}
                />
              </label>
              <label className="block text-[11px] font-bold text-white/65">
                Attendance eligibility threshold (%)
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={form.attendance_threshold_pct}
                  onChange={(e) => setForm((f) => ({ ...f, attendance_threshold_pct: Number(e.target.value) }))}
                  className="mt-1.5 w-full rounded-xl border border-white/15 bg-black/30 px-3 py-2.5 text-xs text-white"
                />
              </label>
            </div>
          )}

          {step === 5 && (
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 text-xs text-white/80 space-y-2">
              <p className="text-sm font-extrabold text-white">{form.title || "Untitled Live Class"}</p>
              <p>Start: {form.scheduled_start || "Not set"} ({form.timezone})</p>
              <p>Duration: {form.duration_minutes} minutes · Max {form.max_participants} participants</p>
              <p>Recording: {form.recording_enabled ? "Enabled" : "Disabled"} · Threshold: {form.attendance_threshold_pct}%</p>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-white/10 px-6 py-4">
          <button
            type="button"
            disabled={step === 0}
            onClick={() => setStep((s) => Math.max(0, s - 1))}
            className="rounded-xl border border-white/15 px-4 py-2 text-xs font-bold text-white/70 disabled:opacity-40"
          >
            Back
          </button>
          {step < steps.length - 1 ? (
            <button
              type="button"
              onClick={() => setStep((s) => Math.min(steps.length - 1, s + 1))}
              className="rounded-xl bg-[#2bffff] px-5 py-2 text-xs font-bold text-black"
            >
              Continue
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => void submit()}
              className="rounded-xl bg-[#2bffff] px-5 py-2 text-xs font-bold text-black disabled:opacity-50"
            >
              {busy ? "Scheduling..." : "Publish Live Class"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function pad2(n: number) {
  return String(n).padStart(2, "0");
}

function toLocalInputStr(d: Date) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function DateTimePicker({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (nextVal: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const parsed = useMemo(() => {
    if (!value) return null;
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }, [value]);

  const now = useMemo(() => new Date(), []);
  const [viewMonth, setViewMonth] = useState(() => {
    const base = parsed || new Date();
    return new Date(base.getFullYear(), base.getMonth(), 1);
  });

  const selectedDate = parsed || new Date(now.getFullYear(), now.getMonth(), now.getDate(), 18, 0, 0, 0);
  const year = viewMonth.getFullYear();
  const month = viewMonth.getMonth();
  const firstWeekday = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  const selectDay = (day: number) => {
    const next = new Date(year, month, day, selectedDate.getHours(), selectedDate.getMinutes(), 0, 0);
    onChange(toLocalInputStr(next));
  };

  const selectTime24 = (hour24: number, minute: number) => {
    const base = parsed ? new Date(parsed) : new Date(year, month, now.getDate());
    base.setHours(hour24, minute, 0, 0);
    onChange(toLocalInputStr(base));
  };

  const applyPreset = (offsetDays: number, hour24: number | null, minute: number) => {
    const d = new Date();
    if (hour24 === null) {
      d.setMinutes(d.getMinutes() + minute);
    } else {
      d.setDate(d.getDate() + offsetDays);
      d.setHours(hour24, minute, 0, 0);
    }
    setViewMonth(new Date(d.getFullYear(), d.getMonth(), 1));
    onChange(toLocalInputStr(d));
  };

  const currentHour24 = selectedDate.getHours();
  const currentMinute = selectedDate.getMinutes();
  const currentAmPm = currentHour24 >= 12 ? "PM" : "AM";
  const currentHour12 = currentHour24 % 12 === 0 ? 12 : currentHour24 % 12;

  const update12h = (h12: number, min: number, ampm: string) => {
    let h24 = h12 % 12;
    if (ampm === "PM") h24 += 12;
    selectTime24(h24, min);
  };

  return (
    <div className="relative">
      <span className="block text-[11px] font-bold text-white/65">{label}</span>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="mt-1.5 flex w-full items-center justify-between gap-2 rounded-xl border border-white/15 bg-black/30 px-3 py-2.5 text-left text-xs text-white transition hover:border-[#2bffff]/45"
      >
        <span className="flex items-center gap-2 truncate">
          <CalendarDays size={14} className="shrink-0 text-[#2bffff]" />
          <span className={parsed ? "text-white font-semibold" : "text-white/40"}>
            {parsed
              ? `${parsed.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" })} · ${parsed.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}`
              : "Select date & time..."}
          </span>
        </span>
        <ChevronDown size={13} className={`shrink-0 text-white/45 transition ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-[85]" onClick={() => setOpen(false)} />
          <div className="absolute left-0 top-full z-[90] mt-2 w-[310px] sm:w-[340px] rounded-2xl border border-[#2bffff]/25 bg-[#061315] p-3.5 shadow-2xl space-y-3">
            <div className="flex flex-wrap gap-1">
              {[
                { label: "In 30m", action: () => applyPreset(0, null, 30) },
                { label: "Today 6 PM", action: () => applyPreset(0, 18, 0) },
                { label: "Tmrw 10 AM", action: () => applyPreset(1, 10, 0) },
                { label: "Tmrw 6 PM", action: () => applyPreset(1, 18, 0) },
              ].map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={p.action}
                  className="rounded-lg border border-white/10 bg-white/[.04] px-2 py-1 text-[10px] font-bold text-white/75 hover:border-[#2bffff]/40 hover:text-[#2bffff]"
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="rounded-xl border border-white/10 bg-black/30 p-2.5">
              <div className="mb-2 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setViewMonth(new Date(year, month - 1, 1))}
                  className="grid size-6 place-items-center rounded-md border border-white/10 text-white/70 hover:bg-white/10"
                  aria-label="Previous month"
                >
                  <ChevronLeft size={12} />
                </button>
                <span className="text-[11px] font-extrabold text-white">
                  {viewMonth.toLocaleDateString(undefined, { month: "short", year: "numeric" })}
                </span>
                <button
                  type="button"
                  onClick={() => setViewMonth(new Date(year, month + 1, 1))}
                  className="grid size-6 place-items-center rounded-md border border-white/10 text-white/70 hover:bg-white/10"
                  aria-label="Next month"
                >
                  <ChevronRight size={12} />
                </button>
              </div>
              <div className="grid grid-cols-7 gap-1 text-center text-[9px] font-bold text-white/40 mb-1">
                {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((d) => (
                  <span key={d}>{d}</span>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-1">
                {Array.from({ length: firstWeekday }).map((_, i) => (
                  <span key={`empty-${i}`} />
                ))}
                {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((day) => {
                  const cellDate = new Date(year, month, day);
                  const isPast = cellDate < todayStart;
                  const isToday = cellDate.getTime() === todayStart.getTime();
                  const isSelected =
                    parsed &&
                    parsed.getFullYear() === year &&
                    parsed.getMonth() === month &&
                    parsed.getDate() === day;
                  return (
                    <button
                      key={day}
                      type="button"
                      disabled={isPast}
                      onClick={() => selectDay(day)}
                      className={`grid h-7 place-items-center rounded-md text-[10px] font-bold transition ${
                        isSelected
                          ? "bg-[#2bffff] text-black"
                          : isToday
                          ? "border border-[#2bffff]/45 text-[#2bffff]"
                          : isPast
                          ? "text-white/20 cursor-not-allowed"
                          : "text-white/80 hover:bg-white/10"
                      }`}
                    >
                      {day}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <div className="grid grid-cols-3 gap-1.5">
                <select
                  value={currentHour12}
                  onChange={(e) => update12h(Number(e.target.value), currentMinute, currentAmPm)}
                  className="rounded-lg border border-white/15 bg-[#071522] px-2 py-1.5 text-[11px] font-bold text-white outline-none"
                  aria-label="Hour"
                >
                  {Array.from({ length: 12 }, (_, i) => i + 1).map((h) => (
                    <option key={h} value={h}>
                      {pad2(h)} hr
                    </option>
                  ))}
                </select>
                <select
                  value={currentMinute - (currentMinute % 5)}
                  onChange={(e) => update12h(currentHour12, Number(e.target.value), currentAmPm)}
                  className="rounded-lg border border-white/15 bg-[#071522] px-2 py-1.5 text-[11px] font-bold text-white outline-none"
                  aria-label="Minute"
                >
                  {Array.from({ length: 12 }, (_, i) => i * 5).map((m) => (
                    <option key={m} value={m}>
                      {pad2(m)} min
                    </option>
                  ))}
                </select>
                <select
                  value={currentAmPm}
                  onChange={(e) => update12h(currentHour12, currentMinute, e.target.value)}
                  className="rounded-lg border border-white/15 bg-[#071522] px-2 py-1.5 text-[11px] font-bold text-white outline-none"
                  aria-label="AM or PM"
                >
                  <option value="AM">AM</option>
                  <option value="PM">PM</option>
                </select>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="rounded-lg bg-[#2bffff] px-3.5 py-1.5 text-[11px] font-bold text-black"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
